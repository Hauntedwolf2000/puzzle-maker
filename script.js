/* =========================================================
   Puzzle Maker
   - Built-in images live in assets/images/
   - Admin uploads are stored in this browser (IndexedDB)
   - Puzzle settings (title, rows, cols, hidden) in localStorage
   - Pieces are real jigsaw shapes drawn on <canvas>
   ========================================================= */

/* ---------- Built-in puzzles (files in assets/images) ---------- */
const BUILTIN = [
  { id: "b1", src: "assets/images/puzzle-1.jpg", title: "Royal Portrait 1" },
  { id: "b2", src: "assets/images/puzzle-2.jpg", title: "Royal Portrait 2" },
  { id: "b3", src: "assets/images/puzzle-3.jpg", title: "Royal Portrait 3" },
  { id: "b4", src: "assets/images/puzzle-4.jpg", title: "Royal Portrait 4" },
  { id: "b5", src: "assets/images/puzzle-5.jpg", title: "Royal Portrait 5" },
  { id: "b6", src: "assets/images/puzzle-6.jpg", title: "Royal Portrait 6" },
  { id: "b7", src: "assets/images/puzzle-7.jpg", title: "Royal Portrait 7" },
  { id: "b8", src: "assets/images/puzzle-8.jpg", title: "Royal Portrait 8" },
];

const MIN_CUT = 2;
const MAX_CUT = 15;
const DEFAULT_PIN = "1234";

const $ = (sel) => document.querySelector(sel);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const isTouch = window.matchMedia("(pointer: coarse)").matches;

/* =========================================================
   Storage
   ========================================================= */
const Store = {
  get(key, fallback) {
    try { const v = localStorage.getItem("pm." + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) { localStorage.setItem("pm." + key, JSON.stringify(value)); },
};

/* IndexedDB wrapper for uploaded image blobs */
const DB = {
  db: null,
  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("puzzle-maker", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("images", { keyPath: "id" });
      req.onsuccess = () => { this.db = req.result; resolve(); };
      req.onerror = () => reject(req.error);
    });
  },
  tx(mode) { return this.db.transaction("images", mode).objectStore("images"); },
  run(mode, fn) {
    return new Promise((resolve, reject) => {
      const req = fn(this.tx(mode));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  all() { return this.run("readonly", (s) => s.getAll()).then((r) => r || []); },
  put(rec) { return this.run("readwrite", (s) => s.put(rec)); },
  remove(id) { return this.run("readwrite", (s) => s.delete(id)); },
};

/* =========================================================
   Puzzle catalogue
   ========================================================= */
let customImages = [];          // [{id, blob, name, created}]
const urlCache = new Map();     // id -> object URL

function settingsFor(id) { return Store.get("settings", {})[id] || {}; }
function saveSettings(id, patch) {
  const all = Store.get("settings", {});
  all[id] = { ...(all[id] || {}), ...patch };
  Store.set("settings", all);
}
function defaults() { return Store.get("defaults", { rows: 4, cols: 4 }); }

function allPuzzles() {
  const d = defaults();
  const builtins = BUILTIN.map((b) => ({ ...b, custom: false }));
  const customs = customImages
    .slice()
    .sort((a, b) => a.created - b.created)
    .map((c) => {
      if (!urlCache.has(c.id)) urlCache.set(c.id, URL.createObjectURL(c.blob));
      return { id: c.id, src: urlCache.get(c.id), title: c.name, custom: true };
    });
  return [...builtins, ...customs].map((p) => {
    const s = settingsFor(p.id);
    return {
      ...p,
      title: s.title || p.title,
      rows: clamp(s.rows || d.rows, MIN_CUT, MAX_CUT),
      cols: clamp(s.cols || d.cols, MIN_CUT, MAX_CUT),
      // Templates stay hidden until the admin shows them; admin uploads show right away
      hidden: s.hidden ?? !p.custom,
      // player helpers the admin can switch off per puzzle (on by default)
      peek: s.peek ?? true,
      guide: s.guide ?? true,
    };
  });
}

async function loadCustom() {
  try { customImages = await DB.all(); }
  catch (err) { console.error(err); customImages = []; }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load " + src));
    img.src = src;
  });
}

/* Downscale an uploaded file so storage stays small and pieces stay sharp */
async function prepareImage(file, maxSide = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.9));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* =========================================================
   Full screen
   ========================================================= */
const root = document.documentElement;
const fsSupported = !!(root.requestFullscreen || root.webkitRequestFullscreen);
const fsActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

function enterFullscreen() {
  if (!fsSupported || fsActive()) return;
  try {
    const p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: "hide" });
    if (p && p.catch) p.catch(() => {});
  } catch { /* ignored */ }
}
function exitFullscreen() {
  if (!fsActive()) return;
  (document.exitFullscreen || document.webkitExitFullscreen).call(document);
}
function syncFsButtons() {
  document.querySelectorAll(".fs-btn").forEach((b) => {
    b.classList.toggle("hidden", !fsSupported);
    b.querySelector("use").setAttribute("href", fsActive() ? "#i-fs-exit" : "#i-fs");
    b.title = fsActive() ? "Exit full screen" : "Full screen";
    const lbl = b.querySelector(".lbl");
    if (lbl) lbl.textContent = fsActive() ? "Exit full screen" : "Full screen";
  });
}
document.querySelectorAll(".fs-btn").forEach((b) =>
  b.addEventListener("click", () => (fsActive() ? exitFullscreen() : enterFullscreen())));
["fullscreenchange", "webkitfullscreenchange"].forEach((ev) =>
  document.addEventListener(ev, () => { syncFsButtons(); scheduleLayout(); }));
syncFsButtons();

/* =========================================================
   Views / navigation
   ========================================================= */
let playView = "gallery";

function showView(name) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $("#view-" + name).classList.add("active");
  document.body.classList.toggle("in-game", name === "game");
  const tab = name === "admin" ? "admin" : "play";
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === tab));
  if (name === "gallery" || name === "game") playView = name;
  if (name === "game") scheduleLayout();
}

document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => {
    if (tab.dataset.view === "admin") { showView("admin"); renderAdmin(); }
    else { showView("gallery"); renderGallery(); }
  })
);

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* =========================================================
   Gallery
   ========================================================= */
function renderGallery() {
  const list = allPuzzles().filter((p) => !p.hidden);
  const g = $("#gallery");
  g.innerHTML = "";
  $("#gallery-empty").classList.toggle("hidden", list.length > 0);

  list.forEach((p) => {
    const card = document.createElement("button");
    card.className = "puzzle-card";
    card.innerHTML = `
      <div class="thumb"></div>
      <div class="meta">
        <div class="name"></div>
        <div class="sub">${p.rows} × ${p.cols} · ${p.rows * p.cols} pieces</div>
      </div>`;
    const thumb = card.querySelector(".thumb");
    thumb.style.backgroundImage = `url("${p.src}")`;
    thumb.style.setProperty("--cw", `calc(100% / ${p.cols})`);
    thumb.style.setProperty("--ch", `calc(100% / ${p.rows})`);
    card.querySelector(".name").textContent = p.title;
    card.addEventListener("click", () => startGame(p));
    g.appendChild(card);
  });
}

/* =========================================================
   Jigsaw geometry
   ---------------------------------------------------------
   Every inner edge gets a random knob: +1 sticks out, -1 goes in.
   The tab outline below is in units of the knob size S:
   u = along the edge (0.5 = middle), v = outward from the piece.
   It is mirror-symmetric, so neighbouring pieces fit exactly.
   ========================================================= */
const TAB_START = [0.35, 0];
const TAB_CURVES = [
  [0.42, 0.00, 0.45, 0.05, 0.41, 0.11],
  [0.35, 0.20, 0.40, 0.29, 0.50, 0.29],
  [0.60, 0.29, 0.65, 0.20, 0.59, 0.11],
  [0.55, 0.05, 0.58, 0.00, 0.65, 0.00],
];
const KNOB = 0.29;   // how far a knob reaches, as a share of S

function makeEdges() {
  const { rows, cols } = game;
  const flip = () => (Math.random() < 0.5 ? 1 : -1);
  // h[r][c]: bottom edge of piece (r,c)   v[r][c]: right edge of piece (r,c)
  game.h = Array.from({ length: rows - 1 }, () => Array.from({ length: cols }, flip));
  game.v = Array.from({ length: rows }, () => Array.from({ length: cols - 1 }, flip));
}

function edgesOf(i) {
  const { rows, cols, h, v } = game;
  const r = Math.floor(i / cols), c = i % cols;
  return [
    r > 0 ? -h[r - 1][c] : 0,          // top
    c < cols - 1 ? v[r][c] : 0,        // right
    r < rows - 1 ? h[r][c] : 0,        // bottom
    c > 0 ? -v[r][c - 1] : 0,          // left
  ];
}

/* Outline of piece i, in the piece canvas' own CSS-pixel space */
function piecePath(i) {
  const { cw, ch, pad } = game;
  const S = Math.min(cw, ch);
  const tabs = edgesOf(i);
  const corners = [[pad, pad], [pad + cw, pad], [pad + cw, pad + ch], [pad, pad + ch]];
  const normals = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const path = new Path2D();
  path.moveTo(pad, pad);

  for (let k = 0; k < 4; k++) {
    const A = corners[k], B = corners[(k + 1) % 4];
    const L = k % 2 ? ch : cw;
    const d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    const n = normals[k];
    const t = tabs[k];
    if (t) {
      const pt = (u, w) => {
        const x = L / 2 + (u - 0.5) * S;
        const y = w * S * t;
        return [A[0] + d[0] * x + n[0] * y, A[1] + d[1] * x + n[1] * y];
      };
      path.lineTo(...pt(...TAB_START));
      for (const s of TAB_CURVES) path.bezierCurveTo(...pt(s[0], s[1]), ...pt(s[2], s[3]), ...pt(s[4], s[5]));
    }
    path.lineTo(B[0], B[1]);
  }
  path.closePath();
  return path;
}

function renderPiece(i) {
  const cv = game.pieces[i];
  const { cw, ch, pad, bw, bh, cols } = game;
  const pw = cw + 2 * pad, ph = ch + 2 * pad;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(pw * dpr);
  cv.height = Math.round(ph * dpr);

  const path = piecePath(i);
  game.paths[i] = path;

  const r = Math.floor(i / cols), c = i % cols;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.clip(path);
  ctx.drawImage(game.img, pad - c * cw, pad - r * ch, bw, bh);
  // bevel: dark rim + light highlight on the top-left
  ctx.lineWidth = Math.max(2, S_LINE(cw, ch));
  ctx.strokeStyle = "rgba(0,0,0,.45)";
  ctx.stroke(path);
  ctx.translate(1, 1);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "rgba(255,240,210,.45)";
  ctx.stroke(path);
  ctx.restore();
}
const S_LINE = (cw, ch) => Math.min(cw, ch) / 40;

/* Pointer hit-test that follows the real piece outline, not its box */
const hitCtx = document.createElement("canvas").getContext("2d");
function pieceAt(x, y) {
  if (!game.pieces.length) return null;
  const full = game.cw + 2 * game.pad;
  for (const el of document.elementsFromPoint(x, y)) {
    if (!el.classList || !el.classList.contains("piece") || el.classList.contains("ghost")) continue;
    const r = el.getBoundingClientRect();
    const s = r.width / full;
    if (hitCtx.isPointInPath(game.paths[+el.dataset.index], (x - r.left) / s, (y - r.top) / s)) return el;
  }
  return null;
}

/* =========================================================
   Game
   ========================================================= */
const board = $("#board");
const tray = $("#tray");
const area = $(".game-area");
const trayWrap = $(".tray-wrap");
const peek = $("#peek");

const game = {
  puzzle: null, img: null,
  rows: 0, cols: 0,
  cw: 0, ch: 0, bw: 0, bh: 0, pad: 0, trayScale: 1,
  h: [], v: [],
  pieces: [],      // index -> canvas (index = correct cell)
  paths: [],       // index -> Path2D outline
  cells: [],       // cell index -> piece index | null
  hl: null,        // drop highlight element
  moves: 0, start: 0, timer: null, done: false,
};

async function startGame(p) {
  if (isTouch) enterFullscreen();   // must run inside the tap
  let img;
  try { img = await loadImage(p.src); }
  catch { toast("Could not load this image."); return; }

  Object.assign(game, { puzzle: p, img, rows: p.rows, cols: p.cols, cw: 0 });
  makeEdges();

  $("#game-title").textContent = p.title;
  board.style.setProperty("--img", `url("${p.src}")`);
  peek.style.backgroundImage = `url("${p.src}")`;

  // Only offer the helpers the admin allowed for this puzzle; guide always starts off
  $("#btn-preview").classList.toggle("hidden", !p.peek);
  guideBtn.classList.toggle("hidden", !p.guide);
  guideBtn.setAttribute("aria-pressed", "false");
  board.classList.remove("guide");
  showPeek(false);

  buildPieces();
  showView("game");
  resetGame();
}

function buildPieces() {
  const n = game.rows * game.cols;
  board.innerHTML = "";
  tray.innerHTML = "";
  game.pieces = [];
  game.paths = [];
  game.cells = new Array(n).fill(null);

  game.hl = document.createElement("div");
  game.hl.className = "hl-cell";
  board.appendChild(game.hl);

  for (let i = 0; i < n; i++) {
    const cv = document.createElement("canvas");
    cv.className = "piece";
    cv.dataset.index = i;
    game.pieces.push(cv);
  }
}

function resetGame() {
  game.cells.fill(null);
  game.done = false;
  board.classList.remove("done");
  const order = game.pieces.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.forEach((i) => toTray(i));
  tray.scrollTo(0, 0);

  game.moves = 0;
  game.start = Date.now();
  clearInterval(game.timer);
  game.timer = setInterval(updateStats, 1000);
  layoutGame();
  updateStats();
}

/* Sizes everything to the screen: board + tray side by side on wide screens,
   tray under the board on tall (portrait) screens. */
function layoutGame() {
  if (!game.puzzle || !document.body.classList.contains("in-game")) return;

  const W = area.clientWidth, H = area.clientHeight, gap = 12;
  const side = W > H * 1.05;
  area.classList.toggle("side", side);
  area.classList.toggle("bottom", !side);

  let boxW, boxH;
  if (side) {
    const tw = clamp(W * 0.28, 140, 380);
    trayWrap.style.width = tw + "px";
    trayWrap.style.height = "";
    boxW = W - tw - gap; boxH = H;
  } else {
    // tray gets whatever height the board can't use
    const aspect0 = game.img.naturalWidth / game.img.naturalHeight;
    const boardNeed = Math.min(W, (H - 110 - gap) * aspect0) / aspect0;
    const th = Math.max(clamp(H * 0.26, 110, 300), H - gap - boardNeed - 4);
    trayWrap.style.height = th + "px";
    trayWrap.style.width = "";
    boxW = W; boxH = H - th - gap;
  }
  boxW -= 4; boxH -= 4; // board outline

  const aspect = game.img.naturalWidth / game.img.naturalHeight;
  const fitW = Math.min(boxW, boxH * aspect);
  const cw = Math.max(12, Math.floor(fitW / game.cols));
  const ch = Math.max(12, Math.floor(fitW / aspect / game.rows));
  const changed = cw !== game.cw || ch !== game.ch;

  game.cw = cw; game.ch = ch;
  game.bw = cw * game.cols; game.bh = ch * game.rows;
  game.pad = Math.ceil(Math.min(cw, ch) * (KNOB + 0.03)) + 2;

  board.style.width = peek.style.width = game.bw + "px";
  board.style.height = peek.style.height = game.bh + "px";
  board.style.setProperty("--cw", cw + "px");
  board.style.setProperty("--ch", ch + "px");
  game.hl.style.width = cw + "px";
  game.hl.style.height = ch + "px";

  // Pieces in the tray are shown smaller so several fit
  const pw = cw + 2 * game.pad, ph = ch + 2 * game.pad;
  const head = trayWrap.querySelector(".tray-head").offsetHeight;
  if (side) {
    game.trayScale = Math.min(1, (trayWrap.clientWidth - 24) / (2 * pw));
  } else {
    const avail = trayWrap.clientHeight - head - 22;
    const trayRows = avail / ph >= 1.3 ? 2 : 1;   // tall tray: two rows of pieces
    game.trayScale = Math.min(1, avail / (trayRows * ph) * 0.97);
  }
  game.trayScale = Math.max(0.3, game.trayScale);

  if (changed) game.pieces.forEach((_, i) => renderPiece(i));
  game.pieces.forEach((_, i) => positionPiece(i));
}

let layoutQueued = false;
function scheduleLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => { layoutQueued = false; layoutGame(); });
}
window.addEventListener("resize", scheduleLayout);
window.addEventListener("orientationchange", () => setTimeout(scheduleLayout, 250));

function positionPiece(i) {
  const el = game.pieces[i];
  const { cw, ch, pad, cols } = game;
  const pw = cw + 2 * pad, ph = ch + 2 * pad;
  const cell = game.cells.indexOf(i);
  if (cell >= 0) {
    el.style.left = (cell % cols) * cw - pad + "px";
    el.style.top = Math.floor(cell / cols) * ch - pad + "px";
    el.style.width = pw + "px";
    el.style.height = ph + "px";
    el.style.margin = "";
  } else {
    const s = game.trayScale;
    el.style.left = el.style.top = "";
    el.style.width = pw * s + "px";
    el.style.height = ph * s + "px";
    el.style.margin = -pad * s * 0.35 + "px"; // let knobs tuck in a little
  }
}

function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function updateStats() {
  const total = game.pieces.length;
  const placed = game.cells.filter((c) => c !== null).length;
  if (!game.done) $("#stat-time").textContent = formatTime(Date.now() - game.start);
  $("#stat-moves").textContent = game.moves;
  $("#stat-placed").textContent = `${placed}/${total}`;
  $("#tray-count").textContent = total - placed;
}

/* ---------- Moving pieces ---------- */
function placeInCell(pieceIdx, cellIdx) {
  game.cells[cellIdx] = pieceIdx;
  board.appendChild(game.pieces[pieceIdx]);
  positionPiece(pieceIdx);
}
function toTray(pieceIdx, before = null) {
  const cell = game.cells.indexOf(pieceIdx);
  if (cell >= 0) game.cells[cell] = null;
  tray.insertBefore(game.pieces[pieceIdx], before);
  if (game.cw) positionPiece(pieceIdx);
}
const cellOf = (pieceIdx) => game.cells.indexOf(pieceIdx);

function dropOnCell(pieceIdx, target) {
  const from = cellOf(pieceIdx);
  if (from === target) return false;
  const occupant = game.cells[target];
  const piece = game.pieces[pieceIdx];
  if (from >= 0) game.cells[from] = null;

  if (occupant !== null) {
    // Swap: the piece already there goes where the dragged piece came from
    game.cells[target] = null;
    if (from >= 0) placeInCell(occupant, from);
    else toTray(occupant, piece);
  }
  placeInCell(pieceIdx, target);
  return true;
}

function dropOnTray(pieceIdx) {
  if (cellOf(pieceIdx) < 0) return false;
  toTray(pieceIdx);
  return true;
}

function afterMove() {
  game.moves++;
  game.pieces.forEach((p) => p.classList.remove("ok", "bad"));
  updateStats();
  if (game.cells.every((p, i) => p === i)) win();
}

/* ---------- Drag & drop (mouse, pen and touch via pointer events) ---------- */
let drag = null;

function inRect(x, y, r) { return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }

/* Target is chosen by where the body of the dragged piece is, not the finger,
   so the piece lands where it looks like it will. */
function dropTarget(x, y) {
  const { cw, ch, pad, cols, rows } = game;
  const bx = x - drag.offX + pad + cw / 2;
  const by = y - drag.offY + pad + ch / 2;
  const br = board.getBoundingClientRect();
  if (inRect(bx, by, br)) {
    const c = clamp(Math.floor((bx - br.left) / cw), 0, cols - 1);
    const r = clamp(Math.floor((by - br.top) / ch), 0, rows - 1);
    return { type: "cell", index: r * cols + c };
  }
  if (inRect(x, y, trayWrap.getBoundingClientRect())) return { type: "tray" };
  return null;
}

function highlight(t) {
  tray.classList.toggle("over", t?.type === "tray");
  if (t?.type === "cell") {
    game.hl.style.display = "block";
    game.hl.style.left = (t.index % game.cols) * game.cw + "px";
    game.hl.style.top = Math.floor(t.index / game.cols) * game.ch + "px";
  } else {
    game.hl.style.display = "none";
  }
}

document.addEventListener("pointerdown", (e) => {
  if (!document.body.classList.contains("in-game") || game.done || drag) return; // one piece at a time
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const piece = pieceAt(e.clientX, e.clientY);
  if (!piece) return;
  if (e.pointerType === "mouse") e.preventDefault();
  const r = piece.getBoundingClientRect();
  const s = r.width / (game.cw + 2 * game.pad);   // tray pieces are scaled down
  drag = {
    piece,
    index: +piece.dataset.index,
    offX: (e.clientX - r.left) / s,
    offY: (e.clientY - r.top) / s,
    startX: e.clientX, startY: e.clientY,
    pointerId: e.pointerId,
    ghost: null,
  };
});

document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
    const src = drag.piece;
    const g = document.createElement("canvas");
    g.width = src.width; g.height = src.height;
    g.getContext("2d").drawImage(src, 0, 0);
    g.className = "piece ghost";
    g.style.width = game.cw + 2 * game.pad + "px";
    g.style.height = game.ch + 2 * game.pad + "px";
    g.style.setProperty("--ox", drag.offX + "px");
    g.style.setProperty("--oy", drag.offY + "px");
    document.body.appendChild(g);
    drag.ghost = g;
    src.classList.add("dragging-src");
    src.classList.remove("ok", "bad");
  }
  e.preventDefault();
  drag.ghost.style.left = e.clientX - drag.offX + "px";
  drag.ghost.style.top = e.clientY - drag.offY + "px";
  highlight(dropTarget(e.clientX, e.clientY));
}, { passive: false });

function endDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  let target = null;
  if (d.ghost && !cancelled) target = dropTarget(e.clientX, e.clientY);
  drag = null;
  highlight(null);
  d.piece.classList.remove("dragging-src");
  if (!d.ghost) return;
  document.querySelectorAll(".piece.ghost").forEach((g) => g.remove());

  let moved = false;
  if (target?.type === "cell") moved = dropOnCell(d.index, target.index);
  else if (target?.type === "tray") moved = dropOnTray(d.index);
  if (moved) afterMove();
}
document.addEventListener("pointerup", (e) => endDrag(e, false));
document.addEventListener("pointercancel", (e) => endDrag(e, true));
// stop iOS from starting a page scroll / long-press menu while dragging
document.addEventListener("touchmove", (e) => { if (drag?.ghost) e.preventDefault(); }, { passive: false });
document.addEventListener("contextmenu", (e) => { if (e.target.classList?.contains("piece")) e.preventDefault(); });

/* Double-click (or double-tap) a tray piece to drop it into the first empty spot */
tray.addEventListener("dblclick", (e) => {
  const piece = pieceAt(e.clientX, e.clientY);
  if (!piece || game.done || cellOf(+piece.dataset.index) >= 0) return;
  const empty = game.cells.indexOf(null);
  if (empty >= 0 && dropOnCell(+piece.dataset.index, empty)) afterMove();
});

/* ---------- Controls ---------- */
$("#btn-check").addEventListener("click", () => {
  const placed = game.cells.filter((c) => c !== null).length;
  if (!placed) { toast("Drag some pieces onto the board first."); return; }
  let correct = 0;
  game.cells.forEach((pIdx, cIdx) => {
    if (pIdx === null) return;
    const ok = pIdx === cIdx;
    if (ok) correct++;
    const p = game.pieces[pIdx];
    p.classList.remove("ok", "bad");
    void p.offsetWidth; // restart animation
    p.classList.add(ok ? "ok" : "bad");
  });
  const wrong = placed - correct;
  const left = game.pieces.length - placed;
  let msg = `${correct} correct`;
  if (wrong) msg += `, ${wrong} in the wrong spot`;
  if (left) msg += `, ${left} still in the tray`;
  toast(wrong === 0 && left === 0 ? "Perfect!" : msg + ".");
  setTimeout(() => game.pieces.forEach((p) => p.classList.remove("ok", "bad")), 2500);
});

$("#btn-shuffle").addEventListener("click", () => {
  if (game.moves && !game.done && !confirm("Restart this puzzle? Your progress will be lost.")) return;
  makeEdges();
  game.cw = 0; // force new shapes to be drawn
  resetGame();
});

$("#btn-back").addEventListener("click", () => {
  clearInterval(game.timer);
  showView("gallery");
  renderGallery();
});

const guideBtn = $("#btn-guide");
guideBtn.addEventListener("click", () => {
  const on = guideBtn.getAttribute("aria-pressed") !== "true";
  guideBtn.setAttribute("aria-pressed", on);
  board.classList.toggle("guide", on);
});

const peekBtn = $("#btn-preview");
const showPeek = (on) => peek.classList.toggle("hidden", !on);
peekBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); showPeek(true); });
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => peekBtn.addEventListener(ev, () => showPeek(false)));
peekBtn.addEventListener("contextmenu", (e) => e.preventDefault());

/* ---------- Win ---------- */
function win() {
  game.done = true;
  clearInterval(game.timer);
  const ms = Date.now() - game.start;
  updateStats();
  $("#stat-time").textContent = formatTime(ms);
  board.classList.add("done");

  const key = `${game.puzzle.id}:${game.rows}x${game.cols}`;
  const best = Store.get("best", {});
  const isBest = !best[key] || ms < best[key];
  if (isBest) { best[key] = ms; Store.set("best", best); }

  $("#win-text").textContent =
    `${game.rows * game.cols} pieces in ${formatTime(ms)} with ${game.moves} moves.` +
    (isBest ? " New best time!" : ` Best: ${formatTime(best[key])}.`);
  setTimeout(() => $("#win").classList.remove("hidden"), 700);
}
$("#win-again").addEventListener("click", () => {
  $("#win").classList.add("hidden");
  makeEdges(); game.cw = 0;
  resetGame();
});
$("#win-gallery").addEventListener("click", () => {
  $("#win").classList.add("hidden");
  showView("gallery");
  renderGallery();
});

/* =========================================================
   Admin
   ========================================================= */
const isUnlocked = () => sessionStorage.getItem("pm.unlocked") === "1";

function renderAdminGate() {
  $("#admin-lock").classList.toggle("hidden", isUnlocked());
  $("#admin-panel").classList.toggle("hidden", !isUnlocked());
}

$("#lock-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const pin = $("#lock-pin").value;
  if (pin === Store.get("pin", DEFAULT_PIN)) {
    sessionStorage.setItem("pm.unlocked", "1");
    $("#lock-pin").value = "";
    $("#lock-error").classList.add("hidden");
    renderAdmin();
  } else {
    $("#lock-error").classList.remove("hidden");
  }
});

$("#btn-lock").addEventListener("click", () => {
  sessionStorage.removeItem("pm.unlocked");
  renderAdmin();
});

$("#pin-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#new-pin").value.trim();
  if (v.length < 3) return;
  Store.set("pin", v);
  $("#new-pin").value = "";
  toast("PIN updated.");
});

/* ---------- Pieces picker (admin only) ---------- */
const CUT_PRESETS = [
  [2, 2], [2, 3], [3, 3], [3, 4], [4, 4], [4, 5], [5, 5], [5, 6],
  [6, 6], [6, 8], [7, 7], [8, 8], [9, 9], [10, 10], [12, 12], [15, 15],
];

/* Returns an element: a "Pieces" dropdown plus rows/cols boxes for a custom cut.
   onChange(rows, cols) fires whenever the admin picks a new cut. */
function createCutPicker(rows, cols, onChange) {
  const wrap = document.createElement("span");
  wrap.className = "cut-picker";
  wrap.innerHTML = `
    <select class="cut-select" aria-label="Number of pieces"></select>
    <span class="cut-custom">
      <input type="number" class="rows" min="${MIN_CUT}" max="${MAX_CUT}" aria-label="Rows" />
      <span>×</span>
      <input type="number" class="cols" min="${MIN_CUT}" max="${MAX_CUT}" aria-label="Columns" />
    </span>`;
  const sel = wrap.querySelector("select");
  const custom = wrap.querySelector(".cut-custom");
  const rIn = wrap.querySelector(".rows");
  const cIn = wrap.querySelector(".cols");

  CUT_PRESETS.forEach(([r, c]) => sel.add(new Option(`${r * c} pieces (${r} × ${c})`, `${r}x${c}`)));
  sel.add(new Option("Custom…", "custom"));

  const sync = (r, c) => {
    rIn.value = r; cIn.value = c;
    const key = `${r}x${c}`;
    const preset = CUT_PRESETS.some(([pr, pc]) => `${pr}x${pc}` === key);
    if (!preset && sel.value !== "custom") {
      // show odd cuts like 3×7 as a custom entry
      sel.value = "custom";
    } else if (preset && sel.value !== "custom") {
      sel.value = key;
    }
    custom.classList.toggle("hidden", sel.value !== "custom");
    custom.title = `${r * c} pieces`;
  };

  sel.addEventListener("change", () => {
    if (sel.value === "custom") {
      custom.classList.remove("hidden");
      rIn.focus();
      return;
    }
    const [r, c] = sel.value.split("x").map(Number);
    sync(r, c);
    onChange(r, c);
  });
  const fromInputs = () => {
    const r = clamp(parseInt(rIn.value) || MIN_CUT, MIN_CUT, MAX_CUT);
    const c = clamp(parseInt(cIn.value) || MIN_CUT, MIN_CUT, MAX_CUT);
    sync(r, c);
    onChange(r, c);
  };
  rIn.addEventListener("change", fromInputs);
  cIn.addEventListener("change", fromInputs);

  sync(rows, cols);
  return wrap;
}

function renderAdmin() {
  renderAdminGate();
  if (!isUnlocked()) return;

  const d = defaults();
  const defSlot = $("#def-cut");
  defSlot.innerHTML = "";
  defSlot.appendChild(createCutPicker(d.rows, d.cols, (r, c) => Store.set("defaults", { rows: r, cols: c })));

  const list = $("#admin-list");
  list.innerHTML = "";
  allPuzzles().forEach((p) => {
    const item = document.createElement("div");
    item.className = "admin-item" + (p.hidden ? " off" : "");
    item.innerHTML = `
      <div class="thumb"></div>
      <div>
        <input class="title-in" type="text" />
        <div class="kind">${p.custom ? "Uploaded" : "Template"} · <span class="${p.hidden ? "st-off" : "st-on"}">${p.hidden ? "Hidden from players" : "Visible to players"}</span></div>
        <div class="helps">
          <span>Player help:</span>
          <label class="switch"><input type="checkbox" class="opt-peek" /><i></i>Peek</label>
          <label class="switch"><input type="checkbox" class="opt-guide" /><i></i>Guide</label>
        </div>
      </div>
      <div class="cut"><span>Pieces</span></div>
      <div class="acts">
        <button class="btn ghost play">Play</button>
        <button class="btn ${p.hidden ? "primary" : "ghost"} vis">${p.hidden ? "Show to players" : "Hide"}</button>
        ${p.custom ? '<button class="btn ghost danger del">Delete</button>' : ""}
      </div>`;
    item.querySelector(".thumb").style.backgroundImage = `url("${p.src}")`;

    const title = item.querySelector(".title-in");
    const optPeek = item.querySelector(".opt-peek");
    const optGuide = item.querySelector(".opt-guide");
    optPeek.checked = p.peek;
    optGuide.checked = p.guide;
    optPeek.addEventListener("change", () => {
      saveSettings(p.id, { peek: optPeek.checked });
      toast(`Peek ${optPeek.checked ? "on" : "off"} for "${title.value}".`);
    });
    optGuide.addEventListener("change", () => {
      saveSettings(p.id, { guide: optGuide.checked });
      toast(`Guide ${optGuide.checked ? "on" : "off"} for "${title.value}".`);
    });

    title.value = p.title;
    title.addEventListener("change", () => saveSettings(p.id, { title: title.value.trim() || p.title }));

    item.querySelector(".cut").appendChild(
      createCutPicker(p.rows, p.cols, (r, c) => {
        saveSettings(p.id, { rows: r, cols: c });
        toast(`"${title.value}" will be cut into ${r * c} pieces.`);
      })
    );

    item.querySelector(".play").addEventListener("click", () => {
      startGame(allPuzzles().find((x) => x.id === p.id));
    });
    item.querySelector(".vis").addEventListener("click", () => {
      saveSettings(p.id, { hidden: !p.hidden });
      renderAdmin();
    });
    item.querySelector(".del")?.addEventListener("click", async () => {
      if (!confirm(`Delete "${p.title}"? This cannot be undone.`)) return;
      await DB.remove(p.id);
      const all = Store.get("settings", {});
      delete all[p.id];
      Store.set("settings", all);
      if (urlCache.has(p.id)) { URL.revokeObjectURL(urlCache.get(p.id)); urlCache.delete(p.id); }
      await loadCustom();
      renderAdmin();
      toast("Deleted.");
    });

    list.appendChild(item);
  });
}

$("#btn-apply-all").addEventListener("click", () => {
  const { rows, cols } = defaults();
  if (!confirm(`Cut every puzzle (built-in and uploaded) into ${rows * cols} pieces (${rows} × ${cols})?`)) return;
  allPuzzles().forEach((p) => saveSettings(p.id, { rows, cols }));
  renderAdmin();
  toast(`All puzzles now use ${rows * cols} pieces.`);
});

async function addFiles(files) {
  const images = [...files].filter((f) => f.type.startsWith("image/"));
  if (!images.length) { toast("Please choose image files."); return; }
  if (!DB.db) { toast("This browser can't store images."); return; }
  const d = defaults();
  let added = 0;
  for (const file of images) {
    try {
      const blob = await prepareImage(file);
      const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const name = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "My puzzle";
      await DB.put({ id, blob, name, created: Date.now() });
      saveSettings(id, { rows: d.rows, cols: d.cols });
      added++;
    } catch (err) {
      console.error(err);
      toast("Could not add " + file.name);
    }
  }
  await loadCustom();
  renderAdmin();
  if (added) toast(`Added ${added} image${added > 1 ? "s" : ""}.`);
}

$("#file-input").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });

const dz = $("#dropzone");
["dragenter", "dragover"].forEach((ev) =>
  dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("over"); })
);
["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, () => dz.classList.remove("over")));
dz.addEventListener("drop", (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });

/* =========================================================
   Boot
   ========================================================= */
(async function init() {
  try { await DB.open(); await loadCustom(); }
  catch (err) { console.warn("IndexedDB unavailable; uploads disabled.", err); }
  renderGallery();
})();
