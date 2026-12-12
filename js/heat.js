/* Map rendering: minimap plate + heat / point / cluster layers.
   Written against the 1024×1024 plates the ingest calibrates against. */

import { ROLE_COLOR, mapMeta } from "./data.js";

const PLATE = 1024;
const imgCache = new Map();

export function loadPlate(map) {
  if (imgCache.has(map)) return imgCache.get(map);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`plate ${map}`));
    img.src = `./assets/maps/${map}.png`;
  });
  imgCache.set(map, p);
  return p;
}

export function toPx(p) { return [ (p.u / 1000) * PLATE, (p.v / 1000) * PLATE ]; }

function rampColor(t) {
  // 0 → cyan-blue, 0.45 → green, 0.7 → amber, 1 → rose
  const stops = [
    [0.0, [24, 120, 170]],
    [0.35, [62, 240, 208]],
    [0.6, [255, 209, 102]],
    [0.82, [255, 138, 76]],
    [1.0, [255, 77, 109]],
  ];
  let a = stops[0], b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
  }
  const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return a[1].map((v, i) => Math.round(v + (b[1][i] - v) * f));
}

const heatBuf = document.createElement("canvas");
heatBuf.width = heatBuf.height = 160;
const heatCtx = heatBuf.getContext("2d");

/* Draws the plate. Returns the plate image for callers that need dims. */
export async function drawBase(ctx, map, { dim = 0.82, tint = "#7d93ad" } = {}) {
  const img = await loadPlate(map);
  ctx.save();
  ctx.clearRect(0, 0, PLATE, PLATE);
  ctx.fillStyle = "#04070b";
  ctx.fillRect(0, 0, PLATE, PLATE);
  ctx.globalAlpha = Math.min(1, dim + 0.3);
  try { ctx.filter = "saturate(.12) brightness(1.55) contrast(1.02)"; } catch {}
  ctx.drawImage(img, 0, 0, PLATE, PLATE);
  try { ctx.filter = "none"; } catch {}
  ctx.globalAlpha = 1;
  if (tint) {
    // push the plate into the interface palette instead of leaving it grey,
    // then pull it back down so the heat layer stays the brightest thing
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, PLATE, PLATE);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgba(4,7,11,.28)";
    ctx.fillRect(0, 0, PLATE, PLATE);
  }
  ctx.restore();
  return img;
}

export function drawHeat(ctx, points, { radius = 9, alpha = 0.9, weight = 1 } = {}) {
  if (!points.length) return;
  const bufRes = heatBuf.width;
  const scale = bufRes / PLATE;
  heatCtx.clearRect(0, 0, bufRes, bufRes);
  heatCtx.globalCompositeOperation = "lighter";
  const r = Math.max(2, radius * scale);
  for (const p of points) {
    const [x, y] = toPx(p);
    const g = heatCtx.createRadialGradient(x * scale, y * scale, 0, x * scale, y * scale, r);
    g.addColorStop(0, "rgba(255,255,255,0.20)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    heatCtx.fillStyle = g;
    heatCtx.beginPath();
    heatCtx.arc(x * scale, y * scale, r, 0, Math.PI * 2);
    heatCtx.fill();
  }
  // colourise
  const img = heatCtx.getImageData(0, 0, bufRes, bufRes);
  const d = img.data;
  let max = 1;
  for (let i = 3; i < d.length; i += 4) if (d[i] > max) max = d[i];
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i + 3] / max;
    if (v <= 0.02) { d[i + 3] = 0; continue; }
    const t = Math.pow(v, 0.72);
    const [r2, g2, b2] = rampColor(t);
    d[i] = r2; d[i + 1] = g2; d[i + 2] = b2;
    d[i + 3] = Math.round(235 * Math.min(1, t * 1.5) * alpha);
  }
  heatCtx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(heatBuf, 0, 0, PLATE, PLATE);
  ctx.restore();
}

export function drawPoints(ctx, points, { size = 3.4, alpha = 0.75 } = {}) {
  ctx.save();
  for (const p of points) {
    const [x, y] = toPx(p);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ROLE_COLOR[p.k] || "#fff";
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawClusters(ctx, clusters, { selected = -1 } = {}) {
  ctx.save();
  ctx.textBaseline = "middle";
  clusters.forEach((c, i) => {
    const [x, y] = toPx(c);
    const on = i === selected;
    ctx.beginPath();
    ctx.arc(x, y, on ? 19 : 15, 0, Math.PI * 2);
    ctx.fillStyle = on ? "rgba(62,240,208,.20)" : "rgba(6,10,15,.55)";
    ctx.fill();
    ctx.lineWidth = on ? 2.5 : 1.6;
    ctx.strokeStyle = on ? "#3ef0d0" : (ROLE_COLOR[c.role] || "#fff");
    ctx.stroke();
    ctx.fillStyle = "#e8eef6";
    ctx.font = "600 15px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(c.rounds), x, y + 1);
  });
  ctx.restore();
}

export function drawSites(ctx, map) {
  const meta = mapMeta(map);
  if (!meta?.sites) return;
  ctx.save();
  for (const s of meta.sites) {
    const x = (s.u / 1000) * PLATE, y = (s.v / 1000) * PLATE;
    ctx.beginPath();
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(232,238,246,.35)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(232,238,246,.7)";
    ctx.font = "600 22px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.L, x, y);
  }
  ctx.restore();
}

export function drawCalloutLabels(ctx, names) {
  const meta = mapMeta(names.map);
  if (!meta?.callouts) return;
  ctx.save();
  ctx.font = "500 12px 'JetBrains Mono', monospace";
  ctx.fillStyle = "rgba(232,238,246,.42)";
  ctx.textAlign = "center";
  for (const [name, u, v] of meta.callouts) {
    if (!names.has(name)) continue;
    ctx.fillText(name, (u / 1000) * PLATE, (v / 1000) * PLATE);
  }
  ctx.restore();
}

export function drawRing(ctx, u, v, { r = 30, color = "#3ef0d0" } = {}) {
  const x = (u / 1000) * PLATE, y = (v / 1000) * PLATE;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}

export { PLATE };
