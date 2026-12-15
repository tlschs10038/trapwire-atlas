/* Operator profiler: who buys it, where they set up, when the duel happens. */

import { operatorRounds, operatorKills, roundsPlayed, playersOf, mainAgent, agentIcon, pct, teamName, mapMeta, median } from "./data.js";
import { drawBase, drawHeat, drawPoints, drawSites, drawCalloutLabels, toPx, PLATE } from "./heat.js";
import { titleCase, bucketOf, cap } from "./util.js";

const local = { player: null, layer: "kills" };
let ctx, canvas, roster = [], holdRows = [], killRows = [];

export async function renderOperator(state) {
  canvas = document.getElementById("opCanvas");
  ctx = canvas.getContext("2d");
  document.getElementById("opTitle").textContent = `Operator profiler · ${teamName(state.team)} on ${titleCase(state.map)}`;

  const side = "defender";
  const rounds = operatorRounds(state.team, state.map, "both");
  const kills = operatorKills(state.team, state.map, "both");
  holdRows = operatorRounds(state.team, state.map, side);
  killRows = kills;

  // roster from both sides, ranked by operator usage
  const byPlayer = new Map();
  for (const r of rounds) {
    const e = byPlayer.get(r.p) || new Map();
    e.set(r.s, (e.get(r.s) || 0) + 1);
    byPlayer.set(r.p, e);
  }
  for (const k of kills) if (!byPlayer.has(k.p)) byPlayer.set(k.p, new Map());

  const players = playersOf(state.team);
  roster = [...byPlayer.entries()].map(([pid, sides]) => {
    const p = players.find((x) => x.id === pid);
    const k = kills.filter((x) => x.p === pid);
    const setup = rounds.filter((x) => x.p === pid);
    return {
      id: pid,
      name: p?.name ?? pid,
      agent: p ? mainAgent(p) : null,
      icon: p ? agentIcon(mainAgent(p)) : null,
      rounds: setup.length,
      kills: k.length,
      secs: k.map((x) => x.sec),
      callouts: countBy(k.map((x) => x.co)),
      sites: countBy(k.map((x) => x.site)),
    };
  }).sort((a, b) => b.kills - a.kills || b.rounds - a.rounds);

  if (!local.player || !roster.some((r) => r.id === local.player)) {
    local.player = roster[0]?.id ?? null;
  }
  paintPlayers(state);
  wireLayers(state);
  paint(state);
}

function countBy(arr) {
  const m = new Map();
  for (const v of arr) if (v != null) m.set(v, (m.get(v) || 0) + 1);
  return m;
}

function paintPlayers(state) {
  const box = document.getElementById("opPlayers");
  box.innerHTML = "";
  const totalDef = roundsPlayed(state.team, state.map, "defender");
  if (!roster.length) {
    box.innerHTML = `<p class="fineprint">No Operator was bought by ${teamName(state.team)} in the recorded rounds on this map. The profiler needs at least one buyer.</p>`;
    return;
  }
  for (const r of roster) {
    const el = document.createElement("div");
    el.className = "op-card" + (r.id === local.player ? " on" : "");
    el.innerHTML = `
      ${r.icon ? `<img src="${r.icon}" alt="" />` : ""}
      <div class="who"><b>${r.name}</b>
        <small>${r.agent ? cap(r.agent) : "—"} · ${r.rounds === 1 ? "1 round" : `${r.rounds} rounds`} held</small>
        <div class="bar"><i style="width:${Math.min(100, Math.round((r.rounds / Math.max(1, totalDef)) * 100))}%"></i></div>
      </div>
      <div class="num">${r.kills}<small style="display:block;font-size:10px;color:var(--ink-3)">${r.kills === 1 ? "kill" : "kills"}</small></div>`;
    el.onclick = () => { local.player = r.id; paintPlayers(state); paint(state); };
    box.append(el);
  }
}

function wireLayers(state) {
  const kBtn = document.getElementById("opLayerKills");
  const hBtn = document.getElementById("opLayerHolds");
  const sync = () => {
    kBtn.classList.toggle("ghost", local.layer !== "kills");
    kBtn.classList.toggle("on", local.layer === "kills");
    hBtn.classList.toggle("ghost", local.layer !== "holds");
    hBtn.classList.toggle("on", local.layer === "holds");
    paint(state);
  };
  kBtn.onclick = () => { local.layer = "kills"; sync(); };
  hBtn.onclick = () => { local.layer = "holds"; sync(); };
  sync();
}

async function paint(state) {
  await drawBase(ctx, state.map, { dim: 0.55 });
  const player = roster.find((r) => r.id === local.player);
  const rows = local.layer === "kills"
    ? killRows.filter((r) => r.p === local.player)
    : holdRows.filter((r) => r.p === local.player);
  if (local.layer === "kills") {
    drawHeat(ctx, rows, { radius: 22, alpha: 0.35 });
    ctx.save();
    for (const r of rows) {
      const [x, y] = toPx(r);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,77,109,.22)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(255,120,150,.95)";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
    ctx.restore();
  } else {
    drawHeat(ctx, rows, { radius: 20, alpha: 0.6 });
    drawPoints(ctx, rows.map((r) => ({ ...r, k: "recon" })), { size: 3.4, alpha: 0.7 });
  }
  drawSites(ctx, state.map);

  const totalDef = roundsPlayed(state.team, state.map, "defender");
  document.getElementById("opMeta").textContent = player
    ? `${player.name} · ${rows.length} ${local.layer === "kills"
      ? (rows.length === 1 ? "operator kill" : "operator kills")
      : (rows.length === 1 ? "round-start hold" : "round-start holds")} · ${pct(player.rounds, Math.max(1, totalDef))}% of ${totalDef} defensive rounds held it`
    : "—";
  document.getElementById("opLegend").innerHTML = local.layer === "kills"
    ? `<span><i class="dot trap"></i>operator kill · one ring per kill</span><span>dotted circle = bomb site</span>`
    : `<span><i class="dot recon"></i>round-start setup positions</span>`;

  paintTiming(state, player);
}

function paintTiming(state, player) {
  const box = document.getElementById("opTiming");
  const buckets = ["0–20s", "20–40s", "40–60s", "60s+"];
  const counts = buckets.map((b) => (player?.secs || []).filter((s) => bucketOf(s) === b).length);
  const max = Math.max(1, ...counts);
  box.innerHTML = `<div class="tbar">${buckets.map((b, i) => `
      <div class="col"><span>${counts[i]}</span><i style="height:${Math.round((counts[i] / max) * 100)}%"></i><span>${b}</span></div>`).join("")}</div>`;
  const note = document.getElementById("opTimingNote");
  if (player && player.secs.length) {
    const med = median(player.secs);
    note.textContent = `Median operator kill at ${med}s into the round (${player.secs.length === 1 ? "1 kill" : `${player.secs.length} kills`}). ` +
      `Most contact lands in the ${bucketOf(med)} window — that is when the entry has to be ready to trade.`;
  } else {
    note.textContent = "No operator kills recorded for this player on this map yet.";
  }
}

