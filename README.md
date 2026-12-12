# Trapwire Atlas

**▶ Live: https://tlschs10038.github.io/trapwire-atlas/**

**A scouting desk for VALORANT coaches.** Pick an opponent, pick a map, get the three things
that decide that map — where their placeable utility lives, which site their shell leans on,
and who is holding the Operator.

Static site: no server, no API key, no account. Every heatmap is computed in the browser from
one aggregate file built out of GRID match data.

- **Live app:** `index.html` (serve the repository root — see *Run it*)
- **Track:** Cloud9 x JetBrains: Sky's The Limit 2026 — Category 1 (VAL/GC tactical scouting,
  utility placement & operator profiler)
- **Data:** GRID esports event feeds, VCT Americas 2025 Kickoff — 22 series, 57 maps,
  1,193 rounds, 19,560 utility placements

---

## Screens

| | |
|---|---|
| ![Report](docs/screenshots/report-desktop.png) | ![Atlas](docs/screenshots/atlas-desktop.png) |
| Three-click report | Utility atlas with filters |
| ![Operator](docs/screenshots/operator-desktop.png) | ![Anti-strat](docs/screenshots/antistrat-desktop.png) |
| Operator profiler | Counter-plan cards |

## The problem it answers

Before a match, a coach scrubs VOD to answer three questions: *where do they hide their
trapwires, which site do they actually stack, and where is the Operator standing at 0:15?*
Answering them by hand takes hours and goes stale after one roster change.

Trapwire Atlas answers them from the event feed instead of from footage. It reads every
recorded round of the opponent's season, turns each utility cast into an estimated placement
point, and writes the answer as sentences a coach can read on the walk to the server — with
the sample size attached to every claim, because a claim without one is a guess.

## What is in the app

| View | What a coach does there |
|---|---|
| **Report** | Three clicks: opponent → map → read. Three findings, an operator card, the defensive shell on the map, most-used ground. |
| **Atlas** | Filters over the same data: side, utility class, agent, round phase (0–20 / 20–40 / 40s+), site. Heatmap or points, hot spots with round counts. |
| **Operator** | Who buys the Operator, how often, from where (round-start holds), where the kills land, and the timing histogram of those kills. |
| **Anti-strat** | One card per pattern: what they do, the evidence, and a three-step answer with named ground. |
| **Method** | Provenance, the placement model per ability, what the numbers mean, the limits. |

Every number carries its denominator: "17 of 49 defensive rounds (35%)" rather than "often".

## How it works

```
 GRID event feed (.jsonl.zst)          ingest/build_dataset.py
   player-used-ability  ──join──►  ability supplement (position + aim)
   player-killed-player (weapon)          │
   inventory at round start (Operator)    ▼
   bomb plants ──► k-means ──► sites   aggregate JSON  ──►  this repo (vanilla JS)
                                            │
                    calibrate.py: world → minimap pixels, offsets solved
                    from observed positions vs the walkable plate
```

1. **Casts become points.** GRID records *that* an ability was used and the caster's position
   and aim. Placed utility (tripwire, alarmbot, turret, trademark, rendezvous) lands at the
   caster; thrown utility is projected along the horizontal aim by a per-ability range. The
   model is published in the app's Method page and in `ingest/build_dataset.py`.
2. **Sites are found, not typed in.** Bomb plants are clustered per map, and each cluster is
   named after the nearest official site callout. A placement more than ~17 m from a site
   centre reads as *mid*, not as a site.
3. **World coordinates become pixels.** The minimaps are drawn in the game's minimap frame,
   which is rotated against the world frame GRID reports, so `ingest/calibrate.py` solves the
   axis orientation and offset by putting observed player positions on walkable ground
   (98–100% of sampled positions land inside the plate on every map).
4. **The browser does the rest.** Filtering, clustering, hot spots, copy and the anti-strat
   cards are computed client-side from the aggregate file — 3.9 MB, one request.

## Run it

```bash
python3 -m http.server 8080     # then open http://localhost:8080
```

Deploy: the repository root *is* the site — GitHub Pages serves it as-is (Netlify and
Cloudflare Pages work the same way; no build step, no CI).
Nothing else is needed — the data file ships with it.

## Rebuild the data

The GRID starter repository is ~1.4 GB and its licence forbids redistributing the raw feed,
so the build never writes raw events; it writes aggregates only.

```bash
# 1. put the GRID starter data next to this project (never inside it)
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../_grid-reference
cd ../_grid-reference && git sparse-checkout set val meta     # then fetch the series you need
#    (fetch.py in this repo pulls individual series via the GitHub blob API when a full
#     clone is too large for the connection)

# 2. two passes: collect positions, calibrate the plate, then build
cd ingest
python3 build_dataset.py --data ../../_grid-reference --out ../data/dataset.json   # pass 1
python3 calibrate.py                                                                  # solve map offsets
python3 build_dataset.py --data ../../_grid-reference --out ../data/dataset.json   # pass 2
```

`ingest/make.sh` runs the three steps in order.

## Tests

```bash
python3 tests/check.py            # dataset integrity + 5 views × 2 viewports, console-error free
python3 tests/check.py --shots    # also writes shots/<viewport><view>.png
```

The suite fails on a console error, on horizontal overflow, on a placement outside the map
plate, on a round time outside a round, or on a picker that does not change the report.

## Data & licence

- Match data: **GRID esports** event feeds, provided for the Sky's The Limit 2026 hackathon,
  © GRID eSports GmbH and Riot Games, Inc. This project ships **aggregated statistics only**
  and never commits or redistributes the raw feed, a decompressed copy, or an extract of it.
- Map plates and agent portraits: Riot Games artwork, used to place the analysis under Riot's
  non-commercial fan-project policy. This project is not endorsed by Riot Games.
- Code: MIT (see `LICENSE`); third-party notices in `NOTICE.md`.

## What is deliberately not in the prototype

- No live match ingestion (the pipeline is offline; a queue would be the production shape).
- No player tracking beyond round-start snapshots, so "hold spot" means "where they stood
  when the round went live", not "where they stood at 0:40".
- No landing reconstruction from damage events; thrown utility keeps a fixed per-ability
  range, which is the honest limit of the current model.
