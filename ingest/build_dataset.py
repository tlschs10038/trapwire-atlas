#!/usr/bin/env python3
"""Trapwire Atlas — GRID ingest.

Reads the official Sky's The Limit 2026 GRID starter data (VALORANT) and writes a
single aggregate file for the web app.

Licence: the GRID feed may not be redistributed, so this script never writes raw
events or decompressed JSONL. It writes aggregated statistics only: counted
placements in minimap coordinates, per-round possession flags, kill records.
See ingest/README.md and the project README ("Data") for the exact reasoning.

Pipeline
  1. stream each series' event feed, joining the ability-cast supplement on event id
  2. classify each modelled ability as placed/thrown and estimate its landing point
  3. pick up bomb plants -> k-means site clusters -> site labels
  4. project everything into minimap pixels with ingest/map_calib2.json
  5. attach the nearest map callout (in-game location name) to every record
  6. emit data/dataset.json

Usage:
    python3 build_dataset.py --data ../../_grid-reference --out ../data/dataset.json
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import io
import json
import math
import os

import zstandard

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- ability model
# GRID records that an ability was used, plus the caster's position and aim at
# that moment (ability supplement). It does not record where the utility landed,
# so each ability carries a small model: `place` abilities drop at the caster,
# `throw` abilities are projected along the horizontal aim by a typical range.
ABILITIES = {
    # placeable utility (priority for this category)
    "trapwire": ("Tripwire", "place", 60, "trap"),
    "alarmbot": ("Alarmbot", "place", 60, "trap"),
    "turret": ("Turret", "place", 60, "trap"),
    "trademark": ("Trademark", "place", 40, "trap"),
    "rendezvous": ("Rendezvous", "place", 40, "trap"),
    "cyber-cage": ("Cyber Cage", "throw", 250, "smoke"),
    "sonic-sensor": ("Sonic Sensor", "throw", 400, "recon"),
    "spycam": ("Spycam", "throw", 200, "recon"),
    # recon
    "recon-bolt": ("Recon Bolt", "throw", 1200, "recon"),
    "haunt": ("Haunt", "throw", 900, "recon"),
    "owl-drone": ("Owl Drone", "place", 60, "recon"),
    "stealth-drone": ("Stealth Drone", "place", 60, "recon"),
    "prowler": ("Prowler", "place", 80, "recon"),
    "trailblazer": ("Trailblazer", "place", 80, "recon"),
    "guiding-light": ("Guiding Light", "throw", 900, "recon"),
    "dizzy": ("Dizzy", "throw", 900, "recon"),
    "wingman": ("Wingman", "place", 80, "recon"),
    "seekers": ("Seekers", "place", 60, "recon"),
    # smoke / vision denial
    "dark-cover": ("Dark Cover", "throw", 700, "smoke"),
    "nebula-dissipate": ("Nebula", "throw", 700, "smoke"),
    "sky-smoke": ("Sky Smoke", "throw", 900, "smoke"),
    "cloudburst": ("Cloudburst", "throw", 500, "smoke"),
    "ruse": ("Ruse", "throw", 600, "smoke"),
    "cove": ("Cove", "throw", 600, "smoke"),
    # stall / damage
    "razorvine": ("Razorvine", "throw", 700, "stall"),
    "nanoswarm": ("Nanoswarm", "throw", 600, "stall"),
    "mosh-pit": ("Mosh Pit", "throw", 600, "stall"),
    "poison-cloud": ("Poison Cloud", "throw", 500, "stall"),
    "snake-bite": ("Snake Bite", "throw", 600, "stall"),
    "incendiary": ("Incendiary", "throw", 700, "stall"),
    "hot-hands": ("Hot Hands", "throw", 600, "stall"),
    "frag-ment": ("Frag/ment", "throw", 600, "stall"),
    "gravnet": ("GravNet", "throw", 700, "stall"),
    "aftershock": ("Aftershock", "throw", 700, "stall"),
    "seize": ("Seize", "throw", 700, "stall"),
    "slow-orb": ("Slow Orb", "throw", 700, "stall"),
    "barrier-orb": ("Barrier Orb", "throw", 500, "wall"),
    "special-delivery": ("Special Delivery", "throw", 500, "stall"),
    "stim-beacon": ("Stim Beacon", "throw", 300, "support"),
    "regrowth": ("Regrowth", "place", 60, "support"),
    "healing-orb": ("Healing Orb", "place", 60, "support"),
    "meddle": ("Meddle", "throw", 600, "stall"),
    "blast-pack": ("Blast Pack", "throw", 300, "mobility"),
    "shrouded-step": ("Shrouded Step", "throw", 800, "mobility"),
}

MAP_SITES = {"haven": 3, "lotus": 3}
FREEZE = 0.0  # segment.startedAt is the live-round start (freeze time runs before it)


def parse_ts(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def load_supplement(path):
    casts = {}
    if not path or not os.path.exists(path):
        return casts
    d = zstandard.ZstdDecompressor()
    with open(path, "rb") as f:
        with io.TextIOWrapper(d.stream_reader(f), encoding="utf-8") as t:
            for line in t:
                r = json.loads(line)
                if r.get("in_grid") and r.get("grid_event_id"):
                    casts[r["grid_event_id"]] = r
    return casts


def latest_started_round(game):
    rounds = [s for s in game.get("segments", []) if s.get("type") == "round" and s.get("started")]
    return rounds[-1] if rounds else None


def placement_point(rec, kind, dist):
    interp = rec.get("interpolated") or {}
    pos = interp.get("position") or (rec.get("frame_before") or {}).get("position")
    if not pos:
        return None
    view = interp.get("view") or (rec.get("frame_before") or {}).get("view") or {}
    vx, vy = view.get("x") or 0.0, view.get("y") or 0.0
    norm = math.hypot(vx, vy)
    if norm > 1e-6:
        return (pos["x"] + vx / norm * dist, pos["y"] + vy / norm * dist)
    return (pos["x"], pos["y"])


def kmeans(points, k, iters=40):
    if not points:
        return []
    if len(points) <= k:
        return [[p] for p in points]
    centers = [points[0]]
    while len(centers) < k:
        far = max(points, key=lambda p: min((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 for c in centers))
        centers.append(far)
    centers = [list(c) for c in centers]
    assign = [0] * len(points)
    for _ in range(iters):
        changed = False
        for i, p in enumerate(points):
            best = min(range(k), key=lambda j: (p[0] - centers[j][0]) ** 2 + (p[1] - centers[j][1]) ** 2)
            if best != assign[i]:
                assign[i] = best
                changed = True
        for j in range(k):
            sel = [p for i, p in enumerate(points) if assign[i] == j]
            if sel:
                centers[j] = [sum(p[0] for p in sel) / len(sel), sum(p[1] for p in sel) / len(sel)]
        if not changed:
            break
    return centers


class MapProjector:
    """GRID game coordinates -> minimap pixels -> nearest callout."""

    def __init__(self, calib_path, riot_path):
        self.calib = json.load(open(calib_path))
        riot = json.load(open(riot_path))
        self.callouts = {}
        for m, c in self.calib.items():
            pts = []
            for co in (riot.get(m, {}).get("callouts") or []):
                u, v = self.px(m, co["x"], co["y"])
                nm = co["name"]
                reg = co.get("region") or ""
                if nm == "Site":
                    nm = f"Site {reg}"
                elif reg in ("A", "B", "C") and not nm.startswith(reg):
                    nm = f"{reg} {nm}"
                pts.append((nm, u, v))
            self.callouts[m] = pts

    def px(self, m, x, y):
        c = self.calib[m]
        a, b = (y, x) if c["swap"] else (x, y)
        return (c["s1"] * c["base"] * a + c["tx"], c["s2"] * c["base"] * b + c["ty"])

    def norm(self, m, x, y):
        c = self.calib[m]
        u, v = self.px(m, x, y)
        return u / c["w"], v / c["h"]

    def callout(self, m, x, y):
        u, v = self.px(m, x, y)
        best, bd = None, 1e18
        for name, cu, cv in self.callouts.get(m, []):
            d = (cu - u) ** 2 + (cv - v) ** 2
            if d < bd:
                bd, best = d, name
        return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="../../_grid-reference")
    ap.add_argument("--out", default="../data/dataset.json")
    ap.add_argument("--event", default="VCT Americas")
    args = ap.parse_args()

    data = os.path.abspath(args.data)
    proj = MapProjector(os.path.join(HERE, "map_calib2.json"), os.path.join(HERE, "riot_maps.json"))

    rows = []
    with open(os.path.join(data, "val/series.csv"), encoding="utf-8") as f:
        f.readline()
        for line in f:
            p = line.rstrip("\n").split(",")
            if len(p) >= 7 and args.event in p[1]:
                rows.append(p)
    rows = [p for p in rows if os.path.exists(os.path.join(data, "val", f"events_{p[0]}_grid.jsonl.zst"))]
    print(f"series: {len(rows)}")

    teams, players = {}, {}
    placements, op_rounds, op_kills, round_rows = [], [], [], []
    plants = collections.defaultdict(list)
    patches = collections.Counter()
    games_seen = set()
    used_maps = set()
    calib_pts = collections.defaultdict(list)
    agents_by_game = {}

    for idx, row in enumerate(rows, 1):
        sid, event, stage, names = row[0], row[1], row[2], row[4]
        feed = os.path.join(data, "val", f"events_{sid}_grid.jsonl.zst")
        supp = load_supplement(os.path.join(data, "val-ability-supplements", f"{sid}.jsonl.zst"))
        d = zstandard.ZstdDecompressor()
        state = cur_game = cur_round = None
        round_seen = set()

        with open(feed, "rb") as f:
            with io.TextIOWrapper(d.stream_reader(f), encoding="utf-8") as t:
                for line in t:
                    env = json.loads(line)
                    ts = parse_ts(env["occurredAt"])
                    for ev in env["events"]:
                        etype = ev.get("type", "")

                        if ev.get("includesFullState") and ev.get("seriesState"):
                            st = ev["seriesState"]
                            for g in st.get("games", []):
                                mname = (g.get("map") or {}).get("name")
                                if not mname:
                                    continue
                                if g["id"] not in games_seen:
                                    games_seen.add(g["id"])
                                    patches[(g.get("titleVersion") or {}).get("name")] += 1
                                    used_maps.add(mname)
                                if mname not in proj.calib:
                                    continue
                                for tm in g.get("teams", []):
                                    teams.setdefault(tm["id"], {"name": tm["name"], "games": 0})
                                    teams[tm["id"]]["games"] += 1
                                    slot = agents_by_game.setdefault(g["id"], {})
                                    for p in tm.get("players", []):
                                        rec = players.setdefault(p["id"], {"name": p.get("name"), "team": tm["id"], "agents": {}})
                                        rec["name"] = p.get("name")
                                        rec["team"] = tm["id"]
                                        ch = (p.get("character") or {}).get("name")
                                        if ch:
                                            rec["agents"][ch] = rec["agents"].get(ch, 0) + 1
                                            slot[p["id"]] = ch
                            if st.get("games"):
                                cur_game = st["games"][-1]
                                cur_round = latest_started_round(cur_game)

                        elif etype == "series-started-game":
                            gid = (ev.get("actor") or {}).get("id")
                            if state:
                                for g in state.get("games", []):
                                    if g["id"] == gid:
                                        cur_game = g

                        if cur_game is None:
                            continue
                        gid = cur_game["id"]
                        mname = (cur_game.get("map") or {}).get("name")
                        if not mname:
                            continue
                        known = mname in proj.calib
                        if len(calib_pts[mname]) < 4000:
                            for _k in ("actor", "target"):
                                _g = (((ev.get(_k) or {}).get("state") or {}).get("game") or {})
                                _p = _g.get("position")
                                if _p:
                                    calib_pts[mname].append([round(_p["x"]), round(_p["y"])])
                                    break

                        if etype in ("game-started-round", "round-started-freezetime"):
                            rnd = latest_started_round(cur_game)
                            if rnd:
                                cur_round = rnd
                                key = (gid, rnd["sequenceNumber"])
                                if key not in round_seen:
                                    round_seen.add(key)
                                    sides = {tm["id"]: tm.get("side") for tm in rnd.get("teams", [])}
                                    round_rows.append({
                                        "g": gid, "m": mname, "r": rnd["sequenceNumber"],
                                        "a": [t for t, s in sides.items() if s == "attacker"],
                                        "d": [t for t, s in sides.items() if s == "defender"],
                                    })
                            # round-start possession and setup positions
                            if ev.get("includesFullState") and ev.get("seriesState"):
                                st = ev["seriesState"]
                                g = next((x for x in st.get("games", []) if x["id"] == gid), None)
                                if g:
                                    r2 = latest_started_round(g)
                                    for tm in g.get("teams", []):
                                        for p in tm.get("players", []):
                                            pos = p.get("position")
                                            items = (p.get("inventory") or {}).get("items") or []
                                            has_op = any(it.get("id") == "operator" and it.get("equipped") for it in items)
                                            if pos and len(calib_pts[mname]) < 1500:
                                                calib_pts[mname].append([round(pos["x"]), round(pos["y"])])
                                            if has_op and pos and r2 and known:
                                                u, v = proj.norm(mname, pos["x"], pos["y"])
                                                op_rounds.append({
                                                    "t": tm["id"], "p": p["id"], "g": gid, "m": mname,
                                                    "s": tm.get("side"), "r": r2["sequenceNumber"],
                                                    "u": round(u * 1000), "v": round(v * 1000),
                                                    "co": proj.callout(mname, pos["x"], pos["y"]),
                                                })

                        elif etype == "player-used-ability":
                            if not known:
                                continue
                            actor = ev.get("actor") or {}
                            abil = (ev.get("target") or {}).get("id")
                            spec = ABILITIES.get(abil)
                            rec = supp.get(ev["id"])
                            if not spec or not rec or cur_round is None:
                                continue
                            name, kind, dist_, role = spec
                            pt = placement_point(rec, kind, dist_)
                            if not pt:
                                continue
                            astate = actor.get("state") or {}
                            side = {tm["id"]: tm.get("side") for tm in cur_round.get("teams", [])}
                            team = astate.get("teamId")
                            t_live = max(0.0, (ts - parse_ts(cur_round["startedAt"])) - FREEZE)
                            if t_live > 130:
                                continue
                            u, v = proj.norm(mname, pt[0], pt[1])
                            if not (0 <= u <= 1 and 0 <= v <= 1):
                                continue
                            placements.append({
                                "t": team, "g": gid, "r": cur_round["sequenceNumber"], "m": mname,
                                "s": side.get(team), "a": agents_by_game.get(gid, {}).get(actor.get("id")),
                                "ab": abil, "k": role, "sec": round(t_live),
                                "u": round(u * 1000), "v": round(v * 1000),
                                "co": proj.callout(mname, pt[0], pt[1]),
                                "q": 1 if rec.get("quality") == "ok" else 0,
                            })

                        elif etype == "player-killed-player":
                            if not known:
                                continue
                            actor = (ev.get("actor") or {}).get("state") or {}
                            delta = ((ev.get("actor") or {}).get("stateDelta") or {}).get("game") or {}
                            weapon = next(iter(delta.get("weaponKills") or {}), None) or \
                                next(iter(((actor.get("round") or {}).get("weaponKills") or {})), None)
                            pos = (actor.get("game") or {}).get("position")
                            if not pos or cur_round is None:
                                continue
                            if weapon != "operator":
                                continue
                            side = {tm["id"]: tm.get("side") for tm in cur_round.get("teams", [])}
                            team = actor.get("teamId")
                            t_live = max(0.0, (ts - parse_ts(cur_round["startedAt"])) - FREEZE)
                            if t_live > 130:
                                continue
                            u, v = proj.norm(mname, pos["x"], pos["y"])
                            if not (0 <= u <= 1 and 0 <= v <= 1):
                                continue
                            op_kills.append({
                                "t": team, "p": actor.get("id"), "g": gid, "m": mname,
                                "s": side.get(team), "r": cur_round["sequenceNumber"], "sec": round(t_live),
                                "u": round(u * 1000), "v": round(v * 1000),
                                "co": proj.callout(mname, pos["x"], pos["y"]),
                            })

                        elif etype == "player-completed-plantBomb":
                            actor = (ev.get("actor") or {}).get("state") or {}
                            pos = (actor.get("game") or {}).get("position")
                            if pos:
                                plants[mname].append((pos["x"], pos["y"]))

        print(f"[{idx}/{len(rows)}] {sid} {names[:34]:34s} games={len(round_seen)} placements={len(placements)}", flush=True)

    # ---- sites ------------------------------------------------------------
    maps_out = {}
    for m, pts in plants.items():
        if m not in proj.calib:
            continue
        k = MAP_SITES.get(m, 2)
        cs = kmeans(pts, k)
        cs.sort(key=lambda c: proj.px(m, c[0], c[1])[1])
        # name each cluster after the nearest official site callout, so "A" means A
        site_calls = [(n, u, v) for n, u, v in proj.callouts.get(m, []) if n.startswith("Site ")]
        sites = []
        used_labels = set()
        for c in cs:
            u, v = proj.norm(m, c[0], c[1])
            label = None
            if site_calls:
                cu, cv = u * proj.calib[m]["w"], v * proj.calib[m]["h"]
                label = min(site_calls, key=lambda s_: (s_[1] - cu) ** 2 + (s_[2] - cv) ** 2)[0].split(" ")[1]
            if not label or label in used_labels:
                label = next((l for l in "ABCDE" if l not in used_labels), "A")
            used_labels.add(label)
            sites.append({"L": label, "u": round(u * 1000), "v": round(v * 1000), "n": len(pts) // k})
        sites.sort(key=lambda s_: s_["L"])
        c = proj.calib[m]
        maps_out[m] = {"w": c["w"], "h": c["h"], "sites": sites,
                       "callouts": [[n, round(u / c["w"] * 1000), round(v / c["h"] * 1000)]
                                    for n, u, v in proj.callouts.get(m, [])]}

    SITE_RADIUS = 170  # plate px: beyond this a placement reads as "mid", not a site

    def site_of(m, u, v):
        best, bd = None, 1e18
        for s in maps_out.get(m, {}).get("sites", []):
            d = (s["u"] - u) ** 2 + (s["v"] - v) ** 2
            if d < bd:
                bd, best = d, s["L"]
        return best if bd <= SITE_RADIUS ** 2 else None

    for r in placements:
        r["site"] = site_of(r["m"], r["u"], r["v"])
    for r in op_rounds:
        r["site"] = site_of(r["m"], r["u"], r["v"])
    for r in op_kills:
        r["site"] = site_of(r["m"], r["u"], r["v"])

    out = {
        "meta": {
            "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "source": "GRID esports event feeds (Sky's The Limit 2026 starter repository)",
            "events": sorted({r[1] for r in rows}),
            "stages": sorted({r[2] for r in rows}),
            "series": len(rows),
            "games": len(games_seen),
            "rounds": len(round_rows),
            "patches": patches.most_common(),
            "maps_used": sorted(used_maps),
            "note": "Aggregated statistics only. Raw GRID data is not redistributed. "
                    "Utility landing points are estimates from caster position and aim.",
        },
        "maps": maps_out,
        "teams": teams,
        "players": players,
        "abilities": {k: {"name": v[0], "kind": v[1], "role": v[3]} for k, v in ABILITIES.items()},
        "placements": placements,
        "operator": {"rounds": op_rounds, "kills": op_kills},
        "rounds": round_rows,
    }
    json.dump({m: v for m, v in calib_pts.items()},
              open(os.path.join(HERE, "..", "data", "_calib_points.json"), "w"))
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"\nwrote {args.out} ({os.path.getsize(args.out)/1e6:.2f} MB)")
    print(f"placements={len(placements)} op_rounds={len(op_rounds)} op_kills={len(op_kills)} rounds={len(round_rows)}")


if __name__ == "__main__":
    main()
