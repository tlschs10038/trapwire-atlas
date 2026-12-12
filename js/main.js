/* App shell: data load, selection state, routing, team/map pickers. */

import {
  loadData, data, teamList, teamName, mapList, mapsForTeam, roundsPlayed,
  datasetBadge, cloud9Team, teamList as _tl,
} from "./data.js";
import { renderReport } from "./report.js";
import { renderAtlas } from "./atlas.js";
import { renderOperator } from "./operator.js";
import { renderAntiStrat } from "./antistrat.js";
import { renderMethod } from "./method.js";
import { titleCase } from "./util.js";

export const state = {
  team: null,
  map: null,
  side: "defender",
  view: "report",
  atlas: null,
  op: null,
  listeners: new Set(),
  emit() { for (const fn of this.listeners) fn(this); },
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const VIEWS = {
  report: renderReport,
  atlas: renderAtlas,
  operator: renderOperator,
  antistrat: renderAntiStrat,
  method: renderMethod,
};

async function boot() {
  try {
    await loadData();
  } catch (err) {
    $("#datasetChip").textContent = "dataset failed to load";
    console.error(err);
    return;
  }
  const d = data();
  $("#datasetChip").textContent = datasetBadge();

  // default selection: the opponent with the largest sample, their most-played map
  const teams = teamList();
  const c9 = cloud9Team();
  const ranked = teams
    .filter((t) => !c9 || t.id !== c9.id)
    .map((t) => ({ t, n: mapsForTeam(t.id).reduce((s, m) => s + m.attacker + m.defender, 0) }))
    .sort((a, b) => b.n - a.n);
  state.team = ranked[0].t.id;
  const maps = mapsForTeam(state.team);
  state.map = maps[0].map;

  wire();
  syncPickers();
  route();

  window.addEventListener("hashchange", route);
  window.addEventListener("resize", debounce(() => { if (state.view === "atlas" && state.atlas) state.atlas.resize(); }, 120));
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

function wire() {
  $("#pickTeam").addEventListener("click", () => openPicker("team"));
  $("#pickMap").addEventListener("click", () => openPicker("map"));
  $("#runReport").addEventListener("click", () => {
    if (location.hash !== "#report") location.hash = "#report";
    else renderCurrent();
  });
  $("#picker").addEventListener("click", (e) => {
    if (e.target.id === "picker") closePicker();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePicker(); });
  renderMethodIfReady();
}

function renderMethodIfReady() { /* method view is static-ish; rendered on route */ }

function syncPickers() {
  $("#pickTeamLabel").textContent = teamName(state.team);
  $("#pickMapLabel").textContent = titleCase(state.map);
  $("#stepTeam").textContent = teamName(state.team);
  $("#stepMap").textContent = titleCase(state.map);
  $$("#steps li").forEach((li) => {
    const n = Number(li.dataset.step);
    li.classList.toggle("done", (n === 1 && !!state.team) || (n === 2 && !!state.map));
  });
}


function openPicker(kind) {
  const list = $("#pickerList");
  const button = kind === "team" ? $("#pickTeam") : $("#pickMap");
  list.innerHTML = "";
  const head = document.createElement("div");
  head.className = "head";
  head.textContent = kind === "team" ? "Opponent" : `Map — ${teamName(state.team)}`;
  list.append(head);

  if (kind === "team") {
    const c9 = cloud9Team();
    for (const t of teamList()) {
      const maps = mapsForTeam(t.id);
      const maps_n = new Set(maps.map((m) => m.map)).size;
      const rounds = maps.reduce((s, m) => s + m.attacker + m.defender, 0);
      const b = document.createElement("button");
      b.innerHTML = `<span>${t.name}${c9 && t.id === c9.id ? " <em style='color:#3ef0d0;font-style:normal;font-size:12px'>· self-scout</em>" : ""}</span>
        <small>${maps_n} maps · ${rounds} rounds</small>`;
      b.onclick = () => {
        state.team = t.id;
        const m = mapsForTeam(t.id);
        state.map = m[0]?.map ?? state.map;
        closePicker(); syncPickers(); renderCurrent();
      };
      list.append(b);
    }
  } else {
    for (const m of mapsForTeam(state.team)) {
      const b = document.createElement("button");
      b.innerHTML = `<span>${titleCase(m.map)}</span><small>${m.defender}D · ${m.attacker}A rounds</small>`;
      b.onclick = () => { state.map = m.map; closePicker(); syncPickers(); renderCurrent(); };
      list.append(b);
    }
  }
  $("#picker").hidden = false;
  button.setAttribute("aria-expanded", "true");
}

function closePicker() {
  if ($("#picker").hidden) return;
  $("#picker").hidden = true;
  $("#pickTeam").setAttribute("aria-expanded", "false");
  $("#pickMap").setAttribute("aria-expanded", "false");
}

function route() {
  const view = (location.hash || "#report").slice(1);
  const next = VIEWS[view] ? view : "report";
  state.view = next;
  $$(".tabs a").forEach((a) => a.classList.toggle("on", a.dataset.view === next));
  $$(".view").forEach((v) => { v.hidden = v.id !== `view-${next}`; });
  renderCurrent();
}

export function renderCurrent() {
  if (!VIEWS[state.view]) return;
  VIEWS[state.view](state);
}

boot();
