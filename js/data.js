/* Data layer: loads the aggregate file and answers coach questions from it.
   No framework, no build step. Everything is indexed once on load. */

export const ROLE_COLOR = {
  trap: "#ff5c8a", wall: "#ffa44d", recon: "#4fd8ff",
  smoke: "#a78bfa", stall: "#ffd166", mobility: "#8ef1c0", support: "#9fb0c3",
};
export const ROLE_LABEL = {
  trap: "Traps", wall: "Walls", recon: "Recon",
  smoke: "Smoke", stall: "Stall", mobility: "Mobility", support: "Support",
};
export const ROLE_ORDER = ["trap", "wall", "recon", "smoke", "stall"];

let DATA = null;
const idx = {
  roundsByTeam: new Map(),      // team -> Map("map|side" -> Set(roundKey))
  placementsByTeam: new Map(),  // team -> array
  opRoundsByTeam: new Map(),
  opKillsByTeam: new Map(),
  playersByTeam: new Map(),
};

const key = (m, s) => `${m}|${s}`;

export async function loadData(url = "./data/dataset.json") {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`dataset ${res.status}`);
  DATA = await res.json();
  buildIndex();
  return DATA;
}

export const data = () => DATA;

function buildIndex() {
  idx.roundsByTeam.clear();
  idx.placementsByTeam.clear();
  mapCounts.clear();
  for (const r of DATA.rounds) {
    mapCounts.set(r.m, (mapCounts.get(r.m) || 0) + 1);
    for (const team of [...(r.a || []), ...(r.d || [])]) {
      const side = (r.a || []).includes(team) ? "attacker" : "defender";
      let m = idx.roundsByTeam.get(team);
      if (!m) idx.roundsByTeam.set(team, (m = new Map()));
      const k = key(r.m, side);
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(`${r.g}:${r.r}`);
    }
  }
  for (const p of DATA.placements) {
    if (!idx.placementsByTeam.has(p.t)) idx.placementsByTeam.set(p.t, []);
    idx.placementsByTeam.get(p.t).push(p);
  }
  for (const r of DATA.operator.rounds) {
    if (!idx.opRoundsByTeam.has(r.t)) idx.opRoundsByTeam.set(r.t, []);
    idx.opRoundsByTeam.get(r.t).push(r);
  }
  for (const k of DATA.operator.kills) {
    if (!idx.opKillsByTeam.has(k.t)) idx.opKillsByTeam.set(k.t, []);
    idx.opKillsByTeam.get(k.t).push(k);
  }
  for (const [pid, p] of Object.entries(DATA.players)) {
    if (!idx.playersByTeam.has(p.team)) idx.playersByTeam.set(p.team, []);
    idx.playersByTeam.get(p.team).push({ id: pid, ...p });
  }
}

export function teamList() {
  return Object.entries(DATA.teams)
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
export function teamName(id) { return DATA.teams[id]?.name ?? id; }
export function mapList() {
  return Object.keys(DATA.maps).sort((a, b) => (mapCounts.get(b) || 0) - (mapCounts.get(a) || 0));
}
export function playersOf(team) {
  return (idx.playersByTeam.get(team) || []).slice()
    .sort((a, b) => totalAgentPlays(b) - totalAgentPlays(a));
}
const totalAgentPlays = (p) => Object.values(p.agents || {}).reduce((s, n) => s + n, 0);
export function mainAgent(p) {
  const entries = Object.entries(p.agents || {});
  if (!entries.length) return null;
  return entries.sort((a, b) => b[1] - a[1])[0][0];
}
export function agentIcon(agent) {
  if (!agent) return null;
  const safe = agent === "kay/o" ? "kayo" : agent.replace(/[^a-z0-9-]/gi, "");
  return `./assets/agents/${safe}.png`;
}

export function roundsPlayed(team, map, side) {
  const m = idx.roundsByTeam.get(team);
  if (!m) return 0;
  if (side && side !== "both") return m.get(key(map, side))?.size ?? 0;
  return (m.get(key(map, "attacker"))?.size ?? 0) + (m.get(key(map, "defender"))?.size ?? 0);
}

export function mapsForTeam(team) {
  const m = idx.roundsByTeam.get(team) || new Map();
  const out = new Map();
  for (const [k, set] of m) {
    const [map, side] = k.split("|");
    if (!out.has(map)) out.set(map, { map, attacker: 0, defender: 0 });
    out.get(map)[side] = set.size;
  }
  return [...out.values()].sort((a, b) => (b.attacker + b.defender) - (a.attacker + a.defender));
}

const mapCounts = new Map();

export function query({ team, map, side = "defender", roles = [], agents = [], abilities = [], site = null, phase = "all" }) {
  const all = idx.placementsByTeam.get(team) || [];
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (p.m !== map) continue;
    if (side !== "both" && p.s !== side) continue;
    if (roles.length && !roles.includes(p.k)) continue;
    if (agents.length && !agents.includes(p.a)) continue;
    if (abilities.length && !abilities.includes(p.ab)) continue;
    if (site === "__mid" && p.site) continue;
    if (site && site !== "__mid" && p.site !== site) continue;
    if (phase === "early" && !(p.sec < 20)) continue;
    if (phase === "mid" && !(p.sec >= 20 && p.sec < 40)) continue;
    if (phase === "late" && !(p.sec >= 40)) continue;
    out.push(p);
  }
  return out;
}

export function distinctRounds(points) {
  const set = new Set();
  for (const p of points) set.add(`${p.g}:${p.r}`);
  return set;
}

/* Grid-bucket clustering: returns hot spots with their evidence. */
export function cluster(points, { cell = 46, minCount = 2, top = 8 } = {}) {
  if (!points.length) return [];
  const buckets = new Map();
  for (const p of points) {
    const cx = Math.floor((p.u / 1000) * 1024 / cell);
    const cy = Math.floor((p.v / 1000) * 1024 / cell);
    const k = `${cx}:${cy}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = { n: 0, u: 0, v: 0, rounds: new Set(), points: [], roles: {}, agents: {} }));
    b.n++; b.u += p.u; b.v += p.v; b.rounds.add(`${p.g}:${p.r}`); b.points.push(p);
    b.roles[p.k] = (b.roles[p.k] || 0) + 1;
    if (p.a) b.agents[p.a] = (b.agents[p.a] || 0) + 1;
  }
  const list = [...buckets.values()].filter((b) => b.n >= minCount);
  // merge neighbours with the same dominant role
  const merged = [];
  const used = new Set();
  const cells = [...buckets.entries()];
  for (const [k, b] of cells) {
    if (used.has(k) || b.n < minCount) continue;
    const [cx, cy] = k.split(":").map(Number);
    const domRole = Object.entries(b.roles).sort((a, c) => c[1] - a[1])[0][0];
    const group = { ...b, rounds: new Set(b.rounds), cells: [[cx, cy]] };
    for (const [k2, b2] of cells) {
      if (k2 === k || used.has(k2)) continue;
      const [x2, y2] = k2.split(":").map(Number);
      if (Math.abs(x2 - cx) + Math.abs(y2 - cy) > 1) continue;
      const dom2 = Object.entries(b2.roles).sort((a, c) => c[1] - a[1])[0][0];
      if (dom2 !== domRole) continue;
      group.n += b2.n; group.u += b2.u; group.v += b2.v;
      b2.rounds.forEach((r) => group.rounds.add(r));
      group.points.push(...b2.points);
      for (const [rk, rv] of Object.entries(b2.roles)) group.roles[rk] = (group.roles[rk] || 0) + rv;
      group.cells.push([x2, y2]);
      used.add(k2);
    }
    used.add(k);
    merged.push({
      n: group.n, u: group.u / group.n, v: group.v / group.n,
      rounds: group.rounds.size, roundsList: [...group.rounds], role: domRole,
      agents: group.agents, points: group.points,
      callouts: calloutVotes(group.points),
      sec: median(group.points.map((p) => p.sec)),
    });
  }
  // two pockets with the same name are one pocket to a coach: fold them together
  const byName = new Map();
  for (const c of merged) {
    const name = c.callouts[0]?.[0];
    if (!name) { byName.set(Symbol(), c); continue; }
    const prev = byName.get(name);
    if (!prev) { byName.set(name, c); continue; }
    const roundsSet = new Set([...prev.roundSet || [], ...c.roundSet || []]);
    const n = prev.n + c.n;
    prev.u = (prev.u * prev.n + c.u * c.n) / n;
    prev.v = (prev.v * prev.n + c.v * c.n) / n;
    prev.n = n;
    prev.points = prev.points.concat(c.points);
    prev.rounds = new Set([...prev.roundsList || [], ...c.roundsList || []]).size || prev.rounds + c.rounds;
    prev.roundsList = [...new Set([...(prev.roundsList || []), ...(c.roundsList || [])])];
    prev.agents = { ...prev.agents };
    for (const [k, v] of Object.entries(c.agents)) prev.agents[k] = (prev.agents[k] || 0) + v;
  }
  const list2 = [...byName.values()];
  return list2.sort((a, b) => b.rounds - a.rounds || b.n - a.n).slice(0, top);
}

export function calloutVotes(points) {
  const c = new Map();
  for (const p of points) if (p.co) c.set(p.co, (c.get(p.co) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
}
export function topCallout(points) {
  return calloutVotes(points)[0]?.[0] ?? "unknown ground";
}
export function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
export function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }

/* Which ability pairs with a role for display */
export function abilitiesFor(team, map, roles = []) {
  const all = idx.placementsByTeam.get(team) || [];
  const c = new Map();
  for (const p of all) {
    if (p.m !== map) continue;
    if (roles.length && !roles.includes(p.k)) continue;
    c.set(p.ab, (c.get(p.ab) || 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
}
export function abilityName(id) { return DATA.abilities[id]?.name ?? id; }
export function abilityRole(id) { return DATA.abilities[id]?.role ?? null; }

export function mapMeta(map) { return DATA.maps[map]; }

export function operatorRounds(team, map, side) {
  const rows = idx.opRoundsByTeam.get(team) || [];
  return rows.filter((r) => r.m === map && (side === "both" ? true : r.s === side));
}
export function operatorKills(team, map, side) {
  const rows = idx.opKillsByTeam.get(team) || [];
  return rows.filter((r) => r.m === map && (side === "both" ? true : r.s === side));
}
export function operatorAll(team) {
  return {
    rounds: idx.opRoundsByTeam.get(team) || [],
    kills: idx.opKillsByTeam.get(team) || [],
  };
}

export function cloud9Team() {
  for (const [id, t] of Object.entries(DATA.teams)) if (/^cloud9$/i.test(t.name)) return { id, ...t };
  return null;
}

export function datasetBadge() {
  const m = DATA.meta;
  const rounds = m.rounds.toLocaleString("en-US");
  return `${m.events.join(" · ")} — ${m.games} maps · ${rounds} rounds`;
}
