// Shared parts of the tree change explorer: settings, record helpers, links out, and the feedback store.
//
// Feedback is kept in this browser (localStorage) at once, and when the page is served by serve.py it is also sent to
// the server, which appends it to a JSON-lines file on disk. Opened from disk (file://) or from a plain web host, the
// page keeps feedback in the browser only; Export writes it to a file that feedback.py reads.
'use strict';
const CFG = window.SITE_CONFIG || {sets: [], years: []};
const DATA = window.SITE_DATA || {};

const VERDICTS = [
  ['right', 'Map right', '1'], ['wrong', 'Map wrong', '2'], ['unsure', 'Unsure', '3']];
// what the imagery shows: one row of buttons (9 Dec 2026, from the first review round: fewer choices, the tags used
// folded in, "grew" dropped). feedback.py maps them onto gained / lost / declined / same for the rule sweep.
const LOOKS = [
  ['planted', 'planted', 'p'], ['regrowth', 'natural regrowth', 'r'], ['cleared', 'cleared', 'c'],
  ['dieback', 'dieback / thinning', 'd'], ['same_trees', 'same trees', 's'], ['same_none', 'no trees either time', 'o'],
  ['unclear', "can't tell", 'u']];
const OLD_LOOKS = {gained: 'trees gained', grew: 'trees grew', lost: 'trees lost', declined: 'thinned / dying'};
const TRUTHS = LOOKS;
const TAGS = [];

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}
function dirOf(d) { return d === 'loss' || d === 'gain' ? d : 'other'; }
function fmt(v, unit) { return v == null ? '–' : v + (unit || ''); }
function setInfo(k) { return CFG.sets.find(s => s.key === k) || {key: k, title: k, short: k, n: 0}; }

// ---------------------------------------------------------------- links out
function eeLink(lat, lon, zoom, set, sid) {
  if (!CFG.eeApp) return null;
  let h = `#lat=${(+lat).toFixed(6)};lon=${(+lon).toFixed(6)};zoom=${zoom || 17}`;
  if (sid) h += `;set=${encodeURIComponent(set)};sid=${encodeURIComponent(sid)}`;
  return CFG.eeApp + h;
}
function waybackLink(lat, lon) {
  return `https://livingatlas.arcgis.com/wayback/#mapCenter=${(+lon).toFixed(6)}%2C${(+lat).toFixed(6)}%2C18`;
}
function gmapsLink(lat, lon) {
  return `https://www.google.com/maps/@?api=1&map_action=map&center=${(+lat).toFixed(6)},${(+lon).toFixed(6)}&zoom=18&basemap=satellite`;
}
function linksHTML(d, set) {
  const ee = eeLink(d.lat, d.lon, 17, set, d.sid);
  return (ee ? `<a href="${esc(ee)}" target="_blank" rel="noopener" title="Open this spot on the Earth Engine change map">Change map</a>` : '') +
    `<a href="${esc(waybackLink(d.lat, d.lon))}" target="_blank" rel="noopener" title="Every Esri Wayback capture here">Wayback</a>` +
    `<a href="${esc(gmapsLink(d.lat, d.lon))}" target="_blank" rel="noopener">Google Maps</a>`;
}

// colour of a cover change (%), as on the map: red loss, green gain
const DC_STOPS = [[-60, [165, 15, 21]], [-35, [222, 45, 38]], [-20, [252, 146, 114]], [0, [247, 247, 247]],
  [20, [161, 217, 155]], [35, [49, 163, 84]], [60, [0, 89, 42]]];
function dcColor(v) {
  v = Math.max(-60, Math.min(60, +v || 0));
  for (let i = 1; i < DC_STOPS.length; i++) {
    const [x1, c1] = DC_STOPS[i], [x0, c0] = DC_STOPS[i - 1];
    if (v <= x1) { const t = (v - x0) / (x1 - x0); return `rgb(${c0.map((c, k) => Math.round(c + t * (c1[k] - c))).join(',')})`; }
  }
  return 'rgb(0,89,42)';
}
// the maps' years (config.js; nine years to 2025 where it does not say) and the last three as text, e.g. 2024-26
const MAPYEARS = ((window.SITE_CONFIG || {}).years || [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]).map(Number);
const LASTY = MAPYEARS[MAPYEARS.length - 1], AFTER = `${LASTY - 2}-${String(LASTY).slice(2)}`;
function dcBadge(v, small) {
  if (v == null || isNaN(v)) return '';
  const r = Math.round(v);
  return `<span class="dcb${small ? ' sm' : ''}" style="background:${dcColor(r)};color:${Math.abs(r) > 30 ? '#fff' : '#111'}" title="Cover change, mean ${AFTER} minus mean 2017-19 (%)">${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%</span>`;
}
// mapped height change (m): mean of the last three years minus mean 2017-19 of a yearly series in metres (null when a window is empty)
function heightChange(h) {
  if (!h || h.length < 6) return null;
  const mean = a => { const v = a.filter(x => x != null); return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null; };
  const a = mean(h.slice(0, 3)), b = mean(h.slice(-3));
  return a == null || b == null ? null : b - a;
}
// the height change as the panel's badge, on the cover change's red-green scale (full colour at 12 m)
function dhBadge(dh, waiting) {
  if (dh == null || isNaN(dh)) return `<div class="badge dh none" title="Mapped height change, mean ${AFTER} minus mean 2017-19">${waiting ? '…' : '–'}</div>`;
  const r = Math.abs(dh) < 10 ? Math.round(dh * 10) / 10 : Math.round(dh);
  return `<div class="badge dh" style="background:${dcColor(r * 5)};color:${Math.abs(r) > 6 ? '#fff' : '#111'}"
    title="Mapped height change, mean ${AFTER} minus mean 2017-19">${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(Math.abs(r) < 10 ? 1 : 0)} m</div>`;
}
// top of the cover chart's y-axis: the smallest of 10, 20 ... 100 % that holds the series
function coverMax(vals) {
  const m = Math.max(0, ...(vals || []).filter(v => v != null));
  return [10, 20, 30, 40, 50, 60, 80, 100].find(s => s >= m) || 100;
}
function fmtHa(a) { return a == null ? '' : a < 0.1 ? `${Math.round(a * 10000)} m²` : a < 10 ? `${a.toFixed(2)} ha` : `${Math.round(a)} ha`; }

// a yearly series from 2017 (nine values to 2025, ten to 2026) as a small chart: year ticks, the before and after windows shaded, imagery captures as
// marks on the time axis (marks: [{date: 'YYYY-MM-DD' or 'YYYY-MM', kind: 'esri' | 'act'}]), the change year
function seriesSVG(vals, o) {
  o = o || {};
  // the time axis reaches back to the earliest imagery capture (from 2014), so captures before the maps show too
  const first = Math.min(...(o.marks || []).map(m => +String(m.date || '').slice(0, 4)).filter(v => v >= 2010), 2017);
  const S0 = 2017, Y0 = Math.max(2014, first), Y1 = Math.max(2026, S0 + (vals || []).length), S1 = S0 + (vals || []).length, W = 460, H = 104, L = 30, Rr = 8, T = 16, B = 30;
  const ok = (vals || []).filter(v => v != null);
  if (!ok.length) return '';
  const max = o.max || Math.max(5, Math.ceil(Math.max(...ok) / 5) * 5);
  const x = t => L + (t - Y0) / (Y1 - Y0) * (W - L - Rr), y = v => T + (1 - v / max) * (H - T - B);
  const parts = [];
  parts.push(`<rect x="${x(2017)}" y="${T}" width="${x(2020) - x(2017)}" height="${H - T - B}" class="band"/>`,
    `<rect x="${x(S1 - 3)}" y="${T}" width="${x(S1) - x(S1 - 3)}" height="${H - T - B}" class="band"/>`);
  for (const v of [0, max / 2, max]) parts.push(`<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`,
    `<text x="${L - 4}" y="${y(v) + 4}" class="ytk">${Math.round(v)}</text>`);
  for (let yr = Y0; yr < Y1; yr++) parts.push(`<line x1="${x(yr)}" x2="${x(yr)}" y1="${H - B}" y2="${H - B + 4}" class="tk"/>`,
    `<text x="${x(yr + 0.5)}" y="${H - B + 14}" class="xtk">${Y1 - Y0 > 9 ? `'${String(yr).slice(2)}` : yr}</text>`);
  if (o.change) parts.push(`<line x1="${x(o.change)}" x2="${x(o.change)}" y1="${T}" y2="${H - B}" class="chg"/>`);
  for (const m of o.marks || []) {
    const d = String(m.date || ''), t = +d.slice(0, 4) + ((+d.slice(5, 7) || 6) - 1) / 12 + ((+d.slice(8, 10) || 15) - 1) / 365;
    if (!(t >= Y0 - 0.2 && t <= Y1)) continue;
    parts.push(`<path d="M${x(t) - 4},${H - B + 24} l4,-6 l4,6z" class="mk ${m.kind === 'act' ? 'act' : 'esri'}"><title>imagery ${esc(d)}</title></path>`,
      `<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}" class="mkl ${m.kind === 'act' ? 'act' : 'esri'}"/>`);
  }
  let seg = [];
  const segs = [];
  vals.forEach((v, i) => { if (v == null) { if (seg.length) segs.push(seg); seg = []; } else seg.push(`${x(S0 + i + 0.5).toFixed(1)},${y(v).toFixed(1)}`); });
  if (seg.length) segs.push(seg);
  for (const sg of segs) parts.push(`<polyline points="${sg.join(' ')}" style="stroke:${o.color || 'var(--cover)'}"/>`);
  vals.forEach((v, i) => { if (v != null) parts.push(`<circle cx="${x(S0 + i + 0.5).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.6" style="fill:${o.color || 'var(--cover)'}"><title>${S0 + i}: ${v}${o.unit || ''}</title></circle>`); });
  parts.push(`<text x="${L}" y="11" class="lab">${esc(o.label || '')}${o.unit ? ` (${esc(o.unit.trim())})` : ''}</text>`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || '')} 2017 to ${S1 - 1}">${parts.join('')}</svg>`;
}

// the feedback form (detail views of both pages)
function fbForm(f, mapped) {
  f = f || {};
  const old = OLD_LOOKS[f.truth];
  return `<form class="fb" id="fbform" autocomplete="off">
    <fieldset><legend>Is the mapped <b>${esc(mapped)}</b> right?</legend>${VERDICTS.map(([k, t, key]) =>
      `<button type="button" data-v="${k}" class="vb vb-${k}" aria-pressed="${f.verdict === k}">${esc(t)}</button>`).join('')}</fieldset>
    <fieldset><legend>What happened, by the imagery?</legend>${LOOKS.map(([k, t, key]) =>
      `<button type="button" data-t="${k}" class="tb" aria-pressed="${f.truth === k}">${esc(t)}</button>`).join('')}
      ${old ? `<span class="muted small">earlier answer: ${esc(old)}</span>` : ''}</fieldset>
    <label class="note">Comment <span class="muted">(<kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves and goes to the next group)</span>
      <textarea id="fbnote" rows="3" maxlength="2000" placeholder="What did the map get right or wrong here?">${esc(f.note || '')}</textarea></label>
    <div class="saved" id="fbsaved">${f.updated ? 'Saved ' + new Date(f.updated).toLocaleString() : ''}</div></form>`;
}

// yearly cover as a small line (0-100 %)
function spark(c, w, h) {
  const W = w || 96, H = h || 24, n = c.length - 1;
  const pts = c.map((y, i) => y == null ? null : `${(i * W / n).toFixed(1)},${(H - y / 100 * H).toFixed(1)}`).filter(Boolean);
  return `<svg class="spark" width="${W}" height="${H}" viewBox="-2 -2 ${W + 4} ${H + 4}" aria-hidden="true">` +
    `<rect x="0" y="0" width="${W}" height="${H}" rx="2"/><polyline points="${pts.join(' ')}"/></svg>`;
}

// ---------------------------------------------------------------- feedback store
// true when served by serve.py on gadi (through VS Code's port forwarding)
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const CONTACT = 'christopher.bradley@anu.edu.au';
const FB = (() => {
  const KEY = 'tce-feedback-v1', PEND = 'tce-feedback-pending-v1', NAME = 'tce-reviewer';
  let recs = {}, pending = {}, sent = {}, server = false, listeners = [], status = 'local', lastErr = '';
  const ls = {
    get(k, dflt) { try { const v = localStorage.getItem(k); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  recs = ls.get(KEY, {}) || {};
  pending = ls.get(PEND, {}) || {};
  const id = (set, sid) => set + '/' + sid;
  const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  const newer = (a, b) => !b || (a && (a.updated || '') > (b.updated || ''));
  // several tabs share one localStorage: fold in what the others wrote before writing our copy back
  function absorb() {
    let n = 0;
    const disk = ls.get(KEY, {}) || {}, dp = ls.get(PEND, {}) || {};
    for (const [k, r] of Object.entries(disk)) if (newer(r, recs[k])) { recs[k] = r; n++; }
    for (const [k, r] of Object.entries(dp))
      if (newer(r, pending[k]) && !newer(recs[k], r) && (!sent[k] || (r.updated || '') > sent[k])) pending[k] = r;
    return n;
  }
  function persist() { absorb(); ls.set(KEY, recs); ls.set(PEND, pending); }   // pending = this tab's view, sent ones dropped
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === PEND) { if (absorb()) emit(); } });
  const mine = r => (r.reviewer || '') === (ls.get(NAME, '') || '');

  // one reviewer per browser: records written under another name stay out of this store
  function merge(list) {
    let n = 0;
    for (const r of list) {
      if (!r || !r.set || !r.sid || !mine(r)) continue;
      const k = id(r.set, r.sid);
      if (newer(r, recs[k])) { recs[k] = r; n++; }
    }
    if (n) persist();
    return n;
  }
  async function api(path, opts) {
    const r = await fetch(path, Object.assign({cache: 'no-store'}, opts || {}));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  let flushing = false, again = false;
  // on the public site, where there is no serve.py: each saved answer goes to CFG.feedbackUrl (a Google Apps Script web
  // app that appends it to a Sheet). A plain-text POST needs no CORS preflight; its answer cannot be read, so a request
  // that goes through counts as sent.
  const PUBLIC_URL = (window.SITE_CONFIG || {}).feedbackUrl || '';
  async function postPublic(r) {
    await fetch(PUBLIC_URL, {method: 'POST', mode: 'no-cors', headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify(Object.assign({page: location.pathname.split('/').pop() || 'index.html'}, r))});
  }
  async function flush() {
    if (!server && !(PUBLIC_URL && status === 'public')) return;
    if (flushing) { again = true; return; }          // one flush at a time; a save during it runs another after
    flushing = true;
    try { await flushOnce(); } finally { flushing = false; }
    if (again) { again = false; flush(); }
  }
  async function flushOnce() {
    for (const [k, r] of Object.entries(pending)) {
      if (sent[k] && sent[k] === (r.updated || '')) { delete pending[k]; continue; }   // this version already went
      try {
        if (server) await api('api/feedback', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(r)});
        else await postPublic(r);
        sent[k] = r.updated || '';
        if (pending[k] && pending[k].updated === r.updated) delete pending[k];
        status = server ? 'server' : 'public'; lastErr = '';
      } catch (e) {
        status = server ? 'retry' : 'public'; lastErr = String(e.message || e);
        break;
      }
    }
    persist();
    emit();
  }
  // serve.py asks no key since 11 Dec 2026 (anyone may send feedback); an old link's ?key= is dropped from the address
  async function connect() {
    if (location.protocol === 'file:') { status = PUBLIC_URL ? 'public' : 'local'; emit(); return; }
    const u = new URL(location.href);
    if (u.searchParams.has('key')) { u.searchParams.delete('key'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
    try { localStorage.removeItem('tce-server-key'); } catch (e) { /* */ }
    const noServer = () => { status = PUBLIC_URL ? 'public' : 'local'; emit(); if (PUBLIC_URL) flush(); };
    try {
      const p = await fetch('api/ping', {cache: 'no-store'});
      const j = p.ok ? await p.json() : null;
      if (!j || j.app !== 'tree-change-explorer') return noServer();
    } catch (e) { return noServer(); }
    server = true;
    try {
      const j = await api('api/feedback');
      merge(j.records || []);
      status = 'server';
      await flush();
    } catch (e) {
      status = 'retry'; lastErr = String(e.message || e);
    }
    emit();
  }
  function save(set, sid, patch, context) {
    const k = id(set, sid);
    const cur = Object.assign({set, sid, verdict: '', truth: '', tags: [], note: ''}, recs[k] || {});
    Object.assign(cur, patch, context || {});
    cur.reviewer = ls.get(NAME, '') || '';
    cur.updated = new Date().toISOString();
    cur.v = 1;
    const empty = !cur.verdict && !cur.truth && !(cur.tags || []).length && !(cur.note || '').trim();
    cur.cleared = empty || undefined;
    absorb();
    recs[k] = cur;
    pending[k] = cur;
    persist();
    emit();
    clearTimeout(save.t);
    save.t = setTimeout(flush, 250);
    return cur;
  }
  function get(set, sid) {
    const r = recs[id(set, sid)];
    return r && !r.cleared ? r : null;
  }
  function all() { return Object.values(recs).filter(r => !r.cleared); }
  function exportJSON() {
    const body = JSON.stringify({app: 'tree-change-explorer', exported: new Date().toISOString(),
      reviewer: ls.get(NAME, '') || '', records: Object.values(recs)}, null, 1);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], {type: 'application/json'}));
    const t = new Date(), p = n => String(n).padStart(2, '0');
    a.download = `tree_change_feedback_${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}_${p(t.getHours())}${p(t.getMinutes())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function importFile(file) {
    const txt = await file.text();
    let list = [];
    try {
      const j = JSON.parse(txt);
      list = Array.isArray(j) ? j : (j && j.set && j.sid ? [j] : (j.records || []));   // one record, or an export
    } catch (e) { list = txt.split('\n').filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch (e2) { return null; } }); }
    list = list.filter(r => r && r.set && r.sid);
    const others = list.filter(r => !mine(r)).length;
    const n = merge(list);
    if (server) { for (const r of list) if (mine(r)) pending[id(r.set, r.sid)] = recs[id(r.set, r.sid)]; persist(); flush(); }
    emit();
    return {n, others};
  }
  setInterval(() => { if (Object.keys(pending).length) flush(); }, 30000);
  return {
    connect, save, get, all, exportJSON, importFile, flush, api,
    on(f) { listeners.push(f); },
    name() { return ls.get(NAME, '') || ''; },
    setName(v) { ls.set(NAME, String(v || '').slice(0, 60)); emit(); },
    state() { return {status, server, pending: Object.keys(pending).length, err: lastErr, n: all().filter(r => r.set !== 'site').length}; },
  };
})();

// ---------------------------------------------------------------- header: nav, save status, feedback menu
function initHeader(active) {
  const h = document.getElementById('top');
  if (!h) return;
  h.innerHTML = `<div class="brand"><a href="explore.html" class="logo" aria-label="Explorer">
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="2" y="2" width="11" height="11" rx="2" fill="var(--loss)"/>
      <rect x="15" y="15" width="11" height="11" rx="2" fill="var(--gain)"/><rect x="15" y="2" width="11" height="11" rx="2" fill="var(--canopy)"/>
      <rect x="2" y="15" width="11" height="11" rx="2" fill="var(--canopy)"/></svg></a>
      <div><div class="title">Tree cover change 2017-${LASTY}</div><div class="sub">Mapped gain and loss of tree cover, beside the high-resolution imagery</div></div></div>
    <nav><a href="explore.html" class="${active === 'explore' ? 'on' : ''}">Explorer</a>${(CFG.sets || []).length ? `<a href="gallery.html" class="${active === 'gallery' ? 'on' : ''}">Gallery</a>` : ''}
      ${CFG.eeApp ? `<a href="${esc(CFG.eeApp)}" target="_blank" rel="noopener">Change map ↗</a>` : ''}</nav>
    <div class="fbbar"><span id="fbstat" class="pill" role="status"></span>
      ${LOCAL && CFG.public ? '<span class="pill preview" title="Served by serve.py on gadi: changes here are not on the public site until publish.sh --push">Local preview</span>' : ''}
      <details class="menu"><summary>Feedback</summary><div class="menubody">
        <label>Your name (saved with each comment, optional)<input id="fbname" type="text" maxlength="60" autocomplete="name"></label>
        <button type="button" id="fbexp">Export feedback (.json)</button>
        <label class="file">Import feedback<input id="fbimp" type="file" accept=".json,.jsonl,application/json"></label>
        <p class="hint" id="fbhint"></p>
        <p class="hint">Questions about the map: <a href="mailto:${esc(CONTACT)}">${esc(CONTACT)}</a></p></div></details></div>`;
  const st = document.getElementById('fbstat'), hint = document.getElementById('fbhint');
  const nm = document.getElementById('fbname');
  nm.value = FB.name();
  nm.addEventListener('change', () => FB.setName(nm.value.trim()));
  document.getElementById('fbexp').addEventListener('click', () => FB.exportJSON());
  document.getElementById('fbimp').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const r = await FB.importFile(f);
    hint.textContent = `Imported ${r.n} new or newer comments.` + (r.others ? ` ${r.others} by other reviewers were left out (give their file to feedback.py).` : '');
    e.target.value = '';
  });
  const draw = () => {
    const s = FB.state();
    const txt = {server: `${s.n} reviewed · saved on the server`, local: `${s.n} reviewed · saved in this browser`,
      public: s.pending ? `${s.n} reviewed · sending…` : s.n ? `${s.n} reviewed · sent, thank you` : 'Feedback welcome',
      retry: `${s.pending} not yet sent · retrying`}[s.status] || '';
    st.textContent = txt;
    st.className = 'pill ' + s.status;
    st.hidden = s.status === 'public' && !s.n;
    hint.textContent = s.status === 'server' ? 'Each verdict and comment is written to the feedback file as you go.' :
      s.status === 'public' ? 'Each verdict and comment is sent to the project as you go, and kept in this browser.' :
      s.status === 'local' ? 'Not connected to serve.py: comments stay in this browser. Export them to send them on.' :
      `Could not reach the server (${s.err}). Comments are kept here and sent when it is back.`;
  };
  FB.on(draw);
  draw();
}

// ---------------------------------------------------------------- tick-list drop-downs (explorer and gallery)
// a button that opens a list with a tick box per item and "Select all", as in a spreadsheet's column filter
function checklist(el, label, items, selected, onchange) {
  el.innerHTML = `<button type="button" class="ddb" aria-haspopup="true" aria-expanded="false">${esc(label)}: <b class="ddv"></b> <span aria-hidden="true">▾</span></button>
    <div class="ddp" hidden><label class="chk ddall"><input type="checkbox" data-all> Select all</label>
    ${items.map(([k, t, x]) => `<label class="chk"><input type="checkbox" data-k="${esc(k)}"> ${x || ''}${esc(t)}</label>`).join('')}</div>`;
  const btn = el.querySelector('.ddb'), pop = el.querySelector('.ddp'), all = pop.querySelector('[data-all]');
  const boxes = [...pop.querySelectorAll('[data-k]')];
  boxes.forEach(b => { b.checked = selected.map(String).includes(b.dataset.k); });
  const sync = () => {
    const on = boxes.filter(b => b.checked);
    all.checked = on.length === boxes.length; all.indeterminate = on.length > 0 && on.length < boxes.length;
    el.querySelector('.ddv').textContent = !on.length ? 'none' : on.length === boxes.length && boxes.length > 2 ? 'all' :
      on.length <= 2 ? on.map(b => items.find(i => String(i[0]) === b.dataset.k)[1]).join(', ') : `${on.length} of ${boxes.length}`;
  };
  pop.addEventListener('change', e => {
    if (e.target === all) boxes.forEach(b => { b.checked = all.checked; });
    sync(); onchange(boxes.filter(b => b.checked).map(b => b.dataset.k));
  });
  btn.addEventListener('click', () => {
    const show = pop.hidden;
    document.querySelectorAll('.ddp').forEach(q => { q.hidden = true; q.previousElementSibling.setAttribute('aria-expanded', 'false'); });
    pop.hidden = !show; btn.setAttribute('aria-expanded', String(show));
  });
  sync();
}
document.addEventListener('click', e => { if (!e.target.closest('.dd')) document.querySelectorAll('.ddp').forEach(q => { q.hidden = true; }); });

// the "Show" choice (loss and gain groups, site sets) and the explorer's other filters, shared by both pages
const XF_KEY = 'tce-xfilt';
function xfGet() { try { return JSON.parse(localStorage.getItem(XF_KEY) || '{}'); } catch (e) { return {}; } }
function xfSet(F) { try { localStorage.setItem(XF_KEY, JSON.stringify(Object.assign(xfGet(), F))); } catch (e) { /* private mode */ } }
const SITE_COLORS = ['#19d3ff', '#ff5ad1', '#ffa31a', '#b18cff'];
async function siteSets() {                          // sites/sets.json: [{key, title, blurb, n, file}] with a colour each
  try {
    const L = await fetch('sites/sets.json').then(r => r.ok ? r.json() : []);
    return L.map((s, i) => Object.assign({}, s, {color: SITE_COLORS[i % SITE_COLORS.length]}));
  } catch (e) { return []; }
}
