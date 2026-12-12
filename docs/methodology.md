# Method

How a coach's question becomes a number, and where the number stops being trustworthy.

## 1. Input

The official starter repository for the hackathon holds GRID event feeds (JSON Lines, zstd)
for VALORANT and League of Legends. One file is one series (a best-of-N); each line is an
envelope of events, and the events read as sentences: `player-used-ability`,
`player-killed-player`, `team-won-round`, `player-completed-plantBomb`.

VALORANT also ships an **ability supplement**: for every cast, the caster's interpolated 3-D
position, aim vector and velocity, joined to the feed on `grid_event_id`. That supplement is
what makes placement analysis possible at all — the feed alone says only *that* a trapwire was
used.

Scope of this build: `VCT Americas` (Kickoff 2025) — 22 series, 57 maps, 1,193 rounds,
7 maps, 12 teams, patches 10.00 / 10.01.

## 2. Cast → placement point

Two models, both visible in the app's Method page:

| Model | Abilities | Rule |
|---|---|---|
| placed | Tripwire, Alarmbot, Turret, Trademark, Rendezvous, Spycam (place), Owl Drone, Stealth Drone, Prowler, Trailblazer, Wingman, Seekers, Regrowth, Healing Orb | at the caster's position, +0.4–0.8 m along the aim |
| thrown | smokes, molotovs, nets, flashes-as-projectiles, recon bolts | caster position + horizontal aim × a per-ability range (2.0–12.0 m) |

Limits that follow from the data, not from laziness:

- GRID does not record landing points. The supplement README says so explicitly and invites
  inference.
- Line-deployed walls (Viper Toxic Screen, Harbor High Tide, Vyse Shear, Deadlock Barrier
  Mesh) are **excluded from point maps**: a wall is a segment, and one point would libel it.
  They would otherwise dominate a heatmap because they are cast from spawn nearly every round.
- `quality != ok` casts are kept but flagged (99.5% are `ok`; the VCT Americas feeds are 1 Hz,
  so the supplement loosens its own tolerance for them).

## 3. Sites

Bomb plants are clustered per map with k-means (k = 3 for Haven and Lotus, else 2). Each
cluster is labelled with the nearest official site callout, so "A" is A. A placement more than
170 plate-pixels (~17 m) from a site centre is labelled **mid** rather than forced onto the
nearest site; 52% of placements end up there, which is why the app reports site share *and*
mid share together.

## 4. World → minimap

The minimap plate is drawn in the game's minimap frame, rotated against the world frame the
feed reports, and the plate does not start at world origin. Riot publishes a per-map scale
(`xMultiplier`), which fixes magnitude; orientation and offset are solved from the data:

```
for axis orientation (8 combinations) × small scale factors:
    project every observed position
    score = fraction landing on walkable plate pixels × fraction inside the plate
take the best; then refine the offset on a 2-px grid
```

Observed fit: Split 1.00, Pearl 0.95, Lotus 1.00, Bind 0.82, Haven 0.97, Fracture 1.00,
Abyss 0.97 of sampled positions on walkable ground. All seven maps converge on the same
orientation, which is the real confirmation.

## 5. Round time

`segment.startedAt` is the live-round start (the buy phase runs before it), so
`t = occurredAt − startedAt`. Casts before the live round clamp to 0; anything past 130 s is
dropped as a feed artefact. Median placement lands at 49 s into the round.

## 6. Operator

- **Hold**: a player whose round-start inventory has `operator` equipped. Round-start snapshots
  arrive at freeze time and at round start, which is exactly when a buy is visible.
- **Kill**: a `player-killed-player` event whose weapon delta is `operator`, with the killer's
  position and round second.
- A player who picks one up mid-round, or buys it later in a half, is not counted as a buyer —
  the profiler measures *possession*, not *presence*.

## 7. Aggregation and claims

The browser receives 19,560 placement records with team, map, side, agent, ability, class,
round second, site and callout. Everything else is derived per interaction:

- **Rounds** = distinct `(game, round)` with at least one matching placement — the denominator
  behind any claim, always printed.
- **Hot spots** = grid buckets of 40 px merged with orthogonal neighbours of the same dominant
  class, ranked by rounds rather than raw count, so a 12-round habit outranks three one-off
  placements.
- **Findings** pick the utility class that carries the story for that team and map (traps if
  they are there, otherwise recon, smoke or stall), then choose a claim the sample supports:
  a pocket, a site lean, a timing habit, or the operator.

## 8. What would make the next version better

1. Reconstruct landing points from damage events per ability (fit a throw model), instead of a
   fixed range. Trapwires would gain the most from wall geometry.
2. Track positions through the round (not only at round start) to turn "hold spot" into a real
   angle profile with time windows.
3. Site polygons instead of radii, so "mid" becomes "mid, ramp, and the connector".
4. Live ingestion: watch a series, emit the report within minutes of map end.
