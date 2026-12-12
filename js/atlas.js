/* Utility atlas: filters, heatmap, hot spots, evidence. */

import {
  query, roundsPlayed, distinctRounds, cluster, pct, teamName, abilityName, ROLE_LABEL,
  ROLE_ORDER, playersOf, agentIcon, mainAgent, mapMeta, median,
} from "./data.js";
import { ROLE_COLOR } from "./data.js";
import { drawBase, drawHeat, drawPoints, drawClusters, drawSites, drawRing, toPx, PLATE } from "./heat.js";
import { titleCase } from "./util.js";
import { primaryRoles } from "./report.js";

const local = {
  side: "defender",
  roles: ["trap", "wall"],
  agents: [],
  phase: "all",
  site: null,
  mode: "heat",
  spots: [],
  selected: -1,
};

let ctx = null, canvas = null, allPoints = [], lastRender = 0;

export function renderAtlas(state) {
  if (!local.touched) local.roles = primaryRoles(state.team, state.map, local.side).roles;
  if (state.atlas) {
    const a = state.atlas;
    if (a.roles) local.roles = a.roles.slice();
    else if (!local.touched) local.roles = primaryRoles(state.team, state.map, local.side).roles;
    if (a.side) local.side = a.side;
    if (a.site !== undefined) local.site = a.site;
    if (a.phase) local.phase = a.phase;
    if (a.agents) { local.agents = a.agents.slice(); local.touched = true; }
    state.atlas = null;
  }
  canvas = document.getElementById("atlasCanvas");
  ctx = canvas.getContext("2d");
  document.getElementById("atlasTitle").textContent =
    `${teamName(state.team)} · ${titleCase(state.map)}`;

  buildFilterUI(state);
  state.atlas = { resize: () => paint(state) };
  paint(state);
}

function buildFilterUI(state) {
  const rolesBox = document.getElementById("rolePills");
  rolesBox.innerHTML = "";
  for (const role of ROLE_ORDER) {
    const b = document.createElement("button");
    b.dataset.role = role;
    b.textContent = ROLE_LABEL[role];
    b.classList.toggle("on", local.roles.includes(role));
    b.onclick = () => {
      local.touched = true;
      local.roles = local.roles.includes(role)
        ? local.roles.filter((r) => r !== role)
        : [...local.roles, role];
      b.classList.toggle("on", local.roles.includes(role));
      paint(state);
    };
    rolesBox.append(b);
  }

  const sidePills = document.getElementById("sidePills");
  [...sidePills.children].forEach((b) => {
    b.classList.toggle("on", b.dataset.side === local.side);
    b.onclick = () => {
      local.side = b.dataset.side;
      [...sidePills.children].forEach((x) => x.classList.toggle("on", x === b));
      paint(state);
    };
  });

  const phasePills = document.getElementById("phasePills");
  [...phasePills.children].forEach((b) => {
    b.classList.toggle("on", b.dataset.phase === local.phase);
    b.onclick = () => {
      local.phase = b.dataset.phase;
      [...phasePills.children].forEach((x) => x.classList.toggle("on", x === b));
      paint(state);
    };
  });

  const sitePills = document.getElementById("sitePills");
  sitePills.innerHTML = "";
  const sites = mapMeta(state.map)?.sites ?? [];
  const anyBtn = document.createElement("button");
  anyBtn.textContent = "Any";
  anyBtn.classList.toggle("on", !local.site);
  anyBtn.onclick = () => { local.site = null; paint(state); };
  sitePills.append(anyBtn);
  const midBtn = document.createElement("button");
  midBtn.textContent = "Mid";
  midBtn.classList.toggle("on", local.site === "mid");
  midBtn.onclick = () => { local.site = local.site === "mid" ? null : "mid"; paint(state); };
  sitePills.append(midBtn);
  for (const s of sites) {
    const b = document.createElement("button");
    b.textContent = `Site ${s.L}`;
    b.classList.toggle("on", local.site === s.L);
    b.onclick = () => { local.site = local.site === s.L ? null : s.L; paint(state); };
    sitePills.append(b);
  }

  // agent row — only agents that played this map for the team
  const agentRow = document.getElementById("agentRow");
  agentRow.innerHTML = "";
  const agentCount = new Map();
  for (const p of query({ team: state.team, map: state.map })) {
    if (p.a) agentCount.set(p.a, (agentCount.get(p.a) || 0) + 1);
  }
  for (const [agent, n] of [...agentCount.entries()].sort((a, b) => b[1] - a[1])) {
    const b = document.createElement("button");
    b.title = `${agent} · ${n} casts`;
    b.classList.toggle("on", local.agents.includes(agent));
    const img = agentIcon(agent);
    b.innerHTML = img ? `<img src="${img}" alt="${agent}" />` : agent.slice(0, 2);
    b.onclick = () => {
      local.agents = local.agents.includes(agent)
        ? local.agents.filter((a) => a !== agent)
        : [...local.agents, agent];
      b.classList.toggle("on", local.agents.includes(agent));
      paint(state);
    };
    agentRow.append(b);
  }

  document.getElementById("resetFilters").onclick = () => {
    local.roles = ["trap", "wall"]; local.agents = []; local.phase = "all";
    local.site = null; local.side = "defender"; local.selected = -1;
    renderAtlas(state);
  };

  const setMode = (mode) => {
    local.mode = mode;
    document.getElementById("atlasMode").classList.toggle("ghost", mode !== "heat");
    document.getElementById("atlasMode").classList.toggle("on", mode === "heat");
    document.getElementById("atlasModeDots").classList.toggle("ghost", mode !== "dots");
    document.getElementById("atlasModeDots").classList.toggle("on", mode === "dots");
    paint(state);
  };
  document.getElementById("atlasMode").onclick = () => setMode("heat");
  document.getElementById("atlasModeDots").onclick = () => setMode("dots");

  if (!canvas.dataset.wired) {
    canvas.dataset.wired = "1";
    canvas.addEventListener("mousemove", (e) => hover(e, state));
    canvas.addEventListener("mouseleave", () => { document.getElementById("atlasTooltip").hidden = true; });
  }
}

async function paint(state) {
  const now = ++lastRender;
  allPoints = query({
    team: state.team, map: state.map, side: local.side,
    roles: local.roles, agents: local.agents, phase: local.phase,
    site: local.site === "mid" ? "__mid" : local.site,
  });
  await drawBase(ctx, state.map, { dim: allPoints.length ? 0.55 : 0.8 });
  if (now !== lastRender) return;
  if (local.mode === "heat") drawHeat(ctx, allPoints, { radius: 15, alpha: 0.9 });
  else drawPoints(ctx, allPoints, { size: 3.2, alpha: 0.8 });
  drawSites(ctx, state.map);

  local.spots = cluster(allPoints, { cell: 48, minCount: 2, top: 10 });
  if (local.mode === "dots") drawClusters(ctx, local.spots, { selected: local.selected });
  if (local.selected >= 0 && local.spots[local.selected]) {
    const s = local.spots[local.selected];
    drawRing(ctx, s.u, s.v, { r: 34 });
  }

  const rounds = local.side === "both"
    ? roundsPlayed(state.team, state.map, "attacker") + roundsPlayed(state.team, state.map, "defender")
    : roundsPlayed(state.team, state.map, local.side);
  const ev = distinctRounds(allPoints);
  document.getElementById("atlasMeta").textContent =
    `${allPoints.length} placements · ${ev.size} rounds · ${pct(ev.size, Math.max(1, rounds))}% of ${rounds} ${local.side === "both" ? "" : local.side + " "}rounds`;
  document.getElementById("atlasScale").textContent = `${teamName(state.team)} · ${local.side === "both" ? "both sides" : local.side} · median ${median(allPoints.map((p) => p.sec)) || 0}s`;

  const legend = document.getElementById("atlasLegend");
  legend.innerHTML = (local.roles.length ? local.roles : ROLE_ORDER)
    .map((r) => `<span><i class="dot ${r}"></i>${ROLE_LABEL[r]}</span>`).join("");

  renderSpots(state);
}

function renderSpots(state) {
  const list = document.getElementById("spotList");
  const chip = document.getElementById("evidenceChip");
  list.innerHTML = "";
  chip.textContent = `${local.spots.length} spots`;
  if (!local.spots.length) {
    list.innerHTML = `<li class="spot"><div><b>No placements</b><small>loosen the filters</small></div></li>`;
    return;
  }
  local.spots.forEach((s, i) => {
    const li = document.createElement("li");
    li.className = "spot" + (i === local.selected ? " on" : "");
    const util = Object.entries(s.points.reduce((a, p) => { a[p.ab] = (a[p.ab] || 0) + 1; return a; }, {}))
      .sort((a, b) => b[1] - a[1])[0];
    li.innerHTML = `<div><b>${s.callouts[0]?.[0] ?? "—"}</b>
      <small>${abilityName(util[0])} · ${s.rounds} rounds · ${s.sec}s</small></div>
      <div class="pct">${s.n}×</div>`;
    li.onclick = () => {
      local.selected = i === local.selected ? -1 : i;
      paint(state);
    };
    list.append(li);
  });
}

function hover(e, state) {
  const tip = document.getElementById("atlasTooltip");
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * PLATE;
  const y = ((e.clientY - rect.top) / rect.height) * PLATE;
  let best = null, bd = 30 * 30;
  for (const s of local.spots) {
    const [sx, sy] = toPx(s);
    const d = (sx - x) ** 2 + (sy - y) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  if (!best) { tip.hidden = true; return; }
  tip.hidden = false;
  tip.innerHTML = `<b>${best.callouts[0]?.[0] ?? "—"}</b>
    <span>${best.floorFallbackLabel || ""}${best.rounds} rounds · ${best.n} placements · ${ROLE_LABEL[best.role] ?? ""}</span>`;
  const left = ((toPx(best)[0] / PLATE) * rect.width) + 14;
  const top = ((toPx(best)[1] / PLATE) * rect.height) - 10;
  tip.style.left = `${Math.min(left, rect.width - 170)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}
