// Explorer of every mapped gain and loss group (explore.html): a map of the groups with filters, and for a chosen
// group its cover and height 2017-2025, the other change maps there, every high-resolution capture, and feedback.
'use strict';
{
  const G = CFG.groups || {};
  const BLOCKS = G.blocks || [], STATES = G.states || {}, BIG = G.big || 0.2;
  // the gain and loss rule of the groups: the website's outlines (no G.rule, the data of 9-14 Dec 2026) or the ESSD paper's
  // rule (G.rule 'paper', 21 Dec 2026): one class each way, the year of the change, mean tree confidence, no outline shape
  // and no other change maps
  const PAPER = G.rule === 'paper';
  const KCLS = PAPER ? {1: 'lasting gain', 2: 'lasting loss'} : {1: 'new planting', 2: 'cleared', 3: 'dieback'};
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
  const DIRS = [[-1, 'Loss', '<span class="dot loss"></span>'], [1, 'Gain', '<span class="dot gain"></span>']];
  const $ = id => document.getElementById(id);
  const side = $('xside');

  // ---------------------------------------------------------------- filters: one line, two tick-list drop-downs and the size
  // "Show" lists loss and gain groups and the site sets (sites/sets.json: outlines such as ACCU planting areas, each
  // with its mapped cover and height); type and size apply to the groups.
  const F = Object.assign({dirs: [-1, 1], sets: [], types: TGROUPS.map(t => t[0]), min: BIG, max: 0},
    xfGet());
  if (!G.small && F.min < BIG) F.min = BIG;          // a size kept from a copy with smaller groups
  let SETS = [];                                     // [{key, title, blurb, n, file, color}]
  const SD = {};                                     // key -> Promise of {title, feats}
  const LOADED = {};                                 // key -> {title, feats} once loaded
  const groupsOn = () => F.dirs.length > 0;
  const codes = () => TGROUPS.filter(t => F.types.includes(t[0])).flatMap(t => t[2]);
  function passes(p) {
    return F.dirs.includes(+p.d) && codes().includes(+p.t) && +p.a >= F.min && (!F.max || +p.a < F.max);
  }
  function expr() {
    const e = ['all', ['in', ['get', 'd'], ['literal', F.dirs]], ['in', ['get', 't'], ['literal', codes()]], ['>=', ['get', 'a'], F.min]];
    if (F.max) e.push(['<', ['get', 'a'], F.max]);
    return e;
  }
  function showChecklist() {
    const items = DIRS.concat(SETS.map(s => [`s:${s.key}`, s.title, `<span class="dot" style="background:none;border:2px solid ${s.color}"></span>`]));
    F.sets = F.sets.filter(k => SETS.some(s => s.key === k));
    checklist($('dddir'), 'Show', items, F.dirs.concat(F.sets.map(k => `s:${k}`)), v => {
      const was = F.sets;
      F.dirs = v.filter(k => !k.startsWith('s:')).map(Number);
      F.sets = v.filter(k => k.startsWith('s:')).map(k => k.slice(2));
      const added = F.sets.filter(k => !was.includes(k));
      applyFilter();
      if (added.length) showSets(added, true).then(() => { if (!cur) intro(); });
      else if (!cur) intro();
    });
  }
  function buildFilters() {
    showChecklist();
    checklist($('ddtype'), 'Tree group type', TGROUPS.map(([k, t]) => [k, t]), F.types, v => { F.types = v; applyFilter(); });
    $('fmin').innerHTML = SIZES.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    $('fmax').innerHTML = [[0, 'no limit']].concat(SIZES.slice(2)).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    $('fmin').value = String(F.min); $('fmax').value = String(F.max);
    for (const id of ['fmin', 'fmax']) $(id).addEventListener('change', () => { F.min = +$('fmin').value; F.max = +$('fmax').value; applyFilter(); });
    labels();
  }
  function labels() {
    const small = F.min < BIG && !G.small;
    $('fcount').textContent = small ? `(groups under ${BIG} ha are not on this copy of the map)` : '';
  }
  function applyFilter() {
    labels();
    xfSet(F);
    legend();
    if (!mapReady) return;
    for (const id of GROUP_LAYERS) if (map.getLayer(id)) map.setFilter(id, expr());
    const sf = ['in', ['get', 'set'], ['literal', F.sets]];
    for (const id of SITE_LAYERS) if (map.getLayer(id)) map.setFilter(id, sf);
    Q = Q.slice(0, qi + 1); ahead = null; showPos();   // → follows the new filters, not the old forward history
  }

  // ---------------------------------------------------------------- site sets
  async function loadSets() { SETS = await siteSets(); }
  function loadSet(key) {
    const s = SETS.find(x => x.key === key);
    if (!s) return Promise.resolve(null);
    if (!SD[key]) {
      SD[key] = fetch(`sites/${s.file}`).then(r => r.ok ? r.json() : null).then(j => {
        if (!j) return null;
        const feats = j.features.map((f, i) => ({type: 'Feature', geometry: f.geometry,
          properties: Object.assign({}, f.properties, {set: key, i, col: s.color})}));
        LOADED[key] = {title: j.title || s.title, blurb: j.blurb || s.blurb, color: s.color, feats};
        return LOADED[key];
      }).catch(() => null);
      SD[key].then(() => siteData());
    }
    return SD[key];
  }
  // every loaded set on the map: outlines, and a dot each when zoomed out
  async function siteData() {
    const all = [];
    for (const k of Object.keys(SD)) { const S = await SD[k]; if (S) all.push(...S.feats); }
    await mapLoaded;
    map.getSource('sites').setData({type: 'FeatureCollection', features: all});
    map.getSource('sitept').setData({type: 'FeatureCollection', features: all.map(f => ({type: 'Feature',
      geometry: {type: 'Point', coordinates: [f.properties.lon, f.properties.lat]}, properties: f.properties}))});
  }
  // a set just ticked: load it and fit the map to it
  async function showSets(keys, fly) {
    const got = await Promise.all(keys.map(loadSet));
    if (!fly) return;
    const b = new maplibregl.LngLatBounds();
    for (const S of got) if (S) for (const f of S.feats) b.extend([f.properties.lon, f.properties.lat]);
    if (!b.isEmpty()) map.fitBounds(b, {padding: 60, maxZoom: 14, duration: 800});
  }
  const siteRings = g => !g ? [] : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];

  // ---------------------------------------------------------------- map
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  const abs = u => new URL(u, location.href).href;
  const DC = ['interpolate', ['linear'], ['get', 'dc'], -60, '#a50f15', -35, '#de2d26', -20, '#fc9272', 0, '#f7f7f7',
    20, '#a1d99b', 35, '#31a354', 60, '#00592a'];
  const GROUP_LAYERS = ['pt', 'g-fill', 'g-line', 's-fill', 's-line'];
  const sources = {base: {type: 'raster', tiles: [IMG.latestTiles], tileSize: 256, maxzoom: 19, attribution: IMG.ESRI_CREDIT}};
  if (G.tiles) sources.grp = {type: 'vector', url: 'pmtiles://' + abs(G.tiles), attribution: 'Tree change groups: Sentinel-2 U-Net maps 2017-' + LASTY};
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
  const EMPTY = {type: 'FeatureCollection', features: []};
  sources.sites = {type: 'geojson', data: EMPTY};
  sources.sitept = {type: 'geojson', data: EMPTY};
  const SITE_LAYERS = ['site-fill', 'site-line', 'site-pt'];
  const NOSITE = ['in', ['get', 'set'], ['literal', []]];
  layers.push(
    {id: 'site-fill', type: 'fill', source: 'sites', minzoom: 9, filter: NOSITE, paint: {'fill-color': ['get', 'col'], 'fill-opacity': 0.1}},
    {id: 'site-line', type: 'line', source: 'sites', minzoom: 9, filter: NOSITE, paint: {'line-color': ['get', 'col'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 15, 2.6]}},
    {id: 'site-pt', type: 'circle', source: 'sitept', maxzoom: 11, filter: NOSITE, paint: {'circle-color': ['get', 'col'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3, 10, 5.5], 'circle-stroke-color': '#111', 'circle-stroke-width': 1}});
  if (G.tiles) layers.push({id: 'sel-g', type: 'line', source: 'grp', 'source-layer': 'g', filter: NONE,
    paint: {'line-color': '#ffd400', 'line-width': 3.5}});
  if (G.small) layers.push({id: 'sel-s', type: 'line', source: 'sm', 'source-layer': 's', filter: NONE,
    paint: {'line-color': '#ffd400', 'line-width': 3.5}});
  const NOSEL = ['==', ['get', 'i'], -1];
  layers.push({id: 'sel-site', type: 'line', source: 'sites', filter: NOSEL, paint: {'line-color': '#ffd400', 'line-width': 3.5}});
  sources.draw = {type: 'geojson', data: EMPTY};
  layers.push(
    {id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', ['geometry-type'], 'Polygon'], paint: {'fill-color': '#ffd400', 'fill-opacity': 0.12}},
    {id: 'draw-line', type: 'line', source: 'draw', filter: ['!=', ['get', 'open'], true], paint: {'line-color': '#ffd400', 'line-width': 3}},
    {id: 'draw-open', type: 'line', source: 'draw', filter: ['==', ['get', 'open'], true], paint: {'line-color': '#ffd400', 'line-width': 2.5, 'line-dasharray': [2, 1.5]}},
    {id: 'draw-pt', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: {'circle-radius': 4.5, 'circle-color': '#ffd400', 'circle-stroke-color': '#111', 'circle-stroke-width': 1}});
  const start = (() => { try { return JSON.parse(localStorage.getItem('tce-xview') || 'null'); } catch (e) { return null; } })();
  const map = new maplibregl.Map({container: 'map', style: {version: 8, sources, layers}, center: start ? start.c : [146.5, -32.5],
    zoom: start ? start.z : 4.6, maxZoom: 20, attributionControl: {compact: false}, dragRotate: false, pitchWithRotate: false});
  // the style (sources and layers) is enough for filters, outlines and opening a link; the map's 'load' also waits for
  // every background tile, which took ~5 s more on 11 Dec
  let mapReady = false;
  const mapLoaded = new Promise(r => { const go = () => { if (!mapReady) { mapReady = true; r(); } }; map.once('style.load', go); map.once('load', go); });
  map.keyboard.disable();                            // the arrow keys step through groups instead
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'top-left');
  map.addControl(new maplibregl.ScaleControl({unit: 'metric'}), 'bottom-left');
  map.on('moveend', () => { try { localStorage.setItem('tce-xview', JSON.stringify({c: map.getCenter().toArray(), z: map.getZoom()})); } catch (e) { /* */ } });
  const present = ids => ids.filter(id => map.getLayer(id));
  // a click opens the site under it (a ticked site set comes first), else the group
  map.on('click', e => {
    if (drawing) { addCorner(e); return; }
    const p = e.point, box = [[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]];
    const ss = map.queryRenderedFeatures(box, {layers: present(['site-fill', 'site-pt'])});
    if (ss.length) {
      const f = ss.find(x => x.layer.id !== 'site-pt') || ss[0];
      visit({kind: 's', set: f.properties.set, i: +f.properties.i}, {fly: true});   // clear of the pictures
      return;
    }
    const fs = map.queryRenderedFeatures(box, {layers: present(['g-fill', 's-fill', 'pt'])});
    if (!fs.length) return;
    const f = fs.find(x => x.layer.id !== 'pt') || fs[0];
    const pr = Object.assign({}, f.properties);
    visit(pr, {fly: true});
  });
  for (const id of ['g-fill', 's-fill', 'pt', 'site-fill', 'site-pt']) {
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }
  let oldMark = null;                                // where an old link's group was (oldLink)
  function setSel(p) {
    if (oldMark) { oldMark.remove(); oldMark = null; }
    if (!p || p.kind !== 'd') showDrawn(null);
    const f = p && p.kind !== 's' && p.kind !== 'd' ? ['all', ['==', ['get', 'b'], p.b], ['==', ['get', 'o'], p.o]] : NONE;
    for (const id of present(['sel-g', 'sel-s'])) map.setFilter(id, f);
    if (map.getLayer('sel-site')) map.setFilter('sel-site', p && p.kind === 's'
      ? ['all', ['==', ['get', 'set'], p.set], ['==', ['get', 'i'], p.i]] : NOSEL);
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
    const sets = SETS.filter(s => F.sets.includes(s.key));
    $('legend').innerHTML = (groupsOn() ? `<div class="lgbar"></div><div class="lglab"><span>−60</span><span>loss</span><span>0</span><span>gain</span><span>+60</span></div>
      <div class="lgcap">cover change 2017-19 → ${AFTER} (%)</div>` : '') +
      sets.map(s => `<div class="lgsite"><span style="border-color:${s.color}"></span>${esc(s.title)}</div>`).join('');
    $('legend').hidden = !groupsOn() && !sets.length;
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

  // ---------------------------------------------------------------- the panel and the imagery overlay
  // A chosen group opens its imagery over the map: every capture in a grid of fixed size (room for 9), with the arrows to
  // the previous and next group underneath. The side panel is the same with the imagery shown or folded away (Esc or
  // "Map"): the group, its cover and height series, the verdict form and the links.
  let cur = null, info = null, caps = [], token = 0, noteDirty = false, tile = 200;
  const rv = $('rv'), grid = $('caps'), cstrip = $('rvcover');
  const gsid = p => `${BLOCKS[p.b]}:${p.o}`;
  // feedback goes under the set and id of what is open: 'groups' and the group, or the site set and the site's id
  const fbSet = p => p.kind === 's' ? p.set : p.kind === 'd' ? 'drawn' : SET;
  const fbSid = p => p.kind === 's' ? String(info && info.site ? info.site.id : p.i) : p.kind === 'd' ? p.id : gsid(p);
  const fbMapped = p => p.kind === 's' || p.kind === 'd' ? 'cover' : p.d > 0 ? 'gain' : 'loss';
  function intro() {
    showRv(false);
    side.innerHTML = `<div class="xintro"><h2>Every mapped patch of tree gain and loss</h2>
      <p>${PAPER ? `Coloured outlines are groups of 10 m cells with a lasting gain or loss of tree cover from 2017 to ${LASTY} in
      the national Sentinel-2 U-Net maps, on cropping and modified-pasture land, by the rule of the national farm tree
      categories dataset. Green outlines gained cover and red ones lost it.` : `Coloured outlines are groups of canopy whose cover rose (green) or fell (red) between 2017-19 and ${AFTER} in the
      national Sentinel-2 maps, on cropping and modified-pasture land (NLUM 2020–21).`} Click one to see every high-resolution image of it since 2010, its mapped cover and
      height, and to say whether the map is right.</p>
      <p>The → arrow under the images goes to the closest group you have not seen yet (tick <i>random</i> to jump anywhere
      in Australia instead), and ← goes back. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves your answer and goes to the next group.</p>
      ${SETS.length ? `<p><b>Sites.</b> The <i>Show</i> list also has ${SETS.map(x => `${esc(x.title)} (${x.n})`).join(' and ')}. Tick one
      (and untick loss and gain) to see only those, and step through them with the arrows.</p>` : ''}
      ${listMode() ? '<p><button type="button" id="startsites" class="primary">Start with the first site</button></p>' : ''}
      <p><b>Your own area.</b> <i>Draw an area</i> (above) lets you outline any paddock or patch and see its imagery and
      mapped cover and height.</p>
      ${nGallery() ? `<p class="muted">The <a href="gallery.html">gallery</a> has ${nGallery().toLocaleString('en-AU')} examples to scroll through.</p>` : ''}</div>`;
    const b = $('startsites'); if (b) b.addEventListener('click', () => step(1));
  }
  function nGallery() { return (CFG.sets || []).reduce((t, x) => t + (x.nChange != null ? x.nChange : x.n || 0), 0); }
  function showRv(on) {
    rv.hidden = !on;
    rv.parentElement.classList.toggle('rvon', on);
    $('rvshow').hidden = on || !cur;
    if (on) requestAnimationFrame(() => fit());
  }
  function siteInfo(f) {
    const s = f.properties;
    return {site: s, c: s.c || [], h: s.h || [], y: s.mark, lon: s.lon, lat: s.lat, rings: siteRings(f.geometry),
      hLabel: 'Mapped height, mean of every cell'};
  }
  async function openSite(p, opt) {
    opt = opt || {};
    saveNote();
    const my = ++token;
    cur = {kind: 's', set: p.set, i: +p.i}; info = null; caps = [];
    setSel(cur);
    grid.innerHTML = ''; coverReset();
    side.innerHTML = '<p class="muted">Loading…</p>';
    showPos();
    if (opt.overlay !== false) showRv(true); else $('rvshow').hidden = false;
    const S = await loadSet(p.set), f = S && S.feats[+p.i];
    if (my !== token) return;
    if (!f) { side.innerHTML = '<p>This site is not on this copy of the map.</p>'; return; }
    if (!F.sets.includes(p.set)) { F.sets.push(p.set); showChecklist(); applyFilter(); }
    info = siteInfo(f);
    history.replaceState(null, '', `#s=${encodeURIComponent(p.set)}/${encodeURIComponent(info.site.id)}`);
    $('stripstat').textContent = 'finding imagery captures…';
    showPos();
    if (opt.fly && info.rings.length) {
      const b = new maplibregl.LngLatBounds(); info.rings.forEach(r => r.forEach(q => b.extend(q)));
      map.fitBounds(b, {padding: flyPad(), maxZoom: 17, duration: rv.hidden ? 900 : 0});
    }
    render();
    pictures(my);
  }
  async function open(p, opt) {
    markSeen(p);
    if (p.kind === 's') return openSite(p, opt);
    if (p.kind === 'd') return openDrawn(p, opt);
    opt = opt || {};
    saveNote();
    const my = ++token;
    p = {kind: 'g', b: +p.b, o: +p.o, d: +p.d, k: +p.k, s: +p.s, t: +p.t, a: +p.a, dc: +p.dc, p: +p.p};
    cur = p; info = null; caps = [];
    setSel(p);
    history.replaceState(null, '', `#g=${gsid(p)}/${[p.d, p.k, p.s, p.t, p.a, p.dc, p.p].join(',')}`);
    side.innerHTML = head(p) + '<p class="muted">Loading…</p>';
    grid.innerHTML = ''; coverReset();
    $('stripstat').textContent = 'finding imagery captures…';
    showPos();
    if (opt.overlay !== false) showRv(true); else $('rvshow').hidden = false;
    knownCaps(p);                                    // fetch the block's capture list alongside its details
    const D = await details(BLOCKS[p.b], p.a >= BIG);
    if (my !== token) return;
    const r = D && D[p.o];
    if (!r) { side.innerHTML = head(p) + '<p>No details for this group on this copy of the site.</p>'; $('stripstat').textContent = ''; return; }
    info = parse(r);
    if (opt.fly && info.rings.length) {
      const b = new maplibregl.LngLatBounds(); info.rings[0].forEach(q => b.extend(q));
      map.fitBounds(b, {padding: flyPad(), maxZoom: 17, duration: rv.hidden ? 900 : 0});
    }
    render();
    pictures(my);
  }
  function parse(r) {
    const [c, h, y, st, sh, lon, lat, hl, sl, n0, n1, e0, e1, rings, conf] = r;
    return {conf: conf ? series(conf) : null, c: series(c), h: series(h).map(v => v == null ? null : v / 10), y, st, sh, lon, lat, hl, sl, n0, n1, e0, e1,
      rings: (rings || []).map(decode)};
  }
  function head(p) {
    const dir = p.d > 0 ? 'Gain' : 'Loss';
    const what = !PAPER ? `mapped ${esc(KCLS[p.k] || '')}` : info && info.y ? `${p.d > 0 ? 'trees from' : 'no trees from'} ${info.y}` : '';
    return `<div class="ghead"><div class="gmain"><div class="gt">${dir} <span class="muted">${what ? '· ' + what : ''}</span></div>
      <div class="gsub">${esc(TNAME[p.t] || 'type unknown')} · ${fmtHa(p.a)}${info ? ' · ' + esc(STATES[info.st] || '') : ''}</div></div>
      ${dhBadge(info ? heightChange(info.h) : null, !info)}</div>`;
  }
  function headSite(I) {
    const s = I.site, S = SETS.find(x => x.key === cur.set) || {};
    return `<div class="ghead"><div class="gmain"><div class="gt">${esc(s.name)} <span class="muted">· <span class="sitedot" style="border-color:${S.color || '#888'}"></span>${esc(S.title || '')}</span></div>
      <div class="gsub">${s.sub ? esc(s.sub) + ' · ' : ''}${fmtHa(s.ha)}</div></div>
      ${dhBadge(heightChange(I.h))}</div>`;
  }
  function renderSite() {
    const I = info, s = I.site, f = FB.get(fbSet(cur), fbSid(cur)) || {};
    const facts = (s.facts || []).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
    side.innerHTML = headSite(I) + `
      ${facts ? `<div class="sfacts">${facts}</div>` : ''}
      <div class="charts" id="charts"></div>
      ${s.note ? `<p class="muted">${esc(s.note)}</p>` : ''}
      ${fbForm(f, fbMapped(cur))}
      <div class="links">${(s.links || []).map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join('')}
        <a href="${esc(waybackLink(I.lat, I.lon))}" target="_blank" rel="noopener">Wayback app</a>
        <a href="${esc(gmapsLink(I.lat, I.lon))}" target="_blank" rel="noopener">Google Maps</a>
        ${CFG.eeApp ? `<a href="${esc(eeLink(I.lat, I.lon, 16))}" target="_blank" rel="noopener">10 m change map</a>` : ''}</div>`;
    drawCharts();
    wireForm();
  }
  function render() {
    if (cur.kind === 's') return renderSite();
    if (cur.kind === 'd') return renderDrawn();
    const p = cur, I = info, f = FB.get(SET, gsid(p)) || {};
    const cmp = [];
    if (I.hl != null) cmp.push(['Hansen forest loss 2017–24', `${I.hl}% of cells`]);
    if (I.sl != null) cmp.push(['NSW SLATS loss 2017–21', `${I.sl}% of cells`]);
    if (I.n0 != null) cmp.push(['NFSWVD woody 2017 → 2023', `${I.n0}% → ${I.n1}%`]);
    if (I.e0 != null) cmp.push(['DEA woody 2017–19 → 2023–25', `${I.e0}% → ${I.e1}%`]);
    side.innerHTML = head(p) + `
      <div class="gfacts">${PAPER ? (I.conf ? `<span title="Mean tree confidence (0-100) of the group's cells each year from 2017 to ${LASTY}">Tree confidence <b>${I.conf.map(v => v == null ? '-' : Math.round(v)).join(' ')}</b></span>` : '')
        : `<span>Patch category <b>${esc(SHAPE[p.s] || '')}</b></span>`}
        <span title="Chance that repeat lidar would confirm this change (see About)">Confidence <b>${p.p}%</b></span></div>
      <div class="charts" id="charts"></div>
      ${fbForm(f, (p.d > 0 ? 'gain' : 'loss'))}
      <details class="cmp"${PAPER ? ' hidden' : ''}><summary>Other maps over this group</summary>${cmp.length ? cmp.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('') : '<p class="muted">None cover it.</p>'}</details>
      <div class="links">${I.sh ? `<a href="gallery.html#national/${esc(I.sh)}">Imagery sheet ${esc(I.sh)}</a>` : ''}
        <a href="${esc(waybackLink(I.lat, I.lon))}" target="_blank" rel="noopener">Wayback app</a>
        <a href="${esc(gmapsLink(I.lat, I.lon))}" target="_blank" rel="noopener">Google Maps</a>
        ${CFG.eeApp ? `<a href="${esc(eeLink(I.lat, I.lon, 16))}" target="_blank" rel="noopener">10 m change map</a>` : ''}</div>`;
    drawCharts();
    wireForm();
  }
  function drawCharts() {
    coverCaptions();
    const el = $('charts'); if (!el || !info) return;
    const marks = caps.filter(c => !c.hidden && !c.dup && !c.wait && c.dated !== false).map(c => ({date: c.date, kind: c.src}));
    el.innerHTML = seriesSVG(info.c, {label: 'Mapped cover', unit: '%', max: coverMax(info.c), color: 'var(--cover)', marks, change: info.y}) +
      seriesSVG(info.h, {label: info.hLabel || 'Mapped height', unit: ' m', color: 'var(--height)', marks, change: info.y});
  }
  // the largest square size at which n pictures fit the grid area
  function sizeFor(n) {
    const W = (grid.clientWidth || innerWidth - 460) - 20, H = (grid.clientHeight || innerHeight - 100) - 20, gap = 6;
    let best = 60, cols = 1;
    for (let c = 1; c <= Math.max(1, n); c++) {
      const rows = Math.ceil(n / c), sz = Math.min((W - gap * (c - 1)) / c, (H - gap * (rows - 1)) / rows);
      if (sz > best) { best = sz; cols = c; }
    }
    return {size: Math.floor(best), cols};
  }
  // one picture size per group, set when it opens: room for 9 (3 x 3 on most screens), or for every capture when a group
  // has more (the ACT's own captures, or a group found live before repeats are folded). Pictures that fold away later
  // (cloudy, empty, repeats) leave the size as it is.
  const SLOTS = 9;
  const slotSize = n => sizeFor(Math.max(SLOTS, n || 0));
  // the pictures sit at the top of the map, the gap above them as wide as the gaps at the sides where there is room
  function fit() {
    if (!cstrip.hidden) cstrip.style.setProperty('--cs', coverSize() + 'px');   // the cover strip first: it takes height from the grid
    const n = caps.filter(c => !c.dup && (!c.wait || !c.live)).length, {size, cols} = slotSize(n);
    grid.style.gridTemplateColumns = `repeat(${cols}, ${size}px)`;
    const rows = Math.ceil(Math.max(SLOTS, n) / cols), gw = cols * size + (cols - 1) * 6, gh = rows * size + (rows - 1) * 6;
    const side = (grid.clientWidth - gw) / 2, slack = grid.clientHeight - gh - 10;
    grid.style.paddingTop = `${Math.max(10, Math.min(side, slack))}px`;
    return size;
  }
  // map padding that keeps the chosen outline out from under the pictures: in the space below them when there is
  // enough of it, else in the middle as before
  function flyPad() {
    if (rv.hidden) return 120;
    const {size, cols} = slotSize(SLOTS), rows = Math.ceil(SLOTS / cols), gh = rows * size + (rows - 1) * 6;
    const side = (grid.clientWidth - (cols * size + (cols - 1) * 6)) / 2;
    const top = Math.max(10, Math.min(side, grid.clientHeight - gh - 10)) + gh + 24;
    const nav = rv.querySelector('.rvnav').offsetHeight + (cstrip.hidden ? 0 : cstrip.offsetHeight + 16) + 16, band = rv.clientHeight - nav - top;
    return band >= 140 ? {top, bottom: nav, left: 60, right: 60} : 120;
  }
  addEventListener('resize', () => { if (!rv.hidden) fit(); });
  // ---------------------------------------------------------------- the mapped cover and height strip
  // Once a group's pictures are drawn, two rows of squares above the bottom bar fill in, one square per year of the maps:
  // the mapped tree cover, and under it the mapped canopy height, over the same square view as the pictures, so the
  // lines in the charts can be traced back to the maps. In the local preview serve.py draws them from the national maps
  // on gadi (/api/cover); on the public site the project's Apps Script has Earth Engine draw them from its copies of the
  // maps (?strip=, one picture with every year's frames stacked top to bottom). The empty rows are
  // laid out when a group opens, so the pictures keep their size.
  const CYEARS = MAPYEARS;
  const STRIP_URL = CFG.statsUrl || CFG.feedbackUrl || '';
  let serverNoCover = false, eeOff = false;          // serve.py without rasterio; an Apps Script without ?strip= yet
  const coverSource = () => FB.state().server && !serverNoCover ? 'server' : STRIP_URL && !eeOff ? 'ee' : null;
  const COVER_TITLE = cstrip.title;
  const coverSize = () => Math.max(30, Math.min(84, Math.floor(((rv.clientWidth || innerWidth) - 40 - CYEARS.length * 6 - 64) / CYEARS.length),
    Math.floor((rv.clientHeight || innerHeight) * 0.09)));
  const fmtH = v => v == null ? '' : `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} m`;
  function coverReset() {
    const on = !!coverSource();
    cstrip.hidden = !on;
    if (!on) return;
    cstrip.classList.remove('none'); cstrip.title = COVER_TITLE;
    if (!rv.hidden) cstrip.style.setProperty('--cs', coverSize() + 'px');
    const row = (l, top, leg) => `<div class="crow" data-l="${l}">` +
      CYEARS.map((y, i) => `<figure data-i="${i}">${top ? `<b class="cyear">${y}</b>` : ''}<canvas width="1" height="1"></canvas><figcaption><span></span></figcaption></figure>`).join('') +
      `<figure class="cleg">${top ? '<b class="cyear"></b>' : ''}<div class="cbar"></div><div class="cticks">${leg[0].map(([t, at]) => `<span style="bottom:${at * 100}%">${t}</span>`).join('')}</div><figcaption>${leg[1]}</figcaption></figure></div>`;
    const logH = m => Math.log1p(m) / Math.log(31);      // as serve.py colours height
    cstrip.innerHTML = row('c', true, [[['100 %', 1], ['50 %', .5], ['0 %', 0]], 'mapped cover']) +
      row('h', false, [[30, 10, 3, 1, 0].map(m => [`${m} m`, logH(m)]), 'mapped height']);
  }
  // the mean cover and height inside the outline under each year, as in the charts (drawn areas get theirs later)
  function coverCaptions() {
    if (cstrip.hidden || !info) return;
    for (const [l, vals, fmt, what] of [['c', info.c, v => v == null ? '' : `${Math.round(v)} %`, 'cover'], ['h', info.h, fmtH, 'height']]) {
      cstrip.querySelectorAll(`.crow[data-l="${l}"] figure[data-i]`).forEach((f, i) => {
        const v = vals && vals[i], t = fmt(v);
        f.querySelector('span').textContent = t;
        f.title = `${CYEARS[i]}: mapped ${what} ${t || 'not known'}${l === 'h' ? ' (mean of every cell)' : ''} inside the outline`;
      });
    }
  }
  async function coverFill(my) {
    const src = coverSource();
    if (!src || !info) { if (!src && !cstrip.hidden) { cstrip.hidden = true; tile = fit(); } return; }
    if (!info.rings.length) { cstrip.hidden = true; return; }
    if (cstrip.hidden) { coverReset(); tile = fit(); }   // opened before the page had found the server
    const box = IMG.mercBox(info.rings), q = box.map(v => Math.round(v)).join(',');
    let r;
    try {
      if (src === 'server') {
        const a = await fetch('api/cover?box=' + q, {cache: 'no-store'});
        r = a.status === 501 ? {off: true} : await a.json();
      } else {
        const t = await (await fetch(`${STRIP_URL}?strip=${q}&last=${LASTY}`)).text();
        try { r = JSON.parse(t); } catch (e) { r = {off: true}; }       // a plain-text answer: no strip in that script yet
      }
    } catch (e) { r = {error: src === 'ee' ? 'the project\'s web service did not answer' : String(e.message || e)}; }
    if (my !== token) return;
    if (r.off) {
      if (src === 'server') serverNoCover = true; else eeOff = true;
      return coverFill(my);                          // serve.py without rasterio: Earth Engine instead; else no strip
    }
    coverCaptions();
    const fail = msg => {
      cstrip.classList.add('none');
      cstrip.title = msg;
      cstrip.insertAdjacentHTML('beforeend', `<p class="cmsg">${esc(msg)}</p>`);
    };
    if (r.error || !(r.png || r.url)) return fail(/no map/i.test(r.error || 'no map') ? 'No mapped cover or height here.' : `No mapped cover here (${r.error}).`);
    const load = u => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; });
    // where each year's frame is: serve.py sends a picture per layer with the years side by side, Earth Engine one
    // picture with the frames top to bottom: r.frames gives each layer's rows, else the cover years then the height years
    let ic, ih, at;
    if (r.url) { ic = ih = await load(r.url); at = (i, l) => [0, (r.frames ? r.frames[l ? 'h' : 'c'][i] : l * r.years.length + i) * r.n]; }
    else {
      [ic, ih] = await Promise.all([load('data:image/png;base64,' + r.png), r.hpng ? load('data:image/png;base64,' + r.hpng) : null]);
      at = i => [i * r.n, 0];
    }
    if (my !== token) return;
    if (!ic) return fail('The yearly maps did not load.');
    const px = Math.round((parseFloat(cstrip.style.getPropertyValue('--cs')) || 72) * (devicePixelRatio || 1));
    const paint = (cv, im, i, l) => {
      const ctx = cv.getContext('2d'), [sx, sy] = at(i, l);
      cv.width = cv.height = px;
      ctx.imageSmoothingEnabled = false;
      if (r.url) { ctx.save(); ctx.translate(0, px); ctx.scale(1, -1); }   // Earth Engine's frames start at the south edge
      ctx.drawImage(im, sx, sy, r.n, r.n, 0, 0, px, px);
      if (r.url) ctx.restore();
      IMG.outlineMerc(ctx, info.rings, box, px, px, devicePixelRatio || 1, l ? '#fff' : null);
    };
    const fc = cstrip.querySelectorAll('.crow[data-l="c"] figure[data-i]'), fh = cstrip.querySelectorAll('.crow[data-l="h"] figure[data-i]');
    for (let i = 0; i < r.years.length; i++) {                        // one year after another, oldest first
      const k = CYEARS.indexOf(+r.years[i]);
      if (k < 0) continue;
      paint(fc[k].querySelector('canvas'), ic, i, 0);
      if (ih && fh[k]) paint(fh[k].querySelector('canvas'), ih, i, 1);
      await new Promise(res => setTimeout(res, 50));
      if (my !== token) return;
    }
    coverCaptions();
  }
  const capCaption = c => `${c.dated === false ? 'release ' : ''}${c.date}`;
  // Wayback captures and dates for one group, worked out ahead of time per block (groups/caps/<block>.json);
  // null when the block or group has no list yet, and the page then finds them live
  // (sites: sites/caps/<set>.json from wb_footprints.py sites; drawn areas are always found live)
  const capFiles = new Map();
  const capFile = url => { if (!capFiles.has(url)) capFiles.set(url, fetch(url).then(r => r.ok ? r.json() : null).catch(() => null)); return capFiles.get(url); };
  async function knownCaps(p, I) {
    if (p.kind === 'd') return null;
    let L = null;
    if (p.kind === 's') { const C = await capFile(`sites/caps/${p.set}.json`); L = C && I && I.site && C[String(I.site.id)]; }
    else { const C = await capFile(`${G.caps || 'groups/caps'}/${BLOCKS[+p.b]}.json`); L = C && C[+p.o]; }
    return L && L.length ? IMG.fromList(L) : null;
  }
  async function esriCaps(p, I, progress) {
    const k = await knownCaps(p, I);
    if (k) return k;
    try { return await IMG.wayback(I.lon, I.lat, progress); } catch (e) { return []; }
  }
  // the order pictures are drawn in: the oldest and the newest, then the middle of each gap in turn
  function drawOrder(n) {
    const out = [], got = new Set(), add = i => { if (i >= 0 && i < n && !got.has(i)) { got.add(i); out.push(i); } };
    add(0); add(n - 1);
    let parts = [[0, n - 1]];
    while (parts.length) {
      const nx = [];
      for (const [a, b] of parts) if (b - a >= 2) { const m = (a + b) >> 1; add(m); nx.push([a, m], [m, b]); }
      parts = nx;
    }
    for (let i = 0; i < n; i++) add(i);
    return out;
  }
  // two Wayback versions closer than this (IMG.sigDiff) show the same capture: 0-0.06 for versions of one capture,
  // 0.27 and more for different captures, at the 18 places checked on 11 Dec 2026
  const SAME_PICTURE = 0.15;
  async function pictures(my) {
    const wb = await esriCaps(cur, info, t => { const el = $('stripstat'); if (el && my === token) el.textContent = 'finding Esri Wayback versions: ' + t; });
    if (my !== token) return;
    // oldest first. A version found live shows as soon as it is drawn, with its release date until Esri's metadata gives
    // the capture date; one whose picture matches a picture already shown is a repeat of that capture and never shows.
    caps = wb.concat(IMG.act(info.lon, info.lat)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
      .map(c => Object.assign({}, c, {base: c, hidden: false, done: false, wait: true, dup: false, live: c.dated === false}));
    if (!caps.length) { $('stripstat').textContent = 'no captures found here'; coverFill(my); return; }
    grid.innerHTML = caps.map((c, i) => `<figure class="cap wait" data-i="${i}"><button type="button" class="capbtn" data-i="${i}" aria-label="Enlarge ${esc(c.credit)} ${esc(c.date)}">
      <canvas width="10" height="10"></canvas></button></figure>`).join('');
    const figs = [...grid.querySelectorAll('.cap')];
    const stat = () => {
      const el = $('stripstat'); if (!el) return;
      const n = caps.filter(c => !c.dup && !c.wait).length, todo = caps.some(c => c.wait && !c.dup), dating = caps.some(c => !c.dup && c.live && !c.dated);
      el.textContent = `${n} captures, oldest first${todo ? ' · loading…' : dating ? ' · finding capture dates…' : ''} · click to enlarge`;
    };
    stat();
    tile = fit();
    // a picture whose capture date has just arrived goes to its place by date
    const place = i => {
      const after = [...grid.children].find(f => +f.dataset.i !== i && caps[+f.dataset.i].date > caps[i].date);
      grid.insertBefore(figs[i], after || null);
    };
    const show = (i, r) => {
      const c = caps[i];
      c.done = true; c.ok = r.ok; c.cloud = r.cloud; c.sig = r.sig;
      c.hidden = !r.ok || (r.cloud != null && r.cloud > 0.4);
      figs[i].classList.toggle('hid', c.hidden);
      figs[i].querySelector('.capbtn').setAttribute('aria-label', `Enlarge ${c.credit} ${c.date}`);
      figs[i].title = !r.ok ? 'No imagery here in this capture' : c.hidden ? `Looks cloudy (${Math.round(r.cloud * 100)}% bright grey)` : `${c.credit} ${capCaption(c)} · ${c.note || ''}`;
    };
    const fold = i => { caps[i].dup = true; figs[i].classList.add('dup'); };
    const dated = async (i, b) => {
      const c = caps[i];
      if (my !== token || c.dup) return;
      Object.assign(c, {date: b.date, dated: b.dated, res: b.res, desc: b.desc, note: b.note});
      if (!c.dated) { show(i, {ok: c.ok, cloud: c.cloud, sig: c.sig}); stat(); return; }
      // the pictures did not match, but the dates do: the same capture after all (rare)
      if (caps.some(o => o !== c && !o.dup && !o.wait && o.src === c.src && o.dated && o.date === c.date)) { fold(i); stat(); return; }
      place(i);
      const r = await IMG.draw(figs[i].querySelector('canvas'), c, info.rings, tile);   // the capture date on the picture
      if (my !== token) return;
      show(i, r); stat(); drawCharts();
    };
    const drawOne = async i => {
      const c = caps[i];
      const r = await IMG.draw(figs[i].querySelector('canvas'), c, info.rings, tile);
      if (my !== token) return;
      if (c.live && r.ok && caps.some(o => o !== c && !o.dup && !o.wait && o.src === c.src && IMG.sigDiff(o.sig, r.sig) < SAME_PICTURE)) {
        fold(i); c.wait = false; stat(); return;
      }
      show(i, r);
      c.wait = false; figs[i].classList.remove('wait');
      if (caps.filter(o => !o.dup && !o.wait).length > SLOTS) tile = fit();
      stat();
      if (c.live) c.base.whenDated.then(b => dated(i, b));
    };
    const order = drawOrder(caps.length);
    await Promise.all(order.slice(0, 2).map(drawOne));   // the oldest and the newest first, then the gaps between
    if (my !== token) return;
    let next = 2;
    const worker = async () => { while (next < order.length) { const i = order[next++]; await drawOne(i); if (my !== token) return; } };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    if (my !== token) return;
    stat(); drawCharts();
    coverFill(my);
    prefetch(my);
  }
  // load the next group in the queue in the background, so it shows at once
  async function prefetch(my) {
    let p = Q[qi + 1];
    if (!p && listMode()) { const L = siteList(), at = L.findIndex(x => same(x, cur)); p = L[(at + 1) % L.length]; }
    else if (!p) {                                   // work out the next one now, so → goes there at once
      const nx = await nextOne();
      if (my !== token || !nx) return;
      ahead = {from: cur, p: nx}; p = nx;
    }
    if (!p || p.kind === 'd' || my !== token) return;
    let I;
    if (p.kind === 's') {
      const S = await loadSet(p.set), f = S && S.feats[p.i];
      if (!f || my !== token) return;
      I = siteInfo(f);
    } else {
      const D = await details(BLOCKS[+p.b], +p.a >= BIG), r = D && D[+p.o];
      if (!r || my !== token) return;
      I = parse(r);
    }
    const wb = await esriCaps(p, I);
    if (my !== token) return;
    const list = wb.concat(IMG.act(I.lon, I.lat)).sort((a, b) => a.date < b.date ? -1 : 1);
    const sz = slotSize(list.filter(c => c.dated !== false).length).size, cv = document.createElement('canvas');
    for (const i of drawOrder(list.length)) { if (my !== token) return; await IMG.draw(cv, list[i], I.rings, sz); }
  }
  grid.addEventListener('click', e => { const b = e.target.closest('.capbtn'); if (b) lightbox(+b.dataset.i); });
  rv.addEventListener('click', e => { if (e.target === rv || e.target === grid) showRv(false); });
  $('rvmap').addEventListener('click', () => showRv(false));
  $('rvshow').addEventListener('click', () => showRv(true));
  $('rvprev').addEventListener('click', () => step(-1));
  $('rvnext').addEventListener('click', () => step(1));
  side.addEventListener('click', e => {
    const fb = e.target.closest('#fbform button'); if (!fb) return;
    if (fb.dataset.v) setField('verdict', fb.dataset.v);
    else if (fb.dataset.t) setField('truth', fb.dataset.t);
  });

  // ---------------------------------------------------------------- lightbox
  let lbAt = -1;
  const shown = () => [...grid.children].map(f => +f.dataset.i).filter(k => caps[k] && !caps[k].dup && !caps[k].wait && !caps[k].hidden);
  const lb = $('lightbox');
  async function lightbox(i) {
    const vis = shown();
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
    const vis = shown();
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
  const ctx = () => ({mapped: cur.kind === 'd' ? 'drawn area' : cur.kind === 's' ? `site (${(SETS.find(x => x.key === cur.set) || {}).title || cur.set})`
    : `${cur.d > 0 ? 'gain' : 'loss'} (${KCLS[cur.k] || ''})`});
  function saveNote() {
    const nt = $('fbnote');
    if (!cur || !nt || !noteDirty) return;
    noteDirty = false;
    const f = FB.get(fbSet(cur), fbSid(cur));
    if ((f ? f.note || '' : '') === nt.value) return;
    const r = FB.save(fbSet(cur), fbSid(cur), {note: nt.value}, ctx());
    const sv = $('fbsaved'); if (sv) sv.textContent = 'Saved ' + new Date(r.updated).toLocaleString();
  }
  function setField(k, v) {
    if (!cur || !info) return;
    saveNote();
    const f = FB.get(fbSet(cur), fbSid(cur)) || {};
    FB.save(fbSet(cur), fbSid(cur), {[k]: f[k] === v ? '' : v}, ctx());
    const form = $('fbform');
    if (form) form.outerHTML = fbForm(FB.get(fbSet(cur), fbSid(cur)) || {}, fbMapped(cur));
    wireForm();
  }

  // ---------------------------------------------------------------- drawing an area
  // "Draw an area": click to add corners, double-click (or click the first corner, or Enter) to finish, Backspace
  // takes the last corner off, Esc stops. The area opens like a group: every capture, the groups inside, and its mapped
  // cover and height, which come from serve.py on gadi in the preview, or from the project's web service (Earth Engine,
  // feedback_sheet.gs) on the public site.
  let drawing = null, hover = null;
  const MAX_KM2 = 200;
  function encode(ring) {                            // [[lon, lat], ...] -> Google polyline
    let out = '', pa = 0, po = 0;
    const one = v => { v = v < 0 ? ~(v << 1) : v << 1; let t = ''; while (v >= 0x20) { t += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return t + String.fromCharCode(v + 63); };
    for (const [lo, la] of ring) { const a = Math.round(la * 1e5), o = Math.round(lo * 1e5); out += one(a - pa) + one(o - po); pa = a; po = o; }
    return out;
  }
  function km2(ring) {                               // area on a sphere
    const R = 6371.0088, r = Math.PI / 180; let a = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
      a += (x2 - x1) * r * (2 + Math.sin(y1 * r) + Math.sin(y2 * r));
    }
    return Math.abs(a * R * R / 2);
  }
  function inRing(pt, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function showDrawn(ring) {
    const src = map.getSource && map.getSource('draw'); if (!src) return;
    src.setData(ring ? {type: 'FeatureCollection', features: [{type: 'Feature', properties: {open: false},
      geometry: {type: 'Polygon', coordinates: [ring.concat([ring[0]])]}}]} : EMPTY);
  }
  function drawPreview() {
    const pts = drawing.concat(hover ? [hover] : []), fs = drawing.map(c => ({type: 'Feature', properties: {}, geometry: {type: 'Point', coordinates: c}}));
    if (pts.length >= 2) fs.push({type: 'Feature', properties: {open: true}, geometry: {type: 'LineString', coordinates: pts.length >= 3 ? pts.concat([pts[0]]) : pts}});
    map.getSource('draw').setData({type: 'FeatureCollection', features: fs});
  }
  function startDraw() {
    showRv(false);
    drawing = []; hover = null;
    $('drawbtn').setAttribute('aria-pressed', 'true');
    map.getCanvas().style.cursor = 'crosshair';
    map.doubleClickZoom.disable();
    drawPreview();
    side.innerHTML = `<div class="xintro"><h2>Draw an area</h2>
      <p>Click on the map to add the corners of your area. Double-click, or click the first corner, to finish.</p>
      <p class="muted"><kbd>Backspace</kbd> takes the last corner off; <kbd>Esc</kbd> stops. Areas up to ${MAX_KM2} km² (${(MAX_KM2 * 100).toLocaleString()} ha).</p></div>`;
  }
  function stopDraw() {
    drawing = null; hover = null;
    $('drawbtn').setAttribute('aria-pressed', 'false');
    map.getCanvas().style.cursor = '';
    setTimeout(() => map.doubleClickZoom.enable(), 300);
    if (!cur) intro();
  }
  function addCorner(e) {
    const c = [+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)];
    if (drawing.length >= 3) {
      const p0 = map.project(drawing[0]);
      if (Math.hypot(p0.x - e.point.x, p0.y - e.point.y) < 10) { finishDraw(); return; }
    }
    const last = drawing[drawing.length - 1];
    if (last) { const pl = map.project(last); if (Math.hypot(pl.x - e.point.x, pl.y - e.point.y) < 4) return; }
    drawing.push(c); drawPreview();
  }
  function finishDraw() {
    if (!drawing || drawing.length < 3) return;
    const ring = drawing.slice(), a = km2(ring);
    if (a > MAX_KM2) { side.querySelector('.xintro p.muted').innerHTML = `<b>That area is ${Math.round(a)} km²; draw one under ${MAX_KM2} km².</b>`; return; }
    stopDraw();
    visit({kind: 'd', ring, id: encode(ring)});
  }
  map.on('mousemove', e => { if (drawing && drawing.length) { hover = [e.lngLat.lng, e.lngLat.lat]; drawPreview(); } });
  map.on('dblclick', e => { if (drawing) { e.preventDefault(); finishDraw(); } });
  $('drawbtn').addEventListener('click', () => { if (drawing) { stopDraw(); showDrawn(cur && cur.kind === 'd' ? cur.ring : null); } else startDraw(); });

  async function areaStats(poly) {
    if (FB.state().server) { try { return await FB.api(`api/stats?poly=${encodeURIComponent(poly)}`); } catch (e) { /* the web service below */ } }
    const U = CFG.statsUrl || CFG.feedbackUrl;
    if (!U) return {error: 'Mapped cover and height of drawn areas need the project\'s web service, which this copy of the site does not have.'};
    try {
      const r = await fetch(`${U}?poly=${encodeURIComponent(poly)}&last=${LASTY}`);
      const t = await r.text();
      try { return JSON.parse(t); } catch (e) { return {error: 'The project\'s web service does not do drawn areas yet.'}; }
    } catch (e) { return {error: 'The project\'s web service did not answer.'}; }
  }
  // groups on the map (as the current filters show them) with part of their outline inside the area
  function groupsInside(ring) {
    const pts = ring.map(c => map.project(c)), xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const fs = map.queryRenderedFeatures([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {layers: present(['g-fill', 's-fill', 'pt'])});
    const seen = new Set(), n = {gain: 0, loss: 0, ha: {gain: 0, loss: 0}};
    for (const f of fs) {
      const p = f.properties, k = `${p.b}:${p.o}`;
      if (seen.has(k)) continue;
      const g = f.geometry, pts = g.type === 'Point' ? [g.coordinates] : g.type === 'Polygon' ? g.coordinates[0] : g.coordinates.flatMap(r => r[0]);
      if (!pts.some(c => inRing(c, ring))) continue;
      seen.add(k);
      const d = +p.d > 0 ? 'gain' : 'loss'; n[d]++; n.ha[d] += +p.a;
    }
    return n;
  }
  async function openDrawn(p, opt) {
    opt = opt || {};
    saveNote();
    const my = ++token;
    const ring = p.ring, b = new maplibregl.LngLatBounds(); ring.forEach(c => b.extend(c));
    const ctr = b.getCenter();
    cur = {kind: 'd', ring, id: p.id || encode(ring)}; caps = [];
    info = {c: [], h: [], y: null, lon: ctr.lng, lat: ctr.lat, rings: [ring.concat([ring[0]])], km2: km2(ring),
      hLabel: 'Mapped height, mean of every cell', stats: 'loading'};
    setSel(cur); showDrawn(ring);
    history.replaceState(null, '', `#d=${encodeURIComponent(cur.id)}`);
    grid.innerHTML = ''; coverReset();
    $('stripstat').textContent = 'finding imagery captures…';
    showPos();
    if (opt.overlay !== false) showRv(true); else $('rvshow').hidden = false;
    if (opt.fly) map.fitBounds(b, {padding: flyPad(), maxZoom: 17, duration: 0});
    info.inside = groupsInside(ring);
    map.once('idle', () => {                           // opened from a link, the groups are only on the map once it has loaded
      if (my !== token) return;
      info.inside = groupsInside(ring);
      if ($('drawnin')) $('drawnin').textContent = insideText(info.inside);
    });
    render();
    pictures(my);
    const r = await areaStats(cur.id);
    if (my !== token) return;
    if (r && r.c) { info.c = r.c; info.h = r.h; info.stats = r.source || 'ok'; } else info.stats = {error: (r && r.error) || 'no answer'};
    render();
  }
  const insideText = n => ['gain', 'loss'].map(d => `${n[d]} ${d}${n[d] ? ` (${fmtHa(n.ha[d])})` : ''}`).join(', ');
  function renderDrawn() {
    const I = info, f = FB.get(fbSet(cur), fbSid(cur)) || {};
    const n = I.inside || {gain: 0, loss: 0, ha: {}};
    const st = I.stats === 'loading' ? '<p class="muted">Working out the mapped cover and height…</p>'
      : I.stats && I.stats.error ? `<p class="muted">${esc(I.stats.error)}</p>` : '';
    side.innerHTML = `<div class="ghead"><div class="gmain"><div class="gt">Your area <span class="muted">· drawn</span></div>
      <div class="gsub">${fmtHa(I.km2 * 100)} · ${ring2txt(cur.ring)}</div></div>
      ${dhBadge(I.h ? heightChange(I.h) : null, I.stats === 'loading')}</div>
      <div class="gfacts"><span>Mapped groups in this area <b id="drawnin">${insideText(n)}</b></span></div>
      ${st}<div class="charts" id="charts"></div>
      ${fbForm(f, fbMapped(cur))}
      <div class="links"><a href="#" id="copylink">Copy a link to this area</a>
        <a href="${esc(waybackLink(I.lat, I.lon))}" target="_blank" rel="noopener">Wayback app</a>
        <a href="${esc(gmapsLink(I.lat, I.lon))}" target="_blank" rel="noopener">Google Maps</a></div>`;
    $('copylink').addEventListener('click', e => {
      e.preventDefault();
      navigator.clipboard && navigator.clipboard.writeText(location.href).then(() => { e.target.textContent = 'Link copied'; }, () => { /* */ });
    });
    if (I.c && I.c.length) drawCharts();
    wireForm();
  }
  const ring2txt = ring => `${ring.length} corners`;

  // ---------------------------------------------------------------- stepping through groups and sites
  // With only site sets ticked, the arrows go through their sites in list order (and round again). Otherwise → goes
  // → goes to the closest group or site (of those the filters show) not seen yet, or with "random" ticked to one picked
  // at random across Australia; ← goes back through the ones opened this visit. Seen = opened in this browser before, or
  // given feedback. With only site sets ticked, the arrows go round their sites in list order instead.
  let Q = [], qi = -1, index = null, ahead = null;
  const isSite = p => p.kind === 's';
  const same = (x, y) => !!x && !!y && x.kind === y.kind && (isSite(x) ? x.set === y.set && +x.i === +y.i
    : x.kind === 'd' ? x.id === y.id : +x.b === +y.b && +x.o === +y.o);
  const listMode = () => !groupsOn() && F.sets.length > 0;
  const siteList = () => F.sets.flatMap(k => LOADED[k] ? LOADED[k].feats.map((f, i) => ({kind: 's', set: k, i})) : []);
  const seenKey = p => isSite(p) ? `s:${p.set}:${p.i}` : `${p.b}:${p.o}`;
  const SEEN = new Set((() => { try { return JSON.parse(localStorage.getItem('tce-seen') || '[]'); } catch (e) { return []; } })());
  let seenT = null;
  function markSeen(p) {
    if (!p || p.kind === 'd') return;
    SEEN.add(seenKey(p));
    clearTimeout(seenT);
    seenT = setTimeout(() => { try { localStorage.setItem('tce-seen', JSON.stringify([...SEEN].slice(-20000))); } catch (e) { /* */ } }, 500);
  }
  const wasSeen = p => SEEN.has(seenKey(p)) || !!FB.get(isSite(p) ? p.set : SET, isSite(p) ? String((LOADED[p.set] || {feats: []}).feats[p.i]?.properties.id) : gsid(p));
  const RND = $('rvrandom');
  RND.checked = (() => { try { return localStorage.getItem('tce-random') === '1'; } catch (e) { return false; } })();
  RND.addEventListener('change', () => { try { localStorage.setItem('tce-random', RND.checked ? '1' : '0'); } catch (e) { /* */ } ahead = null; showPos(); });
  // a step from history (→ after ←) or a new one; clicking on the map also adds to the history
  function visit(p, opt) {
    Q = Q.slice(0, qi + 1); Q.push(p); qi = Q.length - 1; ahead = null;
    open(p, opt);
  }
  function setLabel() {
    const t = F.sets.map(k => (SETS.find(x => x.key === k) || {}).title).filter(Boolean);
    return t.length === 1 ? t[0] : 'sites in the ticked sets';
  }
  function posText() {
    if (listMode()) {
      if (!cur || !isSite(cur)) return '';
      const L = siteList(), at = L.findIndex(x => same(x, cur));
      return at < 0 ? '' : `${at + 1} of ${L.length} ${setLabel()}`;
    }
    return `→ ${RND.checked ? 'a random one' : 'the closest not seen yet'}`;
  }
  function showPos() {
    const el = $('rvpos'); if (el) el.textContent = posText();
    $('rvprev').disabled = !listMode() && qi <= 0;
    $('rndrow').hidden = listMode();
  }
  async function loadIndex() {
    if (index) return index;
    const j = await fetch(G.index).then(r => r.json());
    const ci = Object.fromEntries(j.cols.map((c, i) => [c, i]));
    index = j.rows.map(r => ({b: r[ci.b], o: r[ci.o], d: r[ci.d], k: r[ci.k], s: r[ci.s], t: r[ci.t], a: r[ci.a], dc: r[ci.dc], p: r[ci.p],
      lon: ci.x != null ? r[ci.x] / 1e4 : null, lat: ci.y != null ? r[ci.y] / 1e4 : null}));
    return index;
  }
  // the next one from where we are (the open item, else the middle of the map): closest not seen, or random
  async function nextOne() {
    const here = info && Number.isFinite(info.lon) && Number.isFinite(info.lat) ? [info.lon, info.lat] : map.getCenter().toArray();
    const kx = Math.cos(here[1] * Math.PI / 180), d2 = (lon, lat) => ((lon - here[0]) * kx) ** 2 + (lat - here[1]) ** 2;
    const rnd = RND.checked;
    let best = null, bd = Infinity, any = null, pool = 0;
    const consider = (p, lon, lat) => {
      if (same(p, cur) || wasSeen(p)) return;
      pool++; if (Math.random() * pool < 1) any = p;   // one picked evenly from all that pass
      if (rnd || !Number.isFinite(lon) || !Number.isFinite(lat)) return;
      const d = d2(lon, lat); if (d < bd) { bd = d; best = p; }
    };
    for (const p of siteList()) { const q = LOADED[p.set].feats[p.i].properties; consider(p, q.lon, q.lat); }
    if (groupsOn() && G.index) for (const g of await loadIndex()) if (passes(g)) consider(g, g.lon, g.lat);
    return rnd ? any : best || any;                  // nothing placed (an index without positions): a random one
  }
  async function step(k) {
    saveNote();
    if (listMode()) {                                // round the list of sites
      await Promise.all(F.sets.map(loadSet));
      const L = siteList(); if (!L.length) return;
      const at = cur ? L.findIndex(x => same(x, cur)) : -1;
      const n = at < 0 ? (k > 0 ? 0 : L.length - 1) : (at + k + L.length) % L.length;
      visit(L[n], {fly: true}); return;
    }
    if (k < 0) { if (qi > 0) { qi--; showPos(); open(Q[qi], {fly: true}); } return; }
    if (qi + 1 < Q.length) { qi++; showPos(); open(Q[qi], {fly: true}); return; }
    $('rvpos').textContent = RND.checked ? 'picking one at random…' : 'finding the closest…';
    const nx = ahead && same(ahead.from, cur) && !wasSeen(ahead.p) && (isSite(ahead.p) ? F.sets.includes(ahead.p.set) : passes(ahead.p))
      ? ahead.p : await nextOne();
    if (!nx) { $('rvpos').textContent = 'Nothing left that the filters show'; return; }
    if (!cur) Q = [], qi = -1;
    visit(nx, {fly: true});
  }
  document.addEventListener('keydown', e => {
    if (drawing) {
      if (e.key === 'Escape') { e.preventDefault(); stopDraw(); if (!cur || cur.kind !== 'd') showDrawn(null); else showDrawn(cur.ring); }
      else if (e.key === 'Enter') { e.preventDefault(); finishDraw(); }
      else if (e.key === 'Backspace' && drawing.length) { e.preventDefault(); drawing.pop(); drawPreview(); }
      return;
    }
    if (!lb.hidden) {
      if (e.key === 'Escape') lb.hidden = true; else if (e.key === 'ArrowRight') lbStep(1); else if (e.key === 'ArrowLeft') lbStep(-1);
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); step(1); return; }
    const inText = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' ||
      (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox');   // a ticked filter box keeps focus
    if (inText) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === 'Escape' && !rv.hidden) { showRv(false); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  FB.on(() => {
    if (!cur || noteDirty || document.activeElement === $('fbnote')) return;
    const form = $('fbform');
    if (form && info) { form.outerHTML = fbForm(FB.get(fbSet(cur), fbSid(cur)) || {}, fbMapped(cur)); wireForm(); }
  });

  // ---------------------------------------------------------------- about
  function about() {
    const c = G.confidence || {};
    const cal = (c.calibration || []).map(b => `${b.bin.replace(/[(\]]/g, '').replace(', ', '–')}: ${Math.round(b.confirmed * 100)}% confirmed (${b.n})`).join('; ');
    const counts = `${G.n ? `${G.n.toLocaleString()} groups are mapped` : ''}${G.nBig ? `, ${G.nBig.toLocaleString()} of them ${BIG} ha or more` : ''}`;
    $('aboutbody').innerHTML = `<h2 id="abouth">About this map</h2>
      ${PAPER ? `<p><b>Groups.</b> The rule is that of the national farm tree categories dataset (Bradley, 2026), on the
      2017-${LASTY} national Sentinel-2 U-Net maps of cropping and modified-pasture land. Each 10 m cell's yearly tree confidence was smoothed with a three-year running median. A gain
      cell has no trees in every year before the change and trees in every year after it, with at least 3 years on each side.
      Gain cells count in groups of at least 10 touching cells whose mean confidence was 30 or less before the change and 70
      or more after it. Groups were dropped where the average confidence of all other farmland within 5 km also rose by 15
      or more, to leave out greening across whole landscapes. A loss is the reverse. ${counts}.</p>
      <p><b>Colour</b> is the change in mapped cover from 2017-19 to ${AFTER}. The rule itself works on tree confidence, so
      some groups are pale.</p>` : `<p><b>Groups.</b> Each outline is a group of canopy cells tracked through the 2017-${LASTY} national Sentinel-2 cover maps
      (Justin Borevitz's multi-year outlines). A group is mapped as a gain when its trajectory reads as new planting, and as
      a loss when it reads as clearing or dieback (shown together as loss). ${counts}.</p>`}
      <p><b>Type</b> is the TERN shelter category of most of the group's tree cells (loss groups in 2017, gain groups in 2025);
      a group is riparian or roadside when 30% or more of its tree cells are. Gain groups with no trees in the 2025 categories
      take the planting site's position from the 2017 opportunity layer.</p>
      <p><b>Confidence</b> is the chance that repeat airborne lidar would confirm the change (lidar cover moving 20 % or more in
      the mapped direction), from a logistic model of cover change, area and direction fitted on ${c.n || '–'} mapped groups at
      ${c.sites || '–'} repeat-lidar sites${PAPER ? '' : ' and in the ACT'} (area under the ROC curve ${c.auc_site_cv || '–'} with whole sites held out).
      Calibration: ${esc(cal)}.</p>
      <p><b>Imagery.</b> Captures are read live from Esri World Imagery Wayback (${esc(IMG.ESRI_CREDIT)}) and, in the ACT, from the
      ACT Government's aerial imagery (ACTmapi). Captures that look cloudy or empty are folded away. Each picture carries its
      source and date.</p>
      <p><b>Feedback</b> on any group is welcome: the verdict buttons and comment box save it as you go${FB.state().status === 'public' ? ' and send it to the project' : ''}.
      Questions: <a href="mailto:${esc(CONTACT)}">${esc(CONTACT)}</a>.</p>
      <button type="button" id="aboutclose">Close</button>`;
    $('about').hidden = false;
    $('aboutclose').addEventListener('click', () => { $('about').hidden = true; });
  }
  $('aboutlink').addEventListener('click', e => { e.preventDefault(); about(); });
  $('about').addEventListener('click', e => { if (e.target.id === 'about') $('about').hidden = true; });

  // ---------------------------------------------------------------- start
  function fromHash() {
    const md = location.hash.match(/^#d=(.+)$/);
    if (md) {
      const id = decodeURIComponent(md[1]), ring = decode(id);
      if (ring.length < 3) return false;
      open({kind: 'd', ring, id}, {fly: true});
      return true;
    }
    const ms = location.hash.match(/^#s=([^/]+)\/(.+)$/);
    if (ms) {
      const key = decodeURIComponent(ms[1]), id = decodeURIComponent(ms[2]);
      if (!SETS.some(x => x.key === key)) return false;
      loadSet(key).then(S => {
        const i = S ? S.feats.findIndex(f => String(f.properties.id) === id) : -1;
        if (i >= 0) open({kind: 's', set: key, i}, {fly: true}); else intro();
      });
      return true;
    }
    const m = location.hash.match(/^#g=([^:]+):(\d+)\/([-\d.,]+)/);
    if (!m) return false;
    const b = BLOCKS.indexOf(m[1]), v = m[3].split(',').map(Number);
    if (b < 0 && G.legacy) { oldLink(m[1], +m[2], v); return true; }
    if (b < 0 || v.length < 7) return false;
    if (!F.dirs.includes(v[0])) { F.dirs.push(v[0]); showChecklist(); applyFilter(); }
    open({b, o: +m[2], d: v[0], k: v[1], s: v[2], t: v[3], a: v[4], dc: v[5], p: v[6]}, {fly: true});
    return true;
  }
  // an old link (#g=<block>:<id>/...) to a group of the map's earlier outlines: the group of this map of the same
  // direction that overlaps it most (legacy_links.py), or else its place on the map
  async function oldLink(block, o, v) {
    let L = null;
    try { const r = await fetch(`${G.legacy}/${encodeURIComponent(block)}.json`); L = r.ok ? await r.json() : null; } catch (e) { /* */ }
    const e = L && L[o];
    if (e && e.length >= 9) {
      const p = {b: e[0], o: e[1], d: e[2], k: e[3], s: e[4], t: e[5], a: e[6], dc: e[7], p: e[8]};
      if (!F.dirs.includes(p.d)) { F.dirs.push(p.d); showChecklist(); applyFilter(); }
      open(p, {fly: true});
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
    intro();
    if (e && e.length === 2) { map.jumpTo({center: e, zoom: 15}); oldMark = new maplibregl.Marker({color: '#ffd400'}).setLngLat(e).addTo(map); }
    side.insertAdjacentHTML('afterbegin', `<p class="muted">This link was to a ${v[0] > 0 ? 'gain' : 'loss'} group of the map's
      earlier outlines. ${e ? `No ${v[0] > 0 ? 'gain' : 'loss'} group of ${BIG} ha or more overlaps it now, so the map shows its place.` : 'That group is not on this map.'}</p>`);
  }
  initHeader('explore');
  const ready = loadSets().then(() => { buildFilters(); legend(); if (F.sets.length) showSets(F.sets, false); });
  mapLoaded.then(() => ready).then(() => { applyFilter(); if (!fromHash()) intro(); });
  FB.connect();
}
