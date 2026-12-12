/* Small shared helpers. */

export const titleCase = (s = "") => s.replace(/(^|[-_ ])\w/g, (m) => m.toUpperCase());
export const cap = (s = "") => s.replace(/(^|[- ])\w/g, (m) => m.toUpperCase());
export const bucketOf = (sec) => (sec < 20 ? "0–20s" : sec < 40 ? "20–40s" : sec < 60 ? "40–60s" : "60s+");
export const fmt = (n) => Number(n).toLocaleString("en-US");
