/* soloabletable — a light, local map + grid + token board for solo play. No build step, no server. */
'use strict';
(() => {
  // ------------------------------------------------------------------ helpers
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const round2 = (n) => Math.round(n * 100) / 100;
  const mod = (a, b) => ((a % b) + b) % b;
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
  const HEX = /^#[0-9a-f]{6}$/i;
  // what scene and encounter files are marked with; files saved before the rename say 'battle-map'
  const APP_ID = 'soloabletable';
  const APP_IDS = [APP_ID, 'battle-map'];

  // pdf.js v3 (UMD build) works from file:// when the worker script is loaded in-page.
  const PDFJS_SOURCES = ['lib/', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/'];

  const SWATCHES = ['#3b82f6', '#22c55e', '#a855f7', '#14b8a6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#8b5a2b', '#64748b', '#f5f5f4', '#1f2937'];
  const SIZES = [
    { v: 0.5, label: '½ square (Tiny)' },
    { v: 1, label: '1×1 (Medium)' },
    { v: 2, label: '2×2 (Large)' },
    { v: 3, label: '3×3 (Huge)' },
    { v: 4, label: '4×4 (Gargantuan)' },
  ];
  const DEFAULT_GRID = { show: true, size: 70, offX: 0, offY: 0, color: '#000000', opacity: 0.45, width: 1, snap: true, feet: 5, diag: 'equal' };

  // Area-of-effect template shapes. Sizes are in feet (or squares when feet per square is 0).
  const TPL_KINDS = {
    circle: { label: 'Circle', icon: '<circle cx="8" cy="8" r="6.2"/>' },
    rect: { label: 'Rect', icon: '<rect x="2" y="2" width="12" height="12" rx="1"/>' },
    line: { label: 'Line', icon: '<rect x="1" y="5.8" width="14" height="4.4" rx="1"/>' },
    cone: { label: 'Cone', icon: '<path d="M1.5 8 14.5 1.5v13Z"/>' },
    ring: { label: 'Ring', icon: '<path fill-rule="evenodd" d="M8 1.6a6.4 6.4 0 1 0 0 12.8A6.4 6.4 0 1 0 8 1.6Zm0 3.3a3.1 3.1 0 1 1 0 6.2 3.1 3.1 0 1 1 0-6.2Z"/>' },
  };
  const TPL_PRESETS = [
    { name: 'Fireball', kind: 'circle', r: 20, color: '#f97316' },
    { name: 'Shatter', kind: 'circle', r: 10, color: '#a855f7' },
    { name: 'Spirit Guardians', kind: 'circle', r: 15, color: '#eab308' },
    { name: 'Burning Hands', kind: 'cone', l: 15, color: '#ef4444' },
    { name: 'Cone of Cold', kind: 'cone', l: 60, color: '#38bdf8' },
    { name: 'Lightning Bolt', kind: 'line', l: 100, w: 5, color: '#eab308' },
    { name: 'Wall of Fire', kind: 'line', l: 60, w: 1, color: '#f97316' },
    { name: 'Blade Barrier', kind: 'line', l: 100, w: 5, color: '#94a3b8' },
    { name: 'Blade Barrier (ring)', kind: 'ring', r: 30, t: 5, color: '#94a3b8' },
    { name: 'Thunderwave', kind: 'rect', l: 15, w: 15, color: '#3b82f6' },
    { name: 'Grease', kind: 'rect', l: 10, w: 10, color: '#8b5a2b' },
    { name: 'Web', kind: 'rect', l: 20, w: 20, color: '#d6d3d1' },
  ];
  const HIT_RULES = ['touch', 'half', 'center'];

  // Labels (conditions, buffs…) live in one library; tokens only hold label ids, so renaming
  // or recolouring a label in the sidebar updates every token that has it.
  const COMMON_LABELS = [
    ['Blinded', '#475569'], ['Charmed', '#ec4899'], ['Deafened', '#94a3b8'], ['Frightened', '#a855f7'],
    ['Grappled', '#d97706'], ['Incapacitated', '#6b7280'], ['Invisible', '#e2e8f0'], ['Paralyzed', '#facc15'],
    ['Petrified', '#a8a29e'], ['Poisoned', '#22c55e'], ['Prone', '#f97316'], ['Restrained', '#92400e'],
    ['Stunned', '#06b6d4'], ['Unconscious', '#111827'], ['Exhaustion', '#7f1d1d'],
    ['Concentrating', '#3b82f6'], ['Blessed', '#fde68a'], ['Hasted', '#14b8a6'], ['Bloodied', '#dc2626'],
  ];
  const LABEL_CYCLE = ['#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ec4899', '#14b8a6', '#eab308', '#ef4444', '#64748b', '#8b5a2b'];

  // Sticky notes: paper colours, and size limits (in px at 100% zoom)
  const NOTE_COLORS = [['Yellow', '#fef08a'], ['Orange', '#fed7aa'], ['Pink', '#fbcfe8'], ['Purple', '#ddd6fe'], ['Blue', '#bfdbfe'], ['Green', '#bbf7d0'], ['Gray', '#e5e7eb']];
  const NOTE_MIN_W = 120, NOTE_MIN_H = 70, NOTE_MAX = 640;

  // ------------------------------------------------------------------ state
  // Token and template positions are stored in grid squares relative to the grid origin,
  // so re-calibrating the grid keeps them sitting in "their" squares.
  const S = {
    map: null,               // { name, blob, url, width, height, pdfBlob, page, pageCount }
    grid: { ...DEFAULT_GRID },
    tokens: [],              // { id, name, color, size, img, x, y, labels: [labelId], bubble?: { kind: 'speech'|'thought', text } }
    templates: [],           // { id, kind, name, color, x, y, angle, r, t, l, w }
    labels: [],              // label library: { id, name, color }
    notes: [],               // sticky notes: { id, text, color, x, y, w, h, pinned }
                             //   on the map: x/y in grid squares; pinned: x/y in screen px from the viewport's corner
    hitRule: 'touch',        // when a token counts as inside a template
    images: {},              // imgId -> data URL (kept out of tokens so undo snapshots stay small)
    view: { x: 0, y: 0, z: 1 },
    showNames: false,        // name tags show on hover/selection unless turned on
    showLabels: true,        // label pills under tokens (otherwise on hover/selection)
    showNotes: true,
  };
  let selectedId = null;     // selected token
  let selectedTplId = null;  // selected template (only one of the two is ever set)
  let selectedLblId = null;  // label being edited in the sidebar
  let lblDrag = null;        // a label being dragged from the sidebar
  let lblNewColor = LABEL_CYCLE[0];
  let rec = null;            // encounter being recorded
  let lastRec = null;        // the most recent finished recording (save it again / watch it)
  let rp = null;             // replay being watched (read-only mode)
  let noteColor = NOTE_COLORS[0][1];  // colour for the next new note
  let noteDrag = null;                // a note being moved or resized
  let drag = null;
  let calibrating = false;
  let placing = null;        // template spec waiting for a click on the map
  let preview = null;        // ghost of the template being placed, follows the cursor
  let spaceDown = false;
  let addColor = '#ef4444';
  let addImg = null;         // data URL for the next token(s)
  let tplKind = 'circle', tplColor = '#f97316', tplAngle = 0;

  // ------------------------------------------------------------------ elements
  const viewport = $('viewport'), world = $('world'), mapImg = $('mapImg');
  const gridSvg = $('gridSvg'), gridPath = $('gridPath');
  const guideSvg = $('guideSvg'), moveLine = $('moveLine');
  const tokenLayer = $('tokenLayer');
  const tplSvg = $('tplSvg'), tplTopSvg = $('tplTopSvg');
  const originGhost = $('originGhost'), snapGhost = $('snapGhost'), moveLabel = $('moveLabel'), calibRect = $('calibRect');
  const toastEl = $('toast'), dropOverlay = $('dropOverlay');
  const editor = $('editor'), tplEditor = $('tplEditor');
  const noteLayer = $('noteLayer'), noteHud = $('noteHud'), bubbleLayer = $('bubbleLayer');

  // ------------------------------------------------------------------ storage (IndexedDB)
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      // the app's old name: keeping it means autosaved scenes from before the rename still load
      const r = indexedDB.open('battle-map', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction('kv', mode);
        const req = fn(t.objectStore('kv'));
        t.oncomplete = () => res(req.result);
        t.onerror = t.onabort = () => rej(t.error);
      });
    };
    return {
      get: (k) => tx('readonly', (s) => s.get(k)),
      set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
      // several keys in one transaction: all of them are written, or none
      setMany: (entries) => tx('readwrite', (s) => { let r = null; for (const [k, v] of Object.entries(entries)) r = s.put(v, k); return r; }),
    };
  })();

  let storageOk = true, saveTimer = 0;
  function changed() {
    if (rp) return; // watching a replay: your own scene stays as it was
    clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 500);
    recordSoon();
  }
  function storageFailed(err) {
    console.warn(err);
    if (storageOk) toast('Autosave isn’t available in this browser — use “Save scene file” to keep your work.', 6000, true);
    storageOk = false;
  }
  function usedImages() {
    const out = {};
    for (const t of S.tokens) if (t.img && S.images[t.img]) out[t.img] = S.images[t.img];
    return out;
  }
  function stateRecord() {
    return {
      v: 1, grid: S.grid, tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes, hitRule: S.hitRule,
      images: usedImages(), view: S.view, showNames: S.showNames, showLabels: S.showLabels, showNotes: S.showNotes,
    };
  }
  async function saveState() {
    clearTimeout(saveTimer);
    if (!storageOk || rp) return;
    try { await idb.set('state', stateRecord()); } catch (err) { storageFailed(err); }
  }
  async function saveMap() {
    if (!storageOk) return;
    const m = S.map;
    try {
      await idb.set('map', m ? { id: m.id, name: m.name, blob: m.blob, pdfBlob: m.pdfBlob || null, page: m.page, pageCount: m.pageCount } : null);
    } catch (err) { storageFailed(err); }
  }

  // ------------------------------------------------------------------ undo / redo (tokens + templates + labels)
  const undoStack = [], redoStack = [];
  const snapshot = () => JSON.stringify({ tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes });
  function pushHistory(snap = snapshot()) {
    if (undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  function restore(snap) {
    const d = JSON.parse(snap);
    S.tokens = d.tokens || [];
    S.templates = d.templates || [];
    if (Array.isArray(d.labels)) S.labels = d.labels;
    if (Array.isArray(d.notes)) { S.notes = d.notes; renderNotes(); renderNoteList(); }
    if (!byId(selectedId)) selectedId = null;
    if (!tplById(selectedTplId)) selectedTplId = null;
    if (!lblById(selectedLblId)) selectedLblId = null;
    renderTemplates(); renderTplList(); renderTplEditor();
    renderTokens(); changed();
  }
  function undo() {
    if (!undoStack.length) return toast('Nothing to undo');
    if (rec) rec.undos++;
    redoStack.push(snapshot()); restore(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return toast('Nothing to redo');
    undoStack.push(snapshot()); restore(redoStack.pop());
  }

  // ------------------------------------------------------------------ color + label helpers
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, f) { // f < 0 darkens, f > 0 lightens
    const t = f < 0 ? 0 : 255, p = Math.abs(f);
    const [r, g, b] = rgb(hex).map((c) => Math.round((t - c) * p + c));
    return `rgb(${r},${g},${b})`;
  }
  function inkFor(hex) {
    const [r, g, b] = rgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#15171b' : '#ffffff';
  }
  function labelFor(name) {
    const m = String(name).trim().match(/^(.*?)\s*(\d+)$/);
    const base = m ? m[1] : String(name).trim();
    const n = m ? m[2] : '';
    const words = base.split(/\s+/).filter(Boolean);
    let ini = '';
    if (words.length >= 2) ini = (words[0][0] + words[1][0]).toUpperCase();
    else if (words.length === 1) ini = n ? words[0][0].toUpperCase() : words[0][0].toUpperCase() + (words[0][1] || '').toLowerCase();
    return { label: (ini + n) || '?', num: n, base };
  }
  const labelScale = (len) => (len <= 1 ? 0.5 : len === 2 ? 0.42 : len === 3 ? 0.33 : len === 4 ? 0.26 : 0.21);
  function paintSwatchLike(el, color, imgId) {
    const img = imgId && S.images[imgId];
    el.style.setProperty('--c', color);
    el.style.setProperty('--ring', img ? color : shade(color, -0.38));
    el.style.backgroundImage = img ? `url("${img}")` : '';
  }

  // ------------------------------------------------------------------ geometry
  function toWorld(cx, cy) {
    const r = viewport.getBoundingClientRect();
    return { x: (cx - r.left - S.view.x) / S.view.z, y: (cy - r.top - S.view.y) / S.view.z };
  }
  const cellsToPx = (x, y) => ({ x: S.grid.offX + x * S.grid.size, y: S.grid.offY + y * S.grid.size });
  const pxToCells = (x, y) => ({ x: (x - S.grid.offX) / S.grid.size, y: (y - S.grid.offY) / S.grid.size });
  function snapCells(x, y, size) {
    if (size < 1) { // tiny: centre it in the square its centre is over
      const off = (1 - size) / 2;
      return { x: Math.floor(x + size / 2) + off, y: Math.floor(y + size / 2) + off };
    }
    return { x: Math.round(x), y: Math.round(y) };
  }
  function squaresBetween(dx, dy) {
    const a = Math.abs(dx), b = Math.abs(dy);
    const hi = Math.max(a, b), lo = Math.min(a, b);
    return S.grid.diag === 'alt' ? hi + Math.floor(lo / 2 + 1e-9) : hi;
  }
  const overlaps = (t, x, y, s) => t.x < x + s - 0.01 && x < t.x + t.size - 0.01 && t.y < y + s - 0.01 && y < t.y + t.size - 0.01;
  function findFreeSpot(size, cx, cy, others) {
    const base = snapCells(cx - size / 2, cy - size / 2, size);
    for (let r = 0; r <= 40; r++) {
      const ring = [];
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) ring.push([dx, dy]);
      }
      ring.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2));
      for (const [dx, dy] of ring) {
        const x = base.x + dx, y = base.y + dy;
        if (!others.some((t) => overlaps(t, x, y, size))) return { x, y };
      }
    }
    return base;
  }
  function viewCenterCells() {
    const r = viewport.getBoundingClientRect();
    const w = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    return pxToCells(w.x, w.y);
  }

  // ------------------------------------------------------------------ template geometry + hit testing
  // Everything here works in grid squares. Angles are degrees, clockwise from "pointing right".
  const unitFt = () => (S.grid.feet > 0 ? S.grid.feet : 1);
  const unitName = () => (S.grid.feet > 0 ? 'ft' : 'sq');
  const hasAngle = (kind) => kind === 'rect' || kind === 'line' || kind === 'cone';
  const snapHalf = (v) => Math.round(v * 2) / 2;
  const tplById = (id) => S.templates.find((tp) => tp.id === id);
  const allTemplates = () => (preview ? S.templates.concat(preview) : S.templates);

  function tplGeom(tp) {
    const u = unitFt(), a = ((hasAngle(tp.kind) ? tp.angle : 0) * Math.PI) / 180;
    return { kind: tp.kind, x: tp.x, y: tp.y, cos: Math.cos(a), sin: Math.sin(a), r: tp.r / u, t: tp.t / u, l: tp.l / u, w: tp.w / u };
  }
  function inTpl(g, px, py) {
    const dx = px - g.x, dy = py - g.y;
    if (g.kind === 'circle') return dx * dx + dy * dy <= g.r * g.r;
    if (g.kind === 'ring') {
      const d2 = dx * dx + dy * dy, ri = Math.max(0, g.r - g.t);
      return d2 <= g.r * g.r && d2 >= ri * ri;
    }
    const u = dx * g.cos + dy * g.sin, v = -dx * g.sin + dy * g.cos; // into the shape's own frame
    if (g.kind === 'rect') return Math.abs(u) <= g.l / 2 && Math.abs(v) <= g.w / 2;
    if (g.kind === 'line') return u >= 0 && u <= g.l && Math.abs(v) <= g.w / 2;
    return u >= 0 && u <= g.l && Math.abs(v) <= u / 2; // cone: its width at any distance equals that distance
  }
  function tplBBox(g) {
    if (g.kind === 'circle' || g.kind === 'ring') return [g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r];
    const pts = g.kind === 'rect' ? [[-g.l / 2, -g.w / 2], [g.l / 2, -g.w / 2], [g.l / 2, g.w / 2], [-g.l / 2, g.w / 2]]
      : g.kind === 'line' ? [[0, -g.w / 2], [g.l, -g.w / 2], [g.l, g.w / 2], [0, g.w / 2]]
        : [[0, 0], [g.l, -g.l / 2], [g.l, g.l / 2]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [u, v] of pts) {
      const x = g.x + u * g.cos - v * g.sin, y = g.y + u * g.sin + v * g.cos;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }
  // Is a token whose space starts at (x, y) and is `size` squares across inside the template?
  // Coverage is measured by sampling points across each square the token occupies.
  function tokenInTpl(x, y, size, g, bb) {
    if (x > bb[2] || x + size < bb[0] || y > bb[3] || y + size < bb[1]) return false;
    if (S.hitRule === 'center') return inTpl(g, x + size / 2, y + size / 2);
    const touch = S.hitRule === 'touch';
    const N = touch ? 10 : 8, need = touch ? 1 : (N * N) / 2;
    const squares = [];
    if (size < 1) squares.push([x, y, size]);
    else for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) squares.push([x + i, y + j, 1]);
    for (const [sx, sy, s] of squares) {
      let n = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          if (inTpl(g, sx + ((i + 0.5) / N) * s, sy + ((j + 0.5) / N) * s) && ++n >= need) return true;
        }
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ view
  function applyView() {
    const { x, y, z } = S.view;
    world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    world.style.setProperty('--iz', String(1 / z));
    world.style.setProperty('--siz', String(1 / Math.sqrt(z))); // label pills grow/shrink gently with zoom
    world.style.setProperty('--nsc', String(noteScale() / z));  // map notes: same idea, see noteScale()
    gridPath.setAttribute('stroke-width', String(S.grid.width / z));
    moveLine.setAttribute('stroke-width', String(2 / z));
    moveLine.setAttribute('stroke-dasharray', `${7 / z} ${6 / z}`);
    $('zoomReset').textContent = Math.round(z * 100) + '%';
    if (z !== tplZoom) renderTemplates(); // template outlines/handles are drawn at a fixed on-screen size
  }
  function zoomAt(cx, cy, nz) {
    const r = viewport.getBoundingClientRect();
    nz = clamp(nz, 0.03, 12);
    const px = cx - r.left, py = cy - r.top;
    const wx = (px - S.view.x) / S.view.z, wy = (py - S.view.y) / S.view.z;
    S.view = { z: nz, x: px - wx * nz, y: py - wy * nz };
    applyView(); changed();
  }
  function zoomCenter(nz) {
    const r = viewport.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, nz);
  }
  function fitMap() {
    const r = viewport.getBoundingClientRect();
    if (!S.map) {
      S.view = { x: r.width / 2, y: r.height / 2, z: 1 };
    } else {
      const z = Math.min((r.width - 40) / S.map.width, (r.height - 40) / S.map.height);
      S.view = { z, x: (r.width - S.map.width * z) / 2, y: (r.height - S.map.height * z) / 2 };
    }
    applyView(); changed();
  }
  function centerOn(t) {
    const r = viewport.getBoundingClientRect();
    const p = cellsToPx(t.x + t.size / 2, t.y + t.size / 2);
    S.view.x = r.width / 2 - p.x * S.view.z;
    S.view.y = r.height / 2 - p.y * S.view.z;
    applyView(); changed();
  }

  // ------------------------------------------------------------------ grid
  function renderGrid() {
    const g = S.grid, m = S.map;
    gridSvg.style.display = g.show && m ? '' : 'none';
    if (!m) return;
    const w = m.width, h = m.height, s = g.size;
    gridSvg.setAttribute('width', w);
    gridSvg.setAttribute('height', h);
    gridSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let d = '';
    if (s >= 2) {
      for (let x = mod(g.offX, s); x <= w + 0.01; x += s) d += `M${x.toFixed(2)} 0V${h}`;
      for (let y = mod(g.offY, s); y <= h + 0.01; y += s) d += `M0 ${y.toFixed(2)}H${w}`;
    }
    gridPath.setAttribute('d', d);
    gridPath.setAttribute('stroke', g.color);
    gridPath.setAttribute('stroke-opacity', g.opacity);
    gridPath.setAttribute('stroke-width', String(g.width / S.view.z));
  }
  function syncGridInputs() {
    const g = S.grid;
    $('gridShow').checked = g.show;
    $('gridSize').value = round2(g.size);
    $('gridOffX').value = round2(g.offX);
    $('gridOffY').value = round2(g.offY);
    $('gridColor').value = g.color;
    $('gridOpacity').value = g.opacity;
    $('gridWidth').value = g.width;
    $('gridSnap').checked = g.snap;
    $('gridFeet').value = g.feet;
    $('gridDiag').value = g.diag;
    $('showNames').checked = S.showNames;
    $('showLabels').checked = S.showLabels;
    $('showNotes').checked = S.showNotes;
    $('hitRule').value = S.hitRule;
  }
  function gridChanged() {
    renderGrid(); renderTokenLayer(); renderTemplates(); updateUnits(); renderMapInfo(); renderNotes();
    refreshHits(null, true); renderTplList(); renderTplEditor(); changed();
  }

  // ------------------------------------------------------------------ tokens: rendering
  const byId = (id) => S.tokens.find((t) => t.id === id);

  function buildTokenEl(t) {
    const el = document.createElement('div');
    el.className = 'token' + (t.id === selectedId ? ' selected' : '');
    el.dataset.id = t.id;
    const px = t.size * S.grid.size;
    const img = t.img && S.images[t.img];
    const { label, num: n } = labelFor(t.name);

    const disc = document.createElement('div');
    disc.className = 'disc';
    paintSwatchLike(disc, t.color, t.img);
    disc.style.color = inkFor(t.color);
    disc.style.borderWidth = Math.max(1, px * (img ? 0.075 : 0.055)) + 'px';
    if (!img) {
      const span = document.createElement('span');
      span.className = 'label';
      span.textContent = label;
      span.style.fontSize = px * labelScale(label.length) + 'px';
      disc.appendChild(span);
    }
    el.appendChild(disc);

    if (img && n) {
      const badge = document.createElement('div');
      badge.className = 'badge';
      badge.textContent = n;
      badge.style.fontSize = px * 0.24 + 'px';
      badge.style.borderWidth = Math.max(1, px * 0.035) + 'px';
      el.appendChild(badge);
    }
    // caption under the token: label pills, then the name tag
    const cap = document.createElement('div');
    cap.className = 'cap';
    const lbls = tokenLbls(t);
    if (lbls.length) {
      const row = document.createElement('div');
      row.className = 'conds';
      for (const lb of lbls) row.appendChild(lblPill(lb));
      cap.appendChild(row);
    }
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = t.name;
    cap.appendChild(tag);
    el.appendChild(cap);
    positionTokenEl(el, t);
    return el;
  }
  // ------------------------------------------------------------------ labels: helpers
  const lblById = (id) => S.labels.find((l) => l.id === id);
  const tokenLbls = (t) => (t.labels || []).map(lblById).filter(Boolean);
  const lblUses = (id) => S.tokens.filter((t) => (t.labels || []).includes(id));
  function lblPill(lb, removable = false) {
    const el = document.createElement('span');
    el.className = 'cond';
    el.dataset.id = lb.id;
    el.style.setProperty('--c', lb.color);
    el.style.setProperty('--ink', inkFor(lb.color));
    el.append(lb.name);
    if (removable) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'x';
      x.dataset.id = lb.id;
      x.title = `Remove ${lb.name}`;
      x.setAttribute('aria-label', `Remove ${lb.name}`);
      x.textContent = '×';
      el.appendChild(x);
    }
    return el;
  }
  function positionTokenEl(el, t) {
    const p = cellsToPx(t.x, t.y), w = t.size * S.grid.size;
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
    el.style.width = el.style.height = w + 'px';
    positionBubble(t);
  }
  const tokenEl = (id) => tokenLayer.querySelector(`.token[data-id="${CSS.escape(id)}"]`);
  function renderTokenLayer() {
    const frag = document.createDocumentFragment();
    for (const t of S.tokens) frag.appendChild(buildTokenEl(t));
    tokenLayer.replaceChildren(frag);
    world.classList.toggle('hide-names', !S.showNames);
    world.classList.toggle('hide-labels', !S.showLabels);
    renderBubbles();
  }
  function refreshToken(t) {
    const old = tokenEl(t.id);
    if (old) old.replaceWith(buildTokenEl(t));
  }
  function renderTokens() {
    renderTokenLayer(); renderTokenList(); renderEditor(); refreshHits(null, true); renderLabelLib();
  }

  function renderTokenList() {
    const list = $('tokenList');
    list.replaceChildren();
    $('tokenCount').textContent = S.tokens.length ? `(${S.tokens.length})` : '';
    $('clearBubblesBtn').hidden = !S.tokens.some((t) => t.bubble);
    if (!S.tokens.length) {
      const li = document.createElement('li');
      li.className = 'none';
      li.textContent = 'No tokens yet. Add some above.';
      list.appendChild(li);
      return;
    }
    const sorted = [...S.tokens].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const t of sorted) {
      const li = document.createElement('li');
      li.dataset.id = t.id;
      if (t.id === selectedId) li.className = 'on';
      const dot = document.createElement('span');
      dot.className = 'dot';
      paintSwatchLike(dot, t.color, t.img);
      const who = document.createElement('span');
      who.className = 'who';
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = t.name;
      who.appendChild(nm);
      const lbls = tokenLbls(t);
      if (lbls.length) {
        const row = document.createElement('span');
        row.className = 'mini-conds';
        for (const lb of lbls) row.appendChild(lblPill(lb));
        who.appendChild(row);
      }
      const del = document.createElement('button');
      del.className = 'icon-btn del';
      del.title = 'Remove from map';
      del.setAttribute('aria-label', `Remove ${t.name}`);
      del.textContent = '×';
      li.append(dot, who);
      if (t.bubble) {
        const say = document.createElement('span');
        say.className = 'say-ic';
        say.title = `${t.name} ${t.bubble.kind === 'thought' ? 'thinks' : 'says'}: ${t.bubble.text}`;
        say.innerHTML = t.bubble.kind === 'thought' ? THINK_SVG : SAY_SVG;
        li.appendChild(say);
      }
      const inAreas = hits.get(t.id);
      if (inAreas) {
        const hd = document.createElement('span');
        hd.className = 'hitdots';
        hd.title = 'In: ' + inAreas.map(tplTitle).join(', ');
        for (const c of new Set(inAreas.map((tp) => tp.color))) {
          const i = document.createElement('i');
          i.style.background = c;
          hd.appendChild(i);
        }
        li.appendChild(hd);
      }
      if (t.size !== 1) {
        const sz = document.createElement('span');
        sz.className = 'sz';
        sz.textContent = t.size === 0.5 ? '½' : `${t.size}×${t.size}`;
        li.appendChild(sz);
      }
      li.appendChild(del);
      list.appendChild(li);
    }
  }

  // ------------------------------------------------------------------ selection + editor
  let edSwatches, addSwatches;
  let editSnap = null, editPushed = false;

  function select(id) {
    if (id !== selectedId) { editSnap = null; editPushed = false; }
    if (id && selectedTplId) { selectedTplId = null; renderTemplates(); renderTplList(); renderTplEditor(); }
    selectedId = id;
    for (const el of tokenLayer.children) el.classList.toggle('selected', el.dataset.id === id);
    renderTokenList(); renderEditor();
  }
  function renderEditor() {
    const t = byId(selectedId);
    editor.hidden = !t;
    if (!t) return;
    const nameIn = $('edName');
    if (document.activeElement !== nameIn) nameIn.value = t.name;
    edSwatches.set(t.color);
    $('edSize').value = String(t.size);
    $('edPicClear').hidden = !t.img;
    const pv = $('edPreview');
    paintSwatchLike(pv, t.color, t.img);
    pv.style.color = inkFor(t.color);
    pv.textContent = t.img ? '' : labelFor(t.name).label;
    $('edHush').hidden = !t.bubble;
    // labels on this token + a picker for the rest of the library
    $('edLabels').replaceChildren(...tokenLbls(t).map((lb) => lblPill(lb, true)));
    const sel = $('edAddLabel');
    const avail = S.labels.filter((lb) => !t.labels.includes(lb.id));
    const sig = avail.map((lb) => lb.id + lb.name).join('|') + '#' + S.labels.length;
    if (sel.dataset.sig !== sig) { // rebuilding an open dropdown would close it
      sel.dataset.sig = sig;
      const opts = [new Option('+ Add label', '')];
      if (!S.labels.length) opts.push(new Option('Create labels in the sidebar first', '__none'));
      else if (!avail.length) opts.push(new Option('It has every label', '__none'));
      for (const lb of avail) opts.push(new Option(lb.name, lb.id));
      for (const o of opts) if (o.value === '__none') o.disabled = true;
      sel.replaceChildren(...opts);
    }
    sel.value = '';
  }
  // Group every change made while one editor control has focus into a single undo step.
  function beginEdit() {
    if (!editPushed) { pushHistory(editSnap || snapshot()); editPushed = true; }
  }
  function editSelected(fn) {
    const t = byId(selectedId);
    if (!t) return;
    beginEdit();
    fn(t);
    refreshToken(t); renderTokenList(); renderEditor(); refreshHits(null, true); changed();
  }

  // ------------------------------------------------------------------ tokens: actions
  function nextNumberFor(base) {
    let max = 0, plain = false;
    const re = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+(\\d+)$', 'i');
    for (const t of S.tokens) {
      if (t.name.toLowerCase() === base.toLowerCase()) plain = true;
      const m = t.name.match(re);
      if (m) max = Math.max(max, +m[1]);
    }
    return { max: Math.max(max, plain ? 1 : 0), exists: plain || max > 0 };
  }
  function registerImage(dataUrl) {
    if (!dataUrl) return null;
    for (const [k, v] of Object.entries(S.images)) if (v === dataUrl) return k;
    const id = 'img_' + uid();
    S.images[id] = dataUrl;
    return id;
  }
  function addTokens() {
    const name = $('addName').value.trim() || 'Token';
    const count = clamp(parseInt($('addCount').value, 10) || 1, 1, 50);
    const size = num($('addSize').value, 1);
    const imgId = registerImage(addImg);
    pushHistory();
    const { max, exists } = nextNumberFor(name);
    const numbered = count > 1 || exists;
    const c = viewCenterCells();
    let last = null;
    for (let i = 0; i < count; i++) {
      const spot = findFreeSpot(size, c.x, c.y, S.tokens);
      const t = {
        id: uid(),
        name: numbered ? `${name} ${max + i + 1}` : name,
        color: addColor, size, img: imgId, x: spot.x, y: spot.y, labels: [],
      };
      S.tokens.push(t);
      last = t;
    }
    selectedId = last.id;
    editSnap = null; editPushed = false;
    renderTokens(); changed();
    if (!S.map) toast('Tip: load a map first, or create a blank battlefield.');
  }
  function duplicateSelected() {
    const t = byId(selectedId);
    if (!t) return;
    pushHistory();
    const { base } = labelFor(t.name);
    const stem = base || t.name;
    const { max } = nextNumberFor(stem);
    const spot = findFreeSpot(t.size, t.x + t.size / 2, t.y + t.size / 2, S.tokens);
    const copy = { ...t, id: uid(), name: `${stem} ${Math.max(max, 1) + 1}`, x: spot.x, y: spot.y, labels: [...t.labels] };
    delete copy.bubble; // the copy hasn't said anything yet
    S.tokens.push(copy);
    selectedId = copy.id;
    editSnap = null; editPushed = false;
    renderTokens(); changed();
  }
  function deleteToken(id) {
    const i = S.tokens.findIndex((t) => t.id === id);
    if (i < 0) return;
    pushHistory();
    S.tokens.splice(i, 1);
    if (selectedId === id) selectedId = null;
    renderTokens(); changed();
  }
  function bringToFront(id) {
    const i = S.tokens.findIndex((t) => t.id === id);
    if (i < 0 || i === S.tokens.length - 1) return;
    const [t] = S.tokens.splice(i, 1);
    S.tokens.push(t);
    const el = tokenEl(id);
    if (el) tokenLayer.appendChild(el);
    changed();
  }
  function nudgeSelected(dx, dy) {
    const t = byId(selectedId);
    if (!t) return false;
    pushHistory();
    let x = t.x + dx, y = t.y + dy;
    if (S.grid.snap) ({ x, y } = snapCells(x, y, t.size));
    t.x = x; t.y = y;
    const el = tokenEl(t.id);
    if (el) positionTokenEl(el, t);
    refreshHits();
    changed();
    return true;
  }

  // Square-crop a picture to a small token image. createImageBitmap never "taints" the
  // canvas, which matters when the page is opened straight from disk (file://).
  async function imageFileToToken(file, size = 256) {
    let img, w, h;
    try {
      img = await createImageBitmap(file);
      w = img.width; h = img.height;
    } catch {
      const url = URL.createObjectURL(file);
      try { img = await loadImage(url); } finally { URL.revokeObjectURL(url); }
      w = img.naturalWidth; h = img.naturalHeight;
    }
    const s = Math.min(w, h);
    const sx = (w - s) / 2;
    const sy = (h - s) * 0.25; // portraits: bias toward the top, where faces usually are
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
    if (img.close) img.close();
    const out = c.toDataURL('image/webp', 0.9);
    return out.startsWith('data:image/webp') ? out : c.toDataURL('image/png');
  }

  // ------------------------------------------------------------------ map loading
  function loadImage(src) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('That image could not be opened.'));
      i.src = src;
    });
  }
  async function setMap(m, { fit = true } = {}) {
    const url = URL.createObjectURL(m.blob);
    let img;
    try { img = await loadImage(url); } catch (e) { URL.revokeObjectURL(url); throw e; }
    if (S.map && S.map.url) URL.revokeObjectURL(S.map.url);
    S.map = {
      id: m.id || uid(), // lets an encounter recording notice when the map is swapped
      name: m.name || 'Map', blob: m.blob, url,
      width: img.naturalWidth, height: img.naturalHeight,
      pdfBlob: m.pdfBlob || null, page: m.page || 1, pageCount: m.pageCount || 1,
    };
    mapImg.src = url;
    mapImg.style.width = S.map.width + 'px';
    mapImg.style.height = S.map.height + 'px';
    document.body.classList.add('has-map');
    renderGrid(); renderMapInfo();
    if (fit) fitMap();
  }
  function renderMapInfo() {
    const meta = $('mapMeta'), row = $('pdfPageRow'), sel = $('pdfPage');
    const m = S.map;
    if (!m) {
      meta.textContent = 'No map yet. Drag a file onto the window, paste an image, or start a blank battlefield.';
      row.hidden = true;
      return;
    }
    const cols = m.width / S.grid.size, rows = m.height / S.grid.size;
    meta.replaceChildren();
    const b = document.createElement('b');
    b.textContent = m.name + (m.pdfBlob ? ` (page ${m.page})` : '');
    meta.append(b, document.createElement('br'),
      `${m.width} × ${m.height} px · about ${cols.toFixed(1)} × ${rows.toFixed(1)} squares`);
    row.hidden = !(m.pdfBlob && m.pageCount > 1);
    if (!row.hidden) {
      if (sel.options.length !== m.pageCount) {
        sel.replaceChildren(...Array.from({ length: m.pageCount }, (_, i) => new Option(`Page ${i + 1} of ${m.pageCount}`, String(i + 1))));
      }
      sel.value = String(m.page);
    }
  }

  let pdfLib = null;
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => { s.remove(); rej(new Error('Failed to load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function getPdfJs() {
    if (!pdfLib) {
      pdfLib = (async () => {
        for (const base of PDFJS_SOURCES) {
          try {
            if (!window.pdfjsLib) await loadScript(base + 'pdf.min.js');
            if (!window.pdfjsWorker) await loadScript(base + 'pdf.worker.min.js');
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
            return window.pdfjsLib;
          } catch (err) { console.warn(err); }
        }
        throw new Error('PDF support couldn’t load. Keep the “lib” folder next to index.html (or be online).');
      })();
      pdfLib.catch(() => { pdfLib = null; });
    }
    return pdfLib;
  }
  async function renderPdfPage(pdfBlob, pageNo) {
    const lib = await getPdfJs();
    const data = new Uint8Array(await pdfBlob.arrayBuffer());
    const doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
    try {
      const page = await doc.getPage(clamp(pageNo, 1, doc.numPages));
      const base = page.getViewport({ scale: 1 });
      // Render big enough to stay sharp when zoomed in, without blowing up memory.
      const scale = Math.min(6000 / Math.max(base.width, base.height), Math.sqrt(30e6 / (base.width * base.height)), 8);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not convert the PDF page.'))), 'image/jpeg', 0.92));
      canvas.width = canvas.height = 0;
      return { blob, page: clamp(pageNo, 1, doc.numPages), pageCount: doc.numPages };
    } finally {
      doc.destroy();
    }
  }

  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  const isImage = (f) => (f.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name || '');
  const isJson = (f) => f.type === 'application/json' || /\.json$/i.test(f.name || '');

  // Map-changing actions (load, PDF page, blank, scene import) run one at a time, in order.
  let mapQueue = Promise.resolve();
  const queued = (fn) => (...args) => (mapQueue = mapQueue.then(() => fn(...args), () => fn(...args)));

  const loadMapFile = queued(async (file) => {
    try {
      if (isPdf(file)) {
        toast('Rendering PDF…', 0);
        const r = await renderPdfPage(file, 1);
        await setMap({ name: file.name, blob: r.blob, pdfBlob: file, page: r.page, pageCount: r.pageCount });
        toast(r.pageCount > 1 ? `PDF loaded — pick another page under Map if needed (${r.pageCount} pages).` : 'Map loaded');
      } else if (isImage(file)) {
        await setMap({ name: file.name || 'Pasted image', blob: file });
        toast('Map loaded');
      } else {
        return toast('That file type isn’t supported. Use PNG, JPG, WebP or PDF.', 4000, true);
      }
      await saveMap(); changed();
    } catch (err) {
      console.error(err);
      toast(err.message || 'Could not load that file.', 5000, true);
    }
  });
  async function handleFile(file) {
    if (isJson(file)) return importScene(file);
    if (rp) return toast('Exit the replay first, then load a map.');
    return loadMapFile(file);
  }
  const changePdfPage = queued(async (page) => {
    const m = S.map;
    if (!m || !m.pdfBlob) return;
    try {
      toast(`Rendering page ${page}…`, 0);
      const r = await renderPdfPage(m.pdfBlob, page);
      await setMap({ ...m, blob: r.blob, page: r.page, pageCount: r.pageCount });
      await saveMap(); changed();
      toast(`Showing page ${r.page}`);
    } catch (err) {
      console.error(err);
      toast(err.message || 'Could not render that page.', 5000, true);
    }
});
  const createBlank = queued(async () => {
    const cols = clamp(parseInt($('blankW').value, 10) || 30, 1, 200);
    const rows = clamp(parseInt($('blankH').value, 10) || 20, 1, 200);
    const color = $('blankColor').value;
    const cell = Math.min(70, Math.floor(12000 / Math.max(cols, rows)));
    const c = document.createElement('canvas');
    c.width = cols * cell; c.height = rows * cell;
    const ctx = c.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    // a little texture so it doesn't look like flat plastic
    const dark = inkFor(color) === '#ffffff';
    const count = Math.min(60000, cols * rows * 40);
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = (Math.random() < 0.5) === dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
      const r = 1 + Math.random() * 2.5;
      ctx.fillRect(Math.random() * c.width, Math.random() * c.height, r, r);
    }
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    Object.assign(S.grid, { size: cell, offX: 0, offY: 0, show: true });
    if (inkFor(color) === '#ffffff') S.grid.color = '#ffffff';
    else S.grid.color = '#000000';
    syncGridInputs();
    await setMap({ name: `Blank ${cols} × ${rows}`, blob });
    renderTokenLayer();
    await saveMap(); changed();
  });

  // ------------------------------------------------------------------ scene files
  function blobToDataUrl(b) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(b);
    });
  }
  function dataUrlToBlob(u) {
    const comma = u.indexOf(',');
    const mime = (u.slice(0, comma).match(/^data:([^;,]+)/) || [])[1] || 'application/octet-stream';
    const bin = atob(u.slice(comma + 1));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function exportScene() {
    try {
      toast('Preparing scene file…', 0);
      const data = {
        app: APP_ID, version: 1, savedAt: new Date().toISOString(),
        grid: S.grid, tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes, hitRule: S.hitRule,
        images: usedImages(), showNames: S.showNames, showLabels: S.showLabels, showNotes: S.showNotes,
        map: S.map ? { name: S.map.name, page: S.map.page, image: await blobToDataUrl(S.map.blob) } : null,
      };
      const base = (S.map ? S.map.name.replace(/\.[^.]+$/, '') : 'scene').replace(/[\\/:*?"<>|]+/g, '_');
      downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${base}.scene.json`);
      toast('Scene file saved to your downloads');
    } catch (err) {
      console.error(err);
      toast('Could not save the scene file.', 4000, true);
    }
  }
  function cleanToken(t) {
    if (!t || typeof t !== 'object') return null;
    const size = SIZES.some((s) => s.v === t.size) ? t.size : 1;
    const out = {
      id: typeof t.id === 'string' ? t.id : uid(),
      name: String(t.name || 'Token').slice(0, 40),
      color: HEX.test(t.color) ? t.color : '#64748b',
      size,
      img: typeof t.img === 'string' ? t.img : null,
      x: num(t.x, 0), y: num(t.y, 0),
      labels: Array.isArray(t.labels) ? [...new Set(t.labels.filter((x) => typeof x === 'string'))].slice(0, 50) : [],
    };
    const b = t.bubble, text = b && typeof b === 'object' ? bubbleText(b.text) : '';
    if (text) out.bubble = { kind: bubbleKind(b.kind), text };
    return out;
  }
  function cleanLabels(arr) {
    const out = [], seen = new Set();
    for (const l of Array.isArray(arr) ? arr : []) {
      if (!l || typeof l !== 'object') continue;
      const name = String(l.name || '').trim().slice(0, 30);
      const id = typeof l.id === 'string' && l.id ? l.id : uid();
      if (!name || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name, color: HEX.test(l.color) ? l.color : '#64748b' });
    }
    return out;
  }
  function cleanNote(n) {
    if (!n || typeof n !== 'object') return null;
    return {
      id: typeof n.id === 'string' && n.id ? n.id : uid(),
      text: String(n.text || '').slice(0, 4000),
      color: HEX.test(n.color) ? n.color : NOTE_COLORS[0][1],
      x: num(n.x, 0), y: num(n.y, 0),
      w: clamp(num(n.w, 200), NOTE_MIN_W, NOTE_MAX), h: clamp(num(n.h, 150), NOTE_MIN_H, NOTE_MAX),
      pinned: !!n.pinned,
    };
  }
  // drop label ids that are no longer in the library
  function pruneTokenLabels() {
    const ok = new Set(S.labels.map((l) => l.id));
    for (const t of S.tokens) t.labels = (t.labels || []).filter((id) => ok.has(id));
  }
  function cleanImages(obj) {
    const out = {};
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) if (typeof v === 'string' && /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+$/i.test(v)) out[k] = v;
    }
    return out;
  }
  function cleanGrid(g) {
    const out = { ...DEFAULT_GRID };
    if (!g || typeof g !== 'object') return out;
    out.show = g.show !== false;
    out.snap = g.snap !== false;
    out.size = clamp(num(g.size, out.size), 2, 4000);
    out.offX = num(g.offX, 0);
    out.offY = num(g.offY, 0);
    out.color = HEX.test(g.color) ? g.color : out.color;
    out.opacity = clamp(num(g.opacity, out.opacity), 0, 1);
    out.width = clamp(num(g.width, out.width), 0.25, 8);
    out.feet = Math.max(0, num(g.feet, out.feet));
    out.diag = g.diag === 'alt' ? 'alt' : 'equal';
    return out;
  }
  const importScene = queued(async (file) => {
    let data;
    try { data = JSON.parse(await file.text()); } catch { data = null; }
    if (!data || !APP_IDS.includes(data.app)) return toast('That isn’t a soloabletable scene or encounter file.', 4000, true);
    if (data.kind === 'encounter') return startReplay(data);
    if (rp) return toast('Exit the replay first, then open a scene.');
    try {
      if (data.map && typeof data.map.image === 'string' && data.map.image.startsWith('data:image/')) {
        await setMap({ name: data.map.name || 'Map', blob: dataUrlToBlob(data.map.image), page: 1 }, { fit: false });
      }
      S.grid = cleanGrid(data.grid);
      S.images = { ...S.images, ...cleanImages(data.images) };
      S.tokens = (Array.isArray(data.tokens) ? data.tokens : []).map(cleanToken).filter(Boolean);
      for (const t of S.tokens) if (t.img && !S.images[t.img]) t.img = null;
      S.templates = (Array.isArray(data.templates) ? data.templates : []).map(cleanTemplate).filter(Boolean);
      // merge the scene's labels into your library (same name = same label)
      const remap = {};
      for (const l of cleanLabels(data.labels)) {
        const same = lblById(l.id) || S.labels.find((x) => x.name.toLowerCase() === l.name.toLowerCase());
        if (same) remap[l.id] = same.id; else S.labels.push(l);
      }
      for (const t of S.tokens) t.labels = [...new Set(t.labels.map((id) => remap[id] || id))];
      pruneTokenLabels();
      S.hitRule = HIT_RULES.includes(data.hitRule) ? data.hitRule : 'touch';
      S.showNames = !!data.showNames;
      S.showLabels = data.showLabels !== false;
      S.notes = (Array.isArray(data.notes) ? data.notes : []).map(cleanNote).filter(Boolean);
      S.showNotes = data.showNotes !== false;
      selectedId = null; selectedTplId = null; selectedLblId = null;
      stopPlacing();
      undoStack.length = 0; redoStack.length = 0;
      syncGridInputs(); updateUnits(); renderGrid(); renderMapInfo(); renderTemplates(); renderTokens(); fitMap();
      renderTplList(); renderTplEditor(); renderNotes(); renderNoteList();
      await saveMap(); changed();
      toast('Scene loaded');
    } catch (err) {
      console.error(err);
      toast('That scene file could not be loaded.', 4000, true);
    }
  });

  // ------------------------------------------------------------------ toast
  let toastTimer = 0;
  function toast(msg, ms = 2200, isError = false) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('error', !!isError);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ------------------------------------------------------------------ area templates: who is inside
  let hits = new Map();      // tokenId -> [templates it is inside]
  let hitSig = '';
  function computeHits(override) {
    const out = new Map();
    const geoms = allTemplates().map((tp) => { const g = tplGeom(tp); return { tp, g, bb: tplBBox(g) }; });
    if (!geoms.length) return out;
    for (const t of S.tokens) {
      const p = override && override.id === t.id ? override : t;
      for (const { tp, g, bb } of geoms) {
        if (!tokenInTpl(p.x, p.y, t.size, g, bb)) continue;
        if (!out.has(t.id)) out.set(t.id, []);
        out.get(t.id).push(tp);
      }
    }
    return out;
  }
  function applyHitStyle(el, prev) {
    const list = hits.get(el.dataset.id);
    if (!list) { el.classList.remove('hit', 'hit-new'); return; }
    const colors = [...new Set(list.map((tp) => tp.color))];
    const step = 100 / colors.length;
    el.style.setProperty('--hit-bg', colors.length === 1 ? colors[0]
      : `conic-gradient(${colors.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(', ')})`);
    el.style.setProperty('--hit-glow', colors[0]);
    el.classList.add('hit');
    if (prev && !prev.has(el.dataset.id)) { // just entered an area: pulse once
      el.classList.remove('hit-new');
      void el.offsetWidth;
      el.classList.add('hit-new');
    }
  }
  // Recompute which tokens are inside which templates. `override` = { id, x, y } for a token
  // mid-drag, so it lights up where it will land.
  function refreshHits(override = null, noPulse = false) {
    const prev = hits;
    hits = computeHits(override);
    for (const el of tokenLayer.children) applyHitStyle(el, noPulse ? null : prev);
    const sig = [...hits].map(([k, v]) => k + ':' + v.map((tp) => tp.id + tp.color + tp.name).join(',')).join('|');
    if (sig !== hitSig) {
      hitSig = sig;
      renderTokenList(); renderTplList(); renderTplEditor();
    }
  }
  const hitsFor = (tplId) => S.tokens.filter((t) => (hits.get(t.id) || []).some((tp) => tp.id === tplId));

  let framePending = null;   // coalesce drag updates to one redraw per frame
  function scheduleFrame(fn) {
    const first = !framePending;
    framePending = fn;
    if (first) requestAnimationFrame(() => { const f = framePending; framePending = null; f(); });
  }
  function cancelFrame() { if (framePending) framePending = () => {}; } // drop a queued mid-drag update

  // ------------------------------------------------------------------ area templates: drawing
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs = {}) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function tplIcon(kind) {
    const s = svgEl('svg', { viewBox: '0 0 16 16', class: 'tpl-icon', 'aria-hidden': 'true' });
    s.innerHTML = TPL_KINDS[kind].icon;
    return s;
  }
  const circlePath = (r) => (r > 0 ? `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z` : '');
  function describeTpl(tp) {
    const u = unitName(), n = round2;
    switch (tp.kind) {
      case 'circle': return `${n(tp.r)} ${u} radius`;
      case 'ring': return `${n(tp.r)} ${u} ring`;
      case 'rect': return tp.l === tp.w ? `${n(tp.l)} ${u} square` : `${n(tp.l)} × ${n(tp.w)} ${u}`;
      case 'line': return `${n(tp.l)} × ${n(tp.w)} ${u} line`;
      default: return `${n(tp.l)} ${u} cone`;
    }
  }
  const tplTitle = (tp) => tp.name || describeTpl(tp);
  function tplPx(tp) {
    const k = S.grid.size / unitFt(), c = cellsToPx(tp.x, tp.y);
    return { cx: c.x, cy: c.y, r: tp.r * k, t: tp.t * k, l: tp.l * k, w: tp.w * k };
  }
  function tplShapeEl(tp, p) {
    switch (tp.kind) {
      case 'circle': return svgEl('circle', { r: p.r });
      case 'ring': return svgEl('path', { d: circlePath(p.r) + circlePath(Math.max(0, p.r - p.t)), 'fill-rule': 'evenodd' });
      case 'rect': return svgEl('rect', { x: -p.l / 2, y: -p.w / 2, width: p.l, height: p.w });
      case 'line': return svgEl('rect', { x: 0, y: -p.w / 2, width: p.l, height: p.w });
      default: return svgEl('path', { d: `M0 0L${p.l} ${-p.l / 2}L${p.l} ${p.l / 2}Z` });
    }
  }
  let tplZoom = 0, placedTipShown = false;
  function renderTemplates() {
    const iz = 1 / S.view.z;
    tplZoom = S.view.z;
    const below = document.createDocumentFragment(), above = document.createDocumentFragment();
    for (const tp of allTemplates()) {
      const p = tplPx(tp);
      const sel = tp.id === selectedTplId, isPreview = tp === preview;
      const ang = hasAngle(tp.kind) ? tp.angle : 0, a = (ang * Math.PI) / 180;
      const g = svgEl('g', {
        class: 'tpl' + (sel ? ' selected' : '') + (isPreview ? ' preview' : ''),
        transform: `translate(${p.cx} ${p.cy}) rotate(${ang})`,
      });
      g.dataset.id = tp.id;
      const shape = tplShapeEl(tp, p);
      shape.setAttribute('class', 'tpl-shape');
      shape.setAttribute('fill', tp.color);
      shape.setAttribute('stroke', tp.color);
      shape.setAttribute('stroke-width', 2 * iz);
      g.appendChild(shape);
      if (sel) {
        const outline = shape.cloneNode();
        outline.setAttribute('class', 'tpl-outline');
        outline.setAttribute('stroke-width', 1.5 * iz);
        outline.setAttribute('stroke-dasharray', `${6 * iz} ${5 * iz}`);
        g.appendChild(outline);
      }
      g.appendChild(svgEl('circle', { class: 'tpl-origin', r: 3.5 * iz, stroke: tp.color, 'stroke-width': 1.5 * iz }));
      below.appendChild(g);

      // label: centred shapes get it just under the origin dot, lines/cones along their length
      const along = tp.kind === 'line' ? p.l / 2 : tp.kind === 'cone' ? p.l * 0.62 : 0;
      const text = svgEl('text', {
        class: 'tpl-label', x: p.cx + along * Math.cos(a), y: p.cy + along * Math.sin(a) + (along ? 0 : 15 * iz),
        'font-size': 12 * iz, 'stroke-width': 3.5 * iz,
      });
      text.textContent = tplTitle(tp);
      below.appendChild(text);

      if (sel && hasAngle(tp.kind)) { // aim / rotate handle
        // lines/cones: at the far end, but never so far out that a long bolt puts it off-screen
        const reach = tp.kind === 'rect' ? p.l / 2 + 26 * iz : Math.min(p.l, 150 * iz);
        const hx = p.cx + reach * Math.cos(a), hy = p.cy + reach * Math.sin(a);
        if (tp.kind === 'rect') {
          above.appendChild(svgEl('line', {
            class: 'tpl-stem', x1: p.cx + (p.l / 2) * Math.cos(a), y1: p.cy + (p.l / 2) * Math.sin(a), x2: hx, y2: hy, 'stroke-width': 1.5 * iz,
          }));
        }
        const h = svgEl('circle', { class: 'tpl-handle', cx: hx, cy: hy, r: 7 * iz, stroke: tp.color, 'stroke-width': 3 * iz });
        h.dataset.id = tp.id;
        const tip = svgEl('title');
        tip.textContent = tp.kind === 'rect' ? 'Drag to rotate' : 'Drag to aim';
        h.appendChild(tip);
        above.appendChild(h);
      }
    }
    tplSvg.replaceChildren(below);
    tplTopSvg.replaceChildren(above);
  }

  // ------------------------------------------------------------------ area templates: panel + editor
  let tplSwatches, tplEdSwatches;
  function showDims(root, kind) {
    for (const el of root.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(kind);
  }
  function updateUnits() {
    for (const el of document.querySelectorAll('.unit')) el.textContent = unitName();
    const step = S.grid.feet > 0 ? 5 : 1;
    for (const id of ['tplR', 'tplT', 'tplL', 'tplW', 'tplEdR', 'tplEdT', 'tplEdL', 'tplEdW']) $(id).step = step;
  }
  function renderTplList() {
    const list = $('tplList');
    list.replaceChildren();
    $('tplCount').textContent = S.templates.length ? `(${S.templates.length})` : '';
    list.hidden = !S.templates.length;
    $('clearTplBtn').hidden = !S.templates.length;
    for (const tp of S.templates) {
      const li = document.createElement('li');
      li.dataset.id = tp.id;
      if (tp.id === selectedTplId) li.className = 'on';
      const icon = tplIcon(tp.kind);
      icon.style.color = tp.color;
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = tplTitle(tp);
      if (tp.name) {
        const d = document.createElement('span');
        d.className = 'sub';
        d.textContent = ' · ' + describeTpl(tp);
        nm.appendChild(d);
      }
      const n = hitsFor(tp.id).length;
      const cnt = document.createElement('span');
      cnt.className = 'hitcount' + (n ? ' some' : '');
      cnt.textContent = n ? `${n} in` : 'empty';
      cnt.title = n ? hitsFor(tp.id).map((t) => t.name).join(', ') : 'No tokens inside';
      const del = document.createElement('button');
      del.className = 'icon-btn del';
      del.title = 'Remove template';
      del.setAttribute('aria-label', `Remove ${tplTitle(tp)}`);
      del.textContent = '×';
      li.append(icon, nm, cnt, del);
      list.appendChild(li);
    }
  }
  const setIfIdle = (el, v) => { if (document.activeElement !== el) el.value = v; };
  function renderTplEditor() {
    const tp = tplById(selectedTplId);
    tplEditor.hidden = !tp;
    if (!tp) return;
    $('tplEdIcon').replaceChildren(tplIcon(tp.kind));
    $('tplEdIcon').style.color = tp.color;
    setIfIdle($('tplEdName'), tp.name);
    setIfIdle($('tplEdKind'), tp.kind);
    setIfIdle($('tplEdR'), round2(tp.r));
    setIfIdle($('tplEdT'), round2(tp.t));
    setIfIdle($('tplEdL'), round2(tp.l));
    setIfIdle($('tplEdW'), round2(tp.w));
    setIfIdle($('tplEdA'), Math.round(tp.angle));
    showDims(tplEditor, tp.kind);
    tplEdSwatches.set(tp.color);
    const inside = hitsFor(tp.id);
    $('tplEdHitCount').textContent = inside.length
      ? `${inside.length} token${inside.length === 1 ? '' : 's'} in the area (${describeTpl(tp)})`
      : `Nobody in the area (${describeTpl(tp)})`;
    const box = $('tplEdHits');
    box.replaceChildren();
    for (const t of inside) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.id = t.id;
      b.title = 'Select ' + t.name;
      const dot = document.createElement('span');
      dot.className = 'dot';
      paintSwatchLike(dot, t.color, t.img);
      b.append(dot, t.name);
      box.appendChild(b);
    }
  }

  function selectTpl(id) {
    if (id !== selectedTplId) { editSnap = null; editPushed = false; }
    if (id && selectedId) {
      selectedId = null;
      for (const el of tokenLayer.children) el.classList.remove('selected');
      renderTokenList(); renderEditor();
    }
    selectedTplId = id;
    renderTemplates(); renderTplList(); renderTplEditor();
  }
  function templatesChanged() {
    renderTemplates(); refreshHits(); renderTplList(); renderTplEditor(); changed();
  }
  function editTpl(fn) {
    const tp = tplById(selectedTplId);
    if (!tp) return;
    beginEdit();
    fn(tp);
    templatesChanged();
  }
  function deleteTemplate(id) {
    const i = S.templates.findIndex((tp) => tp.id === id);
    if (i < 0) return;
    pushHistory();
    S.templates.splice(i, 1);
    if (selectedTplId === id) selectedTplId = null;
    templatesChanged();
  }
  function duplicateTemplate() {
    const tp = tplById(selectedTplId);
    if (!tp) return;
    pushHistory();
    const copy = { ...tp, id: uid(), x: tp.x + 1, y: tp.y + 1 };
    S.templates.push(copy);
    selectTpl(copy.id);
    templatesChanged();
  }
  function nudgeTemplate(dx, dy) {
    const tp = tplById(selectedTplId);
    if (!tp) return false;
    pushHistory();
    tp.x += dx; tp.y += dy;
    templatesChanged();
    return true;
  }
  function rotateTemplate(deg) {
    const tp = tplById(selectedTplId);
    if (!tp || !hasAngle(tp.kind)) return;
    pushHistory();
    tp.angle = mod(Math.round((tp.angle + deg) / 15) * 15, 360);
    templatesChanged();
  }
  function centerOnTpl(tp) {
    const r = viewport.getBoundingClientRect();
    const g = tplGeom(tp), bb = tplBBox(g);
    const p = cellsToPx((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2);
    S.view.x = r.width / 2 - p.x * S.view.z;
    S.view.y = r.height / 2 - p.y * S.view.z;
    applyView(); changed();
  }

  // ------------------------------------------------------------------ area templates: placing
  function setTplKind(kind) {
    tplKind = kind;
    for (const b of $('tplShapes').children) {
      b.classList.toggle('on', b.dataset.kind === kind);
      b.setAttribute('aria-checked', String(b.dataset.kind === kind));
    }
    showDims($('tplPanel'), kind);
  }
  function readTplForm() {
    const pos = (id, d) => { const v = num($(id).value, d); return v > 0 ? Math.min(v, 10000) : d; };
    return {
      kind: tplKind, r: pos('tplR', 20), t: pos('tplT', 5), l: pos('tplL', 30), w: pos('tplW', 5),
      angle: tplAngle, color: tplColor, name: $('tplName').value.trim().slice(0, 40),
    };
  }
  function applyPreset(p) {
    const conv = (ft) => (S.grid.feet > 0 ? ft : ft / 5);
    setTplKind(p.kind);
    if (p.r) $('tplR').value = conv(p.r);
    if (p.t) $('tplT').value = conv(p.t);
    if (p.l) $('tplL').value = conv(p.l);
    if (p.w) $('tplW').value = conv(p.w);
    $('tplName').value = p.name;
    tplColor = p.color;
    tplSwatches.set(p.color);
  }
  function startPlacing() {
    if (calibrating) stopCalibrate();
    placing = readTplForm();
    select(null); selectTpl(null);
    viewport.classList.add('placing');
    $('tplPlaceBtn').classList.add('active');
    $('placeHintWhat').textContent = tplTitle(placing) + (placing.name ? ` (${describeTpl(placing)})` : '');
    $('placeHintAim').hidden = !(placing.kind === 'line' || placing.kind === 'cone');
    $('placeHint').hidden = false;
  }
  function stopPlacing() {
    if (!placing) return;
    placing = null; preview = null;
    viewport.classList.remove('placing');
    $('tplPlaceBtn').classList.remove('active');
    $('placeHint').hidden = true;
    renderTemplates(); refreshHits();
  }
  function tplPointAt(e) {
    const w = toWorld(e.clientX, e.clientY), c = pxToCells(w.x, w.y);
    return S.grid.snap && !(e.altKey || e.shiftKey) ? { x: snapHalf(c.x), y: snapHalf(c.y) } : c;
  }
  function updatePreview(e) {
    const pt = tplPointAt(e);
    if (preview && preview.x === pt.x && preview.y === pt.y) return;
    preview = { ...placing, id: '__preview', x: pt.x, y: pt.y };
    scheduleFrame(() => { renderTemplates(); refreshHits(); });
  }
  function cleanTemplate(tp) {
    if (!tp || typeof tp !== 'object' || !TPL_KINDS[tp.kind]) return null;
    const pos = (v, d) => { const n = num(v, d); return n > 0 ? Math.min(n, 10000) : d; };
    return {
      id: typeof tp.id === 'string' && tp.id !== '__preview' ? tp.id : uid(),
      kind: tp.kind,
      name: String(tp.name || '').slice(0, 40),
      color: HEX.test(tp.color) ? tp.color : '#f97316',
      x: num(tp.x, 0), y: num(tp.y, 0),
      angle: mod(num(tp.angle, 0), 360),
      r: pos(tp.r, 20), t: pos(tp.t, 5), l: pos(tp.l, 30), w: pos(tp.w, 5),
    };
  }

  // ------------------------------------------------------------------ labels: library panel
  let lblEdSwatches;
  function nextLblColor() {
    const used = new Set(S.labels.map((l) => l.color.toLowerCase()));
    return LABEL_CYCLE.find((c) => !used.has(c)) || LABEL_CYCLE[S.labels.length % LABEL_CYCLE.length];
  }
  function renderLabelLib() {
    if (lblDrag) return; // never pull the chip out from under a drag
    const lib = $('lblLib');
    lib.replaceChildren();
    $('lblCount').textContent = S.labels.length ? `(${S.labels.length})` : '';
    if (!S.labels.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = 'No labels yet. Create one below.';
      lib.appendChild(p);
    }
    for (const lb of S.labels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lbl' + (lb.id === selectedLblId ? ' on' : '');
      b.dataset.id = lb.id;
      b.style.setProperty('--c', lb.color);
      b.style.setProperty('--ink', inkFor(lb.color));
      const n = lblUses(lb.id).length;
      b.title = `Drag onto a token${n ? ` · on ${n} token${n === 1 ? '' : 's'}` : ''} · click to edit`;
      b.setAttribute('aria-label', `${lb.name}${n ? `, on ${n} token${n === 1 ? '' : 's'}` : ''}`);
      b.append(lb.name);
      if (n) {
        const c = document.createElement('span');
        c.className = 'n';
        c.textContent = n;
        b.appendChild(c);
      }
      lib.appendChild(b);
    }
    const have = new Set(S.labels.map((l) => l.name.toLowerCase()));
    $('lblCommonBtn').hidden = COMMON_LABELS.every(([n]) => have.has(n.toLowerCase()));
    renderLabelEdit();
  }
  function renderLabelEdit() {
    const lb = lblById(selectedLblId);
    $('lblEdit').hidden = !lb;
    if (!lb) return;
    setIfIdle($('lblEdName'), lb.name);
    lblEdSwatches.set(lb.color);
    const n = lblUses(lb.id).length;
    $('lblEdUse').textContent = n ? `On ${n} token${n === 1 ? '' : 's'}` : 'Not on any token';
    $('lblEdClear').hidden = !n;
  }
  function selectLabel(id) {
    if (id !== selectedLblId) { editSnap = null; editPushed = false; }
    selectedLblId = id;
    renderLabelLib();
  }
  // a label or a token's labels changed: redraw everything that shows them
  function labelsChanged() { renderTokens(); changed(); }

  function addLabel() {
    const inp = $('lblNewName');
    const name = inp.value.trim().slice(0, 30);
    if (!name) { inp.focus(); return toast('Type a name for the label first.'); }
    const dup = S.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (dup) { inp.value = ''; selectLabel(dup.id); return toast(`“${dup.name}” is already in your labels.`); }
    pushHistory();
    S.labels.push({ id: uid(), name, color: lblNewColor });
    inp.value = '';
    lblNewColor = nextLblColor();
    $('lblNewColor').value = lblNewColor;
    labelsChanged();
  }
  function addCommonLabels() {
    const have = new Set(S.labels.map((l) => l.name.toLowerCase()));
    const add = COMMON_LABELS.filter(([n]) => !have.has(n.toLowerCase()));
    if (!add.length) return;
    pushHistory();
    for (const [name, color] of add) S.labels.push({ id: uid(), name, color });
    lblNewColor = nextLblColor();
    $('lblNewColor').value = lblNewColor;
    labelsChanged();
    toast(`Added ${add.length} labels. Drag one onto a token.`);
  }
  function editLabel(fn) {
    const lb = lblById(selectedLblId);
    if (!lb) return;
    beginEdit();
    fn(lb);
    labelsChanged();
  }
  function deleteLabel(id) {
    const lb = lblById(id);
    if (!lb) return;
    const n = lblUses(id).length;
    pushHistory();
    S.labels = S.labels.filter((l) => l.id !== id);
    pruneTokenLabels();
    if (selectedLblId === id) selectedLblId = null;
    labelsChanged();
    toast(`Deleted “${lb.name}”${n ? ` and took it off ${n} token${n === 1 ? '' : 's'}` : ''} (Ctrl+Z brings it back)`, 3200);
  }
  function clearLabelEverywhere(id) {
    const lb = lblById(id), uses = lblUses(id);
    if (!lb || !uses.length) return;
    pushHistory();
    for (const t of uses) t.labels = t.labels.filter((x) => x !== id);
    labelsChanged();
    toast(`Took “${lb.name}” off ${uses.length} token${uses.length === 1 ? '' : 's'}`);
  }

  // ------------------------------------------------------------------ labels: on tokens
  function applyLabel(id, tokenIds, where = '') {
    const lb = lblById(id);
    if (!lb) return;
    const ts = tokenIds.map(byId).filter(Boolean);
    if (!ts.length) return toast(where ? `Nobody is in ${where}` : 'Drop it on a token');
    const fresh = ts.filter((t) => !t.labels.includes(id));
    if (!fresh.length) return toast(ts.length === 1 ? `${ts[0].name} already has “${lb.name}”` : `They all already have “${lb.name}”`);
    pushHistory();
    for (const t of fresh) t.labels.push(id);
    labelsChanged();
    for (const t of fresh) { // little pop on the new pill
      const pill = tokenEl(t.id)?.querySelector(`.cond[data-id="${CSS.escape(id)}"]`);
      if (pill) pill.classList.add('pop');
    }
    toast(fresh.length === 1 ? `${lb.name} → ${fresh[0].name}` : `${lb.name} → ${fresh.length} tokens${where ? ' in ' + where : ''}`);
  }
  function removeTokenLabel(tokenId, id) {
    const t = byId(tokenId);
    if (!t || !t.labels.includes(id)) return;
    pushHistory();
    t.labels = t.labels.filter((x) => x !== id);
    labelsChanged();
  }

  // ------------------------------------------------------------------ labels: drag from the sidebar
  // Drop targets: a token (on the map, in the list, in the template card), the token card,
  // or an area template (on the map, in the list, its card) = every token inside it.
  const lblGhost = document.createElement('div');
  lblGhost.className = 'lbl-ghost';
  lblGhost.hidden = true;
  let lastLblDragEnd = 0;
  function lblTargetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const tok = el.closest('#tokenLayer .token, #bubbleLayer .bubble, #tokenList li[data-id], #tplEdHits .chip');
    const tokId = tok ? tok.dataset.id : selectedId && el.closest('#editor') ? selectedId : null;
    if (tokId && byId(tokId)) return { ids: [tokId], what: byId(tokId).name };
    const tpl = el.closest('#tplSvg .tpl:not(.preview), #tplList li[data-id]');
    const tplId = tpl ? tpl.dataset.id : selectedTplId && el.closest('#tplEditor') ? selectedTplId : null;
    if (tplId && tplById(tplId)) return { ids: hitsFor(tplId).map((t) => t.id), tplId, what: tplTitle(tplById(tplId)) };
    return null;
  }
  function markLblTarget(tg) {
    for (const el of document.querySelectorAll('.drop-target')) el.classList.remove('drop-target');
    if (!tg) return;
    for (const id of tg.ids) {
      const el = tokenEl(id);
      if (el) el.classList.add('drop-target');
      const li = $('tokenList').querySelector(`li[data-id="${CSS.escape(id)}"]`);
      if (li) li.classList.add('drop-target');
    }
    const g = tg.tplId && tplSvg.querySelector(`.tpl[data-id="${CSS.escape(tg.tplId)}"]`);
    if (g) g.classList.add('drop-target');
  }
  function moveLblDrag(e) {
    const d = lblDrag;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
      const lb = lblById(d.id);
      if (!lb) return;
      d.started = true;
      d.hint = document.createElement('span');
      d.hint.className = 'hint';
      lblGhost.replaceChildren(lblPill(lb), d.hint);
      lblGhost.hidden = false;
      document.body.style.setProperty('--drop', lb.color);
      document.body.classList.add('lbl-dragging');
      d.chip.classList.add('dragging');
    }
    lblGhost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY - 10}px)`;
    const tg = lblTargetAt(e.clientX, e.clientY);
    const key = tg ? (tg.tplId || '') + ':' + tg.ids.join(',') : '';
    if (key === d.key) return;
    d.key = key;
    markLblTarget(tg);
    let hint = 'Drop on a token or an area', ok = false;
    if (tg && tg.tplId) {
      ok = tg.ids.length > 0;
      hint = ok ? `${tg.ids.length} token${tg.ids.length === 1 ? '' : 's'} in ${tg.what}` : `Nobody in ${tg.what}`;
    } else if (tg) {
      ok = !byId(tg.ids[0]).labels.includes(d.id);
      hint = ok ? tg.what : `${tg.what} already has it`;
    }
    d.hint.textContent = hint;
    lblGhost.classList.toggle('ok', ok);
  }
  function endLblDrag(e, cancel = false) {
    const d = lblDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    lblDrag = null;
    try { d.chip.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    if (!d.started) return; // just a click: the click handler opens the label for editing
    lastLblDragEnd = performance.now();
    lblGhost.hidden = true;
    document.body.classList.remove('lbl-dragging');
    d.chip.classList.remove('dragging');
    markLblTarget(null);
    const tg = cancel ? null : lblTargetAt(e.clientX, e.clientY);
    if (tg) applyLabel(d.id, tg.ids, tg.tplId ? tg.what : '');
    else renderLabelLib();
  }

  // ------------------------------------------------------------------ sticky notes
  // A note either sticks to the map (moves with it, and grows/shrinks gently as you zoom so it stays
  // readable) or is pinned to the screen (stays put while you pan and zoom).
  const PIN_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2h5M6.5 2v4L4 9h8L9.5 6V2M8 9v5"/></svg>';
  const noteEls = new Map(); // id -> element (reused so typing never loses focus)
  const noteById = (id) => S.notes.find((n) => n.id === id);
  const noteScale = () => clamp(Math.sqrt(S.view.z), 0.65, 1.6); // on-screen size of a map note at this zoom

  function noteBtn(cls, label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  }
  function buildNoteEl(n) {
    const id = n.id;
    const el = document.createElement('div');
    el.className = 'note';
    el.dataset.id = id;
    const bar = document.createElement('div');
    bar.className = 'note-bar';
    bar.title = 'Drag to move';
    const colorBtn = noteBtn('note-btn note-color', 'Note color');
    colorBtn.appendChild(document.createElement('span'));
    const grip = document.createElement('span');
    grip.className = 'note-grip';
    const pin = noteBtn('note-btn note-pin', 'Pin to the screen');
    pin.innerHTML = PIN_SVG;
    const del = noteBtn('note-btn note-del', 'Delete note');
    del.textContent = '×';
    bar.append(colorBtn, grip, pin, del);
    const menu = document.createElement('div');
    menu.className = 'note-colors';
    menu.hidden = true;
    for (const [name, c] of NOTE_COLORS) {
      const b = noteBtn('', name);
      b.dataset.color = c;
      b.style.setProperty('--c', c);
      menu.appendChild(b);
    }
    const ta = document.createElement('textarea');
    ta.className = 'note-text';
    ta.placeholder = 'Type a note…';
    ta.maxLength = 4000;
    ta.setAttribute('aria-label', 'Note text');
    const rs = document.createElement('div');
    rs.className = 'note-resize';
    rs.title = 'Drag to resize';
    el.append(bar, menu, ta, rs);

    bar.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) startNoteDrag(e, id, 'move'); });
    rs.addEventListener('pointerdown', (e) => startNoteDrag(e, id, 'resize'));
    for (const h of [bar, rs]) {
      h.addEventListener('pointermove', moveNoteDrag);
      h.addEventListener('pointerup', endNoteDrag);
      h.addEventListener('pointercancel', endNoteDrag);
    }
    colorBtn.addEventListener('click', () => { const open = menu.hidden; closeNoteMenus(); menu.hidden = !open; });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-color]');
      if (b) setNoteColor(id, b.dataset.color);
    });
    pin.addEventListener('click', () => toggleNotePin(id));
    del.addEventListener('click', () => deleteNote(id));
    ta.addEventListener('pointerdown', () => bringNoteToFront(id));
    ta.addEventListener('focus', () => { if (!editPushed) editSnap = snapshot(); });
    ta.addEventListener('blur', () => { editPushed = false; editSnap = null; });
    ta.addEventListener('input', () => {
      const note = noteById(id);
      if (!note) return;
      beginEdit(); // one undo step per typing session
      note.text = ta.value;
      renderNoteList(); changed();
    });
    noteEls.set(id, el);
    return el;
  }
  function syncNoteEl(el, n) {
    el.style.setProperty('--paper', n.color);
    el.style.setProperty('--paper-2', shade(n.color, -0.09));
    el.classList.toggle('pinned', n.pinned);
    el.style.width = n.w + 'px';
    el.style.height = n.h + 'px';
    if (n.pinned) { // keep it inside the window even if the window got smaller
      el.style.left = clamp(n.x, 0, Math.max(0, viewport.clientWidth - n.w)) + 'px';
      el.style.top = clamp(n.y, 0, Math.max(0, viewport.clientHeight - 30)) + 'px';
    } else {
      const p = cellsToPx(n.x, n.y);
      el.style.left = p.x + 'px';
      el.style.top = p.y + 'px';
    }
    const ta = el.querySelector('.note-text');
    if (document.activeElement !== ta && ta.value !== n.text) ta.value = n.text;
    ta.readOnly = !!rp;
    const pin = el.querySelector('.note-pin');
    pin.setAttribute('aria-pressed', String(n.pinned));
    pin.title = n.pinned ? 'Unpin: stick it back onto the map' : 'Pin to the screen (stays put while you pan and zoom)';
    for (const b of el.querySelectorAll('.note-colors button')) b.classList.toggle('on', b.dataset.color === n.color);
  }
  function renderNotes() {
    for (const [parent, list] of [[noteLayer, S.notes.filter((n) => !n.pinned)], [noteHud, S.notes.filter((n) => n.pinned)]]) {
      const els = list.map((n) => noteEls.get(n.id) || buildNoteEl(n));
      if (els.length !== parent.children.length || els.some((el, i) => parent.children[i] !== el)) parent.replaceChildren(...els);
      els.forEach((el, i) => syncNoteEl(el, list[i]));
    }
    for (const id of noteEls.keys()) if (!noteById(id)) noteEls.delete(id);
    viewport.classList.toggle('hide-notes', !S.showNotes);
  }
  function renderNoteList() {
    const list = $('noteList');
    list.replaceChildren();
    $('noteCount').textContent = S.notes.length ? `(${S.notes.length})` : '';
    list.hidden = !S.notes.length;
    $('clearNotesBtn').hidden = !S.notes.length;
    for (const n of S.notes) {
      const li = document.createElement('li');
      li.dataset.id = n.id;
      const sw = document.createElement('span');
      sw.className = 'note-sw';
      sw.style.setProperty('--c', n.color);
      const nm = document.createElement('span');
      nm.className = 'nm';
      const first = n.text.trim().split('\n')[0];
      nm.textContent = first || 'Empty note';
      if (!first) nm.classList.add('empty');
      li.append(sw, nm);
      if (n.pinned) {
        const p = document.createElement('span');
        p.className = 'note-pinned';
        p.title = 'Pinned to the screen';
        p.innerHTML = PIN_SVG;
        li.appendChild(p);
      }
      const del = document.createElement('button');
      del.className = 'icon-btn del';
      del.title = 'Delete note';
      del.setAttribute('aria-label', `Delete note ${first}`);
      del.textContent = '×';
      li.appendChild(del);
      list.appendChild(li);
    }
  }
  function closeNoteMenus() { for (const m of document.querySelectorAll('.note-colors')) m.hidden = true; }
  function bringNoteToFront(id) {
    const n = noteById(id);
    if (!n || rp) return;
    const top = [...S.notes].reverse().find((m) => m.pinned === n.pinned);
    if (top === n) return; // already on top of its layer
    S.notes.splice(S.notes.indexOf(n), 1);
    S.notes.push(n);
    renderNotes(); changed();
  }
  function focusNote(id) {
    const el = noteEls.get(id);
    const ta = el && el.querySelector('.note-text');
    if (!ta) return;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function flashNote(id) {
    const el = noteEls.get(id);
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
  // at = world point for the note's top-left corner; default = centred in the view
  function addNote(at = null) {
    const z = S.view.z, sc = noteScale(), w = 200, h = 150;
    let tl = at;
    if (!tl) {
      const r = viewport.getBoundingClientRect();
      const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      tl = { x: c.x - (w * sc) / z / 2, y: c.y - (h * sc) / z / 2 };
    }
    const c = pxToCells(tl.x, tl.y);
    const n = { id: uid(), text: '', color: noteColor, x: c.x, y: c.y, w, h, pinned: false };
    // don't stack a new note exactly on top of another one
    const step = (24 * sc) / z / S.grid.size;
    for (let k = 0; k < 20 && S.notes.some((m) => !m.pinned && Math.abs(m.x - n.x) < step / 2 && Math.abs(m.y - n.y) < step / 2); k++) {
      n.x += step; n.y += step;
    }
    pushHistory();
    S.notes.push(n);
    if (!S.showNotes) { S.showNotes = true; $('showNotes').checked = true; }
    renderNotes(); renderNoteList(); changed();
    focusNote(n.id);
  }
  function deleteNote(id) {
    const i = S.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    const hadText = !!S.notes[i].text.trim();
    pushHistory();
    S.notes.splice(i, 1);
    renderNotes(); renderNoteList(); changed();
    if (hadText) toast('Note deleted (Ctrl+Z brings it back)');
  }
  function setNoteColor(id, color) {
    const n = noteById(id);
    closeNoteMenus();
    if (!n || n.color === color) return;
    pushHistory();
    n.color = color;
    renderNotes(); renderNoteList(); changed();
  }
  function toggleNotePin(id) {
    const n = noteById(id), el = noteEls.get(id);
    if (!n || !el) return;
    pushHistory();
    // keep it exactly where it is on screen, at the same on-screen size
    const r = el.getBoundingClientRect(), vr = viewport.getBoundingClientRect(), sc = noteScale();
    const k = n.pinned ? 1 / sc : sc;
    const w = clamp(Math.round(n.w * k), NOTE_MIN_W, NOTE_MAX), h = clamp(Math.round(n.h * k), NOTE_MIN_H, NOTE_MAX);
    if (!n.pinned) {
      Object.assign(n, { pinned: true, x: Math.round(r.left - vr.left), y: Math.round(r.top - vr.top), w, h });
    } else {
      const p = toWorld(r.left, r.top), c = pxToCells(p.x, p.y);
      Object.assign(n, { pinned: false, x: c.x, y: c.y, w, h });
    }
    S.notes.splice(S.notes.indexOf(n), 1);
    S.notes.push(n);
    renderNotes(); renderNoteList(); changed();
    toast(n.pinned ? 'Pinned to the screen: it stays put while you pan and zoom' : 'Stuck back onto the map');
  }
  function centerOnNote(n) {
    if (n.pinned) return;
    const r = viewport.getBoundingClientRect();
    const p = cellsToPx(n.x, n.y), k = noteScale() / S.view.z;
    S.view.x = r.width / 2 - (p.x + (n.w * k) / 2) * S.view.z;
    S.view.y = r.height / 2 - (p.y + (n.h * k) / 2) * S.view.z;
    applyView(); changed();
  }

  // move (by the top strip) or resize (by the corner)
  function startNoteDrag(e, id, kind) {
    if (e.button !== 0 || placing || calibrating || noteDrag || rp) return;
    const n = noteById(id);
    if (!n) return;
    e.preventDefault();
    closeNoteMenus();
    bringNoteToFront(id);
    const handle = e.currentTarget;
    noteDrag = {
      kind, id, handle, el: noteEls.get(id), pointerId: e.pointerId, sx: e.clientX, sy: e.clientY,
      x: n.x, y: n.y, w: n.w, h: n.h, before: snapshot(), moved: false,
    };
    try { handle.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  }
  function moveNoteDrag(e) {
    const d = noteDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) { d.moved = true; d.el.classList.add('dragging'); }
    const n = noteById(d.id);
    if (!n) return;
    if (d.kind === 'move') {
      const k = n.pinned ? 1 : S.view.z * S.grid.size;
      n.x = d.x + dx / k;
      n.y = d.y + dy / k;
    } else {
      const sc = n.pinned ? 1 : noteScale();
      n.w = clamp(Math.round(d.w + dx / sc), NOTE_MIN_W, NOTE_MAX);
      n.h = clamp(Math.round(d.h + dy / sc), NOTE_MIN_H, NOTE_MAX);
    }
    syncNoteEl(d.el, n);
  }
  function endNoteDrag(e) {
    const d = noteDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    noteDrag = null;
    try { d.handle.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    d.el.classList.remove('dragging');
    const n = noteById(d.id);
    if (!n) return;
    if (d.moved) {
      if (n.pinned) { // store where it actually ended up (kept on screen)
        n.x = clamp(Math.round(n.x), 0, Math.max(0, viewport.clientWidth - n.w));
        n.y = clamp(Math.round(n.y), 0, Math.max(0, viewport.clientHeight - 30));
      }
      pushHistory(d.before);
      changed();
    } else if (d.kind === 'move' && e.type === 'pointerup') {
      focusNote(d.id); // a plain click on the strip: start typing
    }
  }

  // ------------------------------------------------------------------ speech & thought bubbles
  // A token can have one bubble: { kind: 'speech' | 'thought', text }. It hangs above the token and
  // follows it around. You type straight into the bubble, and a line only counts (one undo step, one
  // recorded move) when you finish it: Enter or click away. Esc cancels.
  const BUBBLE_MAX = 500;
  const SAY_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11v7.5H8l-3.5 2.8v-2.8h-2Z"/></svg>';
  const THINK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 9.6a2.6 2.6 0 0 1-.7-5.1 3.3 3.3 0 0 1 6.2-.6 2.5 2.5 0 0 1 2.3 4.2 2.3 2.3 0 0 1-3.2 1.5 2.6 2.6 0 0 1-4.6 0Z"/><circle cx="4.2" cy="12.2" r="1.1"/><circle cx="2.6" cy="14.2" r=".6"/></svg>';
  // plain-text editing where the browser has it; otherwise paste is cleaned up by hand below
  const PLAIN_EDIT = (() => {
    const d = document.createElement('div');
    try { d.contentEditable = 'plaintext-only'; } catch { return 'true'; }
    return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
  })();
  const bubbleEls = new Map(); // token id -> element (reused so typing never loses focus)
  let bubbleEdit = null;       // { id, kind, cancel } while a bubble is being typed in
  const bubbleKind = (k) => (k === 'thought' ? 'thought' : 'speech');
  function bubbleText(s) {
    return String(s || '').replace(/ /g, ' ').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, BUBBLE_MAX);
  }
  const bubbleInput = (id) => { const el = bubbleEls.get(id); return el ? el.querySelector('.bubble-text') : null; };

  function buildBubbleEl(id) {
    const el = document.createElement('div');
    el.className = 'bubble';
    el.dataset.id = id;
    const box = document.createElement('div');
    box.className = 'bubble-box';
    const shape = document.createElement('div');
    shape.className = 'bubble-shape';
    const body = document.createElement('div');
    body.className = 'bubble-body';
    const txt = document.createElement('div');
    txt.className = 'bubble-text';
    txt.setAttribute('role', 'textbox');
    txt.setAttribute('aria-multiline', 'true');
    body.appendChild(txt);
    const t1 = document.createElement('i'), t2 = document.createElement('i');
    t1.className = 'bt bt1';
    t2.className = 'bt bt2';
    shape.append(body, t1, t2);
    const tools = document.createElement('div');
    tools.className = 'bubble-tools';
    const kindBtn = noteBtn('bubble-btn bubble-kind', 'Make it a thought');
    const del = noteBtn('bubble-btn bubble-del', 'Remove bubble');
    del.textContent = '×';
    tools.append(kindBtn, del);
    box.append(shape, tools);
    el.appendChild(box);

    // the buttons must not take focus away from the text you're typing
    for (const b of [kindBtn, del]) b.addEventListener('pointerdown', (e) => e.preventDefault());
    kindBtn.addEventListener('click', () => toggleBubbleKind(id));
    del.addEventListener('click', () => removeBubble(id));
    // a click anywhere on the bubble (not just on the words) starts typing
    el.addEventListener('pointerdown', (e) => {
      if (rp || e.target === txt || e.target.closest('.bubble-tools')) return;
      e.preventDefault();
      if (document.activeElement !== txt) { txt.focus({ preventScroll: true }); caretToEnd(txt); }
    });
    txt.addEventListener('focus', () => {
      if (!bubbleEdit || bubbleEdit.id !== id) {
        const t = byId(id);
        bubbleEdit = { id, kind: t && t.bubble ? t.bubble.kind : 'speech', cancel: false };
      }
      el.classList.add('editing');
    });
    txt.addEventListener('blur', () => finishBubble(id));
    txt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); txt.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); if (bubbleEdit) bubbleEdit.cancel = true; txt.blur(); }
    });
    txt.addEventListener('input', () => {
      if (!txt.textContent) txt.replaceChildren(); // drop a stray <br> so the hint shows again
      el.classList.toggle('is-empty', !txt.textContent.trim());
    });
    txt.addEventListener('paste', (e) => {
      e.preventDefault();
      const s = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      document.execCommand('insertText', false, s.slice(0, BUBBLE_MAX));
    });
    txt.addEventListener('drop', (e) => e.preventDefault());
    bubbleEls.set(id, el);
    return el;
  }
  function caretToEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges(); sel.addRange(r);
  }
  function positionBubble(t) {
    const el = bubbleEls.get(t.id);
    if (!el) return;
    const p = cellsToPx(t.x, t.y);
    el.style.left = p.x + (t.size * S.grid.size) / 2 + 'px';
    el.style.top = p.y + 'px';
  }
  function syncBubbleEl(el, t) {
    const editing = !!bubbleEdit && bubbleEdit.id === t.id;
    const kind = editing ? bubbleEdit.kind : t.bubble.kind;
    const txt = el.querySelector('.bubble-text');
    if (document.activeElement !== txt) {
      const s = t.bubble ? t.bubble.text : '';
      if (txt.textContent !== s) txt.textContent = s;
    }
    el.classList.toggle('thought', kind === 'thought');
    el.classList.toggle('is-empty', !txt.textContent.trim());
    txt.contentEditable = rp ? 'false' : PLAIN_EDIT;
    txt.dataset.ph = kind === 'thought' ? `What is ${t.name} thinking?` : `What does ${t.name} say?`;
    txt.setAttribute('aria-label', `${t.name} ${kind === 'thought' ? 'thinks' : 'says'}`);
    const kb = el.querySelector('.bubble-kind');
    if (kb.dataset.kind !== kind) {
      kb.dataset.kind = kind;
      kb.innerHTML = kind === 'thought' ? SAY_SVG : THINK_SVG;
      const label = kind === 'thought' ? 'Make it speech' : 'Make it a thought';
      kb.title = label;
      kb.setAttribute('aria-label', label);
    }
    positionBubble(t);
  }
  // pop = replay stepping forward: bubbles that are new or say something new pop in
  function renderBubbles(pop = false) {
    if (bubbleEdit && !byId(bubbleEdit.id)) bubbleEdit = null;
    const els = [];
    for (const t of S.tokens) {
      if (!t.bubble && !(bubbleEdit && bubbleEdit.id === t.id)) continue;
      const fresh = !bubbleEls.has(t.id);
      const el = bubbleEls.get(t.id) || buildBubbleEl(t.id);
      syncBubbleEl(el, t);
      const sig = t.bubble ? t.bubble.kind + '\n' + t.bubble.text : '';
      if (pop && (fresh || el.dataset.sig !== sig)) {
        el.classList.remove('b-pop');
        void el.offsetWidth;
        el.classList.add('b-pop');
      }
      el.dataset.sig = sig;
      els.push(el);
    }
    // only touch the DOM order when it changed: moving the element you're typing in would blur it
    if (els.length !== bubbleLayer.children.length || els.some((el, i) => bubbleLayer.children[i] !== el)) bubbleLayer.replaceChildren(...els);
    const keep = new Set(els);
    for (const [id, el] of bubbleEls) if (!keep.has(el)) bubbleEls.delete(id);
  }
  // start typing a line for a token (opens its bubble, or a new one)
  function openBubble(id, kind = null) {
    if (rp) return;
    const t = byId(id);
    if (!t) return;
    if (bubbleEdit && bubbleEdit.id !== id) {
      const cur = bubbleInput(bubbleEdit.id);
      if (cur && document.activeElement === cur) cur.blur(); else bubbleEdit = null;
    }
    bubbleEdit = { id, kind: kind ? bubbleKind(kind) : t.bubble ? t.bubble.kind : 'speech', cancel: false };
    renderBubbles();
    const txt = bubbleInput(id);
    if (!txt) return;
    txt.focus({ preventScroll: true });
    // select what's there, so typing straight away replaces it with the next line
    const r = document.createRange();
    r.selectNodeContents(txt);
    const sel = getSelection();
    sel.removeAllRanges(); sel.addRange(r);
  }
  function finishBubble(id) {
    const ed = bubbleEdit;
    if (!ed || ed.id !== id) return;
    bubbleEdit = null;
    const el = bubbleEls.get(id), t = byId(id);
    if (el) el.classList.remove('editing');
    if (!t) { renderBubbles(); return; }
    const old = t.bubble || null;
    let next = old;
    if (!ed.cancel) {
      const text = bubbleText(el ? el.querySelector('.bubble-text').innerText : '');
      next = text ? { kind: ed.kind, text } : null;
    }
    if (JSON.stringify(old) === JSON.stringify(next)) { renderBubbles(); return; }
    pushHistory();
    if (next) t.bubble = next; else delete t.bubble;
    renderBubbles(); renderTokenList(); renderEditor(); changed();
  }
  function toggleBubbleKind(id) {
    if (rp) return;
    if (bubbleEdit && bubbleEdit.id === id) { // still typing: it switches when you finish the line
      bubbleEdit.kind = bubbleEdit.kind === 'thought' ? 'speech' : 'thought';
      renderBubbles();
      return;
    }
    const t = byId(id);
    if (!t || !t.bubble) return;
    pushHistory();
    t.bubble = { kind: t.bubble.kind === 'thought' ? 'speech' : 'thought', text: t.bubble.text };
    renderBubbles(); renderTokenList(); changed();
  }
  function removeBubble(id) {
    if (rp) return;
    if (bubbleEdit && bubbleEdit.id === id) {
      bubbleEdit = null; // so leaving the text doesn't save it
      const txt = bubbleInput(id);
      if (txt && document.activeElement === txt) txt.blur();
    }
    const t = byId(id);
    if (t && t.bubble) {
      pushHistory();
      delete t.bubble;
      renderTokenList(); renderEditor(); changed();
    }
    renderBubbles();
  }
  function clearBubbles() {
    if (rp) return;
    const talking = S.tokens.filter((t) => t.bubble);
    if (!talking.length) return;
    pushHistory();
    for (const t of talking) delete t.bubble;
    renderBubbles(); renderTokenList(); renderEditor(); changed();
    toast(`${talking.length === 1 ? 'Bubble' : `${talking.length} bubbles`} cleared (Ctrl+Z brings ${talking.length === 1 ? 'it' : 'them'} back)`);
  }

  // ------------------------------------------------------------------ encounter recording
  // Like a chess score sheet: no timing, just the list of moves. Every finished action (anything
  // that would autosave) is compared with the last recorded state, and the difference becomes one
  // move with a plain-English description. Text fields count as one move when you leave them.
  const REC_KINDS = ['tokens', 'templates', 'labels', 'notes'];
  let recTimer = 0, recSaveTimer = 0, rpSpeed = 1000;

  function recNow() { // the parts of the scene an encounter is made of
    const o = JSON.parse(snapshot());
    o.grid = { ...S.grid };
    o.hitRule = S.hitRule;
    o.map = S.map ? S.map.id : null;
    return o;
  }
  const recKey = () => snapshot() + JSON.stringify(S.grid) + S.hitRule + (S.map ? S.map.id : '');

  function diffColl(a, b) {
    const before = new Map(a.map((o) => [o.id, o]));
    const seen = new Set();
    const add = [], del = [], set = [];
    for (const o of b) {
      seen.add(o.id);
      const p = before.get(o.id);
      if (!p) { add.push(o); continue; }
      const ch = {};
      for (const k of new Set([...Object.keys(p), ...Object.keys(o)])) {
        // a key that's missing counts as null: a bubble that goes away is stored as bubble: null
        if (k !== 'id' && JSON.stringify(p[k] ?? null) !== JSON.stringify(o[k] ?? null)) ch[k] = o[k] ?? null;
      }
      if (Object.keys(ch).length) set.push({ id: o.id, ...ch });
    }
    for (const id of before.keys()) if (!seen.has(id)) del.push(id);
    if (!add.length && !del.length && !set.length) return null;
    const c = {};
    if (add.length) c.add = add;
    if (del.length) c.del = del;
    if (set.length) c.set = set;
    return c;
  }
  // order is ignored on purpose: bringing a token to the front isn't a move
  function diffState(a, b) {
    const d = {};
    for (const k of REC_KINDS) { const c = diffColl(a[k] || [], b[k] || []); if (c) d[k] = c; }
    if (JSON.stringify(a.grid) !== JSON.stringify(b.grid)) d.grid = b.grid;
    if (a.hitRule !== b.hitRule) d.hitRule = b.hitRule;
    if ((a.map || null) !== (b.map || null)) d.map = b.map || null;
    return Object.keys(d).length ? d : null;
  }
  function applyDiff(st, d) {
    const out = { ...st };
    for (const k of REC_KINDS) {
      const c = d && d[k];
      if (!c || typeof c !== 'object') continue;
      const del = new Set(Array.isArray(c.del) ? c.del : []);
      const list = (Array.isArray(st[k]) ? st[k] : []).filter((o) => o && !del.has(o.id));
      for (const p of Array.isArray(c.set) ? c.set : []) {
        if (!p || typeof p !== 'object') continue;
        const i = list.findIndex((o) => o.id === p.id);
        if (i >= 0) list[i] = { ...list[i], ...p };
      }
      if (Array.isArray(c.add)) list.push(...c.add.filter((o) => o && typeof o === 'object'));
      out[k] = list;
    }
    if (d && d.grid && typeof d.grid === 'object') out.grid = d.grid;
    if (d && typeof d.hitRule === 'string') out.hitRule = d.hitRule;
    if (d && 'map' in d) out.map = d.map;
    return out;
  }

  // ---- move descriptions ("Goblin 1: C4 → F6 (15 ft)")
  const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const cellName = (x, y) => {
    const cx = Math.floor(x + 1e-6), cy = Math.floor(y + 1e-6);
    return cx >= 0 && cy >= 0 ? colName(cx) + (cy + 1) : 'off-grid';
  };
  const snip = (text, n = 40) => { const t = String(text || '').trim().split('\n')[0]; return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  // a spoken line, kept whole (line breaks shown as " / ")
  const spoken = (text, n = 300) => { const t = String(text || '').trim().replace(/\s*\n+\s*/g, ' / '); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  function nameList(names, max = 4) {
    if (names.length <= 1) return names[0] || '';
    if (names.length > max) return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  function distText(dx, dy) {
    const sq = Math.round(squaresBetween(dx, dy) * 10) / 10;
    return S.grid.feet > 0 ? `${Math.round(sq * S.grid.feet * 10) / 10} ft` : `${sq} sq`;
  }
  function tplCatches(tp, tokens) {
    const g = tplGeom(tp), bb = tplBBox(g);
    return tokens.filter((t) => tokenInTpl(t.x, t.y, t.size, g, bb)).map((t) => t.name);
  }
  function describeStep(a, b, d) {
    const out = [];
    const lblName = (id) => ((b.labels.find((l) => l.id === id) || a.labels.find((l) => l.id === id) || {}).name || 'a label');
    const q = (n) => (snip(n && n.text) ? `“${snip(n.text)}”` : '(empty)');
    if (d.tokens) {
      const c = d.tokens;
      const was = new Map(a.tokens.map((t) => [t.id, t])), now = new Map(b.tokens.map((t) => [t.id, t]));
      if (c.add) out.push(`Added ${nameList(c.add.map((t) => t.name))}`);
      if (c.del) out.push(`Removed ${nameList(c.del.map((id) => was.get(id).name))}`);
      const gained = new Map(), lost = new Map(), hushed = [];
      const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
      for (const p of c.set || []) {
        const w = was.get(p.id), t = now.get(p.id);
        if ('x' in p || 'y' in p) out.push(`${t.name}: ${cellName(w.x, w.y)} → ${cellName(t.x, t.y)} (${distText(t.x - w.x, t.y - w.y)})`);
        if ('name' in p) out.push(`${w.name} renamed to ${t.name}`);
        if ('size' in p) out.push(`${t.name} is now ${(SIZES.find((s) => s.v === t.size) || { label: 'a new size' }).label}`);
        if ('color' in p) out.push(`${t.name} changed color`);
        if ('img' in p) out.push(t.img ? `${t.name} got a new picture` : `${t.name}’s picture removed`);
        if ('labels' in p) {
          const wl = w.labels || [], tl = t.labels || [];
          for (const id of tl) if (!wl.includes(id)) push(gained, id, t.name);
          for (const id of wl) if (!tl.includes(id)) push(lost, id, t.name);
        }
        if ('bubble' in p) {
          if (t.bubble) out.push(`${t.name} ${t.bubble.kind === 'thought' ? 'thinks' : 'says'}: “${spoken(t.bubble.text)}”`);
          else if (w.bubble) hushed.push(w);
        }
      }
      if (hushed.length === 1) out.push(`${hushed[0].name}’s ${hushed[0].bubble.kind === 'thought' ? 'thought' : 'speech'} bubble removed`);
      else if (hushed.length) out.push(`Bubbles cleared: ${nameList(hushed.map((t) => t.name), 6)}`);
      for (const [id, names] of gained) out.push(`${nameList(names)} ${names.length > 1 ? 'are' : 'is'} now ${lblName(id)}`);
      for (const [id, names] of lost) out.push(`${nameList(names)} ${names.length > 1 ? 'are' : 'is'} no longer ${lblName(id)}`);
    }
    if (d.templates) {
      const c = d.templates;
      const was = new Map(a.templates.map((t) => [t.id, t]));
      const catches = (tp) => { const n = tplCatches(tp, b.tokens); return n.length ? ` — catches ${nameList(n, 6)}` : ' — nobody caught'; };
      for (const tp of c.add || []) out.push(`${tplTitle(tp)} placed${catches(tp)}`);
      for (const id of c.del || []) out.push(`${tplTitle(was.get(id))} removed`);
      for (const p of c.set || []) {
        const tp = b.templates.find((t) => t.id === p.id);
        if ('name' in p) out.push(`${tplTitle(was.get(p.id))} renamed to ${tplTitle(tp)}`);
        const what = [];
        if ('x' in p || 'y' in p) what.push('moved');
        if ('angle' in p) what.push(`turned to ${Math.round(tp.angle)}°`);
        if (['r', 't', 'l', 'w', 'kind'].some((k) => k in p)) what.push(`now ${describeTpl(tp)}`);
        if ('color' in p) what.push('recolored');
        if (what.length) out.push(`${tplTitle(tp)} ${what.join(', ')}${what.length > 1 || what[0] !== 'recolored' ? catches(tp) : ''}`);
      }
    }
    if (d.notes) {
      const c = d.notes;
      const was = new Map(a.notes.map((n) => [n.id, n]));
      for (const n of c.add || []) out.push(`Note added: ${q(n)}`);
      for (const id of c.del || []) out.push(`Note removed: ${q(was.get(id))}`);
      for (const p of c.set || []) {
        const n = b.notes.find((x) => x.id === p.id);
        if ('text' in p) out.push(`Note edited: ${q(n)}`);
        else if ('pinned' in p) out.push(`Note ${n.pinned ? 'pinned to the screen' : 'stuck back on the map'}: ${q(n)}`);
        else if ('x' in p || 'y' in p) out.push(`Note moved: ${q(n)}`);
        else if ('color' in p) out.push(`Note recolored: ${q(n)}`);
        else if ('w' in p || 'h' in p) out.push(`Note resized: ${q(n)}`);
      }
    }
    if (d.labels) {
      const c = d.labels;
      const was = new Map(a.labels.map((l) => [l.id, l]));
      if (c.add) out.push(c.add.length > 3 ? `Added ${c.add.length} labels` : `New label${c.add.length > 1 ? 's' : ''}: ${nameList(c.add.map((l) => l.name))}`);
      for (const id of c.del || []) out.push(`Label deleted: ${was.get(id).name}`);
      for (const p of c.set || []) {
        const now = b.labels.find((l) => l.id === p.id);
        if ('name' in p) out.push(`Label ${was.get(p.id).name} renamed to ${now.name}`);
        else if ('color' in p) out.push(`Label ${now.name} recolored`);
      }
    }
    if ('map' in d) out.push(d.map ? `Map changed to ${S.map ? S.map.name : 'another map'}` : 'Map removed');
    if (d.grid) out.push('Grid adjusted');
    if (d.hitRule) out.push(`Hit rule changed to: ${({ touch: 'any part of its space', half: 'half of one of its squares', center: 'its center point' })[d.hitRule] || d.hitRule}`);
    return out.length ? out : ['Changes made'];
  }

  // ---- recording
  function recordSoon() {
    if (rec && !recTimer) recTimer = setTimeout(() => recordCommit(), 0);
  }
  function keepRecImages(tokens) {
    for (const t of tokens) if (t.img && S.images[t.img] && !rec.images[t.img]) rec.images[t.img] = S.images[t.img];
  }
  function recordCommit(force = false) {
    clearTimeout(recTimer); recTimer = 0;
    if (!rec || rp) return;
    if (!force) {
      if (drag || noteDrag || lblDrag) return; // they report back when they finish
      const ae = document.activeElement;
      // still typing in a field: it becomes one move when you leave the field
      if (ae && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file)$/.test(ae.type)))) return;
    }
    const key = recKey();
    if (key === rec.key && !rec.undos) return;
    rec.key = key;
    const cur = recNow();
    // Ctrl+Z takes moves back out of the recording, like taking back a move in chess
    // One move can be several undo steps (a note is added, then typed in), so look back for the
    // nearest recorded position the scene is in again, and drop the moves after it.
    let taken = 0;
    if (rec.undos > 0) {
      const last = rec.states.length - 1;
      for (let k = last - 1; k >= Math.max(0, last - 20); k--) {
        if (diffState(rec.states[k], cur)) continue;
        taken = last - k;
        rec.steps.length = k;
        rec.states.length = k + 1;
        break;
      }
    }
    rec.undos = 0;
    const prev = rec.states[rec.states.length - 1];
    const d = diffState(prev, cur);
    if (d) {
      if (cur.map && !rec.maps[cur.map] && S.map) rec.maps[cur.map] = { name: S.map.name, blob: S.map.blob };
      keepRecImages(cur.tokens);
      rec.steps.push({ desc: describeStep(prev, cur, d), d });
      rec.states.push(cur);
    }
    if (d || taken) {
      renderRecUI(); saveRecSoon();
      if (taken && !d) toast(taken === 1 ? 'Undo: that move is out of the recording' : `Undo: ${taken} moves are out of the recording`);
    }
  }
  function recRecord(r, active) {
    return { active, title: r.title, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt || null, start: r.states[0], steps: r.steps, images: r.images, maps: r.maps };
  }
  function saveRecSoon() { clearTimeout(recSaveTimer); recSaveTimer = setTimeout(() => saveRecNow(), 400); }
  async function saveRecNow() { // keeps a recording safe across reloads
    clearTimeout(recSaveTimer);
    if (!storageOk) return;
    const r = rec || lastRec;
    const entries = { rec: r ? recRecord(r, !!rec) : null };
    // the scene goes in the same write, so after a reload the two always agree
    if (!rp) { clearTimeout(saveTimer); entries.state = stateRecord(); }
    try { await idb.setMany(entries); } catch (err) { storageFailed(err); }
  }
  function startRecording() {
    if (rec || rp) return;
    if (lastRec && !lastRec.saved && !confirm('Your last recording hasn’t been saved to a file yet. Start a new one anyway? The old one will be replaced.')) return;
    const st = recNow(), now = new Date();
    const title = S.map ? S.map.name.replace(/\.[^.]+$/, '') : 'Encounter';
    rec = {
      title, name: `${title} · ${now.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`,
      startedAt: now.toISOString(), states: [st], steps: [], images: {}, maps: {}, undos: 0, key: recKey(),
    };
    if (st.map) rec.maps[st.map] = { name: S.map.name, blob: S.map.blob };
    keepRecImages(st.tokens);
    lastRec = null;
    renderRecUI(); saveRecNow();
    toast('Recording. Every move is captured until you press Stop.', 3200);
  }
  async function stopRecording({ save = true } = {}) {
    if (!rec) return;
    recordCommit(true);
    const r = rec;
    rec = null;
    r.endedAt = new Date().toISOString();
    if (!r.steps.length) {
      lastRec = null;
      renderRecUI(); saveRecNow();
      return toast('Recording stopped. Nothing was moved, so there was nothing to save.', 3500);
    }
    lastRec = r;
    renderRecUI(); await saveRecNow();
    if (save) await saveEncounterFile(r);
  }
  async function encounterData(r, forFile) {
    const maps = {};
    for (const [id, m] of Object.entries(r.maps)) maps[id] = forFile ? { name: m.name, image: await blobToDataUrl(m.blob) } : m;
    return {
      app: APP_ID, kind: 'encounter', version: 1, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt || null,
      maps, images: r.images, start: r.states[0], steps: r.steps,
    };
  }
  async function saveEncounterFile(r) {
    try {
      toast('Preparing encounter file…', 0);
      const data = await encounterData(r, true);
      const dt = new Date(r.startedAt), pad = (n) => String(n).padStart(2, '0');
      const stamp = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}${pad(dt.getMinutes())}`;
      const base = `${r.title || 'Encounter'} ${stamp}`.replace(/[\\/:*?"<>|]+/g, '_');
      downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${base}.encounter.json`);
      r.saved = true;
      toast(`Encounter saved to your downloads (${r.steps.length} move${r.steps.length === 1 ? '' : 's'})`, 3200);
    } catch (err) {
      console.error(err);
      toast('Could not save the encounter file.', 4000, true);
    }
  }
  function renderMoveList(ol, steps, startLine) {
    const mk = (i, lines) => {
      const li = document.createElement('li');
      li.dataset.i = i;
      const n = document.createElement('span');
      n.className = 'mv-n';
      n.textContent = String(i);
      const body = document.createElement('div');
      body.className = 'mv-body';
      for (const l of lines.slice(0, 4)) {
        const d = document.createElement('div');
        d.textContent = l;
        body.appendChild(d);
      }
      if (lines.length > 4) {
        const d = document.createElement('div');
        d.className = 'more';
        d.textContent = `+${lines.length - 4} more`;
        d.title = lines.slice(4).join('\n');
        body.appendChild(d);
      }
      li.append(n, body);
      return li;
    };
    ol.replaceChildren(mk(0, [startLine]), ...steps.map((s, k) => mk(k + 1, s.desc)));
  }
  function renderRecUI() {
    const on = !!rec;
    $('recIdle').hidden = on;
    $('recActive').hidden = !on;
    $('recPill').hidden = !on;
    document.body.classList.toggle('recording', on);
    if (on) {
      const n = rec.steps.length, t = `${n} move${n === 1 ? '' : 's'}`;
      $('recCount').textContent = t;
      $('recPillCount').textContent = t;
      $('recPill').title = n ? 'Last move: ' + rec.steps[n - 1].desc.join('; ') : 'No moves yet';
      const ol = $('recList');
      renderMoveList(ol, rec.steps, 'Start of the encounter');
      ol.scrollTop = ol.scrollHeight;
    }
    $('recLast').hidden = on || !lastRec;
    if (lastRec && !on) {
      const n = lastRec.steps.length;
      $('recLastInfo').textContent = `${n} move${n === 1 ? '' : 's'} · ${new Date(lastRec.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
    }
  }
  async function loadRecording() { // resume after a reload
    let r = null;
    try { r = await idb.get('rec'); } catch { r = null; }
    if (r && r.start && Array.isArray(r.steps)) {
      const states = [r.start];
      for (const s of r.steps) states.push(applyDiff(states[states.length - 1], s.d));
      const obj = { title: r.title, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt, states, steps: r.steps, images: r.images || {}, maps: r.maps || {}, undos: 0, key: '' };
      if (r.active) {
        rec = obj;
        toast(`Still recording (${obj.steps.length} move${obj.steps.length === 1 ? '' : 's'} so far)`, 3500);
        recordSoon();
      } else {
        lastRec = obj;
        lastRec.saved = true;
      }
    }
    renderRecUI();
  }

  // ------------------------------------------------------------------ replay (read-only viewer)
  const rpSvg = $('rpSvg');
  async function startReplay(data) {
    if (!data || !data.start || typeof data.start !== 'object' || !Array.isArray(data.steps)) {
      return toast('That encounter file is damaged.', 4000, true);
    }
    if (rec) {
      if (!confirm('You’re recording right now. Stop and save that recording, then watch this one?')) return;
      await stopRecording();
    }
    let stash;
    if (rp) { // switching replays: keep your own scene tucked away
      clearTimeout(rp.timer);
      stash = rp.stash;
    } else {
      stopPlacing();
      if (calibrating) stopCalibrate();
      select(null); selectTpl(null); selectLabel(null);
      await saveState(); // your scene is safe in autosave before we borrow the map
      stash = {
        tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes,
        grid: S.grid, hitRule: S.hitRule, map: S.map, view: { ...S.view },
      };
    }
    const states = [data.start];
    for (const s of data.steps) states.push(applyDiff(states[states.length - 1], (s && s.d) || {}));
    const steps = data.steps.map((s) => ({
      desc: Array.isArray(s && s.desc) && s.desc.length ? s.desc.map(String) : ['Changes made'],
      d: (s && s.d) || {},
    }));
    rp = {
      name: String(data.name || 'Encounter'), states, steps, maps: (data.maps && typeof data.maps === 'object') ? data.maps : {},
      blobs: new Map(), i: -1, mapId: undefined, seq: 0, playing: false, timer: 0, stash,
    };
    S.images = { ...S.images, ...cleanImages(data.images) };
    document.body.classList.add('replaying');
    tokenLayer.replaceChildren();
    $('rpBar').hidden = false;
    $('rpPanel').hidden = false;
    $('rpInfo').textContent = `${rp.name} · ${steps.length} move${steps.length === 1 ? '' : 's'}`;
    renderMoveList($('rpList'), steps, startSummary());
    $('sidebar').querySelector('.scroll').scrollTop = 0;
    await showStep(0, { fit: true });
    toast('Replay loaded. Press play, or step with the arrow keys.', 3000);
  }
  function startSummary() {
    const st = rp.states[0];
    const c = (arr, w) => (Array.isArray(arr) && arr.length ? `${arr.length} ${w}${arr.length === 1 ? '' : 's'}` : null);
    const parts = [c(st.tokens, 'token'), c(st.templates, 'template'), c(st.notes, 'note')].filter(Boolean);
    return `Start: ${parts.length ? parts.join(', ') : 'an empty map'}`;
  }
  function rpMapBlob(id) {
    if (rp.blobs.has(id)) return rp.blobs.get(id);
    const m = rp.maps[id];
    let blob = null;
    if (m && m.blob instanceof Blob) blob = m.blob;
    else if (m && typeof m.image === 'string' && m.image.startsWith('data:image/')) blob = dataUrlToBlob(m.image);
    rp.blobs.set(id, blob);
    return blob;
  }
  function clearMap() {
    if (S.map && S.map.url) URL.revokeObjectURL(S.map.url);
    S.map = null;
    mapImg.removeAttribute('src');
    document.body.classList.remove('has-map');
    renderGrid(); renderMapInfo();
  }
  async function showStep(i, { fit = false } = {}) {
    if (!rp) return;
    i = clamp(i, 0, rp.states.length - 1);
    const seq = ++rp.seq;
    const st = rp.states[i];
    const mapId = st.map || null;
    if (mapId !== rp.mapId) {
      const blob = mapId && rpMapBlob(mapId);
      try {
        if (blob) await setMap({ id: mapId, name: (rp.maps[mapId] && rp.maps[mapId].name) || 'Map', blob }, { fit });
        else clearMap();
      } catch (err) { console.warn(err); clearMap(); }
      if (!rp || seq !== rp.seq) return;
      rp.mapId = mapId;
    } else if (fit) fitMap();
    const forward = i === rp.i + 1; // one step forward: new tokens pop in, hit rings pulse
    rp.i = i;
    S.grid = cleanGrid(st.grid);
    S.hitRule = HIT_RULES.includes(st.hitRule) ? st.hitRule : 'touch';
    S.labels = cleanLabels(st.labels);
    S.tokens = (Array.isArray(st.tokens) ? st.tokens : []).map(cleanToken).filter(Boolean);
    for (const t of S.tokens) if (t.img && !S.images[t.img]) t.img = null;
    S.templates = (Array.isArray(st.templates) ? st.templates : []).map(cleanTemplate).filter(Boolean);
    S.notes = (Array.isArray(st.notes) ? st.notes : []).map(cleanNote).filter(Boolean);
    renderGrid(); updateUnits(); renderTemplates();
    syncReplayTokens(forward);
    renderBubbles(forward);
    refreshHits(null, !forward);
    renderNotes();
    drawReplayTrail();
    renderReplayUI();
  }
  // reuse token elements so moves glide instead of jumping
  function syncReplayTokens(popNew) {
    const have = new Map([...tokenLayer.children].map((el) => [el.dataset.id, el]));
    const keep = new Set();
    for (const t of S.tokens) {
      keep.add(t.id);
      const sig = JSON.stringify([t.name, t.color, t.size, t.img, tokenLbls(t).map((l) => l.name + l.color)]);
      const old = have.get(t.id);
      if (old && old.dataset.sig === sig) { positionTokenEl(old, t); continue; }
      const el = buildTokenEl(t);
      el.dataset.sig = sig;
      if (old) { // same token with a new look: start from where it was so a move still glides
        el.style.left = old.style.left;
        el.style.top = old.style.top;
        old.replaceWith(el);
        void el.offsetWidth;
        positionTokenEl(el, t);
      } else {
        if (popNew) el.classList.add('rp-new');
        tokenLayer.appendChild(el);
      }
    }
    for (const [id, el] of have) if (!keep.has(id)) el.remove();
    world.classList.toggle('hide-names', !S.showNames);
    world.classList.toggle('hide-labels', !S.showLabels);
  }
  // where moved tokens came from, and where removed ones were
  function drawReplayTrail() {
    rpSvg.replaceChildren();
    if (!rp || rp.i < 1) return;
    const c = rp.steps[rp.i - 1].d.tokens;
    if (!c) return;
    const prev = new Map((rp.states[rp.i - 1].tokens || []).map((t) => [t.id, t]));
    const half = (t) => (num(t.size, 1) * S.grid.size) / 2;
    const center = (t) => { const p = cellsToPx(num(t.x, 0), num(t.y, 0)); return { x: p.x + half(t), y: p.y + half(t) }; };
    const color = (t) => (HEX.test(t.color) ? t.color : '#ffffff');
    for (const p of Array.isArray(c.set) ? c.set : []) {
      if (!p || (!('x' in p) && !('y' in p))) continue;
      const was = prev.get(p.id), now = byId(p.id);
      if (!was || !now) continue;
      const a = center(was), b = center(now);
      rpSvg.append(
        svgEl('circle', { class: 'rp-from', cx: a.x, cy: a.y, r: half(was) * 0.9, stroke: color(now) }),
        svgEl('line', { class: 'rp-path', x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: color(now) }),
      );
    }
    for (const id of Array.isArray(c.del) ? c.del : []) {
      const was = prev.get(id);
      if (!was) continue;
      const a = center(was), r = half(was) * 0.9, k = r * 0.42;
      rpSvg.append(
        svgEl('circle', { class: 'rp-gone', cx: a.x, cy: a.y, r, stroke: color(was) }),
        svgEl('path', { class: 'rp-gone-x', d: `M${a.x - k} ${a.y - k}L${a.x + k} ${a.y + k}M${a.x + k} ${a.y - k}L${a.x - k} ${a.y + k}`, stroke: color(was) }),
      );
    }
  }
  function renderReplayUI() {
    if (!rp) return;
    const n = rp.steps.length, i = rp.i;
    $('rpCount').textContent = i === 0 ? `Start · ${n} move${n === 1 ? '' : 's'}` : `Move ${i} of ${n}`;
    const scrub = $('rpScrub');
    scrub.max = String(n);
    scrub.value = String(i);
    const lines = i === 0 ? [startSummary()] : rp.steps[i - 1].desc;
    const desc = $('rpDesc');
    desc.replaceChildren(...lines.slice(0, 3).map((l) => { const d = document.createElement('div'); d.textContent = l; return d; }));
    if (lines.length > 3) {
      const d = document.createElement('div');
      d.className = 'more';
      d.textContent = `+${lines.length - 3} more (see the list in the sidebar)`;
      desc.appendChild(d);
    }
    $('rpPlay').classList.toggle('playing', rp.playing);
    $('rpPlay').setAttribute('aria-label', rp.playing ? 'Pause' : 'Play');
    $('rpPlay').title = rp.playing ? 'Pause (Space)' : 'Play (Space)';
    $('rpFirst').disabled = $('rpPrev').disabled = i === 0;
    $('rpLast').disabled = $('rpNext').disabled = i === n;
    for (const li of $('rpList').children) {
      const on = +li.dataset.i === i;
      li.classList.toggle('on', on);
      if (on) li.scrollIntoView({ block: 'nearest' });
    }
  }
  function setPlaying(on) {
    if (!rp) return;
    clearTimeout(rp.timer);
    rp.playing = on;
    if (on) {
      const last = rp.states.length - 1;
      if (rp.i >= last) showStep(0); // at the end: play again from the start
      const tick = () => {
        if (!rp || !rp.playing) return;
        if (rp.i >= last) { setPlaying(false); return; }
        showStep(rp.i + 1);
        rp.timer = setTimeout(tick, rpSpeed);
      };
      rp.timer = setTimeout(tick, rp.i === 0 ? 500 : 150);
    }
    renderReplayUI();
  }
  function rpGo(i) { if (!rp) return; setPlaying(false); showStep(i); }
  async function exitReplay() {
    if (!rp) return;
    clearTimeout(rp.timer);
    const st = rp.stash;
    rp = null;
    document.body.classList.remove('replaying');
    $('rpBar').hidden = true;
    $('rpPanel').hidden = true;
    rpSvg.replaceChildren();
    Object.assign(S, { tokens: st.tokens, templates: st.templates, labels: st.labels, notes: st.notes, grid: st.grid, hitRule: st.hitRule });
    try {
      if (st.map) await setMap(st.map, { fit: false }); else clearMap();
    } catch (err) { console.warn(err); clearMap(); }
    S.view = st.view;
    applyView();
    tokenLayer.replaceChildren();
    syncGridInputs(); updateUnits(); renderGrid(); renderMapInfo();
    renderTemplates(); renderTokens(); renderTplList(); renderTplEditor(); renderNotes(); renderNoteList();
    toast('Back to your own map');
  }

  // ------------------------------------------------------------------ pointer: pan, drag tokens, calibrate
  function showGuides(t, d, free) {
    const target = S.grid.snap && !free ? snapCells(t.x, t.y, t.size) : { x: t.x, y: t.y };
    const w = t.size * S.grid.size;
    const o = cellsToPx(d.startX, d.startY), p = cellsToPx(target.x, target.y);
    Object.assign(originGhost.style, { display: 'block', left: o.x + 'px', top: o.y + 'px', width: w + 'px', height: w + 'px' });
    if (S.grid.snap && !free) Object.assign(snapGhost.style, { display: 'block', left: p.x + 'px', top: p.y + 'px', width: w + 'px', height: w + 'px' });
    else snapGhost.style.display = 'none';
    moveLine.style.display = 'block';
    moveLine.setAttribute('x1', o.x + w / 2); moveLine.setAttribute('y1', o.y + w / 2);
    moveLine.setAttribute('x2', p.x + w / 2); moveLine.setAttribute('y2', p.y + w / 2);
    const sq = Math.round(squaresBetween(target.x - d.startX, target.y - d.startY) * 10) / 10;
    const ft = S.grid.feet > 0 ? ` · ${Math.round(sq * S.grid.feet * 10) / 10} ft` : '';
    moveLabel.textContent = `${sq} sq${ft}`;
    const cur = cellsToPx(t.x, t.y);
    Object.assign(moveLabel.style, { display: 'block', left: cur.x + w / 2 + 'px', top: cur.y - 8 / S.view.z + 'px' });
    return target;
  }
  function hideGuides() {
    originGhost.style.display = snapGhost.style.display = moveLabel.style.display = moveLine.style.display = 'none';
  }

  function onPointerDown(e) {
    if (drag || e.target.closest('.hud')) return;
    if (e.target.closest('.note, .bubble') && !placing && !calibrating && !rp) return; // notes and bubbles handle their own pointer events
    const ae = document.activeElement;
    if (ae && ae !== document.body && (!viewport.contains(ae) || ae.closest('.note, .bubble'))) ae.blur();
    const w = toWorld(e.clientX, e.clientY);
    // while watching a replay everything is read-only: dragging anywhere just pans
    const tokEl = rp ? null : e.target.closest('.token');
    const handleEl = rp ? null : e.target.closest('.tpl-handle');
    const tplEl = !rp && !tokEl && !handleEl ? e.target.closest('.tpl:not(.preview)') : null;

    if (placing && e.button === 0 && !spaceDown) {
      // drop the template; cones and lines keep the button held to aim
      const pt = tplPointAt(e);
      pushHistory();
      const tp = cleanTemplate({ ...placing, id: uid(), x: pt.x, y: pt.y });
      S.templates.push(tp);
      const aim = tp.kind === 'line' || tp.kind === 'cone';
      placing = null; preview = null;
      viewport.classList.remove('placing');
      $('tplPlaceBtn').classList.remove('active');
      $('placeHint').hidden = true;
      selectTpl(tp.id);
      refreshHits();
      drag = aim
        ? { kind: 'tpl-rotate', id: tp.id, placed: true, moved: false }
        : { kind: 'tpl-move', id: tp.id, startX: tp.x, startY: tp.y, px: w.x, py: w.y, placed: true, moved: false };
    } else if (placing && e.button === 2) {
      stopPlacing();
      return;
    } else if (calibrating && e.button === 0) {
      drag = { kind: 'calibrate', sx: w.x, sy: w.y, ex: w.x, ey: w.y };
      updateCalibRect();
    } else if (e.button === 2) {
      if (tokEl) select(tokEl.dataset.id);
      else if (tplEl) selectTpl(tplEl.dataset.id);
      return;
    } else if (handleEl && e.button === 0 && !spaceDown) {
      drag = { kind: 'tpl-rotate', id: handleEl.dataset.id, before: snapshot(), moved: false };
    } else if (tokEl && e.button === 0 && !spaceDown) {
      const t = byId(tokEl.dataset.id);
      if (!t) return;
      select(t.id);
      bringToFront(t.id);
      drag = { kind: 'token', id: t.id, el: tokEl, startX: t.x, startY: t.y, px: w.x, py: w.y, before: snapshot(), moved: false };
    } else if (tplEl && e.button === 0 && !spaceDown && tplEl.dataset.id === selectedTplId) {
      const tp = tplById(selectedTplId);
      drag = { kind: 'tpl-move', id: tp.id, startX: tp.x, startY: tp.y, px: w.x, py: w.y, before: snapshot(), moved: false };
    } else if (e.button === 0 || e.button === 1) {
      // Dragging an unselected template pans the map (so big persistent areas don't get
      // nudged by accident); a plain click on it selects it.
      drag = {
        kind: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y, moved: false,
        empty: !tokEl && !tplEl && e.button === 0, tpl: tplEl && e.button === 0 ? tplEl.dataset.id : null,
      };
      viewport.classList.add('panning');
    } else {
      return;
    }
    drag.pointerId = e.pointerId;
    try { viewport.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    e.preventDefault();
  }
  function onPointerMove(e) {
    if (!drag) {
      if (placing && e.pointerType !== 'touch') updatePreview(e);
      return;
    }
    if (e.pointerId !== drag.pointerId) return;
    if (drag.kind === 'tpl-move') {
      const w = toWorld(e.clientX, e.clientY);
      if (!drag.moved && Math.hypot(w.x - drag.px, w.y - drag.py) * S.view.z < 3) return;
      drag.moved = true;
      const tp = tplById(drag.id);
      let x = drag.startX + (w.x - drag.px) / S.grid.size, y = drag.startY + (w.y - drag.py) / S.grid.size;
      if (S.grid.snap && !(e.altKey || e.shiftKey)) { x = snapHalf(x); y = snapHalf(y); }
      tp.x = x; tp.y = y;
      scheduleFrame(() => { renderTemplates(); refreshHits(); });
    } else if (drag.kind === 'tpl-rotate') {
      const tp = tplById(drag.id);
      const w = toWorld(e.clientX, e.clientY), o = cellsToPx(tp.x, tp.y);
      if (Math.hypot(w.x - o.x, w.y - o.y) * S.view.z < 8) return; // too close to the origin to aim
      drag.moved = true;
      let ang = (Math.atan2(w.y - o.y, w.x - o.x) * 180) / Math.PI;
      if (S.grid.snap && !(e.altKey || e.shiftKey)) ang = Math.round(ang / 15) * 15;
      tp.angle = mod(Math.round(ang * 10) / 10, 360);
      scheduleFrame(() => { renderTemplates(); refreshHits(); renderTplEditor(); });
    } else if (drag.kind === 'pan') {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      S.view.x = drag.vx + dx;
      S.view.y = drag.vy + dy;
      applyView();
    } else if (drag.kind === 'token') {
      const w = toWorld(e.clientX, e.clientY);
      if (!drag.moved && Math.hypot(w.x - drag.px, w.y - drag.py) * S.view.z < 3) return;
      if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); }
      const t = byId(drag.id);
      t.x = drag.startX + (w.x - drag.px) / S.grid.size;
      t.y = drag.startY + (w.y - drag.py) / S.grid.size;
      positionTokenEl(drag.el, t);
      const target = showGuides(t, drag, e.altKey || e.shiftKey);
      const id = drag.id;
      scheduleFrame(() => refreshHits({ id, x: target.x, y: target.y }));
    } else if (drag.kind === 'calibrate') {
      const w = toWorld(e.clientX, e.clientY);
      drag.ex = w.x; drag.ey = w.y;
      updateCalibRect();
    }
  }
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    recordSoon(); // a change made just before this press (e.g. finishing a bubble) waited for it to end
    viewport.classList.remove('panning');
    try { viewport.releasePointerCapture(e.pointerId); } catch { /* already released */ }

    if (d.kind === 'pan') {
      if (d.moved) changed();
      else if (d.tpl) selectTpl(d.tpl);
      else if (d.empty) { select(null); selectTpl(null); }
    } else if (d.kind === 'token') {
      d.el.classList.remove('dragging');
      hideGuides();
      if (!d.moved) return;
      const t = byId(d.id);
      if (e.type !== 'pointercancel' && S.grid.snap && !e.altKey && !e.shiftKey) Object.assign(t, snapCells(t.x, t.y, t.size));
      positionTokenEl(d.el, t);
      cancelFrame();
      refreshHits();
      pushHistory(d.before);
      changed();
    } else if (d.kind === 'tpl-move' || d.kind === 'tpl-rotate') {
      cancelFrame();
      const tp = tplById(d.id);
      if (tp && d.kind === 'tpl-rotate' && d.moved) tplAngle = tp.angle; // next cone/line starts aimed the same way
      renderTemplates(); refreshHits(); renderTplList(); renderTplEditor();
      if (d.placed) {
        changed();
        if (!placedTipShown) { placedTipShown = true; toast('Selected template: drag to move · white handle aims · Delete removes', 3200); }
      } else if (d.moved) {
        pushHistory(d.before);
        changed();
      }
    } else if (d.kind === 'calibrate') {
      finishCalibrate(d);
    }
  }

  // ------------------------------------------------------------------ grid calibration
  function startCalibrate() {
    if (!S.map) return toast('Load a map first.');
    stopPlacing();
    calibrating = true;
    viewport.classList.add('calibrating');
    $('calibBtn').classList.add('active');
    const n = clamp(parseInt($('calibN').value, 10) || 1, 1, 50);
    $('calibHintN').textContent = `${n} × ${n}`;
    $('calibHint').hidden = false;
  }
  function stopCalibrate() {
    calibrating = false;
    viewport.classList.remove('calibrating');
    $('calibBtn').classList.remove('active');
    $('calibHint').hidden = true;
    calibRect.style.display = 'none';
  }
  function updateCalibRect() {
    const d = drag;
    const n = clamp(parseInt($('calibN').value, 10) || 1, 1, 50);
    const x = Math.min(d.sx, d.ex), y = Math.min(d.sy, d.ey);
    const w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
    const lw = 1.5 / S.view.z;
    Object.assign(calibRect.style, {
      display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px',
      backgroundImage: n > 1
        ? `linear-gradient(to right, rgba(226,173,85,.9) ${lw}px, transparent ${lw}px), linear-gradient(to bottom, rgba(226,173,85,.9) ${lw}px, transparent ${lw}px)`
        : 'none',
      backgroundSize: `${w / n}px ${h / n}px`,
    });
  }
  function finishCalibrate(d) {
    const n = clamp(parseInt($('calibN').value, 10) || 1, 1, 50);
    const x = Math.min(d.sx, d.ex), y = Math.min(d.sy, d.ey);
    const w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
    if (w * S.view.z < 8 || h * S.view.z < 8) {
      calibRect.style.display = 'none';
      return toast('Drag a box over the square(s) — that was too small.');
    }
    const size = (w + h) / 2 / n;
    S.grid.size = round2(size);
    S.grid.offX = round2(mod(x, size));
    S.grid.offY = round2(mod(y, size));
    S.grid.show = true;
    stopCalibrate();
    syncGridInputs(); gridChanged();
    toast(`Grid set to ${round2(size)} px squares. Nudge the offsets if it’s slightly off.`, 3500);
  }

  // ------------------------------------------------------------------ sidebar collapse
  function toggleSidebar(force) {
    const before = viewport.getBoundingClientRect().left;
    document.body.classList.toggle('collapsed', force);
    const after = viewport.getBoundingClientRect().left;
    S.view.x += before - after;
    applyView();
  }

  // ------------------------------------------------------------------ UI wiring
  function buildSwatches(container, onPick) {
    container.replaceChildren();
    for (const c of SWATCHES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.setProperty('--c', c);
      b.dataset.color = c;
      b.title = c;
      b.setAttribute('aria-label', `Color ${c}`);
      b.addEventListener('click', () => onPick(c));
      container.appendChild(b);
    }
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.className = 'swatch-custom';
    inp.title = 'Custom color';
    inp.addEventListener('input', () => onPick(inp.value));
    container.appendChild(inp);
    return {
      set(color) {
        for (const b of container.querySelectorAll('.swatch')) b.classList.toggle('on', b.dataset.color.toLowerCase() === color.toLowerCase());
        inp.value = color;
      },
    };
  }
  function fillSizeSelect(sel, value) {
    sel.replaceChildren(...SIZES.map((s) => new Option(s.label, String(s.v))));
    sel.value = String(value);
  }
  function updateAddPreview() {
    const pv = $('addPicPreview');
    pv.style.setProperty('--c', addColor);
    pv.style.setProperty('--ring', addImg ? addColor : shade(addColor, -0.38));
    pv.style.backgroundImage = addImg ? `url("${addImg}")` : '';
    $('addPicClear').hidden = !addImg;
  }

  function bindUI() {
    // map
    $('loadMapBtn').addEventListener('click', () => $('mapInput').click());
    $('emptyLoadBtn').addEventListener('click', () => $('mapInput').click());
    $('mapInput').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) handleFile(f);
    });
    $('pdfPage').addEventListener('change', (e) => changePdfPage(parseInt(e.target.value, 10)));
    $('blankBtn').addEventListener('click', createBlank);

    // grid
    const gridNum = (id, key, min) => $(id).addEventListener('input', (e) => {
      const v = num(e.target.value, NaN);
      if (!Number.isFinite(v) || (min != null && v < min)) return;
      S.grid[key] = v;
      gridChanged();
    });
    gridNum('gridSize', 'size', 2);
    gridNum('gridOffX', 'offX');
    gridNum('gridOffY', 'offY');
    gridNum('gridOpacity', 'opacity', 0);
    gridNum('gridWidth', 'width', 0.1);
    gridNum('gridFeet', 'feet', 0);
    $('gridColor').addEventListener('input', (e) => { S.grid.color = e.target.value; renderGrid(); changed(); });
    $('gridShow').addEventListener('change', (e) => { S.grid.show = e.target.checked; renderGrid(); changed(); });
    $('gridSnap').addEventListener('change', (e) => { S.grid.snap = e.target.checked; changed(); });
    $('gridDiag').addEventListener('change', (e) => { S.grid.diag = e.target.value; changed(); });
    $('calibBtn').addEventListener('click', () => (calibrating ? stopCalibrate() : startCalibrate()));
    $('calibN').addEventListener('input', () => {
      const n = clamp(parseInt($('calibN').value, 10) || 1, 1, 50);
      $('calibHintN').textContent = `${n} × ${n}`;
    });

    // add tokens
    addSwatches = buildSwatches($('addSwatches'), (c) => { addColor = c; addSwatches.set(c); updateAddPreview(); });
    addSwatches.set(addColor);
    fillSizeSelect($('addSize'), 1);
    $('addPicBtn').addEventListener('click', () => $('addPicInput').click());
    $('addPicInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try { addImg = await imageFileToToken(f); updateAddPreview(); } catch (err) { toast(err.message, 4000, true); }
    });
    $('addPicClear').addEventListener('click', () => { addImg = null; updateAddPreview(); });
    $('addBtn').addEventListener('click', addTokens);
    $('addName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTokens(); });
    $('addCount').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTokens(); });
    updateAddPreview();

    // token list
    $('tokenList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      if (e.target.closest('.del')) return deleteToken(li.dataset.id);
      const t = byId(li.dataset.id);
      select(t.id);
      centerOn(t);
    });
    $('showNames').addEventListener('change', (e) => {
      S.showNames = e.target.checked;
      world.classList.toggle('hide-names', !S.showNames);
      changed();
    });
    $('clearTokensBtn').addEventListener('click', () => {
      if (!S.tokens.length) return;
      if (!confirm(`Remove all ${S.tokens.length} tokens from the map? (Ctrl+Z can bring them back.)`)) return;
      pushHistory();
      S.tokens = [];
      selectedId = null;
      renderTokens(); changed();
    });

    // labels: library
    document.body.appendChild(lblGhost);
    $('lblNewColor').value = lblNewColor;
    $('lblNewColor').addEventListener('input', (e) => { lblNewColor = e.target.value; });
    $('lblNewBtn').addEventListener('click', addLabel);
    $('lblNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addLabel(); });
    $('lblCommonBtn').addEventListener('click', addCommonLabels);
    $('showLabels').addEventListener('change', (e) => {
      S.showLabels = e.target.checked;
      world.classList.toggle('hide-labels', !S.showLabels);
      changed();
    });
    const lib = $('lblLib');
    lib.addEventListener('pointerdown', (e) => {
      const chip = e.target.closest('.lbl[data-id]');
      if (!chip || e.button !== 0 || lblDrag) return;
      e.preventDefault(); // no text selection while dragging out of the sidebar
      lblDrag = { id: chip.dataset.id, chip, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false, key: null };
      try { chip.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    });
    lib.addEventListener('pointermove', (e) => { if (lblDrag && e.pointerId === lblDrag.pointerId) moveLblDrag(e); });
    lib.addEventListener('pointerup', (e) => endLblDrag(e));
    lib.addEventListener('pointercancel', (e) => endLblDrag(e, true));
    lib.addEventListener('lostpointercapture', (e) => endLblDrag(e, true));
    lib.addEventListener('click', (e) => {
      const chip = e.target.closest('.lbl[data-id]');
      if (!chip || performance.now() - lastLblDragEnd < 300) return;
      selectLabel(chip.dataset.id === selectedLblId ? null : chip.dataset.id);
    });

    // labels: edit the selected one
    const lblEdit = $('lblEdit');
    lblEdit.addEventListener('focusin', () => { if (!editPushed) editSnap = snapshot(); });
    lblEdit.addEventListener('focusout', () => { editPushed = false; editSnap = null; });
    lblEdSwatches = buildSwatches($('lblEdSwatches'), (c) => editLabel((lb) => { lb.color = c; }));
    $('lblEdName').addEventListener('input', (e) => {
      const v = e.target.value.trim().slice(0, 30);
      if (v) editLabel((lb) => { lb.name = v; });
    });
    $('lblEdName').addEventListener('blur', (e) => { const lb = lblById(selectedLblId); if (lb) e.target.value = lb.name; });
    $('lblEdName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('lblEdClear').addEventListener('click', () => clearLabelEverywhere(selectedLblId));
    $('lblEdDel').addEventListener('click', () => deleteLabel(selectedLblId));
    $('lblEdClose').addEventListener('click', () => selectLabel(null));

    // editor
    editor.addEventListener('focusin', () => { if (!editPushed) editSnap = snapshot(); });
    editor.addEventListener('focusout', () => { editPushed = false; editSnap = null; });
    edSwatches = buildSwatches($('edSwatches'), (c) => editSelected((t) => { t.color = c; }));
    fillSizeSelect($('edSize'), 1);
    $('edName').addEventListener('input', (e) => editSelected((t) => { t.name = e.target.value.slice(0, 40) || ' '; }));
    $('edName').addEventListener('change', (e) => {
      const t = byId(selectedId);
      if (t && !e.target.value.trim()) editSelected((tt) => { tt.name = 'Token'; });
    });
    $('edName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('edSize').addEventListener('change', (e) => editSelected((t) => {
      const ns = num(e.target.value, 1);
      // keep it centred on the same spot
      const cx = t.x + t.size / 2, cy = t.y + t.size / 2;
      t.size = ns;
      let x = cx - ns / 2, y = cy - ns / 2;
      if (S.grid.snap) ({ x, y } = snapCells(x, y, ns));
      t.x = x; t.y = y;
    }));
    $('edPicBtn').addEventListener('click', () => $('edPicInput').click());
    $('edPicInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const data = await imageFileToToken(f);
        pushHistory();
        editPushed = true;
        editSelected((t) => { t.img = registerImage(data); });
      } catch (err) { toast(err.message, 4000, true); }
    });
    $('edPicClear').addEventListener('click', () => editSelected((t) => { t.img = null; }));
    $('edAddLabel').addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id && selectedId) applyLabel(id, [selectedId]);
    });
    $('edLabels').addEventListener('click', (e) => {
      const x = e.target.closest('.x');
      if (x && selectedId) removeTokenLabel(selectedId, x.dataset.id);
    });
    $('edDup').addEventListener('click', duplicateSelected);
    $('edSay').addEventListener('click', () => openBubble(selectedId, 'speech'));
    $('edThink').addEventListener('click', () => openBubble(selectedId, 'thought'));
    $('edHush').addEventListener('click', () => removeBubble(selectedId));
    $('clearBubblesBtn').addEventListener('click', clearBubbles);
    $('edFront').addEventListener('click', () => { if (selectedId) bringToFront(selectedId); });
    $('edDel').addEventListener('click', () => { if (selectedId) deleteToken(selectedId); });
    $('edClose').addEventListener('click', () => select(null));

    // area templates: panel
    const shapes = $('tplShapes');
    for (const [kind, def] of Object.entries(TPL_KINDS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = kind;
      b.setAttribute('role', 'radio');
      b.append(tplIcon(kind), def.label);
      b.addEventListener('click', () => setTplKind(kind));
      shapes.appendChild(b);
    }
    setTplKind(tplKind);
    const presetSel = $('tplPreset');
    presetSel.replaceChildren(new Option('Choose a spell to place…', ''),
      ...TPL_PRESETS.map((p, i) => new Option(`${p.name} — ${describeTpl({ ...p, r: p.r || 0, t: p.t || 0, l: p.l || 0, w: p.w || 0 }).replace(/ (ft|sq)\b/g, ' ft')}`, String(i))));
    presetSel.addEventListener('change', () => {
      const p = TPL_PRESETS[+presetSel.value];
      presetSel.value = '';
      if (!p) return;
      applyPreset(p);
      startPlacing();
    });
    tplSwatches = buildSwatches($('tplSwatches'), (c) => { tplColor = c; tplSwatches.set(c); });
    tplSwatches.set(tplColor);
    $('tplPlaceBtn').addEventListener('click', () => (placing ? stopPlacing() : startPlacing()));
    for (const id of ['tplR', 'tplT', 'tplL', 'tplW', 'tplName']) {
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); startPlacing(); } });
    }
    $('tplList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      if (e.target.closest('.del')) return deleteTemplate(li.dataset.id);
      selectTpl(li.dataset.id);
      centerOnTpl(tplById(li.dataset.id));
    });
    $('hitRule').addEventListener('change', (e) => {
      S.hitRule = HIT_RULES.includes(e.target.value) ? e.target.value : 'touch';
      refreshHits(); renderTplList(); renderTplEditor(); changed();
    });
    $('clearTplBtn').addEventListener('click', () => {
      if (!S.templates.length) return;
      pushHistory();
      S.templates = [];
      selectedTplId = null;
      templatesChanged();
      toast('All templates removed (Ctrl+Z brings them back)');
    });
    viewport.addEventListener('pointerleave', () => {
      if (placing && preview) { preview = null; renderTemplates(); refreshHits(); }
    });

    // area templates: editor card
    tplEditor.addEventListener('focusin', () => { if (!editPushed) editSnap = snapshot(); });
    tplEditor.addEventListener('focusout', () => { editPushed = false; editSnap = null; });
    $('tplEdKind').replaceChildren(...Object.entries(TPL_KINDS).map(([k, d]) => new Option(d.label, k)));
    $('tplEdKind').addEventListener('change', (e) => editTpl((tp) => { tp.kind = e.target.value; }));
    $('tplEdName').addEventListener('input', (e) => editTpl((tp) => { tp.name = e.target.value.slice(0, 40); }));
    $('tplEdName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    for (const [id, key] of [['tplEdR', 'r'], ['tplEdT', 't'], ['tplEdL', 'l'], ['tplEdW', 'w']]) {
      $(id).addEventListener('input', (e) => {
        const v = num(e.target.value, NaN);
        if (v > 0) editTpl((tp) => { tp[key] = Math.min(v, 10000); });
      });
    }
    $('tplEdA').addEventListener('input', (e) => {
      const v = num(e.target.value, NaN);
      if (Number.isFinite(v)) editTpl((tp) => { tp.angle = mod(v, 360); });
    });
    tplEdSwatches = buildSwatches($('tplEdSwatches'), (c) => editTpl((tp) => { tp.color = c; }));
    $('tplEdHits').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip) select(chip.dataset.id);
    });
    $('tplEdDup').addEventListener('click', duplicateTemplate);
    $('tplEdDel').addEventListener('click', () => { if (selectedTplId) deleteTemplate(selectedTplId); });
    $('tplEdClose').addEventListener('click', () => selectTpl(null));

    // sticky notes
    const noteSw = $('noteSwatches');
    for (const [name, c] of NOTE_COLORS) {
      const b = noteBtn('note-swatch', `${name} note`);
      b.dataset.color = c;
      b.style.setProperty('--c', c);
      b.classList.toggle('on', c === noteColor);
      b.addEventListener('click', () => {
        noteColor = c;
        for (const x of noteSw.children) x.classList.toggle('on', x === b);
      });
      noteSw.appendChild(b);
    }
    $('noteAddBtn').addEventListener('click', () => addNote());
    $('noteHudBtn').addEventListener('click', () => { if (!rp) addNote(); });
    $('showNotes').addEventListener('change', (e) => { S.showNotes = e.target.checked; renderNotes(); changed(); });
    $('noteList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      if (e.target.closest('.del')) return deleteNote(li.dataset.id);
      const n = noteById(li.dataset.id);
      if (!S.showNotes) { S.showNotes = true; $('showNotes').checked = true; renderNotes(); changed(); }
      centerOnNote(n); flashNote(n.id); focusNote(n.id);
    });
    $('clearNotesBtn').addEventListener('click', () => {
      if (!S.notes.length) return;
      pushHistory();
      S.notes = [];
      renderNotes(); renderNoteList(); changed();
      toast('All notes removed (Ctrl+Z brings them back)');
    });
    // double-click an empty spot on the map: new note there
    viewport.addEventListener('dblclick', (e) => {
      // the map holds the pointer while you click, so the event lands on the map itself:
      // look at what's really under the cursor
      const hit = document.elementFromPoint(e.clientX, e.clientY) || e.target;
      if (rp || placing || calibrating || !viewport.contains(hit) || hit.closest('.hud, .note, .bubble')) return;
      const tok = hit.closest('.token');
      if (tok) { openBubble(tok.dataset.id); return; } // double-click a token to make it talk
      if (hit.closest('.tpl, .tpl-handle')) return;
      addNote(toWorld(e.clientX, e.clientY));
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.note-colors, .note-color')) closeNoteMenus(); }, true);
    window.addEventListener('resize', renderNotes); // keep pinned notes on screen
    // typing in a note near the edge must never scroll the map container itself
    for (const el of [viewport, noteHud]) el.addEventListener('scroll', () => { el.scrollLeft = 0; el.scrollTop = 0; });

    // encounter recording
    $('recStartBtn').addEventListener('click', startRecording);
    $('recStopBtn').addEventListener('click', () => stopRecording());
    $('recPillStop').addEventListener('click', () => stopRecording());
    $('recLastSave').addEventListener('click', () => { if (lastRec) saveEncounterFile(lastRec); });
    $('recLastWatch').addEventListener('click', async () => { if (lastRec) startReplay(await encounterData(lastRec, false)); });
    $('recLastDiscard').addEventListener('click', () => {
      if (lastRec && !lastRec.saved && !confirm('Discard the last recording? It hasn’t been saved to a file.')) return;
      lastRec = null;
      renderRecUI(); saveRecNow();
    });
    $('recOpenBtn').addEventListener('click', () => $('importInput').click());
    document.addEventListener('focusout', () => { if (rec) setTimeout(recordSoon, 0); }); // finished typing in a field

    // replay controls
    const rpBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); });
    rpBtn('rpFirst', () => rpGo(0));
    rpBtn('rpPrev', () => rpGo(rp.i - 1));
    rpBtn('rpPlay', () => setPlaying(!rp.playing));
    rpBtn('rpNext', () => rpGo(rp.i + 1));
    rpBtn('rpLast', () => rpGo(rp.steps.length));
    rpBtn('rpExit', exitReplay);
    rpBtn('rpExit2', exitReplay);
    $('rpScrub').addEventListener('input', (e) => rpGo(+e.target.value));
    $('rpScrub').addEventListener('change', (e) => e.target.blur());
    $('rpSpeed').addEventListener('change', (e) => { rpSpeed = +e.target.value || 1000; e.target.blur(); });
    $('rpList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-i]');
      if (li) rpGo(+li.dataset.i);
    });

    // scene
    $('exportBtn').addEventListener('click', exportScene);
    $('importBtn').addEventListener('click', () => $('importInput').click());
    $('importInput').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) importScene(f);
    });

    // view / hud
    $('zoomIn').addEventListener('click', () => zoomCenter(S.view.z * 1.25));
    $('zoomOut').addEventListener('click', () => zoomCenter(S.view.z / 1.25));
    $('zoomReset').addEventListener('click', () => zoomCenter(1));
    $('fitBtn').addEventListener('click', fitMap);
    $('collapseBtn').addEventListener('click', () => toggleSidebar(true));
    $('expandBtn').addEventListener('click', () => toggleSidebar(false));

    // pointer + wheel
    viewport.addEventListener('pointerdown', onPointerDown);
    viewport.addEventListener('pointermove', onPointerMove);
    viewport.addEventListener('pointerup', onPointerUp);
    viewport.addEventListener('pointercancel', onPointerUp);
    viewport.addEventListener('contextmenu', (e) => { if (!e.target.closest('.hud, .note-text, .bubble-text')) e.preventDefault(); });
    viewport.addEventListener('wheel', (e) => {
      if (e.target.closest('.hud')) return;
      const ta = e.target.closest('.note-text');
      if (ta && ta.scrollHeight > ta.clientHeight + 1) return; // let a long note scroll
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 33; else if (e.deltaMode === 2) dy *= 400;
      zoomAt(e.clientX, e.clientY, S.view.z * Math.exp(-clamp(dy, -300, 300) * 0.0015));
    }, { passive: false });

    // keyboard
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') e.preventDefault();
      if (e.key === ' ') { spaceDown = false; viewport.classList.remove('space'); }
    });
    window.addEventListener('blur', () => { spaceDown = false; viewport.classList.remove('space'); });

    // drag & drop files (map, scene, or a picture onto a token)
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); dragDepth++; dropOverlay.classList.add('show'); } });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropOverlay.classList.remove('show'); });
    window.addEventListener('drop', async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.remove('show');
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const tokEl = under && under.closest('.token');
      if (tokEl && isImage(file)) {
        try {
          const data = await imageFileToToken(file);
          select(tokEl.dataset.id);
          pushHistory(); editPushed = true;
          editSelected((t) => { t.img = registerImage(data); });
          toast('Token picture set');
        } catch (err) { toast(err.message, 4000, true); }
        return;
      }
      handleFile(file);
    });

    // paste an image as the map
    window.addEventListener('paste', (e) => {
      if (isTyping(e.target) || rp) return;
      const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      const f = item.getAsFile();
      loadMapFile(new File([f], 'Pasted image', { type: f.type }));
    });

    // flush autosave (and any recording) when leaving
    const flush = () => { if (rec) { recordCommit(true); saveRecNow(); } else saveState(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    window.addEventListener('pagehide', flush);
  }

  function onKeyDown(e) {
    if (e.key === 'Alt') { e.preventDefault(); return; } // stop Chrome focusing its menu after Alt-drag
    if (lblDrag && e.key === 'Escape') { endLblDrag({ pointerId: lblDrag.pointerId }, true); return; }
    if (isTyping(e.target)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (rp) {
      const viewKey = !(e.ctrlKey || e.metaKey || e.altKey) && ['f', 'F', 'g', 'G', 'n', 'N', 'l', 'L', '+', '=', '-', '_', '0', 'Tab'].includes(e.key);
      if (!viewKey) {
        const k = e.key;
        if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); rpGo(rp.i + 1); }
        else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); rpGo(rp.i - 1); }
        else if (k === 'Home') { e.preventDefault(); rpGo(0); }
        else if (k === 'End') { e.preventDefault(); rpGo(rp.steps.length); }
        else if (k === ' ') { e.preventDefault(); if (!e.repeat) setPlaying(!rp.playing); }
        else if (k === 'Escape') setPlaying(false);
        return; // everything else is read-only while watching
      }
    }
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (k === ' ') {
      if (!e.repeat) { spaceDown = true; viewport.classList.add('space'); }
      e.preventDefault();
      return;
    }
    if (mod) {
      const lk = k.toLowerCase();
      if (lk === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (lk === 'y') { e.preventDefault(); redo(); }
      else if (lk === 'd') { e.preventDefault(); if (selectedTplId) duplicateTemplate(); else duplicateSelected(); }
      return;
    }
    if (e.altKey) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) {
      e.preventDefault();
      const [dx, dy] = arrows[k];
      if (!nudgeTemplate(dx, dy) && !nudgeSelected(dx, dy)) { S.view.x -= dx * 80; S.view.y -= dy * 80; applyView(); changed(); }
      return;
    }
    switch (k) {
      case 'Delete': case 'Backspace':
        if (selectedTplId) { e.preventDefault(); deleteTemplate(selectedTplId); }
        else if (selectedId) { e.preventDefault(); deleteToken(selectedId); }
        break;
      case 'Enter':
        if (selectedId && !e.target.closest('button, a, summary, select')) { e.preventDefault(); openBubble(selectedId, e.shiftKey ? 'thought' : 'speech'); }
        break;
      case 'Escape':
        if (placing) stopPlacing();
        else if (calibrating) stopCalibrate();
        else { select(null); selectTpl(null); if (selectedLblId) selectLabel(null); }
        break;
      case 'l': case 'L':
        S.showLabels = !S.showLabels; $('showLabels').checked = S.showLabels;
        world.classList.toggle('hide-labels', !S.showLabels); changed();
        break;
      case 't': case 'T':
        if (placing) stopPlacing(); else startPlacing();
        break;
      case 'r': case 'R':
        rotateTemplate(e.shiftKey ? -15 : 15);
        break;
      case 'f': case 'F': fitMap(); break;
      case 'g': case 'G':
        S.grid.show = !S.grid.show; $('gridShow').checked = S.grid.show; renderGrid(); changed();
        break;
      case 'n': case 'N':
        S.showNames = !S.showNames; $('showNames').checked = S.showNames;
        world.classList.toggle('hide-names', !S.showNames); changed();
        break;
      case '+': case '=': zoomCenter(S.view.z * 1.25); break;
      case '-': case '_': zoomCenter(S.view.z / 1.25); break;
      case '0': zoomCenter(1); break;
      case 'Tab':
        if (!document.activeElement || document.activeElement === document.body) { e.preventDefault(); toggleSidebar(); }
        break;
      default:
    }
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    bindUI();
    let st = null, mapRec = null;
    try {
      [st, mapRec] = await Promise.all([idb.get('state'), idb.get('map')]);
    } catch (err) {
      storageFailed(err);
    }
    if (st) {
      S.grid = cleanGrid(st.grid);
      S.images = cleanImages(st.images);
      S.tokens = (Array.isArray(st.tokens) ? st.tokens : []).map(cleanToken).filter(Boolean);
      S.templates = (Array.isArray(st.templates) ? st.templates : []).map(cleanTemplate).filter(Boolean);
      S.labels = cleanLabels(st.labels);
      pruneTokenLabels();
      S.hitRule = HIT_RULES.includes(st.hitRule) ? st.hitRule : 'touch';
      S.showNames = !!st.showNames;
      S.showLabels = st.showLabels !== false;
      S.notes = (Array.isArray(st.notes) ? st.notes : []).map(cleanNote).filter(Boolean);
      S.showNotes = st.showNotes !== false;
      if (st.view && Number.isFinite(st.view.z)) S.view = { x: num(st.view.x, 0), y: num(st.view.y, 0), z: clamp(st.view.z, 0.03, 12) };
    }
    syncGridInputs();
    if (mapRec && mapRec.blob) {
      try {
        await setMap(mapRec, { fit: !(st && st.view) });
        if (!mapRec.id) saveMap(); // maps saved before ids existed: keep the new id
      } catch (err) { console.warn(err); }
    }
    renderMapInfo();
    renderGrid();
    updateUnits();
    renderTemplates();
    renderTokens();
    renderTplList();
    if (!st || !st.view || !S.map) fitMap(); else applyView();
    renderNotes(); renderNoteList();
    await loadRecording();
  }

  boot();
})();
