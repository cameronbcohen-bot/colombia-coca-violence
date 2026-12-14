// Minimal dashboard runtime: loads the CSV files, runs the calculations in dependency order,
// redraws every [data-draw] element and keeps the page state in the URL.
(() => {
  const DATASETS = { munis: 'data/municipalities.csv', coca: 'data/coca.csv', violence: 'data/violence.csv' };
  const DEFAULTS = { year: 2022, group: 'all', mode: 'both', muni: '', src: 'obs' };
  const calcs = new Map(), draws = new Map(), handlers = [];
  const loaded = {};
  let results = {}, pending = false;

  const readParams = () => {
    const q = new URLSearchParams(location.search), p = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (q.has(k)) p[k] = k === 'year' ? Number(q.get(k)) : q.get(k);
    return p;
  };
  let params = readParams();
  const writeParams = () => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== '' && v != null && v !== DEFAULTS[k]) q.set(k, v);
    const qs = q.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  };

  function compute() {
    results = {};
    for (const [id, r] of Object.entries(loaded)) results[id] = r;
    const visiting = new Set();
    const get = (id) => {
      if (results[id]) return results[id];
      const def = calcs.get(id);
      if (!def) return { status: 'loading' };
      if (visiting.has(id)) return { status: 'error', error: 'circular inputs' };
      visiting.add(id);
      const ins = (def.inputs || []).map(get);
      let r;
      if (ins.some((x) => x.status === 'error')) r = { status: 'error' };
      else if (ins.some((x) => x.status !== 'ok')) r = { status: 'loading' };
      else {
        try { r = { status: 'ok', data: def.fn(...ins.map((x) => x.data)) }; }
        catch (e) { console.error('calc ' + id, e); r = { status: 'error', error: String(e) }; }
      }
      visiting.delete(id);
      return (results[id] = r);
    };
    for (const id of calcs.keys()) get(id);
  }

  function render() {
    pending = false;
    compute();
    for (const [id, fn] of draws) {
      document.querySelectorAll(`[data-draw="${id}"]`).forEach((el) => {
        try { fn(el); } catch (e) { console.error('draw ' + id, e); }
      });
    }
    for (const fn of handlers) { try { fn(); } catch (e) { console.error(e); } }
  }
  const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(render); } };

  window.dash = {
    // Categorical order (Okabe–Ito based, readable on light and dark): FARC/coca, ELN/deaths, dissidents, paramilitaries, Clan del Golfo, other, state, spare
    colors: ['#4C9BE8', '#E69F00', '#009E73', '#CC79A7', '#E5D530', '#8B7FD6', '#D55E00', '#999999'],
    params: () => ({ ...params }),
    setParams(p) {
      for (const [k, v] of Object.entries(p)) params[k] = v == null ? DEFAULTS[k] ?? '' : v;
      writeParams();
      schedule();
    },
    setLink(id) { history.replaceState(null, '', location.pathname + location.search + '#' + id); },
    data: (id) => results[id] || { status: 'loading' },
    calc: (id, def) => { calcs.set(id, def); },
    draw: (id, fn) => { draws.set(id, fn); },
    onData: (fn) => { handlers.push(fn); },
  };

  window.addEventListener('popstate', () => { params = readParams(); schedule(); });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(schedule, 150); });

  document.addEventListener('DOMContentLoaded', () => {
    schedule();
    Promise.all(Object.entries(DATASETS).map(([id, url]) => d3.csv(url)
      .then((data) => { loaded[id] = { status: 'ok', data }; })
      .catch((e) => { console.error(url, e); loaded[id] = { status: 'error', error: String(e) }; })))
      .then(() => { document.documentElement.classList.add('cc-ready'); schedule(); });
  });
})();
