/* Method page: provenance, the placement model, what the numbers mean. */

import { data, abilityName, abilityRole } from "./data.js";

export function renderMethod() {
  const d = data();
  const kv = document.getElementById("methodData");
  const m = d.meta;
  kv.innerHTML = `
    <dt>Source</dt><dd>${m.source}</dd>
    <dt>Events</dt><dd>${m.events.join(", ")}</dd>
    <dt>Series</dt><dd>${m.series} (${m.games} maps, ${m.rounds.toLocaleString("en-US")} rounds)</dd>
    <dt>Patches</dt><dd>${m.patches.map(([p, n]) => `${p} (${n} maps)`).join(", ")}</dd>
    <dt>Generated</dt><dd>${m.generated.replace("T", " ").replace("+00:00", " UTC")}</dd>
    <dt>Placement records</dt><dd>${d.placements.length.toLocaleString("en-US")}</dd>
    <dt>Operator records</dt><dd>${d.operator.rounds.length} round-start holds · ${d.operator.kills.length} kills</dd>`;

  const tb = document.querySelector("#modelTable tbody");
  const groups = new Map();
  for (const [id, a] of Object.entries(d.abilities)) {
    const k = `${a.role}|${a.kind}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a.name);
  }
  tb.innerHTML = "";
  const model = {
    place: "lands at the caster's feet (bots, trips, cameras, walls)",
    throw: "projected along the caster's aim by a per-ability range",
  };
  for (const [k, names] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const [role, kind] = k.split("|");
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${role}</td><td><em>${model[kind]}</em></td><td>${names.slice(0, 6).join(", ")}${names.length > 6 ? ` +${names.length - 6}` : ""}</td>`;
    tb.append(tr);
  }
}
