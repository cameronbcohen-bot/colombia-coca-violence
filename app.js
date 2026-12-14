// ---------- shared helpers ----------
window.CC = (() => {
  const GROUPS = ['farc', 'eln', 'dis', 'auc', 'cdg', 'state'];
  const KEYS = [...GROUPS, 'other', 'unknown'];
  const NAMES = { farc: 'FARC', eln: 'ELN', dis: 'FARC dissidents', auc: 'Paramilitaries (AUC and earlier)', cdg: 'Clan del Golfo', state: 'State forces', other: 'Other armed groups', unknown: 'Unattributed' };
  const SETS = {
    all: KEYS, nonstate: KEYS.filter((k) => k !== 'state'), guerrilla: ['farc', 'eln', 'dis'], para: ['auc', 'cdg'], state: ['state'],
    farc: ['farc'], eln: ['eln'], dis: ['dis'], auc: ['auc'], cdg: ['cdg'],
  };
  const SETNAMES = { all: 'all armed actors', nonstate: 'non-state armed groups', guerrilla: 'guerrilla groups', para: 'paramilitary and successor groups', state: 'state forces', farc: 'the FARC', eln: 'the ELN', dis: 'FARC dissidents', auc: 'paramilitaries', cdg: 'the Clan del Golfo' };
  const SRC = ['ged', 'obs', 'acled', 'indepaz'];
  const SRCNAMES = { ged: 'UCDP GED', obs: 'CNMH Observatorio', acled: 'ACLED', indepaz: 'Indepaz' };
  const YEARS = d3.range(1960, 2025);
  const ERAS = [[1960, 1977, 'Guerrillas take root'], [1978, 1989, 'Dirty war'], [1990, 1996, 'Wider war'], [1997, 2005, 'Paramilitary peak'], [2006, 2012, 'Security push'], [2013, 2016, 'Peace talks'], [2017, 2024, 'After the accord']];
  const COLOR_IX = { farc: 0, eln: 1, dis: 2, auc: 3, cdg: 4, other: 5, state: 6 };
  const cache = new WeakMap();
  const memo = (arr, build) => { if (!Array.isArray(arr) || !arr.length) return build([]); let c = cache.get(arr); if (!c) { c = build(arr); cache.set(arr, c); } return c; };
  const vidx = (vio) => memo(vio, (rows) => {
    const cell = new Map(), range = {}, prov = new Set();
    for (const r of rows) {
      const o = { id: String(r.muni_id), year: +r.year };
      for (const k of KEYS) o[k] = +r['deaths_' + k] || 0;
      const key = r.source + '|' + o.year;
      if (!cell.has(key)) cell.set(key, new Map());
      cell.get(key).set(o.id, o);
      const g = range[r.source] || (range[r.source] = [o.year, o.year]);
      if (o.year < g[0]) g[0] = o.year; if (o.year > g[1]) g[1] = o.year;
      if (+r.provisional === 1) prov.add(key);
    }
    return { cell, range, prov };
  });
  const cidx = (coca) => memo(coca, (rows) => {
    const byYear = new Map(); let lo = Infinity, hi = -Infinity;
    for (const r of rows) {
      const y = +r.year; if (!byYear.has(y)) byYear.set(y, new Map());
      byYear.get(y).set(String(r.muni_id), +r.coca_ha || 0);
      if (y < lo) lo = y; if (y > hi) hi = y;
    }
    return { byYear, range: rows.length ? [lo, hi] : null };
  });
  // One source-year: coca map (or null), deaths map (or null), flags
  function yearData(coca, vio, src, year) {
    const c = cidx(coca), v = vidx(vio), rg = v.range[src];
    const hasCoca = !!(c.range && year >= c.range[0] && year <= c.range[1]);
    const covered = !!(rg && year >= rg[0] && year <= rg[1]);
    return {
      coca: hasCoca ? (c.byYear.get(year) || new Map()) : null,
      d: covered ? (v.cell.get(src + '|' + year) || new Map()) : null,
      hasCoca, covered, provisional: v.prov.has(src + '|' + year),
    };
  }
  const deaths = (r, grp) => { if (!r) return 0; let s = 0; for (const g of (SETS[grp] || KEYS)) s += r[g] || 0; return s; };
  const cocaOf = (yd, id) => (yd.hasCoca ? yd.coca.get(id) || 0 : null);
  const dOf = (yd, id, grp) => (yd.covered ? deaths(yd.d.get(id), grp) : null);
  const ids = (yd) => new Set([...(yd.coca ? yd.coca.keys() : []), ...(yd.d ? yd.d.keys() : [])]);
  const P = () => {
    const p = dash.params() || {};
    return {
      year: Math.min(2024, Math.max(1960, +(p.year || 2023))), group: SETS[p.group] ? p.group : 'all',
      mode: ['coca', 'deaths', 'both'].includes(p.mode) ? p.mode : 'both',
      muni: p.muni ? String(p.muni) : '', src: SRC.includes(p.src) ? p.src : 'ged',
    };
  };
  // OLS of y on x with intercept. cluster: array of group ids for cluster-robust SE; otherwise HC1.
  function ols(x, y, cluster) {
    const n = x.length; if (n < 3) return null;
    const mx = d3.mean(x), my = d3.mean(y);
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    if (!sxx) return null;
    const b = sxy / sxx, a = my - b * mx;
    let sse = 0, meat = 0; const sums = cluster ? new Map() : null;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - mx, e = (y[i] - my) - b * dx; sse += e * e;
      if (cluster) sums.set(cluster[i], (sums.get(cluster[i]) || 0) + dx * e); else meat += dx * dx * e * e;
    }
    let v;
    if (cluster) { for (const s of sums.values()) meat += s * s; const G = sums.size; v = (meat / (sxx * sxx)) * (G / (G - 1)) * ((n - 1) / (n - 2)); }
    else v = (meat / (sxx * sxx)) * (n / (n - 2));
    const se = Math.sqrt(v);
    return { a, b, se, lo: b - 1.96 * se, hi: b + 1.96 * se, n, r2: syy ? 1 - sse / syy : null };
  }
  const fmt = d3.format(',');
  const keyColor = (k) => (k === 'unknown' ? 'var(--cds-chart-muted)' : dash.colors[COLOR_IX[k]]);
  const srcColor = (s) => dash.colors[SRC.indexOf(s)];
  const blocColor = (b) => (b === 'Guerrilla' ? dash.colors[0] : b === 'Paramilitary & successor' ? dash.colors[1] : b === 'State forces' ? dash.colors[2] : 'var(--cds-chart-muted)');
  function tip(el) {
    let t = el.querySelector(':scope > .cc-tip');
    if (!t) { t = document.createElement('div'); t.className = 'cc-tip'; t.hidden = true; el.appendChild(t); }
    return t;
  }
  function showTip(el, t, x, y, lines) {
    t.replaceChildren(...lines.map((l, i) => { const d = document.createElement('div'); d.textContent = l; if (i === 0) d.className = 'cc-tip-h'; return d; }));
    t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight, W = el.clientWidth;
    let left = x + 14; if (left + w > W) left = Math.max(0, x - w - 14);
    let top = y - h - 10; if (top < 0) top = y + 14;
    t.style.left = left + 'px'; t.style.top = top + 'px';
  }
  function measure(svg, labels) {
    const t = svg.append('text').attr('class', 'cc-tick');
    let m = 0;
    for (const l of labels) { t.text(l); m = Math.max(m, t.node().getComputedTextLength()); }
    t.remove();
    return m;
  }
  const yearTicks = (years, step) => { const e = [1, 2, 5, 10, 20].find((k) => k * step >= 34) || 20; return years.filter((y) => y % e === 0); };
  function eraBands(svg, x, top, bottom, labels) {
    const g = svg.append('g');
    ERAS.forEach(([a, b, name], i) => {
      if (!x.domain().includes(a) && !x.domain().includes(b)) return;
      const x0 = x(Math.max(a, x.domain()[0])), x1 = x(Math.min(b, x.domain()[x.domain().length - 1])) + x.step();
      if (i % 2 === 0) g.append('rect').attr('class', 'cc-era-band').attr('x', x0).attr('width', Math.max(0, x1 - x0)).attr('y', top).attr('height', bottom - top);
      if (labels) {
        const t = g.append('text').attr('class', 'cc-era-label').attr('x', x0 + 4).attr('y', top + 11).text(name);
        if (t.node().getComputedTextLength() > x1 - x0 - 6) t.remove();
      }
    });
  }
  // Chart over years. kind 'line' (o.y), 'stack' (o.keys), 'multi' (o.series). o.prov(row, key) marks provisional points.
  function yearChart(el, o) {
    const rows = o.rows, prov = o.prov || (() => false);
    el.replaceChildren();
    el.style.position = 'relative';
    if (!rows.length) { el.textContent = '—'; return; }
    const W = Math.max(240, el.clientWidth), H = o.height || 150;
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', o.label);
    const years = rows.map((r) => r.year);
    const tot = (r) => (o.kind === 'line' ? r[o.y] ?? 0 : o.kind === 'multi' ? d3.max(o.series, (s) => r[s.key] ?? 0) : d3.sum(o.keys, (k) => r[k] || 0));
    const max = d3.max(rows, tot) || 1;
    const y0 = d3.scaleLinear().domain([0, max]).nice(4);
    const ticks = y0.ticks(4).filter((v) => !o.integer || Number.isInteger(v));
    const tf = o.tickFmt || d3.format('~s');
    const ml = Math.ceil(measure(svg, ticks.map(tf))) + 8, mr = 6, mt = o.eras ? 18 : 14, mb = 20;
    const x = d3.scaleBand().domain(years).range([ml, W - mr]).padding(o.kind === 'stack' ? 0.15 : 0);
    const y = y0.range([H - mb, mt]);
    const cx = (yr) => x(yr) + x.bandwidth() / 2;
    if (o.eras) eraBands(svg, x, 0, H - mb, true);
    svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).attr('class', 'cc-grid');
    svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'cc-tick').attr('x', ml - 6).attr('y', (d) => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').text(tf);
    svg.append('g').selectAll('text').data(yearTicks(years, x.step())).join('text')
      .attr('class', 'cc-tick').attr('x', cx).attr('y', H - 4).attr('text-anchor', 'middle').text((d) => d);
    if (!o.eras && years.includes(2016)) {
      const px = cx(2016) + (o.kind === 'stack' ? x.step() / 2 : 0);
      svg.append('line').attr('class', 'cc-ref').attr('x1', px).attr('x2', px).attr('y1', mt - 6).attr('y2', H - mb);
      const lab = svg.append('text').attr('class', 'cc-tick').attr('x', px + 4).attr('y', mt - 2).text('2016 accord');
      if (px + 4 + lab.node().getComputedTextLength() > W - mr) lab.attr('x', px - 4).attr('text-anchor', 'end');
    }
    const line = (key, color) => {
      const pts = rows.filter((r) => r[key] != null);
      const fin = pts.filter((r) => !prov(r, key)), pv = pts.filter((r) => prov(r, key));
      const gen = d3.line().x((r) => cx(r.year)).y((r) => y(r[key]));
      svg.append('path').datum(fin).attr('fill', 'none').attr('stroke-width', 2).style('stroke', color).attr('d', gen);
      if (pv.length) {
        const seg = fin.length && fin[fin.length - 1].year < pv[0].year ? [fin[fin.length - 1], ...pv] : pv;
        svg.append('path').datum(seg).attr('fill', 'none').attr('stroke-width', 2).attr('stroke-dasharray', '4 3').style('stroke', color).attr('d', gen);
        for (const r of pv) svg.append('circle').attr('cx', cx(r.year)).attr('cy', y(r[key])).attr('r', 3.5).attr('class', 'cc-provdot').style('stroke', color);
      }
    };
    if (o.kind === 'line') {
      line(o.y, o.color);
      const s = rows.find((r) => r.year === o.selYear && r[o.y] != null);
      if (s) svg.append('circle').attr('cx', cx(s.year)).attr('cy', y(s[o.y])).attr('r', 4.5).style('fill', o.color).attr('class', 'cc-ring');
    } else if (o.kind === 'multi') {
      for (const s of o.series) line(s.key, s.color);
    } else {
      const st = d3.stack().keys(o.keys).value((r, k) => r[k] || 0)(rows);
      svg.append('g').selectAll('g').data(st).join('g').style('fill', (s) => o.colors(s.key))
        .selectAll('rect').data((s) => s).join('rect')
        .attr('x', (d) => x(d.data.year)).attr('width', x.bandwidth())
        .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1]) - (d[1] - d[0] > 0 && x.bandwidth() > 4 ? 1 : 0)))
        .attr('opacity', (d) => (prov(d.data) ? 0.4 : 1));
      const pv = rows.filter((r) => prov(r) && tot(r) > 0);
      svg.append('g').selectAll('rect').data(pv).join('rect').attr('class', 'cc-provbar')
        .attr('x', (r) => x(r.year)).attr('width', x.bandwidth()).attr('y', (r) => y(tot(r))).attr('height', (r) => Math.max(0, y(0) - y(tot(r))));
    }
    if (o.kind !== 'line' && o.selYear != null && years.includes(o.selYear)) svg.append('line').attr('class', 'cc-sel-year').attr('x1', cx(o.selYear)).attr('x2', cx(o.selYear)).attr('y1', mt - 4).attr('y2', H - mb);
    const t = tip(el);
    const hit = svg.append('rect').attr('x', ml).attr('y', 0).attr('width', W - ml - mr).attr('height', H).attr('fill', 'transparent').style('cursor', o.onClick ? 'pointer' : 'default');
    const at = (ev) => { const [mx] = d3.pointer(ev, svg.node()); const i = Math.max(0, Math.min(years.length - 1, Math.floor((mx - ml) / x.step()))); return rows[i]; };
    hit.on('pointermove', (ev) => {
      const r = at(ev); const [mx, my] = d3.pointer(ev, el);
      const lines = [String(r.year)];
      if (o.kind === 'line') lines.push(o.tipLabel + ': ' + (r[o.y] == null ? 'no estimate' : fmt(r[o.y]) + (prov(r, o.y) ? ' (provisional)' : '')));
      else if (o.kind === 'multi') for (const s of o.series) lines.push(s.name + ': ' + (r[s.key] == null ? 'not covered' : fmt(r[s.key]) + (prov(r, s.key) ? ' (provisional)' : '')));
      else if (o.keys.every((k) => r[k] == null)) lines.push('Not covered by this source');
      else { lines[0] += prov(r) ? ' (provisional)' : ''; lines.push('Total: ' + fmt(tot(r))); for (const k of o.keys) if (r[k]) lines.push(o.keyName(k) + ': ' + fmt(r[k])); }
      showTip(el, t, mx, my, lines);
    }).on('pointerleave', () => { t.hidden = true; })
      .on('click', (ev) => { if (o.onClick) o.onClick(at(ev).year); });
  }
  function spark(el, rows, key, color, selYear) {
    el.replaceChildren();
    const pts = rows.filter((r) => r[key] != null);
    if (!pts.length) { el.textContent = ''; return; }
    const W = Math.max(80, el.clientWidth), H = 30;
    const x = d3.scaleLinear().domain(d3.extent(rows, (r) => r.year)).range([2, W - 4]);
    const y = d3.scaleLinear().domain([0, d3.max(pts, (r) => r[key]) || 1]).range([H - 2, 3]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('aria-hidden', 'true');
    svg.append('path').datum(pts).attr('class', 'cc-spark-area').style('fill', color).attr('d', d3.area().x((r) => x(r.year)).y0(H - 2).y1((r) => y(r[key])));
    svg.append('path').datum(pts).attr('fill', 'none').attr('stroke-width', 1.5).style('stroke', color).attr('d', d3.line().x((r) => x(r.year)).y((r) => y(r[key])));
    const s = pts.find((r) => r.year === selYear);
    if (s) svg.append('circle').attr('cx', x(s.year)).attr('cy', y(s[key])).attr('r', 3).style('fill', color).attr('class', 'cc-ring');
  }
  return { GROUPS, KEYS, NAMES, SETS, SETNAMES, SRC, SRCNAMES, YEARS, ERAS, vidx, cidx, yearData, deaths, cocaOf, dOf, ids, P, ols, fmt, keyColor, srcColor, blocColor, tip, showTip, measure, yearTicks, eraBands, yearChart, spark };
})();

// ---------- calculated figures ----------
dash.calc('headline', {
  inputs: ['coca', 'violence'],
  title: 'Headline figures for the chosen year, group and source',
  description: 'National coca hectares, civilian deaths by the chosen actors in the chosen source, municipalities with coca, the share of deaths in them and the share by state forces, with change on the year before.',
  fn: (coca, violence) => {
    const p = CC.P();
    const sum = (yd) => {
      let c = 0, m = 0, d = 0, dc = 0, ds = 0, da = 0;
      if (yd.hasCoca) for (const v of yd.coca.values()) if (v > 0) { c += v; m++; }
      if (yd.covered) for (const [id, r] of yd.d) { const x = CC.deaths(r, p.group); d += x; ds += r.state; da += CC.deaths(r, 'all'); if (yd.hasCoca && (yd.coca.get(id) || 0) > 0) dc += x; }
      return { c: yd.hasCoca ? c : null, m: yd.hasCoca ? m : null, d: yd.covered ? d : null, dc, ds: yd.covered ? ds : null, da };
    };
    const cur = CC.yearData(coca, violence, p.src, p.year), prev = CC.yearData(coca, violence, p.src, p.year - 1);
    const a = sum(cur), b = sum(prev);
    const pct = (n, o) => (n != null && o ? Math.round(((n - o) / o) * 100) : null);
    return [{
      year: p.year, source: CC.SRCNAMES[p.src], covered: cur.covered, provisional: cur.provisional,
      coca_ha: a.c, deaths: a.d, munis_with_coca: a.m,
      share_deaths_in_coca_pct: a.d && a.c != null ? Math.round((a.dc / a.d) * 100) : null,
      state_deaths: a.ds, state_share_pct: a.ds != null && a.da ? Math.round((a.ds / a.da) * 100) : null,
      coca_change_pct: pct(a.c, b.c), deaths_change_pct: pct(a.d, b.d),
    }];
  },
});

dash.calc('national', {
  inputs: ['coca', 'violence'],
  title: 'National totals by year, chosen source',
  description: 'Coca hectares and civilian deaths by armed actor in the chosen source, summed over all municipalities each year from 1960; blank where a source or the coca survey does not cover the year.',
  fn: (coca, violence) => {
    const p = CC.P();
    return CC.YEARS.map((yr) => {
      const yd = CC.yearData(coca, violence, p.src, yr);
      const o = { year: yr, coca_ha: yd.hasCoca ? d3.sum(yd.coca.values()) : null, provisional: yd.provisional };
      for (const k of CC.KEYS) o['deaths_' + k] = yd.covered ? 0 : null;
      if (yd.covered) for (const r of yd.d.values()) for (const k of CC.KEYS) o['deaths_' + k] += r[k];
      o.deaths = yd.covered ? d3.sum(CC.SETS[p.group], (k) => o['deaths_' + k]) : null;
      return o;
    });
  },
});

dash.calc('by_source', {
  inputs: ['coca', 'violence'],
  title: 'Civilian deaths by source and year',
  description: 'National civilian deaths by the chosen actors in each source, blank where a source does not cover the year, with the Observatorio-to-UCDP ratio as a measure of UCDP undercount.',
  fn: (coca, violence) => {
    const grp = CC.P().group;
    return CC.YEARS.map((yr) => {
      const o = { year: yr };
      for (const s of CC.SRC) {
        const yd = CC.yearData(coca, violence, s, yr);
        o[s] = yd.covered ? d3.sum([...yd.d.values()], (r) => CC.deaths(r, grp)) : null;
        o[s + '_prov'] = yd.provisional;
      }
      o.obs_to_ged = o.obs != null && o.ged ? Math.round((o.obs / o.ged) * 10) / 10 : null;
      return o;
    });
  },
});

dash.calc('undercount', {
  inputs: ['by_source'],
  title: 'Observatorio-to-UCDP ratio before and after the accord',
  description: 'Observatorio civilian deaths divided by UCDP civilian deaths, summed over 1989–2015 and over 2017 to the last non-provisional Observatorio year, for the chosen actors.',
  fn: (bySource) => {
    const ratio = (rows) => { const g = d3.sum(rows, (d) => d.ged); return rows.length && g ? Math.round((d3.sum(rows, (d) => d.obs) / g) * 10) / 10 : null; };
    const ok = bySource.filter((d) => d.obs != null && d.ged != null && !d.obs_prov && !d.ged_prov);
    return [{ ratio_1989_2015: ratio(ok.filter((d) => d.year <= 2015)), ratio_2017_on: ratio(ok.filter((d) => d.year >= 2017)) }];
  },
});

dash.calc('regression', {
  inputs: ['coca', 'violence', 'munis'],
  title: 'Regression of civilian deaths on coca',
  description: 'OLS of log(1+civilian deaths) on log(1+coca hectares) across all municipalities, for the chosen actors and source: the chosen year alone (robust SE), then the panel of every year both are measured (SE clustered by municipality) pooled, with year fixed effects, with municipality and year fixed effects, and with coca lagged one year.',
  fn: (coca, violence, munis) => {
    const p = CC.P(), c = CC.cidx(coca), v = CC.vidx(violence), rg = v.range[p.src];
    if (!c.range || !rg) return [];
    const ids = munis.map((m) => String(m.muni_id)), I = ids.length;
    const lc = (yr, id) => Math.log1p((c.byYear.get(yr) && c.byYear.get(yr).get(id)) || 0);
    const ld = (yr, id) => { const m = v.cell.get(p.src + '|' + yr); return Math.log1p(CC.deaths(m && m.get(id), p.group)); };
    const out = [];
    const row = (model, label, years, r, extra) => r && out.push({ model, label, years, coef: +r.b.toFixed(3), se: +r.se.toFixed(3), ci_lo: +r.lo.toFixed(3), ci_hi: +r.hi.toFixed(3), r2: r.r2 == null ? null : +r.r2.toFixed(3), n: r.n, pct_per_doubling: Math.round((Math.pow(2, r.b) - 1) * 100), ...extra });
    // cross-section, chosen year
    if (p.year >= c.range[0] && p.year <= c.range[1] && p.year >= rg[0] && p.year <= rg[1]) {
      const r = CC.ols(ids.map((id) => lc(p.year, id)), ids.map((id) => ld(p.year, id)));
      row('cross', `${p.year} only, across municipalities`, String(p.year), r, { intercept: r ? +r.a.toFixed(3) : null });
    }
    const y0 = Math.max(c.range[0], rg[0]), y1 = Math.min(c.range[1], rg[1]);
    if (y1 - y0 < 2) return out;
    const build = (lag) => {
      const yrs = d3.range(lag ? Math.max(y0, c.range[0] + 1) : y0, y1 + 1), T = yrs.length;
      const X = new Float64Array(I * T), Yv = new Float64Array(I * T), cl = new Array(I * T);
      yrs.forEach((yr, t) => ids.forEach((id, i) => { const k = t * I + i; X[k] = lc(lag ? yr - 1 : yr, id); Yv[k] = ld(yr, id); cl[k] = i; }));
      return { yrs, T, X, Y: Yv, cl };
    };
    const demean = (A, T, how) => {
      const out = Float64Array.from(A), gm = d3.mean(A);
      const tm = new Float64Array(T), im = new Float64Array(I);
      for (let t = 0; t < T; t++) for (let i = 0; i < I; i++) { tm[t] += A[t * I + i] / I; im[i] += A[t * I + i] / T; }
      for (let t = 0; t < T; t++) for (let i = 0; i < I; i++) { const k = t * I + i; out[k] = how === 'year' ? A[k] - tm[t] : A[k] - tm[t] - im[i] + gm; }
      return out;
    };
    const b = build(false), span = `${b.yrs[0]}–${b.yrs[b.T - 1]}`;
    row('pooled', 'Pooled, all years', span, CC.ols(Array.from(b.X), Array.from(b.Y), b.cl));
    row('year_fe', 'Year fixed effects', span, CC.ols(Array.from(demean(b.X, b.T, 'year')), Array.from(demean(b.Y, b.T, 'year')), b.cl));
    row('twfe', 'Municipality + year fixed effects', span, CC.ols(Array.from(demean(b.X, b.T, 'two')), Array.from(demean(b.Y, b.T, 'two')), b.cl));
    const l = build(true);
    row('twfe_lag', 'Same, coca lagged one year', `${l.yrs[0]}–${l.yrs[l.T - 1]}`, CC.ols(Array.from(demean(l.X, l.T, 'two')), Array.from(demean(l.Y, l.T, 'two')), l.cl));
    return out;
  },
});

dash.calc('reg_head', {
  inputs: ['regression'],
  title: 'Headline regression figures',
  description: 'The municipality-and-year fixed-effects coefficient with its 95% interval and the implied change per doubling of coca, plus the chosen-year cross-section coefficient and sample size.',
  fn: (reg) => {
    const f = (m) => (Array.isArray(reg) ? reg.find((d) => d.model === m) : null) || {};
    const t = f('twfe'), c = f('cross');
    return [{ fe_coef: t.coef ?? null, fe_ci_lo: t.ci_lo ?? null, fe_ci_hi: t.ci_hi ?? null, fe_pct_per_doubling: t.pct_per_doubling ?? null, cross_coef: c.coef ?? null, cross_n: c.n ?? null }];
  },
});

dash.calc('muni_series', {
  inputs: ['coca', 'violence'],
  title: 'Chosen municipality by year',
  description: 'Coca hectares, civilian deaths by actor in the chosen source, and deaths in every source, for the municipality picked on the map, scatter or table, 1960–2024.',
  fn: (coca, violence) => {
    const p = CC.P();
    if (!p.muni) return [];
    return CC.YEARS.map((yr) => {
      const yd = CC.yearData(coca, violence, p.src, yr), r = yd.covered ? yd.d.get(p.muni) : null;
      const o = { muni_id: p.muni, year: yr, coca_ha: CC.cocaOf(yd, p.muni), deaths: CC.dOf(yd, p.muni, p.group), provisional: yd.provisional };
      for (const k of CC.KEYS) o['deaths_' + k] = yd.covered ? (r ? r[k] : 0) : null;
      for (const s of CC.SRC) {
        const sd = s === p.src ? yd : CC.yearData(coca, violence, s, yr);
        o['src_' + s] = CC.dOf(sd, p.muni, p.group);
        o['src_' + s + '_prov'] = sd.provisional;
      }
      return o;
    });
  },
});

dash.calc('ranked', {
  inputs: ['coca', 'violence', 'munis'],
  title: 'Top municipalities for the chosen year',
  description: 'The 12 municipalities with most coca, or most civilian deaths in the deaths view or a year with no coca estimate, for the chosen year, actors and source.',
  fn: (coca, violence, munis) => {
    const p = CC.P(), info = new Map(munis.map((m) => [String(m.muni_id), m]));
    const yd = CC.yearData(coca, violence, p.src, p.year);
    const rows = [...CC.ids(yd)].map((id) => ({ id, coca: CC.cocaOf(yd, id), d: CC.dOf(yd, id, p.group) }));
    const byDeaths = (p.mode === 'deaths' || !yd.hasCoca) && yd.covered;
    const key = byDeaths ? (r) => [r.d || 0, r.coca || 0] : (r) => [r.coca || 0, r.d || 0];
    rows.sort((a, b) => key(b)[0] - key(a)[0] || key(b)[1] - key(a)[1]);
    return rows.filter((r) => r.coca > 0 || r.d > 0).slice(0, 12).map((r) => {
      const m = info.get(r.id) || {};
      return { muni_id: r.id, name: m.name, department: m.department, coca_ha: r.coca, deaths: r.d, main_bloc: m.main_bloc };
    });
  },
});

// ---------- map ----------
const CC_OUTLINE = [[-77.9,7.2],[-77.4,8.7],[-76.2,9.4],[-75.6,10.4],[-74.8,11.0],[-74.2,11.3],[-73.3,11.3],[-72.2,11.9],[-71.3,12.4],[-71.1,12.0],[-71.9,11.6],[-72.5,11.0],[-73.0,9.7],[-72.8,9.1],[-72.4,8.4],[-72.4,7.4],[-71.0,7.0],[-70.1,6.9],[-69.4,6.1],[-67.8,6.2],[-67.5,5.5],[-67.8,4.5],[-67.3,3.4],[-67.8,2.8],[-67.2,2.0],[-67.0,1.2],[-69.8,1.1],[-69.6,0.6],[-70.0,0.6],[-70.0,-0.2],[-69.4,-1.1],[-69.9,-4.2],[-70.7,-3.8],[-70.0,-2.7],[-71.4,-2.3],[-72.9,-2.4],[-73.6,-1.3],[-74.8,-0.2],[-75.6,0.1],[-76.4,0.4],[-77.4,0.4],[-78.8,1.4],[-78.6,2.4],[-77.4,3.9],[-77.3,4.6],[-77.4,6.6]];
const CC_COCA = ['#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'];
const CC_COCA_BR = [100, 500, 1500, 4000];
const CC_DEATH = ['#fde0cc', '#f9b48a', '#f47230', '#c4511a', '#8a3510'];
const CC_DEATH_BR = [2, 4, 7, 13];
const CC_BIV = [['#e8e8e8', '#ace4e4', '#5ac8c8'], ['#dfb0d6', '#a5add3', '#5698b9'], ['#be64ac', '#8c62aa', '#3b4994']];
const ccBin = (v, br) => { let i = 0; while (i < br.length && v >= br[i]) i++; return i; };
const ccCocaClass = (v) => (v <= 0 ? 0 : v < 500 ? 1 : 2);
const ccDeathClass = (v) => (v <= 0 ? 0 : v < 3 ? 1 : 2);
const ccState = () => {
  const co = dash.data('coca'), vi = dash.data('violence'), p = CC.P();
  if (co.status !== 'ok' || vi.status !== 'ok') return null;
  const yd = CC.yearData(co.data, vi.data, p.src, p.year);
  const mode = !yd.covered && !yd.hasCoca ? 'none' : !yd.covered ? 'coca' : !yd.hasCoca ? 'deaths' : p.mode;
  const obsCovers = !!CC.yearData(co.data, vi.data, 'obs', p.year).covered;
  return { p, yd, mode, obsCovers };
};
function ccPip(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const ccAnyError = (...ids) => ids.some((id) => dash.data(id).status === 'error');

dash.draw('map', (el) => {
  const m = dash.data('munis');
  if (ccAnyError('munis', 'coca', 'violence')) { el.textContent = 'The map’s data didn’t load.'; el._cc = null; return; }
  const s = ccState();
  if (m.status !== 'ok' || !s || !m.data.length) { if (!el._cc) el.textContent = '—'; return; }
  const W = Math.max(260, el.clientWidth);
  if (!el._cc || el._cc.W !== W || el._cc.n !== m.data.length) {
    el.replaceChildren();
    el.style.position = 'relative';
    const k = Math.min(W / 12.4, 660 / 17), w = 12.4 * k, H = Math.round(17 * k), ox = (W - w) / 2;
    const proj = ([lon, lat]) => [ox + (lon + 79.1) * k, (12.7 - lat) * k];
    const munis = m.data.map((r) => ({ id: String(r.muni_id), name: r.name, bloc: r.main_bloc, p: proj([+r.lon, +r.lat]) }));
    const del = d3.Delaunay.from(munis, (d) => d.p[0], (d) => d.p[1]);
    const vor = del.voronoi([0, 0, W, H]);
    const outline = CC_OUTLINE.map(proj);
    const cid = 'cc-clip-' + Math.random().toString(36).slice(2, 8);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Schematic map of Colombia with one cell per simulated municipality, shaded by the chosen measure');
    svg.append('clipPath').attr('id', cid).append('path').attr('d', 'M' + outline.join('L') + 'Z');
    const g = svg.append('g').attr('clip-path', `url(#${cid})`);
    const cells = g.selectAll('path').data(munis).join('path').attr('d', (_, i) => vor.renderCell(i)).attr('class', 'cc-cell');
    const sel = g.append('path').attr('class', 'cc-sel');
    svg.append('path').attr('d', 'M' + outline.join('L') + 'Z').attr('class', 'cc-outline');
    const t = CC.tip(el);
    const st = { W, n: m.data.length, munis, vor, cells, sel, s: null };
    const find = (ev) => { const [x, y] = d3.pointer(ev, svg.node()); return ccPip(x, y, outline) ? del.find(x, y) : -1; };
    svg.on('pointermove', (ev) => {
      const i = find(ev); if (i < 0 || !st.s) { t.hidden = true; return; }
      const mu = munis[i], yd = st.s.yd, [mx, my] = d3.pointer(ev, el);
      const c = CC.cocaOf(yd, mu.id), d = CC.dOf(yd, mu.id, st.s.p.group);
      CC.showTip(el, t, mx, my, [mu.name,
        'Coca: ' + (c == null ? 'no estimate' : CC.fmt(c) + ' ha'),
        'Civilian deaths (' + CC.SRCNAMES[st.s.p.src] + '): ' + (d == null ? 'not covered' : CC.fmt(d) + (yd.provisional ? ' (provisional)' : '')),
        'Main perpetrator, 1960–2023: ' + mu.bloc]);
    }).on('pointerleave', () => { t.hidden = true; })
      .on('click', (ev) => { const i = find(ev); if (i < 0) return; const id = munis[i].id; dash.setParams({ muni: CC.P().muni === id ? null : id }); });
    svg.style('cursor', 'pointer');
    el._cc = st;
  }
  const st = el._cc;
  st.s = s;
  const fill = (mu) => {
    const c = CC.cocaOf(s.yd, mu.id), d = CC.dOf(s.yd, mu.id, s.p.group);
    if (s.mode === 'coca') return c > 0 ? CC_COCA[ccBin(c, CC_COCA_BR)] : null;
    if (s.mode === 'deaths') return d > 0 ? CC_DEATH[ccBin(d, CC_DEATH_BR)] : null;
    if (s.mode === 'both') return c > 0 || d > 0 ? CC_BIV[ccDeathClass(d)][ccCocaClass(c)] : null;
    return null;
  };
  st.cells.each(function (mu) { const f = fill(mu); this.style.fill = f || ''; this.classList.toggle('cc-zero', !f); });
  st.cells.classed('cc-prov', s.yd.provisional && s.mode !== 'coca');
  const si = s.p.muni ? st.munis.findIndex((mu) => mu.id === s.p.muni) : -1;
  st.sel.attr('d', si >= 0 ? st.vor.renderCell(si) : null);
});

// ---------- scatter with fitted line ----------
const ccReg = (model) => { const r = dash.data('regression'); return r.status === 'ok' && Array.isArray(r.data) ? r.data.find((d) => d.model === model) || null : null; };
dash.draw('scatter', (el) => {
  const m = dash.data('munis');
  if (ccAnyError('munis', 'coca', 'violence')) { el.textContent = 'The scatter’s data didn’t load.'; return; }
  const s = ccState();
  if (m.status !== 'ok' || !s) { el.textContent = '—'; return; }
  el.replaceChildren(); el.style.position = 'relative';
  if (!s.yd.hasCoca) { el.textContent = `No municipal coca estimates for ${s.p.year}: the satellite survey runs from 1999 to 2023. Pick a year in that range to see the scatter.`; return; }
  if (!s.yd.covered) { el.textContent = `${CC.SRCNAMES[s.p.src]} doesn’t cover ${s.p.year}. Pick another year or source.`; return; }
  const p = s.p, info = new Map(m.data.map((r) => [String(r.muni_id), r]));
  const pts = [...CC.ids(s.yd)].map((id) => ({ id, coca: CC.cocaOf(s.yd, id), d: CC.dOf(s.yd, id, p.group), m: info.get(id) || {} })).filter((r) => r.coca > 0 || r.d > 0);
  if (!pts.length) { el.textContent = 'No municipality has coca or recorded deaths for this year, group and source.'; return; }
  const W = Math.max(260, el.clientWidth), H = Math.min(360, Math.max(260, W * 0.62));
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Scatter plot of municipalities: coca hectares against civilian deaths, coloured by main perpetrator, with the fitted regression curve');
  const cmax = Math.max(10, d3.max(pts, (d) => d.coca)), dmax = Math.max(2, d3.max(pts, (d) => d.d));
  const xT = [0, 10, 100, 1000, 10000].filter((v) => v <= cmax * 1.01);
  const yT = [0, 1, 2, 5, 10, 20, 50].filter((v) => v <= dmax * 1.01);
  const ml = Math.ceil(CC.measure(svg, yT.map(String))) + 30, mb = 46, mt = 10, mr = 14;
  const x = d3.scaleSymlog().constant(10).domain([0, cmax]).range([ml, W - mr]).nice();
  const y = d3.scaleSymlog().constant(1).domain([0, dmax]).range([H - mb, mt]).nice();
  svg.append('g').selectAll('line').data(yT).join('line').attr('class', 'cc-grid').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y);
  svg.append('g').selectAll('line').data(xT).join('line').attr('class', 'cc-grid').attr('y1', mt).attr('y2', H - mb).attr('x1', x).attr('x2', x);
  svg.append('g').selectAll('text').data(yT).join('text').attr('class', 'cc-tick').attr('x', ml - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').text(String);
  svg.append('g').selectAll('text').data(xT).join('text').attr('class', 'cc-tick').attr('x', x).attr('y', H - mb + 22).attr('text-anchor', 'middle').text((d) => d3.format('~s')(d));
  svg.append('text').attr('class', 'cc-tick').attr('x', (ml + W - mr) / 2).attr('y', H - 4).attr('text-anchor', 'middle').text('Coca (hectares, log scale)');
  svg.append('text').attr('class', 'cc-tick').attr('transform', `translate(10,${(mt + H - mb) / 2}) rotate(-90)`).attr('text-anchor', 'middle').text('Civilian deaths (log scale)');
  const hash = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return (h % 1000) / 1000; };
  const yy = (d) => y(d.d) + hash(d.id) * 7 - 3.5;
  const order = { 'None recorded': 0, 'State forces': 1, 'Paramilitary & successor': 2, Guerrilla: 3 };
  pts.sort((a, b) => (order[a.m.main_bloc] ?? 0) - (order[b.m.main_bloc] ?? 0));
  svg.append('g').selectAll('circle').data(pts).join('circle')
    .attr('cx', (d) => x(d.coca)).attr('cy', yy).attr('r', 4.5).attr('class', 'cc-dot')
    .style('fill', (d) => CC.blocColor(d.m.main_bloc));
  const fit = ccReg('cross');
  if (fit && fit.intercept != null) {
    const xs = d3.range(0, 61).map((i) => Math.expm1((Math.log1p(cmax) * i) / 60));
    const curve = xs.map((c) => [x(c), y(Math.min(dmax, Math.max(0, Math.expm1(fit.intercept + fit.coef * Math.log1p(c)))))]);
    svg.append('path').datum(curve).attr('class', 'cc-fit').attr('d', d3.line());
    const last = curve[curve.length - 1];
    svg.append('text').attr('class', 'cc-tick cc-fit-label').attr('x', last[0] - 4).attr('y', last[1] - 8).attr('text-anchor', 'end').text('OLS fit');
  }
  const sel = pts.find((d) => d.id === p.muni);
  if (sel) svg.append('circle').attr('cx', x(sel.coca)).attr('cy', yy(sel)).attr('r', 8).attr('class', 'cc-selring');
  const t = CC.tip(el);
  const del = d3.Delaunay.from(pts, (d) => x(d.coca), yy);
  const near = (ev) => { const [mx, my] = d3.pointer(ev, svg.node()); const d = pts[del.find(mx, my)]; return Math.hypot(x(d.coca) - mx, yy(d) - my) < 24 ? d : null; };
  svg.on('pointermove', (ev) => {
    const d = near(ev); if (!d) { t.hidden = true; return; }
    const [mx, my] = d3.pointer(ev, el);
    CC.showTip(el, t, mx, my, [d.m.name || d.id, 'Coca: ' + CC.fmt(d.coca) + ' ha', 'Civilian deaths: ' + CC.fmt(d.d), 'Main perpetrator, 1960–2023: ' + (d.m.main_bloc || '—')]);
  }).on('pointerleave', () => { t.hidden = true; })
    .on('click', (ev) => { const d = near(ev); if (d) dash.setParams({ muni: p.muni === d.id ? null : d.id }); });
  svg.style('cursor', 'pointer');
});

// ---------- regression coefficient plot and table ----------
dash.draw('coefplot', (el) => {
  const r = dash.data('regression');
  if (ccAnyError('coca', 'violence', 'munis')) { el.textContent = 'The regression’s data didn’t load.'; return; }
  if (r.status !== 'ok' || !Array.isArray(r.data)) { el.textContent = '—'; return; }
  el.replaceChildren(); el.style.position = 'relative';
  if (!r.data.length) { el.textContent = 'This source and the coca survey share no years, so there is nothing to estimate.'; return; }
  const rows = r.data, W = Math.max(260, el.clientWidth), rh = 30, mt = 8, mb = 26, H = mt + mb + rows.length * rh;
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Regression coefficients on log coca with 95% confidence intervals, one row per model');
  const narrow = W < 420;
  const ml = narrow ? 8 : Math.min(230, Math.ceil(CC.measure(svg, rows.map((d) => d.label))) + 14), mr = 54;
  const lo = Math.min(0, d3.min(rows, (d) => d.ci_lo)), hi = Math.max(0, d3.max(rows, (d) => d.ci_hi));
  const x = d3.scaleLinear().domain([lo, hi]).nice(5).range([ml, W - mr]);
  const yb = (i) => mt + i * rh + rh / 2 + (narrow ? 6 : 0);
  svg.append('g').selectAll('line').data(x.ticks(5)).join('line').attr('class', 'cc-grid').attr('x1', x).attr('x2', x).attr('y1', mt).attr('y2', H - mb);
  svg.append('g').selectAll('text').data(x.ticks(5)).join('text').attr('class', 'cc-tick').attr('x', x).attr('y', H - 8).attr('text-anchor', 'middle').text(d3.format('~g'));
  svg.append('line').attr('class', 'cc-zero-line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', mt - 2).attr('y2', H - mb);
  rows.forEach((d, i) => {
    const g = svg.append('g');
    if (narrow) g.append('text').attr('class', 'cc-tick').attr('x', ml).attr('y', yb(i) - 10).text(d.label);
    else g.append('text').attr('class', 'cc-coef-label').attr('x', ml - 10).attr('y', yb(i)).attr('dy', '0.32em').attr('text-anchor', 'end').text(d.label);
    g.append('line').attr('class', 'cc-ci').attr('x1', x(d.ci_lo)).attr('x2', x(d.ci_hi)).attr('y1', yb(i)).attr('y2', yb(i)).style('stroke', d.model === 'twfe' ? dash.colors[0] : 'var(--color-fg-muted)');
    g.append('circle').attr('cx', x(d.coef)).attr('cy', yb(i)).attr('r', 5).attr('class', 'cc-coef-dot').style('fill', d.model === 'twfe' ? dash.colors[0] : 'var(--color-fg)');
    g.append('text').attr('class', 'cc-tick').attr('x', W - mr + 8).attr('y', yb(i)).attr('dy', '0.32em').text(d.coef.toFixed(2));
  });
  const t = CC.tip(el);
  svg.on('pointermove', (ev) => {
    const [, my] = d3.pointer(ev, svg.node()); const i = Math.floor((my - mt) / rh); const d = rows[i];
    if (!d) { t.hidden = true; return; }
    const [px, py] = d3.pointer(ev, el);
    CC.showTip(el, t, px, py, [d.label, `β = ${d.coef} (95% CI ${d.ci_lo} to ${d.ci_hi})`, `Clustered/robust SE ${d.se} · R² ${d.r2 ?? '—'} · N ${CC.fmt(d.n)}`, `Years: ${d.years}`]);
  }).on('pointerleave', () => { t.hidden = true; });
});
dash.draw('reg-table', (tb) => {
  const r = dash.data('regression');
  tb.replaceChildren();
  if (r.status !== 'ok' || !Array.isArray(r.data)) return;
  for (const d of r.data) {
    const tr = document.createElement('tr'); tr.dataset.key = d.model;
    for (const [v, num] of [[d.label, false], [d.years, false], [d.coef.toFixed(3), true], [d.ci_lo.toFixed(3), true], [d.ci_hi.toFixed(3), true], [d.r2 == null ? '—' : d.r2.toFixed(3), true], [CC.fmt(d.n), true]]) {
      const td = document.createElement('td'); td.textContent = v; if (num) td.className = 'cc-num'; tr.appendChild(td);
    }
    tb.appendChild(tr);
  }
});
const ccRegField = (f, show) => (el) => { const r = dash.data('reg_head'); const d = r.status === 'ok' && r.data && r.data[0]; el.textContent = d && d[f] != null ? show(d[f]) : '—'; };
dash.draw('fe-pct', ccRegField('fe_pct_per_doubling', (v) => (v > 0 ? '+' : '') + v + '%'));
dash.draw('fe-coef', ccRegField('fe_coef', (v) => v.toFixed(2)));
dash.draw('fe-lo', ccRegField('fe_ci_lo', (v) => v.toFixed(2)));
dash.draw('fe-hi', ccRegField('fe_ci_hi', (v) => v.toFixed(2)));
dash.draw('cx-coef', ccRegField('cross_coef', (v) => v.toFixed(2)));
dash.draw('cx-n', ccRegField('cross_n', (v) => CC.fmt(v)));

// ---------- timeline navigator ----------
dash.draw('timeline', (el) => {
  const n = dash.data('national');
  if (ccAnyError('coca', 'violence')) { el.textContent = 'The timeline’s data didn’t load.'; return; }
  if (n.status !== 'ok' || !Array.isArray(n.data)) { el.textContent = '—'; return; }
  el.replaceChildren(); el.style.position = 'relative';
  const rows = n.data, p = CC.P(), W = Math.max(260, el.clientWidth), Hd = 120, gap = 10, Hc = 44, mb = 20, H = Hd + gap + Hc + mb, ml = 8, mr = 8;
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Timeline 1960 to 2024: civilian deaths in the chosen source above, national coca hectares below, with historical periods shaded. Click a year to move the page to it.');
  const x = d3.scaleBand().domain(rows.map((r) => r.year)).range([ml, W - mr]).padding(0.12);
  const cx = (yr) => x(yr) + x.bandwidth() / 2;
  CC.eraBands(svg, x, 0, Hd + gap + Hc, true);
  const yd = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.deaths || 0) || 1]).range([Hd, 16]);
  const yc = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.coca_ha || 0) || 1]).range([Hd + gap + Hc, Hd + gap + 4]);
  svg.append('g').selectAll('rect').data(rows.filter((r) => r.deaths != null)).join('rect')
    .attr('x', (r) => x(r.year)).attr('width', x.bandwidth()).attr('y', (r) => yd(r.deaths)).attr('height', (r) => Math.max(0, Hd - yd(r.deaths)))
    .attr('class', (r) => 'cc-tl-bar' + (r.provisional ? ' cc-tl-prov' : '')).style('fill', dash.colors[1]);
  const cr = rows.filter((r) => r.coca_ha != null);
  svg.append('path').datum(cr).attr('class', 'cc-tl-coca').style('fill', dash.colors[0]).attr('d', d3.area().x((r) => cx(r.year)).y0(Hd + gap + Hc).y1((r) => yc(r.coca_ha)));
  svg.append('text').attr('class', 'cc-tick').attr('x', cr.length ? x(cr[0].year) - 4 : ml).attr('y', Hd + gap + Hc - 4).attr('text-anchor', 'end').text('Coca →');
  svg.append('g').selectAll('text').data(CC.yearTicks(rows.map((r) => r.year), x.step())).join('text').attr('class', 'cc-tick').attr('x', cx).attr('y', H - 4).attr('text-anchor', 'middle').text((d) => d);
  const sx = cx(p.year);
  svg.append('line').attr('class', 'cc-tl-cursor').attr('x1', sx).attr('x2', sx).attr('y1', 2).attr('y2', Hd + gap + Hc);
  svg.append('circle').attr('class', 'cc-tl-knob').attr('cx', sx).attr('cy', 4).attr('r', 4);
  const t = CC.tip(el);
  const at = (ev) => { const [mx] = d3.pointer(ev, svg.node()); const i = Math.max(0, Math.min(rows.length - 1, Math.floor((mx - ml) / x.step()))); return rows[i]; };
  let drag = false;
  const hit = svg.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', H).attr('fill', 'transparent').style('cursor', 'pointer');
  hit.on('pointerdown', (ev) => { drag = true; hit.node().setPointerCapture(ev.pointerId); dash.setParams({ year: at(ev).year }); })
    .on('pointerup', () => { drag = false; })
    .on('pointermove', (ev) => {
      const r = at(ev); if (drag && r.year !== CC.P().year) dash.setParams({ year: r.year });
      const [mx, my] = d3.pointer(ev, el);
      CC.showTip(el, t, mx, my, [String(r.year) + (r.provisional ? ' (provisional)' : ''), 'Civilian deaths: ' + (r.deaths == null ? 'not covered' : CC.fmt(r.deaths)), 'Coca: ' + (r.coca_ha == null ? 'no estimate' : CC.fmt(r.coca_ha) + ' ha')]);
    }).on('pointerleave', () => { t.hidden = true; drag = false; });
});

// ---------- national trends ----------
dash.draw('trend-coca', (el) => {
  const n = dash.data('national');
  if (ccAnyError('coca', 'violence')) { el.textContent = 'This chart’s data didn’t load.'; return; }
  if (n.status !== 'ok' || !Array.isArray(n.data)) { el.textContent = '—'; return; }
  CC.yearChart(el, { kind: 'line', rows: n.data.filter((r) => r.year >= 1995), y: 'coca_ha', color: dash.colors[0], selYear: CC.P().year, label: 'National coca hectares by year, 1999 to 2023', tipLabel: 'Coca (ha)', onClick: (yr) => dash.setParams({ year: yr }), height: 190 });
});
dash.draw('trend-deaths', (el) => {
  const n = dash.data('national');
  if (ccAnyError('coca', 'violence')) { el.textContent = 'This chart’s data didn’t load.'; return; }
  if (n.status !== 'ok' || !Array.isArray(n.data)) { el.textContent = '—'; return; }
  const p = CC.P(), keys = CC.SETS[p.group].map((g) => 'deaths_' + g);
  CC.yearChart(el, { kind: 'stack', eras: true, rows: n.data, keys, colors: (k) => CC.keyColor(k.slice(7)), keyName: (k) => CC.NAMES[k.slice(7)], prov: (r) => r.provisional, selYear: p.year, label: 'National civilian deaths in the chosen source, by armed actor and year, 1960 to 2024', onClick: (yr) => dash.setParams({ year: yr }), height: 240, tickFmt: d3.format(',') });
});

// ---------- source comparison ----------
dash.draw('compare', (el) => {
  const b = dash.data('by_source');
  if (ccAnyError('coca', 'violence')) { el.textContent = 'This chart’s data didn’t load.'; return; }
  if (b.status !== 'ok' || !Array.isArray(b.data)) { el.textContent = '—'; return; }
  CC.yearChart(el, {
    kind: 'multi', eras: true, rows: b.data, series: CC.SRC.map((s) => ({ key: s, name: CC.SRCNAMES[s], color: CC.srcColor(s) })),
    prov: (r, k) => r[k + '_prov'], selYear: CC.P().year, height: 240, tickFmt: d3.format(','),
    label: 'National civilian deaths by source and year, 1960 to 2024', onClick: (yr) => dash.setParams({ year: yr }),
  });
});
dash.draw('compare-table', (tb) => {
  const b = dash.data('by_source');
  tb.replaceChildren();
  if (b.status !== 'ok' || !Array.isArray(b.data)) return;
  const sel = CC.P().year;
  for (const r of [...b.data].reverse()) {
    const tr = document.createElement('tr');
    tr.dataset.key = String(r.year); tr.tabIndex = 0;
    if (r.year === sel) tr.className = 'cc-row-sel';
    const cells = [[String(r.year), false, false], ...CC.SRC.map((s) => [r[s] == null ? '—' : CC.fmt(r[s]), true, r[s + '_prov']]), [r.obs_to_ged == null ? '—' : r.obs_to_ged.toFixed(1), true, r.obs_prov || r.ged_prov]];
    for (const [v, num, pv] of cells) { const td = document.createElement('td'); td.textContent = v; td.className = (num ? 'cc-num' : '') + (pv && v !== '—' ? ' cc-provtxt' : ''); tr.appendChild(td); }
    const pick = () => dash.setParams({ year: r.year });
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    tb.appendChild(tr);
  }
});
const ccRatio = (f) => (el) => { const u = dash.data('undercount'); const r = u.status === 'ok' && u.data && u.data[0]; el.textContent = r && r[f] != null ? r[f].toFixed(1) : '—'; };
dash.draw('ratio-pre', ccRatio('ratio_1989_2015'));
dash.draw('ratio-post', ccRatio('ratio_2017_on'));

// ---------- detail panel ----------
const ccChosen = () => {
  const m = dash.data('munis'), p = CC.P();
  if (m.status !== 'ok' || !p.muni) return null;
  return m.data.find((r) => String(r.muni_id) === p.muni) || null;
};
dash.draw('d-name', (el) => { const c = ccChosen(); el.textContent = c ? c.name : '—'; });
dash.draw('d-dept', (el) => { const c = ccChosen(); el.textContent = c ? c.department + ' · code ' + c.muni_id : '—'; });
dash.draw('d-bloc', (el) => { const c = ccChosen(); el.textContent = c ? c.main_bloc + (c.main_group !== 'none' ? ' (' + (CC.NAMES[c.main_group] || c.main_group) + ')' : '') : '—'; });
dash.draw('d-coca', (el) => {
  const s = dash.data('muni_series');
  if (s.status !== 'ok' || !s.data.length) { el.textContent = '—'; return; }
  CC.yearChart(el, { kind: 'line', rows: s.data.filter((r) => r.year >= 1995), y: 'coca_ha', color: dash.colors[0], selYear: CC.P().year, label: 'Coca hectares in the chosen municipality by year', tipLabel: 'Coca (ha)', height: 120, onClick: (yr) => dash.setParams({ year: yr }) });
});
dash.draw('d-deaths', (el) => {
  const s = dash.data('muni_series');
  if (s.status !== 'ok' || !s.data.length) { el.textContent = '—'; return; }
  const p = CC.P(), keys = CC.SETS[p.group].map((g) => 'deaths_' + g);
  CC.yearChart(el, { kind: 'stack', rows: s.data, keys, colors: (k) => CC.keyColor(k.slice(7)), keyName: (k) => CC.NAMES[k.slice(7)], prov: (r) => r.provisional, selYear: p.year, label: 'Civilian deaths in the chosen municipality by actor and year', height: 130, tickFmt: d3.format('d'), integer: true, onClick: (yr) => dash.setParams({ year: yr }) });
});
dash.draw('d-sources', (el) => {
  const s = dash.data('muni_series');
  if (s.status !== 'ok' || !s.data.length) { el.textContent = '—'; return; }
  CC.yearChart(el, { kind: 'multi', rows: s.data, series: CC.SRC.map((k) => ({ key: 'src_' + k, name: CC.SRCNAMES[k], color: CC.srcColor(k) })), prov: (r, k) => r[k + '_prov'], selYear: CC.P().year, label: 'Civilian deaths in the chosen municipality in each source by year', height: 120, tickFmt: d3.format('d'), integer: true, onClick: (yr) => dash.setParams({ year: yr }) });
});
dash.draw('d-groups', (el) => {
  const s = dash.data('muni_series');
  el.replaceChildren();
  if (s.status !== 'ok' || !s.data.length) return;
  const tot = CC.KEYS.map((g) => ({ g, n: d3.sum(s.data, (r) => r['deaths_' + g] || 0), yrs: s.data.filter((r) => r['deaths_' + g] > 0).map((r) => r.year) })).filter((d) => d.n > 0).sort((a, b) => b.n - a.n);
  if (!tot.length) { const li = document.createElement('li'); li.textContent = `No killings of civilians recorded here by ${CC.SRCNAMES[CC.P().src]}.`; el.appendChild(li); return; }
  for (const d of tot) {
    const li = document.createElement('li');
    const sw = document.createElement('span'); sw.className = 'cc-sw'; sw.style.background = CC.keyColor(d.g);
    const tx = document.createElement('span');
    const a = d3.min(d.yrs), b = d3.max(d.yrs);
    tx.textContent = `${CC.NAMES[d.g]}: ${CC.fmt(d.n)} ${d.n === 1 ? 'death' : 'deaths'}, ${a === b ? 'in ' + a : a + '–' + b}`;
    li.append(sw, tx); el.appendChild(li);
  }
});

// ---------- headline words and cards ----------
const ccHead = () => { const h = dash.data('headline'); return h.status === 'ok' && h.data && h.data[0] ? h.data[0] : null; };
const ccHeadField = (f, show) => (el) => { const h = ccHead(); el.textContent = h && h[f] != null ? show(h[f]) : '—'; };
dash.draw('yr', (el) => { el.textContent = String(CC.P().year); });
dash.draw('prev-yr', (el) => { el.textContent = String(CC.P().year - 1); });
dash.draw('grp', (el) => { el.textContent = CC.SETNAMES[CC.P().group]; });
dash.draw('srcname', (el) => { el.textContent = CC.SRCNAMES[CC.P().src]; });
dash.draw('k-coca', ccHeadField('coca_ha', CC.fmt));
dash.draw('k-deaths', ccHeadField('deaths', CC.fmt));
dash.draw('k-munis', ccHeadField('munis_with_coca', CC.fmt));
dash.draw('k-share', ccHeadField('share_deaths_in_coca_pct', (v) => v + '%'));
dash.draw('k-state', ccHeadField('state_deaths', CC.fmt));
dash.draw('k-state-share', ccHeadField('state_share_pct', (v) => v + '%'));
const ccChange = (field) => (el) => {
  const h = ccHead(), v = h ? h[field] : null;
  el.classList.remove('cc-up', 'cc-down');
  if (v == null) { el.textContent = '—'; return; }
  el.textContent = (v > 0 ? '▲ +' : v < 0 ? '▼ ' : '') + v + '%';
  el.classList.add(v > 0 ? 'cc-up' : 'cc-down');
};
dash.draw('k-coca-chg', ccChange('coca_change_pct'));
dash.draw('k-deaths-chg', ccChange('deaths_change_pct'));
const ccSpark = (key, color) => (el) => { const n = dash.data('national'); if (n.status !== 'ok' || !Array.isArray(n.data)) { el.replaceChildren(); return; } CC.spark(el, key === 'coca_ha' ? n.data.filter((r) => r.year >= 1995) : n.data, key, color(), CC.P().year); };
dash.draw('spark-coca', ccSpark('coca_ha', () => dash.colors[0]));
dash.draw('spark-deaths', ccSpark('deaths', () => dash.colors[1]));
dash.draw('spark-state', ccSpark('deaths_state', () => dash.colors[6]));

// ---------- ranked table ----------
dash.draw('ranked', (tb) => {
  const r = dash.data('ranked');
  tb.replaceChildren();
  if (r.status !== 'ok' || !Array.isArray(r.data)) return;
  const sel = CC.P().muni;
  for (const d of r.data) {
    const tr = document.createElement('tr');
    tr.dataset.key = d.muni_id; tr.tabIndex = 0;
    if (d.muni_id === sel) tr.className = 'cc-row-sel';
    for (const [v, num] of [[d.name, false], [d.department, false], [d.coca_ha == null ? '—' : CC.fmt(d.coca_ha), true], [d.deaths == null ? '—' : CC.fmt(d.deaths), true], [d.main_bloc, false]]) {
      const td = document.createElement('td'); td.textContent = v ?? '—'; if (num) td.className = 'cc-num'; tr.appendChild(td);
    }
    const pick = () => dash.setParams({ muni: sel === d.muni_id ? null : d.muni_id });
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    tb.appendChild(tr);
  }
});

// ---------- controls, tabs, legends ----------
(() => {
  const showTab = (id, link) => {
    document.querySelectorAll('.cc-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    document.querySelectorAll('.cc-panel').forEach((s) => { s.hidden = s.id !== id; });
    if (link) dash.setLink(id);
  };
  document.querySelectorAll('.cc-tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab, true)));
  if ((location.hash || '').slice(1) === 'methods') showTab('methods', false);

  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => dash.setParams({ mode: b.dataset.mode })));
  document.querySelectorAll('select.cc-group').forEach((s) => s.addEventListener('change', () => dash.setParams({ group: s.value })));
  document.querySelectorAll('select.cc-src').forEach((s) => s.addEventListener('change', () => dash.setParams({ src: s.value })));
  document.querySelectorAll('input.cc-year').forEach((s) => s.addEventListener('input', () => dash.setParams({ year: Number(s.value) })));
  document.querySelectorAll('.cc-clear').forEach((b) => b.addEventListener('click', () => dash.setParams({ muni: null })));
  document.querySelectorAll('.cc-to-obs').forEach((b) => b.addEventListener('click', () => dash.setParams({ src: 'obs' })));
  document.querySelectorAll('.cc-era').forEach((b) => b.addEventListener('click', () => dash.setParams({ year: Number(b.dataset.year) })));

  let timer = null;
  const setPlaying = (on) => {
    document.querySelectorAll('.cc-play-on').forEach((e) => { e.hidden = !on; });
    document.querySelectorAll('.cc-play-off').forEach((e) => { e.hidden = on; });
  };
  document.querySelectorAll('.cc-play').forEach((b) => b.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = null; setPlaying(false); return; }
    if (CC.P().year >= 2024) dash.setParams({ year: 1960 });
    setPlaying(true);
    timer = setInterval(() => {
      const y = CC.P().year;
      if (y >= 2024) { clearInterval(timer); timer = null; setPlaying(false); return; }
      dash.setParams({ year: y + 1 });
    }, 600);
  }));

  dash.onData(() => {
    const p = CC.P(), s = ccState();
    const mode = s ? s.mode : p.mode;
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === p.mode)));
    document.querySelectorAll('select.cc-group').forEach((el) => { if (document.activeElement !== el) el.value = p.group; });
    document.querySelectorAll('select.cc-src').forEach((el) => { if (document.activeElement !== el) el.value = p.src; });
    document.querySelectorAll('input.cc-year').forEach((el) => { if (document.activeElement !== el || timer) el.value = String(p.year); });
    document.querySelectorAll('[data-legend]').forEach((e) => { e.hidden = e.dataset.legend !== mode; });
    document.querySelectorAll('[data-sort]').forEach((e) => { e.hidden = (e.dataset.sort === 'deaths') !== ((p.mode === 'deaths' || (s && !s.yd.hasCoca)) && !!(s && s.yd.covered)); });
    const notes = {
      prov: !!(s && s.yd.provisional), nococa: !!(s && s.yd.covered && !s.yd.hasCoca), uncovered: !!(s && !s.yd.covered),
      suggestobs: !!(s && !s.yd.covered && s.p.src !== 'obs' && s.obsCovers),
      hascoca: !s || s.yd.hasCoca, covered: !s || s.yd.covered, both: !s || (s.yd.hasCoca && s.yd.covered),
    };
    document.querySelectorAll('[data-note]').forEach((e) => { e.hidden = !notes[e.dataset.note]; });
    document.querySelectorAll('.cc-era').forEach((b) => b.setAttribute('aria-pressed', String(p.year >= +b.dataset.from && p.year <= +b.dataset.to)));
    document.querySelectorAll('.cc-era-text').forEach((e) => { e.hidden = !(p.year >= +e.dataset.from && p.year <= +e.dataset.to); });
    document.querySelectorAll('.cc-detail-empty').forEach((e) => { e.hidden = !!p.muni; });
    document.querySelectorAll('.cc-detail-body').forEach((e) => { e.hidden = !p.muni; });
    const col = (c) => (c === 'muted' ? 'var(--cds-chart-muted)' : dash.colors[+c]);
    document.querySelectorAll('[data-c]').forEach((e) => { e.style.setProperty('--cc-c', col(e.dataset.c)); });
    document.querySelectorAll('[data-c2]').forEach((e) => { e.style.setProperty('--cc-c2', col(e.dataset.c2)); });
  });

  const printOn = () => document.querySelectorAll('.cc-panel').forEach((s) => { s.hidden = false; });
  const printOff = () => showTab(document.querySelector('.cc-tab[aria-selected="true"]')?.dataset.tab || 'explore', false);
  window.addEventListener('beforeprint', printOn);
  window.addEventListener('afterprint', printOff);
})();
