/* The three-click report: one opponent, one map, one page a coach can read fast. */

import {
  query, roundsPlayed, distinctRounds, cluster, pct, median, teamName, abilityName,
  operatorRounds, operatorKills, playersOf, mainAgent, agentIcon, mapMeta, topCallout,
} from "./data.js";
import { drawBase, drawHeat, drawSites, toPx, PLATE } from "./heat.js";
import { titleCase, cap, bucketOf } from "./util.js";

const ROLE_WORD = {
  trap: "placeable trap utility",
  wall: "wall utility",
  recon: "recon utility",
  smoke: "smoke",
  stall: "stall utility",
};

/* Pick the utility class that actually carries the story for this team/map. */
export function primaryRoles(team, map, side = "defender") {
  const counts = new Map();
  for (const p of query({ team, map, side, roles: ["trap", "wall", "recon", "smoke", "stall"] })) {
    counts.set(p.k, (counts.get(p.k) || 0) + 1);
  }
  const traps = (counts.get("trap") || 0) + (counts.get("wall") || 0);
  if (traps >= 6) return { roles: ["trap", "wall"], word: "placeable trap utility", label: "traps" };
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { roles: ["trap", "wall"], word: "utility", label: "utility" };
  const top = ranked[0][0];
  return { roles: [top], word: `${ROLE_WORD[top] ?? top}`, label: `${top} utility` };
}

export function buildFindings(team, map) {
  const out = [];
  const defRounds = roundsPlayed(team, map, "defender");
  const atkRounds = roundsPlayed(team, map, "attacker");
  const primary = primaryRoles(team, map, "defender");

  const trapPts = query({ team, map, side: "defender", roles: primary.roles });
  const trapRounds = distinctRounds(trapPts);
  const spots = cluster(trapPts, { cell: 52, minCount: 2, top: 12 });

  // 1 — the pocket they set up in
  let pocketSite = null;
  if (spots.length) {
    const s = spots[0];
    const siteCount = new Map();
    for (const p of s.points) if (p.site) siteCount.set(p.site, (siteCount.get(p.site) || 0) + 1);
    pocketSite = [...siteCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const call = s.callouts[0]?.[0] ?? "a fixed pocket";
    const agents = Object.entries(s.agents).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([a]) => cap(a));
    out.push({
      title: s.rounds / Math.max(1, defRounds) > 0.8
        ? `Almost their whole defensive ${primary.label} sits on <b>${call}</b> — ${s.rounds} of ${defRounds} rounds`
        : `${call} is the pocket: <b>${s.rounds} of ${defRounds}</b> defensive rounds put ${primary.label} in one spot`,
      body: `Median set-up time ${s.sec}s into the round${agents.length ? `, mostly on ${agents.join(" and ")}` : ""}. ` +
        `A set-up this repeatable is a checklist for the entry, not a surprise.`,
      evidence: [
        { label: `${s.rounds}/${defRounds} rounds`, strong: s.rounds / Math.max(1, defRounds) >= 0.3 },
        { label: `${pct(s.rounds, defRounds)}% of defensive rounds` },
        { label: `median ${s.sec}s` },
      ],
      goto: { view: "atlas", roles: primary.roles, side: "defender", u: s.u, v: s.v },
    });
  }

  // 2 — where their shell actually leans (site share, only when the split is real)
  if (trapPts.length) {
    const bySite = new Map();
    for (const p of trapPts) if (p.site) bySite.set(p.site, (bySite.get(p.site) || 0) + 1);
    const ranked = [...bySite.entries()].sort((a, b) => b[1] - a[1]);
    const totalSite = ranked.reduce((s2, [, n]) => s2 + n, 0);
    const mid = trapPts.filter((p) => !p.site).length;
    const [site, n] = ranked[0] ?? [null, 0];
    const second = ranked[1];
    const sameAsPocket = site && pocketSite && site === pocketSite;
    if (site && !sameAsPocket && totalSite >= 8 && (!second || n / Math.max(1, second[1]) >= 1.35)) {
      out.push({
        title: `Site ${site} takes <b>${pctRatio(n, totalSite)}</b> of the utility they place on sites`,
        body: `${second ? `Site ${second[0]} gets ${pctRatio(second[1], totalSite)}` : "The other site is barely covered"}, ` +
          `and ${pct(mid, trapPts.length)}% of everything else sits mid. Score the light site first, then rotate into the shell.`,
        evidence: [
          { label: `${totalSite} site placements` },
          { label: `${pct(mid, trapPts.length)}% mid` },
          { label: `${trapRounds.size} rounds with utility`, strong: trapRounds.size >= 10 },
        ],
        goto: { view: "atlas", roles: primary.roles, side: "defender", site },
      });
    } else {
      const byAgent = new Map();
      for (const p of trapPts) if (p.a) byAgent.set(p.a, (byAgent.get(p.a) || 0) + 1);
      const [agent, an] = [...byAgent.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
      if (agent) {
        out.push({
          title: `${cap(agent)} carries <b>${pctRatio(an, trapPts.length)}</b> of their defensive ${primary.word}`,
          body: `Utility is spread across the map rather than stacked on one site, so the read is the agent, not the ground: ` +
            `kill the ${cap(agent)} early and the set-up loses its shape.`,
          evidence: [{ label: `${an} placements` }, { label: `${trapPts.length} total` }],
          goto: { view: "atlas", roles: primary.roles, side: "defender", agents: [agent] },
        });
      }
    }
  }

  // 3 — the timing that gives them away, or the operator
  const op = operatorProfile(team, map, "defender");
  // One buy in forty rounds is noise, not a read: claim the operator profile only
  // when the sample can carry the sentence.
  const opSample = !!(op && op.top && (op.top.rounds >= 3 || op.top.kills >= 3));
  if (opSample) {
    const roundWord = `${op.top.rounds} ${op.top.rounds === 1 ? "round" : "rounds"}`;
    const killWord = `${op.top.kills} operator ${op.top.kills === 1 ? "kill" : "kills"}`;
    out.push({
      title: `<b>${op.top.player}</b> is the Operator on defense — ${roundWord}, ${killWord}`,
      body: `Most operator contact comes around <b>${op.top.bucket}</b> into the round near ${op.top.callout}. ` +
        `Trade it with a flash entry or force the buy off with a pistol bonus.`,
      evidence: [
        { label: `${pct(op.top.rounds, defRounds)}% of defensive rounds` },
        { label: killWord, strong: op.top.kills >= 5 },
        { label: op.top.agent ? cap(op.top.agent) : "operator" },
      ],
      goto: { view: "operator", side: "defender" },
    });
  } else if (trapPts.length) {
    const early = trapPts.filter((p) => p.sec < 20).length;
    const late = trapPts.filter((p) => p.sec >= 40).length;
    out.push({
      title: early > late
        ? `They commit their utility <b>early</b>: ${pct(early, trapPts.length)}% goes down before the 20-second mark`
        : `Their utility is <b>reactive</b>: ${pct(late, trapPts.length)}% lands after 40 seconds`,
      body: early > late
        ? `Early utility means a slow default loses nothing — walk into the pocket, make the trap fire, then re-take the space with numbers.`
        : `Reactive utility means the first contact pulls it out. Fake once, hold the rotator, hit the second site.`,
      evidence: [
        { label: `${trapPts.length} placements` },
        { label: `median ${median(trapPts.map((p) => p.sec))}s` },
      ],
      goto: { view: "atlas", roles: primary.roles, side: "defender", phase: early > late ? "early" : "late" },
    });
  }

  // 4 — attack side read, if they have one
  if (atkRounds >= 4) {
    const atkPts = query({ team, map, side: "attacker", roles: ["smoke", "recon"] });
    const ar = distinctRounds(atkPts);
    if (ar.size) {
      const bySite = new Map();
      for (const p of atkPts) bySite.set(p.site, (bySite.get(p.site) || 0) + 1);
      const [site, n] = [...bySite.entries()].sort((a, b) => b[1] - a[1])[0];
      out.push({
        title: `On attack they spend <b>${pctRatio(n, atkPts.length)}</b> of their recon and smoke on site ${site}`,
        body: `Sample is ${ar.size} attack rounds — treat it as a lean, not a law. Watch the first two executes before you commit the read.`,
        evidence: [
          { label: `${ar.size}/${atkRounds} attack rounds` },
          { label: `${atkPts.length} placements` },
        ],
        goto: { view: "atlas", roles: ["recon", "smoke"], side: "attacker", site },
      });
    }
  }

  return out.slice(0, 3);
}

const pctRatio = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : "0%");


export function operatorProfile(team, map, side) {
  const rounds = operatorRounds(team, map, side);
  const kills = operatorKills(team, map, side);
  if (!rounds.length && !kills.length) return null;
  const byPlayer = new Map();
  for (const r of rounds) {
    const e = byPlayer.get(r.p) || { rounds: 0, kills: 0, callouts: new Map(), secs: [] };
    e.rounds++;
    byPlayer.set(r.p, e);
  }
  for (const k of kills) {
    const e = byPlayer.get(k.p) || { rounds: 0, kills: 0, callouts: new Map(), secs: [] };
    e.kills++;
    e.callouts.set(k.co, (e.callouts.get(k.co) || 0) + 1);
    e.secs.push(k.sec);
    byPlayer.set(k.p, e);
  }
  const list = [...byPlayer.entries()]
    .map(([pid, e]) => {
      const player = playersOf(team).find((p) => p.id === pid);
      const callout = [...e.callouts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
      return {
        player: player?.name ?? `player ${pid}`,
        agent: player ? mainAgent(player) : null,
        icon: player ? agentIcon(mainAgent(player)) : null,
        rounds: e.rounds, kills: e.kills, callout,
        bucket: e.secs.length ? bucketOf(median(e.secs)) : "0–20s",
      };
    })
    .sort((a, b) => b.kills - a.kills || b.rounds - a.rounds);
  return { top: list[0], list };
}


export async function renderReport(state) {
  const { team, map } = state;
  const grid = document.getElementById("reportGrid");
  const empty = document.getElementById("reportEmpty");
  const findings = buildFindings(team, map);
  const defRounds = roundsPlayed(team, map, "defender");
  const atkRounds = roundsPlayed(team, map, "attacker");

  document.getElementById("reportTitle").innerHTML =
    `${teamName(team)} on ${titleCase(map)}`;
  document.getElementById("reportLede").textContent =
    `${defRounds} defensive and ${atkRounds} attacking rounds of the opponent's recorded season, reduced to the three things worth telling the team.`;
  document.getElementById("findingScope").textContent = `${defRounds + atkRounds} rounds`;

  const list = document.getElementById("findingList");
  list.innerHTML = "";
  findings.forEach((f, i) => {
    const li = document.createElement("li");
    li.className = "finding";
    li.innerHTML = `
      <div class="rank">0${i + 1}</div>
      <div>
        <h3>${f.title}</h3>
        <p>${f.body}</p>
        <div class="evidence">${f.evidence.map((e) => `<span class="ev${e.strong ? " strong" : ""}">${e.label}</span>`).join("")}</div>
      </div>
      <button class="go" type="button">Open in atlas</button>`;
    li.querySelector(".go").addEventListener("click", () => {
      state.atlas = { ...(state.atlas || {}), roles: f.goto.roles || [], side: f.goto.side, site: f.goto.site || null, phase: f.goto.phase || "all", focus: f.goto.u != null ? { u: f.goto.u, v: f.goto.v } : null };
      location.hash = `#${f.goto.view}`;
    });
    list.append(li);
  });

  grid.hidden = findings.length === 0;
  empty.hidden = findings.length !== 0;

  // operator mini panel
  const opBox = document.getElementById("reportOperator");
  const op = operatorProfile(team, map, "defender") || operatorProfile(team, map, "both");
  opBox.innerHTML = "";
  if (!op) {
    opBox.innerHTML = `<p class="fineprint">No Operator bought in the recorded defensive rounds on this map.</p>`;
  } else {
    const denom = Math.max(1, defRounds);
    for (const row of op.list.slice(0, 3)) {
      const el = document.createElement("div");
      el.className = "op-card";
      el.innerHTML = `
        ${row.icon ? `<img src="${row.icon}" alt="${row.agent ?? ""}" />` : ""}
        <div class="who"><b>${row.player}</b><small>${row.agent ? cap(row.agent) : "—"} · ${row.callout}</small>
          <div class="bar"><i style="width:${Math.min(100, Math.round((row.rounds / denom) * 100))}%"></i></div>
        </div>
        <div class="num">${Math.round((row.rounds / denom) * 100)}%</div>`;
      opBox.append(el);
    }
    opBox.insertAdjacentHTML("beforeend",
      `<p class="fineprint">Share of the opponent's ${defRounds} defensive rounds where the operator was held at round start.</p>`);
  }

  // map thumbnail
  const canvas = document.getElementById("reportMap");
  await paintThumb(canvas, team, map);

  // callout table
  const tbody = document.querySelector("#calloutTable tbody");
  const pts = query({ team, map, side: "defender", roles: ["trap", "wall", "recon", "smoke", "stall"] });
  const spots = cluster(pts, { cell: 60, minCount: 3, top: 6 });
  tbody.innerHTML = "";
  if (!spots.length) tbody.innerHTML = `<tr><td colspan="3"><em>Not enough defensive utility on this map.</em></td></tr>`;
  for (const s of spots) {
    const tr = document.createElement("tr");
    const util = Object.entries(s.points.reduce((acc, p) => { acc[p.ab] = (acc[p.ab] || 0) + 1; return acc; }, {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([ab]) => abilityName(ab)).join(" · ");
    tr.innerHTML = `<td>${s.callouts[0]?.[0] ?? "—"}</td><td><em>${util}</em></td><td class="num">${s.rounds}</td>`;
    tbody.append(tr);
  }
}

async function paintThumb(canvas, team, map) {
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.height = PLATE;
  await drawBase(ctx, map, { dim: 0.5 });
  const primary = primaryRoles(team, map, "defender");
  const pts = query({ team, map, side: "defender", roles: primary.roles });
  drawHeat(ctx, pts, { radius: 26, alpha: 1 });
  drawSites(ctx, map);
}
