// Explorer of every mapped gain and loss group (explore.html): a map of the groups with filters, and for a chosen
// group its cover and height 2017-2025, the other change maps there, every high-resolution capture, and feedback.
'use strict';
{
  const G = CFG.groups || {};
  const BLOCKS = G.blocks || [], STATES = G.states || {}, BIG = G.big || 0.2;
  const KCLS = {1: 'new planting', 2: 'cleared', 3: 'dieback'};
  const SHAPE = {1: 'scattered (under 0.2 ha)', 2: 'patch core', 3: 'linear', 4: 'non-linear'};
  const TNAME = {15: 'riparian (trees in gullies)', 1: 'riparian site (planted next to a stream line)', 17: 'roadside trees',
    2: 'roadside site (planted next to a road)', 18: 'linear belt', 19: 'non-linear patch', 13: 'patch edge', 12: 'patch core',
    11: 'scattered trees', 14: 'other trees', 0: 'outside the farmland tiles'};
  const TGROUPS = [['riparian', 'Riparian', [15, 1]], ['roadside', 'Roadside', [17, 2]], ['linear', 'Linear belt', [18]],
    ['nonlinear', 'Non-linear patch', [19]], ['edge', 'Patch edge', [13]], ['core', 'Patch core', [12]],
    ['scattered', 'Scattered trees', [11]], ['other', 'Other / outside farmland', [14, 0]]];
  const SIZES = [[0, 'any size'], [0.05, '0.05 ha'], [0.1, '0.1 ha'], [0.2, '0.2 ha'], [0.5, '0.5 ha'], [1, '1 ha'],
    [2, '2 ha'], [5, '5 ha'], [10, '10 ha'], [50, '50 ha']];
  const SET = 'groups';
  const $ = id => document.getElementById(id);
  const side = $('xside'), det = $('xdetail');

  // ---------------------------------------------------------------- filters
  const F = Object.assign({dirs: [-1, 1], types: TGROUPS.map(t => t[0]), min: 0.2, max: 0, dc: 20, p: 0},
    (() => { try { return JSON.parse(localStorage.getItem('tce-xfilt') || '{}'); } catch (e) { return {}; } })());
  const codes = () => TGROUPS.filter(t => F.types.includes(t[0])).flatMap(t => t[2]);
  function passes(p) {
    return F.dirs.includes(p.d) && codes().includes(p.t) && p.a >= F.min && (!F.max || p.a < F.max) &&
      Math.abs(p.dc) >= F.dc && p.p >= F.p;
  }
  function expr() {
    const e = ['all', ['in', ['get', 'd'], ['literal', F.dirs]], ['in', ['get', 't'], ['literal', codes()]],
      ['>=', ['get', 'a'], F.min], ['>=', ['abs', ['get', 'dc']], F.dc], ['>=', ['get', 'p'], F.p]];
    if (F.max) e.push(['<', ['get', 'a'], F.max]);
    return e;
  }
  function buildFilters() {
    $('ftype').insertAdjacentHTML('beforeend', TGROUPS.map(([k, t]) =>
      `<label class="chk"><input type="checkbox" data-type="${k}" ${F.types.includes(k) ? 'checked' : ''}> ${esc(t)}</label>`).join(''));
    $('fmin').innerHTML = SIZES.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    $('fmax').innerHTML = [[0, 'no limit']].concat(SIZES.slice(2)).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    $('fmin').value = String(F.min); $('fmax').value = String(F.max);
    $('fdc').value = F.dc; $('fp').value = F.p;
    side.querySelectorAll('[data-dir]').forEach(i => { i.checked = F.dirs.includes(+i.dataset.dir); });
    $('xfilt').addEventListener('input', onFilter);
    $('typeall').addEventListener('click', () => { F.types = TGROUPS.map(t => t[0]); syncTypes(); applyFilter(); });
    $('typenone').addEventListener('click', () => { F.types = []; syncTypes(); applyFilter(); });
    labels();
  }
  function syncTypes() { side.querySelectorAll('[data-type]').forEach(i => { i.checked = F.types.includes(i.dataset.type); }); }
  function labels() {
    $('fdcv').textContent = `${F.dc} points`;
    $('fpv').textContent = `${F.p} %`;
    const small = F.min < BIG && !G.small;
    $('fcount').textContent = small ? `(groups under ${BIG} ha are not on this copy of the map)` : '';
  }
  function onFilter() {
    F.dirs = [...side.querySelectorAll('[data-dir]')].filter(i => i.checked).map(i => +i.dataset.dir);
    F.types = [...side.querySelectorAll('[data-type]')].filter(i => i.checked).map(i => i.dataset.type);
    F.min = +$('fmin').value; F.max = +$('fmax').value; F.dc = +$('fdc').value; F.p = +$('fp').value;
    applyFilter();
  }
  function applyFilter() {
    labels();
    try { localStorage.setItem('tce-xfilt', JSON.stringify(F)); } catch (e) { /* private mode */ }
    if (!map.loaded() && !map.isStyleLoaded()) return;
    for (const id of GROUP_LAYERS) if (map.getLayer(id)) map.setFilter(id, expr());
    Q = []; qi = -1; $('qpos').textContent = '';
  }

  // ---------------------------------------------------------------- map
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  const abs = u => new URL(u, location.href).href;
  const DC = ['interpolate', ['linear'], ['get', 'dc'], -60, '#a50f15', -35, '#de2d26', -20, '#fc9272', 0, '#f7f7f7',
    20, '#a1d99b', 35, '#31a354', 60, '#00592a'];
  const GROUP_LAYERS = ['pt', 'g-fill', 'g-line', 's-fill', 's-line'];
  const sources = {base: {type: 'raster', tiles: [IMG.latestTiles], tileSize: 256, maxzoom: 19, attribution: IMG.ESRI_CREDIT}};
  if (G.tiles) sources.grp = {type: 'vector', url: 'pmtiles://' + abs(G.tiles), attribution: 'Tree change groups: Sentinel-2 U-Net maps 2017–2025'};
  if (G.pts) sources.pts = {type: 'vector', url: 'pmtiles://' + abs(G.pts)};
  if (G.small) sources.sm = {type: 'vector', url: 'pmtiles://' + abs(G.small)};
  const layers = [{id: 'base', type: 'raster', source: 'base'}];
  if (G.tiles) layers.push(
    {id: 'pt', type: 'circle', source: G.pts ? 'pts' : 'grp', 'source-layer': 'pt', maxzoom: 10.5, filter: expr(), paint: {
      'circle-color': DC, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.6, 7, 2.6, 10, 4.5],
      'circle-stroke-color': 'rgba(0,0,0,.55)', 'circle-stroke-width': 0.5}},
    {id: 'g-fill', type: 'fill', source: 'grp', 'source-layer': 'g', filter: expr(), paint: {'fill-color': DC, 'fill-opacity': 0.28}},
    {id: 'g-line', type: 'line', source: 'grp', 'source-layer': 'g', filter: expr(), paint: {'line-color': DC,
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 2.4]}});
  if (G.small) layers.push(
    {id: 's-fill', type: 'fill', source: 'sm', 'source-layer': 's', filter: expr(), paint: {'fill-color': DC, 'fill-opacity': 0.28}},
    {id: 's-line', type: 'line', source: 'sm', 'source-layer': 's', filter: expr(), paint: {'line-color': DC,
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 2]}});
  const NONE = ['==', ['get', 'o'], -1];
  if (G.tiles) layers.push({id: 'sel-g', type: 'line', source: 'grp', 'source-layer': 'g', filter: NONE,
    paint: {'line-color': '#ffd400', 'line-width': 3.5}});
  if (G.small) layers.push({id: 'sel-s', type: 'line', source: 'sm', 'source-layer': 's', filter: NONE,
    paint: {'line-color': '#ffd400', 'line-width': 3.5}});
  const start = (() => { try { return JSON.parse(localStorage.getItem('tce-xview') || 'null'); } catch (e) { return null; } })();
  const map = new maplibregl.Map({container: 'map', style: {version: 8, sources, layers}, center: start ? start.c : [146.5, -32.5],
    zoom: start ? start.z : 4.6, maxZoom: 20, attributionControl: {compact: false}, dragRotate: false, pitchWithRotate: false});
  map.keyboard.disable();                            // the arrow keys step through groups instead
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'top-left');
  map.addControl(new maplibregl.ScaleControl({unit: 'metric'}), 'bottom-left');
  map.on('moveend', () => { try { localStorage.setItem('tce-xview', JSON.stringify({c: map.getCenter().toArray(), z: map.getZoom()})); } catch (e) { /* */ } });
  const present = ids => ids.filter(id => map.getLayer(id));
  map.on('click', e => {
    const p = e.point, fs = map.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], {layers: present(['g-fill', 's-fill', 'pt'])});
    if (!fs.length) return;
    const f = fs.find(x => x.layer.id !== 'pt') || fs[0];
    const pr = Object.assign({}, f.properties);
    if (f.layer.id === 'pt') map.easeTo({center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 14.5)});
    Q = []; qi = -1; $('qpos').textContent = '';
    open(pr);
  });
  for (const id of ['g-fill', 's-fill', 'pt']) {
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }
  function setSel(p) {
    const f = p ? ['all', ['==', ['get', 'b'], p.b], ['==', ['get', 'o'], p.o]] : NONE;
    for (const id of present(['sel-g', 'sel-s'])) map.setFilter(id, f);
  }
  // main map imagery: latest World Imagery, or one capture from the strip
  let baseCap = null;
  function setBase(cap) {
    const s = cap ? IMG.mapSource(cap) : {tiles: [IMG.latestTiles], attribution: IMG.ESRI_CREDIT, maxzoom: 19};
    if (!s) return;
    baseCap = cap;
    const before = map.getStyle().layers[1] ? map.getStyle().layers[1].id : undefined;
    map.removeLayer('base'); map.removeSource('base');
    map.addSource('base', Object.assign({type: 'raster', tileSize: 256}, s));
    map.addLayer({id: 'base', type: 'raster', source: 'base'}, before);
    $('basesel').innerHTML = cap ? `<span>Map imagery: <b>${esc(cap.credit)} ${esc(cap.date)}</b></span> <button type="button" id="baselatest">Latest imagery</button>`
      : '';
    if (cap) $('baselatest').addEventListener('click', () => setBase(null));
  }
  function legend() {
    $('legend').innerHTML = `<div class="lgbar"></div><div class="lglab"><span>−60</span><span>loss</span><span>0</span><span>gain</span><span>+60</span></div>
      <div class="lgcap">cover change 2017–19 → 2023–25 (points)</div>`;
  }

  // ---------------------------------------------------------------- data for one group
  const detCache = new Map();
  function details(block, big) {
    const url = `${big ? G.details : G.detailsSmall}/${block}.json`;
    if (!detCache.has(url)) detCache.set(url, fetch(url).then(r => r.ok ? r.json() : null).catch(() => null));
    return detCache.get(url);
  }
  function decode(s) {                               // Google polyline -> [[lon, lat], ...]
    const out = []; let i = 0, lat = 0, lon = 0;
    while (i < s.length) {
      for (const k of [0, 1]) {
        let b, sh = 0, r = 0;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
        const d = (r & 1) ? ~(r >> 1) : (r >> 1);
        if (k === 0) lat += d; else lon += d;
      }
      out.push([lon / 1e5, lat / 1e5]);
    }
    return out;
  }
  const series = s => String(s || '').split(',').map(v => v === '' ? null : +v);

  // ---------------------------------------------------------------- the panel
  let cur = null, info = null, caps = [], token = 0, noteDirty = false;
  const gsid = p => `${BLOCKS[p.b]}:${p.o}`;
  function intro() {
    det.innerHTML = `<div class="xintro"><h2>Every mapped patch of tree gain and loss</h2>
      <p>Coloured outlines are groups of canopy whose cover rose (green) or fell (red) between 2017–19 and 2023–25 in the
      national Sentinel-2 maps. Click one, or press <b>Review groups in view</b> to step through those on screen.</p>
      <p class="muted">Keys: <kbd>→</kbd> next, <kbd>←</kbd> back, <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> map right / wrong / unsure,
      ${LOOKS.map(l => `<kbd>${l[2].toUpperCase()}</kbd> ${esc(l[1])}`).join(', ')}, <kbd>N</kbd> comment,
      <kbd>Ctrl</kbd>+<kbd>Enter</kbd> save and next (works anywhere).</p></div>`;
  }
  async function open(p, opt) {
    opt = opt || {};
    saveNote();
    const my = ++token;
    p = {b: +p.b, o: +p.o, d: +p.d, k: +p.k, s: +p.s, t: +p.t, a: +p.a, dc: +p.dc, p: +p.p};
    cur = p; info = null; caps = [];
    setSel(p);
    history.replaceState(null, '', `#g=${gsid(p)}/${[p.d, p.k, p.s, p.t, p.a, p.dc, p.p].join(',')}`);
    det.innerHTML = head(p) + '<p class="muted">Loading…</p>';
    const D = await details(BLOCKS[p.b], p.a >= BIG);
    if (my !== token) return;
    const r = D && D[p.o];
    if (!r) { det.innerHTML = head(p) + '<p>No details for this group on this copy of the site.</p>'; return; }
    const [c, h, y, st, sh, lon, lat, hl, sl, n0, n1, e0, e1, rings] = r;
    info = {c: series(c), h: series(h).map(v => v == null ? null : v / 10), y, st, sh, lon, lat, hl, sl, n0, n1, e0, e1,
      rings: (rings || []).map(decode)};
    if (opt.fly && info.rings.length) {
      const b = new maplibregl.LngLatBounds(); info.rings[0].forEach(q => b.extend(q));
      map.fitBounds(b, {padding: 120, maxZoom: 17, duration: 900});
    }
    render();
    pictures(my);
  }
  function head(p) {
    const dir = p.d > 0 ? 'Gain' : 'Loss';
    return `<div class="ghead"><div class="badge" style="background:${dcColor(p.dc)};color:${Math.abs(p.dc) > 30 ? '#fff' : '#111'}"
      title="Cover change, mean 2023–25 minus mean 2017–19 (percentage points)">${p.dc > 0 ? '+' : '−'}${Math.abs(p.dc)}%</div>
      <div class="gmain"><div class="gt">${dir} <span class="muted">· mapped ${esc(KCLS[p.k] || '')}</span></div>
      <div class="gsub">${esc(TNAME[p.t] || 'type unknown')} · ${fmtHa(p.a)}${info ? ' · ' + esc(STATES[info.st] || '') : ''}</div></div>
      <div class="gconf" title="Chance that repeat lidar would confirm this change (see About)"><b>${p.p}%</b><span>confidence</span></div></div>`;
  }
  function render() {
    const p = cur, I = info, f = FB.get(SET, gsid(p)) || {};
    const step = p.d > 0 ? 'Biggest rise' : 'Biggest drop';
    const cmp = [];
    if (I.hl != null) cmp.push(['Hansen forest loss 2017–24', `${I.hl}% of cells`]);
    if (I.sl != null) cmp.push(['NSW SLATS loss 2017–21', `${I.sl}% of cells`]);
    if (I.n0 != null) cmp.push(['NFSWVD woody 2017 → 2023', `${I.n0}% → ${I.n1}%`]);
    if (I.e0 != null) cmp.push(['DEA woody 2017–19 → 2023–25', `${I.e0}% → ${I.e1}%`]);
    det.innerHTML = head(p) + `
      <div class="gfacts"><span>${step} <b>${I.y}</b></span><span>Outline shape <b>${esc(SHAPE[p.s] || '')}</b></span>
        <span class="gid">${esc(gsid(p))}</span></div>
      <div class="charts" id="charts"></div>
      <section class="strip"><div class="striphead"><h3>High-resolution imagery</h3><span id="stripstat" class="muted">finding captures…</span>
        <label class="chk small" id="hidrow" hidden><input type="checkbox" id="showhid"> show <span id="nhid"></span> cloudy or empty</label></div>
        <div class="caps" id="caps"></div></section>
      ${fbForm(f, (p.d > 0 ? 'gain' : 'loss'))}
      <details class="cmp"><summary>Other maps over this group</summary>${cmp.length ? cmp.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('') : '<p class="muted">None cover it.</p>'}</details>
      <div class="links">${I.sh ? `<a href="index.html#national/${esc(I.sh)}">Imagery sheet ${esc(I.sh)}</a>` : ''}
        <a href="${esc(waybackLink(I.lat, I.lon))}" target="_blank" rel="noopener">Wayback app</a>
        <a href="${esc(gmapsLink(I.lat, I.lon))}" target="_blank" rel="noopener">Google Maps</a>
        ${CFG.eeApp ? `<a href="${esc(eeLink(I.lat, I.lon, 16))}" target="_blank" rel="noopener">10 m change map</a>` : ''}</div>`;
    drawCharts();
    wireForm();
  }
  function drawCharts() {
    const el = $('charts'); if (!el || !info) return;
    const marks = caps.filter(c => !c.hidden).map(c => ({date: c.date, kind: c.src}));
    el.innerHTML = seriesSVG(info.c, {label: 'Mapped cover', unit: '%', max: 100, color: 'var(--cover)', marks, change: info.y}) +
      seriesSVG(info.h, {label: 'Mapped height', unit: ' m', color: 'var(--height)', marks, change: info.y});
  }
  // the imagery strip: every capture, drawn a few at a time; cloudy or empty ones folded away
  async function pictures(my) {
    let wb = [];
    try { wb = await IMG.wayback(info.lon, info.lat, t => { const el = $('stripstat'); if (el && my === token) el.textContent = 'Esri Wayback captures: ' + t; }); } catch (e) { wb = []; }
    if (my !== token) return;
    caps = wb.concat(IMG.act(info.lon, info.lat)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
      .map(c => Object.assign({}, c, {hidden: false, done: false}));
    const box = $('caps');
    if (!box) return;
    if (!caps.length) { $('stripstat').textContent = 'no captures found here'; return; }
    box.innerHTML = caps.map((c, i) => `<figure class="cap" data-i="${i}"><button type="button" class="capbtn" data-i="${i}" aria-label="Enlarge ${esc(c.credit)} ${esc(c.date)}">
      <canvas width="10" height="10"></canvas></button><figcaption><b>${esc(c.date)}</b> <span>${esc(c.credit)}</span></figcaption></figure>`).join('');
    $('stripstat').textContent = `${caps.length} captures, oldest first`;
    const figs = [...box.querySelectorAll('.cap')];
    let next = 0;
    const worker = async () => {
      while (next < caps.length) {
        const i = next++, c = caps[i], cv = figs[i].querySelector('canvas');
        const r = await IMG.draw(cv, c, info.rings, figs[i].clientWidth || 220);
        if (my !== token) return;
        c.done = true; c.ok = r.ok; c.cloud = r.cloud;
        c.hidden = !r.ok || (r.cloud != null && r.cloud > 0.4);
        figs[i].classList.toggle('hid', c.hidden);
        figs[i].title = !r.ok ? 'No imagery here in this capture' : c.hidden ? `Looks cloudy (${Math.round(r.cloud * 100)}% bright grey)` : (c.note || '');
        hidCount();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (my !== token) return;
    drawCharts();
  }
  function hidCount() {
    const n = caps.filter(c => c.hidden).length;
    $('hidrow').hidden = !n; $('nhid').textContent = n;
    $('caps').classList.toggle('showhid', $('showhid').checked);
  }
  det.addEventListener('change', e => { if (e.target.id === 'showhid') hidCount(); });
  det.addEventListener('click', e => {
    const b = e.target.closest('.capbtn'); if (b) return lightbox(+b.dataset.i);
    const fb = e.target.closest('#fbform button'); if (!fb) return;
    if (fb.dataset.v) setField('verdict', fb.dataset.v);
    else if (fb.dataset.t) setField('truth', fb.dataset.t);
  });

  // ---------------------------------------------------------------- lightbox
  let lbAt = -1;
  const lb = $('lightbox');
  async function lightbox(i) {
    const vis = caps.map((c, k) => k).filter(k => !caps[k].hidden || $('showhid').checked);
    if (!vis.includes(i)) return;
    lbAt = i; lb.hidden = false;
    const c = caps[i], cv = $('lbcanvas'), S = Math.min(900, innerHeight - 110, innerWidth - 30);
    cv.style.width = cv.style.height = S + 'px';
    $('lbcap').innerHTML = `<b>${esc(c.date)}</b> · ${esc(c.label)}${c.note ? ' · ' + esc(c.note) : ''}${c.res ? ` · ${(+c.res).toFixed(2)} m pixels` : ''}
      <br><span class="muted">${c.src === 'esri' ? 'Source: ' + esc(IMG.ESRI_CREDIT) : 'Source: ACT Government, ACTmapi'}</span>`;
    $('lbmap').disabled = !IMG.mapSource(c);
    await IMG.draw(cv, c, info.rings, S);
  }
  function lbStep(k) {
    const vis = caps.map((c, j) => j).filter(j => !caps[j].hidden || $('showhid').checked);
    const at = vis.indexOf(lbAt), n = vis[at + k];
    if (n != null) lightbox(n);
  }
  $('lbprev').addEventListener('click', () => lbStep(-1));
  $('lbnext').addEventListener('click', () => lbStep(1));
  $('lbclose').addEventListener('click', () => { lb.hidden = true; });
  $('lbmap').addEventListener('click', () => { setBase(caps[lbAt]); lb.hidden = true; });
  lb.addEventListener('click', e => { if (e.target === lb) lb.hidden = true; });

  // ---------------------------------------------------------------- feedback
  function wireForm() {
    const nt = $('fbnote'); if (!nt) return;
    noteDirty = false;
    let t = null;
    nt.addEventListener('input', () => { noteDirty = true; clearTimeout(t); t = setTimeout(saveNote, 700); });
    nt.addEventListener('blur', saveNote);
  }
  const ctx = () => ({mapped: `${cur.d > 0 ? 'gain' : 'loss'} (${KCLS[cur.k] || ''})`});
  function saveNote() {
    const nt = $('fbnote');
    if (!cur || !nt || !noteDirty) return;
    noteDirty = false;
    const f = FB.get(SET, gsid(cur));
    if ((f ? f.note || '' : '') === nt.value) return;
    const r = FB.save(SET, gsid(cur), {note: nt.value}, ctx());
    const sv = $('fbsaved'); if (sv) sv.textContent = 'Saved ' + new Date(r.updated).toLocaleString();
  }
  function setField(k, v) {
    if (!cur) return;
    saveNote();
    const f = FB.get(SET, gsid(cur)) || {};
    FB.save(SET, gsid(cur), {[k]: f[k] === v ? '' : v}, ctx());
    const form = $('fbform');
    if (form) form.outerHTML = fbForm(FB.get(SET, gsid(cur)) || {}, cur.d > 0 ? 'gain' : 'loss');
    wireForm();
  }

  // ---------------------------------------------------------------- stepping through groups
  let Q = [], qi = -1, mode = '', index = null;
  const hkey = p => { let h = 7; for (const c of `${p.b}:${p.o}`) h = (h * 31 + c.charCodeAt(0)) % 1000003; return h; };
  function inView() {
    const fs = map.queryRenderedFeatures({layers: present(['g-fill', 's-fill', 'pt'])}), seen = new Set(), out = [];
    for (const f of fs) {
      const p = f.properties, k = `${p.b}:${p.o}`;
      if (seen.has(k) || !passes(p)) continue;
      seen.add(k); out.push(Object.assign({}, p));
    }
    return out.sort((a, b) => hkey(a) - hkey(b));
  }
  function showPos() {
    $('qpos').textContent = mode === 'any' ? `${qi + 1} visited` : Q.length ? `${qi + 1} of ${Q.length} in view` : '';
  }
  async function loadIndex() {
    if (index) return index;
    $('qpos').textContent = 'loading the list of groups…';
    const j = await fetch(G.index).then(r => r.json());
    const ci = Object.fromEntries(j.cols.map((c, i) => [c, i]));
    index = j.rows.map(r => ({b: r[ci.b], o: r[ci.o], d: r[ci.d], k: r[ci.k], s: r[ci.s], t: r[ci.t], a: r[ci.a], dc: r[ci.dc], p: r[ci.p]}));
    return index;
  }
  async function step(k) {
    saveNote();
    if (k < 0) { if (qi > 0) { qi--; showPos(); open(Q[qi], {fly: mode === 'any'}); } return; }
    if (qi + 1 < Q.length) { qi++; showPos(); open(Q[qi], {fly: mode === 'any'}); return; }
    if (mode === 'any') return anywhere();
    if (mode === 'view') { $('qpos').textContent = 'End of the groups in view: move the map and press Review again.'; return; }
    reviewView();
  }
  function reviewView() {
    mode = 'view'; Q = inView(); qi = -1;
    if (!Q.length) { $('qpos').textContent = map.getZoom() < 10 ? 'Zoom in to step through the groups in view.' : 'No groups in view match the filters.'; return; }
    step(1);
  }
  async function anywhere() {
    mode = 'any';
    if (!G.index) { $('qpos').textContent = 'No group list on this copy.'; return; }
    const L = (await loadIndex()).filter(passes);
    if (!L.length) { $('qpos').textContent = 'No groups match the filters.'; return; }
    Q = Q.slice(0, qi + 1); Q.push(L[Math.floor(Math.random() * L.length)]); qi = Q.length - 1;
    showPos(); open(Q[qi], {fly: true});
  }
  $('qview').addEventListener('click', reviewView);
  $('qany').addEventListener('click', () => { if (mode !== 'any') { Q = []; qi = -1; } anywhere(); });
  document.addEventListener('keydown', e => {
    if (!lb.hidden) {
      if (e.key === 'Escape') lb.hidden = true; else if (e.key === 'ArrowRight') lbStep(1); else if (e.key === 'ArrowLeft') lbStep(-1);
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); step(1); return; }
    const inText = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT';
    if (inText) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (!cur) return;
    else if (k === 'n') { e.preventDefault(); const nt = $('fbnote'); if (nt) nt.focus(); }
    else { const v = VERDICTS.find(x => x[2] === k), t = LOOKS.find(x => x[2] === k);
      if (v) setField('verdict', v[0]); else if (t) setField('truth', t[0]); }
  });
  FB.on(() => {
    if (!cur || noteDirty || document.activeElement === $('fbnote')) return;
    const form = $('fbform');
    if (form) { form.outerHTML = fbForm(FB.get(SET, gsid(cur)) || {}, cur.d > 0 ? 'gain' : 'loss'); wireForm(); }
  });

  // ---------------------------------------------------------------- about
  function about() {
    const c = G.confidence || {};
    const cal = (c.calibration || []).map(b => `${b.bin.replace(/[(\]]/g, '').replace(', ', '–')}: ${Math.round(b.confirmed * 100)}% confirmed (${b.n})`).join('; ');
    $('aboutbody').innerHTML = `<h2 id="abouth">About this map</h2>
      <p><b>Groups.</b> Each outline is a group of canopy cells tracked through the 2017–2025 national Sentinel-2 cover maps
      (Justin Borevitz's multi-year outlines). A group is mapped as a gain when its trajectory reads as new planting, and as
      a loss when it reads as clearing or dieback (shown together as loss). ${G.n ? `${G.n.toLocaleString()} groups are mapped` : ''}${G.nBig ? `, ${G.nBig.toLocaleString()} of them ${BIG} ha or more` : ''}.</p>
      <p><b>Type</b> is the TERN shelter category of most of the group's tree cells (loss groups in 2017, gain groups in 2025);
      a group is riparian or roadside when 30% or more of its tree cells are. Gain groups with no trees in the 2025 categories
      take the planting site's position from the 2017 opportunity layer.</p>
      <p><b>Confidence</b> is the chance that repeat airborne lidar would confirm the change (lidar cover moving 20 points or more in
      the mapped direction), from a logistic model of cover change, area and direction fitted on ${c.n || '–'} mapped groups at
      ${c.sites || '–'} repeat-lidar sites and in the ACT (area under the ROC curve ${c.auc_site_cv || '–'} with whole sites held out).
      Calibration: ${esc(cal)}.</p>
      <p><b>Imagery.</b> Captures are read live from Esri World Imagery Wayback (${esc(IMG.ESRI_CREDIT)}) and, in the ACT, from the
      ACT Government's aerial imagery (ACTmapi). Captures that look cloudy or empty are folded away. Each picture carries its
      source and date.</p>
      <p><b>Feedback</b> is saved in this browser${FB.state().server ? ' and on the server' : ''}; the Feedback menu exports it.</p>
      <button type="button" id="aboutclose">Close</button>`;
    $('about').hidden = false;
    $('aboutclose').addEventListener('click', () => { $('about').hidden = true; });
  }
  $('aboutlink').addEventListener('click', e => { e.preventDefault(); about(); });
  $('about').addEventListener('click', e => { if (e.target.id === 'about') $('about').hidden = true; });

  // ---------------------------------------------------------------- start
  function fromHash() {
    const m = location.hash.match(/^#g=([^:]+):(\d+)\/([-\d.,]+)/);
    if (!m) return false;
    const b = BLOCKS.indexOf(m[1]), v = m[3].split(',').map(Number);
    if (b < 0 || v.length < 7) return false;
    open({b, o: +m[2], d: v[0], k: v[1], s: v[2], t: v[3], a: v[4], dc: v[5], p: v[6]}, {fly: true});
    return true;
  }
  buildFilters(); legend(); initHeader('explore');
  map.on('load', () => { applyFilter(); if (!fromHash()) intro(); });
  FB.connect();
}
