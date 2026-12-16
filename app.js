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
  function mkEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  // What we're running on. Both can change while the app is open: a laptop folds into a tablet, a tablet is turned.
  const finger = matchMedia('(pointer: coarse)');      // used mostly by touch
  const narrow = matchMedia('(max-width: 900px)');     // no room for the panel beside the map: it slides over it
  // messages name the key to press; on a touch screen it's a button
  const inTouch = (s) => (finger.matches ? s.replace('Ctrl+Z undoes it', 'Undo takes it back').replace('Ctrl+Z', 'Undo').replace('arrow keys', 'arrows') : s);

  // Buttons that open a hidden file input, and what to do with the file that's picked.
  function onPick(inputId, buttonIds, use) {
    const input = $(inputId);
    for (const id of buttonIds) $(id).addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const f = input.files[0];
      input.value = ''; // so the same file can be picked again
      if (f) use(f);
    });
  }
  const HEX = /^#[0-9a-f]{6}$/i;
  // what scene and encounter files are marked with; files saved before the rename say 'battle-map'
  const APP_ID = 'soloabletable';
  const APP_IDS = [APP_ID, 'battle-map'];

  // pdf.js v3 (UMD build) works from file:// when the worker script is loaded in-page.
  const PDFJS_SOURCES = ['lib/', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/'];

  const SWATCHES = ['#3b82f6', '#22c55e', '#a855f7', '#14b8a6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#8b5a2b', '#64748b', '#f5f5f4', '#1f2937'];
  const SIZES = [
    { v: 0.5, label: '½ square (Tiny)', hex: '½ hex (Tiny)' },
    { v: 1, label: '1×1 (Medium)', hex: '1 hex (Medium)' },
    { v: 2, label: '2×2 (Large)', hex: '3 hexes (Large)' },
    { v: 3, label: '3×3 (Huge)', hex: '7 hexes (Huge)' },
    { v: 4, label: '4×4 (Gargantuan)', hex: '12 hexes (Gargantuan)' },
  ];
  const sizeLabel = (v) => { const s = SIZES.find((o) => o.v === v); return s ? (isHex() ? s.hex : s.label) : 'a new size'; };
  // Grid shapes. 'hex' has pointed tops (hexes side by side in rows), 'hexflat' has flat tops (stacked in columns).
  const GRID_TYPES = {
    __proto__: null, // looked up with names read from files: only these may match
    square: { label: 'Squares', name: 'squares', icon: '<rect x="2.5" y="2.5" width="11" height="11"/>' },
    hex: { label: 'Hex, pointed', name: 'pointed-top hexes', icon: '<path d="M8 1.2 13.9 4.6v6.8L8 14.8 2.1 11.4V4.6Z"/>' },
    hexflat: { label: 'Hex, flat', name: 'flat-top hexes', icon: '<path d="M1.2 8 4.6 2.1h6.8L14.8 8l-3.4 5.9H4.6Z"/>' },
  };
  const DEFAULT_GRID = { type: 'square', show: true, size: 70, offX: 0, offY: 0, color: '#000000', opacity: 0.45, width: 1, snap: true, feet: 5, diag: 'equal' };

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
  const NOTE_COLORS = [ // seven hues across: soft, bright, dark (text turns light on the dark ones)
    ['Yellow', '#fef08a'], ['Orange', '#fed7aa'], ['Pink', '#fbcfe8'], ['Purple', '#ddd6fe'], ['Blue', '#bfdbfe'], ['Green', '#bbf7d0'], ['Gray', '#e5e7eb'],
    ['Gold', '#fbbf24'], ['Tangerine', '#fb923c'], ['Rose', '#fb7185'], ['Violet', '#a78bfa'], ['Azure', '#38bdf8'], ['Mint', '#34d399'], ['White', '#ffffff'],
    ['Brown', '#78350f'], ['Rust', '#9a3412'], ['Crimson', '#9f1239'], ['Plum', '#5b21b6'], ['Navy', '#1e3a8a'], ['Forest', '#14532d'], ['Charcoal', '#1f2937'],
  ];
  // notes can be as big as you like: the upper limits only catch nonsense in damaged files
  const NOTE_MIN_W = 120, NOTE_MIN_H = 70, NOTE_MAX = 20000, NOTE_TEXT_MAX = 100000;

  // ------------------------------------------------------------------ state
  // Token and template positions are stored in grid squares relative to the grid origin,
  // so re-calibrating the grid keeps them sitting in "their" squares. On a hex grid the same
  // numbers are used: 1 is the width of a hex, so neighbouring hexes are exactly 1 apart.
  // Tokens, templates and notes can be private: priv: true, and nothing at all when they're viewable (see PRIVATE_KINDS).
  const S = {
    map: null,               // { name, blob, url, width, height, pdfBlob, page, pageCount }
    grid: { ...DEFAULT_GRID },
    tokens: [],              // { id, name, color, size, img, x, y, labels: [labelId], rolls: [savedRollId], bubble?: { kind: 'speech'|'thought', text } }
    templates: [],           // { id, kind, name, color, x, y, angle, r, t, l, w }
    labels: [],              // label library: { id, name, color }
    notes: [],               // sticky notes: { id, text, color, x, y, w, h, pinned }
                             //   on the map: x/y in grid squares; pinned: x/y in screen px from the viewport's corner
    savedRolls: [],          // labeled dice rolls to roll again with one click: { id, name, n, sides, mod, color: '#hex'|null, group: groupId|null }
    rollGroups: [],          // named groups of saved rolls: { id, name, closed }
    hitRule: 'touch',        // when a token counts as inside a template
    images: {},              // imgId -> data URL (kept out of tokens so undo snapshots stay small)
    view: { x: 0, y: 0, z: 1 },
    showNames: false,        // name tags show on hover/selection unless turned on
    showLabels: true,        // label pills under tokens (otherwise on hover/selection)
    showNotes: true,
    coords: 'off',           // names of the squares: 'off', 'edges' (round the map), 'inside' (in every square) or 'cells' (both)
    newPrivate: false,       // new tokens, templates and notes start private
    tplPrivate: false,       // and the templates you place, which have a box of their own; it goes along with newPrivate
    secretRolls: false,      // dice results stay out of the Player View and the recording
  };
  const EMPTY_BOARD = JSON.stringify(S); // what a new board starts as
  let selectedId = null;     // selected token
  let selectedTplId = null;  // selected template (only one of the two is ever set)
  let group = null;          // several things selected together, instead of those two (see there)
  let selectedLblId = null;  // label being edited in the sidebar
  let lblDrag = null;        // a label being dragged from the sidebar
  let lblNewColor = LABEL_CYCLE[0];
  let rec = null;            // encounter being recorded
  let lastRec = null;        // the most recent finished recording (save it again / watch it)
  let rp = null;             // replay being watched (read-only mode); in the Player View it's always set
  let pv = null;             // the Player View window, while it's open (see there)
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
  const moveLine = $('moveLine'), hexGhost = $('hexGhost');
  const tokenLayer = $('tokenLayer');
  const tplSvg = $('tplSvg'), tplTopSvg = $('tplTopSvg');
  const originGhost = $('originGhost'), snapGhost = $('snapGhost'), moveLabel = $('moveLabel'), calibRect = $('calibRect'), boxRect = $('boxRect');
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
        const req = fn(t.objectStore('kv'), t);
        t.oncomplete = () => res(req.result);
        t.onerror = t.onabort = () => rej(t.error);
      });
    };
    return {
      get: (k) => tx('readonly', (s) => s.get(k)),
      keys: () => tx('readonly', (s) => s.getAllKeys()),
      // several keys in one transaction: all of them are written, or none. Those in ifGone only when there's nothing there.
      // leaving: the page is going away, and the browser drops whatever it hasn't been told is complete (so no ifGone then).
      setMany: (entries, ifGone = {}, leaving = false) => tx('readwrite', (s, t) => {
        let r = null;
        for (const [k, v] of Object.entries(ifGone)) { const has = s.getKey(k); has.onsuccess = () => { if (has.result === undefined) s.put(v, k); }; }
        for (const [k, v] of Object.entries(entries)) r = s.put(v, k);
        if (leaving && t.commit) t.commit();
        return r;
      }),
      remove: (keys) => tx('readwrite', (s) => { let r = null; for (const k of keys) r = s.delete(k); return r; }),
    };
  })();

  let storageOk = true, saveTimer = 0;
  function changed() {
    if (rp) return; // watching a replay: your own scene stays as it was
    clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 500);
    syncPrivacy(); syncGroup();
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
  // Every board is saved under an id of its own, so two tabs don't write over each other. Which one a tab has open is
  // in its sessionStorage: a refresh brings it back, and a new visit starts empty, with the earlier boards offered on
  // the start screen. Nothing is stored before there's something on the board. The id '' is the one board that
  // versions up to 1.5 kept.
  const BOARDS_KEPT = 3; // besides the one that's open (the start screen and the Scene panel say so too)
  let boardId = null;    // null: not saved yet
  const boardKeys = (id) => ['state', 'map', 'rec', 'recpics'].map((k) => (id ? `${k}:${id}` : k)); // (recpics: see saveRecNow)
  function setBoardId(id) {
    boardId = id;
    try { if (id === null) sessionStorage.removeItem('board'); else sessionStorage.setItem('board', id); } catch { /* no storage: a refresh starts empty too */ }
  }
  const hasContent = (b) => ['tokens', 'templates', 'labels', 'notes', 'savedRolls', 'rollGroups'].some((k) => Array.isArray(b[k]) && b[k].length);
  const worthSaving = () => boardId !== null || !!(S.map || rec || lastRec) || hasContent(S);
  function saveKeys() { // where this board goes
    if (boardId === null) setBoardId(uid());
    return boardKeys(boardId);
  }
  function stateRecord() {
    return {
      v: 1, at: Date.now(), mapHold, grid: S.grid, tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes, savedRolls: S.savedRolls, rollGroups: S.rollGroups, hitRule: S.hitRule,
      images: usedImages(), view: S.view, showNames: S.showNames, showLabels: S.showLabels, showNotes: S.showNotes, coords: S.coords,
      newPrivate: S.newPrivate, tplPrivate: S.tplPrivate, secretRolls: S.secretRolls,
    };
  }
  function mapRecord() {
    const m = S.map;
    return { id: m.id, name: m.name, blob: m.blob, pdfBlob: m.pdfBlob || null, page: m.page, pageCount: m.pageCount };
  }
  async function store(entries, ifGone, leaving) { // true: it's saved
    try { await idb.setMany(entries, leaving ? {} : ifGone, leaving); return true; } catch (err) { storageFailed(err); }
  }
  // (the map is only written when it changes, or when another tab deleted this board in the meantime)
  async function saveState(more = {}, leaving = false, ifGone = {}) {
    clearTimeout(saveTimer);
    if (!storageOk || rp || !worthSaving()) return;
    const [state, map] = saveKeys();
    return store({ [state]: stateRecord(), ...more }, S.map && !more[map] ? { [map]: mapRecord(), ...ifGone } : ifGone, leaving);
  }
  async function saveMap() { if (S.map && !rp) await saveState({ [saveKeys()[1]]: mapRecord() }); }

  // ------------------------------------------------------------------ undo / redo (tokens + templates + labels)
  const undoStack = [], redoStack = [];
  const snapshot = () => JSON.stringify({ tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes, savedRolls: S.savedRolls, rollGroups: S.rollGroups, gridType: S.grid.type });
  function pushHistory(snap = snapshot()) {
    if (undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  function restore(snap) {
    const d = JSON.parse(snap);
    keepPrivacy(d);
    S.tokens = d.tokens || [];
    S.templates = d.templates || [];
    if (GRID_TYPES[d.gridType] && d.gridType !== S.grid.type) {
      S.grid.type = d.gridType;
      syncGridInputs(); updateUnits(); renderGrid(); renderMapInfo();
    }
    if (Array.isArray(d.labels)) S.labels = d.labels;
    if (Array.isArray(d.notes)) { S.notes = d.notes; renderNotes(); renderNoteList(); }
    if (Array.isArray(d.savedRolls) && Array.isArray(d.rollGroups)) {
      const now = new Map(S.rollGroups.map((g) => [g.id, g.closed])); // folding a group isn't something to undo
      S.rollGroups = d.rollGroups.map((g) => ({ ...g, closed: now.get(g.id) ?? g.closed }));
      S.savedRolls = d.savedRolls;
      renderSavedRolls();
    }
    if (!byId(selectedId)) selectedId = null;
    if (!tplById(selectedTplId)) selectedTplId = null;
    if (!lblById(selectedLblId)) selectedLblId = null;
    renderBoard(); changed();
  }
  // Undo never shows players something: whether a thing is private stays as it is now. (One that comes back after
  // being deleted is what it was then.)
  function keepPrivacy(d) {
    for (const k of PRIVATE_KINDS) {
      const now = new Map(S[k].map((o) => [o.id, !!o.priv]));
      for (const o of d[k] || []) if (now.has(o.id)) markPrivate(o, now.get(o.id));
    }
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
  function onDark(hex) { // a colour as it is, or just light enough to read on the dark panels
    const [r, g, b] = rgb(hex), l = (0.299 * r + 0.587 * g + 0.114 * b) / 255, min = 0.45;
    return l >= min ? hex : shade(hex, (min - l) / (1 - l));
  }
  const labelScale = (len) => (len <= 1 ? 0.5 : len === 2 ? 0.42 : len === 3 ? 0.33 : len === 4 ? 0.26 : 0.21);
  // Pictures are stored as text (data URLs). On the page each one gets a short address instead, so drawing
  // a token doesn't hand the browser the whole picture again.
  const imgUrls = new Map(); // imgId -> { data, url, keep }
  function imgUrl(id) {
    const data = id && S.images[id];
    if (!data) return '';
    let e = imgUrls.get(id);
    if (!e || e.data !== data) {
      if (e) URL.revokeObjectURL(e.url);
      let url = data;
      try { url = URL.createObjectURL(dataUrlToBlob(data)); } catch { /* damaged: it just won't show */ }
      e = { data, url, keep: new Image() };
      e.keep.src = e.url; // stays loaded, so a redrawn token shows it straight away
      imgUrls.set(id, e);
    }
    return e.url;
  }
  function paintSwatchLike(el, color, imgId) {
    const img = imgUrl(imgId);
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
  // ---- hex grids
  // The maths is written for pointed-top hexes; flat-top ones are the same thing with x and y swapped.
  const HEX_ROW = Math.sqrt(3) / 2; // distance between rows
  const HEX_R = 1 / Math.sqrt(3);   // centre to corner, which is also the length of a side
  const isHex = () => S.grid.type !== 'square';
  const hexXY = (x, y) => (S.grid.type === 'hexflat' ? { x: y, y: x } : { x, y });
  function hexAt(x, y) { // the hex under a point, as q (along the row) and r (which row)
    const p = hexXY(x, y);
    const fr = (p.y - HEX_R) / HEX_ROW, fq = p.x - 0.5 - fr / 2, fs = -fq - fr;
    let q = Math.round(fq), r = Math.round(fr);
    const s = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return { q, r };
  }
  const hexCenter = (q, r) => hexXY(0.5 + q + r / 2, HEX_R + r * HEX_ROW);
  // Medium and Huge tokens are centred on a hex; Large and Gargantuan ones on a corner where three hexes
  // meet. It's always the same kind of corner, so they also move in whole hexes.
  const hexAnchor = (size) => (size >= 1 && size % 2 === 0 ? hexXY(0, HEX_R) : { x: 0, y: 0 });
  const hexCache = new Map();
  function hexCached(key, make) {
    key = S.grid.type + key;
    if (!hexCache.has(key)) hexCache.set(key, make());
    return hexCache.get(key);
  }
  // centres of the hexes a token fills, measured from the token's own centre
  const hexFootprint = (size) => hexCached(`f${size}`, () => {
    const a = hexAnchor(size), out = [];
    for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
      const p = hexXY(q + r / 2, r * HEX_ROW), x = p.x - a.x, y = p.y - a.y;
      if (Math.hypot(x, y) < Math.max(size, 1) / 2) out.push([x, y]);
    }
    return out;
  });
  const hexCorners = () => hexCached('c', () => Array.from({ length: 6 }, (_, k) => {
    const a = ((30 + 60 * k) * Math.PI) / 180;
    return hexXY(Math.cos(a) * HEX_R, Math.sin(a) * HEX_R);
  }));
  // evenly spread points inside one hex, for measuring how much of it an area covers
  const hexSamples = (n) => hexCached(`s${n}`, () => {
    const out = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = (i + 0.5) / n - 0.5, y = ((j + 0.5) / n - 0.5) * 2 * HEX_R;
      if (Math.abs(y) <= HEX_R * (1 - Math.abs(x))) out.push(hexXY(x, y));
    }
    return out;
  });
  const hexPathAt = (cx, cy, w, h = w) => 'M' + hexCorners().map((c) => `${round2(cx + c.x * w)} ${round2(cy + c.y * h)}`).join('L') + 'Z';
  // outline of every hex a token fills, in map pixels
  function hexFootprintPath(t) {
    const s = S.grid.size, c = cellsToPx(t.x + t.size / 2, t.y + t.size / 2);
    return hexFootprint(t.size).map(([x, y]) => hexPathAt(c.x + x * s, c.y + y * s, s)).join('');
  }
  // Templates snap to the middle, corners and side midpoints of a hex (on squares: to every half square)
  function snapPoint(x, y) {
    if (!isHex()) return { x: snapHalf(x), y: snapHalf(y) };
    const { q, r } = hexAt(x, y), c = hexCenter(q, r), k = hexCorners();
    const spots = [c];
    k.forEach((p, i) => {
      const n = k[(i + 1) % 6];
      spots.push({ x: c.x + p.x, y: c.y + p.y }, { x: c.x + (p.x + n.x) / 2, y: c.y + (p.y + n.y) / 2 });
    });
    const d = (p) => Math.hypot(p.x - x, p.y - y);
    return spots.reduce((best, p) => (d(p) < d(best) - 1e-9 ? p : best));
  }
  // One arrow-key step. Hexes have no neighbour straight across their corners, so those steps zigzag.
  function gridStep(cx, cy, dx, dy, size = 1) {
    if (!isHex()) return { x: dx, y: dy };
    const d = hexXY(dx, dy);
    if (!d.y) return { x: dx, y: dy };
    const a = hexAnchor(size), row = Math.round((hexXY(cx - a.x, cy - a.y).y - HEX_R) / HEX_ROW);
    return hexXY(mod(row, 2) ? -0.5 : 0.5, d.y * HEX_ROW);
  }
  function snapCells(x, y, size) {
    if (isHex()) {
      const a = hexAnchor(size), { q, r } = hexAt(x + size / 2 - a.x, y + size / 2 - a.y), c = hexCenter(q, r);
      return { x: c.x + a.x - size / 2, y: c.y + a.y - size / 2 };
    }
    if (size < 1) { // tiny: centre it in the square its centre is over
      const off = (1 - size) / 2;
      return { x: Math.floor(x + size / 2) + off, y: Math.floor(y + size / 2) + off };
    }
    return { x: Math.round(x), y: Math.round(y) };
  }
  function squaresBetween(dx, dy) {
    if (isHex()) { // fewest hexes you'd step through
      const p = hexXY(dx, dy), r = p.y / HEX_ROW, q = p.x - r / 2;
      return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    }
    const a = Math.abs(dx), b = Math.abs(dy);
    const hi = Math.max(a, b), lo = Math.min(a, b);
    return S.grid.diag === 'alt' ? hi + Math.floor(lo / 2 + 1e-9) : hi;
  }
  const cellsText = (n) => (isHex() ? `${n} hex${n === 1 ? '' : 'es'}` : `${n} sq`);
  const overlaps = (t, x, y, s) => (isHex()
    ? Math.hypot(t.x + t.size / 2 - x - s / 2, t.y + t.size / 2 - y - s / 2) < (t.size + s) / 2 - 0.2
    : t.x < x + s - 0.01 && x < t.x + t.size - 0.01 && t.y < y + s - 0.01 && y < t.y + t.size - 0.01);
  function findFreeSpot(size, cx, cy, others) {
    const base = snapCells(cx - size / 2, cy - size / 2, size);
    for (let r = 0; r <= 40; r++) {
      const ring = [];
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (isHex()) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy)) !== r) continue;
          const p = hexXY(dx + dy / 2, dy * HEX_ROW);
          ring.push([p.x, p.y]);
        } else if (Math.max(Math.abs(dx), Math.abs(dy)) === r) ring.push([dx, dy]);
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
  const unitName = () => (S.grid.feet > 0 ? 'ft' : isHex() ? 'hex' : 'sq');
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
    const pad = isHex() ? 0.2 : 0; // the corners of its hexes stick out a little past its box
    if (x - pad > bb[2] || x + size + pad < bb[0] || y - pad > bb[3] || y + size + pad < bb[1]) return false;
    if (S.hitRule === 'center') return inTpl(g, x + size / 2, y + size / 2);
    const touch = S.hitRule === 'touch';
    if (isHex()) {
      const pts = hexSamples(touch ? 12 : 10), need = touch ? 1 : pts.length / 2;
      const cx = x + size / 2, cy = y + size / 2, k = Math.min(size, 1);
      for (const [ox, oy] of hexFootprint(size)) {
        let n = 0;
        for (const p of pts) if (inTpl(g, cx + ox + p.x * k, cy + oy + p.y * k) && ++n >= need) return true;
      }
      return false;
    }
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
  // Seen from far away, a token never gets smaller than a dot you can see and click. Once squares are tiny,
  // the small print (labels, names, letters) goes and the grid draws only every so many lines.
  const DOT_MIN = 10, FAR = 6; // pixels on screen
  let gridEvery = 1; // squares per grid line; 0 when there are none to draw (hexes can't be thinned out)
  function syncDetail() { // true: the grid needs drawing again
    const cell = S.grid.size * S.view.z, dots = cell < DOT_MIN * 1.5;
    world.classList.toggle('dots', dots);
    world.classList.toggle('far', cell < FAR);
    if (dots) world.style.setProperty('--dot', String(DOT_MIN / cell));
    const was = gridEvery;
    gridEvery = cell >= FAR ? 1 : isHex() ? 0 : [5, 10, 20, 50].find((n) => n * cell >= FAR * 2) || 100;
    return gridEvery !== was;
  }
  function applyView() {
    const { x, y, z } = S.view;
    world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    world.style.setProperty('--iz', String(1 / z));
    world.style.setProperty('--siz', String(1 / Math.sqrt(z))); // label pills grow/shrink gently with zoom
    world.style.setProperty('--nsc', String(noteScale() / z));  // map notes: same idea, see noteScale()
    if (syncDetail() || hexesMissing()) renderGrid();
    gridPath.setAttribute('stroke-width', String(S.grid.width / z));
    moveLine.setAttribute('stroke-width', String(2 / z));
    moveLine.setAttribute('stroke-dasharray', `${7 / z} ${6 / z}`);
    $('zoomReset').textContent = Math.round(z * 100) + '%';
    if (z !== tplZoom) renderTemplates(); // template outlines/handles are drawn at a fixed on-screen size
    placeRollMenu();
    coordsSoon();
    if (pv) pvView();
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
      const edge = coordsRound() ? 60 : 40; // room for the coordinates
      const z = Math.min((r.width - edge) / S.map.width, (r.height - edge) / S.map.height);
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
    syncDetail(); coordsSoon();
    gridSvg.style.display = g.show && m ? '' : 'none';
    const note = !m || !g.show || gridEvery === 1 ? '' : gridEvery ? `1 line = ${gridEvery} squares` : 'Zoom in to see the hexes';
    $('gridNote').textContent = note;
    $('gridNote').hidden = !note;
    if (!m) return;
    const w = m.width, h = m.height, s = g.size, gap = s * gridEvery;
    gridSvg.setAttribute('width', w);
    gridSvg.setAttribute('height', h);
    gridSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const hex = isHex();
    gridSvg.classList.toggle('hex', hex);
    if (hex) gridPath.setAttribute('stroke-dasharray', `${s * HEX_R} ${2 * s * HEX_R}`);
    else gridPath.removeAttribute('stroke-dasharray');
    let d = '';
    hexArea = hex && gridEvery ? hexAreaFor(0.15) : null;
    if (hexArea) d = hexGridPath(hexArea);
    else if (!hex && s >= 2) {
      for (let x = mod(g.offX, gap); x <= w + 0.01; x += gap) d += `M${x.toFixed(2)} 0V${h}`;
      for (let y = mod(g.offY, gap); y <= h + 0.01; y += gap) d += `M0 ${y.toFixed(2)}H${w}`;
    }
    gridPath.setAttribute('d', d);
    gridPath.setAttribute('stroke', g.color);
    gridPath.setAttribute('stroke-opacity', g.opacity);
    gridPath.setAttribute('stroke-width', String(g.width / S.view.z));
  }
  // A honeycomb is three sets of parallel dashed lines: along each line it's one side of a hex, then a gap
  // of two. Drawing it that way keeps the path tiny, where one outline per hex would be huge on a big map.
  // On a big map only the part on screen gets its hexes, and a bit around it, drawn again as you move on.
  let hexArea = null; // { x0, y0, x1, y1 } on the map
  function hexAreaFor(spare) { // spare: how much extra on each side, in screens
    const { width, height } = S.map, s = S.grid.size, { x, y, z } = S.view;
    if ((width * height) / (s * s) <= 20000) return { x0: 0, y0: 0, x1: width, y1: height };
    const w = viewport.clientWidth / z, h = viewport.clientHeight / z;
    const onMapX = (v) => clamp(v, 0, width), onMapY = (v) => clamp(v, 0, height);
    return { x0: onMapX(-x / z - w * spare), y0: onMapY(-y / z - h * spare), x1: onMapX(-x / z + w * (1 + spare)), y1: onMapY(-y / z + h * (1 + spare)) };
  }
  function hexesMissing() { // has the view moved past the part that's drawn?
    if (!hexArea || !S.map) return false;
    const need = hexAreaFor(0);
    return need.x0 < hexArea.x0 || need.y0 < hexArea.y0 || need.x1 > hexArea.x1 || need.y1 > hexArea.y1;
  }
  function hexGridPath({ x0, y0, x1, y1 }) {
    const s = S.grid.size, side = s * HEX_R;
    const c0 = hexCenter(0, 0), o = cellsToPx(c0.x, c0.y);
    let d = '';
    for (const deg of S.grid.type === 'hexflat' ? [0, 60, 120] : [30, 90, 150]) {
      const a = (deg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
      const across = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => (y - o.y) * ux - (x - o.x) * uy);
      const last = Math.floor(Math.max(...across) / (s / 2));
      for (let k = Math.ceil(Math.min(...across) / (s / 2)); k <= last; k++) {
        const px = o.x - (uy * k * s) / 2, py = o.y + (ux * k * s) / 2;
        let t0 = -Infinity, t1 = Infinity; // the part of this line that crosses the area
        for (const [p, u, min, max] of [[px, ux, x0, x1], [py, uy, y0, y1]]) {
          if (Math.abs(u) < 1e-9) continue;
          t0 = Math.max(t0, Math.min((min - p) / u, (max - p) / u));
          t1 = Math.min(t1, Math.max((min - p) / u, (max - p) / u));
        }
        if (t1 <= t0) continue;
        const first = mod(k, 2) ? -side / 2 : side; // where the sides sit along this line
        const t = first + Math.floor((t0 - first) / (3 * side)) * 3 * side;
        d += `M${(px + ux * t).toFixed(2)} ${(py + uy * t).toFixed(2)}L${(px + ux * t1).toFixed(2)} ${(py + uy * t1).toFixed(2)}`;
      }
    }
    return d;
  }
  // ---- coordinates, like on a chess board: letters for columns, numbers for rows, from the top left (A1, B7, AC12)
  const COORDS = ['off', 'edges', 'inside', 'cells'];
  const coordsRound = () => S.coords === 'edges' || S.coords === 'cells', coordsInside = () => S.coords === 'inside' || S.coords === 'cells';
  const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const cellName = (x, y, size = 1) => {
    let cx = Math.floor(x + 1e-6), cy = Math.floor(y + 1e-6);
    if (isHex()) {
      const a = hexAnchor(size), { q, r } = hexAt(x + size / 2 - a.x, y + size / 2 - a.y);
      ({ x: cx, y: cy } = hexXY(q + Math.floor(r / 2), r));
    }
    return cx >= 0 && cy >= 0 ? colName(cx) + (cy + 1) : 'off-grid';
  };
  function cellCenter(col, row) { // both from 0; the answer is in squares
    if (!isHex()) return { x: col + 0.5, y: row + 0.5 };
    const p = hexXY(col, row);
    return hexCenter(p.x - Math.floor(p.y / 2), p.y);
  }
  // The columns (or rows) that are on the map. at(i): where the middle of one is on screen. Every other row of
  // hexes sits half a hex along, so a column of them zigzags: its letter goes in the middle of the zigzag.
  function coordAxis(across) {
    const g = S.grid, s = g.size, z = S.view.z, key = across ? 'x' : 'y';
    const mid = (i) => cellCenter(across ? i : 0, across ? 0 : i)[key];
    const gap = mid(1) - mid(0), off = across ? g.offX : g.offY, end = across ? S.map.width : S.map.height;
    const lean = isHex() && gap === 1 ? 0.25 : 0;
    const first = Math.max(0, Math.ceil((0.01 - off / s - mid(0)) / gap)), last = Math.floor(((end - off) / s - 0.01 - mid(0)) / gap);
    return { first, last, step: gap * s * z, at: (i) => S.view[key] + (off + (mid(i) + lean) * s) * z };
  }
  const coordCells = $('coordCells'), coordEdges = $('coordEdges');
  const coordFont = (px) => `600 ${px}px ${getComputedStyle(document.documentElement).fontFamily}`;
  function coordCanvas(el, w, h) { // an empty canvas the size of the map area, sharp on any screen
    const k = window.devicePixelRatio || 1, ctx = el.getContext('2d');
    el.width = Math.round(w * k); el.height = Math.round(h * k);
    el.style.width = w + 'px'; el.style.height = h + 'px';
    ctx.setTransform(k, 0, 0, k, 0, 0);
    return ctx;
  }
  const widestCol = (ctx, cols) => { // of the last 26 columns: between them they have every last letter
    let w = 0;
    for (let i = Math.max(cols.first, cols.last - 25); i <= cols.last; i++) w = Math.max(w, ctx.measureText(colName(i)).width);
    return w;
  };
  let coordsQueued = false;
  function coordsSoon() { // at most once per frame, however often the view moves
    if (coordsQueued) return;
    coordsQueued = true;
    requestAnimationFrame(() => { coordsQueued = false; drawCoords(); });
  }
  function drawCoords() { // true: the squares are too small to have their names in them
    const w = viewport.clientWidth, h = viewport.clientHeight;
    coordEdges.hidden = coordCells.hidden = true;
    if (!S.map || S.coords === 'off' || !w || !h) return false;
    const cols = coordAxis(true), rows = coordAxis(false);
    if (cols.last < cols.first || rows.last < rows.first) return false;
    coordEdges.hidden = !coordsRound();
    coordCells.hidden = !coordsInside();
    if (coordsRound()) drawCoordEdges(coordCanvas(coordEdges, w, h), cols, rows, w, h);
    return coordsInside() && !drawCoordCells(coordCanvas(coordCells, w, h), cols, rows, w, h);
  }
  // A frame round the map. Where the map reaches past the screen, the frame stays at the edge of the screen.
  function drawCoordEdges(ctx, cols, rows, w, h) {
    const px = clamp(Math.round(S.grid.size * S.view.z * 0.3), 13, 18), { x, y, z } = S.view;
    ctx.font = coordFont(px);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const wide = (s) => ctx.measureText(s).width;
    const letters = widestCol(ctx, cols), numbers = wide('0'.repeat(String(rows.last + 1).length));
    const bw = Math.ceil(numbers) + 12, bh = px + 8;
    const x0 = Math.max(x, bw), x1 = Math.min(x + S.map.width * z, w - bw), y0 = Math.max(y, bh), y1 = Math.min(y + S.map.height * z, h - bh);
    if (x1 - x0 < bw || y1 - y0 < bh) return; // hardly any map in sight
    ctx.fillStyle = '#0e0f13';
    ctx.fillRect(x0 - bw, y0 - bh, x1 - x0 + 2 * bw, bh);
    ctx.fillRect(x0 - bw, y1, x1 - x0 + 2 * bw, bh);
    ctx.fillRect(x0 - bw, y0, bw, y1 - y0);
    ctx.fillRect(x1, y0, bw, y1 - y0);
    ctx.fillStyle = '#e8e5dd';
    const strip = (axis, name, room, size, from, to, put) => {
      // no room for all of them: every 2nd, 5th, 10th, ...
      const n = [1, 2, 5, 10, 20, 50].find((k) => k * axis.step >= room) || 100;
      const start = Math.max(axis.first, Math.floor((from - axis.at(0)) / axis.step)), end = Math.min(axis.last, Math.ceil((to - axis.at(0)) / axis.step));
      for (let i = start; i <= end; i++) {
        if ((i + 1) % n && (i || (n - 1) * axis.step < room)) continue;
        const text = name(i), long = size(text), half = Math.max(axis.step, long) / 2, c = axis.at(i);
        const a = Math.max(c - half, from), b = Math.min(c + half, to); // the part of it in sight
        if (b - a > long - 0.5) put(text, clamp(c, a + long / 2, b - long / 2));
      }
    };
    strip(cols, colName, letters + 7, wide, x0, x1, (t, at) => { ctx.fillText(t, at, y0 - bh / 2 + 1); ctx.fillText(t, at, y1 + bh / 2 + 1); });
    strip(rows, (i) => String(i + 1), px + 5, () => px, y0, y1, (t, at) => { ctx.fillText(t, x0 - bw / 2, at + 1); ctx.fillText(t, x1 + bw / 2, at + 1); });
  }
  // The name in each square, in the corner a token leaves free (in a hex: near the top). It's part of the map,
  // under everything on it, but drawn at screen size so it stays sharp.
  function drawCoordCells(ctx, cols, rows, w, h) {
    const { x, y, z } = S.view, g = S.grid, cell = g.size * z, hex = isHex(), px = clamp(Math.round(cell * 0.2), 10, 18);
    coordCells.style.transform = `scale(${1 / z}) translate(${-x}px, ${-y}px)`;
    ctx.font = coordFont(px);
    if (widestCol(ctx, cols) + ctx.measureText(rows.last + 1).width > cell * 0.9) return false; // too small to read
    ctx.textAlign = hex ? 'center' : 'left'; ctx.textBaseline = hex ? 'middle' : 'top';
    ctx.fillStyle = g.color; ctx.strokeStyle = inkFor(g.color);
    ctx.lineWidth = 3; ctx.lineJoin = 'round';
    const within = (axis, size) => [Math.max(axis.first, Math.floor(-axis.at(0) / axis.step) - 1), Math.min(axis.last, Math.ceil((size - axis.at(0)) / axis.step) + 1)];
    const up = !hex ? 0.5 : g.type === 'hexflat' ? 0.32 : 0.22; // as high as there's room for
    const [c0, c1] = within(cols, w), [r0, r1] = within(rows, h), right = x + S.map.width * z, bottom = y + S.map.height * z;
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
      const m = cellCenter(c, r), cx = x + (g.offX + m.x * g.size) * z, cy = y + (g.offY + m.y * g.size) * z;
      if (cx > right - 1 || cy > bottom - 1) continue; // half a hex sticking out
      const tx = hex ? cx : cx - cell / 2 + 4, ty = cy - cell * up + (hex ? 0 : 4), text = colName(c) + (r + 1);
      ctx.globalAlpha = 0.45; ctx.strokeText(text, tx, ty);
      ctx.globalAlpha = 0.85; ctx.fillText(text, tx, ty);
    }
    return true;
  }
  let coordsOn = 'edges'; // what the C key turns on: whichever you used last
  function setCoords(mode) {
    S.coords = mode;
    if (mode !== 'off') coordsOn = mode;
    $('gridCoords').value = mode;
    if (drawCoords() && !coordsRound()) toast('Zoom in to see the names: the tiles are too small for them right now.', 4000);
    changed();
  }
  // Switching between squares and hexes moves each token to the nearest free cell. Where it stood is
  // remembered until you move it, so switching back puts it exactly where it was.
  const gridHome = new Map(); // token id -> { type, x, y: where it really belongs; cx, cy: where the switch put it }
  function setGridType(type) {
    if (!GRID_TYPES[type] || type === S.grid.type) return;
    if (calibrating) stopCalibrate();
    pushHistory();
    const homes = S.tokens.map((t) => {
      const h = gridHome.get(t.id);
      return h && h.cx === t.x && h.cy === t.y ? h : { type: S.grid.type, x: t.x, y: t.y };
    });
    S.grid.type = type;
    if (S.grid.snap) {
      const placed = [];
      S.tokens.forEach((t, i) => {
        const h = homes[i];
        const p = h.type === type ? h : findFreeSpot(t.size, h.x + t.size / 2, h.y + t.size / 2, placed);
        t.x = p.x; t.y = p.y;
        gridHome.set(t.id, { ...h, cx: t.x, cy: t.y });
        placed.push(t);
      });
    }
    syncGridInputs(); gridChanged(); renderEditor();
    toast(`Grid changed to ${GRID_TYPES[type].name}.${S.tokens.length && S.grid.snap ? ` Tokens moved to the nearest ${isHex() ? 'hex' : 'square'}; Ctrl+Z undoes it.` : ''}`, 3000);
  }
  function syncGridInputs() {
    const g = S.grid;
    for (const b of $('gridType').children) {
      b.classList.toggle('on', b.dataset.type === g.type);
      b.setAttribute('aria-checked', String(b.dataset.type === g.type));
    }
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
    $('gridCoords').value = S.coords;
    $('showNames').checked = S.showNames;
    $('showLabels').checked = S.showLabels;
    $('showNotes').checked = S.showNotes;
    $('hitRule').value = S.hitRule;
  }
  function gridChanged() {
    renderGrid(); renderTokenLayer(); renderTemplates(); updateUnits(); renderMapInfo(); renderNotes();
    if (updateHits(null, true)) renderTokenList();
    renderTplList(); renderTplEditor(); changed();
  }

  // ------------------------------------------------------------------ tokens: rendering
  const byId = (id) => S.tokens.find((t) => t.id === id);

  function buildTokenEl(t) {
    const el = mkEl('div', 'token' + (tokSelected(t.id) ? ' selected' : '') + (t.priv ? ' priv' : ''));
    el.dataset.id = t.id;
    if (t.size !== 1) el.style.setProperty('--q', String(1 / Math.sqrt(t.size))); // big ones make bigger dots, but not by as much
    const px = t.size * S.grid.size;
    const img = t.img && S.images[t.img];
    const { label, num: n } = labelFor(t.name);

    const disc = mkEl('div', 'disc');
    paintSwatchLike(disc, t.color, t.img);
    disc.style.color = inkFor(t.color);
    disc.style.borderWidth = Math.max(1, px * (img ? 0.075 : 0.055)) + 'px';
    if (!img) {
      const span = mkEl('span', 'label', label);
      span.style.fontSize = px * labelScale(label.length) + 'px';
      disc.appendChild(span);
    }
    el.appendChild(disc);

    if (img && n) {
      const badge = mkEl('div', 'badge', n);
      badge.style.fontSize = px * 0.24 + 'px';
      badge.style.borderWidth = Math.max(1, px * 0.035) + 'px';
      el.appendChild(badge);
    }
    if (t.priv) {
      const eye = mkEl('div', 'priv-ic');
      eye.innerHTML = EYE_OFF_SVG;
      el.appendChild(eye);
    }
    // caption under the token: label pills, then the name tag
    const cap = mkEl('div', 'cap');
    const lbls = tokenLbls(t);
    if (lbls.length) {
      const row = mkEl('div', 'conds');
      for (const lb of lbls) row.appendChild(lblPill(lb));
      cap.appendChild(row);
    }
    const tag = mkEl('div', 'tag', t.name);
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
    const el = mkEl('span', 'cond');
    el.dataset.id = lb.id;
    el.style.setProperty('--c', lb.color);
    el.style.setProperty('--ink', inkFor(lb.color));
    el.append(lb.name);
    if (removable) {
      const x = mkEl('button', 'x');
      x.dataset.id = lb.id;
      x.title = `Remove ${lb.name}`;
      x.setAttribute('aria-label', `Remove ${lb.name}`);
      x.textContent = '×';
      el.appendChild(x);
    }
    return el;
  }
  // ------------------------------------------------------------------ private or viewable
  // Private things are yours alone: the Player View isn't told about them, and neither is a recording.
  const PRIVATE_KINDS = ['tokens', 'templates', 'notes'];
  const EYE = '<path d="M1.4 8S3.9 3.6 8 3.6 14.6 8 14.6 8 12.1 12.4 8 12.4 1.4 8 1.4 8Z"/><circle cx="8" cy="8" r="1.9"/>';
  const EYE_SVG = `<svg class="eye" viewBox="0 0 16 16" aria-hidden="true">${EYE}</svg>`;
  const EYE_OFF_SVG = `<svg class="eye" viewBox="0 0 16 16" aria-hidden="true">${EYE}<path d="M3 13.6 13 2.4"/></svg>`;
  function markPrivate(o, on) { if (on) o.priv = true; else delete o.priv; return o; }
  function eyeBtn(o, name, cls = 'icon-btn vis-btn') { // what it shows is how it is now
    const b = mkEl('button', cls);
    syncEyeBtn(b, o, name);
    return b;
  }
  function syncEyeBtn(b, o, name) {
    const on = String(!!o.priv);
    if (b.getAttribute('aria-pressed') !== on) { b.setAttribute('aria-pressed', on); b.innerHTML = o.priv ? EYE_OFF_SVG : EYE_SVG; }
    b.title = o.priv ? 'Private: players can’t see it. Click to let them.' : 'Viewable: players can see it. Click to make it private.';
    b.setAttribute('aria-label', `${name} is private`);
  }
  function setPrivate(kind, id, on = null) { // on: null switches it over
    const o = S[kind].find((x) => x.id === id);
    if (!o || rp || on === !!o.priv) return;
    markPrivate(o, on === null ? !o.priv : on);
    privacyChanged(kind);
    const name = kind === 'tokens' ? o.name : kind === 'templates' ? tplTitle(o) : 'This note';
    toast(o.priv ? `${name} is private: players can’t see it` : `${name} is viewable: players can see it`);
  }
  function privacyChanged(...kinds) {
    if (kinds.includes('tokens')) renderTokens();
    if (kinds.includes('templates')) { renderTemplates(); renderTplList(); renderTplEditor(); }
    if (kinds.includes('notes')) { renderNotes(); renderNoteList(); }
    syncPrivacy(); changed();
    if (pv) pvFlush(true); // whatever you were in the middle of, this doesn't wait
  }
  const privateNow = () => PRIVATE_KINDS.map((k) => [k, S[k].filter((o) => o.priv).length]).filter(([, n]) => n);
  const countText = (list) => list.map(([k, n]) => `${n} ${n === 1 ? k.slice(0, -1) : k}`).join(', ');
  function syncPrivacy() {
    $('newPrivate').checked = S.newPrivate;
    $('tplViewable').checked = !S.tplPrivate;
    $('diceSecret').setAttribute('aria-pressed', String(S.secretRolls));
    const list = privateNow();
    $('privateBox').hidden = !list.length;
    $('privateNow').textContent = countText(list);
  }
  function showAllPrivate() {
    const list = privateNow();
    if (!list.length || rp) return;
    if (!confirm(`Let players see everything that’s private now (${countText(list)})?`)) return;
    for (const [k] of list) for (const o of S[k]) markPrivate(o, false);
    privacyChanged(...PRIVATE_KINDS);
    toast('Everything is viewable now');
  }
  function syncVis(box, o) { // the Viewable / Private choice in a card
    for (const b of box.children) {
      const on = (b.dataset.priv === '1') === !!o.priv;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  }
  function bindVis(boxId, set) {
    const box = $(boxId);
    for (const [priv, svg, text, title] of [['0', EYE_SVG, 'Viewable', 'Players can see it (V)'], ['1', EYE_OFF_SVG, 'Private', 'Only you can see it (V)']]) {
      const b = mkEl('button');
      b.dataset.priv = priv;
      b.title = title;
      b.setAttribute('role', 'radio');
      b.innerHTML = svg + text;
      b.addEventListener('click', () => set(priv === '1'));
      box.append(b);
    }
  }
  function positionTokenEl(el, t) {
    const p = cellsToPx(t.x, t.y), w = t.size * S.grid.size;
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
    el.style.width = el.style.height = w + 'px';
    positionBubble(t);
    if (t.id === selectedId) placeRollMenu();
  }
  const tokenEl = (id) => tokenLayer.querySelector(`.token[data-id="${CSS.escape(id)}"]`);
  function applyShown() {
    world.classList.toggle('hide-names', !S.showNames);
    world.classList.toggle('hide-labels', !S.showLabels);
  }
  function setShown(key, on) { // key: showNames, showLabels or showNotes, from its checkbox or its shortcut
    S[key] = $(key).checked = on;
    if (key === 'showNotes') renderNotes(); else applyShown();
    changed();
  }
  function renderTokenLayer() {
    const frag = document.createDocumentFragment();
    for (const t of S.tokens) frag.appendChild(buildTokenEl(t));
    tokenLayer.replaceChildren(frag);
    applyShown();
    renderBubbles();
  }
  function refreshToken(t) {
    const old = tokenEl(t.id);
    if (old) old.replaceWith(buildTokenEl(t));
  }
  function renderTokens() {
    renderTokenLayer();
    const moved = updateHits(null, true);
    renderTokenList(); renderEditor(); renderLabelLib();
    if (moved) { renderTplList(); renderTplEditor(); }
  }
  // tokens and areas, with everything that lists them, each drawn once
  function renderBoard() {
    renderTemplates(); renderTokenLayer(); updateHits(null, true);
    renderTokenList(); renderEditor(); renderLabelLib(); renderTplList(); renderTplEditor();
  }

  // ---- the list of tokens
  // A long list only has rows for the part that's showing, with blank space standing in for the others,
  // so a crowd costs no more to list than a handful.
  const LIST_TALL = 280, LIST_ALL = 60; // the list's max-height; up to this many tokens every row is there
  const FIND_FROM = 12; // the search box appears once there are this many tokens
  const byName = new Intl.Collator(undefined, { numeric: true }).compare;
  const rowTall = new Map(); // the labels on a token -> how tall that makes its row
  let listed = [], listTop = 0, listFrom = 0, listTo = 0, finding = '';

  const rowKey = (t) => (t.labels || []).join();
  const rowHeight = (t) => rowTall.get(rowKey(t)) || (tokenLbls(t).length ? 44 : 31);
  function isFound(t) { // every word typed is in its name or on one of its labels
    const has = [t.name, ...tokenLbls(t).map((l) => l.name)].join(' ').toLowerCase();
    return finding.toLowerCase().split(/\s+/).every((w) => has.includes(w));
  }
  function findTokens(text) {
    finding = text.trim();
    listTop = $('tokenList').scrollTop = 0;
    renderTokenList();
  }
  function stopFinding() { finding = $('tokenFind').value = ''; } // someone new is joining: don't leave them out of the list
  function renderTokenList() {
    const n = S.tokens.length;
    listed = (finding ? S.tokens.filter(isFound) : [...S.tokens]).sort((a, b) => byName(a.name, b.name));
    $('tokenCount').textContent = finding ? `(${listed.length} of ${n})` : n ? `(${n})` : '';
    $('tokenFind').hidden = n < FIND_FROM && !$('tokenFind').value;
    $('clearBubblesBtn').hidden = !S.tokens.some((t) => t.bubble);
    if (listed.length) drawRows(true);
    else $('tokenList').replaceChildren(mkEl('li', 'none', n ? `No token matches “${finding}”.` : 'No tokens yet. Add some above.'));
  }
  function drawRows(fresh) { // fresh: something in the rows changed. Otherwise the list was only scrolled.
    const list = $('tokenList');
    if (listed.length <= LIST_ALL) { if (fresh) list.replaceChildren(...listed.map(tokenRow)); return; }
    const tall = listed.map(rowHeight), sum = (from, to) => tall.slice(from, to).reduce((a, h) => a + h, 0);
    const top = Math.min(listTop, Math.max(0, sum(0) - LIST_TALL));
    const rowsWithin = (spare) => { // of the part that's showing
      let y = 0, from = -1, to = 0;
      tall.forEach((h, i) => {
        if (from < 0 && y + h > top - spare) from = i;
        if (y < top + LIST_TALL + spare) to = i + 1;
        y += h;
      });
      return [from, to];
    };
    const [needFrom, needTo] = rowsWithin(60);
    if (!fresh && needFrom >= listFrom && needTo <= listTo) return;
    [listFrom, listTo] = rowsWithin(320);
    const show = listed.slice(listFrom, listTo), ids = new Set(show.map((t) => t.id));
    if (fresh) list.replaceChildren(mkEl('li', 'blank'), mkEl('li', 'blank'));
    for (const li of [...list.children]) if (li.dataset.id && !ids.has(li.dataset.id)) li.remove();
    let at = list.firstChild.nextSibling; // rows that are staying are left alone
    for (const t of show) {
      if (at.dataset.id === t.id) at = at.nextSibling;
      else list.insertBefore(tokenRow(t), at);
    }
    list.firstChild.style.height = sum(0, listFrom) + 'px';
    list.lastChild.style.height = sum(listTo) + 'px';
    scheduleMeasure();
  }
  let measuring = false;
  function scheduleMeasure() { // remember the real heights, so the scroll bar is right
    if (measuring) return;
    measuring = true;
    requestAnimationFrame(() => {
      measuring = false;
      for (const li of $('tokenList').children) {
        const t = li.dataset.id && byId(li.dataset.id);
        if (t && li.offsetHeight) rowTall.set(rowKey(t), li.offsetHeight + 1);
      }
    });
  }
  function tokenRow(t) {
    const li = document.createElement('li');
    li.dataset.id = t.id;
    if (tokSelected(t.id)) li.className = 'on';
    const dot = mkEl('span', 'dot');
    paintSwatchLike(dot, t.color, t.img);
    const who = mkEl('span', 'who');
    const nm = mkEl('span', 'nm', t.name);
    who.appendChild(nm);
    const lbls = tokenLbls(t);
    if (lbls.length) {
      const row = mkEl('span', 'mini-conds');
      for (const lb of lbls) row.appendChild(lblPill(lb));
      who.appendChild(row);
    }
    const del = mkEl('button', 'icon-btn del');
    del.title = 'Remove from map';
    del.setAttribute('aria-label', `Remove ${t.name}`);
    del.textContent = '×';
    li.append(dot, who);
    if (t.bubble) {
      const say = mkEl('span', 'say-ic');
      say.title = `${t.name} ${t.bubble.kind === 'thought' ? 'thinks' : 'says'}: ${t.bubble.text}`;
      say.innerHTML = t.bubble.kind === 'thought' ? THINK_SVG : SAY_SVG;
      li.appendChild(say);
    }
    const inAreas = hits.get(t.id);
    if (inAreas) {
      const hd = mkEl('span', 'hitdots');
      hd.title = 'In: ' + inAreas.map(tplTitle).join(', ');
      for (const c of new Set(inAreas.map((tp) => tp.color))) {
        const i = document.createElement('i');
        i.style.background = c;
        hd.appendChild(i);
      }
      li.appendChild(hd);
    }
    if (t.size !== 1) {
      const sz = mkEl('span', 'sz', t.size === 0.5 ? '½' : `${t.size}×${t.size}`);
      li.appendChild(sz);
    }
    li.append(eyeBtn(t, t.name), del);
    return li;
  }

  // ------------------------------------------------------------------ selection + editor
  let edSwatches, addSwatches;
  let editSnap = null, editPushed = false;

  function markSelected() { // selecting a token only moves the highlight, on the map and in the list
    for (const el of tokenLayer.children) el.classList.toggle('selected', tokSelected(el.dataset.id));
    for (const li of $('tokenList').children) li.classList.toggle('on', !!li.dataset.id && tokSelected(li.dataset.id));
  }
  function select(id) {
    dropGroup();
    if (id !== selectedId) endEdit();
    if (id && selectedTplId) { selectedTplId = null; renderTemplates(); renderTplList(); renderTplEditor(); }
    selectedId = id;
    markSelected(); renderEditor();
  }
  function renderEditor() {
    const t = byId(selectedId);
    editor.hidden = !t;
    renderTokenRolls();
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
    syncVis($('edVis'), t);
    // labels on this token + a picker for the rest of the library
    $('edLabels').replaceChildren(...tokenLbls(t).map((lb) => lblPill(lb, true)));
    fillLabelPick($('edAddLabel'), S.labels.filter((lb) => !t.labels.includes(lb.id)), 'It has every label');
  }
  function fillLabelPick(sel, avail, none) {
    const sig = avail.map((lb) => lb.id + lb.name).join('|') + '#' + S.labels.length;
    if (sel.dataset.sig !== sig) { // rebuilding an open dropdown would close it
      sel.dataset.sig = sig;
      const opts = [new Option('+ Add label', '')];
      if (!S.labels.length) opts.push(new Option('Create labels in the sidebar first', '__none'));
      else if (!avail.length) opts.push(new Option(none, '__none'));
      for (const lb of avail) opts.push(new Option(lb.name, lb.id));
      for (const o of opts) if (o.value === '__none') o.disabled = true;
      sel.replaceChildren(...opts);
    }
    sel.value = '';
  }

  // ------------------------------------------------------------------ several at once
  // A group is what you drew a box around, or picked with Shift+click: the ids of tokens, templates and notes. It takes
  // the place of the one token or template that's selected, and one thing alone is never a group (except a note, which
  // can't be selected otherwise). Notes that are pinned to the screen, or not shown, are never in it.
  // Its sets are never changed, only replaced, so a drag can hold on to one to go back to.
  const canGroup = (kind, o) => kind !== 'notes' || (S.showNotes && !o.pinned);
  const inGroup = (kind, id) => !!group && group[kind].has(id);
  const groupOf = (kind) => (group ? S[kind].filter((o) => group[kind].has(o.id) && canGroup(kind, o)) : []);
  const groupCount = () => PRIVATE_KINDS.map((k) => [k, groupOf(k).length]).filter(([, n]) => n);
  const groupAll = () => PRIVATE_KINDS.flatMap(groupOf);
  const tokSelected = (id) => id === selectedId || inGroup('tokens', id);
  const selection = () => ({ tok: selectedId, tpl: selectedTplId, group });
  function asGroup({ tok = null, tpl = null, group: g = null }) { // a copy, to add things to
    return {
      tokens: new Set(g ? g.tokens : tok ? [tok] : []), templates: new Set(g ? g.templates : tpl ? [tpl] : []), notes: new Set(g ? g.notes : []),
    };
  }
  function setGroup(g, live = false) { // live: you're still drawing the box
    group = g;
    const all = groupAll();
    if (!live && all.length < 2 && !groupOf('notes').length) { // only one thing: it's just selected, as always
      const tok = groupOf('tokens').length > 0;
      dropGroup();
      if (all.length) (tok ? select : selectTpl)(all[0].id);
      return;
    }
    if (selectedId || selectedTplId) {
      endEdit();
      selectedId = selectedTplId = null;
      renderEditor(); renderTplEditor();
    }
    markGroup();
    if (live) $('groupEditor').hidden = true; else renderGroup();
  }
  function dropGroup() {
    if (!group) return;
    group = null;
    markGroup(); renderGroup();
  }
  function markGroup() {
    markSelected(); renderTemplates(); renderTplList();
    for (const [id, el] of noteEls) el.classList.toggle('selected', inGroup('notes', id));
    for (const li of $('noteList').children) li.classList.toggle('on', inGroup('notes', li.dataset.id));
  }
  function syncGroup() { // something changed: is everything in it still there?
    if (!group || (drag && drag.kind === 'box')) return;
    if (groupAll().length < 2 && !groupOf('notes').length) setGroup(group); else renderGroup();
  }
  function reselect(was) { // as it was, see selection
    if (was.group) return setGroup(was.group);
    selectTpl(null); select(byId(was.tok) ? was.tok : null);
    if (tplById(was.tpl)) selectTpl(was.tpl);
  }
  function togglePick(kind, id, was = selection()) { // Shift+click, or hold and let go: one more, or one less
    const g = asGroup(was), o = S[kind].find((x) => x.id === id);
    if (!o) return;
    if (!canGroup(kind, o)) return toast('That note is pinned to the screen: unpin it to select it with other things', 3200);
    if (!g[kind].delete(id)) g[kind].add(id);
    setGroup(g);
  }
  function renderGroup() {
    const list = groupCount(), all = groupAll(), ts = groupOf('tokens');
    $('groupEditor').hidden = !all.length;
    if (!all.length) return;
    $('grCount').textContent = `${list.length === 1 ? countText(list) : all.length} selected`;
    $('grKinds').hidden = list.length === 1;
    $('grKinds').replaceChildren(...list.map((one) => {
      const chip = mkEl('span', 'rchip'), text = countText([one]), x = mkEl('button', 'x', '×');
      x.dataset.kind = one[0];
      x.title = `Leave out the ${text}`;
      x.setAttribute('aria-label', x.title);
      chip.append(mkEl('span', 'nm', text), x);
      return chip;
    }));
    const priv = all.filter((o) => o.priv).length, mixed = priv > 0 && priv < all.length;
    for (const b of $('grVis').children) {
      const on = !mixed && (b.dataset.priv === '1') === !!priv;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    $('grMixed').hidden = !mixed;
    $('grMixed').textContent = `Some of each: ${priv} of ${all.length} private`;
    // the labels on its tokens, with how many have them if it isn't all
    const uses = (lb) => ts.filter((t) => t.labels.includes(lb.id)).length;
    $('grLbls').hidden = !ts.length;
    $('grLabels').replaceChildren(...S.labels.filter(uses).map((lb) => {
      const pill = lblPill(lb, true), n = uses(lb), x = pill.lastChild;
      if (n < ts.length) pill.insertBefore(mkEl('span', 'of', `${n}/${ts.length}`), x);
      x.title = `Take ${lb.name} off ${n === 1 ? 'the token that has it' : `${n} tokens`}`;
      x.setAttribute('aria-label', x.title);
      return pill;
    }));
    fillLabelPick($('grAddLabel'), S.labels.filter((lb) => uses(lb) < ts.length), 'They all have every label');
  }
  function setGroupPrivate(on = null) { // null: switches it over. Some of each: all private first, so it never shows anything by surprise
    const all = groupAll(), list = groupCount();
    if (!all.length || rp) return;
    if (on === null) on = all.some((o) => !o.priv);
    if (all.every((o) => !!o.priv === on)) return;
    for (const o of all) markPrivate(o, on);
    privacyChanged(...list.map(([k]) => k));
    const what = countText(list) + (all.length === 1 ? ' is' : ' are');
    toast(on ? `${what} private: players can’t see them` : `${what} viewable: players can see them`);
  }
  function deleteGroup() {
    const list = groupCount();
    if (!list.length) return;
    pushHistory();
    for (const [k] of list) { const gone = new Set(groupOf(k)); S[k] = S[k].filter((o) => !gone.has(o)); }
    dropGroup();
    renderNotes(); renderNoteList(); renderBoard(); changed();
    toast(`Deleted ${countText(list)} (Ctrl+Z undoes it)`, 3200);
  }
  // ---- moving together: everything goes the same distance, so it keeps its formation
  const groupFrom = () => groupAll().map((o) => ({ o, x: o.x, y: o.y }));
  function groupStep(dx, dy, free) { // on the grid that's whole squares, or from hex to hex
    if (!S.grid.snap || free || groupAll().length === groupOf('notes').length) return { x: dx, y: dy };
    if (!isHex()) return { x: Math.round(dx), y: Math.round(dy) };
    const from = hexCenter(0, 0), { q, r } = hexAt(from.x + dx, from.y + dy), to = hexCenter(q, r);
    return { x: to.x - from.x, y: to.y - from.y };
  }
  function moveGroup(from, step) { for (const { o, x, y } of from) { o.x = x + step.x; o.y = y + step.y; } }
  const groupMoved = (from) => from.some(({ o, x, y }) => o.x !== x || o.y !== y);
  function drawGroup(dragging = false) {
    for (const el of tokenLayer.children) {
      if (!inGroup('tokens', el.dataset.id)) continue;
      el.classList.toggle('dragging', dragging);
      positionTokenEl(el, byId(el.dataset.id));
    }
    for (const n of groupOf('notes')) syncNoteEl(noteEls.get(n.id), n);
    if (groupOf('templates').length) renderTemplates();
    refreshHits();
  }
  function nudgeGroup(dx, dy) {
    if (!group) return false;
    const [t] = groupOf('tokens'), [tp] = groupOf('templates');
    pushHistory();
    moveGroup(groupFrom(), t ? gridStep(t.x + t.size / 2, t.y + t.size / 2, dx, dy, t.size) : tp ? gridStep(tp.x, tp.y, dx, dy) : { x: dx, y: dy });
    drawGroup(); changed();
    return true;
  }
  // ---- drawing a box around things
  function inBox(d) { // a token's center has to be in it, and the whole of a template or a note: what they lie under isn't meant
    const a = pxToCells(Math.min(d.sx, d.ex), Math.min(d.sy, d.ey)), b = pxToCells(Math.max(d.sx, d.ex), Math.max(d.sy, d.ey));
    const inside = (x0, y0, x1 = x0, y1 = y0) => x0 >= a.x && y0 >= a.y && x1 <= b.x && y1 <= b.y;
    const g = asGroup(d.add ? d.was : {}), k = noteScale() / S.view.z / S.grid.size;
    for (const t of S.tokens) if (inside(t.x + t.size / 2, t.y + t.size / 2)) g.tokens.add(t.id);
    for (const tp of S.templates) if (inside(...tplBBox(tplGeom(tp)))) g.templates.add(tp.id);
    for (const n of S.notes) if (canGroup('notes', n) && inside(n.x, n.y, n.x + n.w * k, n.y + n.h * k)) g.notes.add(n.id);
    return g;
  }
  function drawBox(d) {
    const x = Math.min(d.sx, d.ex), y = Math.min(d.sy, d.ey), w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
    Object.assign(boxRect.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    const g = inBox(d), key = PRIVATE_KINDS.map((k) => [...g[k]].join()).join('|');
    if (key !== d.key) { d.key = key; setGroup(g, true); }
    const n = groupCount(), topEdge = (40 - S.view.y) / S.view.z;
    moveLabel.textContent = countText(n);
    Object.assign(moveLabel.style, { display: n.length ? 'block' : 'none', left: x + w / 2 + 'px', top: Math.max(y - 8 / S.view.z, topEdge) + 'px' });
  }
  function hideBox() {
    boxRect.style.display = moveLabel.style.display = 'none';
    viewport.classList.remove('boxing');
  }
  // ---- press and hold: the drag draws a box then, instead of moving the map. With a finger, letting go of what you
  // held picks it, like Shift+click.
  const HOLD = 400;
  function whenHeld(d, still, go) { // still: is this the same press
    setTimeout(() => {
      if (!still() || d.moved) return;
      d.held = true;
      tapFrom = lastTap = null; // this wasn't a tap
      const r = viewport.getBoundingClientRect(), pulse = $('holdPulse');
      pulse.style.left = d.cx - r.left + 'px';
      pulse.style.top = d.cy - r.top + 'px';
      pulse.classList.remove('go');
      void pulse.offsetWidth;
      pulse.classList.add('go');
      if (go) go();
    }, HOLD);
  }
  function startBox(d) {
    const w = toWorld(d.cx, d.cy);
    Object.assign(d, { kind: 'box', sx: w.x, sy: w.y, ex: w.x, ey: w.y });
    viewport.classList.remove('panning', 'moving');
    viewport.classList.add('boxing');
  }
  // ------------------------------------------------------------------ saved rolls on tokens
  // The selected token's rolls show as buttons beside it, and as removable chips in its card.
  const tokenRolls = (t) => (t.rolls || []).map(savedRollById).filter(Boolean).sort(byLabel);
  function renderTokenRolls() {
    const menu = $('rollMenu'), t = byId(selectedId), mine = t ? tokenRolls(t) : [];
    if (menu.dataset.token !== (t ? t.id : '')) { // another token: its own results only
      menu.dataset.token = t ? t.id : '';
      $('rollMenuResults').replaceChildren();
    }
    menu.hidden = !mine.length;
    const sig = JSON.stringify(mine);
    if (menu.dataset.sig !== sig) {
      menu.dataset.sig = sig;
      $('rollMenuList').replaceChildren(...mine.map((r) => {
        const li = mkEl('li');
        li.dataset.id = r.id;
        tint(li, r.color);
        li.append(rollBtn(r));
        return li;
      }));
    }
    placeRollMenu();
    if (!t) return;
    $('rollMenuList').setAttribute('aria-label', `Rolls for ${t.name}`);
    $('edRolls').replaceChildren(...mine.map((r) => {
      const chip = mkEl('span', 'rchip'), x = mkEl('button', 'x', '×');
      chip.title = `${r.name}: ${rollName(r)}`;
      chip.innerHTML = dieIcon(r.sides);
      x.dataset.id = r.id;
      x.title = `Take ${r.name} off ${t.name}`;
      x.setAttribute('aria-label', x.title);
      chip.append(mkEl('span', 'nm', r.name), x);
      tint(chip, r.color);
      return chip;
    }));
    $('edRolls').classList.toggle('many', mine.length > 6); // scrolls, so the card doesn't outgrow the window
    fillRollPick(t);
  }
  function fillRollPick(t) {
    const sel = $('edAddRoll'), free = (list) => list.filter((r) => !(t.rolls || []).includes(r.id));
    const sig = JSON.stringify([S.savedRolls, S.rollGroups.map((g) => [g.id, g.name]), t.rolls]);
    if (sel.dataset.sig !== sig) { // rebuilding an open dropdown would close it
      sel.dataset.sig = sig;
      const opt = (r) => new Option(`${r.name} (${rollName(r)})`, 'r:' + r.id);
      const opts = [new Option('+ Add roll', '')], loose = free(rollsIn(null));
      const none = !S.savedRolls.length ? 'Save a roll in the dice tray first' : !free(S.savedRolls).length ? 'It has every saved roll' : '';
      if (none) { const o = new Option(none, '__none'); o.disabled = true; opts.push(o); }
      for (const g of [...S.rollGroups].sort(byLabel)) {
        const inside = free(rollsIn(g.id));
        if (!inside.length) continue;
        const og = mkEl('optgroup');
        og.label = g.name;
        if (inside.length > 1) og.append(new Option(`All ${inside.length} in this group`, 'g:' + g.id));
        og.append(...inside.map(opt));
        opts.push(og);
      }
      if (loose.length && opts.length > 1) {
        const og = mkEl('optgroup');
        og.label = 'Not in a group';
        og.append(...loose.map(opt));
        opts.push(og);
      } else opts.push(...loose.map(opt));
      sel.replaceChildren(...opts);
    }
    sel.value = '';
  }
  function setTokenRolls(t, ids) {
    pushHistory();
    t.rolls = ids;
    renderEditor(); changed();
  }
  function addTokenRolls(pick) { // 'r:<roll id>' or 'g:<group id>'
    const t = byId(selectedId), id = pick.slice(2);
    if (!t) return;
    const has = t.rolls || [], add = (pick.startsWith('g:') ? rollsIn(id).map((r) => r.id) : [id]).filter((x) => savedRollById(x) && !has.includes(x));
    if (add.length) setTokenRolls(t, [...has, ...add]);
  }
  function placeRollMenu() { // beside the token, following it as you pan and zoom
    const menu = $('rollMenu'), t = byId(selectedId);
    if (menu.hidden || !t) return;
    const list = $('rollMenuList'), cards = [...$('rollMenuResults').children], GAP = 10, EDGE = 8, CARD = 82;
    const vw = viewport.clientWidth, vh = viewport.clientHeight, z = S.view.z;
    const p = cellsToPx(t.x, t.y), size = t.size * S.grid.size * z;
    const left = S.view.x + p.x * z, top = S.view.y + p.y * z;
    const moving = drag && drag.kind === 'token' && drag.moved;
    const gone = moving || left + size < 0 || top + size < 0 || left > vw || top > vh;
    menu.style.visibility = gone ? 'hidden' : '';
    if (gone) return;
    const mw = menu.offsetWidth, lh = list.offsetHeight;
    for (const c of cards) c.hidden = false;
    const tall = cards.map((c) => c.offsetHeight + 6);
    // Level with the token. There's always room kept above for a result, so the buttons don't move when you roll.
    const minY = EDGE + Math.max(CARD, tall.at(-1) || 0);
    let y = Math.max(minY, Math.min(top + Math.max(0, (size - lh) / 2), $('hudBar').offsetTop - 6 - lh));
    const tray = $('diceTray'), right = (tray.hidden ? vw : tray.offsetLeft) - EDGE;
    const pastCard = editor.offsetLeft + editor.offsetWidth + EDGE, cramped = pastCard + mw > right;
    if (!editor.hidden && y + lh > editor.offsetTop - EDGE && (cramped || left + size + GAP < pastCard)) {
      // its card is in the way: go above the card when that's still beside the token, or the only place with room
      const up = editor.offsetTop - EDGE - lh;
      if (up >= minY && (cramped || up + lh > top)) y = up;
    }
    // to the right of the token (past its card, when that's in the way), or else to the left
    const card = !editor.hidden && y + lh > editor.offsetTop - EDGE ? pastCard : EDGE;
    let x = Math.max(left + size + GAP, card);
    if (x + mw > right) x = left - GAP - mw;
    x = Math.max(EDGE, card, Math.min(x, right - mw));
    menu.style.left = Math.round(x) + 'px';
    menu.style.bottom = Math.round(vh - y - lh) + 'px';
    let room = y - EDGE; // older results than fit above the buttons are in the dice tray
    for (let i = cards.length - 1; i >= 0; i--) { room -= tall[i]; cards[i].hidden = room < 0; }
  }

  // Every change made while one control has the focus is a single undo step: startEdit as it gets the focus,
  // beginEdit before each change, endEdit once it's left or something else is selected.
  function startEdit() { if (!editPushed) editSnap = snapshot(); }
  function endEdit() { editSnap = null; editPushed = false; }
  function groupEdits(card) {
    card.addEventListener('focusin', startEdit);
    card.addEventListener('focusout', endEdit);
  }
  function beginEdit() {
    if (!editPushed) { pushHistory(editSnap || snapshot()); editPushed = true; }
  }
  function editSelected(fn) {
    const t = byId(selectedId);
    if (!t) return;
    beginEdit();
    fn(t);
    refreshToken(t);
    const moved = updateHits(null, true);
    renderTokenList(); renderEditor();
    if (moved) { renderTplList(); renderTplEditor(); }
    changed();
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
  async function withPicture(file, use) {
    try { use(await imageFileToToken(file)); } catch (err) { toast(err.message, 4000, true); }
  }
  function setSelectedPicture(data) {
    pushHistory(); editPushed = true; // always an undo step of its own
    editSelected((t) => { t.img = registerImage(data); });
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
        color: addColor, size, img: imgId, x: spot.x, y: spot.y, labels: [], rolls: [],
      };
      markPrivate(t, S.newPrivate);
      S.tokens.push(t);
      last = t;
    }
    dropGroup();
    selectedId = last.id;
    endEdit(); stopFinding();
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
    const copy = { ...t, id: uid(), name: `${stem} ${Math.max(max, 1) + 1}`, x: spot.x, y: spot.y, labels: [...t.labels], rolls: [...(t.rolls || [])] };
    delete copy.bubble; // the copy hasn't said anything yet
    S.tokens.push(copy);
    selectedId = copy.id;
    endEdit(); stopFinding();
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
    const step = gridStep(t.x + t.size / 2, t.y + t.size / 2, dx, dy, t.size);
    let x = t.x + step.x, y = t.y + step.y;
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

  // Tablets can't draw pictures as big as a PC can, and don't say so: the canvas just stays empty.
  // Try the size we want, then smaller ones, until one really takes ink. sizeAt(k) -> { w, h, ... } at k times the size.
  function canvasThatFits(sizeAt) {
    for (let k = 1; k > 0.05; k *= 0.7) {
      const size = sizeAt(k), c = document.createElement('canvas');
      c.width = size.w; c.height = size.h;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillRect(size.w - 1, size.h - 1, 1, 1);
        if (ctx.getImageData(size.w - 1, size.h - 1, 1, 1).data[3]) return { ...size, c, ctx };
      }
      c.width = c.height = 0;
    }
    throw new Error('This device ran out of room to draw that map.');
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
  // An animated map is a video: muted and looping, where the picture would be. Browsers let muted video play by itself.
  let mapVid = null;
  const isVideoBlob = (b) => (b.type || '').startsWith('video/');
  const VIDEO_TYPES = { '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska' };
  function asVideo(file) { // a video file the browser didn't name: named, so it's known for one after a reload too
    if (isVideoBlob(file)) return file;
    const ext = (/\.[^.]+$/.exec(file.name || '') || [''])[0].toLowerCase();
    return new Blob([file], { type: VIDEO_TYPES[ext] || 'video/mp4' });
  }
  function loadVideo(url) {
    return new Promise((res, rej) => {
      const v = document.createElement('video');
      let done = false, timer = 0;
      const fail = (msg) => {
        if (done) return;
        done = true; clearTimeout(timer);
        v.removeAttribute('src'); v.load();
        rej(new Error(msg || 'This browser can’t show that video. Convert it to MP4 (H.264 video), for example with the free HandBrake.'));
      };
      Object.assign(v, { id: 'mapVid', muted: true, defaultMuted: true, loop: true, playsInline: true, preload: 'auto', disablePictureInPicture: true });
      v.setAttribute('aria-hidden', 'true');
      v.addEventListener('loadedmetadata', () => {
        if (!v.videoWidth || !v.videoHeight) return fail(); // only its sound plays here
        done = true; clearTimeout(timer); res(v);
      });
      v.addEventListener('error', () => fail());
      timer = setTimeout(() => fail('That video took too long to open.'), 30000);
      v.src = url;
    });
  }
  function dropMapVideo() {
    if (!mapVid) return;
    mapVid.pause(); mapVid.removeAttribute('src'); mapVid.load(); mapVid.remove();
    mapVid = null;
  }
  // Pausing an animated map, or picking a moment of it (under its name in the Map panel). The Player View shows the
  // same frame: while it plays the two windows aren't frame for frame together, which a loop doesn't need.
  let mapHold = null;  // the board's animated map is paused: { id, at } (kept with the board)
  let pvMapT = null;   // in the Player View: how the board's window has it, { id, paused, at, when }
  let mapScrub = false;
  const cleanHold = (h) => (h && typeof h.id === 'string' && Number.isFinite(h.at) ? { id: h.id, at: Math.max(0, h.at) } : null);
  function mapTimeApply() { // the map video, as it should be in this window
    const v = mapVid;
    if (!v || !S.map) return;
    let paused = false, at = null;
    if (isPlayerView) {
      const t = pvMapT && pvMapT.id === S.map.id ? pvMapT : null;
      if (t) { paused = t.paused; at = t.paused ? t.at : t.at + (performance.now() - t.when) / 1000; }
    } else if (!rp && mapHold && mapHold.id === S.map.id) { paused = true; at = mapHold.at; }
    if (at !== null) { const d = v.duration; v.currentTime = Number.isFinite(d) && d > 0 ? at % d : at; }
    if (paused) v.pause(); else v.play().catch((err) => console.warn(err));
  }
  function mapTimeTell() { // the Player View: paused or not, and where
    if (!pv || !pv.ready) return;
    if (mapHold) tell(pv.win, 'maptime', { id: mapHold.id, paused: true, at: mapHold.at });
    else if (!rp && mapVid && S.map) tell(pv.win, 'maptime', { id: S.map.id, paused: false, at: mapVid.currentTime });
  }
  function mapVidToggle() {
    if (!mapVid || rp || !S.map) return;
    if (mapHold) { mapHold = null; mapVid.play().catch((err) => console.warn(err)); } else { mapVid.pause(); mapHold = { id: S.map.id, at: mapVid.currentTime }; }
    mapTimeTell(); changed(); renderMapVid();
  }
  function mapVidSeek(frac, done) {
    const v = mapVid, d = v && v.duration;
    if (!v || rp || !Number.isFinite(d) || !(d > 0)) return;
    v.currentTime = clamp(frac * d, 0, Math.max(0, d - 0.05)); // (the very end is the start again)
    if (mapHold) mapHold.at = v.currentTime;
    if (done) { mapTimeTell(); if (mapHold) changed(); }
  }
  function renderMapVid() {
    const row = $('mapVidRow'), v = mapVid;
    row.hidden = !v || !!rp;
    if (row.hidden) return;
    const d = v.duration, known = Number.isFinite(d) && d > 0, icon = v.paused ? 'play' : 'pause', btn = $('mapVidPlay');
    if (btn.dataset.icon !== icon) { btn.replaceChildren(mIcon(icon)); btn.dataset.icon = icon; }
    btn.title = v.paused ? 'Play the animation' : 'Pause the animation';
    btn.setAttribute('aria-label', btn.title);
    const pos = $('mapVidPos');
    pos.disabled = !known;
    if (!mapScrub) pos.value = known ? Math.round((v.currentTime / d) * 1000) : 0;
    $('mapVidTime').textContent = known ? `${mTime(v.currentTime)} / ${mTime(d)}` : mTime(v.currentTime);
  }
  function bindMapVid() {
    $('mapVidPlay').addEventListener('click', mapVidToggle);
    const pos = $('mapVidPos');
    pos.addEventListener('input', () => { mapScrub = true; mapVidSeek(pos.value / 1000, false); renderMapVid(); });
    pos.addEventListener('change', () => { mapScrub = false; mapVidSeek(pos.value / 1000, true); renderMapVid(); });
  }
  async function setMap(m, { fit = true } = {}) {
    const url = URL.createObjectURL(m.blob);
    let img = null, vid = null;
    try {
      if (isVideoBlob(m.blob)) vid = await loadVideo(url); else img = await loadImage(url);
    } catch (e) { URL.revokeObjectURL(url); throw e; }
    dropMapVideo();
    if (S.map && S.map.url) URL.revokeObjectURL(S.map.url);
    S.map = {
      id: m.id || uid(), // lets an encounter recording notice when the map is swapped
      name: m.name || 'Map', blob: m.blob, url,
      width: vid ? vid.videoWidth : img.naturalWidth, height: vid ? vid.videoHeight : img.naturalHeight,
      pdfBlob: m.pdfBlob || null, page: m.page || 1, pageCount: m.pageCount || 1,
    };
    if (!isPlayerView && !rp && mapHold && mapHold.id !== S.map.id) mapHold = null; // another map: it plays
    if (vid) {
      mapImg.removeAttribute('src');
      vid.style.width = S.map.width + 'px';
      vid.style.height = S.map.height + 'px';
      mapImg.after(vid);
      mapVid = vid;
      if (!isPlayerView) for (const t of ['timeupdate', 'play', 'pause', 'durationchange', 'seeked']) vid.addEventListener(t, renderMapVid);
      mapTimeApply();
    } else mapImg.src = url;
    mapImg.style.width = S.map.width + 'px';
    mapImg.style.height = S.map.height + 'px';
    document.body.classList.add('has-map');
    renderGrid(); renderMapInfo();
    if (fit) fitMap();
  }
  function renderMapInfo() {
    renderMapVid();
    const meta = $('mapMeta'), row = $('pdfPageRow'), sel = $('pdfPage');
    const m = S.map;
    if (!m) {
      meta.textContent = finger.matches ? 'No map yet. Load a picture, a PDF or a video, or start a blank battlefield.'
        : 'No map yet. Drag a file onto the window, paste an image, or start a blank battlefield.';
      row.hidden = true;
      return;
    }
    const size = hexXY(m.width / S.grid.size, m.height / S.grid.size); // hex rows are packed closer together
    const { x: cols, y: rows } = isHex() ? hexXY(size.x, Math.max(0, (size.y - 2 * HEX_R) / HEX_ROW + 1)) : size;
    meta.replaceChildren();
    const b = mkEl('b', '', m.name + (m.pdfBlob ? ` (page ${m.page})` : ''));
    meta.append(b, document.createElement('br'),
      `${m.width} × ${m.height} px · about ${cols.toFixed(1)} × ${rows.toFixed(1)} ${isHex() ? 'hexes' : 'squares'}`);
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
      const { vp, c: canvas, ctx } = canvasThatFits((k) => {
        const at = page.getViewport({ scale: scale * k });
        return { vp: at, w: Math.floor(at.width), h: Math.floor(at.height) };
      });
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
  const isVideo = (f) => mediaKind(f) === 'video'; // (see the Media panel)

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
      } else if (isVideo(file)) {
        toast('Opening the video…', 0);
        await setMap({ name: file.name, blob: asVideo(file) });
        toast('Animated map loaded');
      } else {
        return toast('That file type isn’t supported. Use PNG, JPG, WebP, PDF, MP4 or WebM.', 4000, true);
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
  const BLANK_MAX = 500; // squares each way
  const createBlank = queued(async () => {
    const asked = [parseInt($('blankW').value, 10) || 30, parseInt($('blankH').value, 10) || 20];
    const [cols, rows] = asked.map((n) => clamp(n, 1, BLANK_MAX));
    const tooBig = Math.max(...asked) > BLANK_MAX, slow = cols * rows > 10000; // big ones take a few seconds
    $('blankW').value = cols; $('blankH').value = rows;
    if (slow) toast('Making the map…', 0);
    const color = $('blankColor').value;
    const best = Math.min(70, Math.floor(12000 / Math.max(cols, rows)));
    const { c, ctx, cell } = canvasThatFits((k) => {
      const cell = Math.max(4, Math.floor(best * k));
      if (!isHex()) return { cell, w: cols * cell, h: rows * cell };
      const n = hexXY(cols, rows); // every other row is shifted half a hex, and the rows overlap
      const dim = hexXY((n.x + (n.y > 1 ? 0.5 : 0)) * cell, ((n.y - 1) * HEX_ROW + 2 * HEX_R) * cell);
      return { cell, w: Math.ceil(dim.x), h: Math.ceil(dim.y) };
    });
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
    if (tooBig) toast(`Blank maps go up to ${BLANK_MAX} × ${BLANK_MAX}, so this one is ${cols} × ${rows}.`, 5000);
    else if (slow) toast('Map ready');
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
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); // a tablet asks first: the file must still be there when you say yes
  }
  async function exportScene() {
    try {
      toast('Preparing scene file…', 0);
      const data = {
        app: APP_ID, version: 1, savedAt: new Date().toISOString(),
        grid: S.grid, tokens: S.tokens, templates: S.templates, labels: S.labels, notes: S.notes, savedRolls: S.savedRolls, rollGroups: S.rollGroups, hitRule: S.hitRule,
        images: usedImages(), showNames: S.showNames, showLabels: S.showLabels, showNotes: S.showNotes, coords: S.coords,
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
      rolls: Array.isArray(t.rolls) ? [...new Set(t.rolls.filter((x) => typeof x === 'string'))].slice(0, SAVED_ROLLS_MAX) : [],
    };
    const b = t.bubble, text = b && typeof b === 'object' ? bubbleText(b.text) : '';
    if (text) out.bubble = { kind: bubbleKind(b.kind), text };
    return markPrivate(out, t.priv === true);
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
    return markPrivate({
      id: typeof n.id === 'string' && n.id ? n.id : uid(),
      text: String(n.text || '').replace(/\r\n?/g, '\n').slice(0, NOTE_TEXT_MAX),
      color: HEX.test(n.color) ? n.color : NOTE_COLORS[0][1],
      x: num(n.x, 0), y: num(n.y, 0),
      w: clamp(num(n.w, 200), NOTE_MIN_W, NOTE_MAX), h: clamp(num(n.h, 150), NOTE_MIN_H, NOTE_MAX),
      pinned: !!n.pinned,
    }, n.priv === true);
  }
  // drop label ids that are no longer in the library
  function pruneTokenLabels() {
    const ok = new Set(S.labels.map((l) => l.id));
    for (const t of S.tokens) t.labels = (t.labels || []).filter((id) => ok.has(id));
  }
  // the same for saved rolls that are gone
  function pruneTokenRolls() {
    const ok = new Set(S.savedRolls.map((r) => r.id));
    for (const t of S.tokens) t.rolls = (t.rolls || []).filter((id) => ok.has(id));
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
    out.type = GRID_TYPES[g.type] ? g.type : 'square'; // files from before hex grids have no type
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
  async function readAppFile(file) { // null when it isn't one of ours
    try {
      const data = JSON.parse(await file.text());
      return data && APP_IDS.includes(data.app) ? data : null;
    } catch { return null; }
  }
  // Labels and saved rolls that come with a file are added to yours. One you already have (same name)
  // stays as it is. Both tell what each of the file's ids is called here.
  function mergeLabels(list) {
    const ids = new Map();
    for (const l of list) {
      const same = lblById(l.id) || S.labels.find((x) => x.name.toLowerCase() === l.name.toLowerCase());
      if (!same) S.labels.push(l);
      ids.set(l.id, (same || l).id);
    }
    return ids;
  }
  function mergeRolls(fileRolls, fileGroups, tokens) {
    const myRolls = S.savedRolls;
    const mineFor = (r) => myRolls.find((m) => m.id === r.id) || myRolls.find((m) => m.name.toLowerCase() === r.name.toLowerCase());
    let newRolls = fileRolls.filter((r) => !mineFor(r));
    const groupIds = new Map(), room = Math.max(0, SAVED_ROLLS_MAX - myRolls.length), left = newRolls.length - room;
    if (left > 0) { // too many to keep them all: the ones on its tokens come first
      const used = new Set(tokens.flatMap((t) => t.rolls));
      newRolls = [...newRolls.filter((r) => used.has(r.id)), ...newRolls.filter((r) => !used.has(r.id))].slice(0, room);
    }
    const ids = new Map(fileRolls.map((r) => [r.id, (mineFor(r) || r).id]));
    for (const g of fileGroups) {
      const same = rollGroupById(g.id) || rollGroupNamed(g.name);
      if (same) groupIds.set(g.id, same.id);
      // (not one that would only be empty because you already have all of its rolls)
      else if (S.rollGroups.length < ROLL_GROUPS_MAX && (newRolls.some((r) => r.group === g.id) || !fileRolls.some((r) => r.group === g.id))) S.rollGroups.push(g);
    }
    for (const r of newRolls) r.group = groupIds.get(r.group) || (rollGroupById(r.group) ? r.group : null);
    S.savedRolls = [...myRolls, ...newRolls];
    const full = left > 0 ? `${left} saved roll${left === 1 ? '' : 's'} didn’t fit: the limit is ${SAVED_ROLLS_MAX}.` : '';
    return { ids, full };
  }
  function adoptIds(tokens, labelIds, rollIds) {
    for (const t of tokens) {
      t.labels = [...new Set(t.labels.map((id) => labelIds.get(id) || id))];
      t.rolls = [...new Set(t.rolls.map((id) => rollIds.get(id) || id))];
    }
    pruneTokenLabels(); pruneTokenRolls();
  }
  const cleanList = (arr, clean) => (Array.isArray(arr) ? arr : []).map(clean).filter(Boolean);
  const cleanHitRule = (r) => (HIT_RULES.includes(r) ? r : 'touch');
  // The board in a scene file, the autosave or a step of a replay. Load S.images first: a token whose
  // picture is missing goes back to its letters.
  function loadBoard(d) {
    S.grid = cleanGrid(d.grid);
    S.hitRule = cleanHitRule(d.hitRule);
    S.tokens = cleanList(d.tokens, cleanToken);
    for (const t of S.tokens) if (t.img && !S.images[t.img]) t.img = null;
    S.templates = cleanList(d.templates, cleanTemplate);
    S.notes = cleanList(d.notes, cleanNote);
  }
  function loadShown(d) {
    S.showNames = !!d.showNames;
    S.showLabels = d.showLabels !== false;
    S.showNotes = d.showNotes !== false;
    if (COORDS.includes(d.coords)) S.coords = d.coords; // older files don't say: leave it as it is
    if (S.coords !== 'off') coordsOn = S.coords;
  }
  const importScene = queued(async (file) => {
    const data = await readAppFile(file);
    if (!data) return toast('That isn’t a soloabletable scene or encounter file.', 4000, true);
    if (data.kind === 'encounter') return startReplay(data);
    if (rp) return toast('Exit the replay first, then open a scene.');
    try {
      if (data.map && typeof data.map.image === 'string' && /^data:(image|video)\//.test(data.map.image)) {
        await setMap({ name: data.map.name || 'Map', blob: dataUrlToBlob(data.map.image), page: 1 }, { fit: false });
      }
      S.images = { ...S.images, ...cleanImages(data.images) };
      loadBoard(data); loadShown(data);
      const groups = cleanRollGroups(data.rollGroups);
      const rolls = mergeRolls(cleanSavedRolls(data.savedRolls, groups), groups, S.tokens);
      adoptIds(S.tokens, mergeLabels(cleanLabels(data.labels)), rolls.ids);
      renderSavedRolls();
      dropGroup();
      selectedId = null; selectedTplId = null; selectedLblId = null;
      stopPlacing(); stopFinding();
      undoStack.length = 0; redoStack.length = 0;
      syncGridInputs(); updateUnits(); renderGrid(); renderMapInfo(); renderBoard(); fitMap();
      renderNotes(); renderNoteList();
      await saveMap(); changed();
      if (rolls.full) toast(`Scene loaded, but ${rolls.full}`, 6000); else toast('Scene loaded');
    } catch (err) {
      console.error(err);
      toast('That scene file could not be loaded.', 4000, true);
    }
  });
  // Put a scene file's tokens on the map that's open, with their pictures, labels and saved rolls.
  // Nothing else in the file is used, and anyone already on the map (same name) isn't added twice.
  const addCharacters = queued(async (file) => {
    const data = await readAppFile(file);
    if (!data) return toast('That isn’t a soloabletable scene file.', 4000, true);
    if (data.kind === 'encounter') return toast('That’s a recorded encounter. Pick a scene file instead.', 4000, true);
    if (rp) return toast('Exit the replay first, then add characters.');
    const all = cleanList(data.tokens, cleanToken);
    if (!all.length) return toast('There are no tokens in that scene file.', 4000, true);
    const key = (t) => t.name.trim().toLowerCase(), here = new Set(S.tokens.map(key));
    const added = all.filter((t) => !here.has(key(t))), already = all.filter((t) => here.has(key(t)));
    if (!added.length) return toast('Everyone in that file is already on the map.', 4000);
    pushHistory();
    // only the labels and rolls these tokens use
    const uses = (k) => { const ids = new Set(added.flatMap((t) => t[k])); return (o) => ids.has(o.id); };
    const groups = cleanRollGroups(data.rollGroups), theirs = cleanSavedRolls(data.savedRolls, groups).filter(uses('rolls'));
    const labelIds = mergeLabels(cleanLabels(data.labels).filter(uses('labels')));
    const rolls = mergeRolls(theirs, groups.filter((g) => theirs.some((r) => r.group === g.id)), added);
    const images = cleanImages(data.images), c = viewCenterCells();
    for (const t of added) {
      const spot = findFreeSpot(t.size, c.x, c.y, S.tokens);
      Object.assign(t, { id: uid(), x: spot.x, y: spot.y, img: registerImage(images[t.img]) });
      delete t.bubble; // what they said belongs to the other scene
      if (S.newPrivate) t.priv = true;
      S.tokens.push(t);
    }
    adoptIds(added, labelIds, rolls.ids);
    endEdit(); stopFinding();
    renderSavedRolls(); renderTokens(); changed();
    toast(`Added ${nameList(added.map((t) => t.name))}${already.length ? `. Already on the map: ${nameList(already.map((t) => t.name))}` : ''}${rolls.full ? `. ${rolls.full}` : ''}`, rolls.full ? 6000 : 4000);
  });

  // ------------------------------------------------------------------ starting, continuing and leaving a board
  function drawBoard(view = null) { // everything, after S got another board in it
    syncGridInputs(); renderMapInfo(); renderGrid(); updateUnits(); renderSavedRolls(); renderBoard();
    if (view && S.map) { S.view = view; applyView(); } else fitMap();
    renderNotes(); renderNoteList(); renderRecUI(); syncPrivacy(); pvSoon();
  }
  function resetBoard() {
    stopPlacing(); stopFinding(); endEdit();
    if (calibrating) stopCalibrate();
    if (editingRoll || editingGroup) closeDiceForm();
    toggleDice(false); clearResults();
    dropGroup();
    selectedId = selectedTplId = selectedLblId = null;
    clearMap();
    Object.assign(S, JSON.parse(EMPTY_BOARD), { newPrivate: S.newPrivate, tplPrivate: S.tplPrivate, secretRolls: S.secretRolls }); // those are about you, not the board
    undoStack.length = redoStack.length = 0;
    rec = lastRec = null;
  }
  async function openBoard(id) { // false: it isn't there
    let st, mapRec, recording, recPics;
    try { [st, mapRec, recording, recPics] = await Promise.all(boardKeys(id).map((k) => idb.get(k))); } catch (err) { storageFailed(err); }
    if (!st && !mapRec) return false;
    resetBoard();
    setBoardId(id);
    if (st) {
      S.images = cleanImages(st.images);
      loadBoard(st); loadShown(st);
      S.labels = cleanLabels(st.labels);
      pruneTokenLabels();
      S.rollGroups = cleanRollGroups(st.rollGroups);
      S.savedRolls = cleanSavedRolls(st.savedRolls, S.rollGroups);
      pruneTokenRolls();
      S.newPrivate = st.newPrivate === true;
      S.tplPrivate = (st.tplPrivate ?? st.newPrivate) === true;
      S.secretRolls = st.secretRolls === true;
    }
    mapHold = cleanHold(st && st.mapHold); // an animated map that was paused
    if (mapRec && mapRec.blob) {
      try {
        await setMap(mapRec, { fit: false });
        if (!mapRec.id) saveMap(); // maps saved before ids existed: keep the new id
      } catch (err) { console.warn(err); }
    }
    const v = st && st.view;
    drawBoard(v && Number.isFinite(v.z) ? { x: num(v.x, 0), y: num(v.y, 0), z: clamp(v.z, 0.03, 12) } : null);
    loadRecording(recording, recPics);
    return true;
  }
  // The earlier boards, newest first, on the start screen. Older ones than that are deleted, and so are empty ones.
  let past = [];
  async function showPast() {
    try {
      const parts = boardKeys(''); // (the Media list's keys aren't a board's)
      const ids = new Set((await idb.keys()).filter((k) => parts.includes(k.split(':')[0])).map((k) => (k.includes(':') ? k.slice(k.indexOf(':') + 1) : '')));
      ids.delete(boardId);
      const all = await Promise.all([...ids].map(async (id) => {
        const [st, map, recording] = await Promise.all(boardKeys(id).slice(0, 3).map((k) => idb.get(k)));
        return { id, st: st || {}, map, full: !!map || hasContent(st || {}) || !!(recording && recording.steps.length) };
      }));
      const full = all.filter((b) => b.full).sort((a, b) => num(b.st.at, 0) - num(a.st.at, 0));
      past = full.slice(0, BOARDS_KEPT);
      const gone = all.filter((b) => !past.includes(b));
      if (gone.length) await idb.remove(gone.flatMap((b) => boardKeys(b.id)));
    } catch (err) { past = []; storageFailed(err); }
    $('pastBoards').hidden = !past.length;
    $('pastOlder').hidden = past.length < 2;
    if (!past.length) return;
    $('pastLast').textContent = aboutBoard(past[0]);
    $('pastOlder').replaceChildren('Or an earlier one:', ...past.slice(1).map((b) => {
      const btn = mkEl('button', 'link', aboutBoard(b));
      btn.dataset.id = b.id;
      return btn;
    }));
  }
  function aboutBoard({ st, map }) {
    const n = Array.isArray(st.tokens) ? st.tokens.length : 0;
    return [map ? snip(map.name.replace(/\.[^.]+$/, '')) : 'No map', n && `${n} token${n === 1 ? '' : 's'}`,
      st.at && new Date(st.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ');
  }
  // Nothing may be half done when the board changes: what's being typed counts as finished.
  function readyToLeave(then) {
    if (rp) return toast(`Exit the replay first, then ${then}.`);
    if (rec) return toast(`Stop the recording first, then ${then}.`);
    if (document.activeElement) document.activeElement.blur();
    return true;
  }
  const continueBoard = queued(async (id) => {
    if (!readyToLeave('continue that board')) return;
    await saveState();
    if (!(await openBoard(id))) toast('That board isn’t there any more.', 4000, true);
    await showPast();
  });
  const newBoard = queued(async () => {
    if (!readyToLeave('start a new board')) return;
    if (!worthSaving()) return toast('This board is already empty.');
    await saveState();
    if (!storageOk && !confirm('Autosave isn’t available in this browser, so this board can’t be brought back. Start a new one anyway?')) return;
    const left = boardId;
    setBoardId(null); resetBoard(); drawBoard();
    await showPast();
    toast(past.some((b) => b.id === left) ? 'New board. “Continue last board” brings the other one back.' : 'New board', 3500);
  });
  const deletePast = queued(async () => {
    const n = past.length;
    if (!confirm(`Delete ${n === 1 ? 'your saved board' : `your ${n} saved boards`} from this browser? This can’t be undone. Scene files you saved aren’t affected.`)) return;
    try { await idb.remove(past.flatMap((b) => boardKeys(b.id))); } catch (err) { storageFailed(err); }
    await showPast();
    toast(n === 1 ? 'Saved board deleted' : 'Saved boards deleted');
  });

  // ------------------------------------------------------------------ toast
  let toastTimer = 0;
  function toast(msg, ms = 2200, isError = false) {
    toastEl.textContent = inTouch(msg);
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
  // mid-drag, so it lights up where it will land. Says whether anything changed, for the lists that show it.
  function updateHits(override = null, noPulse = false) {
    const prev = hits;
    hits = computeHits(override);
    for (const el of tokenLayer.children) applyHitStyle(el, noPulse ? null : prev);
    const sig = [...hits].map(([k, v]) => k + ':' + v.map((tp) => tp.id + tp.color + tp.name).join(',')).join('|');
    if (sig === hitSig) return false;
    hitSig = sig;
    return true;
  }
  function refreshHits(override, noPulse) {
    if (updateHits(override, noPulse)) { renderTokenList(); renderTplList(); renderTplEditor(); }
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
      const one = tp.id === selectedTplId, sel = one || inGroup('templates', tp.id), isPreview = tp === preview, priv = isPreview ? S.tplPrivate : tp.priv;
      const ang = hasAngle(tp.kind) ? tp.angle : 0, a = (ang * Math.PI) / 180;
      const g = svgEl('g', {
        class: 'tpl' + (sel ? ' selected' : '') + (isPreview ? ' preview' : '') + (priv ? ' priv' : ''),
        transform: `translate(${p.cx} ${p.cy}) rotate(${ang})`,
      });
      g.dataset.id = tp.id;
      const shape = tplShapeEl(tp, p);
      shape.setAttribute('class', 'tpl-shape');
      shape.setAttribute('fill', tp.color);
      shape.setAttribute('stroke', tp.color);
      shape.setAttribute('stroke-width', 2 * iz);
      if (priv) shape.setAttribute('stroke-dasharray', `${2 * iz} ${5 * iz}`);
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
      text.textContent = tplTitle(tp) + (priv ? ' (private)' : '');
      below.appendChild(text);

      if (one && hasAngle(tp.kind)) { // aim / rotate handle
        // lines/cones: at the far end, but never so far out that a long bolt puts it off-screen
        const reach = tp.kind === 'rect' ? p.l / 2 + 26 * iz : Math.min(p.l, 150 * iz);
        const hx = p.cx + reach * Math.cos(a), hy = p.cy + reach * Math.sin(a);
        if (tp.kind === 'rect') {
          above.appendChild(svgEl('line', {
            class: 'tpl-stem', x1: p.cx + (p.l / 2) * Math.cos(a), y1: p.cy + (p.l / 2) * Math.sin(a), x2: hx, y2: hy, 'stroke-width': 1.5 * iz,
          }));
        }
        const h = svgEl('circle', { class: 'tpl-handle', cx: hx, cy: hy, r: (finger.matches ? 11 : 7) * iz, stroke: tp.color, 'stroke-width': 3 * iz });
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
    const hex = isHex(), flat = S.grid.type === 'hexflat';
    for (const el of document.querySelectorAll('.cell-one')) el.textContent = hex ? 'hex' : 'square';
    for (const el of document.querySelectorAll('.cell-many')) el.textContent = hex ? 'hexes' : 'squares';
    $('gridSizeName').textContent = hex ? 'Hex width' : 'Square';
    $('gridSize').title = hex ? 'From one flat side to the opposite one, in map pixels' : 'Width of one square, in map pixels';
    $('calibUnit').textContent = !hex ? 'sq across' : flat ? 'hexes, stacked' : 'hexes, side by side';
    $('gridDiagField').hidden = hex; // hexes have no diagonals
    $('hitHalf').textContent = `half of one of its ${hex ? 'hexes' : 'squares'}`;
    for (const id of ['addSize', 'edSize']) for (const o of $(id).options) o.textContent = sizeLabel(+o.value);
    syncCalibHint();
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
      if (tp.id === selectedTplId || inGroup('templates', tp.id)) li.className = 'on';
      const icon = tplIcon(tp.kind);
      icon.style.color = tp.color;
      const nm = mkEl('span', 'nm', tplTitle(tp));
      if (tp.name) {
        const d = mkEl('span', 'sub', ' · ' + describeTpl(tp));
        nm.appendChild(d);
      }
      const n = hitsFor(tp.id).length;
      const cnt = mkEl('span', 'hitcount' + (n ? ' some' : ''), n ? `${n} in` : 'empty');
      cnt.title = n ? hitsFor(tp.id).map((t) => t.name).join(', ') : 'No tokens inside';
      const del = mkEl('button', 'icon-btn del');
      del.title = 'Remove template';
      del.setAttribute('aria-label', `Remove ${tplTitle(tp)}`);
      del.textContent = '×';
      li.append(icon, nm, cnt, eyeBtn(tp, tplTitle(tp)), del);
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
    syncVis($('tplEdVis'), tp);
    const inside = hitsFor(tp.id);
    $('tplEdHitCount').textContent = inside.length
      ? `${inside.length} token${inside.length === 1 ? '' : 's'} in the area (${describeTpl(tp)})`
      : `Nobody in the area (${describeTpl(tp)})`;
    const box = $('tplEdHits');
    box.replaceChildren();
    for (const t of inside) {
      const b = mkEl('button', 'chip');
      b.dataset.id = t.id;
      b.title = 'Select ' + t.name;
      const dot = mkEl('span', 'dot');
      paintSwatchLike(dot, t.color, t.img);
      b.append(dot, t.name);
      box.appendChild(b);
    }
  }

  function selectTpl(id) {
    dropGroup();
    if (id !== selectedTplId) endEdit();
    if (id && selectedId) {
      selectedId = null;
      markSelected(); renderEditor();
    }
    selectedTplId = id;
    renderTemplates(); renderTplList(); renderTplEditor();
  }
  function templatesChanged() {
    renderTemplates();
    if (updateHits()) renderTokenList();
    renderTplList(); renderTplEditor(); changed();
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
    const step = gridStep(tp.x, tp.y, dx, dy);
    tp.x += step.x; tp.y += step.y;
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
  function startPlacing(dragged = false) { // dragged: it's on its way out of the sidebar, see moveTplDrag
    if (calibrating) stopCalibrate();
    if (!dragged) tuckPanel();
    placing = readTplForm();
    select(null); selectTpl(null);
    viewport.classList.add('placing');
    $('tplPlaceBtn').classList.add('active');
    $('placeHintWhat').textContent = tplTitle(placing) + (placing.name ? ` (${describeTpl(placing)})` : '');
    $('placeHintAim').hidden = !(placing.kind === 'line' || placing.kind === 'cone');
    $('placeHint').hidden = dragged;
  }
  function endPlacing() {
    placing = null; preview = null;
    viewport.classList.remove('placing');
    $('tplPlaceBtn').classList.remove('active');
    $('placeHint').hidden = true;
  }
  function stopPlacing() {
    if (!placing) return;
    endPlacing();
    renderTemplates(); refreshHits();
  }
  function hidePreview() {
    if (!preview) return;
    preview = null;
    renderTemplates(); refreshHits();
  }
  function dropTemplate(pt) { // it's selected, so you can move, aim or turn it straight away
    pushHistory();
    const tp = cleanTemplate({ ...placing, id: uid(), x: pt.x, y: pt.y, priv: S.tplPrivate });
    S.templates.push(tp);
    endPlacing();
    selectTpl(tp.id);
    refreshHits();
    return tp;
  }
  function placedTip() {
    if (placedTipShown) return;
    placedTipShown = true;
    toast('Selected template: drag to move · white handle aims · Delete removes', 3200);
  }
  function tplPointAt(e) {
    const w = toWorld(e.clientX, e.clientY), c = pxToCells(w.x, w.y);
    return S.grid.snap && !(e.altKey || e.shiftKey) ? snapPoint(c.x, c.y) : c;
  }
  function updatePreview(e) {
    const pt = tplPointAt(e);
    if (preview && preview.x === pt.x && preview.y === pt.y) return;
    preview = { ...placing, id: '__preview', x: pt.x, y: pt.y };
    scheduleFrame(() => { renderTemplates(); refreshHits(); });
  }
  // A shape can be dragged out of the sidebar: it takes what's set in the form, and lands where you let go.
  let tplDrag = null; // { kind, btn, pointerId, sx, sy, started }
  const overMap = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); return !!el && viewport.contains(el) && !el.closest('.hud'); };
  function moveTplDrag(e) {
    const d = tplDrag;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < Math.max(5, slopOf(e))) return;
      d.started = true;
      if (isTyping(document.activeElement)) document.activeElement.blur();
      setTplKind(d.kind);
      startPlacing(true);
      const icon = tplIcon(d.kind);
      icon.style.color = onDark(tplColor);
      lblGhost.replaceChildren(icon, mkEl('span', 'hint', 'Drop it on the map'));
      lblGhost.classList.remove('ok');
      document.body.classList.add('lbl-dragging');
    }
    if (!placing) return endTplDrag(e, true); // Esc
    const over = overMap(e), touched = e.pointerType === 'touch';
    lblGhost.hidden = over; // on the map you see the template itself
    lblGhost.style.transform = `translate(${e.clientX + (touched ? -20 : 14)}px, ${e.clientY - (touched ? 84 : 10)}px)`;
    if (over) { tuckPanel(); updatePreview(e); } else hidePreview();
  }
  function endTplDrag(e, cancel = false) {
    const d = tplDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    tplDrag = null;
    try { d.btn.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    if (!d.started) return; // just a click: the click handler picks the shape
    lblGhost.hidden = true;
    document.body.classList.remove('lbl-dragging');
    if (!placing) return;
    if (cancel || !overMap(e)) return stopPlacing();
    dropTemplate(tplPointAt(e));
    templatesChanged();
    placedTip();
  }
  function cleanTemplate(tp) {
    if (!tp || typeof tp !== 'object' || !TPL_KINDS[tp.kind]) return null;
    const pos = (v, d) => { const n = num(v, d); return n > 0 ? Math.min(n, 10000) : d; };
    return markPrivate({
      id: typeof tp.id === 'string' && tp.id !== '__preview' ? tp.id : uid(),
      kind: tp.kind,
      name: String(tp.name || '').slice(0, 40),
      color: HEX.test(tp.color) ? tp.color : '#f97316',
      x: num(tp.x, 0), y: num(tp.y, 0),
      angle: mod(num(tp.angle, 0), 360),
      r: pos(tp.r, 20), t: pos(tp.t, 5), l: pos(tp.l, 30), w: pos(tp.w, 5),
    }, tp.priv === true);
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
      const p = mkEl('p', 'none', 'No labels yet. Create one below.');
      lib.appendChild(p);
    }
    for (const lb of S.labels) {
      const b = mkEl('button', 'lbl' + (lb.id === selectedLblId ? ' on' : ''));
      b.dataset.id = lb.id;
      b.style.setProperty('--c', lb.color);
      b.style.setProperty('--ink', inkFor(lb.color));
      const n = lblUses(lb.id).length;
      b.title = `Drag onto a token${n ? ` · on ${n} token${n === 1 ? '' : 's'}` : ''} · click to edit`;
      b.setAttribute('aria-label', `${lb.name}${n ? `, on ${n} token${n === 1 ? '' : 's'}` : ''}`);
      b.append(lb.name);
      if (n) {
        const c = mkEl('span', 'n', n);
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
    if (id !== selectedLblId) endEdit();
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
  function removeTokenLabel(tokenIds, id) {
    const ts = tokenIds.map(byId).filter((t) => t && t.labels.includes(id));
    if (!ts.length) return;
    pushHistory();
    for (const t of ts) t.labels = t.labels.filter((x) => x !== id);
    labelsChanged();
  }

  // ------------------------------------------------------------------ labels: drag from the sidebar
  // Drop targets: a token (on the map, in the list, in the template card), the token card,
  // or an area template (on the map, in the list, its card) = every token inside it.
  // A token in the group, or the group's card = every token in the group.
  const lblGhost = mkEl('div', 'lbl-ghost');
  lblGhost.hidden = true;
  let lastLblDragEnd = 0;
  function lblTargetAt(x, y, touched = false) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const tok = el.closest('#tokenLayer .token, #bubbleLayer .bubble, #tokenList li[data-id], #tplEdHits .chip');
    const tokId = tok ? tok.dataset.id : selectedId && el.closest('#editor') ? selectedId : null;
    if (tokId && byId(tokId)) return lblTarget(tokId);
    if (groupOf('tokens').length && el.closest('#groupEditor')) return lblTarget(groupOf('tokens')[0].id);
    const tpl = el.closest('#tplSvg .tpl:not(.preview), #tplList li[data-id]');
    const near = touched && viewport.contains(el) && !el.closest('.hud, .note') && tokenNear(toWorld(x, y)); // a fingertip is blunt
    if (near) return lblTarget(near.dataset.id);
    const tplId = tpl ? tpl.dataset.id : selectedTplId && el.closest('#tplEditor') ? selectedTplId : null;
    if (tplId && tplById(tplId)) return { ids: hitsFor(tplId).map((t) => t.id), tplId, what: tplTitle(tplById(tplId)) };
    return null;
  }
  function lblTarget(id) { // this token, or all that are selected with it
    const ids = inGroup('tokens', id) ? groupOf('tokens').map((t) => t.id) : [id];
    return { ids, what: ids.length > 1 ? `${ids.length} selected tokens` : byId(ids[0]).name };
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
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < Math.max(5, slopOf(e))) return;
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
    const touched = e.pointerType === 'touch';
    lblGhost.style.transform = `translate(${e.clientX + (touched ? -20 : 14)}px, ${e.clientY - (touched ? 84 : 10)}px)`;
    const tg = lblTargetAt(e.clientX, e.clientY, touched);
    const key = tg ? (tg.tplId || '') + ':' + tg.ids.join(',') : '';
    if (key === d.key) return;
    d.key = key;
    markLblTarget(tg);
    let hint = 'Drop on a token or an area', ok = false;
    if (tg && tg.tplId) {
      ok = tg.ids.length > 0;
      hint = ok ? `${tg.ids.length} token${tg.ids.length === 1 ? '' : 's'} in ${tg.what}` : `Nobody in ${tg.what}`;
    } else if (tg) {
      ok = tg.ids.some((id) => !byId(id).labels.includes(d.id));
      hint = ok ? tg.what : tg.ids.length > 1 ? 'They all have it already' : `${tg.what} already has it`;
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
    const tg = cancel ? null : lblTargetAt(e.clientX, e.clientY, e.pointerType === 'touch');
    if (tg) applyLabel(d.id, tg.ids, tg.tplId ? tg.what : '');
    else renderLabelLib();
  }

  // ------------------------------------------------------------------ Markdown (for notes)
  // A small renderer that builds elements itself and never turns text into HTML, so a note in a file
  // someone gives you can't run anything. Line breaks and spacing stay as typed. Every piece of text
  // remembers where it came from, so clicking a note puts the cursor on the letter you clicked.
  const mdSrc = new WeakMap(); // text node -> position of its first letter in the note's text
  const MD_ESC = /[\\`*_~[\](){}#+\-.!|>]/, MD_WORD = /[\p{L}\p{N}_]/u;
  const MD_LINK = /!?\[([^[\]\n]+)\]\(([^\s()]+)\)/y, MD_URL = /https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]*_~|\\]/iy;
  const MD_HEAD = /^\s{0,3}(#{1,6})\s+(.*)$/, MD_HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/, MD_QUOTE = /^\s{0,3}>\s?/;
  const MD_ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/, MD_TASK = /^\[([ xX])\]\s+(.*)$/;
  const mdFence = (t) => { const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(t); return m && !(m[1][0] === '`' && m[2].includes('`')) ? m[1] : null; };
  const mdRule = (l) => !!l && /^[\s|:-]+$/.test(l.t) && l.t.includes('-') && l.t.includes('|'); // the |---|---| line under a table's header
  const mdTable = (a, b) => a.t.includes('|') && mdRule(b);
  const mdStarts = (l, next) => !!mdFence(l.t) || MD_HEAD.test(l.t) || MD_HR.test(l.t) || MD_QUOTE.test(l.t) || MD_ITEM.test(l.t) || mdTable(l, next);

  // Where the run of marks (*, _ or ~) that closes an emphasis starts, or -1
  function mdClose(text, c, len, i) {
    const re = c === '*' ? /\*+/g : c === '_' ? /_+/g : /~+/g;
    re.lastIndex = i;
    for (let m; (m = re.exec(text));) {
      const r = m[0].length, end = m.index + r;
      if (/\s/.test(text[m.index - 1]) || (c === '_' && MD_WORD.test(text[end] || ''))) continue;
      if (r === len || (r === 3 && c !== '~')) return end - len; // *** closes a * or ** that has the other one inside
    }
    return -1;
  }
  // at(i) = where letter i of `text` sits in the whole note
  function mdInline(parent, text, at, depth = 0) {
    let buf = '', from = 0;
    const dead = new Set(); // marks already known to have no partner further on
    const leaf = (host, s, i) => { const n = document.createTextNode(s); mdSrc.set(n, at(i)); host.append(n); };
    const flush = () => { if (buf) leaf(parent, buf, from); buf = ''; };
    const put = (s, i) => { if (!buf) from = i; buf += s; };
    const nest = (tags, a, b) => {
      flush();
      let host = parent;
      for (const tag of tags) { const el = document.createElement(tag); host.append(el); host = el; }
      mdInline(host, text.slice(a, b), (i) => at(a + i), depth + 1);
      return host;
    };
    const link = (url) => {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = url;
      return a;
    };
    for (let i = 0; i < text.length;) {
      const c = text[i];
      if (c === '\n') { put(c, i++); flush(); continue; } // the next line may come from somewhere else in the note
      if (c === '\\' && MD_ESC.test(text[i + 1] || '')) { flush(); put(text[i + 1], i + 1); i += 2; continue; }
      if (c === '`') {
        let k = 1, end = -1;
        while (text[i + k] === '`') k++;
        if (!dead.has(c + k)) {
          const re = /`+/g;
          re.lastIndex = i + k;
          for (let m; end < 0 && (m = re.exec(text));) if (m[0].length === k) end = m.index;
        }
        if (end < 0) { dead.add(c + k); put(text.slice(i, i + k), i); i += k; continue; }
        flush();
        const code = document.createElement('code');
        leaf(code, text.slice(i + k, end), i + k);
        parent.append(code);
        i = end + k;
        continue;
      }
      if (c === '[' || (c === '!' && text[i + 1] === '[')) {
        MD_LINK.lastIndex = i;
        const m = MD_LINK.exec(text);
        if (m && /^(https?:\/\/|mailto:)/i.test(m[2]) && depth < 6) { // nothing else may be a link (no javascript: and the like)
          flush();
          const a = link(m[2]), start = i + (c === '!' ? 2 : 1);
          mdInline(a, m[1], (j) => at(start + j), depth + 1);
          parent.append(a);
          i += m[0].length;
          continue;
        }
      }
      if ((c === 'h' || c === 'H') && parent.tagName !== 'A' && !MD_WORD.test(text[i - 1] || '')) {
        MD_URL.lastIndex = i;
        const m = MD_URL.exec(text);
        if (m) {
          flush();
          const a = link(m[0]);
          leaf(a, m[0], i);
          parent.append(a);
          i += m[0].length;
          continue;
        }
      }
      if (c === '*' || c === '_' || c === '~') {
        let run = 1;
        while (text[i + run] === c) run++;
        const tags = c === '~' ? (run === 2 ? ['s'] : null) : [null, ['em'], ['strong'], ['strong', 'em']][run];
        if (tags && depth < 6 && !dead.has(c + run) && !/\s/.test(text[i + run] || ' ') && !(c === '_' && MD_WORD.test(text[i - 1] || ''))) {
          const end = mdClose(text, c, run, i + run);
          if (end > 0) { nest(tags, i + run, end); i = end + run; continue; }
          dead.add(c + run);
        }
        put(text.slice(i, i + run), i);
        i += run;
        continue;
      }
      put(c, i++);
    }
    flush();
  }
  // lines: [{ t: text, at: its position in the note, n: line number }]
  function mdBlocks(parent, lines, depth = 0) {
    const add = (tag, host = parent) => { const el = document.createElement(tag); host.append(el); return el; };
    const inline = (host, ls) => {
      const starts = [];
      let len = 0;
      for (const l of ls) { starts.push(len); len += l.t.length + 1; }
      mdInline(host, ls.map((l) => l.t).join('\n'), (i) => {
        let k = starts.length - 1;
        while (k > 0 && starts[k] > i) k--;
        return ls[k].at + i - starts[k];
      });
    };
    const tail = (l, s) => ({ t: s, at: l.at + l.t.length - s.length, n: l.n }); // the end part of a line
    for (let i = 0; i < lines.length;) {
      const l = lines[i], fence = mdFence(l.t);
      let m;
      if (!l.t.trim()) { i++; continue; }
      if (fence) {
        const code = add('code', add('pre'));
        const closes = (t) => { const s = t.trim(); return s.length >= fence.length && s === fence[0].repeat(s.length); };
        for (i++; i < lines.length && !closes(lines[i].t); i++) {
          const n = document.createTextNode(lines[i].t + '\n');
          mdSrc.set(n, lines[i].at);
          code.append(n);
        }
        i++;
      } else if ((m = MD_HEAD.exec(l.t))) {
        inline(add(`h${m[1].length}`), [tail(l, m[2])]);
        i++;
      } else if (MD_HR.test(l.t)) {
        add('hr');
        i++;
      } else if (MD_QUOTE.test(l.t) && depth < 6) {
        const inner = [];
        for (; i < lines.length && MD_QUOTE.test(lines[i].t); i++) inner.push(tail(lines[i], lines[i].t.replace(MD_QUOTE, '')));
        mdBlocks(add('blockquote'), inner, depth + 1);
      } else if (mdTable(l, lines[i + 1])) {
        const cells = (row) => { // split on | (but not \|), dropping the outer ones
          const out = [];
          let a = 0;
          for (let k = 0; k <= row.t.length; k++) {
            if (row.t[k] === '\\') { k++; continue; }
            if (k < row.t.length && row.t[k] !== '|') continue;
            const s = row.t.slice(a, k), lead = s.length - s.trimStart().length;
            out.push({ t: s.trim(), at: row.at + a + lead, n: row.n });
            a = k + 1;
          }
          if (out.length > 1 && !out[0].t) out.shift();
          if (out.length > 1 && !out[out.length - 1].t) out.pop();
          return out;
        };
        const align = cells(lines[i + 1]).map(({ t }) => (t.endsWith(':') ? (t.startsWith(':') ? 'center' : 'right') : ''));
        const table = add('table');
        const row = (src, tag) => {
          const tr = add('tr', table);
          cells(src).forEach((c, k) => { const td = add(tag, tr); if (align[k]) td.style.textAlign = align[k]; inline(td, [c]); });
        };
        row(l, 'th');
        for (i += 2; i < lines.length && lines[i].t.includes('|'); i++) row(lines[i], 'td');
      } else if (MD_ITEM.test(l.t)) {
        const stack = []; // open lists, outermost first
        let item = null;
        while (i < lines.length) {
          const cur = lines[i];
          m = MD_HR.test(cur.t) ? null : MD_ITEM.exec(cur.t);
          if (!m) {
            if (!cur.t.trim()) { // after blank lines the list only goes on if another item follows
              let j = i + 1;
              while (j < lines.length && !lines[j].t.trim()) j++;
              if (j < lines.length && MD_ITEM.test(lines[j].t) && !MD_HR.test(lines[j].t)) { i = j; continue; }
              break;
            }
            if (!/^\s/.test(cur.t) || mdStarts(cur, lines[i + 1])) break;
            item.append('\n'); // an indented line carries on the item above it
            inline(item, [tail(cur, cur.t.trimStart())]);
            i++;
            continue;
          }
          const indent = m[1].replace(/\t/g, '    ').length, tag = /\d/.test(m[2]) ? 'ol' : 'ul';
          while (stack.length && indent < stack[stack.length - 1].indent) stack.pop();
          let top = stack[stack.length - 1];
          if (!top || indent > top.indent + 1 || top.el.localName !== tag) {
            const inside = top && indent > top.indent + 1;
            if (top && !inside) stack.pop(); // same level, other kind of list
            const under = stack[stack.length - 1];
            top = { indent, el: add(tag, inside ? top.el.lastElementChild : under ? under.el.lastElementChild : parent) };
            if (tag === 'ol') top.el.start = parseInt(m[2], 10);
            stack.push(top);
          }
          const li = add('li', top.el), task = MD_TASK.exec(m[3]);
          item = li;
          if (task) {
            li.className = 'task';
            const box = add('input', li);
            box.type = 'checkbox';
            box.checked = task[1] !== ' ';
            box.dataset.line = cur.n;
            if (box.checked) li.classList.add('done');
          }
          inline(task ? add('span', li) : li, [tail(cur, task ? task[2] : m[3])]);
          if (task) li.firstChild.setAttribute('aria-label', li.textContent);
          i++;
        }
      } else {
        const from = i++;
        while (i < lines.length && lines[i].t.trim() && !mdStarts(lines[i], lines[i + 1])) i++;
        inline(add('p'), lines.slice(from, i));
      }
    }
  }
  function renderMarkdown(text) {
    const out = document.createDocumentFragment();
    let at = 0;
    mdBlocks(out, text.split('\n').map((t, n) => { const l = { t, at, n }; at += t.length + 1; return l; }));
    return out;
  }
  // position in the note's text for a spot on the rendered note, or null when there's no text there
  function mdOffsetAt(x, y) {
    const p = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : null;
    const r = !p && document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    const node = p ? p.offsetNode : r && r.startContainer;
    return node && mdSrc.has(node) ? mdSrc.get(node) + (p ? p.offset : r.startOffset) : null;
  }
  function noteTitle(text) { // the first line with something in it, without the Markdown marks
    for (const line of String(text || '').split('\n')) {
      if (!line.trim() || mdFence(line) || MD_HR.test(line) || mdRule({ t: line })) continue;
      const el = document.createElement('span');
      mdInline(el, line.slice(0, 300).replace(/^[\s>]*(#{1,6}\s+|[-*+•]\s+(\[[ xX]\]\s+)?)?/, ''), (i) => i);
      if (el.textContent.trim()) return el.textContent.trim();
    }
    return '';
  }

  // ------------------------------------------------------------------ sticky notes
  // A note either sticks to the map (moves with it, and grows/shrinks gently as you zoom so it stays
  // readable) or is pinned to the screen (stays put while you pan and zoom).
  const PIN_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2h5M6.5 2v4L4 9h8L9.5 6V2M8 9v5"/></svg>';
  const noteEls = new Map(); // id -> element (reused so typing never loses focus)
  const noteById = (id) => S.notes.find((n) => n.id === id);
  const noteScale = () => clamp(Math.sqrt(S.view.z), 0.65, 1.6); // on-screen size of a map note at this zoom

  function noteBtn(cls, label) {
    const b = mkEl('button', cls);
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  }
  function buildNoteEl(n) {
    const id = n.id;
    const el = mkEl('div', 'note');
    el.dataset.id = id;
    const bar = mkEl('div', 'note-bar');
    bar.title = 'Drag to move';
    const colorBtn = noteBtn('note-btn note-color', 'Note color');
    colorBtn.appendChild(document.createElement('span'));
    const grip = mkEl('span', 'note-grip');
    const eye = eyeBtn(n, 'This note', 'note-btn note-eye');
    const pin = noteBtn('note-btn note-pin', 'Pin to the screen');
    pin.innerHTML = PIN_SVG;
    const del = noteBtn('note-btn note-del', 'Delete note');
    del.textContent = '×';
    bar.append(colorBtn, grip, eye, pin, del);
    const menu = mkEl('div', 'note-colors');
    menu.hidden = true;
    for (const [name, c] of NOTE_COLORS) {
      const b = noteBtn('', name);
      b.dataset.color = c;
      b.style.setProperty('--c', c);
      menu.appendChild(b);
    }
    const pick = document.createElement('input');
    pick.type = 'color';
    pick.title = 'Any other color';
    pick.setAttribute('aria-label', 'Any other color');
    const custom = mkEl('label', 'note-custom');
    custom.append('Custom', pick);
    menu.appendChild(custom);
    // what you see when you're not typing: the note with its Markdown drawn
    const view = mkEl('div', 'note-view');
    view.tabIndex = 0;
    view.dataset.ph = 'Click to type…';
    const ta = mkEl('textarea', 'note-text');
    ta.placeholder = 'Type a note…\n\n# Heading\n**bold**  *italic*\n- list\n- [ ] checkbox';
    ta.maxLength = NOTE_TEXT_MAX;
    ta.setAttribute('aria-label', 'Note text');
    const rs = mkEl('div', 'note-resize');
    rs.title = 'Drag to resize';
    el.append(bar, menu, view, ta, rs);

    bar.addEventListener('pointerdown', (e) => {
      noteDropped = false;
      if (e.pointerType === 'touch' || !e.target.closest('button')) startNoteDrag(e, id, 'move');
    });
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
    let picking = false; // the color picker reports every shade you pass over: that's one change, not dozens
    pick.addEventListener('input', () => { if (setNoteColor(id, pick.value, picking)) picking = true; });
    pick.addEventListener('change', () => { picking = false; closeNoteMenus(); });
    for (const type of ['pointerdown', 'mousedown']) eye.addEventListener(type, (e) => e.preventDefault()); // keep typing: leaving the text would show it to players
    eye.addEventListener('click', () => setPrivate('notes', id));
    pin.addEventListener('click', () => toggleNotePin(id));
    del.addEventListener('click', () => deleteNote(id));
    ta.addEventListener('pointerdown', () => bringNoteToFront(id));
    ta.addEventListener('focus', startEdit);
    ta.addEventListener('blur', () => {
      endEdit();
      if (document.activeElement === ta) return; // only switched to another window: carry on when you're back
      const seen = ta.scrollTop / Math.max(1, ta.scrollHeight - ta.clientHeight);
      el.classList.remove('editing');
      const note = noteById(id);
      if (note) syncNoteEl(el, note);
      view.scrollTop = seen * (view.scrollHeight - view.clientHeight);
    });
    view.addEventListener('click', (e) => {
      if (rp) return;
      const box = e.target.closest('input[data-line]');
      if (box) return toggleNoteTask(id, +box.dataset.line);
      if (e.target.closest('a')) return; // opens in a new tab
      if (!getSelection().isCollapsed) return; // selected some text to copy
      const at = mdOffsetAt(e.clientX, e.clientY);
      bringNoteToFront(id);
      focusNote(id, at);
    });
    view.addEventListener('keydown', (e) => {
      if (rp || e.target !== view || e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
      focusNote(id);
    });
    ta.addEventListener('input', () => {
      const note = noteById(id);
      if (!note) return;
      beginEdit(); // one undo step per typing session
      note.text = ta.value;
      renderNoteList(); changed();
    });
    el.addEventListener('click', (e) => {
      if (noteDropped && e.target.closest('.note-bar')) return e.stopPropagation(); // dragged by a button, not pressed
      // Shift+click selects it, with whatever else is selected
      if (!e.shiftKey || rp || e.target.closest('button, a, input, textarea')) return;
      e.stopPropagation();
      togglePick('notes', id);
    }, true);
    noteEls.set(id, el);
    return el;
  }
  function syncNoteEl(el, n) {
    el.style.setProperty('--paper', n.color);
    const dark = inkFor(n.color) === '#ffffff';
    el.style.setProperty('--paper-2', shade(n.color, dark ? 0.14 : -0.09));
    el.classList.toggle('dark', dark);
    el.classList.toggle('pinned', n.pinned);
    el.classList.toggle('priv', !!n.priv);
    el.classList.toggle('selected', !n.pinned && inGroup('notes', n.id));
    syncEyeBtn(el.querySelector('.note-eye'), n, 'This note');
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
    const editing = document.activeElement === ta && !rp;
    if (!editing && ta.value !== n.text) ta.value = n.text;
    ta.readOnly = !!rp;
    el.classList.toggle('editing', editing);
    if (!editing && el.mdText !== n.text) { // redraw only when the text changed
      const view = el.querySelector('.note-view'), top = view.scrollTop;
      view.replaceChildren(renderMarkdown(n.text));
      view.classList.toggle('blank', !n.text.trim());
      view.scrollTop = top;
      el.mdText = n.text;
    }
    const pick = el.querySelector('.note-colors input');
    if (document.activeElement !== pick) pick.value = n.color;
    pick.classList.toggle('on', !NOTE_COLORS.some((c) => c[1] === n.color));
    const pin = el.querySelector('.note-pin');
    pin.setAttribute('aria-pressed', String(n.pinned));
    pin.title = n.pinned ? 'Unpin: stick it back onto the map' : 'Pin to the screen (stays put while you pan and zoom)';
    for (const b of el.querySelectorAll('.note-colors button')) b.classList.toggle('on', b.dataset.color === n.color);
  }
  function renderNotes() {
    for (const [parent, list] of [[noteLayer, S.notes.filter((n) => !n.pinned)], [noteHud, S.notes.filter((n) => n.pinned)]]) {
      const els = list.map((n) => noteEls.get(n.id) || buildNoteEl(n));
      if (els.length !== parent.children.length || els.some((el, i) => parent.children[i] !== el)) {
        const scrolls = els.flatMap((el) => [...el.querySelectorAll('.note-view, .note-text')].map((x) => [x, x.scrollTop]));
        parent.replaceChildren(...els); // re-adding an element resets its scrolling
        for (const [x, top] of scrolls) x.scrollTop = top;
      }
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
      if (!n.pinned && inGroup('notes', n.id)) li.className = 'on';
      const sw = mkEl('span', 'note-sw');
      sw.style.setProperty('--c', n.color);
      const nm = mkEl('span', 'nm');
      const first = noteTitle(n.text);
      nm.textContent = first || 'Empty note';
      if (!first) nm.classList.add('empty');
      li.append(sw, nm);
      if (n.pinned) {
        const p = mkEl('span', 'note-pinned');
        p.title = 'Pinned to the screen';
        p.innerHTML = PIN_SVG;
        li.appendChild(p);
      }
      const del = mkEl('button', 'icon-btn del');
      del.title = 'Delete note';
      del.setAttribute('aria-label', `Delete note ${first}`);
      del.textContent = '×';
      li.append(eyeBtn(n, first || 'Empty note'), del);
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
  // start typing in a note, with the cursor at a position in its text (or at the end)
  function focusNote(id, at = null) {
    const el = noteEls.get(id);
    const ta = el && el.querySelector('.note-text');
    if (!ta || rp) return;
    dropGroup(); // you're busy with this one now
    el.classList.add('editing');
    const pos = at == null ? ta.value.length : clamp(at, 0, ta.value.length);
    ta.setSelectionRange(pos, pos);
    ta.focus(); // scrolls the cursor into view inside the note…
    for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop || p.scrollLeft) p.scrollTop = p.scrollLeft = 0; // …but never the app around it
  }
  function toggleNoteTask(id, line) {
    const n = noteById(id);
    if (!n) return;
    const lines = n.text.split('\n');
    if (lines[line] == null) return;
    pushHistory();
    lines[line] = lines[line].replace(/\[([ xX])\]/, (_, v) => (v === ' ' ? '[x]' : '[ ]'));
    n.text = lines.join('\n');
    renderNotes(); renderNoteList(); changed();
  }
  function flashNote(id) {
    const el = noteEls.get(id);
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
  function doubleAt(x, y) { // double-click or double tap: a note on an empty spot, a token starts talking
    // the map holds the pointer while you click, so the event lands on the map itself:
    // look at what's really under the cursor
    const hit = document.elementFromPoint(x, y);
    if (rp || placing || calibrating || !hit || !viewport.contains(hit) || hit.closest('.hud, .note, .bubble')) return;
    const w = toWorld(x, y), tok = hit.closest('.token') || (pointedWith === 'touch' && tokenNear(w));
    if (tok) { openBubble(tok.dataset.id); return; }
    if (hit.closest('.tpl, .tpl-handle')) return;
    addNote(w);
  }
  // at = world point for the note's top-left corner; default = centred in the view
  function addNote(at = null) {
    tuckPanel();
    const z = S.view.z, sc = noteScale(), w = 200, h = 150;
    let tl = at;
    if (!tl) {
      const r = viewport.getBoundingClientRect();
      const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      tl = { x: c.x - (w * sc) / z / 2, y: c.y - (h * sc) / z / 2 };
    }
    const c = pxToCells(tl.x, tl.y);
    const n = { id: uid(), text: '', color: noteColor, x: c.x, y: c.y, w, h, pinned: false };
    markPrivate(n, S.newPrivate);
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
  function setNoteColor(id, color, live = null) { // live: a color picker is open (true once its first shade is in)
    const n = noteById(id);
    if (live === null) closeNoteMenus();
    if (!n || n.color === color) return false;
    if (!live) pushHistory();
    n.color = color;
    renderNotes(); renderNoteList(); changed();
    return true;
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
  let noteDropped = false; // the last press on a note's strip was a drag, or a hold
  function startNoteDrag(e, id, kind) {
    if (e.button !== 0 || placing || calibrating || noteDrag || rp) return;
    const n = noteById(id);
    if (!n || (kind === 'move' && e.shiftKey)) return; // Shift+click selects it
    const handle = e.currentTarget, pointerId = e.pointerId;
    const grab = () => {
      closeNoteMenus();
      bringNoteToFront(id);
      try { handle.setPointerCapture(pointerId); } catch { /* pointer already gone */ }
    };
    // Under a finger the buttons of a small note leave no strip to drag it by, so it can be dragged by those as well.
    // Until it moves, or is held, that's still a tap on the button.
    const onBtn = kind === 'move' && !!e.target.closest('button');
    if (!onBtn) { e.preventDefault(); grab(); }
    noteDrag = {
      kind, id, handle, grab: onBtn ? grab : null, el: noteEls.get(id), pointerId: e.pointerId, sx: e.clientX, sy: e.clientY,
      cx: e.clientX, cy: e.clientY, x: n.x, y: n.y, before: snapshot(), moved: false, slop: slopOf(e),
      from: kind === 'move' && !n.pinned && inGroup('notes', id) ? groupFrom() : null, // the whole group comes along
      // a pinned note is never drawn bigger than the window, so resize from the size you see
      w: n.pinned ? Math.min(n.w, viewport.clientWidth) : n.w, h: n.pinned ? Math.min(n.h, viewport.clientHeight) : n.h,
    };
    const d = noteDrag;
    if (kind === 'move' && e.pointerType !== 'mouse') whenHeld(d, () => noteDrag === d, d.grab);
  }
  function moveNoteDrag(e) {
    const d = noteDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < d.slop) return;
    if (!d.moved) {
      d.moved = true;
      if (d.grab) { d.grab(); d.before = snapshot(); }
      d.el.classList.add('dragging');
    }
    const n = noteById(d.id);
    if (!n) return;
    if (d.from) {
      const k = S.view.z * S.grid.size;
      moveGroup(d.from, groupStep(dx / k, dy / k, e.altKey || e.shiftKey));
      return scheduleFrame(() => drawGroup(true));
    }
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
  function cancelNoteDrag() { // put it back, see cancelDrag
    const d = noteDrag;
    if (!d) return;
    noteDrag = null;
    d.el.classList.remove('dragging');
    if (d.from) {
      cancelFrame();
      moveGroup(d.from, { x: 0, y: 0 }); drawGroup();
      return recordSoon();
    }
    const n = noteById(d.id), then = JSON.parse(d.before).notes.find((m) => m.id === d.id);
    if (n && then) syncNoteEl(d.el, Object.assign(n, then));
    recordSoon();
  }
  function endNoteDrag(e) {
    const d = noteDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (e.type === 'pointercancel') return cancelNoteDrag();
    noteDrag = null;
    try { d.handle.releasePointerCapture(d.pointerId); } catch { /* already released */ }
    d.el.classList.remove('dragging');
    noteDropped = d.moved || !!d.held;
    const n = noteById(d.id);
    if (!n) return;
    if (d.from && d.moved) {
      cancelFrame(); drawGroup();
      if (groupMoved(d.from)) { pushHistory(d.before); changed(); }
    } else if (d.moved) {
      if (n.pinned) { // store where it actually ended up (kept on screen)
        n.x = clamp(Math.round(n.x), 0, Math.max(0, viewport.clientWidth - n.w));
        n.y = clamp(Math.round(n.y), 0, Math.max(0, viewport.clientHeight - 30));
      }
      pushHistory(d.before);
      changed();
    } else if (d.held) {
      togglePick('notes', d.id);
    } else if (d.kind === 'move' && e.type === 'pointerup' && !d.grab) {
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
    const el = mkEl('div', 'bubble');
    el.dataset.id = id;
    const box = mkEl('div', 'bubble-box');
    const shape = mkEl('div', 'bubble-shape');
    const body = mkEl('div', 'bubble-body');
    const txt = mkEl('div', 'bubble-text');
    txt.setAttribute('role', 'textbox');
    txt.setAttribute('aria-multiline', 'true');
    body.appendChild(txt);
    const t1 = document.createElement('i'), t2 = document.createElement('i');
    t1.className = 'bt bt1';
    t2.className = 'bt bt2';
    shape.append(body, t1, t2);
    const tools = mkEl('div', 'bubble-tools');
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
    el.classList.toggle('priv', !!t.priv);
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

  // ------------------------------------------------------------------ dice
  const DICE = {
    __proto__: null,
    4: 'M12 3 22 20.5H2ZM12 3l2.6 11L2 20.5M14.6 14 22 20.5',
    6: 'M12 2.5 20.5 7v10L12 21.5 3.5 17V7ZM3.5 7 12 11.5 20.5 7M12 11.5v10',
    8: 'M12 2 20.5 12 12 22 3.5 12ZM3.5 12 12 15.5 20.5 12M12 2v20',
    10: 'M12 2 21.5 11v2.5L12 22 2.5 13.5V11ZM12 2 7 13l5 3.5 5-3.5ZM2.5 13.5 7 13M21.5 13.5 17 13M12 16.5V22',
    12: 'M12 2 18 4l3.8 5v6.2L18 20.2 12 22l-6-1.8-3.8-5V9L6 4ZM12 6.5l5.2 3.8-2 6.2H8.8l-2-6.2ZM12 2v4.5M21.8 9l-4.6 1.3M18 20.2l-2.8-3.7M6 20.2l2.8-3.7M2.2 9l4.6 1.3',
    20: 'M12 2 20.7 7v10L12 22 3.3 17V7ZM12 6.8l5 8.4H7ZM12 2v4.8M3.3 7 12 6.8 20.7 7M3.3 7 7 15.2 3.3 17M20.7 7 17 15.2l3.7 1.8M7 15.2 12 22l5-6.8',
  };
  const DICE_MAX = 50, MOD_MAX = 99, ROLLS_KEPT = 100;
  const ROLL_NAME_MAX = 60, SAVED_ROLLS_MAX = 500, ROLL_GROUPS_MAX = 100;
  const ROLL_GOLD = '#e2ad55'; // saved rolls without a colour of their own look like the rest of the tray
  const rolls = []; // newest first: { n, sides, mod, dice: [each die], name?, color?: from the saved roll }
  let editingRoll = null;  // id of the saved roll open in the form, or 'new'
  let editingGroup = null; // the same for the group form
  let formSides = 20, formColor = null, rollSwatches; // the die and colour picked in the roll form
  let lastGroup = null;    // the group the last new roll went into: the next one starts there too
  let savedTop = 0;        // where the saved list was scrolled to before a form took its place
  // Fair dice: the browser's cryptographic random numbers, redrawing the few that would favour low faces
  function rollDie(sides) {
    const buf = new Uint32Array(1), limit = Math.floor(0x100000000 / sides) * sides;
    do crypto.getRandomValues(buf); while (buf[0] >= limit);
    return (buf[0] % sides) + 1;
  }
  const modText = (m) => (m ? (m > 0 ? `+${m}` : `−${-m}`) : '');
  const rollName = (r) => `${r.n > 1 ? r.n : ''}d${r.sides}${modText(r.mod)}`;
  const rollTotal = (r) => r.dice.reduce((a, b) => a + b, r.mod);
  const rollParts = (r) => r.dice.join(' + ') + (r.mod ? ` ${r.mod > 0 ? '+' : '−'} ${Math.abs(r.mod)}` : '');
  const rollFlair = (r) => (r.sides !== 20 || r.n !== 1 ? '' : r.dice[0] === 20 ? 'Natural 20!' : r.dice[0] === 1 ? 'Natural 1' : '');
  function describeRoll(r) {
    const flair = rollFlair(r).replace('!', '').toLowerCase();
    return `Rolled ${r.name ? `“${r.name}”, ` : ''}${rollName(r)}: ${rollTotal(r)}${r.n > 1 || r.mod ? ` (${rollParts(r)})` : ''}${flair ? `, ${flair}` : ''}`;
  }
  const cleanRollName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, ROLL_NAME_MAX).trim() : '');
  const cleanCount = (v) => clamp(Math.round(num(v, 1)), 1, DICE_MAX), cleanMod = (v) => clamp(Math.round(num(v, 0)), -MOD_MAX, MOD_MAX);
  const cleanRollColor = (v) => (typeof v === 'string' && HEX.test(v) && v.toLowerCase() !== ROLL_GOLD ? v.toLowerCase() : null);
  function cleanRollGroups(arr) {
    const out = [], seen = new Set();
    for (const g of Array.isArray(arr) ? arr : []) {
      if (!g || typeof g !== 'object' || out.length >= ROLL_GROUPS_MAX) continue;
      const id = typeof g.id === 'string' ? g.id : '';
      if (!id || id === 'new' || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name: cleanRollName(g.name) || 'Group', closed: !!g.closed });
    }
    return out;
  }
  function cleanSavedRolls(arr, groups) {
    const out = [], seen = new Set(), inGroup = new Set(groups.map((g) => g.id));
    for (const r of Array.isArray(arr) ? arr : []) {
      if (!r || typeof r !== 'object' || !DICE[r.sides] || out.length >= SAVED_ROLLS_MAX) continue;
      const name = cleanRollName(r.name), id = typeof r.id === 'string' && r.id && r.id !== 'new' ? r.id : uid();
      if (!name || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name, n: cleanCount(r.n), sides: +r.sides, mod: cleanMod(r.mod), color: cleanRollColor(r.color), group: inGroup.has(r.group) ? r.group : null });
    }
    return out;
  }
  function cleanRoll(r) { // one read back from an encounter file
    if (!r || typeof r !== 'object' || !DICE[r.sides] || !Array.isArray(r.dice)) return null;
    const sides = +r.sides, dice = r.dice.slice(0, DICE_MAX).map((v) => clamp(Math.round(num(v, 1)), 1, sides));
    if (!dice.length) return null;
    const out = { n: dice.length, sides, mod: cleanMod(r.mod), dice }, name = cleanRollName(r.name), color = cleanRollColor(r.color);
    if (name) out.name = name;
    if (color) out.color = color;
    return out;
  }
  // the count and modifier boxes, in the tray and in the saved roll form (modifiers can be typed as 3, +3, -3 or even 2+1)
  const countIn = (id) => clamp(parseInt($(id).value, 10) || 1, 1, DICE_MAX);
  const modIn = (id) => clamp(($(id).value.replace(/\s/g, '').replace(/[−–]/g, '-').replace(/\.\d*/g, '').match(/[+-]?\d+/g) || []).reduce((sum, x) => sum + Number(x), 0), -MOD_MAX, MOD_MAX);
  const modShown = (m) => modText(m) || '0';
  function roll(...list) { // one or several at once; each gets its own result
    if (rp) return;
    const fresh = [];
    for (const { n, sides, mod, name, color, secret } of list) {
      const r = { n, sides, mod, dice: Array.from({ length: n }, () => rollDie(sides)) };
      if (name) r.name = name;
      if (color) r.color = color;
      if (secret || S.secretRolls) r.secret = true;
      rolls.unshift(r);
      fresh.push(r);
      if (!r.secret) recordRoll(r);
    }
    rolls.length = Math.min(rolls.length, ROLLS_KEPT);
    showResults(fresh);
    pvRolls(fresh);
  }
  function tint(el, color) { // shows a saved roll's colour
    el.classList.toggle('tinted', !!color);
    if (color) el.style.setProperty('--c', onDark(color)); else el.style.removeProperty('--c');
  }
  function fillRoll(el, r) { // a result card: what was rolled, the total, and each die
    const total = mkEl('div', 'dr-total', String(rollTotal(r)));
    const info = mkEl('div', 'dr-info');
    if (r.name) info.append(mkEl('div', 'dr-label', r.name));
    const what = mkEl('div', 'dr-name', rollName(r)), flair = rollFlair(r);
    if (flair) { // on the same line, so every card keeps the same shape
      const cls = r.dice[0] === 20 ? 'best' : 'worst';
      total.classList.add(cls);
      what.append(' ', mkEl('span', `dr-flair ${cls}`, flair));
    }
    if (r.secret) {
      const tag = mkEl('span', 'dr-secret');
      tag.title = 'Secret: players can’t see this roll, and it isn’t recorded';
      tag.innerHTML = EYE_OFF_SVG + 'Secret';
      what.append(' ', tag);
    }
    const row = mkEl('div', 'dr-dice');
    for (const v of r.dice) row.append(mkEl('span', v === r.sides ? 'best' : v === 1 ? 'worst' : '', String(v)));
    if (r.mod) row.append(mkEl('b', '', modText(r.mod)));
    info.append(what, row);
    tint(el, r.color);
    el.replaceChildren(total, info);
  }
  // Every result is the same kind of card. The newest goes in at the bottom and pushes the older ones up.
  function showResults(fresh) {
    const away = $('diceTray').hidden;
    addCards($('diceLog'), fresh, ROLLS_KEPT, !away);
    syncResults();
    if (away) { addCards($('rollMenuResults'), fresh, 3); placeRollMenu(); } // rolled from a token: show it there
  }
  function addCards(box, fresh, max, pop = true) {
    for (const el of box.children) el.classList.remove('new');
    for (const r of fresh) {
      const card = mkEl('div', 'dice-result' + (pop ? ' new' : ''));
      fillRoll(card, r);
      box.append(card);
    }
    while (box.children.length > max) box.firstChild.remove();
  }
  function clearResults() { rolls.length = 0; $('diceLog').replaceChildren(); syncResults(); }
  function syncResults() {
    const none = !rolls.length;
    $('diceNone').hidden = !none;
    $('diceLog').hidden = $('diceClear').hidden = none;
    $('diceLog').scrollTop = $('diceLog').scrollHeight;
  }
  function syncDiceButtons() { // each button says exactly what it will roll
    const n = countIn('diceN'), m = modIn('diceMod');
    for (const b of $('diceBtns').children) {
      const name = rollName({ n, sides: +b.dataset.sides, mod: m });
      b.lastChild.textContent = name;
      b.title = `Roll ${name}`;
    }
    $('diceReset').hidden = n === 1 && !m;
  }
  const dieIcon = (sides) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DICE[sides]}"/></svg>`;

  // saved rolls: a label plus what to roll, rolled again with one click. They can sit in named groups.
  const savedRollById = (id) => S.savedRolls.find((r) => r.id === id);
  const rollGroupById = (id) => S.rollGroups.find((g) => g.id === id);
  const rollGroupNamed = (name) => S.rollGroups.find((g) => g.name.toLowerCase() === name.toLowerCase());
  const byLabel = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  // sorted by label, so “Kren: …” rolls sit together (null: the ones in no group)
  const rollsIn = (group) => S.savedRolls.filter((r) => (r.group || null) === group).sort(byLabel);
  const ICON_EDIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19ZM14 6.5 17.5 10"/></svg>';
  function editBtn(title, name) {
    const b = mkEl('button', 'icon-btn sr-edit');
    b.title = title;
    b.setAttribute('aria-label', `Edit ${name}`);
    b.innerHTML = ICON_EDIT;
    return b;
  }
  function rollBtn(r) {
    const go = mkEl('button', 'sr-go');
    go.title = `Roll ${rollName(r)}: ${r.name}`;
    go.innerHTML = dieIcon(r.sides);
    go.append(mkEl('span', 'nm', r.name), mkEl('span', 'f', rollName(r)));
    return go;
  }
  function savedRollLi(r) {
    const li = mkEl('li', r.group ? 'in-group' : '');
    li.dataset.id = r.id;
    tint(li, r.color);
    li.append(rollBtn(r), editBtn('Edit or delete', r.name));
    return li;
  }
  function rollGroupLi(g, n) {
    const li = mkEl('li', 'sr-group'), fold = mkEl('button', 'sr-fold');
    li.dataset.group = g.id;
    fold.title = g.closed ? 'Show its rolls' : 'Hide its rolls';
    fold.setAttribute('aria-expanded', String(!g.closed));
    fold.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5 15.5 12 9 18.5"/></svg>';
    fold.append(mkEl('span', 'nm', g.name), mkEl('span', 'n', String(n)));
    li.append(fold);
    if (n) {
      const all = mkEl('button', 'sr-all', 'Roll all');
      all.title = n === 1 ? 'Roll the one roll in this group' : `Roll all ${n} at once, each with its own result`;
      all.setAttribute('aria-label', `Roll all in ${g.name}`);
      li.append(all);
    }
    li.append(editBtn('Rename, choose its rolls, or delete', g.name));
    return li;
  }
  function renderSavedRolls() {
    const list = $('savedRolls'), top = list.scrollTop, items = [];
    const groups = [...S.rollGroups].sort(byLabel), loose = rollsIn(null);
    for (const g of groups) {
      const inside = rollsIn(g.id);
      items.push(rollGroupLi(g, inside.length));
      if (g.closed) continue;
      items.push(...inside.map(savedRollLi));
      if (!inside.length) items.push(mkEl('li', 'sr-none', 'Empty. Use the pencil to put rolls in it.'));
    }
    if (groups.length && loose.length) items.push(mkEl('li', 'sr-none sr-loose', 'Not in a group'));
    items.push(...loose.map(savedRollLi));
    list.replaceChildren(...items);
    list.hidden = !items.length;
    list.scrollTop = top;
    $('savedNone').hidden = !!items.length;
    renderTokenRolls();
    // undone while its form is open
    if ((editingRoll && editingRoll !== 'new' && !savedRollById(editingRoll)) || (editingGroup && editingGroup !== 'new' && !rollGroupById(editingGroup))) closeDiceForm();
    else if (editingRoll) fillGroupPick($('srGroup').value);
  }
  const savedLi = ({ id, group }) => [...$('savedRolls').children].find((li) => (id ? li.dataset.id === id : !!group && li.dataset.group === group));
  function foldGroup(g) {
    g.closed = !g.closed;
    renderSavedRolls(); changed();
    const li = savedLi({ group: g.id });
    if (li) li.firstChild.focus({ preventScroll: true });
  }

  // the two forms take the place of everything else in the tray while they're open
  function showDiceForm(which) {
    if (which && !$('diceTray').classList.contains('form-open')) savedTop = $('savedRolls').scrollTop;
    $('diceTray').classList.toggle('form-open', !!which);
    for (const id of ['rollForm', 'groupForm']) $(id).hidden = id !== which;
    $('diceTray').scrollTop = 0;
  }
  function closeDiceForm(focus = {}) {
    editingRoll = editingGroup = null;
    showDiceForm(null);
    renderSavedRolls();
    $('savedRolls').scrollTop = savedTop;
    const li = savedLi(focus);
    if (li) li.scrollIntoView({ block: 'nearest' });
    (li ? li.firstChild : $('rollNew')).focus({ preventScroll: true });
  }

  function fillGroupPick(value) {
    const sel = $('srGroup');
    sel.replaceChildren(new Option('No group', ''), ...[...S.rollGroups].sort(byLabel).map((g) => new Option(g.name, g.id)), new Option('New group…', 'new'));
    sel.value = value === 'new' || rollGroupById(value) ? value : '';
    syncGroupPick();
  }
  function syncGroupPick() { $('srGroupName').hidden = $('srGroup').value !== 'new'; }
  function freeGroupName() { // for a group left without a name
    let i = 1;
    while (rollGroupNamed(`Group ${i}`)) i++;
    return `Group ${i}`;
  }
  function openRollForm(id) {
    const r = savedRollById(id);
    editingRoll = r ? r.id : 'new'; editingGroup = null;
    // a new one starts from what's set in the tray and the die you rolled last
    const from = r || { name: '', n: countIn('diceN'), mod: modIn('diceMod'), sides: rolls.length ? rolls[0].sides : 20, color: null, group: lastGroup };
    $('srTitle').textContent = r ? 'Edit saved roll' : 'New saved roll';
    $('srName').value = from.name;
    $('srN').value = from.n;
    $('srMod').value = modShown(from.mod);
    formSides = from.sides;
    formColor = from.color || null;
    $('srGroupName').value = '';
    fillGroupPick(from.group || '');
    $('srDelete').hidden = !r;
    showDiceForm('rollForm');
    syncRollForm();
    $('srName').focus({ preventScroll: true });
    if (r) $('srName').select();
  }
  function syncRollForm() { // the save button says exactly what will be saved
    for (const b of $('srDice').children) b.setAttribute('aria-checked', String(+b.dataset.sides === formSides));
    $('srSave').textContent = `Save ${rollName({ n: countIn('srN'), sides: formSides, mod: modIn('srMod') })}`;
    tint($('srDice'), formColor);
    if (rollSwatches) rollSwatches.set(formColor || ROLL_GOLD);
  }
  function saveRollForm() {
    const name = cleanRollName($('srName').value);
    if (!name) { $('srName').focus(); return toast('Type a label for the roll first, like “Kren: initiative”.', 3000); }
    let r = savedRollById(editingRoll), group = rollGroupById($('srGroup').value) || null, fresh = null;
    if (!r && S.savedRolls.length >= SAVED_ROLLS_MAX) return toast(`That’s the limit of ${SAVED_ROLLS_MAX} saved rolls.`, 3000);
    if ($('srGroup').value === 'new') {
      const gname = cleanRollName($('srGroupName').value) || freeGroupName();
      group = rollGroupNamed(gname); // a name you already have means that group
      if (!group) {
        if (S.rollGroups.length >= ROLL_GROUPS_MAX) return toast(`That’s the limit of ${ROLL_GROUPS_MAX} groups.`, 3000);
        group = fresh = { id: uid(), name: gname, closed: false };
      }
    }
    const next = { name, n: countIn('srN'), sides: formSides, mod: modIn('srMod'), color: formColor, group: group ? group.id : null };
    if (!r) lastGroup = next.group;
    if (!r || fresh || Object.keys(next).some((k) => r[k] !== next[k])) {
      pushHistory();
      if (fresh) S.rollGroups.push(fresh);
      if (r) Object.assign(r, next); else { r = { id: uid(), ...next }; S.savedRolls.push(r); }
      if (group) group.closed = false; // so you can see where it went
      changed();
    }
    closeDiceForm({ id: r.id });
  }
  function deleteSavedRoll(id) {
    const r = savedRollById(id);
    if (!r) return;
    pushHistory();
    S.savedRolls = S.savedRolls.filter((x) => x.id !== id);
    const on = S.tokens.filter((t) => (t.rolls || []).includes(id));
    pruneTokenRolls();
    closeDiceForm(); changed();
    toast(`Deleted “${r.name}”${on.length ? ` and took it off ${on.length === 1 ? on[0].name : `${on.length} tokens`}` : ''} (Ctrl+Z brings it back)`, 3200);
  }

  function openGroupForm(id) {
    const g = rollGroupById(id);
    editingGroup = g ? g.id : 'new'; editingRoll = null;
    $('sgTitle').textContent = g ? 'Edit group' : 'New group';
    $('sgName').value = g ? g.name : '';
    $('sgDelete').hidden = !g;
    $('sgNone').hidden = !!S.savedRolls.length;
    $('sgPick').hidden = !S.savedRolls.length;
    $('sgList').replaceChildren(...[...S.savedRolls].sort(byLabel).map((r) => {
      const row = mkEl('label'), box = mkEl('input'), other = r.group && r.group !== editingGroup && rollGroupById(r.group);
      box.type = 'checkbox';
      box.value = r.id;
      box.checked = !!g && r.group === g.id;
      row.append(box);
      row.insertAdjacentHTML('beforeend', dieIcon(r.sides));
      row.append(mkEl('span', 'nm', r.name));
      if (other) { row.append(mkEl('span', 'in', `in ${other.name}`)); row.title = `Ticking it moves it here from “${other.name}”`; }
      row.append(mkEl('span', 'f', rollName(r)));
      tint(row, r.color);
      return row;
    }));
    showDiceForm('groupForm');
    $('sgList').scrollTop = 0;
    $('sgName').focus({ preventScroll: true });
    if (g) $('sgName').select();
  }
  function saveGroupForm() {
    let g = rollGroupById(editingGroup);
    const name = cleanRollName($('sgName').value) || (g ? g.name : freeGroupName());
    const same = rollGroupNamed(name);
    if (same && same !== g) { $('sgName').focus(); return toast(`You already have a group called “${same.name}”.`, 3000); }
    if (!g && S.rollGroups.length >= ROLL_GROUPS_MAX) return toast(`That’s the limit of ${ROLL_GROUPS_MAX} groups.`, 3000);
    const id = g ? g.id : uid(), moves = [];
    for (const box of $('sgList').querySelectorAll('input')) {
      const r = savedRollById(box.value);
      if (r && box.checked !== (r.group === id)) moves.push([r, box.checked ? id : null]);
    }
    if (!g || g.name !== name || moves.length) {
      pushHistory();
      if (g) g.name = name; else { g = { id, name, closed: false }; S.rollGroups.push(g); }
      for (const [r, to] of moves) r.group = to;
      changed();
    }
    closeDiceForm({ group: id });
  }
  function deleteRollGroup(id) { // the rolls stay
    const g = rollGroupById(id);
    if (!g) return;
    const inside = rollsIn(id);
    pushHistory();
    S.rollGroups = S.rollGroups.filter((x) => x.id !== id);
    for (const r of inside) r.group = null;
    closeDiceForm(); changed();
    toast(`Deleted the group “${g.name}”${inside.length ? '. Its rolls are still in the list' : ''} (Ctrl+Z brings it back)`, 3800);
  }
  function toggleDice(open = $('diceTray').hidden) {
    if (rp && open) return; // no rolling while watching a replay
    $('diceTray').hidden = !open;
    $('rollMenuResults').replaceChildren(); // the tray has them all
    placeRollMenu();
    $('diceHudBtn').classList.toggle('active', open);
    $('diceHudBtn').setAttribute('aria-expanded', String(open));
  }
  function bindDice() {
    for (const sides of Object.keys(DICE)) {
      const b = mkEl('button', 'die');
      b.dataset.sides = sides;
      b.innerHTML = `${dieIcon(sides)}<span></span>`;
      b.addEventListener('click', () => roll({ n: countIn('diceN'), sides: +sides, mod: modIn('diceMod') }));
      $('diceBtns').appendChild(b);
      const p = mkEl('button');
      p.dataset.sides = sides;
      p.setAttribute('role', 'radio');
      p.innerHTML = dieIcon(sides);
      p.append(`d${sides}`);
      p.addEventListener('click', () => { formSides = +sides; syncRollForm(); });
      $('srDice').appendChild(p);
    }
    const boxes = { diceN: 'n', diceMod: 'mod', srN: 'n', srMod: 'mod' };
    const sync = () => { syncDiceButtons(); syncRollForm(); };
    const setBox = (id, by = 0) => { // tidies what was typed, and steps it up or down
      $(id).value = boxes[id] === 'n' ? clamp(countIn(id) + by, 1, DICE_MAX) : modShown(clamp(modIn(id) + by, -MOD_MAX, MOD_MAX));
      sync();
    };
    for (const id of Object.keys(boxes)) {
      $(id).addEventListener('input', sync);
      $(id).addEventListener('change', () => setBox(id));
      let fresh = false; // clicking into the box selects what's there, so typing replaces it
      $(id).addEventListener('pointerdown', () => { fresh = document.activeElement !== $(id); });
      $(id).addEventListener('click', () => { if (fresh) $(id).select(); fresh = false; });
      $(id).addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setBox(id, e.key === 'ArrowUp' ? 1 : -1); }
        else if (e.key === 'Enter' && id.startsWith('dice')) e.target.blur(); // in the form, Enter saves
      });
    }
    for (const b of $$('#diceTray [data-step]')) b.addEventListener('click', () => setBox(b.dataset.step, Number(b.dataset.by)));
    $('savedRolls').addEventListener('click', (e) => {
      const li = e.target.closest('li');
      const r = li && savedRollById(li.dataset.id), g = li && rollGroupById(li.dataset.group);
      const edit = e.target.closest('.sr-edit');
      if (r) { if (edit) openRollForm(r.id); else if (e.target.closest('.sr-go')) roll(r); }
      else if (g) {
        if (edit) openGroupForm(g.id);
        else if (e.target.closest('.sr-all')) roll(...rollsIn(g.id));
        else if (e.target.closest('.sr-fold')) foldGroup(g);
      }
    });
    $('rollNew').addEventListener('click', () => openRollForm('new'));
    $('groupNew').addEventListener('click', () => openGroupForm('new'));
    $('rollForm').addEventListener('submit', (e) => { e.preventDefault(); saveRollForm(); });
    $('groupForm').addEventListener('submit', (e) => { e.preventDefault(); saveGroupForm(); });
    const cancel = () => closeDiceForm({ id: editingRoll, group: editingGroup });
    for (const id of ['rollForm', 'groupForm']) $(id).addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    });
    for (const id of ['srCancel', 'sgCancel']) $(id).addEventListener('click', cancel);
    $('sgDelete').addEventListener('click', () => deleteRollGroup(editingGroup));
    $('srGroup').addEventListener('change', () => { syncGroupPick(); if (!$('srGroupName').hidden) $('srGroupName').focus(); });
    rollSwatches = buildSwatches($('srColors'), (c) => { formColor = cleanRollColor(c); syncRollForm(); }, [ROLL_GOLD, ...SWATCHES]);
    $('srColors').firstChild.title = 'Standard gold';
    $('srDelete').addEventListener('click', () => deleteSavedRoll(editingRoll));
    $('diceReset').addEventListener('click', () => { $('diceN').value = 1; $('diceMod').value = 0; syncDiceButtons(); });
    $('diceClear').addEventListener('click', clearResults);
    $('diceSecret').insertAdjacentHTML('afterbegin', EYE_OFF_SVG);
    $('diceSecret').addEventListener('click', () => {
      S.secretRolls = !S.secretRolls;
      changed();
      toast(S.secretRolls ? 'Rolls are secret now: only you see the results' : 'Players can see your rolls again');
    });
    $('diceHudBtn').addEventListener('click', () => toggleDice());
    $('diceClose').addEventListener('click', () => toggleDice(false));
    // opened, or squeezed by the form: keep showing the latest results
    new ResizeObserver(() => { $('diceLog').scrollTop = $('diceLog').scrollHeight; }).observe($('diceLog'));
    // the pop plays once, not again when the tray is reopened
    $('diceLog').addEventListener('animationend', (e) => e.target.closest('.dice-result').classList.remove('new'));
    sync(); syncResults(); renderSavedRolls();
  }

  // ------------------------------------------------------------------ encounter recording
  // Like a chess score sheet: no timing, just the list of moves. Every finished action (anything
  // that would autosave) is compared with the last recorded state, and the difference becomes one
  // move with a plain-English description. Text fields count as one move when you leave them.
  const REC_KINDS = ['tokens', 'templates', 'labels', 'notes'];
  let recTimer = 0, recSaveTimer = 0, rpSpeed = 1000;

  function recNow() { // the parts of the scene an encounter is made of
    const o = JSON.parse(snapshot());
    delete o.gridType; // already in the grid settings
    delete o.savedRolls; delete o.rollGroups; // yours, not part of the encounter: only what you roll is recorded
    for (const t of o.tokens) delete t.rolls;
    for (const k of PRIVATE_KINDS) o[k] = o[k].filter((x) => !x.priv);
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
    // (recordings from before hex grids have no grid type: filling in the defaults keeps that from looking like a change)
    if (JSON.stringify({ ...DEFAULT_GRID, ...a.grid }) !== JSON.stringify({ ...DEFAULT_GRID, ...b.grid })) d.grid = b.grid;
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
  const gridTypeOf = (g) => (g && GRID_TYPES[g.type] ? g.type : 'square');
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
    return S.grid.feet > 0 ? `${Math.round(sq * S.grid.feet * 10) / 10} ft` : cellsText(sq);
  }
  function tplCatches(tp, tokens) {
    const g = tplGeom(tp), bb = tplBBox(g);
    return tokens.filter((t) => tokenInTpl(t.x, t.y, t.size, g, bb)).map((t) => t.name);
  }
  // hid: what was private at the last move, and what is now. Those didn't come or go, they were shown or hidden.
  const privateIds = () => new Set(PRIVATE_KINDS.flatMap((k) => S[k].filter((o) => o.priv).map((o) => o.id)));
  function describeStep(a, b, d, hid = { before: new Set(), now: new Set() }) {
    const out = [];
    const split = (list, ids, id) => [list.filter((o) => !ids.has(id(o))), list.filter((o) => ids.has(id(o)))];
    const came = (list) => split(list || [], hid.before, (o) => o.id), went = (list) => split(list || [], hid.now, (id) => id);
    const lblName = (id) => ((b.labels.find((l) => l.id === id) || a.labels.find((l) => l.id === id) || {}).name || 'a label');
    const reshaped = gridTypeOf(a.grid) !== gridTypeOf(b.grid); // squares <-> hexes: every token shifts a little
    const q = (n) => { const t = snip(noteTitle(n && n.text)); return t ? `“${t}”` : '(empty)'; };
    if (d.tokens) {
      const c = d.tokens;
      const was = new Map(a.tokens.map((t) => [t.id, t])), now = new Map(b.tokens.map((t) => [t.id, t]));
      const [added, shown] = came(c.add), [removed, hidden] = went(c.del);
      if (added.length) out.push(`Added ${nameList(added.map((t) => t.name))}`);
      if (shown.length) out.push(`Revealed ${nameList(shown.map((t) => t.name))}`);
      if (removed.length) out.push(`Removed ${nameList(removed.map((id) => was.get(id).name))}`);
      if (hidden.length) out.push(`${nameList(hidden.map((id) => was.get(id).name))} went out of sight`);
      const gained = new Map(), lost = new Map(), hushed = [];
      const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
      for (const p of c.set || []) {
        const w = was.get(p.id), t = now.get(p.id);
        if (!reshaped && ('x' in p || 'y' in p)) out.push(`${t.name}: ${cellName(w.x, w.y, w.size)} → ${cellName(t.x, t.y, t.size)} (${distText(t.x - w.x, t.y - w.y)})`);
        if ('name' in p) out.push(`${w.name} renamed to ${t.name}`);
        if ('size' in p) out.push(`${t.name} is now ${sizeLabel(t.size)}`);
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
      for (const tp of c.add || []) out.push(`${tplTitle(tp)} ${hid.before.has(tp.id) ? 'revealed' : 'placed'}${catches(tp)}`);
      for (const id of c.del || []) out.push(`${tplTitle(was.get(id))} ${hid.now.has(id) ? 'went out of sight' : 'removed'}`);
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
      for (const n of c.add || []) out.push(`Note ${hid.before.has(n.id) ? 'revealed' : 'added'}: ${q(n)}`);
      for (const id of c.del || []) out.push(`Note ${hid.now.has(id) ? 'hidden' : 'removed'}: ${q(was.get(id))}`);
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
    if (d.grid) out.push(reshaped ? `Grid changed to ${GRID_TYPES[gridTypeOf(b.grid)].name}` : 'Grid adjusted');
    if (d.hitRule) out.push(`Hit rule changed to: ${({ touch: 'any part of its space', half: `half of one of its ${isHex() ? 'hexes' : 'squares'}`, center: 'its center point' })[d.hitRule] || d.hitRule}`);
    return out.length ? out : ['Changes made'];
  }

  // ---- recording
  function recordSoon() { // (the Player View waits for the same moments)
    pvSoon();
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
    let taken = 0, dropped = [];
    // (undoing something that isn't recorded, like a saved dice roll, takes nothing back)
    if (rec.undos > 0 && diffState(rec.states[rec.states.length - 1], cur)) {
      const last = rec.states.length - 1;
      for (let k = last - 1; k >= Math.max(0, last - 20); k--) {
        if (diffState(rec.states[k], cur)) continue;
        dropped = rec.steps.splice(k);
        rec.states.length = k + 1;
        break;
      }
      // dice can't be un-rolled: any rolls made since then stay in
      const kept = dropped.filter((s) => s.d.roll);
      for (const s of kept) { rec.steps.push(s); rec.states.push(rec.states[rec.states.length - 1]); }
      taken = dropped.length - kept.length;
    }
    rec.undos = 0;
    const prev = rec.states[rec.states.length - 1];
    const d = diffState(prev, cur), hid = { before: rec.hid || new Set(), now: privateIds() };
    rec.hid = hid.now;
    if (d) {
      if (cur.map && !rec.maps[cur.map] && S.map) rec.maps[cur.map] = { name: S.map.name, blob: S.map.blob };
      keepRecImages(cur.tokens);
      rec.steps.push({ desc: describeStep(prev, cur, d, hid), d });
      rec.states.push(cur);
    }
    if (d || taken) {
      renderRecUI(); saveRecSoon();
      if (taken && !d) toast(taken === 1 ? 'Undo: that move is out of the recording' : `Undo: ${taken} moves are out of the recording`);
    }
  }
  function recordRoll(r) {
    if (!rec || rp) return;
    recordCommit(true); // anything still waiting goes in first, so the order is right
    rec.steps.push({ desc: [describeRoll(r)], d: { roll: r } });
    rec.states.push(rec.states[rec.states.length - 1]);
    renderRecUI(); saveRecSoon();
  }
  function recRecord(r, active) {
    return { active, title: r.title, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt || null, start: r.states[0], steps: r.steps };
  }
  function saveRecSoon() { clearTimeout(recSaveTimer); recSaveTimer = setTimeout(() => saveRecNow(), 400); }
  // Its maps and pictures can be many MB, and its moves are saved after every one of them. So those are stored apart,
  // and only written when there's a new one, in the same write as the move it came with.
  const picCount = (r) => Object.keys(r.maps).length + Object.keys(r.images).length; // (they're only ever added)
  async function saveRecNow(leaving = false) { // keeps a recording safe across reloads
    clearTimeout(recSaveTimer);
    if (!storageOk || !worthSaving()) return;
    const r = rec || lastRec, [, , moves, recPics] = saveKeys(), n = r ? picCount(r) : 0;
    const entry = { [moves]: r ? recRecord(r, !!rec) : null }, pics = { [recPics]: r ? { maps: r.maps, images: r.images } : null };
    const fresh = !r || r.stored !== n, ifGone = fresh ? {} : pics;
    if (fresh) Object.assign(entry, pics);
    // the scene goes in the same write, so after a reload the two always agree
    if ((await (rp ? store(entry, ifGone, leaving) : saveState(entry, leaving, ifGone))) && r) r.stored = n;
  }
  function startRecording() {
    if (rec || rp) return;
    if (lastRec && !lastRec.saved && !confirm('Your last recording hasn’t been saved to a file yet. Start a new one anyway? The old one will be replaced.')) return;
    const st = recNow(), now = new Date();
    const title = S.map ? S.map.name.replace(/\.[^.]+$/, '') : 'Encounter';
    rec = {
      title, name: `${title} · ${now.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`,
      startedAt: now.toISOString(), states: [st], steps: [], images: {}, maps: {}, undos: 0, key: recKey(), hid: privateIds(),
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
  // Rows that are already there stay: a new move only adds its own.
  function renderMoveList(ol, steps, startLine) {
    const rows = [startLine, ...steps], have = ol.children;
    let same = 0;
    while (same < rows.length && same < have.length && have[same].row === rows[same]) same++;
    while (have.length > same) ol.lastChild.remove();
    ol.append(...rows.slice(same).map((row, k) => {
      const li = mkEl('li'), body = mkEl('div', 'mv-body'), lines = row === startLine ? [row] : row.desc;
      li.row = row;
      li.dataset.i = same + k;
      for (const l of lines.slice(0, 4)) body.append(mkEl('div', '', l));
      if (lines.length > 4) {
        const more = mkEl('div', 'more', `+${lines.length - 4} more`);
        more.title = lines.slice(4).join('\n');
        body.append(more);
      }
      li.append(mkEl('span', 'mv-n', String(same + k)), body);
      return li;
    }));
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
  function loadRecording(r, pics) { // resume after a reload
    if (r && r.start && Array.isArray(r.steps)) {
      const old = r.maps || r.images; // up to 1.7 they were saved with the moves: they move out at the next save
      const { maps = {}, images = {} } = (old ? r : pics) || {};
      const states = [r.start];
      for (const s of r.steps) states.push(applyDiff(states[states.length - 1], s.d));
      const obj = { title: r.title, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt, states, steps: r.steps, images, maps, undos: 0, key: '', hid: privateIds() };
      if (!old && pics) obj.stored = picCount(obj);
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
    tuckPanel();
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
    toggleDice(false);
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
    else if (m && typeof m.image === 'string' && /^data:(image|video)\//.test(m.image)) blob = dataUrlToBlob(m.image);
    rp.blobs.set(id, blob);
    return blob;
  }
  function clearMap() {
    dropMapVideo();
    if (!rp && !isPlayerView) mapHold = null;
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
    S.labels = cleanLabels(st.labels);
    loadBoard(st);
    renderGrid(); updateUnits(); renderTemplates();
    syncReplayTokens(forward);
    renderBubbles(forward);
    refreshHits(null, !forward);
    renderNotes();
    drawReplayTrail();
    showReplayRoll();
    renderReplayUI();
  }
  function showReplayRoll() {
    const r = rp && rp.i > 0 ? cleanRoll(rp.steps[rp.i - 1].d.roll) : null;
    $('rpRoll').hidden = !r;
    if (r) fillRoll($('rpRoll'), r); // new elements each time, so the pop plays again
  }
  // reuse token elements so moves glide instead of jumping
  function syncReplayTokens(popNew) {
    const have = new Map([...tokenLayer.children].map((el) => [el.dataset.id, el]));
    const keep = new Set();
    for (const t of S.tokens) {
      keep.add(t.id);
      const sig = JSON.stringify([S.grid.size, t.name, t.color, t.size, t.img, tokenLbls(t).map((l) => l.name + l.color)]);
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
    applyShown();
  }
  // where moved tokens came from, and where removed ones were
  function drawReplayTrail() {
    rpSvg.replaceChildren();
    if (!rp || rp.i < 1) return;
    const c = rp.steps[rp.i - 1].d.tokens;
    if (!c || gridTypeOf(rp.states[rp.i - 1].grid) !== gridTypeOf(S.grid)) return;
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
    desc.replaceChildren(...lines.slice(0, 3).map((l) => mkEl('div', '', l)));
    if (lines.length > 3) {
      const d = mkEl('div', 'more', `+${lines.length - 3} more (see the list in the sidebar)`);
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
    $('rpRoll').hidden = true;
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
    renderBoard(); renderNotes(); renderNoteList();
    pvSoon();
    toast('Back to your own map');
  }

  // ------------------------------------------------------------------ pointer: pan, drag tokens, calibrate
  function showGuides(t, d, free) {
    const target = S.grid.snap && !free ? snapCells(t.x, t.y, t.size) : { x: t.x, y: t.y };
    const w = t.size * S.grid.size;
    const o = cellsToPx(d.startX, d.startY), p = cellsToPx(target.x, target.y);
    Object.assign(originGhost.style, { display: 'block', left: o.x + 'px', top: o.y + 'px', width: w + 'px', height: w + 'px' });
    if (isHex()) { // show the exact hexes it will fill
      snapGhost.style.display = 'none';
      hexGhost.style.display = S.grid.snap && !free ? 'block' : 'none';
      hexGhost.setAttribute('d', hexFootprintPath({ x: target.x, y: target.y, size: t.size }));
    } else if (S.grid.snap && !free) Object.assign(snapGhost.style, { display: 'block', left: p.x + 'px', top: p.y + 'px', width: w + 'px', height: w + 'px' });
    else snapGhost.style.display = 'none';
    moveLine.style.display = 'block';
    moveLine.setAttribute('x1', o.x + w / 2); moveLine.setAttribute('y1', o.y + w / 2);
    moveLine.setAttribute('x2', p.x + w / 2); moveLine.setAttribute('y2', p.y + w / 2);
    const sq = Math.round(squaresBetween(target.x - d.startX, target.y - d.startY) * 10) / 10;
    const ft = S.grid.feet > 0 ? ` · ${Math.round(sq * S.grid.feet * 10) / 10} ft` : '';
    const name = S.coords === 'off' ? 'off-grid' : cellName(target.x, target.y, t.size);
    moveLabel.textContent = (name === 'off-grid' ? '' : `${name} · `) + cellsText(sq) + ft;
    const cur = cellsToPx(t.x, t.y);
    Object.assign(moveLabel.style, { display: 'block', left: cur.x + w / 2 + 'px', top: cur.y - 8 / S.view.z + 'px' });
    return target;
  }
  function hideGuides() {
    originGhost.style.display = snapGhost.style.display = hexGhost.style.display = moveLabel.style.display = moveLine.style.display = 'none';
  }

  function onPointerDown(e) {
    if (drag || tplDrag || e.target.closest('.hud')) return;
    tuckPanel();
    if (e.target.closest('.note, .bubble') && !placing && !calibrating && !rp) return; // notes and bubbles handle their own pointer events
    const ae = document.activeElement;
    if (ae && ae !== document.body && (!viewport.contains(ae) || ae.closest('.note, .bubble, .dice'))) ae.blur();
    const w = toWorld(e.clientX, e.clientY);
    // while watching a replay everything is read-only: dragging anywhere just pans
    const tokEl = rp ? null : e.target.closest('.token');
    const handleEl = rp ? null : e.target.closest('.tpl-handle');
    const tplEl = !rp && !tokEl && !handleEl ? e.target.closest('.tpl:not(.preview)') : null;
    if (e.pointerType === 'touch' && !tokEl && !handleEl && !rp) return pressNear(e, w, tplEl);
    press(e, w, tokEl, handleEl, tplEl);
  }
  function press(e, w, tokEl, handleEl, tplEl) {
    const was = selection(), undoSteps = undoStack.length; // to go back to if it's called off
    const what = tokEl ? 'tokens' : tplEl ? 'templates' : null, id = what && (tokEl || tplEl).dataset.id;

    if (placing && e.button === 0 && !spaceDown) {
      // drop the template; cones and lines keep the button held to aim
      const tp = dropTemplate(tplPointAt(e));
      const aim = tp.kind === 'line' || tp.kind === 'cone';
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
      if (what && inGroup(what, id)) return;
      if (tokEl) select(id);
      else if (tplEl) selectTpl(id);
      return;
    } else if (handleEl && e.button === 0 && !spaceDown) {
      drag = { kind: 'tpl-rotate', id: handleEl.dataset.id, before: snapshot(), moved: false };
    } else if (what && e.button === 0 && !spaceDown && inGroup(what, id)) {
      if (tokEl) bringToFront(id);
      const o = S[what].find((x) => x.id === id);
      if (!o) return;
      drag = { kind: 'group', what, id, from: groupFrom(), startX: o.x, startY: o.y, px: w.x, py: w.y, before: snapshot(), moved: false };
    } else if (tokEl && e.button === 0 && !spaceDown) {
      const t = byId(id);
      if (!t) return;
      const later = e.shiftKey || !!group; // it may be joining the others: that shows when you move, or let go
      if (!later) select(t.id);
      bringToFront(t.id);
      drag = { kind: 'token', what, id: t.id, later, el: tokEl, startX: t.x, startY: t.y, px: w.x, py: w.y, before: snapshot(), moved: false };
    } else if (tplEl && e.button === 0 && !spaceDown && tplEl.dataset.id === selectedTplId) {
      const tp = tplById(selectedTplId);
      drag = { kind: 'tpl-move', what, id: tp.id, startX: tp.x, startY: tp.y, px: w.x, py: w.y, before: snapshot(), moved: false };
    } else if (e.button === 0 && e.shiftKey && !spaceDown && !rp && S.map) {
      drag = { kind: 'box', add: true, tpl: tplEl ? id : null, sx: w.x, sy: w.y, ex: w.x, ey: w.y, moved: false };
      viewport.classList.add('boxing');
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
    const d = drag, touched = e.pointerType !== 'mouse'; // (or a pen)
    Object.assign(d, { pointerId: e.pointerId, was, undoSteps, slop: slopOf(e), cx: e.clientX, cy: e.clientY, touched, shift: e.shiftKey });
    if (d.kind === 'pan' && e.button === 0 && !spaceDown && !rp && S.map) whenHeld(d, () => drag === d, () => startBox(d));
    else if (d.what && touched) whenHeld(d, () => drag === d);
    try { viewport.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    e.preventDefault();
  }
  const slopOf = (e) => (e.pointerType === 'touch' ? 8 : 3); // how far it can stray and still be a click: fingers wobble
  // A fingertip is bigger than a token seen from far away: when it just misses, take the nearest one.
  const REACH = 24; // pixels on screen
  function tokenNear(w) {
    let near = null, least = REACH;
    for (const t of S.tokens) {
      const p = cellsToPx(t.x + t.size / 2, t.y + t.size / 2), d = Math.hypot(w.x - p.x, w.y - p.y) * S.view.z;
      if (d < least) { least = d; near = t; }
    }
    return near && tokenEl(near.id);
  }
  function pressNear(e, w, tplEl) {
    const handle = viewport.querySelector('.tpl-handle');
    if (handle) {
      const r = handle.getBoundingClientRect();
      if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < REACH) return press(e, w, null, handle, null);
    }
    const onSelected = tplEl && (tplEl.dataset.id === selectedTplId || inGroup('templates', tplEl.dataset.id)); // you're moving that area
    const tokEl = placing || calibrating || onSelected ? null : tokenNear(w);
    press(e, w, tokEl, null, tokEl ? null : tplEl);
  }
  // Puts everything back as it was before the drag: a second finger came down (you're zooming), or the system took over.
  function cancelDrag() {
    const d = drag;
    if (!d) return;
    drag = null;
    viewport.classList.remove('panning', 'moving');
    cancelFrame();
    if (d.kind === 'calibrate') calibRect.style.display = hexGhost.style.display = 'none';
    else if (d.kind === 'box') {
      hideBox();
      if (d.moved) reselect(d.was);
    } else if (d.kind === 'group') {
      hideGuides();
      moveGroup(d.from, { x: 0, y: 0 }); drawGroup();
    } else if (d.kind === 'token') {
      const t = byId(d.id);
      d.el.classList.remove('dragging');
      hideGuides();
      if (t) { t.x = d.startX; t.y = d.startY; positionTokenEl(d.el, t); }
      refreshHits();
      if (selectedId !== d.was.tok || group !== d.was.group) reselect(d.was);
    } else if (d.placed) { // not where you wanted it: it's waiting to be placed again
      S.templates = S.templates.filter((tp) => tp.id !== d.id);
      undoStack.length = Math.min(undoStack.length, d.undoSteps);
      selectedTplId = null;
      templatesChanged();
      startPlacing();
    } else if (d.before) { // moving or turning an area
      const now = tplById(d.id), then = JSON.parse(d.before).templates.find((tp) => tp.id === d.id);
      if (now && then) Object.assign(now, then);
      renderTemplates(); refreshHits(); renderTplEditor();
    }
    recordSoon();
  }

  // ------------------------------------------------------------------ touch: two fingers move and zoom the map, a double tap
  const fingers = new Map(); // the fingers on the map: pointerId -> { x, y }
  let pinch = null;          // the map follows two fingers, until the last one lifts: where they were, and the view then
  let pointedWith = 'mouse'; // what last pressed on the map
  function between(list) { // the middle of the first two fingers, and how far apart they are (0: there's only one)
    const [a, b = a] = list;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  function gripMap() { pinch = { ...between([...fingers.values()]), view: { ...S.view } }; }
  function fingerDown(e) {
    pointedWith = e.pointerType;
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary) { fingers.clear(); pinch = null; } // a new touch: forget any finger whose lifting we missed
    if (e.target.closest('.hud')) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size < 2) return; // one finger works like the mouse
    e.stopImmediatePropagation(); e.preventDefault();
    if (!pinch) { cancelDrag(); cancelNoteDrag(); }
    for (const id of fingers.keys()) try { viewport.setPointerCapture(id); } catch { /* already lifted */ }
    gripMap();
  }
  function fingerMove(e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX; f.y = e.clientY;
    if (!pinch) return;
    e.stopImmediatePropagation();
    const now = between([...fingers.values()]), r = viewport.getBoundingClientRect(), v = pinch.view;
    const z = pinch.gap && now.gap ? clamp((v.z * now.gap) / pinch.gap, 0.03, 12) : v.z;
    // the spot that was between your fingers stays between them
    S.view = { z, x: now.x - r.left - ((pinch.x - r.left - v.x) / v.z) * z, y: now.y - r.top - ((pinch.y - r.top - v.y) / v.z) * z };
    scheduleFrame(applyView);
  }
  function fingerUp(e) {
    if (!fingers.delete(e.pointerId) || !pinch) return;
    e.stopImmediatePropagation();
    lastTap = null;
    if (fingers.size) return gripMap(); // one finger left: it carries on moving the map
    pinch = null;
    applyView(); changed();
  }
  // Not every tablet turns two quick taps into a double-click, so look for them here.
  let lastTap = null; // { x, y, at }
  let tapFrom = null; // where this finger came down
  function tapDown(e) { tapFrom = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : null; }
  function tapUp(e) {
    if (e.pointerType !== 'touch' || !tapFrom) return;
    const tap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    const still = Math.hypot(tap.x - tapFrom.x, tap.y - tapFrom.y) < slopOf(e);
    const again = still && lastTap && tap.at - lastTap.at < 400 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < REACH;
    tapFrom = null;
    lastTap = still && !again ? tap : null;
    if (again) doubleAt(tap.x, tap.y);
  }
  function onPointerMove(e) {
    if (!drag) {
      if (placing && e.pointerType !== 'touch') updatePreview(e);
      return;
    }
    if (e.pointerId !== drag.pointerId) return;
    drag.cx = e.clientX; drag.cy = e.clientY;
    if (drag.kind === 'box') {
      const d = drag, w = toWorld(e.clientX, e.clientY);
      if (!d.moved && Math.hypot(w.x - d.sx, w.y - d.sy) * S.view.z < d.slop) return;
      Object.assign(d, { moved: true, ex: w.x, ey: w.y });
      scheduleFrame(() => drawBox(d));
    } else if (drag.kind === 'group') {
      const d = drag, w = toWorld(e.clientX, e.clientY);
      if (!d.moved && Math.hypot(w.x - d.px, w.y - d.py) * S.view.z < d.slop) return;
      const step = groupStep((w.x - d.px) / S.grid.size, (w.y - d.py) / S.grid.size, e.altKey || e.shiftKey);
      if (d.moved && step.x === d.stepX && step.y === d.stepY) return;
      Object.assign(d, { moved: true, stepX: step.x, stepY: step.y });
      moveGroup(d.from, step);
      scheduleFrame(() => { drawGroup(true); if (d.what === 'tokens') showGuides(byId(d.id), d, true); });
    } else if (drag.kind === 'tpl-move') {
      const w = toWorld(e.clientX, e.clientY);
      if (!drag.moved && Math.hypot(w.x - drag.px, w.y - drag.py) * S.view.z < drag.slop) return;
      drag.moved = true;
      const tp = tplById(drag.id);
      let x = drag.startX + (w.x - drag.px) / S.grid.size, y = drag.startY + (w.y - drag.py) / S.grid.size;
      if (S.grid.snap && !(e.altKey || e.shiftKey)) ({ x, y } = snapPoint(x, y));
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
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > drag.slop) { drag.moved = true; viewport.classList.add('moving'); }
      S.view.x = drag.vx + dx;
      S.view.y = drag.vy + dy;
      applyView();
    } else if (drag.kind === 'token') {
      const w = toWorld(e.clientX, e.clientY);
      if (!drag.moved && Math.hypot(w.x - drag.px, w.y - drag.py) * S.view.z < drag.slop) return;
      if (!drag.moved) {
        drag.moved = true;
        if (drag.later) select(drag.id);
        drag.el.classList.add('dragging');
      }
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
    if (e.type === 'pointercancel' && drag.kind !== 'pan') return cancelDrag();
    const d = drag;
    drag = null;
    recordSoon(); // a change made just before this press (e.g. finishing a bubble) waited for it to end
    viewport.classList.remove('panning', 'moving');
    try { viewport.releasePointerCapture(e.pointerId); } catch { /* already released */ }

    if (d.kind === 'pan') {
      if (d.moved) changed();
      else if (d.tpl) selectTpl(d.tpl);
      else if (d.empty) { select(null); selectTpl(null); }
    } else if (d.kind === 'box') {
      cancelFrame(); hideBox();
      if (d.moved) setGroup(inBox(d));
      else if (d.tpl && (d.add || d.touched)) togglePick('templates', d.tpl, d.was);
      else if (d.tpl) selectTpl(d.tpl); // only a slow click
    } else if (d.what && !d.moved && (d.shift || d.held)) {
      togglePick(d.what, d.id, d.was);
    } else if (d.kind === 'group') {
      hideGuides();
      if (!d.moved) return d.what === 'tokens' ? select(d.id) : selectTpl(d.id); // a click: just this one
      cancelFrame(); drawGroup();
      if (groupMoved(d.from)) { pushHistory(d.before); changed(); }
    } else if (d.kind === 'token') {
      d.el.classList.remove('dragging');
      hideGuides();
      if (!d.moved) { if (d.later) select(d.id); return; }
      const t = byId(d.id);
      if (S.grid.snap && !e.altKey && !e.shiftKey) Object.assign(t, snapCells(t.x, t.y, t.size));
      positionTokenEl(d.el, t);
      cancelFrame();
      refreshHits();
      pushHistory(d.before);
      changed();
    } else if (d.kind === 'tpl-move' || d.kind === 'tpl-rotate') {
      cancelFrame();
      const tp = tplById(d.id);
      if (tp && d.kind === 'tpl-rotate' && d.moved) tplAngle = tp.angle; // next cone/line starts aimed the same way
      renderTemplates();
      if (updateHits()) renderTokenList();
      renderTplList(); renderTplEditor();
      if (d.placed) {
        changed();
        placedTip();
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
    stopPlacing(); tuckPanel();
    calibrating = true;
    viewport.classList.add('calibrating');
    $('calibBtn').classList.add('active');
    syncCalibHint();
    $('calibHint').hidden = false;
  }
  const calibCount = () => clamp(parseInt($('calibN').value, 10) || 1, 1, 50);
  function syncCalibHint() {
    const n = calibCount(), flat = S.grid.type === 'hexflat';
    $('calibHintN').textContent = isHex() ? String(n) : `${n} × ${n}`;
    $('calibHintWhat').textContent = !isHex() ? 'map square(s)'
      : n === 1 ? 'map hex, touching all its sides' : `map hexes ${flat ? 'stacked in a column' : 'side by side in a row'}`;
  }
  function stopCalibrate() {
    calibrating = false;
    viewport.classList.remove('calibrating');
    $('calibBtn').classList.remove('active');
    $('calibHint').hidden = true;
    calibRect.style.display = hexGhost.style.display = 'none';
  }
  function updateCalibRect() {
    const d = drag;
    const n = calibCount();
    const x = Math.min(d.sx, d.ex), y = Math.min(d.sy, d.ey);
    const w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
    const lw = 1.5 / S.view.z;
    if (isHex()) { // preview the hexes inside the box, stretched to fit it
      const flat = S.grid.type === 'hexflat', cw = flat ? w : w / n, ch = flat ? h / n : h;
      const kx = flat ? cw / (2 * HEX_R) : cw, ky = flat ? ch : ch / (2 * HEX_R);
      let p = '';
      for (let i = 0; i < n; i++) p += hexPathAt(x + cw * (flat ? 0.5 : i + 0.5), y + ch * (flat ? i + 0.5 : 0.5), kx, ky);
      hexGhost.setAttribute('d', p);
      hexGhost.style.display = 'block';
    }
    Object.assign(calibRect.style, {
      display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px',
      backgroundImage: n > 1 && !isHex()
        ? `linear-gradient(to right, rgba(226,173,85,.9) ${lw}px, transparent ${lw}px), linear-gradient(to bottom, rgba(226,173,85,.9) ${lw}px, transparent ${lw}px)`
        : 'none',
      backgroundSize: `${w / n}px ${h / n}px`,
    });
  }
  function finishCalibrate(d) {
    const n = calibCount();
    const x = Math.min(d.sx, d.ex), y = Math.min(d.sy, d.ey);
    const w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
    if (w * S.view.z < 8 || h * S.view.z < 8) {
      calibRect.style.display = hexGhost.style.display = 'none';
      return toast(`Drag a box over the ${isHex() ? 'hex(es)' : 'square(s)'} — that was too small.`);
    }
    let size = (w + h) / 2 / n;
    if (isHex()) {
      const box = hexXY(w, h); // n hexes long, and one hex from corner to corner the other way
      size = (box.x + box.y * HEX_ROW) / (n + 1);
      const first = hexXY(x + w / 2, y + h / 2); // line the middle of the box up with the middle of the row
      const off = hexXY(mod(first.x - (n * size) / 2, size), mod(first.y - HEX_R * size, 2 * HEX_ROW * size));
      S.grid.offX = round2(off.x);
      S.grid.offY = round2(off.y);
    } else {
      S.grid.offX = round2(mod(x, size));
      S.grid.offY = round2(mod(y, size));
    }
    S.grid.size = round2(size);
    S.grid.show = true;
    stopCalibrate();
    syncGridInputs(); gridChanged();
    toast(`Grid set to ${round2(size)} px ${isHex() ? 'hexes' : 'squares'}. Nudge the offsets if it’s slightly off.`, 3500);
  }

  // ------------------------------------------------------------------ sidebar collapse
  function toggleSidebar(force) {
    const before = viewport.getBoundingClientRect().left;
    document.body.classList.toggle('collapsed', force);
    const after = viewport.getBoundingClientRect().left;
    S.view.x += before - after;
    applyView();
  }

  // On a narrow screen the panel slides over the map. It starts out of the way, and gets out of the way again
  // when you turn to the map. Turning the tablet, or making the window wider, puts it back beside the map.
  const tuckPanel = () => { if (narrow.matches && !document.body.classList.contains('collapsed')) toggleSidebar(true); };
  let panelWasOpen = true; // when it last had its place beside the map
  function panelFits() {
    if (narrow.matches) panelWasOpen = !document.body.classList.contains('collapsed');
    toggleSidebar(narrow.matches || !panelWasOpen);
  }
  // Phones: it works, but there's no room to enjoy it. Say so once.
  function phoneNotice() {
    if (!finger.matches || Math.min(screen.width, screen.height) >= 600) return;
    try { if (localStorage.getItem('phoneNote')) return; } catch { /* no storage: say it every time */ }
    $('phoneNote').addEventListener('close', () => { try { localStorage.setItem('phoneNote', 'seen'); } catch { /* same */ } });
    $('phoneNote').showModal();
  }

  // ------------------------------------------------------------------ UI wiring
  function buildSwatches(container, onPick, colors = SWATCHES) {
    container.replaceChildren();
    for (const c of colors) {
      const b = mkEl('button', 'swatch');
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
    sel.replaceChildren(...SIZES.map((s) => new Option(sizeLabel(s.v), String(s.v))));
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
    bindMap(); bindMapVid(); bindGrid(); bindAddTokens(); bindTokenList(); bindLabels(); bindLabelCard(); bindTokenCard(); bindGroupCard();
    bindAreas(); bindAreaCard(); bindNotes(); bindDice(); bindRecording(); bindReplay(); bindScene();
    bindView(); bindPointer(); bindKeys(); bindDrop(); bindPaste(); bindLeaving(); bindMedia(); bindPlayerView();
  }
  function bindMap() {
    onPick('mapInput', ['loadMapBtn', 'emptyLoadBtn'], handleFile);
    $('pdfPage').addEventListener('change', (e) => changePdfPage(parseInt(e.target.value, 10)));
    $('blankBtn').addEventListener('click', createBlank);
  }
  function bindGrid() {
    const linesChanged = () => { renderGrid(); changed(); }; // only how the lines look: nothing moves
    const gridNum = (id, key, min, then = gridChanged) => $(id).addEventListener('input', (e) => {
      const v = num(e.target.value, NaN);
      if (!Number.isFinite(v) || (min != null && v < min)) return;
      S.grid[key] = v;
      then();
    });
    gridNum('gridSize', 'size', 2);
    gridNum('gridOffX', 'offX');
    gridNum('gridOffY', 'offY');
    gridNum('gridOpacity', 'opacity', 0, linesChanged);
    gridNum('gridWidth', 'width', 0.1, linesChanged);
    gridNum('gridFeet', 'feet', 0);
    $('gridColor').addEventListener('input', (e) => { S.grid.color = e.target.value; linesChanged(); });
    $('gridShow').addEventListener('change', (e) => { S.grid.show = e.target.checked; linesChanged(); });
    $('gridSnap').addEventListener('change', (e) => { S.grid.snap = e.target.checked; changed(); });
    $('gridDiag').addEventListener('change', (e) => { S.grid.diag = e.target.value; changed(); });
    $('gridCoords').addEventListener('change', (e) => setCoords(e.target.value));
    $('calibBtn').addEventListener('click', () => (calibrating ? stopCalibrate() : startCalibrate()));
    $('calibN').addEventListener('input', syncCalibHint);
    for (const [type, g] of Object.entries(GRID_TYPES)) {
      const b = mkEl('button');
      b.dataset.type = type;
      b.setAttribute('role', 'radio');
      b.innerHTML = `<svg class="tpl-icon" viewBox="0 0 16 16" aria-hidden="true">${g.icon}</svg>${g.label}`;
      b.addEventListener('click', () => setGridType(type));
      $('gridType').appendChild(b);
    }
  }
  function bindAddTokens() {
    addSwatches = buildSwatches($('addSwatches'), (c) => { addColor = c; addSwatches.set(c); updateAddPreview(); });
    addSwatches.set(addColor);
    fillSizeSelect($('addSize'), 1);
    onPick('addPicInput', ['addPicBtn'], (f) => withPicture(f, (data) => { addImg = data; updateAddPreview(); }));
    $('addPicClear').addEventListener('click', () => { addImg = null; updateAddPreview(); });
    $('addBtn').addEventListener('click', addTokens);
    onPick('addFileInput', ['addFileBtn'], addCharacters);
    $('addName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTokens(); });
    $('addCount').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTokens(); });
    updateAddPreview();
  }
  function bindTokenList() {
    $('tokenList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      if (e.target.closest('.del')) return deleteToken(li.dataset.id);
      if (e.target.closest('.vis-btn')) return setPrivate('tokens', li.dataset.id);
      if (e.shiftKey) return togglePick('tokens', li.dataset.id);
      const t = byId(li.dataset.id);
      select(t.id);
      centerOn(t); tuckPanel();
    });
    $('tokenList').addEventListener('scroll', (e) => { listTop = e.target.scrollTop; drawRows(false); });
    $('tokenFind').addEventListener('input', (e) => findTokens(e.target.value));
    $('tokenFind').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { stopFinding(); findTokens(''); }
      if (e.key !== 'Enter' || !finding || !listed.length) return;
      select(listed[0].id);
      centerOn(listed[0]); tuckPanel();
      e.target.blur(); // so the arrow keys move the token
    });
    $('showNames').addEventListener('change', (e) => setShown('showNames', e.target.checked));
    $('clearTokensBtn').addEventListener('click', () => {
      if (!S.tokens.length) return;
      if (!confirm(inTouch(`Remove all ${S.tokens.length} tokens from the map? (Ctrl+Z can bring them back.)`))) return;
      pushHistory();
      S.tokens = [];
      selectedId = null;
      renderTokens(); changed();
    });
  }
  function bindLabels() {
    document.body.appendChild(lblGhost);
    $('lblNewColor').value = lblNewColor;
    $('lblNewColor').addEventListener('input', (e) => { lblNewColor = e.target.value; });
    $('lblNewBtn').addEventListener('click', addLabel);
    $('lblNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addLabel(); });
    $('lblCommonBtn').addEventListener('click', addCommonLabels);
    $('showLabels').addEventListener('change', (e) => setShown('showLabels', e.target.checked));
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
  }
  function bindLabelCard() {
    groupEdits($('lblEdit'));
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
  }
  function bindTokenCard() {
    groupEdits(editor);
    bindVis('edVis', (on) => setPrivate('tokens', selectedId, on));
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
    onPick('edPicInput', ['edPicBtn'], (f) => withPicture(f, setSelectedPicture));
    $('edPicClear').addEventListener('click', () => editSelected((t) => { t.img = null; }));
    $('edAddLabel').addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id && selectedId) applyLabel(id, [selectedId]);
    });
    $('edLabels').addEventListener('click', (e) => {
      const x = e.target.closest('.x');
      if (x && selectedId) removeTokenLabel([selectedId], x.dataset.id);
    });
    $('edAddRoll').addEventListener('change', (e) => {
      const pick = e.target.value;
      e.target.value = '';
      if (pick) addTokenRolls(pick);
    });
    $('edRolls').addEventListener('click', (e) => {
      const x = e.target.closest('.x'), t = byId(selectedId);
      if (x && t) setTokenRolls(t, (t.rolls || []).filter((id) => id !== x.dataset.id));
    });
    $('rollMenuList').addEventListener('click', (e) => {
      const li = e.target.closest('li'), r = li && savedRollById(li.dataset.id), t = byId(selectedId);
      if (r) roll({ ...r, secret: !!(t && t.priv) }); // a private token's rolls would give it away
    });
    new ResizeObserver(() => { placeRollMenu(); coordsSoon(); if (hexesMissing()) renderGrid(); if (pv) { pvView(); pvSoon(); } }).observe(viewport);
    $('edDup').addEventListener('click', duplicateSelected);
    $('edSay').addEventListener('click', () => openBubble(selectedId, 'speech'));
    $('edThink').addEventListener('click', () => openBubble(selectedId, 'thought'));
    $('edHush').addEventListener('click', () => removeBubble(selectedId));
    $('clearBubblesBtn').addEventListener('click', clearBubbles);
    $('edFront').addEventListener('click', () => { if (selectedId) bringToFront(selectedId); });
    $('edDel').addEventListener('click', () => { if (selectedId) deleteToken(selectedId); });
    $('edClose').addEventListener('click', () => select(null));
  }
  function bindGroupCard() {
    bindVis('grVis', setGroupPrivate);
    $('grKinds').addEventListener('click', (e) => {
      const x = e.target.closest('.x');
      if (x && group) setGroup({ ...group, [x.dataset.kind]: new Set() });
    });
    $('grAddLabel').addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.value = '';
      if (id) applyLabel(id, groupOf('tokens').map((t) => t.id));
    });
    $('grLabels').addEventListener('click', (e) => {
      const x = e.target.closest('.x');
      if (x) removeTokenLabel(groupOf('tokens').map((t) => t.id), x.dataset.id);
    });
    $('grDel').addEventListener('click', deleteGroup);
    $('grClose').addEventListener('click', dropGroup);
    // Shift+click in a list or on a note is for selecting: without this the browser selects the text in between
    document.addEventListener('mousedown', (e) => {
      if (!e.shiftKey || !e.target.closest('.token-list, .note') || e.target.closest('button, a, input, textarea')) return;
      e.preventDefault();
      if (isTyping(document.activeElement)) document.activeElement.blur();
    });
  }
  function bindAreas() {
    const shapes = $('tplShapes');
    for (const [kind, def] of Object.entries(TPL_KINDS)) {
      const b = mkEl('button');
      b.dataset.kind = kind;
      b.setAttribute('role', 'radio');
      b.append(tplIcon(kind), def.label);
      b.title = 'Drag it onto the map';
      b.addEventListener('click', () => setTplKind(kind));
      shapes.appendChild(b);
    }
    shapes.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('button');
      if (!btn || e.button !== 0 || tplDrag) return;
      e.preventDefault(); // no text selection while dragging out of the sidebar
      tplDrag = { kind: btn.dataset.kind, btn, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, started: false };
      try { btn.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    });
    shapes.addEventListener('pointermove', (e) => { if (tplDrag && e.pointerId === tplDrag.pointerId) moveTplDrag(e); });
    shapes.addEventListener('pointerup', (e) => endTplDrag(e));
    shapes.addEventListener('pointercancel', (e) => endTplDrag(e, true));
    shapes.addEventListener('lostpointercapture', (e) => endTplDrag(e, true));
    setTplKind(tplKind);
    $('tplViewable').addEventListener('change', (e) => { S.tplPrivate = !e.target.checked; changed(); });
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
      if (e.target.closest('.vis-btn')) return setPrivate('templates', li.dataset.id);
      if (e.shiftKey) return togglePick('templates', li.dataset.id);
      selectTpl(li.dataset.id);
      centerOnTpl(tplById(li.dataset.id)); tuckPanel();
    });
    $('hitRule').addEventListener('change', (e) => {
      S.hitRule = cleanHitRule(e.target.value);
      templatesChanged();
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
      if (placing) hidePreview();
    });
  }
  function bindAreaCard() {
    groupEdits(tplEditor);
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
    bindVis('tplEdVis', (on) => setPrivate('templates', selectedTplId, on));
    tplEdSwatches = buildSwatches($('tplEdSwatches'), (c) => editTpl((tp) => { tp.color = c; }));
    $('tplEdHits').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip) select(chip.dataset.id);
    });
    $('tplEdDup').addEventListener('click', duplicateTemplate);
    $('tplEdDel').addEventListener('click', () => { if (selectedTplId) deleteTemplate(selectedTplId); });
    $('tplEdClose').addEventListener('click', () => selectTpl(null));
  }
  function bindNotes() {
    const noteSw = $('noteSwatches');
    for (const [name, c] of NOTE_COLORS) {
      const b = noteBtn('note-swatch', `${name} note`);
      b.dataset.color = c;
      b.style.setProperty('--c', c);
      b.addEventListener('click', () => pickNoteColor(c));
      noteSw.appendChild(b);
    }
    const notePick = document.createElement('input');
    notePick.type = 'color';
    notePick.className = 'note-swatch';
    notePick.title = 'Any other color';
    notePick.setAttribute('aria-label', 'Any other color for new notes');
    notePick.addEventListener('input', () => pickNoteColor(notePick.value));
    const noteCustom = mkEl('label', 'note-custom');
    noteCustom.append('Custom', notePick);
    noteSw.appendChild(noteCustom);
    function pickNoteColor(c) {
      noteColor = notePick.value = c;
      const known = NOTE_COLORS.some((x) => x[1] === c);
      for (const x of noteSw.querySelectorAll('.note-swatch')) x.classList.toggle('on', x === notePick ? !known : x.dataset.color === c);
    }
    pickNoteColor(noteColor);
    $('noteAddBtn').addEventListener('click', () => addNote());
    $('noteHudBtn').addEventListener('click', () => { if (!rp) addNote(); });
    $('showNotes').addEventListener('change', (e) => setShown('showNotes', e.target.checked));
    $('noteList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      if (e.target.closest('.del')) return deleteNote(li.dataset.id);
      if (e.target.closest('.vis-btn')) return setPrivate('notes', li.dataset.id);
      const n = noteById(li.dataset.id);
      if (!S.showNotes) setShown('showNotes', true);
      if (e.shiftKey) return togglePick('notes', n.id);
      centerOnNote(n); flashNote(n.id); tuckPanel();
      if (n.text.trim()) noteEls.get(n.id).querySelector('.note-view').focus({ preventScroll: true }); // Enter starts typing
      else focusNote(n.id);
    });
    $('clearNotesBtn').addEventListener('click', () => {
      if (!S.notes.length) return;
      pushHistory();
      S.notes = [];
      renderNotes(); renderNoteList(); changed();
      toast('All notes removed (Ctrl+Z brings them back)');
    });
    // double-click an empty spot on the map: new note there
    viewport.addEventListener('dblclick', (e) => { if (pointedWith !== 'touch' && !e.shiftKey) doubleAt(e.clientX, e.clientY); }); // touch: see tapUp
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.note-colors, .note-color')) closeNoteMenus(); }, true);
    window.addEventListener('resize', renderNotes); // keep pinned notes on screen
    // typing in a note near the edge must never scroll the map container itself
    for (const el of [viewport, noteHud]) el.addEventListener('scroll', () => { el.scrollLeft = 0; el.scrollTop = 0; });
  }
  function bindRecording() {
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
    document.addEventListener('focusout', () => { if (rec || pv) setTimeout(recordSoon, 0); }); // finished typing in a field
  }
  function bindReplay() {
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
  }
  function bindScene() {
    $('exportBtn').addEventListener('click', exportScene);
    $('newPrivate').addEventListener('change', (e) => { S.newPrivate = S.tplPrivate = e.target.checked; changed(); });
    $('privateAll').addEventListener('click', showAllPrivate);
    $('newBoardBtn').addEventListener('click', () => newBoard());
    $('continueBtn').addEventListener('click', () => { if (past.length) continueBoard(past[0].id); });
    $('pastOlder').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) continueBoard(b.dataset.id); });
    $('pastDelete').addEventListener('click', () => deletePast());
    onPick('importInput', ['importBtn', 'recOpenBtn'], importScene);
  }
  function bindView() {
    $('zoomIn').addEventListener('click', () => zoomCenter(S.view.z * 1.25));
    $('zoomOut').addEventListener('click', () => zoomCenter(S.view.z / 1.25));
    $('zoomReset').addEventListener('click', () => zoomCenter(1));
    $('fitBtn').addEventListener('click', fitMap);
    $('collapseBtn').addEventListener('click', () => toggleSidebar(true));
    $('expandBtn').addEventListener('click', () => toggleSidebar(false));
    for (const [id, go] of [['undoBtn', undo], ['redoBtn', redo]]) $(id).addEventListener('click', () => { if (!rp && !drag && !noteDrag) go(); });
    $('placeCancel').addEventListener('click', stopPlacing);
    $('calibCancel').addEventListener('click', stopCalibrate);
    if (narrow.matches) document.body.classList.add('collapsed');
    narrow.addEventListener('change', panelFits);
    finger.addEventListener('change', renderMapInfo);
    // a tablet pushes the whole page up for its keyboard, and can leave it there
    window.addEventListener('focusout', () => setTimeout(() => { if (!isTyping(document.activeElement)) window.scrollTo(0, 0); }, 60));
  }
  function bindPointer() {
    // fingers are looked at first: while two of them move the map, nothing else hears about it
    viewport.addEventListener('pointerdown', fingerDown, true);
    viewport.addEventListener('pointermove', fingerMove, true);
    viewport.addEventListener('pointerup', fingerUp, true);
    viewport.addEventListener('pointercancel', fingerUp, true);
    viewport.addEventListener('pointerdown', onPointerDown);
    viewport.addEventListener('pointermove', onPointerMove);
    viewport.addEventListener('pointerup', onPointerUp);
    viewport.addEventListener('pointercancel', onPointerUp);
    viewport.addEventListener('pointerdown', tapDown);
    viewport.addEventListener('pointerup', tapUp);
    viewport.addEventListener('contextmenu', (e) => { if (!e.target.closest('.hud, .note-text, .note-view, .bubble-text')) e.preventDefault(); });
    viewport.addEventListener('wheel', (e) => {
      if (e.target.closest('.hud')) return;
      const ta = e.target.closest('.note-text, .note-view');
      if (ta && ta.scrollHeight > ta.clientHeight + 1) return; // let a long note scroll
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 33; else if (e.deltaMode === 2) dy *= 400;
      zoomAt(e.clientX, e.clientY, S.view.z * Math.exp(-clamp(dy, -300, 300) * 0.0015));
    }, { passive: false });
  }
  function bindKeys() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') e.preventDefault();
      if (e.key === ' ') { spaceDown = false; viewport.classList.remove('space'); }
    });
    window.addEventListener('blur', () => { spaceDown = false; viewport.classList.remove('space'); });
  }
  function bindDrop() { // map (a picture, PDF or video), scene, a picture onto a token, or files for the Media list
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); dragDepth++; dropOverlay.classList.add('show'); } });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropOverlay.classList.remove('show'); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.remove('show');
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const all = Array.from(e.dataTransfer.files);
      const folder = Array.from(e.dataTransfer.items || []).some((i) => { const en = i.webkitGetAsEntry && i.webkitGetAsEntry(); return !!(en && en.isDirectory); });
      // the Media list: what's dropped on its panel, folders, and music anywhere. A video dropped elsewhere is a map.
      if (folder || (under && under.closest('#mediaPanel')) || all.every((f) => mediaKind(f) === 'audio')) return mDrop(e.dataTransfer);
      const tokEl = under && under.closest('.token');
      if (tokEl && isImage(file)) {
        withPicture(file, (data) => {
          select(tokEl.dataset.id);
          setSelectedPicture(data);
          toast('Token picture set');
        });
      } else handleFile(file);
    });
  }
  function bindPaste() { // an image becomes the map
    window.addEventListener('paste', (e) => {
      if (isTyping(e.target) || rp) return;
      const item = Array.from((e.clipboardData && e.clipboardData.items) || []).find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      const f = item.getAsFile();
      loadMapFile(new File([f], 'Pasted image', { type: f.type }));
    });
  }
  function bindLeaving() { // flush autosave (and any recording) when leaving
    const flush = (leaving) => {
      if (rec) recordCommit(true);
      // a recording can have a new map or picture in it, often too much to write in time. The board alone does make
      // it, and after a reload the recording catches up with the board (see loadRecording).
      if (leaving || !rec) saveState({}, leaving);
      if (rec) saveRecNow(leaving);
      if (mSaveTimer) saveMedia(leaving);
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(false); });
    window.addEventListener('pagehide', () => flush(true));
  }

  function onKeyDown(e) {
    if (e.key === 'Alt') { e.preventDefault(); return; } // stop Chrome focusing its menu after Alt-drag
    if (lblDrag && e.key === 'Escape') { endLblDrag({ pointerId: lblDrag.pointerId }, true); return; }
    if (isTyping(e.target)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (e.key === 'Escape' && !pv && mOnScreen()) { mStopNow(); return; } // a picture or video over this window's map
    if (rp) {
      const viewKey = !(e.ctrlKey || e.metaKey || e.altKey) && ['c', 'C', 'f', 'F', 'g', 'G', 'n', 'N', 'l', 'L', '+', '=', '-', '_', '0', 'Tab'].includes(e.key);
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
    if ((drag && (drag.kind === 'box' || drag.kind === 'group')) || (noteDrag && noteDrag.from)) { // busy with several things at once
      if (k === 'Escape') { cancelDrag(); cancelNoteDrag(); }
      if (k === 'Escape' || k === 'Tab' || mod) e.preventDefault();
      return;
    }
    if (k === ' ') {
      if (!e.repeat) { spaceDown = true; viewport.classList.add('space'); }
      e.preventDefault();
      return;
    }
    if (mod) {
      const lk = k.toLowerCase();
      if (lk === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (lk === 'y') { e.preventDefault(); redo(); }
      else if (lk === 'd') { e.preventDefault(); if (group) toast('Duplicate works on one token or template at a time'); else if (selectedTplId) duplicateTemplate(); else duplicateSelected(); }
      return;
    }
    if (e.altKey) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) {
      e.preventDefault();
      const [dx, dy] = arrows[k];
      if (!nudgeGroup(dx, dy) && !nudgeTemplate(dx, dy) && !nudgeSelected(dx, dy)) { S.view.x -= dx * 80; S.view.y -= dy * 80; applyView(); changed(); }
      return;
    }
    switch (k) {
      case 'Delete': case 'Backspace':
        if (group) { e.preventDefault(); deleteGroup(); }
        else if (selectedTplId) { e.preventDefault(); deleteTemplate(selectedTplId); }
        else if (selectedId) { e.preventDefault(); deleteToken(selectedId); }
        break;
      case 'Enter':
        if (selectedId && !e.target.closest('button, a, summary, select')) { e.preventDefault(); openBubble(selectedId, e.shiftKey ? 'thought' : 'speech'); }
        break;
      case 'Escape':
        if (placing) stopPlacing();
        else if (calibrating) stopCalibrate();
        else if (group || selectedId || selectedTplId || selectedLblId) { select(null); selectTpl(null); if (selectedLblId) selectLabel(null); }
        else toggleDice(false);
        break;
      case 'l': case 'L':
        setShown('showLabels', !S.showLabels);
        break;
      case 't': case 'T':
        if (placing) stopPlacing(); else startPlacing();
        break;
      case 'r': case 'R':
        rotateTemplate(e.shiftKey ? -15 : 15);
        break;
      case 'v': case 'V':
        if (group) setGroupPrivate(); else if (selectedTplId) setPrivate('templates', selectedTplId); else if (selectedId) setPrivate('tokens', selectedId);
        break;
      case 'k': case 'K': setPvLock(!(pv && pv.lock)); break;
      case 'd': case 'D': toggleDice(); break;
      case 'f': case 'F': fitMap(); break;
      case 'g': case 'G':
        S.grid.show = !S.grid.show; $('gridShow').checked = S.grid.show; renderGrid(); changed();
        break;
      case 'c': case 'C':
        setCoords(S.coords === 'off' ? coordsOn : 'off');
        break;
      case 'n': case 'N':
        setShown('showNames', !S.showNames);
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

  // ------------------------------------------------------------------ Player View
  // A second window with only what's viewable, to share or put on another screen. It's this same page with #players
  // in its address, and it only draws what the board's window (the host) tells it:
  //   board: what's on the map, with the picture of the map when that changed, and the tokens' pictures it lacks
  //   view:  the part of the map to show, or the spot it's locked on
  //   rolls: dice results, except secret ones
  // Private things are left out before anything is sent. The window says it's there once a second, so it finds the
  // board again after either of them is refreshed.
  const ORIGIN = /^http/.test(location.protocol) ? location.origin : '*'; // a page opened from a file has no origin to check
  const fromUs = (e) => e.data && e.data.app === APP_ID && (ORIGIN === '*' || e.origin === ORIGIN);
  const tell = (win, kind, more) => win.postMessage({ app: APP_ID, kind, ...more }, ORIGIN);
  const cleanSpot = (v) => { // a part of the map: its middle and its size, in pixels of the map
    const ok = v && typeof v === 'object' && ['cx', 'cy', 'w', 'h'].every((k) => Number.isFinite(v[k])) && v.w > 0 && v.h > 0;
    return ok ? { cx: v.cx, cy: v.cy, w: v.w, h: v.h } : null;
  };

  // ---- in the host's window. pv: { win, ready, w, h: its size, lock: the spot it's locked on, or null,
  //      sent, map, images: what it has already, timer, watch }
  const mapIdOf = (b) => (b.map ? b.map.id : null);
  const pvSource = () => (rp ? rp.stash : S); // while you watch a replay, players keep seeing your own board
  function pvData() {
    const b = pvSource(), viewable = (list) => list.filter((o) => !o.priv);
    const tokens = viewable(b.tokens).map((t) => ({ ...t, rolls: [], labels: S.showLabels ? t.labels : [] }));
    const used = new Set(tokens.flatMap((t) => t.labels));
    return {
      map: mapIdOf(b), grid: b.grid, hitRule: b.hitRule, tokens, templates: viewable(b.templates), notes: S.showNotes ? viewable(b.notes) : [],
      labels: b.labels.filter((l) => used.has(l.id)), showNames: S.showNames, showLabels: S.showLabels, showNotes: S.showNotes, coords: S.coords,
      w: viewport.clientWidth, h: viewport.clientHeight,
    };
  }
  function pvSpot() { // the part of the map you see
    const { x, y, z } = pvSource().view, w = viewport.clientWidth, h = viewport.clientHeight;
    return { cx: (w / 2 - x) / z, cy: (h / 2 - y) / z, w: w / z, h: h / z };
  }
  // Nothing half done is shown: not a token you're still dragging, nor a note you're still typing.
  const pvBusy = () => !!((drag && drag.kind !== 'pan') || noteDrag || lblDrag || (document.hasFocus() && document.activeElement.classList.contains('note-text')));
  function pvSoon() {
    if (!pv || rp) return;
    const ae = document.activeElement, typing = isTyping(ae) && /^(text|number)$/.test(ae.type); // half a name, or half a number
    clearTimeout(pv.timer);
    pv.timer = setTimeout(pvFlush, typing ? 600 : 0);
  }
  function pvFlush(now = false) {
    clearTimeout(pv.timer);
    if (!pv.ready || rp) return;
    if (now === true || !pvBusy()) pvBoard();
    if (mapIdOf(S) === pv.map) pvView();
  }
  function pvBoard() {
    const board = pvData(), key = JSON.stringify(board), m = pvSource().map;
    if (key === pv.sent) return;
    pv.sent = key;
    const more = { board, images: {} };
    for (const { img } of board.tokens) if (img && S.images[img] && !pv.images.has(img)) { pv.images.add(img); more.images[img] = S.images[img]; }
    if (board.map !== pv.map) {
      pv.map = board.map;
      more.map = m && { id: m.id, blob: m.blob };
      const l = pv.lock;
      if (l && !(m && m.width === l.mapW && m.height === l.mapH)) { // another map: that spot isn't there any more
        pv.lock = null;
        syncPlayerView();
        toast('Another map: the Player View follows you again', 3000);
      }
    }
    tell(pv.win, 'board', more);
  }
  function pvView(glide = false) {
    if (!pv.ready || rp || pv.lock) return;
    if (mapIdOf(S) !== pv.map) pvSoon(); // the map goes first
    else tell(pv.win, 'view', { spot: pvSpot(), glide });
  }
  function pvRolls(fresh) {
    const list = fresh.filter((r) => !r.secret);
    if (pv && pv.ready && list.length) tell(pv.win, 'rolls', { rolls: list });
  }
  function setPvLock(on) {
    if (!pv || !pv.ready) { syncPlayerView(); return toast('Spawn the Player View first'); }
    if (rp) return;
    if (on) {
      const m = S.map;
      pv.lock = { ...pvSpot(), mapW: m ? m.width : 0, mapH: m ? m.height : 0 };
      tell(pv.win, 'view', { spot: pv.lock, lock: true });
    } else {
      pv.lock = null;
      pvView(true);
    }
    syncPlayerView();
    toast(on ? 'Player View locked on this spot. You can look elsewhere.' : 'Player View follows you again');
  }
  function openPlayerView() {
    if (pv && !pv.win.closed) return pv.win.focus();
    const w = Math.min(1280, Math.round(screen.availWidth * 0.9)), h = Math.min(720, Math.round(screen.availHeight * 0.8));
    const win = window.open(`${location.href.split('#')[0]}#players`, `players-${uid()}`, `popup,width=${w},height=${h}`);
    if (!win) return toast('Your browser blocked the window. Allow pop-ups for this page, then try again.', 6000, true);
    adoptPlayerView(win);
  }
  function adoptPlayerView(win) {
    if (pv) clearInterval(pv.watch);
    pv = { win, ready: false, w: 0, h: 0, lock: null, sent: '', map: undefined, images: new Set(), mfiles: new Map(), timer: 0, watch: setInterval(pvGone, 1000) };
    syncPlayerView();
  }
  function pvGone() {
    if (!pv || !pv.win.closed) return;
    clearInterval(pv.watch); clearTimeout(pv.timer);
    pv = null;
    syncPlayerView();
    mMoveOut(); // the music goes on, in this window
  }
  function fromPlayerView(e) {
    const d = e.data;
    if (!fromUs(e) || !e.source || e.source.opener !== window) return;
    if (typeof d.kind === 'string' && d.kind.startsWith('m-')) { if (pv && pv.win === e.source) mOnReport(d.kind.slice(2), d); return; } // how the media plays
    if (d.kind === 'bye') { // closed, or only refreshed: it says so when it's back
      if (pv && pv.win === e.source) pv.ready = false;
      setTimeout(pvGone, 250);
      return;
    }
    if (d.kind !== 'here') return;
    if (!pv || (pv.win !== e.source && pv.win.closed)) { // you refreshed this page: it was open already
      adoptPlayerView(e.source);
      const spot = cleanSpot(d.lock), m = pvSource().map;
      if (spot && m && m.id === d.map) pv.lock = { ...spot, mapW: m.width, mapH: m.height };
    }
    if (pv.win !== e.source) return;
    const size = `${pv.w} ${pv.h}`;
    pv.w = Math.max(1, num(d.w, 1)); pv.h = Math.max(1, num(d.h, 1));
    if (!pv.ready || !d.got) { // it has nothing yet, or we don't know what it has
      pv.ready = true;
      pv.sent = ''; pv.map = undefined; pv.images.clear();
      pvBoard();
      tell(pv.win, 'view', pv.lock ? { spot: pv.lock, lock: true } : { spot: pvSpot() });
      mPvReady(d);
      mapTimeTell();
      syncPlayerView();
    } else if (size !== `${pv.w} ${pv.h}`) syncPlayerView();
  }
  function syncPlayerView() {
    const lock = pv && pv.lock, frame = $('pvFrame');
    mStatus(); // it says what players see
    $('pvOpen').textContent = pv ? 'Show Player View' : 'Spawn Player View';
    $('pvClose').hidden = $('pvHudLock').hidden = $('pvState').hidden = !pv;
    $('pvState').textContent = lock ? 'Locked: it stays on the outlined spot while you look elsewhere.' : 'It follows what you see.';
    $('pvLock').disabled = !pv;
    $('pvLock').checked = !!lock;
    $('pvHudLock').setAttribute('aria-pressed', String(!!lock));
    $('pvHudLock').title = lock ? 'Player View is locked on its spot. Click to let it follow you (K)' : 'Lock Player View on this spot (K)';
    frame.hidden = !lock;
    if (!lock) return;
    const z = Math.min(pv.w / lock.w, pv.h / lock.h), w = pv.w / z, h = pv.h / z;
    Object.assign(frame.style, { left: `${lock.cx - w / 2}px`, top: `${lock.cy - h / 2}px`, width: `${w}px`, height: `${h}px` });
  }
  function bindPlayerView() {
    $('pvOpen').addEventListener('click', openPlayerView);
    $('pvClose').addEventListener('click', () => { if (pv) pv.win.close(); setTimeout(pvGone, 250); });
    $('pvLock').addEventListener('change', (e) => setPvLock(e.target.checked));
    $('pvHudLock').addEventListener('click', () => setPvLock(!(pv && pv.lock)));
    window.addEventListener('blur', () => { if (pv) setTimeout(pvSoon, 0); }); // you turned to another window: show what you typed so far
    syncPlayerView();
  }

  // ------------------------------------------------------------------ media: music, videos and pictures for the table
  // Files from your computer, in the Media panel: a playlist that plays one thing at a time, and Always playing tracks
  // (pinned ones) that play together under everything, each at its own volume. They play where players hear and see
  // them: in the Player View while it's open (it's the window you share), otherwise in this window.
  //
  // The board's window decides everything and keeps it as voices, one for each thing playing:
  //   { id: the item's, seq, at, t, playing, round }
  // seq changes whenever it should start over or jump, to the spot at (in seconds); t is how far it got, as last heard.
  // The window that plays them (see mediaOutput) is sent the whole list every time, and makes itself match it.
  //
  // The list is yours, not the board's, and it's saved as the files' handles: the browser's own pointers to them, never
  // copies, so nothing leaves your computer. Once the browser has been closed, it wants your OK before the page may
  // open them again (Reconnect files): that's the browser's rule for every website. Browsers without handles (Firefox,
  // Safari) keep the list until the page is refreshed.
  const MEDIA_EXT = {
    audio: ['.mp3', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.flac', '.weba'],
    video: ['.mp4', '.m4v', '.webm', '.ogv', '.mov'],
    image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.svg'],
  };
  const MEDIA_PICK = [{ description: 'Music, videos and pictures', accept: { 'audio/*': MEDIA_EXT.audio, 'video/*': MEDIA_EXT.video, 'image/*': MEDIA_EXT.image } }];
  const MEDIA_KINDS = Object.keys(MEDIA_EXT);
  const MEDIA_MAX = 300;      // files in the list
  const DUCKED = 0.3;         // how loud Always playing tracks are while a video plays, when they're turned down
  const canKeepFiles = typeof window.showOpenFilePicker === 'function';
  function mediaKind(f) {
    const type = String(f.type || '').split('/')[0];
    if (MEDIA_KINDS.includes(type)) return type;
    const ext = (/\.[^.]+$/.exec(f.name || '') || [''])[0].toLowerCase();
    return MEDIA_KINDS.find((k) => MEDIA_EXT[k].includes(ext)) || null;
  }
  const mTime = (s) => {
    s = Math.max(0, Math.floor(num(s, 0)));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const MI = { // icons, on a 16 × 16 grid
    audio: '<path d="M6 12V3.6l7-1.6v8.4"/><circle cx="4.3" cy="12" r="1.8"/><circle cx="11.3" cy="10.4" r="1.8"/>',
    video: '<rect x="1.5" y="4" width="9" height="8" rx="1.5"/><path d="m10.5 7 4-2.3v6.6l-4-2.3"/>',
    image: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><circle cx="5.5" cy="6.3" r="1.3"/><path d="m14.5 10.5-3.8-3.8-7.2 6.8"/>',
    map: '<path d="m1.5 3.8 4-1.6 5 2 4-1.6v9.6l-4 1.6-5-2-4 1.6z"/><path d="M5.5 2.2v9.6M10.5 4.2v9.6"/>',
    play: '<path d="M5 3.2v9.6L13 8z"/>',
    pause: '<rect x="4" y="3" width="2.8" height="10" rx=".7"/><rect x="9.2" y="3" width="2.8" height="10" rx=".7"/>',
    stop: '<rect x="4" y="4" width="8" height="8" rx="1.2"/>',
    prev: '<path d="M4 3.5v9M12.5 4 6.5 8l6 4z"/>',
    next: '<path d="M12 3.5v9M3.5 4l6 4-6 4z"/>',
    pin: '<path d="M5.5 2.5h5M6.5 2.5v4L4 9h8L9.5 6.5v-4M8 9v4.5"/>',
    vol: '<path d="M2.5 6h2.3L8 3.2v9.6L4.8 10H2.5z"/><path d="M10.8 5.6a3.2 3.2 0 0 1 0 4.8"/>',
    grip: '<circle cx="6" cy="4" r="1.1"/><circle cx="10" cy="4" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="12" r="1.1"/><circle cx="10" cy="12" r="1.1"/>',
    down: '<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>',
    trash: '<path d="M2.8 4.3h10.4M6.3 4.3V2.6h3.4v1.7M4.3 4.3l.6 9h6.2l.6-9M6.9 6.8v4.2M9.1 6.8v4.2"/>',
  };
  const MI_FILLED = new Set(['play', 'pause', 'stop', 'grip']);
  function mIcon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', MI_FILLED.has(name) ? 'mi filled' : 'mi');
    s.innerHTML = MI[name]; // (only the shapes above)
    return s;
  }

  // ---- playing it, in whichever window players hear: an audio or video element for each voice, and the picture or
  //      video on screen in stage. report(kind, data) tells the board's window 'stat' (how far each one got), 'ended',
  //      'error' (this browser can't play it) and 'blocked' (the browser wants a click in this window first).
  function mediaOutput(stage, report) {
    const frame = stage.querySelector('.ms-frame');
    const files = new Map(); // id -> File, as long as this window is open
    const live = new Map();  // id -> { el, kind, seq, file, url }
    let voices = [], blocked = false;
    const sounding = (v) => v.kind !== 'image';
    function setBlocked(on) { if (blocked !== on) { blocked = on; report('blocked', { on }); } }
    function stat() {
      const list = [...live].filter(([, v]) => sounding(v)).map(([id, v]) => ({ id, seq: v.seq, t: v.el.currentTime, dur: v.el.duration }));
      if (list.length) report('stat', { voices: list });
    }
    function drop(id) {
      const v = live.get(id);
      live.delete(id);
      if (sounding(v)) { v.el.pause(); v.el.removeAttribute('src'); v.el.load(); }
      v.el.remove();
      URL.revokeObjectURL(v.url);
    }
    function make(id, kind, file) {
      const el = kind === 'image' ? new Image() : document.createElement(kind);
      const v = { el, kind, seq: null, file, url: URL.createObjectURL(file) };
      if (sounding(v)) {
        el.preload = 'auto';
        if (kind === 'video') el.playsInline = true;
        el.addEventListener('ended', () => report('ended', { id, seq: v.seq }));
        el.addEventListener('error', () => report('error', { id, seq: v.seq }));
        el.addEventListener('loadedmetadata', stat);
      }
      if (kind === 'image') el.alt = '';
      el.src = v.url;
      live.set(id, v);
      return v;
    }
    async function start(v) {
      try { await v.el.play(); setBlocked(false); } catch (err) { if (err.name === 'NotAllowedError') setBlocked(true); } // AbortError: paused or gone meanwhile
    }
    function apply(list, sent) {
      for (const [id, f] of Object.entries(sent && typeof sent === 'object' ? sent : {})) if (f instanceof Blob) files.set(id, f);
      voices = (Array.isArray(list) ? list : []).filter((w) => w && typeof w.id === 'string' && MEDIA_KINDS.includes(w.kind));
      const want = new Set(voices.map((w) => w.id));
      for (const id of [...live.keys()]) if (!want.has(id)) drop(id);
      let shown = null;
      for (const w of voices) {
        const file = files.get(w.id);
        let v = live.get(w.id);
        if (v && (v.file !== file || v.kind !== w.kind)) { drop(w.id); v = null; }
        if (!v && file) v = make(w.id, w.kind, file);
        if (!v) continue;
        if (w.show) shown = v.el;
        if (!sounding(v)) { v.seq = w.seq; continue; }
        v.el.loop = w.loop === true;
        v.el.volume = clamp(num(w.vol, 1), 0, 1);
        if (v.seq !== w.seq) { v.seq = w.seq; v.el.currentTime = Math.max(0, num(w.at, 0)); }
        if (!w.playing) v.el.pause(); else if (v.el.paused) start(v);
      }
      if (shown && shown.parentNode !== frame) frame.replaceChildren(shown);
      stage.classList.toggle('on', !!shown);
      if (!voices.some((w) => w.playing && sounding(w))) setBlocked(false);
      stat();
    }
    setInterval(() => { if ([...live.values()].some((v) => sounding(v) && !v.el.paused)) stat(); }, 500);
    return {
      apply,
      clear: () => apply([]),
      retry() { // a click in this window: the browser lets it play sound now
        if (blocked) for (const w of voices) { const v = live.get(w.id); if (w.playing && v && sounding(v) && v.el.paused) start(v); }
      },
      have: () => [...files.keys()],
      audible: () => [...live.values()].some((v) => sounding(v) && !v.el.paused && v.el.volume > 0),
      snapshot: () => voices.map((w) => { const v = live.get(w.id); return { ...w, t: v && sounding(v) ? v.el.currentTime : num(w.at, 0) }; }),
    };
  }

  // ---- the Media panel, in the board's window
  const MEDIA_KEY = 'media', MEDIA_FILES_KEY = 'mediaFiles'; // the list and its settings; the handles, by id
  const media = { items: [], auto: true, wrap: false, duck: true, vol: 80 };
  // item: { id, name, kind: 'audio'|'video'|'image', pinned: Always playing (audio only), times: plays 1–99 times,
  //         loop: until stopped, secs: how long a picture stays up when the next one comes by itself, vol: an Always
  //         playing track's own volume, dur: seconds, once known }
  const mFiles = new Map(), mHandles = new Map(); // id -> File it can play now; id -> the handle that's saved
  const mNeed = new Set(), mLost = new Set();     // waiting for your OK; moved or renamed since
  const mLayers = new Map();                      // Always playing tracks playing (or paused): id -> voice
  const mRows = new Map();                        // id -> parts of its row, for mStatus
  let mNow = null;            // the playlist's voice
  let mCursor = null;         // the playlist item started last: Next and Previous go on from there
  let mSeq = 1, mBlocked = false, mDenied = false, mOpen = null, mLocal = null, mSaveTimer = 0, mDragged = 0;
  let mHandlesChanged = false; // the handles are saved only then: writing them takes the browser a while
  const mItem = (id) => media.items.find((it) => it.id === id);
  const mVoice = (id) => (mNow && mNow.id === id ? mNow : mLayers.get(id));
  const mPlaylist = () => media.items.filter((it) => !it.pinned);
  const mNowItem = () => mNow && mItem(mNow.id);
  const mDucked = () => { const it = mNowItem(); return media.duck && !!it && it.kind === 'video' && mNow.playing; };
  const mOnScreen = () => { const it = mNowItem(); return !!it && it.kind !== 'audio'; };
  function cleanMediaItem(x) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !MEDIA_KINDS.includes(x.kind)) return null;
    return {
      id: x.id.slice(0, 40), name: String(x.name || 'File').slice(0, 200), kind: x.kind, pinned: x.kind === 'audio' && x.pinned === true,
      times: clamp(Math.round(num(x.times, 1)), 1, 99), loop: x.loop === true, secs: clamp(Math.round(num(x.secs, 20)), 1, 600),
      vol: clamp(Math.round(num(x.vol, 70)), 0, 100), dur: Number.isFinite(x.dur) && x.dur > 0 ? x.dur : null,
    };
  }

  // what's playing, as the window that plays it is told
  function mVoices() {
    const out = [], duck = mDucked() ? DUCKED : 1;
    for (const [id, v] of mLayers) {
      const it = mItem(id);
      if (it) out.push({ id, kind: it.kind, seq: v.seq, at: v.at, playing: v.playing, loop: it.loop, vol: (it.vol / 100) * duck, round: v.round, layer: true });
    }
    const it = mNowItem();
    if (it) out.push({ id: it.id, kind: it.kind, seq: mNow.seq, at: mNow.at, playing: mNow.playing, loop: it.loop, vol: media.vol / 100, round: mNow.round, show: it.kind !== 'audio' });
    return out;
  }
  function mPush() {
    const voices = mVoices();
    if (pv) { // the Player View plays it, once it's there. Each file goes over once.
      if (pv.ready) {
        const files = {};
        for (const { id } of voices) { const f = mFiles.get(id); if (f && pv.mfiles.get(id) !== f) { files[id] = f; pv.mfiles.set(id, f); } }
        tell(pv.win, 'media', { voices, files });
        if (mLocal) mLocal.clear();
      }
    } else {
      const files = {};
      for (const { id } of voices) if (mFiles.has(id)) files[id] = mFiles.get(id);
      (mLocal || (mLocal = mediaOutput($('mediaStage'), mOnReport))).apply(voices, files);
    }
    mStatus();
  }
  function mMoveOut() { // it plays in another window now: from where it got to
    for (const v of [mNow, ...mLayers.values()]) if (v) { v.at = v.t; v.seq = mSeq++; }
    mPush();
  }
  // The Player View is there: new, refreshed, or found again after this page was refreshed (then it knows best what's
  // playing, and goes on without a hitch)
  function mPvReady(d) {
    pv.mfiles = new Map();
    for (const id of Array.isArray(d.mhave) ? d.mhave : []) if (mFiles.has(id)) pv.mfiles.set(id, mFiles.get(id));
    const theirs = (Array.isArray(d.media) ? d.media : []).filter((w) => w && typeof w.id === 'string' && Number.isFinite(w.seq));
    if (!theirs.length || mNow || mLayers.size) return mMoveOut();
    for (const w of theirs) {
      const it = mItem(w.id);
      if (!it || !!w.layer !== it.pinned) continue;
      const v = { id: it.id, seq: w.seq, at: num(w.at, 0), t: num(w.t, 0), playing: w.playing === true, round: clamp(Math.round(num(w.round, 1)), 1, 99) };
      if (it.pinned) mLayers.set(it.id, v); else { mNow = v; mCursor = it.id; }
      mSeq = Math.max(mSeq, w.seq + 1);
    }
    mPush();
  }
  function mOnReport(kind, d) {
    if (!d || typeof d !== 'object') return;
    if (kind === 'blocked') return mSetBlocked(d.on === true);
    if (kind === 'stat') {
      for (const s of Array.isArray(d.voices) ? d.voices : []) {
        const v = s && typeof s.id === 'string' && mVoice(s.id), it = v && mItem(v.id);
        if (!it || v.seq !== s.seq) continue;
        if (Number.isFinite(s.t)) v.t = s.t;
        if (Number.isFinite(s.dur) && s.dur > 0 && it.dur !== Math.round(s.dur * 10) / 10) { it.dur = Math.round(s.dur * 10) / 10; saveMediaSoon(); }
      }
      return mStatus();
    }
    const v = typeof d.id === 'string' && mVoice(d.id), it = v && mItem(v.id);
    if (!it || v.seq !== d.seq) return; // about something that has moved on since
    if (kind === 'ended') {
      if (!it.loop && v.round < it.times) { v.round++; v.at = v.t = 0; v.seq = mSeq++; return mPush(); }
      mDone(v);
    } else if (kind === 'error') {
      toast(`This browser can’t play “${snip(it.name)}”. Convert it to MP4 (H.264 video, AAC sound), for example with the free HandBrake.`, 8000, true);
      mDone(v, false);
    }
  }
  function mSetBlocked(on) {
    if (on && !mBlocked) toast(pv ? 'The Player View wants a click before it plays sound: click anywhere in it.' : 'Click anywhere on this page, and the sound starts.', 6000);
    mBlocked = on;
    mStatus();
  }
  function mDone(v, next = true) { // it has played as many times as it should
    if (mLayers.get(v.id) === v) mLayers.delete(v.id);
    else if (mNow === v) { mNow = null; if (next && media.auto) return mNext(true); }
    mPush();
  }

  // ---- what you do
  function mReady(id) { // its file is open. If it isn't, what it needs is asked for.
    if (mFiles.has(id)) return true;
    if (mLost.has(id)) mFind(id); else if (mNeed.has(id)) mReconnect();
    return false;
  }
  function mStart(id) { // a playlist item, from the start
    const it = mItem(id);
    if (!it) return;
    if (it.pinned) return mLayer(id);
    if (!mReady(id)) return;
    mCursor = id;
    mNow = { id, seq: mSeq++, at: 0, t: 0, playing: true, round: 1 };
    mPush();
  }
  function mLayer(id) { // an Always playing track: start it, pause it, or go on
    const v = mLayers.get(id);
    if (v) v.playing = !v.playing;
    else if (mReady(id)) mLayers.set(id, { id, seq: mSeq++, at: 0, t: 0, playing: true, round: 1 });
    else return;
    mPush();
  }
  function mPauseNow() {
    const it = mNowItem();
    if (!it || it.kind === 'image') return;
    mNow.playing = !mNow.playing;
    mPush();
  }
  function mStopNow() { if (mNow) { mNow = null; mPush(); } }
  function mStopLayers() { if (mLayers.size) { mLayers.clear(); mPush(); } }
  function mSeek(sec) {
    if (!mNow) return;
    mNow.at = mNow.t = Math.max(0, sec);
    mNow.seq = mSeq++;
    mPush();
  }
  function mNext(auto = false) { // auto: the last one finished by itself
    const list = mPlaylist(), at = list.findIndex((it) => it.id === mCursor);
    for (let k = 1; k <= list.length; k++) {
      let j = at + k;
      if (j >= list.length) { if (!media.wrap) break; j -= list.length; }
      if (mFiles.has(list[j].id)) return mStart(list[j].id);
    }
    if (auto) { mNow = null; mPush(); }
  }
  function mPrev() {
    const it = mNowItem();
    if (it && it.kind !== 'image' && mNow.t > 3) return mSeek(0); // like any player: back to its start first
    const list = mPlaylist(), at = list.findIndex((x) => x.id === mCursor);
    for (let j = at - 1; j >= 0; j--) if (mFiles.has(list[j].id)) return mStart(list[j].id);
    if (it) mSeek(0);
  }
  function mPin(id) { // into Always playing, or back into the playlist
    const it = mItem(id);
    if (!it || it.kind !== 'audio') return;
    it.pinned = !it.pinned;
    if (it.pinned && mNow && mNow.id === id) { mLayers.set(id, mNow); mNow = null; } // it goes on playing, up there
    if (!it.pinned) mLayers.delete(id);
    if (it.pinned) media.items = [...media.items.filter((x) => x !== it), it]; // at the bottom of Always playing
    mListChanged(); mPush();
  }
  function mRemove(id) {
    media.items = media.items.filter((it) => it.id !== id);
    mLayers.delete(id);
    if (mNow && mNow.id === id) mNow = null;
    mFiles.delete(id); mHandles.delete(id); mNeed.delete(id); mLost.delete(id); // (its handle goes with the next save of them)
    if (mOpen === id) mOpen = null;
    mListChanged(); mPush();
  }
  function mListChanged() { saveMediaSoon(); renderMedia(); }

  // ---- files in, and back after the browser was closed
  async function mAdd(list) { // [{ handle } or { file }]: what was picked or dropped. quiet: in a folder, where other files are normal
    let added = 0, other = 0;
    for (const x of list) {
      if (media.items.length >= MEDIA_MAX) { toast(`The list holds up to ${MEDIA_MAX} files.`, 4000, true); break; }
      let { file, handle } = x;
      if (handle) { try { file = await handle.getFile(); } catch (err) { console.warn(err); handle = null; } } // then only for now, if it came with the file itself
      const kind = file ? mediaKind(file) : null;
      if (!kind) { if (!x.quiet) other++; continue; }
      const it = cleanMediaItem({ id: uid(), name: file.name, kind });
      media.items.push(it);
      mFiles.set(it.id, file);
      if (handle) { mHandles.set(it.id, handle); mHandlesChanged = true; }
      mProbe(it);
      added++;
    }
    if (added) mListChanged();
    if (other) toast(added ? `${added} added. The other ${other === 1 ? 'one isn’t' : `${other} aren’t`} music, a video or a picture.` : 'Only music, videos and pictures can go in the Media list.', 4500, !added);
    else if (added) toast(added === 1 ? 'Added to the playlist' : `${added} files added to the playlist`);
    else if (list.length) toast('There were no music, videos or pictures in it.', 4000, true);
  }
  async function mPick() {
    if (!canKeepFiles) return $('mediaInput').click();
    let handles;
    try { handles = await window.showOpenFilePicker({ multiple: true, types: MEDIA_PICK }); } catch (err) { if (err.name !== 'AbortError') { console.warn(err); $('mediaInput').click(); } return; }
    mAdd(handles.map((handle) => ({ handle })));
  }
  function mDrop(dt) { // the browser's own pointers have to be asked for straight away, while the drop is going on
    const got = Array.from(dt.items || []).filter((i) => i.kind === 'file').map((i) => ({ file: i.getAsFile(), handle: canKeepFiles && i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null }));
    (async () => {
      const list = [];
      for (const g of got) {
        const h = await g.handle;
        if (h && h.kind === 'directory') { // a folder: what's in it, by name
          const inside = [];
          try { for await (const c of h.values()) if (c.kind === 'file') inside.push(c); } catch (err) { console.warn(err); }
          inside.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          list.push(...inside.map((handle) => ({ handle, quiet: true })));
        } else if (h && h.kind === 'file') list.push({ handle: h, file: g.file });
        else if (g.file) list.push({ file: g.file });
      }
      mAdd(list);
    })();
  }
  async function mOpenFile(id, ask) { // 'ok'; 'ask': it needs your OK; 'no': you said no; 'lost': moved or renamed
    const h = mHandles.get(id);
    try {
      let p = await h.queryPermission({ mode: 'read' });
      if (p === 'prompt' && ask) p = await h.requestPermission({ mode: 'read' }); // the browser asks you, in its own words
      if (p !== 'granted') { mNeed.add(id); return p === 'denied' ? 'no' : 'ask'; }
      mFiles.set(id, await h.getFile());
      mNeed.delete(id); mLost.delete(id);
      return 'ok';
    } catch (err) {
      if (err.name === 'NotFoundError' || err.name === 'NotReadableError') { mNeed.delete(id); mLost.add(id); return 'lost'; }
      console.warn(err); mNeed.add(id); return 'ask';
    }
  }
  async function mReconnect() {
    const ids = media.items.map((it) => it.id).filter((id) => mNeed.has(id));
    if (!ids.length) return;
    // Your OK for one is meant to bring back all of them: the browser lists every file in its question. One that's still
    // waiting after that gets asked about with the next click, never several at once.
    const first = await mOpenFile(ids[0], true);
    for (const id of ids.slice(1)) await mOpenFile(id, false);
    mDenied = first === 'no';
    const back = ids.filter((id) => mFiles.has(id));
    for (const id of back) mProbe(mItem(id), true);
    renderMedia();
    if (back.length) toast(`${back.length === 1 ? '1 file' : `${back.length} files`} reconnected${mLost.size ? `. ${mLost.size === 1 ? '1 was' : `${mLost.size} were`} moved or renamed: use Find it` : ''}`, 4000);
  }
  async function mFind(id) { // it was moved or renamed: show where it is now
    const it = mItem(id);
    if (!it || !canKeepFiles) return;
    let handle, file;
    try { [handle] = await window.showOpenFilePicker({ types: MEDIA_PICK }); file = await handle.getFile(); } catch (err) { if (err.name !== 'AbortError') console.warn(err); return; }
    const kind = mediaKind(file);
    if (!kind) return toast('That isn’t music, a video or a picture.', 4000, true);
    Object.assign(it, { name: String(file.name).slice(0, 200), kind, dur: null });
    if (kind !== 'audio' && it.pinned) { it.pinned = false; mLayers.delete(id); }
    mHandles.set(id, handle); mFiles.set(id, file); mLost.delete(id); mNeed.delete(id);
    mHandlesChanged = true;
    mProbe(it);
    mListChanged();
    toast(`Found again: ${snip(it.name)}`);
  }
  let probing = Promise.resolve();
  function mProbe(it, onlyIfUnknown = false) { // how long it is, and whether a "video" has only sound in it
    if (!it || it.kind === 'image' || !mFiles.has(it.id) || (onlyIfUnknown && it.dur)) return;
    probing = probing.then(() => new Promise((done) => {
      const el = document.createElement('video'), url = URL.createObjectURL(mFiles.get(it.id));
      let timer = 0;
      const end = () => { clearTimeout(timer); el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); done(); };
      timer = setTimeout(end, 8000);
      el.muted = true; el.preload = 'metadata';
      el.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) it.dur = Math.round(el.duration * 10) / 10;
        const onlySound = it.kind === 'video' && !el.videoWidth && !(mNow && mNow.id === it.id);
        if (onlySound) it.kind = 'audio';
        saveMediaSoon();
        if (onlySound) renderMedia(); else mStatus();
        end();
      });
      el.addEventListener('error', end);
      el.src = url;
    }));
  }

  // ---- kept in this browser
  function saveMediaSoon() { if (!mSaveTimer) mSaveTimer = setTimeout(saveMedia, 300); }
  async function saveMedia(leaving = false) {
    clearTimeout(mSaveTimer); mSaveTimer = 0;
    if (!storageOk) return;
    const items = media.items.filter((it) => mHandles.has(it.id)); // only what can be found again
    const entries = { [MEDIA_KEY]: { v: 1, items, auto: media.auto, wrap: media.wrap, duck: media.duck, vol: media.vol } };
    if (mHandlesChanged) { entries[MEDIA_FILES_KEY] = Object.fromEntries(items.map((it) => [it.id, mHandles.get(it.id)])); mHandlesChanged = false; }
    try { await idb.setMany(entries, {}, leaving); } catch (err) { storageFailed(err); }
  }
  async function loadMedia() {
    let saved = null, handles = null;
    try { [saved, handles] = await Promise.all([idb.get(MEDIA_KEY), idb.get(MEDIA_FILES_KEY)]); } catch (err) { console.warn(err); }
    if (saved && typeof saved === 'object') {
      media.auto = saved.auto !== false; media.wrap = saved.wrap === true; media.duck = saved.duck !== false;
      media.vol = clamp(Math.round(num(saved.vol, 80)), 0, 100);
    }
    const hs = handles && typeof handles === 'object' ? handles : {};
    media.items = (Array.isArray(saved && saved.items) ? saved.items : []).map(cleanMediaItem)
      .filter((it) => it && hs[it.id] && typeof hs[it.id].getFile === 'function').slice(0, MEDIA_MAX);
    for (const it of media.items) mHandles.set(it.id, hs[it.id]);
    await Promise.all(media.items.map((it) => mOpenFile(it.id, false))); // after a refresh the browser often still allows it
    for (const it of media.items) mProbe(it, true);
    syncMediaInputs(); renderMedia();
  }

  // ---- the panel
  const mBadge = (it) => (it.kind === 'image' ? `${it.secs} s` : it.loop ? 'Loop' : it.times > 1 ? `${it.times}×` : 'Once');
  function mRow(it) {
    const layer = it.pinned, li = mkEl('li', layer ? 'media-row layer' : 'media-row'), r = { li, icon: '' };
    li.dataset.id = it.id;
    if (layer) {
      r.play = mkEl('button', 'icon-btn mr-play');
      r.play.setAttribute('aria-label', `Play or pause ${it.name}`);
      r.play.addEventListener('click', (e) => { e.stopPropagation(); mLayer(it.id); });
      li.append(r.play);
    } else {
      const grip = mkEl('span', 'mr-grip');
      grip.title = 'Drag to move it';
      grip.append(mIcon('grip'));
      grip.addEventListener('pointerdown', (e) => mDragRow(e, it.id));
      grip.addEventListener('click', (e) => e.stopPropagation());
      const kind = mkEl('span', 'mr-kind');
      kind.append(mIcon(it.kind));
      li.append(grip, kind);
    }
    const text = mkEl('span', 'mr-text'), sub = layer ? mkEl('span', 'mr-sub') : null; // sub: the line under an Always playing track
    r.meta = mkEl('span', 'mr-meta');
    text.append(mkEl('span', 'nm', it.name));
    if (sub) sub.append(r.meta); else text.append(r.meta);
    li.append(text);
    if (mLost.has(it.id)) {
      const find = mkEl('button', 'btn small', 'Find it');
      find.addEventListener('click', (e) => { e.stopPropagation(); mFind(it.id); });
      (sub || li).append(find);
    }
    if (it.kind === 'audio') {
      const pin = mkEl('button', 'icon-btn mr-pin');
      pin.title = layer ? 'Move it back to the playlist' : 'Always playing: keeps it going under everything';
      pin.setAttribute('aria-label', pin.title);
      pin.setAttribute('aria-pressed', String(layer));
      pin.append(mIcon('pin'));
      pin.addEventListener('click', (e) => { e.stopPropagation(); mPin(it.id); });
      li.append(pin);
    }
    r.badge = mkEl('button', 'mr-badge');
    r.badge.title = it.kind === 'image' ? 'How long it stays up, and more' : 'How many times it plays, and more';
    r.badge.setAttribute('aria-expanded', String(mOpen === it.id));
    r.badgeText = mkEl('span');
    r.badge.append(r.badgeText, mIcon('down'));
    r.badge.addEventListener('click', (e) => { e.stopPropagation(); mOpen = mOpen === it.id ? null : it.id; renderMedia(); });
    const del = mkEl('button', 'icon-btn mr-del');
    del.title = 'Remove from the list (the file stays on your computer)';
    del.setAttribute('aria-label', `Remove ${it.name} from the list`);
    del.append(mIcon('trash'));
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      mRemove(it.id);
      toast(`Removed “${snip(it.name)}” from the list. The file stays on your computer.`, 4000);
    });
    li.append(r.badge, del);
    if (sub) { // how it's going, and its own volume
      const vol = mkEl('input', 'mr-vol');
      Object.assign(vol, { type: 'range', min: 0, max: 100, step: 1, value: it.vol, title: 'Its own volume' });
      vol.setAttribute('aria-label', `Volume of ${it.name}`);
      for (const t of ['click', 'pointerdown']) vol.addEventListener(t, (e) => e.stopPropagation());
      vol.addEventListener('input', () => { it.vol = +vol.value; mPush(); saveMediaSoon(); });
      sub.append(vol);
      li.append(sub);
    }
    li.addEventListener('click', () => { if (performance.now() - mDragged > 300) (layer ? mLayer : mStart)(it.id); });
    mRows.set(it.id, r);
    return li;
  }
  function mSettings(it) { // under its row: how many times, looping, how long a picture stays up
    const li = mkEl('li', 'media-set'), err = mkEl('div', 'err');
    err.setAttribute('aria-live', 'polite');
    const changed = () => { saveMediaSoon(); mPush(); };
    const count = (label, key, max, unit, also) => {
      const n = mkEl('input');
      Object.assign(n, { type: 'number', min: 1, max, step: 1, value: it[key] });
      n.setAttribute('aria-label', `${label} (${unit})`);
      n.addEventListener('input', () => {
        const v = Number(n.value), ok = n.value.trim() !== '' && Number.isInteger(v) && v >= 1 && v <= max;
        err.textContent = ok ? '' : `Enter a whole number from 1 to ${max}`;
        if (!ok) return;
        it[key] = v;
        if (also) also();
        changed();
      });
      n.addEventListener('change', () => { if (err.textContent) { n.value = it[key]; err.textContent = ''; } }); // left as it was
      const row = mkEl('label', 'ms-count');
      row.append(label, n, unit);
      return row;
    };
    if (it.kind === 'image') {
      li.append(count('Stays up', 'secs', 600, 'seconds'), err, mkEl('p', 'meta', 'When the next one plays by itself. Otherwise it stays until you go on.'));
    } else {
      const loop = mkEl('input');
      loop.type = 'checkbox';
      loop.checked = it.loop;
      loop.addEventListener('change', () => { it.loop = loop.checked; changed(); });
      const loopRow = mkEl('label', 'check');
      loopRow.append(loop, ' Loop until stopped');
      li.append(count('Plays', 'times', 99, 'times', () => { it.loop = false; loop.checked = false; }), err, loopRow);
    }
    return li;
  }
  function renderMedia() {
    mRows.clear();
    const rows = (items) => items.flatMap((it) => (mOpen === it.id ? [mRow(it), mSettings(it)] : [mRow(it)]));
    const layers = media.items.filter((it) => it.pinned), list = mPlaylist();
    $('layerList').replaceChildren(...(layers.length ? rows(layers) : [mkEl('li', 'media-none', 'Pin a track in the playlist to keep it playing under everything. Several can play at once.')]));
    $('playList').replaceChildren(...(list.length ? rows(list) : [mkEl('li', 'media-none', 'Add music, videos or pictures, or drop them on this panel.')]));
    $('mediaCount').textContent = media.items.length || '';
    mStatus();
  }
  function mStatus() { // what's playing, how far it got: everything that changes while it plays
    const duck = mDucked();
    for (const [id, r] of mRows) {
      const it = mItem(id), v = mVoice(id);
      if (!it) continue;
      r.li.classList.toggle('on', !!v && (v === mNow || v.playing));
      r.li.classList.toggle('off', mNeed.has(id) || mLost.has(id));
      r.badgeText.textContent = mBadge(it);
      r.badge.classList.toggle('x', it.kind !== 'image' && (it.loop || it.times > 1));
      if (r.play) {
        const icon = v && v.playing ? 'pause' : 'play';
        if (r.icon !== icon) { r.play.replaceChildren(mIcon(icon)); r.icon = icon; }
      }
      let meta = '';
      if (mLost.has(id)) meta = 'Moved or renamed since last time';
      else if (mNeed.has(id)) meta = 'Waiting for your OK';
      else if (!it.pinned) meta = it.kind !== 'image' && it.dur ? mTime(it.dur) : ''; // how long it is
      else if (it.pinned) {
        const left = v && it.dur ? `${mTime(it.dur - v.t)} left` : 'Playing';
        meta = !v ? 'Off' : !v.playing ? 'Paused' : (duck ? 'Turned down · ' : '') + (it.loop ? 'Looping' : it.times > 1 ? `Play ${v.round} of ${it.times}` : left);
      }
      r.meta.textContent = meta;
      r.meta.hidden = !meta && !it.pinned;
      r.meta.classList.toggle('bad', mLost.has(id));
    }
    const it = mNowItem(), held = it && it.kind === 'image' && !media.auto;
    $('mnName').textContent = it ? it.name : pv ? 'Players see the map' : 'Nothing playing';
    $('mnName').classList.toggle('none', !it);
    const icon = it ? it.kind : 'map';
    if ($('mnIcon').dataset.icon !== icon) { $('mnIcon').replaceChildren(mIcon(icon)); $('mnIcon').dataset.icon = icon; }
    $('mnIcon').classList.toggle('none', !it);
    $('mnPlay').hidden = !it || it.kind === 'image';
    const pp = mNow && mNow.playing ? 'pause' : 'play';
    if ($('mnPlay').dataset.icon !== pp) { $('mnPlay').replaceChildren(mIcon(pp)); $('mnPlay').dataset.icon = pp; }
    $('mnPlay').title = pp === 'pause' ? 'Pause' : 'Play';
    $('mnPlay').setAttribute('aria-label', $('mnPlay').title);
    $('mnStop').hidden = !it;
    $('mnStop').title = it && it.kind !== 'audio' ? 'Back to the map' : 'Stop';
    $('mnStop').setAttribute('aria-label', $('mnStop').title);
    const len = it ? (it.kind === 'image' ? it.secs : it.dur) : 0;
    $('mnFill').style.width = `${!it ? 0 : held ? 100 : len ? clamp((mNow.t / len) * 100, 0, 100) : 0}%`;
    $('mnBar').classList.toggle('seek', !!it && it.kind !== 'image' && !!it.dur);
    $('mnTime').textContent = !it ? '' : it.kind === 'image' ? (held ? 'Until you go on' : `${Math.ceil(Math.max(0, it.secs - mNow.t))} s left`)
      : `${mTime(mNow.t)}${it.dur ? ` / ${mTime(it.dur)}` : ''}`;
    $('mnRound').textContent = !it || it.kind === 'image' ? '' : it.loop ? 'Looping' : it.times > 1 ? `Play ${mNow.round} of ${it.times}` : '';
    const playing = [...mLayers.values()].filter((v) => v.playing).length;
    $('layerCount').textContent = playing ? `${playing} playing` : '';
    $('layerStopAll').hidden = !mLayers.size;
    $('mediaNote').hidden = !mBlocked;
    $('mediaNote').textContent = pv ? 'The Player View wants a click before it plays sound: click anywhere in it.' : 'Click anywhere on this page, and the sound starts.';
    const need = mNeed.size;
    $('mediaReconnect').hidden = !need;
    $('mediaReconnectText').textContent = mDenied
      ? `The browser didn’t allow it. Your ${need === 1 ? 'file stays' : `${need} files stay`} listed: try again whenever you’re ready.`
      : `Your ${need === 1 ? 'media file is' : `${need} media files are`} still listed. The browser wants your OK before this page opens ${need === 1 ? 'it' : 'them'} again. Nothing is uploaded: ${need === 1 ? 'it stays' : 'they stay'} on your computer.`;
  }
  function syncMediaInputs() {
    $('mediaAuto').checked = media.auto; $('mediaWrap').checked = media.wrap; $('mediaDuck').checked = media.duck; $('mediaVol').value = media.vol;
    $('mediaKeep').hidden = canKeepFiles;
  }
  function mDragRow(e, id) { // the grip: to another place in the playlist
    if (e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    if (mOpen) { mOpen = null; renderMedia(); }
    const ul = $('playList'), li = mRows.get(id).li;
    li.classList.add('dragging');
    const move = (ev) => {
      const after = [...ul.children].find((el) => el !== li && el.getBoundingClientRect().top + el.offsetHeight / 2 > ev.clientY) || null;
      if (after !== li.nextSibling) ul.insertBefore(li, after);
    };
    const up = () => {
      for (const [t, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(t, f);
      li.classList.remove('dragging');
      mDragged = performance.now();
      const order = [...ul.children].map((el) => el.dataset.id).filter(Boolean);
      media.items = [...media.items.filter((it) => it.pinned), ...order.map(mItem).filter(Boolean)];
      mListChanged();
    };
    for (const [t, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(t, f);
  }
  function bindMedia() {
    $('mediaAdd').addEventListener('click', mPick);
    $('mediaInput').addEventListener('change', (e) => {
      const files = [...e.target.files];
      e.target.value = ''; // so the same ones can be picked again
      mAdd(files.map((file) => ({ file })));
    });
    $('mediaReconnectBtn').addEventListener('click', mReconnect);
    $('layerStopAll').addEventListener('click', mStopLayers);
    $('mnPlay').addEventListener('click', mPauseNow);
    $('mnStop').addEventListener('click', mStopNow);
    $('mnPrev').append(mIcon('prev'));
    $('mnNext').append(mIcon('next'));
    $('mnVolIcon').append(mIcon('vol'));
    $('layerHeadIcon').append(mIcon('pin'));
    $('mnPrev').addEventListener('click', mPrev);
    $('mnNext').addEventListener('click', () => mNext());
    $('mnBar').addEventListener('click', (e) => {
      const it = mNowItem();
      if (!it || it.kind === 'image' || !it.dur) return;
      const b = e.currentTarget.getBoundingClientRect();
      mSeek(clamp((e.clientX - b.left) / b.width, 0, 1) * it.dur);
    });
    const option = (id, key, then) => $(id).addEventListener('change', (e) => { media[key] = e.target.checked; saveMediaSoon(); then(); });
    option('mediaAuto', 'auto', mStatus);
    option('mediaWrap', 'wrap', mStatus);
    option('mediaDuck', 'duck', mPush);
    $('mediaVol').addEventListener('input', (e) => { media.vol = +e.target.value; mPush(); saveMediaSoon(); });
    // a picture or video on this window's map: the map underneath doesn't hear about clicks on it
    const stage = $('mediaStage');
    for (const t of ['pointerdown', 'dblclick', 'wheel', 'contextmenu']) stage.addEventListener(t, (e) => e.stopPropagation());
    $('mediaBack').addEventListener('click', mStopNow);
    window.addEventListener('pointerdown', () => { if (mLocal) mLocal.retry(); }, true);
    let last = performance.now();
    setInterval(() => { // a picture counts its own time
      const now = performance.now(), dt = (now - last) / 1000, it = mNowItem();
      last = now;
      if (!it || it.kind !== 'image' || !media.auto) return;
      mNow.t += dt;
      if (mNow.t >= it.secs) mDone(mNow); else mStatus();
    }, 250);
    syncMediaInputs(); renderMedia();
  }

  // ---- in the Player View's own window: no controls, nothing read from or written to storage
  const isPlayerView = document.documentElement.classList.contains('players');
  function bootPlayerView() {
    rp = { states: [], steps: [], i: -1 }; // read-only, like a replay
    document.title = 'Player View · soloabletable';
    document.body.classList.add('replaying', 'collapsed');
    try { sessionStorage.removeItem('board'); } catch { /* no storage */ } // a new window starts with a copy of the host's
    for (const type of ['contextmenu', 'dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault());
    viewport.inert = true;

    const host = window.opener;
    let board = null, spot = null, locked = false, shown = null; // what we were told, and the part of the map that's showing
    let glide = null, queued = false, loading = false, line = Promise.resolve();
    const size = () => ({ w: viewport.clientWidth, h: viewport.clientHeight });
    const gone = () => !host || host.closed;
    const mOut = mediaOutput($('mediaStage'), (kind, d) => { // music, videos and pictures (see there)
      if (kind === 'blocked') $('pvSound').hidden = !d.on;
      if (!gone()) tell(host, `m-${kind}`, d);
    });
    const chip = () => { $('mediaChip').hidden = !mOut.audible(); };
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => { mOut.retry(); setTimeout(chip, 300); }, true);
    const here = () => {
      if (gone()) mOut.clear(); // nobody left to say what plays
      chip();
      if (!gone()) tell(host, 'here', { ...size(), got: !!board, map: mapIdOf(S), lock: locked ? spot : null, media: mOut.snapshot(), mhave: mOut.have() });
      else if (board) toast('The board of this Player View was closed', 0);
      else $('pvWait').textContent = 'This is the Player View. Open it from your board, with “Spawn Player View”.';
    };
    function look() { // all that the host sees, and what's beside it when this window has another shape
      if (!spot || loading) return;
      shown = spot;
      if (glide) {
        const k = (performance.now() - glide.at) / 700;
        if (k < 1) {
          const t = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2, mix = (a, b) => a + (b - a) * t, a = glide.from;
          shown = { cx: mix(a.cx, spot.cx), cy: mix(a.cy, spot.cy), w: a.w * (spot.w / a.w) ** t, h: a.h * (spot.h / a.h) ** t };
          lookSoon();
        } else glide = null;
      }
      const { w, h } = size(), z = Math.min(w / shown.w, h / shown.h);
      // on whole pixels: between them the browser scales the whole map again at every step, and a big one stutters
      S.view = { z, x: Math.round(w / 2 - shown.cx * z), y: Math.round(h / 2 - shown.cy * z) };
      applyView();
    }
    function lookSoon() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; look(); });
    }
    function pinNotes() { // pinned notes keep their place between the edges of the window
      const { w, h } = size(), along = (v, theirs, ours, own) => clamp(theirs > own ? v / (theirs - own) : 0, 0, 1) * Math.max(0, ours - own);
      const at = new Map(board.notes.map((n) => [n.id, n]));
      for (const n of S.notes) if (n.pinned) { const o = at.get(n.id) || n; n.x = along(o.x, board.w, w, n.w); n.y = along(o.y, board.h, h, n.h); }
      renderNotes();
    }
    async function showBoard({ board: b, images, map }) {
      if (map !== undefined && mapIdOf(S) !== (map && map.id)) {
        loading = true; // keep looking at the old map until the new one is there
        try { if (map) await setMap({ id: map.id, blob: map.blob }, { fit: false }); else clearMap(); } catch (err) { console.warn(err); clearMap(); }
        loading = false;
        glide = null;
      }
      const first = !board;
      board = { ...b, notes: Array.isArray(b.notes) ? b.notes : [] };
      S.images = { ...S.images, ...cleanImages(images) };
      S.labels = cleanLabels(b.labels);
      loadBoard(b); loadShown(b);
      look();
      renderGrid(); renderTemplates();
      syncReplayTokens(!first);
      const order = new Map(S.tokens.map((t, i) => [t.id, i])); // who's on top, without moving elements: that would stop them gliding
      for (const el of tokenLayer.children) el.style.zIndex = order.get(el.dataset.id);
      renderBubbles(!first);
      updateHits(null, first);
      pinNotes();
    }
    function showRolls(list) {
      const box = $('pvRolls');
      for (const r of (Array.isArray(list) ? list : []).map(cleanRoll).filter(Boolean)) {
        const card = mkEl('div', 'dice-result new');
        fillRoll(card, r);
        box.append(card);
        setTimeout(() => card.remove(), 12000); // as long as its animation in styles.css
      }
      while (box.children.length > 12) box.firstChild.remove();
    }
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!fromUs(e) || e.source !== host) return;
      if (d.kind === 'board' && d.board && typeof d.board === 'object') line = line.then(() => showBoard(d)).catch((err) => console.warn(err));
      else if (d.kind === 'rolls') showRolls(d.rolls);
      else if (d.kind === 'media') { mOut.apply(d.voices, d.files); setTimeout(chip, 300); }
      else if (d.kind === 'maptime' && typeof d.id === 'string' && Number.isFinite(d.at)) { // the animated map, paused or not
        pvMapT = { id: d.id, paused: d.paused === true, at: Math.max(0, d.at), when: performance.now() };
        mapTimeApply();
      }
      else if (d.kind === 'view' && cleanSpot(d.spot)) {
        if (d.glide && shown) glide = { from: shown, at: performance.now() };
        spot = cleanSpot(d.spot);
        locked = !!d.lock;
        lookSoon();
      }
    });
    window.addEventListener('pagehide', () => { if (!gone()) tell(host, 'bye'); });
    new ResizeObserver(() => { look(); if (board) pinNotes(); here(); }).observe(viewport);
    setInterval(here, 1000);
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    bindUI();
    phoneNotice();
    let id = null;
    try { id = sessionStorage.getItem('board'); } catch { /* no storage: start empty */ }
    if (id === null || !(await openBoard(id))) { setBoardId(null); drawBoard(); }
    await showPast();
    await loadMedia();
    window.addEventListener('message', fromPlayerView); // not before the board is there: an open Player View would go blank
  }

  if (isPlayerView) bootPlayerView(); else boot();
})();
