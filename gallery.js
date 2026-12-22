// Gallery of imagery sheets with a detail view and feedback (gallery.html). The "Show" list has the explorer's items:
// loss and gain sheets, and the site sets (sites/sets.json), whose cards show two cloud-free Wayback captures. The
// gallery keeps its own choice, and starts with every site set, biggest cover change first. The address carries the
// filters (gallery.html?show=monaro, ?show=loss,gain&order=mix&q=text), so a link opens with them.
'use strict';
{
  const tabs = document.getElementById('tabs'), bar = document.getElementById('bar'), grid = document.getElementById('grid');
  const more = document.getElementById('more'), blurb = document.getElementById('blurb');
  const det = document.getElementById('detail'), dimg = document.getElementById('dimg'), dside = document.getElementById('dside');
  const dpos = document.getElementById('dpos');
  const BATCH = 48;
  const DIRS = [[-1, 'Loss', '<span class="dot loss"></span>'], [1, 'Gain', '<span class="dot gain"></span>']];
  const DIRK = {loss: -1, gain: 1};
  const ORDERS = [['big', 'biggest cover change first'], ['mix', 'shuffled']];
  let set = null, D = [], cur = [], shown = 0, at = -1;
  let q, ord, pinned = null;
  const GF = 'tce-gfilt';
  const F = Object.assign({dirs: [], sets: null}, (() => { try { return JSON.parse(localStorage.getItem(GF) || '{}'); } catch (e) { return {}; } })());
  const URLF = new URLSearchParams(location.search);   // filters from a link, which win over the stored choice
  function syncUrl() {                                 // the address always shows the filters, ready to copy
    const u = [`show=${[...F.dirs.map(d => d < 0 ? 'loss' : 'gain'), ...(F.sets || [])].map(encodeURIComponent).join(',')}`];
    if (ord && ord.value !== 'big') u.push(`order=${ord.value}`);
    if (q && q.value.trim()) u.push(`q=${encodeURIComponent(q.value.trim())}`);
    history.replaceState(null, '', `?${u.join('&')}${location.hash}`);
  }
  let SETS = [];
  const SITES = {};                                  // set key -> Promise of [site items]

  function lsGet(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function hash(s) { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 1000003; return h; }
  function truthLabel(t) { const x = LOOKS.find(z => z[0] === t); return x ? x[1] : OLD_LOOKS[t] || t; }
  const dirName = d => d.dir === 'loss' ? 'loss' : d.dir === 'gain' ? 'gain' : 'no direction';
  const credit = '<span class="credit">Imagery © Esri World Imagery Wayback</span>';
  function verdictLabel(v) { const x = VERDICTS.find(z => z[0] === v); return x ? x[1] : v; }

  // ------------------------------------------------------------ set tabs and filter bar
  function buildTabs() {
    tabs.innerHTML = CFG.sets.filter(s => DATA[s.key]).map(s =>
      `<button type="button" role="tab" data-set="${esc(s.key)}" aria-selected="${s.key === set}">${esc(s.title)} <span>${DATA[s.key].length.toLocaleString()}</span></button>`).join('');
  }
  tabs.addEventListener('click', e => { const b = e.target.closest('button[data-set]'); if (b) pick(b.dataset.set); });

  function mkSelect(label, opts, onch) {
    const l = document.createElement('label'); l.textContent = label;
    const s = document.createElement('select');
    s.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    s.addEventListener('change', onch); l.appendChild(s); bar.appendChild(l); return s;
  }
  function buildBar() {
    bar.innerHTML = '';
    const dd = document.createElement('div'); dd.className = 'dd'; dd.id = 'gshow'; bar.appendChild(dd);
    showChecklist();
    const ql = document.createElement('label'); ql.textContent = 'Search notes / id / name';
    q = document.createElement('input'); q.type = 'search'; q.addEventListener('input', draw); ql.appendChild(q); bar.appendChild(ql);
    ord = mkSelect('Order', ORDERS, draw);
    ord.value = URLF.get('order') === 'mix' ? 'mix' : 'big';   // every visit starts with the biggest cover change
    q.value = URLF.get('q') || '';
    const n = document.createElement('div'); n.className = 'count'; n.id = 'count'; bar.appendChild(n);
  }
  function showChecklist() {
    const el = document.getElementById('gshow'); if (!el) return;
    const items = DIRS.concat(SETS.map(s => [`s:${s.key}`, s.title, `<span class="dot" style="background:none;border:2px solid ${s.color}"></span>`]));
    F.sets = F.sets.filter(k => SETS.some(s => s.key === k));
    checklist(el, 'Show', items, F.dirs.concat(F.sets.map(k => `s:${k}`)), v => {
      F.dirs = v.filter(k => !k.startsWith('s:')).map(Number);
      F.sets = v.filter(k => k.startsWith('s:')).map(k => k.slice(2));
      try { localStorage.setItem(GF, JSON.stringify({dirs: F.dirs, sets: F.sets})); } catch (e) { /* private mode */ }
      loadSites().then(draw);
    });
  }

  // ------------------------------------------------------------ site sets: one card per site
  function loadSet(key) {
    const S = SETS.find(x => x.key === key);
    if (!S) return Promise.resolve([]);
    if (!SITES[key]) SITES[key] = fetch(`sites/${S.file}`).then(r => r.ok ? r.json() : null).then(j => !j ? [] :
      j.features.map((f, i) => {
        const p = f.properties, g = f.geometry;
        return {kind: 's', set: key, i, sid: String(p.id), name: p.name || String(p.id), sub: p.sub || '', facts: p.facts || [],
          ha: p.ha, lon: p.lon, lat: p.lat, dC: p.dc, cover: p.c || [], color: S.color, title: S.title,
          rings: !g ? [] : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []};
      })).catch(() => []);
    return SITES[key];
  }
  async function loadSites() { await Promise.all(F.sets.map(loadSet)); }
  const siteFeedback = d => FB.get(d.set, d.sid);
  const fbOf = d => d.kind === 's' ? siteFeedback(d) : FB.get(set, d.sid);

  // ------------------------------------------------------------ filtering, ordering, cards
  async function sitesShown() {
    const out = [];
    for (const k of F.sets) out.push(...(await loadSet(k)));
    return out;
  }
  function order(L, o) {
    if (o === 'big') L.sort((a, b) => Math.abs(b.dC || 0) - Math.abs(a.dC || 0) || hash(a.sid) - hash(b.sid));
    else L.sort((a, b) => hash(a.sid) - hash(b.sid));
    return L;
  }
  // the sites of the ticked sets first, then the sheets, each in the chosen order
  function filtered(siteItems) {
    const t = q.value.trim().toLowerCase(), o = ord.value;
    const hit = d => !t || [d.sid, d.name || '', (fbOf(d) || {}).note || ''].join(' ').toLowerCase().includes(t);
    const L = order(D.filter(d => (d.sid === pinned || F.dirs.includes(DIRK[d.dir])) && hit(d)), o);
    return order(siteItems.filter(hit), o).concat(L);
  }
  function mine(d) {
    const f = fbOf(d);
    if (!f) return '';
    const bits = [];
    if (f.verdict) bits.push(`<b class="v-${esc(f.verdict)}">${esc(verdictLabel(f.verdict))}</b>`);
    if (f.truth) bits.push(esc(truthLabel(f.truth)));
    if ((f.tags || []).length) bits.push(f.tags.map(esc).join(', '));
    return `<div class="mine">${bits.join(' · ')}${f.note ? `<span class="mnote">“${esc(f.note)}”</span>` : ''}</div>`;
  }
  function coverLine(d) {
    const c0 = d.cover[0], c1 = d.cover[d.cover.length - 1];
    return `${spark(d.cover)}<span>cover ${fmt(c0, '%')} → ${fmt(c1, '%')}</span>` +
      (d.ha != null ? `<span>${d.ha < 1 ? d.ha.toFixed(2) : d.ha.toFixed(1)} ha</span>` : '');
  }
  function siteCard(d, i) {
    const f = siteFeedback(d), v = f && f.verdict, url = `explore.html#s=${encodeURIComponent(d.set)}/${encodeURIComponent(d.sid)}`;
    const c = d.cover, c0 = c.find(x => x != null), c1 = [...c].reverse().find(x => x != null);
    const facts = d.facts.slice(0, 2).map(([k, x]) => `<span>${esc(k)}: ${esc(x)}</span>`).join('');
    return `<article class="card scard ${v ? 'rev rev-' + esc(v) : ''}" data-i="${i}">
      <a class="thumb two" href="${esc(url)}" title="Every capture of this site, on the map" data-site="${i}">
        <img class="pair" loading="lazy" decoding="async" src="sites/thumbs/${esc(encodeURIComponent(d.set))}/${esc(encodeURIComponent(d.sid))}.jpg" alt="">${credit}</a>
      <div class="cbody">
        <div class="crow">${dcBadge(d.dC, true)}<span class="chip" style="background:${esc(d.color)};color:#111">${esc(d.title)}</span><span class="sid">${esc(d.sid)}</span></div>
        <div class="ctitle">${esc(d.name)}${d.sub ? ` <span class="muted">· ${esc(d.sub)}</span>` : ''}</div>
        <div class="cov">${spark(c)}<span>cover ${fmt(c0, '%')} → ${fmt(c1, '%')}</span>${d.ha != null ? `<span>${esc(fmtHa(d.ha))}</span>` : ''}</div>
        ${facts ? `<div class="sfacts small muted">${facts}</div>` : ''}
        <div class="links"><a href="${esc(url)}">Every capture, in the explorer</a>${linksHTML({lat: d.lat, lon: d.lon})}</div>
        <div class="review" role="group" aria-label="Your verdict">${VERDICTS.map(([k, t]) =>
          `<button type="button" data-act="v" data-v="${k}" class="vb vb-${k}" aria-pressed="${v === k}">${esc(t)}</button>`).join('')}
          <a href="${esc(url)}" class="vb cmt">Comment…</a></div>
        ${mine(d)}
      </div></article>`;
  }
  // a site card shows its oldest and newest Wayback captures from a thumbnail made ahead of time (site_thumbs.py);
  // a site without one has them drawn here once the card comes near the screen
  const LIVE = '<canvas data-k="old"></canvas><canvas data-k="new"></canvas><span class="tstat">imagery loads as you scroll</span>';
  grid.addEventListener('error', e => {
    const im = e.target;
    if (!(im instanceof HTMLImageElement) || !im.classList.contains('pair')) return;
    const el = im.parentElement;
    im.remove();
    el.insertAdjacentHTML('afterbegin', LIVE);
    sio.observe(el);
  }, true);
  const drawQ = [];
  let drawing = 0;
  const sio = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) { sio.unobserve(e.target); drawQ.push(e.target); }
    pump();
  }, {rootMargin: '400px'});
  function pump() {
    while (drawing < 3 && drawQ.length) {
      const el = drawQ.shift(), d = cur[+el.dataset.site];
      if (!d || d.kind !== 's' || !el.isConnected) continue;
      drawing++;
      siteThumbs(el, d).finally(() => { drawing--; pump(); });
    }
  }
  const SC = {};
  const siteCaps = k => SC[k] || (SC[k] = fetch(`sites/caps/${k}.json`).then(r => r.ok ? r.json() : null).catch(() => null));
  async function siteThumbs(el, d) {
    const st = el.querySelector('.tstat');
    st.textContent = 'finding imagery…';
    let caps = [];
    const C = await siteCaps(d.set), L = C && C[d.sid];
    if (L && L.length) caps = IMG.fromList(L);       // worked out ahead of time (wb_footprints.py sites)
    else try { caps = await IMG.wayback(d.lon, d.lat); } catch (e) { caps = []; }
    if (!caps.length) { st.textContent = 'no Wayback imagery found'; return; }
    const pair = caps.length > 1 ? [caps[0], caps[caps.length - 1]] : [caps[0]];
    const cv = [...el.querySelectorAll('canvas')], w = el.clientWidth / 2 || 160;
    if (pair.length < 2) cv[1].remove();
    st.textContent = '';
    await Promise.all(pair.map(async (c, j) => {     // drawn at once with the release date, redrawn with the capture date
      await IMG.draw(cv[j], c, d.rings, w);
      if (!c.dated && c.whenDated) { await c.whenDated; if (c.dated && cv[j].isConnected) await IMG.draw(cv[j], c, d.rings, w); }
    }));
  }
  function card(d, i) {
    if (d.kind === 's') return siteCard(d, i);
    const f = FB.get(set, d.sid), v = f && f.verdict;
    return `<article class="card ${v ? 'rev rev-' + esc(v) : ''}" data-i="${i}">
      <button type="button" class="thumb" data-act="open" aria-label="${d.g ? 'Open this group in the explorer' : 'Open sheet ' + esc(d.sid)}" title="${d.g ? 'Every capture of this group, on the map' : ''}"><img loading="lazy" decoding="async" src="thumbs/${esc(set)}/${esc(d.sid)}.jpg" alt="">${credit}</button>
      <div class="cbody">
        <div class="crow">${dcBadge(d.dC, true)}<span class="chip ${dirOf(d.dir)}">${esc(dirName(d))}</span><span class="muted">${esc([d.cls, d.shape, d.state].filter(Boolean).join(' · '))}</span><span class="sid">${esc(d.sid)}</span></div>
        <div class="cov">${coverLine(d)}</div>
        <div class="links">${linksHTML(d, set)}</div>
        <div class="review" role="group" aria-label="Your verdict">${VERDICTS.map(([k, t]) =>
          `<button type="button" data-act="v" data-v="${k}" class="vb vb-${k}" aria-pressed="${v === k}">${esc(t)}</button>`).join('')}
          <button type="button" data-act="open" class="vb cmt">Comment…</button></div>
        ${mine(d)}
      </div></article>`;
  }
  function renderMore() {
    if (shown >= cur.length) { more.textContent = cur.length ? '' : 'Nothing matches these filters.'; return; }
    const html = cur.slice(shown, shown + BATCH).map((d, j) => card(d, shown + j)).join('');
    grid.insertAdjacentHTML('beforeend', html);
    shown = Math.min(cur.length, shown + BATCH);
    more.textContent = shown < cur.length ? `Showing ${shown} of ${cur.length}…` : '';
  }
  let siteItems = [];
  function countLine() {
    const all = siteItems.concat(D);
    const done = all.filter(d => { const f = fbOf(d); return f && (f.verdict || f.truth); }).length;
    const c = document.getElementById('count');
    if (c) c.textContent = `${cur.length.toLocaleString()} shown · you have reviewed ${done}`;
  }
  let drawn = 0;
  async function draw() {
    const my = ++drawn;
    syncUrl();
    const S = await sitesShown();
    if (my !== drawn) return;
    siteItems = S;
    if (!det.hidden) saveNote();
    drawQ.length = 0;
    cur = filtered(S); shown = 0; grid.innerHTML = ''; renderMore(); countLine();
    if (!det.hidden) {                               // keep the open sheet, or close it if the filters dropped it
      at = cur.findIndex(d => d.sid === openSid);
      if (at < 0) { hideDetail(); history.replaceState(null, '', `#${set}`); }
      else dpos.textContent = `${at + 1} of ${cur.length}`;
    }
  }
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) renderMore(); }, {rootMargin: '1200px'});
  io.observe(more);
  function refreshCard(i) {
    const el = grid.querySelector(`.card[data-i="${i}"]`);
    if (el) {
      const old = cur[i].kind === 's' && el.querySelector('.thumb.two');
      if (old) { const nb = document.createElement('div'); nb.innerHTML = card(cur[i], i); nb.firstElementChild.querySelector('.thumb.two').replaceWith(old); el.replaceWith(nb.firstElementChild); }
      else el.outerHTML = card(cur[i], i);
    }
    countLine();
  }

  grid.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.closest('.card').dataset.i, d = cur[i];
    if (d.kind === 's') {                            // sites: the verdict here, everything else in the explorer
      if (b.dataset.act === 'v') {
        const f = siteFeedback(d);
        FB.save(d.set, d.sid, {verdict: f && f.verdict === b.dataset.v ? '' : b.dataset.v}, {mapped: 'cover'});
        refreshCard(i);
      }
      return;
    }
    if (b.dataset.act === 'open' && b.classList.contains('thumb') && d.g) { location.href = `explore.html#${d.g}`; return; }   // the group, on the map
    if (b.dataset.act === 'open') show(i);
    else if (b.dataset.act === 'v') {
      const f = FB.get(set, d.sid);
      FB.save(set, d.sid, {verdict: f && f.verdict === b.dataset.v ? '' : b.dataset.v}, {mapped: d.cls});
      refreshCard(i);
    }
  });

  // ------------------------------------------------------------ detail view with the full feedback form
  function side(d, i) {
    const f = FB.get(set, d.sid) || {verdict: '', truth: '', tags: [], note: ''};
    const lid = d.lidar && d.lidar.some(x => x != null) ? `<div class="kv"><span>Lidar cover 2015 / 2020 / 2025</span><b>${d.lidar.map(x => fmt(x, '%')).join(' / ')}</b></div>` : '';
    const marks = d.dates.filter(Boolean).map(x => ({date: x, kind: 'esri'}));
    return `<div class="dhead">${dcBadge(d.dC)}<span class="chip ${dirOf(d.dir)}">${esc(dirName(d))}</span><h2 id="dtitle">${esc(d.sid)}</h2><span class="muted">${esc([d.cls, d.shape, d.state].filter(Boolean).join(' · '))}</span></div>
      <div class="charts">${seriesSVG(d.cover, {label: 'Mapped cover', unit: '%', max: coverMax(d.cover), color: 'var(--cover)', marks})}
        ${d.height ? seriesSVG(d.height, {label: 'Mapped height', unit: ' m', color: 'var(--height)', marks}) : ''}</div>
      <p class="muted small">Triangles mark the imagery captures on this sheet; grey bands are the years the cover change compares (2017–19 and 2023–25).</p>
      ${d.ha != null ? `<div class="kv"><span>Area${d.width != null ? ' · width' : ''}</span><b>${d.ha} ha${d.width != null ? ` · ${(d.width * 10).toFixed(0)} m` : ''}</b></div>` : ''}
      ${d.year ? `<div class="kv"><span>Biggest step</span><b>${d.year}</b></div>` : ''}
      ${lid}
      <div class="kv"><span>Captures (Esri Wayback)</span><b>${d.dates.map(esc).join(' · ')}</b></div>
      <div class="links">${d.g ? `<a href="explore.html#${esc(d.g)}">Every capture, in the explorer</a>` : `<a href="explore.html">Explorer</a>`}${linksHTML(d, set)}</div>
      ${fbForm(f, dirName(d) + ' (' + d.cls + ')')}`;
  }
  // the open sheet is tracked by id, so a redraw of the list never moves a verdict onto another sheet
  let openSid = null, noteDirty = false;
  const behind = [document.querySelector('main'), document.getElementById('top')];
  function renderSide() {
    const d = cur[at];
    dside.innerHTML = side(d, at);
    noteDirty = false;
    const nt = document.getElementById('fbnote');
    let t = null;
    nt.addEventListener('input', () => { noteDirty = true; clearTimeout(t); t = setTimeout(saveNote, 700); });
    nt.addEventListener('blur', saveNote);
  }
  function show(i, k) {
    while (cur[i] && cur[i].kind === 's') i += k || 1;   // the detail view is for sheets; sites open in the explorer
    if (i < 0 || i >= cur.length) return;
    if (!det.hidden) saveNote();
    at = i;
    const d = cur[i];
    openSid = d.sid;
    dimg.src = `sheets/${set}/${d.sid}.jpg`;
    dimg.alt = `Wayback imagery sheet ${d.sid}`;
    renderSide();
    dpos.textContent = `${i + 1} of ${cur.length}`;
    if (det.hidden) {
      det.hidden = false; document.body.classList.add('noscroll');
      behind.forEach(el => { if (el) el.inert = true; });
    }
    history.replaceState(null, '', `#${set}/${d.sid}`);
    // preload the neighbours
    [i - 1, i + 1].forEach(j => { if (cur[j]) { const im = new Image(); im.src = `sheets/${set}/${cur[j].sid}.jpg`; } });
  }
  function saveNote() {
    if (at < 0 || !noteDirty || !cur[at] || cur[at].sid !== openSid) return;
    const d = cur[at], nt = document.getElementById('fbnote');
    if (!nt) return;
    noteDirty = false;
    const f = FB.get(set, d.sid);
    if ((f ? f.note || '' : '') === nt.value) return;
    const r = FB.save(set, d.sid, {note: nt.value}, {mapped: d.cls});
    const sv = document.getElementById('fbsaved'); if (sv) sv.textContent = 'Saved ' + new Date(r.updated).toLocaleString();
    refreshCard(at);
  }
  function setField(k, v) {
    if (at < 0 || !cur[at] || cur[at].sid !== openSid) return;
    saveNote();                                      // an edited comment is saved first, so the redraw keeps it
    const d = cur[at], f = FB.get(set, d.sid) || {};
    let val = v;
    if (k === 'tags') { const t = new Set(f.tags || []); t.has(v) ? t.delete(v) : t.add(v); val = [...t]; }
    else if (f[k] === v) val = '';
    FB.save(set, d.sid, {[k]: val}, {mapped: d.cls});
    renderSide();
    refreshCard(at);
  }
  // feedback arriving from the server or another tab redraws the open sheet, unless a comment is being typed
  FB.on(() => {
    if (det.hidden || at < 0 || noteDirty || document.activeElement === document.getElementById('fbnote')) return;
    renderSide();
  });
  dside.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !b.closest('#fbform')) return;
    if (b.dataset.v) setField('verdict', b.dataset.v);
    else if (b.dataset.t) setField('truth', b.dataset.t);
    else if (b.dataset.g) setField('tags', b.dataset.g);
  });
  dside.addEventListener('submit', e => e.preventDefault());
  function hideDetail() {
    det.hidden = true; document.body.classList.remove('noscroll'); at = -1; openSid = null; noteDirty = false;
    behind.forEach(el => { if (el) el.inert = false; });
  }
  function close() {
    saveNote();
    hideDetail();
    history.replaceState(null, '', `#${set}`);
  }
  document.getElementById('dclose').addEventListener('click', close);
  document.getElementById('dprev').addEventListener('click', () => show(at - 1, -1));
  document.getElementById('dnext').addEventListener('click', () => show(at + 1));
  det.addEventListener('click', e => { if (e.target === det) close(); });
  document.addEventListener('keydown', e => {
    if (det.hidden) return;
    const inText = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT';
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); if (at + 1 < cur.length) show(at + 1); return; }
    if (inText) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') { show(at + 1); }
    else if (e.key === 'ArrowLeft') { show(at - 1, -1); }
  });

  // ------------------------------------------------------------ sets and routing (#set or #set/sid)
  async function pick(k, sid) {
    if (!DATA[k]) return;
    if (k !== set) {
      if (!det.hidden) { saveNote(); hideDetail(); }
      set = k; D = DATA[k]; lsSet('tce-set', k);
      buildTabs(); if (!q) buildBar();
      const info = setInfo(k); blurb.textContent = info.blurb || '';
      await draw();
    }
    if (sid) {
      let i = cur.findIndex(d => d.kind !== 's' && d.sid === sid);
      if (i < 0) { pinned = sid; q.value = ''; await draw(); i = cur.findIndex(d => d.kind !== 's' && d.sid === sid); }
      if (i >= 0) show(i);
    } else {
      if (!det.hidden) { saveNote(); hideDetail(); }
      history.replaceState(null, '', `#${set}`);
    }
  }
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    const [k, sid] = h.split('/');
    const first = CFG.sets.find(s => DATA[s.key]);
    pick(DATA[k] ? k : (DATA[lsGet('tce-set', '')] ? lsGet('tce-set', '') : first && first.key), DATA[k] ? sid : null);
  }
  window.addEventListener('hashchange', route);
  document.getElementById('attr').textContent = CFG.attribution || '';
  document.getElementById('built').textContent = CFG.built ? `Built ${CFG.built}.` : '';
  initHeader('gallery');
  FB.on(() => { if (set) countLine(); });
  siteSets().then(L => {
    SETS = L;
    if (URLF.has('show')) {                                                                             // a link's filters
      const v = URLF.get('show').split(',').map(x => x.trim()).filter(Boolean);
      F.dirs = v.filter(k => k in DIRK).map(k => DIRK[k]);
      F.sets = v.filter(k => SETS.some(s => s.key === k));
    }
    F.sets = F.sets == null ? SETS.map(s => s.key) : F.sets.filter(k => SETS.some(s => s.key === k));   // first visit: every set
    if (!SETS.length && !F.dirs.length) F.dirs = [-1, 1];                                              // no sets on this copy
    showChecklist(); return loadSites();
  })
    .then(() => route());
  FB.connect().then(() => { if (set) grid.querySelectorAll('.card').forEach(el => refreshCard(+el.dataset.i)); });
}
