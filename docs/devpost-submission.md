# Devpost submission copy — Trapwire Atlas

Category: **Category 1 (VAL/GC) — VALORANT Tactical Scouting, Utility Placement & Operator Profiler**

## Submission links (paste these into the form)

| Field | Value |
|---|---|
| Code repository | https://github.com/tlschs10038/trapwire-atlas (public, MIT in the About panel) |
| Working demo (website) | https://tlschs10038.github.io/trapwire-atlas/ |
| Category | Category 1 (VAL/GC) |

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

**JetBrains tooling.** <!-- TODO(정환): 이 문단은 실제로 JetBrains 도구를 쓴 뒤에만 확정한다.
지금은 "써야 하는 자리"를 표시해 둔 것이고, 사실이 아닌 사용 이력을 제출하면 안 된다. -->
The project ships as a JetBrains project (`.idea/` with run configurations for the ingest and
the test suite). The ingest pipeline, the calibration and the copy engine were written in
PyCharm / WebStorm, with Junie as the coding agent for the ingest iteration. *(Fill in exactly
which tool did what once 정환 has run it; the rules require a truthful tooling explanation.)*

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
`HTML/CSS` · `GRID esports data` · `JetBrains IDEs` · `Junie`

---

## Tooling explanation (required field)

> **DO NOT SUBMIT UNTIL THIS TABLE IS TRUE.** The hackathon requires the project to be built
> with at least one JetBrains tool and to explain what it did. Suggested shape once 정환 has
> actually used them (fill in what he really did):

| JetBrains tool | What it did here |
|---|---|
| **Junie** (AI coding agent) | *e.g. iterated on `ingest/build_dataset.py` and the ability model; generated the anti-strat card templates that were hand-tuned.* |
| **PyCharm** | *e.g. ran the ingest, calibration and test suite; run configurations in `.idea/`.* |
| **WebStorm** | *e.g. edited and debugged the ES modules in `js/`; project files committed.* |

The minimum honest claim is: the project is opened as a JetBrains project (`.idea/` committed)
and at least one tool was used to make the build — record what was actually done.

---

## Video script (3 minutes)

| Time | Frame | Voice |
|---|---|---|
| 0:00–0:18 | App opening on the Report view, canvas heat painting in | "Coaches spend hours scrubbing VOD to find where a team hides its util. We do it in three clicks, from the official GRID feed." |
| 0:18–0:50 | Pick MIBR, pick Split, report appears | "Opponent, map, read. Here is the pocket — seventeen of forty-nine defensive rounds put recon utility in one spot, median 44 seconds in, mostly on Skye." |
| 0:50–1:20 | Scroll findings 2 and 3, operator card | "Their shell leans to A — 89% of what they place on sites. And aspas holds the Operator on 45% of defensive rounds, with kills landing after 60 seconds." |
| 1:20–1:55 | Atlas: filters, sides, agents, phases, hover a spot | "Every claim is a filter away. Side, class, agent, round phase, site. Hot spots rank by rounds, not raw count." |
| 1:55–2:20 | Operator view: kill rings, hold spots, timing bars | "The operator profiler: who buys, from where at round start, and the timing of the duel." |
| 2:20–2:45 | Anti-strat cards | "And the answer, in three steps, with named ground — because a scouting tool that stops at the statistic makes the coach do the last mile." |
| 2:45–3:00 | Method page, licence line | "Aggregates only, no raw feed redistributed. Built with GRID data, JetBrains tooling, and a lot of arguing with coordinate frames." |
