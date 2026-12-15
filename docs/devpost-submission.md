# Devpost submission copy — Trapwire Atlas

Category: **Category 1 (VAL/GC) — VALORANT Tactical Scouting, Utility Placement & Operator Profiler**

## Submission links (paste these into the form)

| Field | Value |
|---|---|
| Code repository | https://github.com/tlschs10038/trapwire-atlas (public, MIT in the About panel) |
| Working demo (website) | https://tlschs10038.github.io/trapwire-atlas/ |
| Category | Category 1 (VAL/GC) |
| Demo video (YouTube, public) | _(정환: upload `trapwire-atlas-demo.mp4` — 2:03, 1920×1080 — and paste the link here)_ |
| Methodology write-up | https://github.com/tlschs10038/trapwire-atlas/blob/main/docs/methodology.md |

---

## Elevator pitch (one field, ~200 characters)

Coaches scrub VOD to find where a team hides its trapwires and its Operator. Trapwire Atlas
answers from GRID event data in three clicks: placement heatmaps, an operator profile, and a
one-page anti-strat.

## Inspiration

Every VALORANT coach does the same homework before a match: pause the VOD, write down where
the enemy Cypher put the wire on B Main, count how often the Operator buys, and try to remember
which side of the map the shell actually leans on. It takes hours, it dies with the next patch,
and it is done from memory more than from data.

The official esports feed already knows: it records every ability cast with the caster's
position and aim. The gap is not data, it is translation — turning a stream of events into the
three sentences a coach can say on the walk to the server.

## What it does

Pick an opponent. Pick a map. Read.

1. **The pocket.** "17 of 49 defensive rounds put recon utility in one spot" — with the callout
   name, the median set-up second, and the agents that do it.
2. **The lean.** Which site their placed utility actually covers, and how much of it sits mid.
3. **The Operator.** Who buys it, how often, from where, and when the kill lands — with the
   timing histogram behind it.

Then three more views for the detail: the **Atlas** (filters by side, utility class, agent,
round phase, site; heatmap or points; hot spots ranked by rounds), the **Operator profiler**
(kill rings, round-start hold spots, median kill time), and **Anti-strat** (one card per
pattern: what they do, the evidence, a three-step answer with named ground).

Every claim prints its denominator. A claim without one is a guess, and coaches can smell it.

## How we built it

**Data.** GRID's VALORANT event feeds (VCT Americas 2025, 22 series / 57 maps / 1,193 rounds)
plus the official ability supplement, which gives 3-D position, aim and velocity per cast.
Python ingests the feeds, joins the supplement on event id, classifies each ability as placed
or thrown, and estimates a landing point for each cast.

**Sites from plants, not from a list.** Bomb plants are clustered per map; each cluster is
named after the nearest official site callout. A point beyond ~17 m from a site centre is
labelled *mid* rather than forced onto a site.

**World → minimap, solved.** Riot publishes a per-map scale, but not the rotation or offset,
and the plate is drawn in the minimap frame. We solve the orientation and offset by maximising
how many observed player positions land on walkable plate pixels — 98–100% on every map, all
seven converging on the same orientation.

**The app.** Plain HTML/CSS/ES modules, no framework and no build step: one 3.9 MB aggregate
JSON, a canvas heatmap renderer with a thermal ramp, grid-bucket clustering, and a copy engine
that turns counts into coach sentences. Runs from `file://`… well, from any static host.

**JetBrains tooling.** <!-- 정환: PyCharm/WebStorm 실행 뒤 이 문단을 사실대로 확정한다. -->
The project is laid out as a JetBrains project: `.idea/` is committed with run configurations for
the ingest, the calibration and the test suite, so PyCharm opens it as a working project rather
than a folder. A Qodana workflow (`qodana-js` + `qodana-python-community`) is prepared so every
push gets JetBrains static analysis. *(The IDE pass with the hackathon licence codes is the last
step — fill in exactly which tool did what on which files once it is done.)*

## Challenges

- **The feed does not contain landing points.** Only cast pose. So the model has to be explicit,
  per-ability, and published in the app — a coach may disagree with a 7 m smoke throw, and
  should be able to see the number and argue with it.
- **Minimap alignment.** The naive "apply Riot's multiplier" puts every point outside the plate.
  The rotation, the plate padding and the reference frame all had to be solved from the data.
- **Making counts feel like coaching.** "44 placements at B Main" is a statistic; "they set it
  at 9 seconds, every round, with the same two agents — walk into it once and it is spent" is a
  plan. Most of the product work went into that translation.
- **Honest samples.** Early builds made confident claims off four rounds. Every finding now
  carries its denominator and the app degrades gracefully when a map has thin data.

## Accomplishments

- 19,560 placements, 1,193 rounds, 7 maps, 12 teams — all from real GRID feeds, no synthetic demo
  data anywhere in the product.
- Seven maps aligned to their plates from data alone.
- The three-click report, the atlas, the operator profiler and the anti-strat generator, all
  client-side, all keyboard-navigable, mobile layout included, console-error free (there is a
  test that fails the build on a console error or a horizontal overflow).
- A pipeline that refuses to redistribute the licensed feed: it ships aggregates only.

## What we learned

- Coaches do not want more charts; they want fewer, with the denominator visible.
- The hardest part of esports data is not the model, it is the coordinate frame.
- An estimate with a published model is more useful than a black box with a better number.

## What's next

- Reconstruct landing points from damage events, per ability, instead of fixed ranges.
- Track positions through the round so "hold spot" becomes a real angle profile with time
  windows.
- Site polygons, so "mid" becomes "mid, ramp and connector".
- Live ingestion: watch a series, publish the report minutes after map end.
- Self-scouting is already in the app (pick Cloud9) — the same shell read from the other side.

## Built with

`Python` · `zstandard` · `numpy` · `scipy` · `Pillow` · `JavaScript (ES modules)` · `Canvas 2D` ·
`HTML/CSS` · `GRID esports data` · `JetBrains project (.idea/)` · `Qodana`

*(Do not list `JetBrains IDEs` or `Junie` in this field until the IDE session is actually done — the
rules ask for tooling that was really used.)*

---

## Tooling explanation (required field) — status on 2026-12-16

> **DO NOT SUBMIT UNTIL THE TABLE BELOW IS FILLED IN FROM A REAL SESSION.** The rules ask which
> JetBrains tool did what, and judges can open the repository. Status of each claim right now:

| Claim | Status |
|---|---|
| The repository is a JetBrains project | **True.** `.idea/` is committed with run configurations for the ingest, the calibration and `tests/check.py`. |
| A JetBrains IDE was used to build it | **Not yet true in this repository's history.** The free All Products Pack + AI Ultimate codes (2 months) arrived on 2026-12-15; opening the project in PyCharm/WebStorm and doing a real pass with it is still outstanding. |
| Qodana (JetBrains static analysis) runs in CI | **Prepared, not running.** `.github/workflows/qodana.yml` (qodana-js + qodana-python-community, no `QODANA_TOKEN`, SARIF uploaded as a build artifact and to code scanning) is written and tested for syntax, but the GitHub App used to push this repository has no `workflows` permission, so the file could not be committed from the agent side. Until it is added, no Qodana run exists and none may be claimed. |

Once the workflow is in place and has run at least once, the table looks like this:

| JetBrains tool | What it did here |
|---|---|
| **PyCharm** | Ran the ingest pipeline, the calibration and `tests/check.py` from the committed run configurations; inspected `ingest/build_dataset.py`. |
| **WebStorm** | Worked on the ES modules in `js/` (report / atlas / operator copy engines) with the committed project files. |
| **Junie** (AI coding agent) | One visible iteration on the copy engine or the ability placement model. |
| **Qodana** | `qodana-js` and `qodana-python-community` on every push; findings and the quality gate in the Actions run. |

The minimum honest claim today is only the first row: the project is laid out as a JetBrains
project. Do not describe a build history that did not happen.

---

## Demo video — as produced (2:03, 1920×1080, English narration + burned-in captions)

Captured by driving the live GitHub Pages build in a real browser (Chromium, 1920×1080) and
assembling the footage with ffmpeg. The numbers spoken on the soundtrack are the numbers the app
computes from the dataset on screen — nothing is mocked up.

| Time | What is on screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Report view, MIBR (1) on Split: findings, operator watch, defensive shell | "Every coach does the same homework before a match. Pause the VOD, note where the enemy wires B Main, count the Operator buys. Trapwire Atlas answers all three from the official GRID feed, in three clicks." |
| 0:15–0:35 | Opponent picker (12 teams) → Sentinels → map picker → Split; report rebuilds | "Pick the opponent. Pick the map. Twelve teams from VCT Americas Kickoff, fifty-seven maps, eleven hundred and ninety-three rounds. Every number on this screen comes from those rounds." |
| 0:35–0:51 | Findings 1–3 for Sentinels on Split, most-used ground table | "Here is the read. Twenty-nine of their thirty-five defensive rounds put stall utility on Top, a median of twenty-nine seconds into the round, mostly on Viper. That is not a tendency. That is a checklist the entry can break." |
| 0:51–1:15 | Atlas: heatmap → points, side filters, round phase, hot spots | "Each claim opens in the Atlas. Side, utility class, agent, round phase, site. Hot spots rank by rounds, not by raw placements, so one lucky round does not outrank a habit." |
| 1:15–1:38 | Switch opponent to MIBR → Operator profiler: kill rings, buyers, timing histogram | "Switch opponent, and the same three clicks answer the Operator question. aspas holds it on forty-five percent of MIBR's defensive rounds: sixteen kills, median contact at eighty-five seconds, from A Tower. Every ring on this map is one kill." |
| 1:38–1:52 | Anti-strat: one card per pattern, sample chips, three steps per card | "Then the answer. One card per pattern, the sample size it came from, and three steps with named ground. A tool that stops at the statistic leaves the coach to do the last mile." |
| 1:52–2:03 | Method & data page: provenance, placement models, limits, licence; end card with repo + live links | "Aggregates only: the licensed feed itself is never redistributed. One aggregate file, every heatmap computed in the browser. Trapwire Atlas, the three-click scout." |
