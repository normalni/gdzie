// Generuje data.js z publicznego API Open-Meteo (bez klucza).
// Uruchomienie: node scripts/fetch-data.mjs
//
// Każdy ośrodek jest próbkowany dwa razy — w dolinie i na szczycie — więc strona
// pokazuje obie wysokości. Dane dzienne obejmują 92 dni wstecz (sezon, ostatni
// opad) plus 8 dni prognozy.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resorts } from "./resorts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API = "https://api.open-meteo.com/v1/forecast";
const MODEL = "ecmwf_ifs025";
const CHUNK = 10; // ośrodków na jedno zapytanie (po 2 punkty każdy)
const PAST_DAYS = 92;
const FORECAST_DAYS = 8;
const HISTORY_DAYS = 14;

const TZ = {
  FR: "Europe/Paris",
  CH: "Europe/Zurich",
  AT: "Europe/Vienna",
  IT: "Europe/Rome",
  DE: "Europe/Berlin",
  SI: "Europe/Ljubljana",
  LI: "Europe/Vaduz",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp0 = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
const round1 = (n) => Math.round(clamp0(n) * 10) / 10;

async function fetchChunk(list) {
  const params = new URLSearchParams({
    latitude: list.flatMap((r) => [r.lat, r.lat]).join(","),
    longitude: list.flatMap((r) => [r.lon, r.lon]).join(","),
    elevation: list.flatMap((r) => [r.base, r.top]).join(","),
    daily: "snowfall_sum,snow_depth_max,temperature_2m_max",
    past_days: String(PAST_DAYS),
    forecast_days: String(FORECAST_DAYS),
    timezone: TZ[list[0].cc] || "Europe/Zurich",
    models: MODEL,
  });

  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${API}?${params}`, {
        headers: { "user-agent": "gdzie-najebalo-bialego/1.0 (static data build)" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 120)}`);
      const json = await res.json();
      return Array.isArray(json) ? json : [json];
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(/429/.test(String(err)) ? 22000 : 800 * attempt);
    }
  }
}

function summarise(r, base, top, todayISO) {
  const time = base.daily.time;
  // Opad czytamy na szczycie: w dolinie ten sam układ często spada jako deszcz.
  const snowAt = (i) => clamp0(top.daily.snowfall_sum?.[i]);
  const depthAt = (set, i) => Math.round(clamp0(set.daily.snow_depth_max?.[i]) * 100);

  const today = time.indexOf(todayISO);
  if (today < 0) throw new Error(`brak prognozy dla ${r.name}`);

  const days = time.slice(today, today + FORECAST_DAYS).map((date, i) => ({
    date,
    snow: round1(snowAt(today + i)),
    depthBase: depthAt(base, today + i),
    depthTop: depthAt(top, today + i),
    tmax: round1(base.daily.temperature_2m_max?.[today + i]),
  }));

  const history = time.slice(Math.max(0, today - HISTORY_DAYS), today).map((date, i) => ({
    date,
    snow: round1(snowAt(Math.max(0, today - HISTORY_DAYS) + i)),
  }));

  const year = Number(todayISO.slice(0, 4));
  const seasonStart = todayISO < `${year}-10-01` ? `${year - 1}-10-01` : `${year}-10-01`;
  let season = 0;
  for (let i = 0; i < today; i++) if (time[i] >= seasonStart) season += snowAt(i);

  let last = null;
  for (let i = today - 1; i >= 0; i--) {
    if (snowAt(i) >= 1) {
      last = {
        date: time[i],
        cm: round1(snowAt(i)),
        daysAgo: Math.round((Date.parse(todayISO) - Date.parse(time[i])) / 86400000),
      };
      break;
    }
  }

  const forecast = days.slice(1);
  return {
    id: r.id,
    name: r.name,
    country: r.country,
    cc: r.cc,
    region: r.region,
    area: r.area,
    lat: r.lat,
    lon: r.lon,
    base: r.base,
    top: r.top,
    km: r.km,
    lifts: r.lifts,
    snow: {
      today: days[0].snow,
      next24: forecast[0]?.snow ?? 0,
      d7: round1(forecast.reduce((s, d) => s + d.snow, 0)),
      season: Math.round(season),
      snowDays30: history.slice(-30).filter((d) => d.snow >= 1).length,
      baseDepth: days[0].depthBase,
      topDepth: days[0].depthTop,
      tmax: days[0].tmax,
      last,
    },
    history,
    days,
  };
}

const todayISO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Zurich",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

const jobs = [];
for (const r of resorts) {
  const job = jobs.at(-1);
  if (!job || job.length === CHUNK || job[0].cc !== r.cc) jobs.push([r]);
  else job.push(r);
}

const out = [];
for (const chunk of jobs) {
  const result = await fetchChunk(chunk);
  chunk.forEach((r, i) => {
    const base = result[i * 2];
    const top = result[i * 2 + 1];
    if (!base || !top) return console.warn(`! brak pogody dla ${r.name}`);
    out.push(summarise(r, base, top, todayISO));
  });
  console.log(`pobrano ${out.length}/${resorts.length} · ${chunk[0].country}`);
  await sleep(900);
}

// Niekompletnego przebiegu nie zapisujemy — lepsza wczorajsza migawka niż dziura.
if (out.length !== resorts.length) {
  console.warn(`! pobrano ${out.length} z ${resorts.length} ośrodków — data.js bez zmian`);
  process.exit(1);
}

out.sort((a, b) => a.name.localeCompare(b.name));

const timeline = [...new Set(out.flatMap((r) => [...r.history, ...r.days].map((d) => d.date)))].sort();

const payload = {
  generatedAt: new Date().toISOString(),
  dataDate: todayISO,
  model: MODEL,
  source: "Open-Meteo forecast API",
  timeline,
  resorts: out,
};

const target = path.join(__dirname, "..", "data.js");

// Nowy znacznik czasu przy identycznych liczbach to commit bez treści, więc
// porównujemy tylko dane i przy braku różnic zostawiamy stary plik.
const fingerprint = (p) => JSON.stringify([p.dataDate, p.timeline, p.resorts]);
const previous = await fs.readFile(target, "utf8").catch(() => "");
const previousJson = previous.slice(previous.indexOf("{"), previous.lastIndexOf("}") + 1);
let unchanged = false;
if (previousJson) {
  try {
    unchanged = fingerprint(JSON.parse(previousJson)) === fingerprint(payload);
  } catch {
    // uszkodzony plik po prostu nadpiszemy
  }
}

if (unchanged) {
  console.log(`\nbez zmian · ${out.length} ośrodków · data raportu ${payload.dataDate} — data.js zostaje`);
} else {
  await fs.writeFile(
    target,
    `// Wygenerowane przez scripts/fetch-data.mjs ${payload.generatedAt}\n` +
      `// Źródło: ${payload.source} · model ${payload.model}\n` +
      `window.SNOW_DATA = ${JSON.stringify(payload)};\n`
  );
  const size = (await fs.stat(target)).size;
  console.log(
    `\nzapisano ${target} · ${out.length} ośrodków · data raportu ${payload.dataDate} · ${(size / 1024).toFixed(0)} kB`
  );
}
