/* Gdzie najebało białego — logika strony. Czyta window.SNOW_DATA z data.js. */

(() => {
  "use strict";

  const DATA = window.SNOW_DATA;
  const grid = document.getElementById("grid");

  if (!DATA || !Array.isArray(DATA.resorts) || !DATA.resorts.length) {
    grid.innerHTML = '<p class="empty">Nie udało się wczytać danych o śniegu.</p>';
    return;
  }

  const TODAY = DATA.dataDate;
  const TIMELINE = DATA.timeline;
  const COUNTRIES = {
    FR: "Francja",
    CH: "Szwajcaria",
    AT: "Austria",
    IT: "Włochy",
    DE: "Niemcy",
    SI: "Słowenia",
    LI: "Liechtenstein",
  };
  const FLAGS = { FR: "🇫🇷", CH: "🇨🇭", AT: "🇦🇹", IT: "🇮🇹", DE: "🇩🇪", SI: "🇸🇮", LI: "🇱🇮" };

  /* ---------- pomocnicze ---------- */

  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
  const num = (n) => new Intl.NumberFormat("pl-PL").format(Math.round(n));
  const dec = (n) => new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(n);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plural = (n, one, few, many) => {
    const r10 = n % 10;
    const r100 = n % 100;
    if (n === 1) return one;
    if (r10 >= 2 && r10 <= 4 && (r100 < 12 || r100 > 14)) return few;
    return many;
  };

  const atNoon = (iso) => new Date(`${iso}T12:00:00Z`);
  const fmt = (opts) => new Intl.DateTimeFormat("pl-PL", { ...opts, timeZone: "UTC" });
  const shortDate = fmt({ day: "numeric", month: "short" });
  const reportDate = fmt({ day: "numeric", month: "long", year: "numeric" });
  const weekdayLong = fmt({ weekday: "long", day: "numeric", month: "long" });
  const weekdayShort = fmt({ weekday: "short", day: "numeric", month: "short" });

  const median = (arr) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };

  /* ---------- model ---------- */

  const resorts = DATA.resorts.map((r) => ({
    ...r,
    country: COUNTRIES[r.cc] || r.country,
    series: [...r.history, ...r.days].map((d) => ({ date: d.date, v: d.snow })),
  }));

  const byCountry = new Map();
  for (const r of resorts) {
    if (!byCountry.has(r.cc)) byCountry.set(r.cc, []);
    byCountry.get(r.cc).push(r);
  }

  const sum = (key) => round(resorts.reduce((s, r) => s + r.snow[key], 0), 1);
  const snowToday = sum("today");
  const isDry = snowToday < 0.5;
  const wetCount = resorts.filter((r) => r.snow.today >= 0.5).length;
  const next7 = sum("d7");
  const summitDepths = resorts.map((r) => r.snow.topDepth);
  const deepest = Math.max(...summitDepths);
  const leader = [...resorts].sort((a, b) => b.snow.season - a.snow.season)[0];

  const daily = TIMELINE.map((date) => ({ date, v: 0 }));
  const dayIndex = new Map(daily.map((p, i) => [p.date, i]));
  for (const r of resorts) {
    for (const p of r.series) {
      const i = dayIndex.get(p.date);
      if (i !== undefined) daily[i].v += p.v;
    }
  }
  for (const p of daily) p.v = round(p.v, 1);

  const nextSnowDay = daily.find((p) => p.date > TODAY && p.v >= 1) || null;

  /* ---------- nagłówek ---------- */

  const heroStats = [
    {
      value: isDry ? "0" : dec(snowToday),
      unit: "cm",
      label: "Świeży śnieg dziś",
      sub: isDry ? "W alpach posucha jak chuj" : `opad w ${wetCount} z ${resorts.length}`,
    },
    {
      value: num(next7),
      unit: "cm",
      label: "Prognoza na 7 dni",
      sub: nextSnowDay ? `start ${weekdayShort.format(atNoon(nextSnowDay.date))}` : "brak opadów w modelu",
    },
    {
      value: num(median(summitDepths)),
      unit: "cm",
      label: "Mediana na szczytach",
      sub: `w ${resorts.length} ośrodkach`,
    },
    {
      value: num(leader.snow.season),
      unit: "cm",
      label: "Lider sezonu",
      sub: `${FLAGS[leader.cc] || ""} ${leader.name}`,
    },
  ];

  document.getElementById("heroStats").innerHTML = heroStats
    .map(
      (s) => `<div class="stat">
        <div class="stat-value">${s.value}<small>${s.unit}</small></div>
        <div class="stat-label">${esc(s.label)}</div>
        <div class="stat-sub">${esc(s.sub)}</div>
      </div>`
    )
    .join("");

  document.getElementById("heroNote").textContent =
    `Raport na ${reportDate.format(atNoon(TODAY))} · opady i pokrywa śnieżna próbkowane w dolinie i na szczycie.`;
  document.getElementById("stamp").textContent = `${shortDate.format(atNoon(TODAY))} · ${resorts.length} ośrodków`;
  document.getElementById("todayStamp").textContent = `Dziś · ${shortDate.format(atNoon(TODAY))}`;
  document.getElementById("footerStamp").textContent =
    `Migawka z ${shortDate.format(atNoon(DATA.generatedAt.slice(0, 10)))}. ` +
    `${resorts.length} ośrodków, ${num(resorts.reduce((s, r) => s + r.km, 0))} km tras, ${byCountry.size} krajów.`;

  /* ---------- dzisiejszy ranking ---------- */

  const todayChart = document.getElementById("todayChart");

  // Płatki śniegu w tle panelu „Top 12 dziś”.
  const snowLayer = document.getElementById("todaySnow");
  if (snowLayer && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    snowLayer.innerHTML = Array.from({ length: 28 }, () => {
      const size = (1.6 + Math.random() * 2.2).toFixed(1);
      return (
        `<i style="left:${(Math.random() * 100).toFixed(1)}%;--s:${size}px;` +
        `--o:${(0.2 + Math.random() * 0.45).toFixed(2)};` +
        `--dur:${(7 + Math.random() * 9).toFixed(1)}s;` +
        `--delay:-${(Math.random() * 16).toFixed(1)}s;` +
        `--drift:${(4 + Math.random() * 8).toFixed(0)}px"></i>`
      );
    }).join("");
  }

  function barRows(items, valueOf) {
    const max = Math.max(1, ...items.map(valueOf));
    return items
      .map((r) => {
        const v = valueOf(r);
        const pct = clamp((v / max) * 100, v > 0 ? 4 : 0, 100);
        return `<div class="bar-row">
          <div class="bar-name">
            <strong>${esc(r.name)}</strong>
            <span>${esc(r.region)}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:0" data-w="${pct}"></div></div>
          <div class="bar-value">${v > 0 ? dec(v) : "–"}<small>cm</small></div>
        </div>`;
      })
      .join("");
  }

  function animateBars(root) {
    requestAnimationFrame(() => {
      root.querySelectorAll(".bar-fill").forEach((el) => {
        el.style.width = `${el.dataset.w}%`;
      });
    });
  }

  if (isDry) {
    const recent = resorts
      .filter((r) => r.snow.last)
      .sort((a, b) => b.snow.last.cm - a.snow.last.cm || a.snow.last.daysAgo - b.snow.last.daysAgo)
      .slice(0, 8);
    const nextLabel = nextSnowDay
      ? `Śnieg wraca w ${weekdayLong.format(atNoon(nextSnowDay.date))}`
      : "W prognozie nie ma śniegu";
    todayChart.innerHTML = `
      <div class="dry-state">
        <div class="dry-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.4"/><path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        </div>
        <p class="dry-title">Suchy dzień w górach</p>
        <p class="dry-copy">W żadnym z ${resorts.length} ośrodków nie spadł dziś mierzalny śnieg. ${esc(nextLabel)}.</p>
      </div>
      <p class="mini-head">Ostatnie opady</p>
      ${barRows(recent, (r) => r.snow.last.cm)}`;
  } else {
    const top = [...resorts].sort((a, b) => b.snow.today - a.snow.today).slice(0, 12);
    todayChart.innerHTML = barRows(top, (r) => r.snow.today);
  }
  animateBars(todayChart);

  /* ---------- udział ośrodków z opadem ---------- */

  const share = document.getElementById("snowingShare");
  const sharePct = Math.round((wetCount / resorts.length) * 100);
  const R = 46;
  const C = 2 * Math.PI * R;
  share.innerHTML = `
    <div class="share-ring">
      <svg viewBox="0 0 108 108" width="108" height="108" aria-hidden="true">
        <circle class="ring-bg" cx="54" cy="54" r="${R}" fill="none" stroke-width="7"/>
        <circle class="ring-fg" cx="54" cy="54" r="${R}" fill="none" stroke-width="7"
          stroke-dasharray="${C}" stroke-dashoffset="${C - (C * sharePct) / 100}"/>
      </svg>
      <div class="share-ring-label">${sharePct}%<small>z opadem</small></div>
    </div>
    <p class="share-copy"><strong>${wetCount}</strong> z ${resorts.length} ośrodków zanotowało dziś świeży śnieg. Najgrubsza pokrywa na szczycie to <strong>${num(deepest)} cm</strong>.</p>`;

  /* ---------- liderzy sezonu ---------- */

  document.getElementById("depthLeader").innerHTML = resorts
    .slice()
    .sort((a, b) => b.snow.season - a.snow.season)
    .slice(0, 6)
    .map(
      (r, i) => `<li>
        <span class="rank">${String(i + 1).padStart(2, "0")}</span>
        <span class="lname"><span class="flag" aria-hidden="true">${FLAGS[r.cc] || ""}</span>${esc(r.name)}</span>
        <span class="lval">${num(r.snow.season)}<small> cm</small></span>
      </li>`
    )
    .join("");

  /* ---------- wykres słupkowy ---------- */

  function barChart(root, points, { w = 900, h = 250, label } = {}) {
    const pad = { top: 30, right: 8, bottom: 34, left: 8 };
    const innerW = w - pad.left - pad.right;
    const innerH = h - pad.top - pad.bottom;
    const base = pad.top + innerH;
    const max = Math.max(1, ...points.map((p) => p.v));
    const step = innerW / points.length;
    const barW = Math.min(26, step * 0.56);
    const todayIdx = points.findIndex((p) => p.date === TODAY);
    const maxIdx = points.reduce((best, p, i) => (p.v > points[best].v ? i : best), 0);

    // Cyfry pokazujemy tylko nad najwyższym słupkiem i nad dzisiejszym, żeby się nie nachodziły.
    const values = new Set([maxIdx]);
    if (todayIdx >= 0 && Math.abs(maxIdx - todayIdx) > 1) values.add(todayIdx);

    // Etykiety osi co N słupków, z pominięciem sąsiedztwa „DZIŚ”, które ma własną etykietę.
    const every = Math.max(2, Math.ceil(points.length / 7));
    const axis = new Set(
      points.map((_, i) => i).filter((i) => i % every === 0 && Math.abs(i - todayIdx) > 1)
    );
    if (todayIdx >= 0) axis.add(todayIdx);

    const bars = points
      .map((p, i) => {
        const x = pad.left + i * step + (step - barW) / 2;
        const barH = p.v > 0 ? Math.max(1.5, (p.v / max) * innerH) : 0;
        const y = base - barH;
        const isToday = i === todayIdx;
        const fill = isToday ? "url(#barFill)" : p.date < TODAY ? "rgba(56,189,248,.3)" : "url(#colFill)";
        const value =
          values.has(i) && p.v >= 1
            ? `<text class="val-label" x="${x + barW / 2}" y="${y - 7}" text-anchor="middle">${dec(p.v)}</text>`
            : "";
        const tick = axis.has(i)
          ? `<text class="axis-label" x="${x + barW / 2}" y="${h - 10}" text-anchor="middle">${
              isToday ? "DZIŚ" : shortDate.format(atNoon(p.date))
            }</text>`
          : "";
        const title = `${weekdayShort.format(atNoon(p.date))} — ${dec(p.v)} cm`;
        return `<g><title>${esc(title)}</title>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="${Math.min(4, barW / 2)}" fill="${fill}"/>${value}${tick}</g>`;
      })
      .join("");

    const gridLines = [0.25, 0.5, 0.75]
      .map((f) => {
        const y = pad.top + innerH - f * innerH;
        return `<line class="grid-line" x1="${pad.left}" x2="${w - pad.right}" y1="${y}" y2="${y}"/>`;
      })
      .join("");

    root.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
      ${gridLines}<line class="chart-axis" x1="${pad.left}" x2="${w - pad.right}" y1="${base}" y2="${base}"/>
      ${bars}
    </svg>`;
  }

  barChart(document.getElementById("weekChart"), daily, {
    label: `Suma opadów we wszystkich ${resorts.length} ośrodkach`,
  });

  document.getElementById("weekLegend").innerHTML = `
    <span><i style="background:rgba(56,189,248,.3)"></i> Ostatnie 14 dni</span>
    <span><i style="background:#7dd3fc"></i> Dziś</span>
    <span><i style="background:linear-gradient(180deg,#a5f3fc,#3b82f6)"></i> Najbliższe 8 dni</span>
    <span class="legend-note">Suma opadów, ${resorts.length} ośrodków</span>`;

  /* ---------- według kraju ---------- */

  const countryRows = [...byCountry.entries()]
    .map(([cc, list]) => ({
      cc,
      name: COUNTRIES[cc] || list[0].country,
      count: list.length,
      next7: round(list.reduce((s, r) => s + r.snow.d7, 0), 1),
    }))
    .sort((a, b) => b.next7 - a.next7);
  const maxCountry = Math.max(1, ...countryRows.map((c) => c.next7));

  document.getElementById("countryChart").innerHTML = countryRows
    .map(
      (c) => `<div class="country-row">
        <div class="country-top">
          <span class="cname"><span class="flag">${FLAGS[c.cc] || ""}</span>${esc(c.name)} <em>${c.count}</em></span>
          <span class="cval"><b>${dec(c.next7)}</b> cm / 7 dni</span>
        </div>
        <div class="country-bar"><i style="width:${Math.max(2, (c.next7 / maxCountry) * 100)}%"></i></div>
      </div>`
    )
    .join("");

  /* ---------- siatka ośrodków ---------- */

  const state = { q: "", cc: "all", sort: "snow" };
  const empty = document.getElementById("empty");
  const resultCount = document.getElementById("resultCount");
  const chips = document.getElementById("countryChips");
  const sortSelect = document.getElementById("sort");

  chips.innerHTML = [
    `<button class="chip" data-cc="all" aria-pressed="true">Wszystkie <i>${resorts.length}</i></button>`,
    ...[...byCountry.entries()]
      .sort((a, b) => (COUNTRIES[a[0]] || "").localeCompare(COUNTRIES[b[0]] || "", "pl"))
      .map(
        ([cc, list]) =>
          `<button class="chip" data-cc="${cc}" aria-pressed="false">${FLAGS[cc] || ""} ${esc(
            COUNTRIES[cc] || list[0].country
          )} <i>${list.length}</i></button>`
      ),
  ].join("");

  chips.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;
    state.cc = btn.dataset.cc;
    chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === btn)));
    render();
  });

  document.getElementById("q").addEventListener("input", (e) => {
    state.q = e.target.value.trim().toLowerCase();
    render();
  });

  sortSelect.addEventListener("change", (e) => {
    state.sort = e.target.value;
    render();
  });

  const SORTERS = {
    snow: (a, b) => b.snow.today - a.snow.today || b.snow.topDepth - a.snow.topDepth || a.name.localeCompare(b.name),
    week: (a, b) => b.snow.d7 - a.snow.d7 || b.snow.season - a.snow.season,
    season: (a, b) => b.snow.season - a.snow.season || b.snow.d7 - a.snow.d7,
    depth: (a, b) => b.snow.topDepth - a.snow.topDepth,
    name: (a, b) => a.name.localeCompare(b.name),
  };

  function sparkline(series) {
    const w = 92;
    const h = 34;
    const max = Math.max(1, ...series.map((p) => p.v));
    const stepX = w / Math.max(1, series.length - 1);
    const line = series
      .map((p, i) => `${i ? "L" : "M"}${round(i * stepX, 1)} ${round(h - 3 - (p.v / max) * (h - 8), 1)}`)
      .join(" ");
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true" preserveAspectRatio="none">
      <path d="${line} L${w} ${h} L0 ${h} Z" fill="url(#sparkFill)"/>
      <path d="${line}" fill="none" stroke="#7dd3fc" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" opacity="${max > 1 ? 0.95 : 0.35}"/>
    </svg>`;
  }

  function lastSnowLine(last) {
    if (!last) return "Brak opadu od 90 dni";
    const ago = last.daysAgo === 1 ? "wczoraj" : `${last.daysAgo} dni temu`;
    return `Ostatni: ${last.cm >= 1 ? `${dec(last.cm)} cm · ` : ""}${ago}`;
  }

  function card(r) {
    return `<button class="resort" data-id="${r.id}" aria-label="${esc(r.name)} — szczegóły">
      <div class="resort-top">
        <span class="flag" aria-hidden="true">${FLAGS[r.cc] || ""}</span>
        <span>${esc(r.country)}</span>
      </div>
      <h3>${esc(r.name)}</h3>
      <p class="area">${esc(r.area)} · ${num(r.base)}–${num(r.top)} m</p>
      <div class="snow-now">
        <div>
          <div class="snow-figure">${num(r.snow.topDepth)}<small>cm</small></div>
          <span class="snow-label">Na szczycie</span>
        </div>
        ${sparkline(r.series)}
      </div>
      <div class="depths">
        <span><b>${dec(r.snow.today)}</b> cm dziś</span>
        <span>${esc(lastSnowLine(r.snow.last))}</span>
      </div>
    </button>`;
  }

  function render() {
    const visible = resorts.filter((r) => {
      if (state.cc !== "all" && r.cc !== state.cc) return false;
      if (!state.q) return true;
      return `${r.name} ${r.region} ${r.area} ${r.country}`.toLowerCase().includes(state.q);
    });
    visible.sort(SORTERS[state.sort] || SORTERS.snow);

    grid.innerHTML = visible.map(card).join("");
    empty.hidden = visible.length > 0;

    const ids = new Set(visible.map((r) => r.id));
    document.querySelectorAll(".map-dot").forEach((dot) => {
      dot.classList.toggle("is-dim", !ids.has(dot.dataset.id));
    });
    resultCount.textContent = `${visible.length} ${plural(
      visible.length,
      "ośrodek",
      "ośrodki",
      "ośrodków"
    )} · sortowanie: ${sortSelect.selectedOptions[0].textContent.toLowerCase()}`;
  }

  grid.addEventListener("click", (e) => {
    const btn = e.target.closest(".resort");
    if (btn) openDetail(btn.dataset.id);
  });

  /* ---------- okno szczegółów ---------- */

  const dialog = document.getElementById("detail");
  const detailBody = document.getElementById("detailBody");

  function openDetail(id) {
    const r = resorts.find((x) => x.id === id);
    if (!r) return;
    const last = r.snow.last;
    detailBody.innerHTML = `
      <div class="detail-head">
        <p class="eyebrow">${FLAGS[r.cc] || ""} ${esc(r.country)} · ${esc(r.region)}</p>
        <h2 id="detailTitle">${esc(r.name)}</h2>
        <p class="detail-meta">${esc(r.area)} · ${num(r.base)}–${num(r.top)} m · ${r.lifts} wyciągów · ${num(r.km)} km tras</p>
      </div>
      <div class="detail-stats">
        <div class="detail-stat"><div class="v">${dec(r.snow.today)}<small>cm</small></div><div class="k">Dziś</div></div>
        <div class="detail-stat"><div class="v">${dec(r.snow.next24)}<small>cm</small></div><div class="k">Następne 24 h</div></div>
        <div class="detail-stat"><div class="v">${dec(r.snow.d7)}<small>cm</small></div><div class="k">Następne 7 dni</div></div>
        <div class="detail-stat"><div class="v">${num(r.snow.topDepth)}<small>cm</small></div><div class="k">Na szczycie</div></div>
      </div>
      <div class="detail-section">
        <h3>Opady · 14 dni wstecz, 8 do przodu</h3>
        <div class="chart" id="detailChart"></div>
      </div>
      <div class="detail-facts">
        <div class="fact"><div class="k">Śnieg w sezonie</div><div class="v"><b>${num(r.snow.season)}</b> cm od 1 paź</div></div>
        <div class="fact"><div class="k">Dni z opadem (30)</div><div class="v"><b>${r.snow.snowDays30}</b> dni z ≥1 cm</div></div>
        <div class="fact"><div class="k">Ostatni opad</div><div class="v">${
          last ? `<b>${dec(last.cm)}</b> cm · ${last.daysAgo === 1 ? "wczoraj" : `${last.daysAgo} dni temu`}` : "brak od 90 dni"
        }</div></div>
        <div class="fact"><div class="k">Pokrywa w dolinie</div><div class="v"><b>${num(r.snow.baseDepth)}</b> cm na ${num(r.base)} m</div></div>
        <div class="fact"><div class="k">Maks. temperatura</div><div class="v"><b>${dec(r.snow.tmax)} °C</b> w dolinie</div></div>
      </div>
      <a class="detail-link" href="https://www.google.com/search?q=${encodeURIComponent(
        r.name + " raport śnieżny"
      )}" target="_blank" rel="noreferrer">
        Sprawdź oficjalny raport
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a>`;

    barChart(document.getElementById("detailChart"), r.series, {
      w: 660,
      h: 190,
      label: `Opady w ${r.name} — 14 dni wstecz i 8 do przodu`,
    });
    dialog.showModal();
  }

  document.getElementById("detailClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  /* ---------- mapa ---------- */

  const GEO = window.ALPS_GEO;
  const mapSvg = document.getElementById("alpsMap");
  const mapTip = document.getElementById("mapTip");

  if (!GEO || !mapSvg) {
    document.getElementById("mapa").hidden = true;
  } else {
    const projX = (lon) => ((lon - GEO.lon0) * GEO.width) / (GEO.lon1 - GEO.lon0);
    const projY = (lat) => ((GEO.lat1 - lat) * GEO.height) / (GEO.lat1 - GEO.lat0);
    const inFrame = (r) => {
      const x = projX(r.lon);
      const y = projY(r.lat);
      return x >= 0 && x <= GEO.width && y >= 0 && y <= GEO.height;
    };
    const plotted = resorts.filter(inFrame);
    const maxSeason = Math.max(1, ...resorts.map((r) => r.snow.season));
    const maxDepth = Math.max(1, ...summitDepths);

    const mix = (a, b, t) =>
      `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
    const seasonColor = (v) => {
      const t = clamp(v / maxSeason, 0, 1);
      return t < 0.5 ? mix([56, 120, 190], [56, 189, 248], t * 2) : mix([56, 189, 248], [224, 242, 254], (t - 0.5) * 2);
    };

    // Etykiety krajów w luźnych miejscach, żeby nie wchodziły w punkty ośrodków.
    const labels = [
      ["FR", 4.85, 44.7],
      ["CH", 8.2, 46.98],
      ["AT", 14.15, 47.68],
      ["IT", 11.1, 45.35],
      ["DE", 10.5, 48.66],
      ["SI", 14.9, 46.1],
    ];

    mapSvg.setAttribute("viewBox", `0 0 ${GEO.width} ${GEO.height}`);
    mapSvg.innerHTML = `
      <g>${GEO.shapes.map((s) => `<path class="map-land" d="${s.d}"></path>`).join("")}</g>
      <g aria-hidden="true">${labels
        .map(
          ([code, lon, lat]) =>
            `<text class="map-label" x="${projX(lon).toFixed(0)}" y="${projY(lat).toFixed(0)}" text-anchor="middle">${code}</text>`
        )
        .join("")}</g>
      <g>${plotted
        .map(
          (r) =>
            `<circle class="map-dot" data-id="${r.id}" data-depth="${r.snow.topDepth}" cx="${projX(r.lon).toFixed(
              1
            )}" cy="${projY(r.lat).toFixed(1)}" fill="${seasonColor(r.snow.season)}"></circle>`
        )
        .join("")}</g>`;

    // Promień liczymy w pikselach ekranu, nie w jednostkach mapy: na telefonie
    // punkty muszą być widoczne i klikalne, a na desktopie nie mogą się zlewać.
    const sizeDots = () => {
      const box = mapSvg.getBoundingClientRect();
      const scale = Math.min(box.width / GEO.width, box.height / GEO.height) || 1;
      // Na ekranach dotykowych punkty są większe — łatwiej trafić i widać je z dystansu.
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const base = coarse ? 2.7 : 1.7;
      const grow = coarse ? 4.6 : 3.5;
      mapSvg.querySelectorAll(".map-dot").forEach((dot) => {
        const depth = clamp(Number(dot.dataset.depth) / maxDepth, 0, 1);
        dot.setAttribute("r", ((base + Math.sqrt(depth) * grow) / scale).toFixed(2));
      });
    };
    sizeDots();
    if ("ResizeObserver" in window) new ResizeObserver(sizeDots).observe(mapSvg);

    const offFrame = resorts.filter((r) => !inFrame(r));
    document.getElementById("mapNote").textContent =
      `${plotted.length} z ${resorts.length} ośrodków` +
      (offFrame.length ? ` · poza kadrem: ${offFrame.map((r) => r.name).join(", ")}` : "");
    document.getElementById("scaleMax").textContent = `${num(maxSeason)} cm`;

    const showTip = (dot) => {
      const r = resorts.find((x) => x.id === dot.dataset.id);
      if (!r) return;
      mapTip.innerHTML = `<span class="tname">${FLAGS[r.cc] || ""} ${esc(r.name)}</span>
        <div class="trow"><span>Sezon</span><b>${num(r.snow.season)} cm</b></div>
        <div class="trow"><span>Na szczycie</span><b>${num(r.snow.topDepth)} cm</b></div>
        <div class="trow"><span>Dziś</span><b>${dec(r.snow.today)} cm</b></div>`;
      mapTip.hidden = false;
    };

    // Podgląd tylko dla myszy i rysika — na dotyku nie ma stanu hover,
    // a tapnięcie od razu otwiera szczegóły.
    mapSvg.addEventListener("pointerover", (e) => {
      const dot = e.target.closest(".map-dot");
      if (dot && e.pointerType !== "touch") showTip(dot);
    });
    mapSvg.addEventListener("pointerout", (e) => {
      const dot = e.target.closest(".map-dot");
      if (dot && !e.relatedTarget?.closest?.(".map-dot")) mapTip.hidden = true;
    });
    mapSvg.addEventListener("pointerleave", () => {
      mapTip.hidden = true;
    });
    mapSvg.addEventListener("click", (e) => {
      const dot = e.target.closest(".map-dot");
      if (!dot) return;
      mapTip.hidden = true;
      openDetail(dot.dataset.id);
    });
  }

  render();
})();
