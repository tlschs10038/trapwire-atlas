#!/usr/bin/env python3
"""Calibrate the map projection: GRID game coordinates -> minimap pixels.

Why this exists: Riot publishes a per-map scale for its minimaps, but it only
fixes the magnitude. The minimap plate is drawn in the game's minimap frame,
which is rotated against the world frame GRID reports, and the plate does not
start at world origin, so the axis orientation and the offset have to be solved.

Method: take the observed player positions from the ingest (round starts, ability
casts, kills), try the eight axis/sign combinations with the published scale, and
search the offset that puts those positions on walkable ground. A correct
projection leaves ~all positions inside the drawn map and spreads them over a
large part of it; wrong ones drop positions into furniture or off the plate.

Run order (see make.sh): build_dataset.py (collect points) -> calibrate.py -> build_dataset.py
"""
import json
import os

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__))
RIOT = json.load(open(os.path.join(HERE, "riot_maps.json")))


def search_offsets(u0, v0, walk, dist, W, H, step, centre=None, radius=None):
    ys, xs = np.nonzero(walk)
    xmin, xmax, ymin, ymax = xs.min(), xs.max(), ys.min(), ys.max()
    best = None
    txr = range(int(xmin - radius), int(xmax + radius), step) if centre else range(-int(W), int(W), step)
    tyr = range(int(ymin - radius), int(ymax + radius), step) if centre else range(-int(H), int(H), step)
    for tx in txr:
        u = u0 + tx
        uu = u.astype(np.int32)
        ok_u = (uu >= 0) & (uu < W)
        if ok_u.mean() < 0.75:
            continue
        uc = np.clip(uu, 0, W - 1)
        for ty in tyr:
            v = v0 + ty
            vv = v.astype(np.int32)
            ok = ok_u & (vv >= 0) & (vv < H)
            if ok.mean() < 0.75:
                continue
            vc = np.clip(vv, 0, H - 1)
            onw = (dist[vc, uc] < 1.5)
            score = float(onw[ok].mean()) * float(ok.mean())
            if best is None or score > best[0]:
                best = (score, tx, ty)
    return best


def score(u0, v0, tx, ty, walk, dist, W, H):
    u = u0 + tx
    v = v0 + ty
    ui = u.astype(np.int32)
    vi = v.astype(np.int32)
    ok = (ui >= 0) & (ui < W) & (vi >= 0) & (vi < H)
    if ok.mean() < 0.7:
        return -1.0
    onw = dist[np.clip(vi, 0, H - 1), np.clip(ui, 0, W - 1)] < 1.5
    return float(onw[ok].mean()) * float(ok.mean())


def main():
    pts_by_map = json.load(open(os.path.join(HERE, "..", "data", "_calib_points.json")))
    out = {}
    for m, raw in pts_by_map.items():
        png = os.path.join(HERE, "..", "web", "assets", "maps", f"{m}.png")
        if not os.path.exists(png) or m not in RIOT:
            continue
        arr = np.array(Image.open(png).convert("RGBA"))
        walk = arr[:, :, 3] > 10
        H, W = walk.shape
        dist = distance_transform_edt(~walk)
        ys, xs = np.nonzero(walk)
        wb = (xs.min(), xs.max(), ys.min(), ys.max())
        pts = np.array(raw, float)
        if len(pts) < 200:
            continue
        idx = np.linspace(0, len(pts) - 1, 700).astype(int)
        sample = pts[idx]
        base = abs(RIOT[m]["xMultiplier"]) * W
        ys_, xs_ = np.nonzero(walk)
        wb = (xs_.min(), xs_.max(), ys_.min(), ys_.max())
        best = None
        for swap in (0, 1):
            for s1 in (1, -1):
                for s2 in (1, -1):
                    a, b = (sample[:, 1], sample[:, 0]) if swap else (sample[:, 0], sample[:, 1])
                    # scale so the observed span fills the walkable plate
                    kx = (wb[1] - wb[0]) / max(1e-6, (a.max() - a.min())) / base
                    ky = (wb[3] - wb[2]) / max(1e-6, (b.max() - b.min())) / base
                    for k in (kx, ky, (kx + ky) / 2):
                        A, B = s1 * base * k, s2 * base * k
                        u0, v0 = A * a, B * b
                        tx0 = (wb[0] + wb[1]) / 2 - (u0.min() + u0.max()) / 2
                        ty0 = (wb[2] + wb[3]) / 2 - (v0.min() + v0.max()) / 2
                        for dtx in range(-24, 25, 8):
                            for dty in range(-24, 25, 8):
                                sc = score(u0, v0, tx0 + dtx, ty0 + dty, walk, dist, W, H)
                                if best is None or sc > best[0]:
                                    best = (sc, swap, s1, s2, float(tx0 + dtx), float(ty0 + dty), float(k))
        # local refinement of the offset
        if best:
            sc, swap, s1, s2, tx, ty, k = best
            a, b = (sample[:, 1], sample[:, 0]) if swap else (sample[:, 0], sample[:, 1])
            u0, v0 = s1 * base * k * a, s2 * base * k * b
            for dtx in range(-8, 9, 2):
                for dty in range(-8, 9, 2):
                    s2_ = score(u0, v0, tx + dtx, ty + dty, walk, dist, W, H)
                    if s2_ > sc:
                        sc, tx, ty = s2_, tx + dtx, ty + dty
            best = (sc, swap, s1, s2, tx, ty, k)
        if not best:
            print(f"{m}: no fit")
            continue
        sc, swap, s1, s2, tx, ty, k = best
        a, b = (pts[:, 1], pts[:, 0]) if swap else (pts[:, 0], pts[:, 1])
        uu, vv = s1 * base * k * a + tx, s2 * base * k * b + ty
        sp = round(float(min((uu.max() - uu.min()) / (wb[1] - wb[0]), (vv.max() - vv.min()) / (wb[3] - wb[2]))), 2)
        out[m] = {"swap": bool(swap), "s1": s1, "s2": s2, "base": base * k,
                  "tx": tx, "ty": ty, "w": W, "h": H, "onwalk": sc, "span": sp}
        print(f"{m:10s} on-walk={sc:.3f} span={sp:.2f} swap={swap} signs=({s1},{s2}) k={k:.2f} tx={tx:.0f} ty={ty:.0f}")

        img = Image.open(png).convert("RGBA")
        bg = Image.new("RGBA", img.size, (10, 14, 20, 255))
        bg.alpha_composite(img)
        dr = ImageDraw.Draw(bg)
        a, b = (pts[:, 1], pts[:, 0]) if swap else (pts[:, 0], pts[:, 1])
        u, v = s1 * base * k * a + tx, s2 * base * k * b + ty
        for X, Y in zip(u[:1500], v[:1500]):
            dr.ellipse([X - 2, Y - 2, X + 2, Y + 2], fill=(60, 240, 200, 190))
        bg.save(os.path.join(HERE, "..", "web", "assets", "maps", f"_dbg_{m}.png"))
    json.dump(out, open(os.path.join(HERE, "map_calib2.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
