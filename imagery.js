// High-resolution imagery at one place, drawn in the browser (explore.html): every distinct Esri World Imagery
// Wayback capture, and in the ACT the ACT Government aerial captures. Each capture is drawn on a canvas around the
// group's outline, with the source and capture date burnt into the corner so a screenshot keeps its credit.
//
// Wayback: the release tile maps give the release where the tile at a point last changed (the same walk as
// analysis/tree_change/wb_fetch.py), and each version's metadata service gives its capture date.
'use strict';
const IMG = (() => {
  const CFG_URL = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
  const WB = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery';
  const ESRI_CREDIT = 'Esri, Vantor, Earthstar Geographics, and the GIS User Community';
  const ACT_EXPORT = 'https://data4.actmapi.act.gov.au/arcgis/rest/services/ACT_IMAGERY_MGA2020';
  const ACT_TILES = 'https://tiles.arcgis.com/tiles/E5n4f1VY84i0xSjy/arcgis/rest/services';
  // ACT Government (ACTmapi) captures; "full" covers the whole Territory, "urban" the towns only
  const ACT_EX = ['2012_04_full_100mm', '2014_04_urban_100mm', '2015_03_urban_200mm', '2016_03_urban_100mm',
    '2017_05_full_100mm', '2018_03_urban_100mm', '2019_02_urban_50mm', '2019_06_urban_50mm', '2019_10_full_50mm',
    '2020_01_urban_50mm', '2020_04_full_100mm', '2020_06_urban_75mm', '2020_11_urban_75mm', '2021_02_full_75mm',
    '2021_04_urban_100mm', '2021_12_full_75mm', '2022_02_urban_75mm', '2022_07_urban_75mm', '2022_12_urban_75mm',
    '2023_05_urban_75mm', '2023_09_urban_75mm'];
  const ACT_TI = ['2023_11_full_75mm', '2024_02_urban_75mm', '2024_09_urban_75mm', '2024_11_full_75mm',
    '2025_03_urban_75mm', '2025_05_urban_75mm', 'ACT_Aerial_Imagery_202508', 'ACT_Aerial_Imagery_202512',
    'ACT_Aerial_Imagery_202603', '2026_05_urban_75mm'];
  const R = 6378137, CIRC = 2 * Math.PI * R;
  const IMG_DEBUG = {sig: false};                    // tests: also the signature of the middle 70 %

  async function getJSON(url, tries = 3, ms = 10000) {
    for (let k = 0; k < tries; k++) {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms);   // a hung request must not stall the walk
      try { const r = await fetch(url, {signal: ac.signal}); if (r.ok) return await r.json(); if (r.status === 404) return null; } catch (e) { /* retry */ }
      finally { clearTimeout(tm); }
      await new Promise(res => setTimeout(res, 600 * (k + 1)));
    }
    return null;
  }
  const memo = new Map();
  const once = (k, f) => { if (!memo.has(k)) memo.set(k, f().catch(e => { memo.delete(k); throw e; })); return memo.get(k); };

  // ------------------------------------------------------------------ projections
  function merc(lon, lat) {
    const y = Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) * R;
    return [lon * Math.PI / 180 * R, y];
  }
  function utm(lon, lat, zone) {           // GRS80 transverse Mercator (Krüger series), MGA zone (GDA2020 ~ WGS84 here)
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, lon0 = (zone * 6 - 183) * Math.PI / 180;
    const n = f / (2 - f), e = Math.sqrt(f * (2 - f)), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
    const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
    const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180 - lon0;
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
    const xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let x = eta, y = xi;
    for (let j = 1; j <= 3; j++) { x += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); y += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
    return [500000 + k0 * A * x, 10000000 + k0 * A * y];
  }
  const PROJ = {3857: merc, 102100: merc, 7855: (lo, la) => utm(lo, la, 55), 28355: (lo, la) => utm(lo, la, 55)};

  // ------------------------------------------------------------------ Wayback
  function releases() {
    return once('wbcfg', async () => {
      const c = await getJSON(CFG_URL);
      if (!c) throw new Error('Wayback list unavailable');
      return Object.entries(c).map(([k, v]) => ({num: +k, date: v.itemTitle.slice(-11, -1), meta: v.metadataLayerUrl}))
        .sort((a, b) => a.date < b.date ? -1 : 1);
    });
  }
  function tileXY(lon, lat, z) {
    const n = 2 ** z, s = Math.sin(lat * Math.PI / 180);
    return [Math.floor((lon + 180) / 360 * n), Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n)];
  }
  // Esri's metadata service answers one lookup in 0.3-3.5 s but queues many sent at once (11 together took 22 s),
  // so capture-date lookups go out a few at a time, in the order the page asks for them
  let idRunning = 0; const idQueue = [];
  function idSlot() { return new Promise(res => { if (idRunning < 3) { idRunning++; res(); } else idQueue.push(res); }); }
  function idDone() { const n = idQueue.shift(); if (n) n(); else idRunning--; }
  async function identify(lon, lat, r) {
    await idSlot();
    try { return await identifyNow(lon, lat, r); } finally { idDone(); }
  }
  async function identifyNow(lon, lat, r) {
    const q = `${r.meta}/identify?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=0` +
      `&mapExtent=${lon - .01},${lat - .01},${lon + .01},${lat + .01}&imageDisplay=600,600,96&returnGeometry=false&f=json`;
    const j = await getJSON(q, 2, 40000);               // the metadata service can take 10-20 s to answer
    const a = j && j.results && j.results[0] ? j.results[0].attributes : {};
    const sd = String(a.SRC_DATE || '');
    return {date: sd.length === 8 ? `${sd.slice(0, 4)}-${sd.slice(4, 6)}-${sd.slice(6, 8)}` : null,
      res: a.SRC_RES ? +a.SRC_RES : null, desc: a.NICE_DESC || a.SRC_DESC || ''};
  }
  // distinct imagery versions at a point, oldest first, with capture dates
  function wayback(lon, lat, progress) {
    return once(`wb:${lon.toFixed(5)},${lat.toFixed(5)}`, async () => {
      const rel = await releases(), z = 17, [x, y] = tileXY(lon, lat, z), out = [];
      let i = rel.length - 1;
      while (i >= 0) {
        const d = await getJSON(`${WB}/MapServer/tilemap/${rel[i].num}/${z}/${y}/${x}`);
        if (!d || !d.data || !d.data[0]) break;
        const sel = d.select && d.select.length ? d.select[0] : rel[i].num;
        const j = rel.findIndex(r => r.num === sel);
        if (j < 0) break;
        out.push(rel[j]);
        if (progress) progress(`found ${out.length} so far, back to ${rel[j].date.slice(0, 7)}…`);
        i = j - 1;
      }
      // the pictures can be drawn now; each capture date (the slow part) is looked up when whenDated is first asked for,
      // so the page asks in the order it wants them and skips versions it has already found to be repeats
      const caps = out.map(r => {
        const c = {src: 'esri', key: 'wb' + r.num, release: r.num, date: r.date, dated: false, res: null, desc: '',
          label: 'Esri World Imagery Wayback', credit: 'Esri Wayback', tiles: `${WB}/WMTS/1.0.0/default028mm/MapServer/tile/${r.num}/{z}/{y}/{x}`,
          note: `release ${r.date}; capture date loading`};
        let wd = null;
        Object.defineProperty(c, 'whenDated', {enumerable: false, get: () => wd || (wd = identify(lon, lat, r).catch(() => ({})).then(m => {
          if (m.date) Object.assign(c, {date: m.date, dated: true, res: m.res, desc: m.desc, note: `release ${r.date}`});
          else c.note = `release ${r.date} (capture date not given)`;
          return c;
        }))});
        return c;
      });
      return caps.reverse();
    });
  }
  // the same captures from a list worked out ahead of time (wb_footprints.py): [[release, 'YYYY-MM-DD'], ...] with
  // the first sampled release that shows each capture, so no tile-map walk and no date lookups are needed
  function fromList(list) {
    return list.map(([num, date]) => ({src: 'esri', key: 'wb' + num, release: num, date, dated: true, res: null, desc: '',
      label: 'Esri World Imagery Wayback', credit: 'Esri Wayback', tiles: `${WB}/WMTS/1.0.0/default028mm/MapServer/tile/${num}/{z}/{y}/{x}`,
      note: `Wayback release ${num}; capture date from Esri's imagery footprints`}));
  }

  // ------------------------------------------------------------------ ACT Government
  const inACT = (lon, lat) => lon > 148.75 && lon < 149.41 && lat > -35.93 && lat < -35.11;
  const actDate = n => { const m = n.match(/(\d{4})_?(\d{2})/); return m ? `${m[1]}-${m[2]}` : n; };
  function act(lon, lat) {
    if (!inACT(lon, lat)) return [];
    const ex = ACT_EX.map(n => ({src: 'act', key: 'act' + n, date: actDate(n), kind: 'export', name: n, urban: n.includes('urban'),
      url: `${ACT_EXPORT}/${n}/ImageServer`, label: 'ACT Government aerial imagery', credit: 'ACT Government',
      note: n.includes('urban') ? 'urban capture (towns only)' : 'whole-Territory capture'}));
    const ti = ACT_TI.map(n => ({src: 'act', key: 'act' + n, date: actDate(n), kind: 'tiles', name: n, urban: n.includes('urban'),
      url: `${ACT_TILES}/${n}/MapServer`, label: 'ACT Government aerial imagery', credit: 'ACT Government',
      note: n.includes('urban') ? 'urban capture (towns only)' : 'whole-Territory capture'}));
    return ex.concat(ti);
  }
  const tileInfo = url => once('ti:' + url, async () => {
    const j = await getJSON(url + '?f=json');
    if (!j || !j.tileInfo) throw new Error('no tile info');
    return {wkid: j.spatialReference.latestWkid || j.spatialReference.wkid, ti: j.tileInfo};
  });

  // ------------------------------------------------------------------ drawing
  function loadImg(url) {
    return new Promise(res => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = url;
    });
  }
  // square view around the outline in a projected system: [x0, y0, x1, y1]
  function viewBox(rings, proj, minHalf = 60) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rings) for (const [lo, la] of r) {
      const [x, y] = proj(lo, la);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, h = Math.max(minHalf, Math.max(x1 - x0, y1 - y0) * 0.68);
    return [cx - h, cy - h, cx + h, cy + h];
  }
  function stamp(ctx, W, H, text, sub) {
    ctx.font = `600 ${Math.max(11, W / 26)}px "Source Sans 3", system-ui, sans-serif`;
    const pad = 4, h = Math.max(15, W / 19);
    const w1 = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,.62)';
    ctx.fillRect(0, H - h - pad, w1 + 2 * pad + 2, h + pad);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pad + 1, H - h / 2 - pad / 2);
    if (sub) {
      ctx.font = `${Math.max(9, W / 34)}px "Source Sans 3", system-ui, sans-serif`;
      const w2 = ctx.measureText(sub).width;
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(W - w2 - 2 * pad, 0, w2 + 2 * pad, Math.max(13, W / 24));
      ctx.fillStyle = '#eee';
      ctx.fillText(sub, W - w2 - pad, Math.max(13, W / 24) / 2);
    }
  }
  // the outline, yellow unless a colour is given; thin (a width in pixels) for the small mapped cover and height squares
  function outline(ctx, rings, proj, box, W, H, thin, color) {
    const sx = W / (box[2] - box[0]), sy = H / (box[3] - box[1]);
    ctx.beginPath();
    for (const r of rings) r.forEach(([lo, la], i) => {
      const [x, y] = proj(lo, la), px = (x - box[0]) * sx, py = (box[3] - y) * sy;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    });
    ctx.lineWidth = thin || Math.max(1.5, W / 220);
    ctx.strokeStyle = color || '#ffd400';
    ctx.stroke();
  }
  // share of bright grey-white pixels (cloud, haze) and whether the picture is empty or uniform
  function score(ctx, W, H) {
    let d;
    try { d = ctx.getImageData(0, 0, W, H).data; } catch (e) { return {cloud: null, blank: false}; }
    let n = 0, bright = 0, clear = 0, s = 0, s2 = 0;
    for (let i = 0; i < d.length; i += 16) {
      const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
      n++;
      if (a < 20) { clear++; continue; }
      const mn = Math.min(r, g, b), mx = Math.max(r, g, b), l = (r + g + b) / 3;
      if (mn > 195 && mx - mn < 30) bright++;
      s += l; s2 += l * l;
    }
    const m = n - clear, sd = m ? Math.sqrt(Math.max(0, s2 / m - (s / m) ** 2)) : 0;
    return {cloud: m ? bright / m : 1, blank: clear > 0.5 * n || sd < 4 || (m && bright / m > 0.97)};
  }
  async function drawWebTiles(ctx, W, H, tpl, box, maxZ = 19) {
    const mpp = (box[2] - box[0]) / W;
    let z = Math.min(maxZ, Math.max(10, Math.ceil(Math.log2(CIRC / 256 / mpp))));
    for (let tryz = 0; tryz < 3; tryz++, z--) {
      const n = 2 ** z, ts = CIRC / n;
      const tx0 = Math.floor((box[0] + CIRC / 2) / ts), tx1 = Math.floor((box[2] + CIRC / 2) / ts);
      const ty0 = Math.floor((CIRC / 2 - box[3]) / ts), ty1 = Math.floor((CIRC / 2 - box[1]) / ts);
      const jobs = [];
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++)
        jobs.push(loadImg(tpl.replace('{z}', z).replace('{y}', ty).replace('{x}', tx)).then(im => ({im, tx, ty})));
      const T = await Promise.all(jobs);
      if (T.some(t => !t.im)) continue;               // newest releases can lack the finest zoom: one level up
      const sx = W / (box[2] - box[0]);
      for (const {im, tx, ty} of T) {
        const x = (tx * ts - CIRC / 2 - box[0]) * sx, y = (box[3] - (CIRC / 2 - ty * ts)) * sx;
        ctx.drawImage(im, x, y, ts * sx + 0.5, ts * sx + 0.5);
      }
      return z;
    }
    return null;
  }
  async function drawArcTiles(ctx, W, H, cap, rings) {
    const {wkid, ti} = await tileInfo(cap.url);
    const proj = PROJ[wkid];
    if (!proj) return {ok: false};
    const box = viewBox(rings, proj);
    const need = (box[2] - box[0]) / W;
    const lods = ti.lods.slice().sort((a, b) => b.resolution - a.resolution);
    let lod = lods.find(l => l.resolution <= need) || lods[lods.length - 1];
    const tw = ti.cols * lod.resolution, th = ti.rows * lod.resolution, ox = ti.origin.x, oy = ti.origin.y;
    const c0 = Math.floor((box[0] - ox) / tw), c1 = Math.floor((box[2] - ox) / tw);
    const r0 = Math.floor((oy - box[3]) / th), r1 = Math.floor((oy - box[1]) / th);
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > 36) return {ok: false};
    const jobs = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++)
      jobs.push(loadImg(`${cap.url}/tile/${lod.level}/${r}/${c}`).then(im => ({im, r, c})));
    const T = await Promise.all(jobs);
    const sx = W / (box[2] - box[0]);
    let any = false;
    for (const {im, r, c} of T) {
      if (!im) continue;
      any = true;
      ctx.drawImage(im, (ox + c * tw - box[0]) * sx, (box[3] - (oy - r * th)) * sx, tw * sx + 0.5, th * sx + 0.5);
    }
    return {ok: any, proj, box};
  }
  // draw one capture; returns {ok, cloud, blank}
  // a small grey copy (24 x 24) of the middle of a picture (frac of its width: about 150 m around the point whose capture
  // date Esri gives, so a big site's other captures at its edges do not count), taken before the outline and date go on,
  // scaled to mean 0 and spread 1: two Wayback versions that show the same capture here give nearly the same signature,
  // even after a change of colour balance
  function signature(ctx, S, frac) {
    const n = 24, w = Math.max(n, Math.round(S * frac)), x0 = Math.round((S - w) / 2);
    let d; try { d = ctx.getImageData(x0, x0, w, w).data; } catch (e) { return null; }
    const out = new Float32Array(n * n), cnt = new Float32Array(n * n);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, k = Math.floor(y * n / w) * n + Math.floor(x * n / w);
      out[k] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; cnt[k]++;
    }
    let m = 0; for (let k = 0; k < n * n; k++) { out[k] /= cnt[k] || 1; m += out[k]; }
    m /= n * n;
    let v = 0; for (let k = 0; k < n * n; k++) v += (out[k] - m) ** 2;
    const sd = Math.sqrt(v / (n * n)) || 1;
    for (let k = 0; k < n * n; k++) out[k] = (out[k] - m) / sd;
    return out;
  }
  // how different two signatures are: 0 the same, about 1.1 for unrelated pictures
  function sigDiff(a, b) {
    if (!a || !b) return Infinity;
    let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]);
    return s / a.length;
  }
  async function draw(canvas, cap, rings, cssSize) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), S = Math.round((cssSize || canvas.clientWidth || 240) * dpr);
    canvas.width = S; canvas.height = S;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#2b2f2b'; ctx.fillRect(0, 0, S, S);
    let ok = false, proj = merc, box = viewBox(rings, merc), zoom = null;
    if (cap.src === 'esri') { zoom = await drawWebTiles(ctx, S, S, cap.tiles, box); ok = zoom != null; }
    else if (cap.kind === 'export') {
      const url = `${cap.url}/exportImage?bbox=${box.map(v => v.toFixed(1)).join(',')}&bboxSR=3857&imageSR=3857&size=${S},${S}&format=png&transparent=true&f=image`;
      const im = await loadImg(url);
      if (im) { ctx.clearRect(0, 0, S, S); ctx.drawImage(im, 0, 0, S, S); ok = true; }
    } else {
      ctx.clearRect(0, 0, S, S);
      try { const r = await drawArcTiles(ctx, S, S, cap, rings); ok = r.ok; if (r.proj) { proj = r.proj; box = r.box; } } catch (e) { ok = false; }
    }
    const sc = ok ? score(ctx, S, S) : {cloud: null, blank: true};
    const frac = Math.min(0.7, Math.max(0.15, 150 / (box[2] - box[0])));
    const sig = ok ? signature(ctx, S, frac) : null, sig70 = ok && IMG_DEBUG.sig ? signature(ctx, S, 0.7) : null;
    if (!ok || sc.blank) { ctx.fillStyle = '#2b2f2b'; ctx.fillRect(0, 0, S, S); }
    outline(ctx, rings, proj, box, S, S);
    stamp(ctx, S, S, (cap.dated === false ? 'release ' : '') + cap.date, cap.src === 'esri' ? '© Esri Wayback' : '© ACT Government');
    return {ok: ok && !sc.blank, cloud: sc.cloud, blank: sc.blank, zoom, metres: (box[2] - box[0]), sig, sig70};
  }
  // MapLibre raster source for a capture (main map), or null when it can only be drawn here
  function mapSource(cap) {
    if (cap.src === 'esri') return {tiles: [cap.tiles], attribution: ESRI_CREDIT, maxzoom: 19};
    if (cap.kind === 'export') return {tiles: [`${cap.url}/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png&transparent=true&f=image`],
      attribution: 'ACT Government (ACTmapi) aerial imagery', maxzoom: 21};
    return null;
  }
  // the Web Mercator square the Esri pictures of these outlines are drawn in, and the outline drawn into another picture
  // of that square (the mapped cover strip in explore.js)
  const mercBox = rings => viewBox(rings, merc);
  const outlineMerc = (ctx, rings, box, W, H, thin, color) => outline(ctx, rings, merc, box, W, H, thin, color);
  return {wayback, fromList, act, draw, mapSource, inACT, ESRI_CREDIT, sigDiff, mercBox, outlineMerc, debug: IMG_DEBUG,
    latestTiles: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'};
})();
