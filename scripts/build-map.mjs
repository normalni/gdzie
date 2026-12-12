// Buduje alps.js — uproszczone kontury krajów alpejskich do mapy na stronie.
// Uruchomienie: node scripts/build-map.mjs
//
// Źródło: Natural Earth 1:50m (domena publiczna), plik ne_50m_admin_0_countries.
// Skrypt pobiera go raz do /tmp, przycina do ramki Alp, upraszcza (Douglas–Peucker)
// i zapisuje gotowe ścieżki SVG w układzie współrzędnych mapy (1000 × 657).
// Dzięki temu strona pozostaje samowystarczalna — bez CDN i bez zapytań w locie.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson";
const CACHE = "/tmp/ne50.geojson";

// Ramka mapy: zachodnie Alpy po Dolomity i Słowenię.
const LON0 = 4.5;
const LON1 = 17.5;
const LAT0 = 43;
const LAT1 = 49.5;
const W = 1000;
const K = W / (LON1 - LON0);
const LAT_SCALE = 1.44; // 1° szerokości ≈ 1,44° długości na 46° N
const H = Math.round((LAT1 - LAT0) * K * LAT_SCALE);

// Natural Earth ma dla Francji ISO_A2 = "-99", więc kody ustawiamy sami.
const COUNTRIES = [
  ["France", "FR"],
  ["Italy", "IT"],
  ["Germany", "DE"],
  ["Austria", "AT"],
  ["Slovenia", "SI"],
  ["Switzerland", "CH"],
  ["Liechtenstein", "LI"],
];
const TOLERANCE = 0.012; // stopnie — poniżej rozdzielczości ekranu przy tej skali
const MIN_AREA = 0.012; // stopnie² — odsiewa wysepki i skrawki

const project = ([lon, lat]) => [
  (lon - LON0) * K,
  (LAT1 - lat) * K * LAT_SCALE,
];

// Sutherland–Hodgman: przycina pierścień do prostokąta ramki.
function clipRing(ring) {
  const edges = [
    [(p) => p[0] >= LON0, (a, b) => [LON0, a[1] + ((b[1] - a[1]) * (LON0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= LON1, (a, b) => [LON1, a[1] + ((b[1] - a[1]) * (LON1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= LAT0, (a, b) => [a[0] + ((b[0] - a[0]) * (LAT0 - a[1])) / (b[1] - a[1]), LAT0]],
    [(p) => p[1] <= LAT1, (a, b) => [a[0] + ((b[0] - a[0]) * (LAT1 - a[1])) / (b[1] - a[1]), LAT1]],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i];
      const b = input[(i + 1) % input.length];
      const ain = inside(a);
      const bin = inside(b);
      if (ain) out.push(a);
      if (ain !== bin) out.push(cut(a, b));
    }
    if (!out.length) return [];
  }
  return out;
}

const distToSegment = (p, a, b) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  if (!len) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

function simplify(points, tol) {
  if (points.length < 4) return points;
  let max = 0;
  let idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], points[0], points.at(-1));
    if (d > max) {
      max = d;
      idx = i;
    }
  }
  if (max <= tol) return [points[0], points.at(-1)];
  return [
    ...simplify(points.slice(0, idx + 1), tol).slice(0, -1),
    ...simplify(points.slice(idx), tol),
  ];
}

const ringArea = (ring) => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
};

const round1 = (n) => Math.round(n * 10) / 10;

async function load() {
  try {
    return JSON.parse(await fs.readFile(CACHE, "utf8"));
  } catch {
    console.log("pobieram Natural Earth 50m…");
    const res = await fetch(SOURCE);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    await fs.writeFile(CACHE, text);
    return JSON.parse(text);
  }
}

const geo = await load();
const shapes = [];

for (const [name, cc] of COUNTRIES) {
  const feature = geo.features.find((f) => f.properties.NAME === name || f.properties.ADMIN === name);
  if (!feature) {
    console.warn(`! brak geometrii dla ${name}`);
    continue;
  }
  const { type, coordinates } = feature.geometry;
  const polygons = type === "Polygon" ? [coordinates] : coordinates;

  let d = "";
  for (const polygon of polygons) {
    let ring = clipRing(polygon[0]);
    if (ring.length < 4 || ringArea(ring) < MIN_AREA) continue;

    ring = simplify([...ring, ring[0]], TOLERANCE);
    ring.pop();
    if (ring.length < 3) continue;

    d +=
      ring
        .map((p, i) => {
          const [x, y] = project(p);
          return `${i ? "L" : "M"}${round1(x)} ${round1(y)}`;
        })
        .join("") + "Z";
  }

  if (d) shapes.push({ cc, d });
}

const payload = { width: W, height: H, lon0: LON0, lon1: LON1, lat0: LAT0, lat1: LAT1, shapes };
const target = path.join(__dirname, "..", "alps.js");
await fs.writeFile(
  target,
  `// Wygenerowane przez scripts/build-map.mjs — Natural Earth 1:50m (domena publiczna).\n` +
    `// Uproszczone kontury krajów alpejskich w układzie mapy ${W}×${H}.\n` +
    `window.ALPS_GEO = ${JSON.stringify(payload)};\n`
);

const size = (await fs.stat(target)).size;
console.log(`zapisano ${target} · ${shapes.length} krajów · ${(size / 1024).toFixed(1)} kB`);
