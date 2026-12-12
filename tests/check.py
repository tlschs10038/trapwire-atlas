#!/usr/bin/env python3
"""Smoke test: dataset integrity + every view renders without console errors.

Usage: python3 tests/check.py [--shots]
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..")
CHROME = "/workspace/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell"
LIBS = "/workspace/tmp-apt/root/usr/lib/x86_64-linux-gnu"

VIEWS = ["#report", "#atlas", "#operator", "#antistrat", "#method"]
SIZES = [(1440, 1000, "desktop"), (390, 844, "mobile")]

failures = []


def check_dataset():
    d = json.load(open(os.path.join(WEB, "data", "dataset.json")))
    m = d["meta"]
    assert m["series"] > 0 and m["rounds"] > 500, "tiny dataset"
    assert len(d["placements"]) > 5000, "too few placements"
    assert len(d["maps"]) >= 5, "too few maps"
    for p in d["placements"]:
        assert 0 <= p["u"] <= 1000 and 0 <= p["v"] <= 1000, f"placement outside plate {p}"
        assert p["s"] in ("attacker", "defender"), f"bad side {p}"
        assert p["k"] in ("trap", "wall", "recon", "smoke", "stall", "mobility", "support"), p["k"]
        assert 0 <= p["sec"] <= 130, f"bad round time {p}"
    for mapname, mm in d["maps"].items():
        assert mm["sites"], f"{mapname} has no sites"
        for s in mm["sites"]:
            assert s["L"] in "ABC"
    for k in d["operator"]["kills"]:
        assert 0 <= k["u"] <= 1000 and 0 <= k["v"] <= 1000
    print(f"dataset ok — {m['series']} series, {m['games']} maps, {m['rounds']} rounds, "
          f"{len(d['placements'])} placements, {len(d['maps'])} maps")


def check_ui(args):
    Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=WEB)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    env = {**os.environ, "LD_LIBRARY_PATH": LIBS}
    os.makedirs(os.path.join(HERE, "..", "shots"), exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"], env=env)
        for w, h, label in SIZES:
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                is_mobile=w < 500, has_touch=w < 500)
            for view in VIEWS:
                pg = ctx.new_page()
                errors = []
                pg.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"http://127.0.0.1:{port}/index.html{view}", wait_until="load")
                pg.wait_for_timeout(1100)
                info = pg.evaluate("""() => ({
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    findings: document.querySelectorAll('.finding').length,
                    spots: document.querySelectorAll('#spotList .spot').length,
                    cards: document.querySelectorAll('.anti').length,
                    opplayers: document.querySelectorAll('#opPlayers .op-card').length,
                })""")
                if "--shots" in args:
                    pg.screenshot(path=os.path.join(HERE, "..", "shots", f"{label}{view[1:]}.png"),
                                  full_page=True)
                if errors:
                    failures.append(f"{label} {view}: console errors {errors[:2]}")
                if info["overflow"] > 2:
                    failures.append(f"{label} {view}: horizontal overflow {info['overflow']}px")
                print(f"  {label:7s} {view:11s} ok  (findings {info['findings']}, spots {info['spots']}, "
                      f"anti {info['cards']}, op {info['opplayers']})")
                pg.close()
            ctx.close()
        # interaction: switch opponent through the picker, then jump to the atlas
        ctx = b.new_context(viewport={"width": 1440, "height": 1000})
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"http://127.0.0.1:{port}/index.html#report", wait_until="load")
        pg.wait_for_timeout(900)
        before = pg.inner_text("#reportTitle")
        pg.click("#pickTeam")
        pg.wait_for_timeout(250)
        rows = pg.query_selector_all("#pickerList button")
        if len(rows) < 3:
            failures.append("picker: not enough teams listed")
        else:
            rows[2].click()
            pg.wait_for_timeout(700)
            after = pg.inner_text("#reportTitle")
            if before == after:
                failures.append("picker: title did not change after switching opponent")
            findings = pg.query_selector_all(".finding")
            if not findings:
                failures.append("picker: no findings after switching opponent")
            findings[0].query_selector(".go").click()
            pg.wait_for_timeout(900)
            if "atlas" not in pg.url:
                failures.append("finding: 'Open in atlas' did not navigate")
            if errors:
                failures.append(f"interaction: {errors[:2]}")
            print(f"  interaction ok ({before} -> {after})")
        ctx.close()
        b.close()
    httpd.shutdown()


if __name__ == "__main__":
    check_dataset()
    check_ui(sys.argv)
    if failures:
        print("\nFAIL")
        for f in failures:
            print(" -", f)
        sys.exit(1)
    print("\nPASS — no console errors, no horizontal overflow")
