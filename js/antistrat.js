/* Counter-plan: turns repeated patterns into three-step answers a coach can call. */

import {
  query, roundsPlayed, distinctRounds, cluster, pct, teamName, abilityName, mapMeta, median,
} from "./data.js";
import { ROLE_LABEL } from "./data.js";
import { operatorProfile } from "./report.js";
import { titleCase } from "./util.js";

function neighbours(map, callout, n = 3) {
  const meta = mapMeta(map);
  if (!meta?.callouts || !callout) return [];
  const base = meta.callouts.find(([name]) => name === callout);
  if (!base) return [];
  return meta.callouts
    .map(([name, u, v]) => ({ name, d: Math.hypot(u - base[1], v - base[2]) }))
    .filter((c) => c.name !== callout)
    .sort((a, b) => a.d - b.d)
    .slice(0, n)
    .map((c) => c.name);
}

export function renderAntiStrat(state) {
  const grid = document.getElementById("antiGrid");
  const { team, map } = state;
  const defRounds = roundsPlayed(team, map, "defender");
  const atkRounds = roundsPlayed(team, map, "attacker");
  grid.innerHTML = "";

  const defPts = query({ team, map, side: "defender", roles: ["trap", "wall", "recon"] });
  const spots = cluster(defPts, { cell: 54, minCount: 3, top: 6 });

  const cards = [];
  for (const s of spots.slice(0, 3)) {
    const call = s.callouts[0]?.[0] ?? "that pocket";
    const near = neighbours(map, call);
    const util = Object.entries(s.points.reduce((a, p) => { a[p.ab] = (a[p.ab] || 0) + 1; return a; }, {}))
      .sort((a, b) => b[1] - a[1])[0];
    const share = pct(s.rounds, Math.max(1, defRounds));
    const steps = [];
    if (util) steps.push(`<b>Trigger it on purpose.</b> ${abilityName(util[0])} at ${call} fires for ${share}% of their defensive rounds — walk one player into range behind cover and let it spend itself.`);
    if (near[0]) steps.push(`<b>Re-clear from ${near[0]}.</b> That is the closest ground with line into ${call}; a recon bolt or a drone from there sees the setup without crossing the pocket.`);
    if (near[1]) steps.push(`<b>Trade the rotator.</b> Once ${call} is broken their first rotate comes from ${near[1]} — hold one player there while the entry goes.`);
    cards.push({
      tag: `${ROLE_LABEL[s.role] ?? "utility"} · ${s.rounds} rounds`,
      title: `Clear ${call} before the entry`,
      body: `${s.n} placements inside one pocket, median ${s.sec}s into the round. ` +
        `It is the same set-up every time, which means it is also the same thing to break.`,
      evidence: [
        `${s.rounds}/${defRounds} defensive rounds (${share}%)`,
        `${s.n} placements`,
        `${Object.keys(s.agents ?? {}).length || (s.agents?.size ?? 0)} agents used`,
      ],
      steps,
    });
  }

  const op = operatorProfile(team, map, "defender");
  if (op?.top && op.top.kills >= 3) {
    cards.push({
      tag: `Operator · ${op.top.kills} kills`,
      title: `Take ${op.top.callout} away from ${op.top.player}`,
      body: `${op.top.player} holds the Operator on ${pct(op.top.rounds, Math.max(1, defRounds))}% of defensive rounds and takes the duel around ${op.top.bucket} near ${op.top.callout}.`,
      evidence: [`${op.top.rounds} rounds with operator`, `${op.top.kills} operator kills`],
      steps: [
        `<b>Pre-flash the angle.</b> Two flashes back to back from the entry, one for the operator shot, one for the swing.`,
        `<b>Or skip it.</b> Open the other site first and let the operator hold a lane that never sees a body.`,
        `<b>Force the economy.</b> A saved rifle round costs them the operator buy on the next one — that is a round to take space for free.`,
      ],
    });
  }

  if (atkRounds >= 4) {
    const atkPts = query({ team, map, side: "attacker", roles: ["smoke", "recon", "trap", "wall"] });
    const aspots = cluster(atkPts, { cell: 58, minCount: 3, top: 3 });
    const a = aspots[0];
    if (a) {
      const call = a.callouts[0]?.[0] ?? "their entry lane";
      cards.push({
        tag: `Attack · ${a.rounds} rounds`,
        title: `Stack the read on ${call}`,
        body: `Their attacking utility concentrates on ${call}. One player who holds that lane early wins the first contact more often than not.`,
        evidence: [`${a.rounds}/${atkRounds} attack rounds`, `${a.n} placements`, `median ${a.sec}s`],
        steps: [
          `<b>Put the anchor on ${call} first.</b> That is where the execute starts.`,
          `<b>Keep a re-take util for ${neighbours(map, call)[0] ?? "the lane behind"}.</b> Their site hit follows the smoke, so the retake has to come from outside it.`,
          `<b>Log their first-10-seconds look.</b> If the smoke lands before the recon, they clear from the smoke — pre-aim the smoke edge.`,
        ],
      });
    }
  }

  if (!cards.length) {
    grid.innerHTML = `<div class="card anti"><h3>Not enough rounds on this map</h3>
      <p>Pick a map with more recorded rounds for ${teamName(team)}, or widen the sample by choosing another opponent map.</p></div>`;
    return;
  }

  for (const c of cards) {
    const el = document.createElement("article");
    el.className = "card anti";
    el.innerHTML = `
      <div class="tag">${c.tag}</div>
      <h3>${c.title}</h3>
      <p>${c.body}</p>
      <div class="evrow">${c.evidence.map((e) => `<span class="chip">${e}</span>`).join("")}</div>
      <ol>${c.steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
    grid.append(el);
  }

  const caution = document.createElement("article");
  caution.className = "card anti";
  caution.innerHTML = `<div class="tag">Sample</div><h3>How firm is this?</h3>
    <p>${defRounds} defensive and ${atkRounds} attacking rounds for ${teamName(team)} on ${titleCase(map)}.
    Anything under 10 rounds is a lean; anything over 25 is a habit. Check the Atlas before you build a whole game plan on one card.</p>`;
  grid.append(caution);
}
