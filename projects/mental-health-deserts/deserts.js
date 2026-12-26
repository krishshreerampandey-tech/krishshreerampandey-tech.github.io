// Mental health prescriber deserts: interactive pixel map. Aggregate data only.
(async function () {
  const root = document.getElementById("mhd");
  if (!root) return;
  const D = await (await fetch("deserts.json")).json();
  const T = D.tract, nT = T.pop.length, L = D.limits;
  const G = D.meta.ghost;
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  const pct = (x, d = 0) => (100 * x).toFixed(d) + "%";
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  const S = { li: L.indexOf(30), view: "listed", hpsa: false, county: -1, sortKey: "desert", sortDir: -1 };
  const BINS = [5, 10, 15, 25];   // prescribers per 100k (2SFCA) breakpoints

  // ---------- per-tract metrics for the current state ----------
  function metrics() {
    const k = S.li, g = S.view === "ghost";
    const wp = g ? 1 - G.psy : 1, wn = g ? 1 - G.np : 1;
    const cnt = new Float64Array(nT), acc = new Float64Array(nT), des = new Uint8Array(nT);
    for (let i = 0; i < nT; i++) {
      cnt[i] = wp * D.n_psy[k][i] + wn * D.n_np[k][i];
      acc[i] = wp * D.a_psy[k][i] + wn * D.a_np[k][i];
      des[i] = cnt[i] < (g ? 1 : 0.5) ? 1 : 0;   // listed: zero prescribers; ghost: <1 expected
    }
    return { cnt, acc, des };
  }
  function desertPop(view, k) {
    const g = view === "ghost", wp = g ? 1 - G.psy : 1, wn = g ? 1 - G.np : 1;
    let s = 0;
    for (let i = 0; i < nT; i++) if (wp * D.n_psy[k][i] + wn * D.n_np[k][i] < (g ? 1 : 0.5)) s += T.pop[i];
    return s;
  }
  const TOTAL = T.pop.reduce((a, b) => a + b, 0);

  // ---------- DOM ----------
  root.innerHTML = `
    <p class="mhd-head" aria-live="polite"></p>
    <div class="mhd-controls">
      <label class="mhd-slider"><span class="kicker">Drive time</span>
        <input type="range" min="0" max="${L.length - 1}" step="1" value="${S.li}" aria-label="Drive time limit">
        <b class="mhd-min"></b></label>
      <div class="mhd-seg" role="group" aria-label="Directory view">
        <button data-view="listed" aria-pressed="true">As listed</button>
        <button data-view="ghost" aria-pressed="false">Ghost-adjusted</button>
      </div>
      <button class="mhd-toggle" aria-pressed="false">Federal shortage areas</button>
    </div>
    <div class="mhd-body">
      <div class="mhd-mapwrap"><canvas class="mhd-map" role="img"></canvas><div class="mhd-tip" hidden></div>
        <div class="mhd-legend"></div></div>
      <aside class="mhd-card" aria-live="polite"></aside>
    </div>
    <div class="mhd-curve"></div>
    <details class="mhd-tablewrap"><summary>County table</summary><div class="mhd-table"></div></details>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $(".mhd-map"), ctx = canvas.getContext("2d"), tip = $(".mhd-tip");

  // ---------- cells ----------
  const cells = D.grid.cells, cols = D.grid.cols, rows = D.grid.rows;
  const cellPop = D.grid.cpop;
  const cellCounty = cells.map((ts) => {
    if (!ts.length) return -1;
    let best = ts[0];
    for (const t of ts) if (T.pop[t] > T.pop[best]) best = t;
    return T.county[best];
  });
  let px = 2, M = metrics();

  function cellValue(k) {
    const ts = cells[k];
    if (!ts.length) return null;
    const p = ts.reduce((s, t) => s + T.pop[t], 0);   // weights use the tracts' own populations
    if (p === 0 || cellPop[k] === 0) return { empty: true };
    let d = 0, a = 0, hp = 0, nearest = 0, cnt = 0;
    for (const t of ts) {
      const w = T.pop[t] / p;
      d += w * M.des[t]; a += w * M.acc[t]; hp += w * T.hpsa[t]; cnt += w * M.cnt[t];
      nearest += w * (T.nearest[t] ?? 999);
    }
    return { desert: d >= 0.5, acc: a, hpsa: hp >= 0.5, nearest, cnt };
  }
  function color(v) {
    if (v.empty) return css("--px-l0");
    if (v.desert) return css("--px-orange");
    const b = BINS.findIndex((x) => v.acc < x);
    return css(`--px-l${b < 0 ? 5 : b + 1}`);
  }

  function draw() {
    const W = $(".mhd-mapwrap").clientWidth;
    px = Math.max(1.5, Math.min(W / cols, (window.innerHeight * 0.86) / rows));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cols * px * dpr); canvas.height = Math.round(rows * px * dpr);
    canvas.style.width = cols * px + "px"; canvas.style.height = rows * px + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cols * px, rows * px);
    for (let k = 0; k < cells.length; k++) {
      const v = cellValue(k);
      if (!v) continue;
      const dim = (S.hpsa && !v.hpsa && !v.empty) || (S.county >= 0 && cellCounty[k] !== S.county);
      // value-by-alpha: pixels with few residents fade, so empty land doesn't dominate the picture
      const alphaPop = v.empty ? 1 : 0.28 + 0.72 * Math.min(1, Math.log10(1 + cellPop[k]) / Math.log10(1 + 1500));
      ctx.globalAlpha = (dim ? 0.18 : 1) * alphaPop;
      ctx.fillStyle = color(v);
      const c = k % cols, r = Math.floor(k / cols);
      const x0 = Math.round(c * px), y0 = Math.round(r * px);
      ctx.fillRect(x0, y0, Math.round((c + 1) * px) - x0, Math.round((r + 1) * px) - y0);
    }
    ctx.globalAlpha = 1;
    canvas.setAttribute("aria-label",
      `Pixel map of California. Orange areas have no Medicare-listed psychiatrist or psychiatric nurse practitioner within ${L[S.li]} minutes' drive.`);
  }

  // ---------- text, legend, card, curve, table ----------
  function headline() {
    const p = desertPop(S.view, S.li);
    $(".mhd-min").textContent = `${L[S.li]} min`;
    $(".mhd-head").innerHTML = S.view === "listed"
      ? `<b class="hl">${fmt(p)}</b> Californians (${pct(p / TOTAL, 1)}) have <b>no psychiatrist or psychiatric nurse practitioner who takes Medicare</b> within a <b>${L[S.li]}-minute drive</b>.`
      : `Counting only the listings likely to be real offices, <b class="hl">${fmt(p)}</b> Californians (${pct(p / TOTAL, 1)}) have <b>fewer than one real prescriber</b> within a <b>${L[S.li]}-minute drive</b>.`;
  }
  function legend() {
    const sw = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`;
    $(".mhd-legend").innerHTML =
      sw(css("--px-orange"), S.view === "listed" ? "No prescriber in reach" : "<1 real prescriber expected") +
      `<span class="lab">Prescribers per 100k in reach:</span>` +
      sw(css("--px-l1"), "&lt;5") + sw(css("--px-l2"), "5–10") + sw(css("--px-l3"), "10–15") +
      sw(css("--px-l4"), "15–25") + sw(css("--px-l5"), "25+") + sw(css("--px-l0"), "No residents") +
      `<span class="lab">Faded pixels have few residents; solid pixels have 1,500+ (each pixel is about 3.5 km across).</span>`;
  }
  function countyStats(c) {
    let pop = 0, des = 0, hp = 0, acc = 0;
    const near = [];
    for (let i = 0; i < nT; i++) {
      if (c >= 0 && T.county[i] !== c) continue;
      const p = T.pop[i]; if (!p) continue;
      pop += p; des += p * M.des[i]; hp += p * T.hpsa[i]; acc += p * M.acc[i];
      near.push([T.nearest[i] ?? 999, p]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let cum = 0, med = null;
    for (const [m, p] of near) { cum += p; if (cum >= pop / 2) { med = m; break; } }
    return { pop, des, hp, acc: pop ? acc / pop : 0, med };
  }
  function card() {
    const c = S.county, s = countyStats(c);
    const name = c >= 0 ? `${D.counties[c]} County` : "California";
    const presc = c >= 0 ? D.county_prescribers[c] : [D.meta.n_psy, D.meta.n_np];
    $(".mhd-card").innerHTML = `
      <span class="kicker">${c >= 0 ? "County scorecard" : "Statewide · click a county"}</span>
      <h3>${name}</h3>
      <dl>
        <dt>Residents</dt><dd>${fmt(s.pop)}</dd>
        <dt>No prescriber within ${L[S.li]} min${S.view === "ghost" ? " (ghost-adj.)" : ""}</dt>
          <dd><b class="hl">${fmt(s.des)}</b> (${pct(s.pop ? s.des / s.pop : 0, 1)})</dd>
        <dt>Median drive to nearest prescriber</dt><dd>${s.med == null || s.med >= 999 ? "n/a" : s.med.toFixed(0) + " min"}</dd>
        <dt>Access within ${L[S.li]} min</dt><dd>${s.acc.toFixed(1)} per 100k</dd>
        <dt>Prescribers practicing here</dt><dd>${fmt(presc[0])} psychiatrists · ${fmt(presc[1])} psych NPs</dd>
        <dt>In a federal MH shortage area</dt><dd>${pct(s.pop ? s.hp / s.pop : 0)} of residents</dd>
      </dl>
      ${c >= 0 ? '<button class="px-btn mhd-clear">Back to statewide</button>' : ""}`;
    const b = $(".mhd-clear"); if (b) b.onclick = () => { S.county = -1; update(); };
  }
  function curve() {
    const W = 560, H = 170, ml = 52, mr = 16, mt = 12, mb = 30;
    const ys = ["listed", "ghost"].map((v) => L.map((_, k) => desertPop(v, k) / TOTAL));
    const ymax = Math.max(...ys.flat()) * 1.1 || 0.01;
    const x = (k) => ml + (L[k] - L[0]) / (L[L.length - 1] - L[0]) * (W - ml - mr);
    const y = (v) => mt + (1 - v / ymax) * (H - mt - mb);
    const path = (arr) => arr.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const ticks = [0, ymax / 2, ymax].map((v) =>
      `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" class="g"/><text x="${ml - 8}" y="${y(v) + 4}" text-anchor="end">${pct(v, 1)}</text>`).join("");
    const xt = [10, 30, 60, 90, 120].map((m) => {
      const k = L.indexOf(m); return `<text x="${x(k)}" y="${H - 8}" text-anchor="middle">${m}</text>`; }).join("");
    $(".mhd-curve").innerHTML = `
      <p class="kicker">Share of Californians with no prescriber in reach, by drive time</p>
      <div class="mhd-key"><span><i class="k1"></i>As listed</span><span><i class="k2"></i>Ghost-adjusted</span></div>
      <svg viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Line chart: share of Californians with no prescriber within each drive time, as listed and ghost-adjusted.">
        ${ticks}${xt}
        <text x="${(ml + W - mr) / 2}" y="${H + 6}" text-anchor="middle" class="ax">minutes</text>
        <line x1="${x(S.li)}" x2="${x(S.li)}" y1="${mt}" y2="${H - mb}" class="cur"/>
        <path d="${path(ys[1])}" class="l2"/><path d="${path(ys[0])}" class="l1"/>
      </svg>`;
  }
  function table() {
    const rowsData = D.counties.map((n, c) => {
      const s = countyStats(c), p = D.county_prescribers[c];
      return { c, n, pop: s.pop, desert: s.pop ? s.des / s.pop : 0, med: s.med ?? 999, presc: p[0] + p[1],
               hp: s.pop ? s.hp / s.pop : 0 };
    });
    const k = S.sortKey;
    rowsData.sort((a, b) => (typeof a[k] === "string" ? a[k].localeCompare(b[k]) : a[k] - b[k]) * S.sortDir);
    const th = (key, t) => `<th data-k="${key}" aria-sort="${S.sortKey === key ? (S.sortDir > 0 ? "ascending" : "descending") : "none"}">${t}</th>`;
    $(".mhd-table").innerHTML = `<table><thead><tr>${th("n", "County")}${th("pop", "Residents")}${th("desert", `No prescriber ≤${L[S.li]} min`)}${th("med", "Median min to nearest")}${th("presc", "Prescribers practicing")}${th("hp", "In MH shortage area")}</tr></thead><tbody>` +
      rowsData.map((r) => `<tr data-c="${r.c}"><td>${r.n}</td><td>${fmt(r.pop)}</td><td>${pct(r.desert, 1)}</td><td>${r.med >= 999 ? "n/a" : r.med.toFixed(0)}</td><td>${fmt(r.presc)}</td><td>${pct(r.hp)}</td></tr>`).join("") +
      "</tbody></table>";
    root.querySelectorAll(".mhd-table th").forEach((h) => h.onclick = () => {
      S.sortDir = S.sortKey === h.dataset.k ? -S.sortDir : -1; S.sortKey = h.dataset.k; table(); });
    root.querySelectorAll(".mhd-table tbody tr").forEach((r) => r.onclick = () => { S.county = +r.dataset.c; update(); });
  }

  function update() { M = metrics(); draw(); headline(); legend(); card(); curve(); table(); }

  // ---------- interaction ----------
  $(".mhd-slider input").addEventListener("input", (e) => { S.li = +e.target.value; update(); });
  root.querySelectorAll(".mhd-seg button").forEach((b) => b.onclick = () => {
    S.view = b.dataset.view;
    root.querySelectorAll(".mhd-seg button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    update();
  });
  $(".mhd-toggle").onclick = (e) => { S.hpsa = !S.hpsa; e.target.setAttribute("aria-pressed", S.hpsa); draw(); };
  function cellAt(ev) {
    const r = canvas.getBoundingClientRect();
    const c = Math.floor((ev.clientX - r.left) / px), rr = Math.floor((ev.clientY - r.top) / px);
    if (c < 0 || rr < 0 || c >= cols || rr >= rows) return -1;
    return rr * cols + c;
  }
  canvas.addEventListener("mousemove", (ev) => {
    const k = cellAt(ev); const v = k >= 0 ? cellValue(k) : null;
    if (!v || v.empty) { tip.hidden = true; return; }
    const cn = D.counties[cellCounty[k]] ?? "";
    tip.innerHTML = `<b>${cn} County</b><br>${fmt(cellPop[k])} residents in this pixel<br>` +
      `${v.nearest >= 999 ? "No prescriber reachable by road" : `Nearest prescriber: ~${v.nearest.toFixed(0)} min`}<br>` +
      `${S.view === "ghost" ? "Expected real prescribers" : "Prescribers"} within ${L[S.li]} min: ${v.cnt < 10 ? v.cnt.toFixed(S.view === "ghost" ? 1 : 0) : fmt(v.cnt)}<br>` +
      `Access: ${v.acc.toFixed(1)} per 100k${v.hpsa ? "<br>Federal MH shortage area" : ""}`;
    const r = $(".mhd-mapwrap").getBoundingClientRect();
    tip.style.left = Math.min(ev.clientX - r.left + 14, r.width - 230) + "px";
    tip.style.top = ev.clientY - r.top + 14 + "px";
    tip.hidden = false;
  });
  canvas.addEventListener("mouseleave", () => (tip.hidden = true));
  canvas.addEventListener("click", (ev) => {
    const k = cellAt(ev); if (k < 0 || cellCounty[k] < 0) return;
    S.county = S.county === cellCounty[k] ? -1 : cellCounty[k]; update();
  });
  new ResizeObserver(() => draw()).observe($(".mhd-mapwrap"));
  new MutationObserver(() => setTimeout(update, 50)).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  update();
})();
