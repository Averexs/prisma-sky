'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const store = require('./store');
const calendar = require('./calendar');
const ha = require('./homeassistant');
const weather = require('./weather');
const recipes = require('./recipes');

let sharp = null;
try { sharp = require('sharp'); } catch (e) { console.warn('[photos] sharp not available, photos will not be resized'); }

store.load();
if (recipes.migrate(store.get())) store.saveNow();

// Windows install: port, admin password and keep-awake come from the admin console (server/windows.js)
const win = process.env.PRISMA_PLATFORM === 'windows' ? require('./windows') : null;
const winCfg = win ? win.load() : {};
let PORT = parseInt(process.env.PORT || winCfg.port || '8080', 10);
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || winCfg.password || '';
const PUBLIC = path.join(__dirname, '..', 'public');
const VERSION = require('../package.json').version;

// Session secret persists in the data dir so logins survive restarts.
const secretFile = path.join(store.DATA_DIR, '.session-secret');
let SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
  if (fs.existsSync(secretFile)) SECRET = fs.readFileSync(secretFile, 'utf8').trim();
  else { SECRET = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(secretFile, SECRET); }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '20mb' }));

// ---------- helpers ----------
const db = () => store.get();
const uid = store.uid;
const ymd = calendar.ymd;
const parseYmd = calendar.parseYmd;

function sign(v) { return crypto.createHmac('sha256', SECRET).update(String(v)).digest('hex'); }
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isAdmin(req) {
  if (!ADMIN_PASSWORD) return true;
  const c = parseCookies(req).ps_admin;
  if (!c) return false;
  const [exp, sig] = c.split('.');
  return sig && sig === sign(exp) && Number(exp) > Date.now();
}
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.status(401).json({ error: 'Not logged in' });
}
function bad(res, msg, code) { res.status(code || 400).json({ error: msg }); }
function pick(obj, keys) { const o = {}; keys.forEach(k => { if (obj[k] !== undefined) o[k] = obj[k]; }); return o; }
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function checkPin(pin) {
  const p = db().settings.parentPin;
  return !p || String(pin || '') === String(p);
}

function publicState() {
  const d = db();
  const s = JSON.parse(JSON.stringify(d.settings));
  s.hasPin = !!s.parentPin;
  delete s.parentPin;
  return {
    version: d.version,
    serverTime: Date.now(),
    settings: s,
    members: d.members,
    chores: d.chores,
    choreDone: d.choreDone,
    rewards: d.rewards,
    redemptions: d.redemptions.slice(-50),
    lists: d.lists,
    countdowns: d.countdowns,
    notes: d.notes,
    photos: d.photos.map(p => ({ id: p.id, url: '/photos/' + p.file, thumb: '/photos/thumbs/' + thumbName(p.file), caption: p.caption || '', w: p.w, h: p.h })),
    meals: d.meals,
    recipes: d.recipes.map(recipes.summary),
    ha: ha.publicInfo()
  };
}

// ---------- static ----------
// Small versions of photos for the Photos grid (keeps old iPads from running
// out of memory). Made at upload; for older photos, made on first request.
const THUMB_DIR = path.join(store.PHOTO_DIR, 'thumbs');
fs.mkdirSync(THUMB_DIR, { recursive: true });
function thumbName(file) { return String(file).replace(/\.[a-z0-9]+$/i, '') + '.jpg'; }
async function makeThumb(file) {
  if (!sharp) return null;
  const out = path.join(THUMB_DIR, thumbName(file));
  if (fs.existsSync(out)) return out;
  await sharp(path.join(store.PHOTO_DIR, file)).rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true }).toFile(out);
  return out;
}
app.get('/photos/thumbs/:name', async (req, res) => {
  const name = path.basename(req.params.name);
  const p = db().photos.find(x => thumbName(x.file) === name);
  if (!p) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  try {
    const t = await makeThumb(p.file);
    if (t) return res.sendFile(t);
  } catch (e) { console.warn('[photos] thumbnail failed for ' + p.file + ': ' + e.message); }
  res.sendFile(path.join(store.PHOTO_DIR, p.file)); // no sharp: fall back to the photo itself
});
app.use('/photos', express.static(path.join(store.PHOTO_DIR), { maxAge: '30d', immutable: true }));
app.use('/shared', express.static(path.join(PUBLIC, 'shared'), { maxAge: '7d' }));
app.use('/icons', express.static(path.join(PUBLIC, 'icons'), { maxAge: '7d' }));
app.use('/admin', express.static(path.join(PUBLIC, 'admin'), { index: 'index.html', maxAge: 0 }));
app.get('/manifest.json', (req, res) => {
  const s = db().settings;
  res.type('application/manifest+json').send(JSON.stringify({
    name: s.title || 'Prisma Sky', short_name: (s.title || 'Prisma Sky').slice(0, 12),
    start_url: '/', scope: '/', display: 'standalone', orientation: 'any',
    background_color: s.theme.background, theme_color: s.theme.background,
    icons: [
      { src: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' }
    ]
  }));
});
app.get('/apple-touch-icon.png', (req, res) => res.sendFile(path.join(PUBLIC, 'icons', 'apple-touch-icon.png')));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(PUBLIC, 'icons', 'favicon-32.png')));
app.use('/', express.static(path.join(PUBLIC, 'tablet'), {
  index: 'index.html', maxAge: 0,
  // Home-screen web apps on iOS cache hard; make sure updates are picked up.
  setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); }
}));

// ---------- tablet (read) ----------
app.get('/api/health', (req, res) => res.json({ ok: true, version: VERSION }));

// For the Raspberry Pi display helper (extras/raspberry-pi-kiosk): should the
// monitor be off right now? Uses the same nightly schedule as the dashboard.
// The household clock: the server's time zone (TZ in docker-compose). Screens
// follow it for sleep, so a screen whose own clock is set to another time zone
// (a Raspberry Pi left on UTC, say) still sleeps on time.
// How this server was installed: 'docker' (the image sets nothing) or 'windows' (the installer sets it)
const PLATFORM = process.env.PRISMA_PLATFORM || 'docker';
// On Windows the PC's own time zone is the household's; in Docker only an explicit TZ counts
const SERVER_TZ = process.env.TZ || (PLATFORM === 'windows' ? (Intl.DateTimeFormat().resolvedOptions().timeZone || '') : '');
function sleepNow() {
  const s = db().settings.sleep || {};
  const now = new Date(), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const inRange = (a, b) => !!(a && b) && (a <= b ? hm >= a && hm < b : hm >= a || hm < b);
  return { s, hm, asleep: !!s.enabled && inRange(s.start, s.end) };
}
app.get('/api/display', (req, res) => {
  const { s, hm, asleep } = sleepNow();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ asleep, screenOff: asleep && s.mode === 'off', wakeMinutes: Math.max(1, Math.min(60, Number(s.wakeMinutes) || 2)), sleepAt: s.start || null, wakeAt: s.end || null, time: hm, tz: SERVER_TZ });
});
app.get('/api/version', (req, res) => {
  const { hm, asleep } = sleepNow();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ version: db().version, serverTime: Date.now(), clock: { tz: SERVER_TZ, time: hm, asleep, offset: -new Date().getTimezoneOffset(), platform: PLATFORM } });
});
app.get('/api/state', (req, res) => res.json(publicState()));

app.get('/api/events', async (req, res) => {
  const from = req.query.start ? parseYmd(req.query.start) : calendar.addDays(new Date(), -7);
  const to = req.query.end ? parseYmd(req.query.end) : calendar.addDays(new Date(), 35);
  if (isNaN(from) || isNaN(to) || to - from > 400 * 86400000) return bad(res, 'Bad range');
  try { res.json({ events: await calendar.getEvents(from, to) }); }
  catch (e) { bad(res, e.message, 500); }
});

app.get('/api/weather', async (req, res) => res.json(await weather.getWeather()));

// The iPad reports which emoji version it can render, so the admin's emoji
// picker can hide or flag icons that would show as blank boxes on it.
app.post('/api/device-info', (req, res) => {
  const v = Number(req.body.emojiVersion);
  if (!v || v < 1 || v > 99) return bad(res, 'Bad emojiVersion');
  const d = db();
  const ua = String(req.body.ua || '').slice(0, 300);
  if (!d.deviceInfo || d.deviceInfo.emojiVersion !== v || d.deviceInfo.ua !== ua) {
    d.deviceInfo = { emojiVersion: v, ua, at: Date.now() };
    store.saveNow();
  }
  res.json({ ok: true });
});

app.post('/api/verify-pin', (req, res) => res.json({ ok: checkPin(req.body.pin) }));

// ---------- smart home (Home Assistant) ----------
// Tablets poll this; it answers instantly with {same:true} when nothing changed.
app.get('/api/ha/state', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(ha.snapshot(req.query.since)); });
app.post('/api/ha/act', async (req, res) => {
  const b = req.body || {};
  try { res.json(await ha.act(String(b.e || ''), String(b.action || ''), b.value, b.pin)); }
  catch (e) { res.status(e.code || 400).json({ error: e.message, pin: !!e.pin }); }
});
app.get('/api/ha/camera/:id/live', (req, res) => { ha.cameraStream(req.params.id, req, res); });
app.get('/api/ha/camera/:id', async (req, res) => {
  try {
    const w = Math.max(160, Math.min(1600, parseInt(req.query.w, 10) || 800));
    const img = await ha.cameraImage(req.params.id, w);
    res.setHeader('Content-Type', img.type); res.setHeader('Cache-Control', 'no-store'); res.end(img.buf);
  } catch (e) { res.status(e.code || 502).end(); }
});

// ---------- tablet (write) ----------
function editingAllowed(kind) {
  return (req, res, next) => {
    const te = db().settings.tabletEditing || {};
    if (te[kind] === false && !isAdmin(req)) return bad(res, 'Editing ' + kind + ' from the tablet is turned off', 403);
    next();
  };
}

// Chores
app.post('/api/chores/:id/toggle', editingAllowed('chores'), (req, res) => {
  const d = db();
  const ch = d.chores.find(c => c.id === req.params.id);
  if (!ch) return bad(res, 'Chore not found', 404);
  const date = req.body.date || ymd(new Date());
  const key = ch.id + '|' + date;
  const member = d.members.find(m => m.id === ch.memberId);
  const stars = Number(ch.stars) || 0;
  if (d.choreDone[key]) {
    delete d.choreDone[key];
    if (member) member.stars = Math.max(0, (member.stars || 0) - stars);
  } else {
    d.choreDone[key] = { at: Date.now() };
    if (member) member.stars = (member.stars || 0) + stars;
  }
  store.touch();
  res.json({ done: !!d.choreDone[key], stars: member ? member.stars : 0 });
});

app.post('/api/chores', editingAllowed('chores'), (req, res) => {
  const b = req.body || {};
  if (!b.title) return bad(res, 'Title required');
  const ch = {
    id: uid(), title: String(b.title).slice(0, 120), icon: b.icon || '', memberId: b.memberId || '',
    stars: Number(b.stars) || 0, timeOfDay: b.timeOfDay || 'anytime',
    repeat: b.repeat || { type: 'once', date: b.date || ymd(new Date()), days: [] }
  };
  db().chores.push(ch); store.touch(); res.json(ch);
});

// Rewards
app.post('/api/rewards/:id/redeem', (req, res) => {
  const d = db();
  if (!checkPin(req.body.pin) && !isAdmin(req)) return bad(res, 'Wrong PIN', 403);
  const r = d.rewards.find(x => x.id === req.params.id);
  const m = d.members.find(x => x.id === req.body.memberId);
  if (!r || !m) return bad(res, 'Not found', 404);
  if ((m.stars || 0) < (Number(r.cost) || 0)) return bad(res, m.name + " doesn't have enough stars yet");
  m.stars -= Number(r.cost) || 0;
  d.redemptions.push({ id: uid(), rewardId: r.id, rewardTitle: r.title, memberId: m.id, cost: r.cost, at: Date.now() });
  store.touch();
  res.json({ ok: true, stars: m.stars });
});

// Lists
app.post('/api/lists/:id/items', editingAllowed('lists'), (req, res) => {
  const l = db().lists.find(x => x.id === req.params.id);
  if (!l) return bad(res, 'List not found', 404);
  const text = String(req.body.text || '').trim().slice(0, 200);
  if (!text) return bad(res, 'Text required');
  const item = { id: uid(), text, done: false, memberId: req.body.memberId || '', at: Date.now() };
  l.items.push(item); store.touch(); res.json(item);
});
app.patch('/api/lists/:id/items/:itemId', editingAllowed('lists'), (req, res) => {
  const l = db().lists.find(x => x.id === req.params.id);
  const it = l && l.items.find(x => x.id === req.params.itemId);
  if (!it) return bad(res, 'Not found', 404);
  Object.assign(it, pick(req.body, ['text', 'done', 'memberId']));
  store.touch(); res.json(it);
});
app.delete('/api/lists/:id/items/:itemId', editingAllowed('lists'), (req, res) => {
  const l = db().lists.find(x => x.id === req.params.id);
  if (!l) return bad(res, 'Not found', 404);
  l.items = l.items.filter(x => x.id !== req.params.itemId);
  store.touch(); res.json({ ok: true });
});
app.post('/api/lists/:id/clear-done', editingAllowed('lists'), (req, res) => {
  const l = db().lists.find(x => x.id === req.params.id);
  if (!l) return bad(res, 'Not found', 404);
  l.items = l.items.filter(x => !x.done);
  store.touch(); res.json({ ok: true });
});

// Meals
const MEAL_KEYS = ['date', 'slot', 'title', 'notes', 'url', 'recipeId', 'memberId'];
function mealTitleFromRecipe(b) {
  if (!b.title && b.recipeId) { const r = db().recipes.find(x => x.id === b.recipeId); if (r) b.title = r.title; }
}
app.post('/api/meals', editingAllowed('meals'), (req, res) => {
  const b = req.body || {};
  mealTitleFromRecipe(b);
  if (!b.date || !b.title) return bad(res, 'Date and title required');
  const m = Object.assign({ id: uid() }, pick(b, MEAL_KEYS));
  db().meals.push(m); store.touch(); res.json(m);
});
app.put('/api/meals/:id', editingAllowed('meals'), (req, res) => {
  const m = db().meals.find(x => x.id === req.params.id);
  if (!m) return bad(res, 'Not found', 404);
  mealTitleFromRecipe(req.body);
  Object.assign(m, pick(req.body, MEAL_KEYS)); store.touch(); res.json(m);
});
app.delete('/api/meals/:id', editingAllowed('meals'), (req, res) => {
  db().meals = db().meals.filter(x => x.id !== req.params.id); store.touch(); res.json({ ok: true });
});

// Local events
const EVENT_KEYS = ['title', 'allDay', 'start', 'end', 'startDate', 'endDate', 'memberIds', 'location', 'notes', 'repeat', 'repeatUntil', 'color'];
function cleanEvent(b) {
  const e = pick(b, EVENT_KEYS);
  e.allDay = !!e.allDay;
  if (e.allDay) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.startDate || '')) throw new Error('Start date required');
    if (!e.endDate || e.endDate < e.startDate) e.endDate = e.startDate;
    delete e.start; delete e.end;
  } else {
    e.start = Number(e.start); e.end = Number(e.end);
    if (!e.start) throw new Error('Start time required');
    if (!e.end || e.end < e.start) e.end = e.start + 3600000;
    delete e.startDate; delete e.endDate;
  }
  if (!Array.isArray(e.memberIds)) e.memberIds = [];
  return e;
}
app.post('/api/events', editingAllowed('events'), (req, res) => {
  if (!req.body.title) return bad(res, 'Title required');
  try { const e = Object.assign({ id: uid() }, cleanEvent(req.body)); db().events.push(e); store.touch(); res.json(e); }
  catch (err) { bad(res, err.message); }
});
app.put('/api/events/:id', editingAllowed('events'), (req, res) => {
  const d = db(); const i = d.events.findIndex(x => x.id === req.params.id);
  if (i < 0) return bad(res, 'Not found', 404);
  try { d.events[i] = Object.assign({ id: d.events[i].id, exdates: d.events[i].exdates }, cleanEvent(req.body)); store.touch(); res.json(d.events[i]); }
  catch (err) { bad(res, err.message); }
});
app.delete('/api/events/:id', editingAllowed('events'), (req, res) => {
  const d = db();
  const ev = d.events.find(x => x.id === req.params.id);
  if (!ev) return bad(res, 'Not found', 404);
  if (req.query.occurrence && ev.repeat && ev.repeat !== 'none') {
    ev.exdates = (ev.exdates || []).concat([req.query.occurrence]);
  } else {
    d.events = d.events.filter(x => x.id !== req.params.id);
  }
  store.touch(); res.json({ ok: true });
});

// Recipes
const recipeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype))
});
function findRecipe(id) { return db().recipes.find(r => r.id === id); }
async function applyRecipeImage(r, b) {
  if (b.removeImage) { recipes.deleteImage(r.image); r.image = ''; }
  const url = b.imageUrl;
  if (url && /^https?:\/\//i.test(url) && url !== r.importedImage) {
    try {
      const local = await recipes.downloadImage(url, r.id);
      recipes.deleteImage(r.image);
      r.image = local; r.importedImage = url;
    } catch (e) { console.warn('[recipes] image download failed: ' + e.message); }
  }
}
// Add ingredient lines to a list, skipping ones already on it (not yet checked off).
function addToList(listId, lines) {
  const d = db();
  const l = d.lists.find(x => x.id === listId) || d.lists[0];
  if (!l) throw new Error('Create a list first');
  const have = new Set(l.items.filter(i => !i.done).map(i => i.text.trim().toLowerCase()));
  let added = 0;
  lines.forEach(t => {
    t = String(t).trim();
    if (!t || t.indexOf('## ') === 0 || have.has(t.toLowerCase())) return;
    have.add(t.toLowerCase());
    l.items.push({ id: uid(), text: t.slice(0, 200), done: false, at: Date.now() });
    added++;
  });
  return { added, list: l.name, listId: l.id };
}

app.get('/api/recipes/export.jsonld', (req, res) => {
  const origin = req.protocol + '://' + req.get('host');
  const list = db().recipes.filter(r => !req.query.id || r.id === req.query.id).map(r => recipes.toJsonLd(r, origin));
  const one = req.query.id && list[0];
  const name = one ? (one.name || 'recipe').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'recipe' : 'prisma-sky-recipes';
  res.setHeader('Content-Type', 'application/ld+json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="' + name + '.json"');
  res.send(JSON.stringify(one || list, null, 2));
});
app.get('/api/recipes/:id', (req, res) => {
  const r = findRecipe(req.params.id);
  if (!r) return bad(res, 'Recipe not found', 404);
  res.json(r);
});
app.post('/api/recipes/import', editingAllowed('recipes'), async (req, res) => {
  try { res.json(await recipes.importFromUrl(req.body.url)); }
  catch (e) { res.status(400).json({ error: e.message || 'Import failed', details: e.details || '', blocked: !!e.blocked }); }
});
// Page HTML sent from the user's own browser (bookmarklet) or an iOS Shortcut.
// With save:true (Shortcut) the recipe is saved straight away.
app.post('/api/recipes/import-html', editingAllowed('recipes'), async (req, res) => {
  const b = req.body || {};
  let parsed;
  try { parsed = await recipes.importFromHtml(b.html, b.url); } catch (e) { return bad(res, e.message); }
  if (!b.save) return res.json(parsed);
  const data = Object.assign({}, parsed, { imageUrl: parsed.image, image: '' });
  const r = recipes.normalize(data, { id: uid(), createdAt: Date.now() });
  await applyRecipeImage(r, data);
  db().recipes.push(r); store.touch();
  res.json({ ok: true, id: r.id, title: r.title, complete: parsed.complete,
    message: (parsed.complete ? 'Saved “' : 'Saved “') + r.title + (parsed.complete ? '” to Prisma Sky' : '” — no ingredient list was found, add it in Prisma Sky') });
});
// Copied recipe text → recipe (for review before saving).
app.post('/api/recipes/parse-text', editingAllowed('recipes'), (req, res) => {
  try { res.json(recipes.parseRecipeText(req.body && req.body.text)); } catch (e) { bad(res, e.message); }
});
// ---- Recipe files from other apps (RecipeSage JSON-LD export, etc.) ----
// Step 1: upload → preview ("Found 124 recipes, 3 you already have").
// Step 2: confirm → recipes saved at once; photos download in the background.
const recipeFileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024, files: 1 } });
const filePreviews = new Map(); // token -> { recipes, at }
const fileJobs = new Map();     // job -> { total, done, failed, finished }
function prunePreviews() { const cut = Date.now() - 30 * 60000; for (const [k, v] of filePreviews) if (v.at < cut) filePreviews.delete(k); }
app.post('/api/recipes/import-file/preview', editingAllowed('recipes'), (req, res, next) => {
  recipeFileUpload.single('file')(req, res, err => {
    if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large (60 MB max).' : 'Upload failed: ' + err.message);
    if (!req.file) return bad(res, 'Choose a file to import.');
    let list;
    try { list = recipes.parseRecipeFile(req.file.buffer.toString('utf8')); } catch (e) { return bad(res, e.message); }
    const have = new Set(db().recipes.map(recipes.dedupeKey));
    const seen = new Set();
    list.forEach(r => { const k = recipes.dedupeKey(r); r._dup = have.has(k) || seen.has(k); seen.add(k); });
    prunePreviews();
    const token = uid() + uid();
    filePreviews.set(token, { recipes: list, at: Date.now() });
    res.json({
      token, fileName: req.file.originalname,
      count: list.length,
      duplicates: list.filter(r => r._dup).length,
      withPhotos: list.filter(r => r.image).length,
      titles: list.slice(0, 200).map(r => ({ title: r.title, dup: r._dup, ingredients: r.ingredients.length, photo: !!r.image }))
    });
  });
});
app.post('/api/recipes/import-file/commit', editingAllowed('recipes'), (req, res) => {
  const pv = filePreviews.get(String(req.body.token || ''));
  if (!pv) return bad(res, 'That import has expired — please choose the file again.');
  filePreviews.delete(req.body.token);
  const includeDuplicates = !!req.body.includeDuplicates;
  const added = [], photos = [];
  for (const x of pv.recipes) {
    if (x._dup && !includeDuplicates) continue;
    const data = Object.assign({}, x); delete data.image; delete data._dup; delete data.complete;
    const r = recipes.normalize(data, { id: uid(), createdAt: Date.now() });
    db().recipes.push(r); added.push(r);
    if (x.image) photos.push({ id: r.id, src: x.image });
  }
  store.touch();
  const srcOf = {}; photos.forEach(p => { srcOf[p.id] = p.src; });
  const job = startPhotoJob(added.map(r => ({ id: r.id, src: srcOf[r.id] })));
  res.json({ imported: added.length, skipped: pv.recipes.length - added.length, photos: fileJobs.get(job).total, job });
});
// Background photo work for imported recipes: download the photo in the file,
// then, if it's small and the recipe links to its original page, get the
// full-size photo from that page instead.
function startPhotoJob(tasks) {
  tasks = tasks.filter(t => { const r = db().recipes.find(x => x.id === t.id); return r && (t.src || r.url); });
  const job = uid();
  const st = { total: tasks.length, done: 0, failed: 0, improved: 0, finished: !tasks.length };
  fileJobs.set(job, st);
  if (!tasks.length) return job;
  let i = 0, sinceTouch = 0;
  const setImage = (r, img) => { const old = r.image; r.image = img; if (old && old !== img) recipes.deleteImage(old); };
  async function worker() {
    while (i < tasks.length) {
      const t = tasks[i++];
      let r = db().recipes.find(x => x.id === t.id);
      try {
        if (t.src && r && !r.image) {
          try { const img = await recipes.imageFromFileEntry(t.src, t.id); r = db().recipes.find(x => x.id === t.id); if (r && !r.image) setImage(r, img); else recipes.deleteImage(img); }
          catch (e) { st.failed++; }
        }
        r = db().recipes.find(x => x.id === t.id);
        if (r && r.url) {
          const better = await recipes.sharperImage(r).catch(() => null);
          r = db().recipes.find(x => x.id === t.id);
          if (better && r) { setImage(r, better); st.improved++; }
          else if (better) recipes.deleteImage(better);
        }
      } catch (e) { console.warn('[recipes] photo job:', e.message); }
      st.done++;
      if (++sinceTouch >= 3) { sinceTouch = 0; store.touch(); }
    }
  }
  Promise.all([worker(), worker()]).then(() => {
    st.finished = true; store.touch();
    console.log('[recipes] photo job done: ' + st.total + ' recipes, ' + st.improved + ' sharper photos from original sites, ' + st.failed + ' failed downloads');
    setTimeout(() => fileJobs.delete(job), 3600000);
  });
  return job;
}
// Re-check every recipe that has a small (or no) photo and a link to its original page.
app.post('/api/recipes/sharpen-photos', editingAllowed('recipes'), async (req, res) => {
  const tasks = [];
  for (const r of db().recipes) {
    if (!/^https?:\/\//i.test(r.url || '')) continue;
    const size = r.image ? await recipes.storedImageSize(r.image).catch(() => null) : 0;
    if (size != null && size < 700) tasks.push({ id: r.id });
  }
  res.json({ job: startPhotoJob(tasks), count: tasks.length });
});
app.get('/api/recipes/import-file/status/:job', (req, res) => {
  const st = fileJobs.get(req.params.job);
  if (!st) return res.json({ finished: true });
  res.json(st);
});

app.post('/api/recipes', editingAllowed('recipes'), async (req, res) => {
  const b = req.body || {};
  const r = recipes.normalize(b, { id: uid(), createdAt: Date.now() });
  r.favorite = !!b.favorite;
  await applyRecipeImage(r, b);
  db().recipes.push(r); store.touch(); res.json(r);
});
app.put('/api/recipes/:id', editingAllowed('recipes'), async (req, res) => {
  const d = db(); const i = d.recipes.findIndex(x => x.id === req.params.id);
  if (i < 0) return bad(res, 'Recipe not found', 404);
  const r = recipes.normalize(req.body || {}, d.recipes[i]);
  if (req.body.favorite !== undefined) r.favorite = !!req.body.favorite;
  await applyRecipeImage(r, req.body || {});
  r.updatedAt = Date.now();
  d.recipes[i] = r;
  // keep planned meals' titles in sync
  d.meals.forEach(m => { if (m.recipeId === r.id) m.title = r.title; });
  store.touch(); res.json(r);
});
app.delete('/api/recipes/:id', editingAllowed('recipes'), (req, res) => {
  const d = db(); const r = findRecipe(req.params.id);
  if (!r) return bad(res, 'Recipe not found', 404);
  recipes.deleteImage(r.image);
  d.recipes = d.recipes.filter(x => x.id !== r.id);
  d.meals.forEach(m => { if (m.recipeId === r.id) m.recipeId = ''; });
  store.touch(); res.json({ ok: true });
});
app.post('/api/recipes/:id/photo', editingAllowed('recipes'), recipeUpload.single('photo'), async (req, res) => {
  const r = findRecipe(req.params.id);
  if (!r) return bad(res, 'Recipe not found', 404);
  if (!req.file) return bad(res, 'No image received');
  try {
    const local = await recipes.saveImageBuffer(req.file.buffer, r.id);
    recipes.deleteImage(r.image); r.image = local; r.importedImage = '';
    store.touch(); res.json(r);
  } catch (e) { bad(res, 'Could not read that image (' + e.message + ')'); }
});
app.post('/api/recipes/:id/to-list', editingAllowed('lists'), (req, res) => {
  const r = findRecipe(req.params.id);
  if (!r) return bad(res, 'Recipe not found', 404);
  const lines = Array.isArray(req.body.items) && req.body.items.length ? req.body.items : r.ingredients;
  try { const out = addToList(req.body.listId, lines); store.touch(); res.json(out); }
  catch (e) { bad(res, e.message); }
});
// Shopping list from the meal plan: every recipe planned between start and end (inclusive).
app.post('/api/meals/to-list', editingAllowed('lists'), (req, res) => {
  const d = db(), start = req.body.start, end = req.body.end;
  if (!start || !end) return bad(res, 'start and end required');
  const lines = [], used = [];
  d.meals.filter(m => m.date >= start && m.date <= end && m.recipeId).forEach(m => {
    const r = findRecipe(m.recipeId);
    if (r && used.indexOf(r.id) === -1) { used.push(r.id); r.ingredients.forEach(x => lines.push(x)); }
  });
  if (!used.length) return bad(res, 'No recipes are planned for those days yet');
  try { const out = addToList(req.body.listId, lines); store.touch(); res.json(Object.assign(out, { recipes: used.length })); }
  catch (e) { bad(res, e.message); }
});

// Notes / message board. A note is text, a drawing (doodle), or both.
const DOODLE_DIR = path.join(store.PHOTO_DIR, 'doodles');
function cleanDoodles() {
  // remove drawings whose note is gone (deleted here or in the admin console)
  let files = [];
  try { files = fs.readdirSync(DOODLE_DIR); } catch (e) { return; }
  const keep = new Set(db().notes.map(n => n.drawing && path.basename(n.drawing)).filter(Boolean));
  files.forEach(f => { if (!keep.has(f)) { try { fs.unlinkSync(path.join(DOODLE_DIR, f)); } catch (e) {} } });
}
setInterval(cleanDoodles, 60 * 60 * 1000).unref();
setTimeout(cleanDoodles, 30 * 1000).unref();
app.post('/api/notes', editingAllowed('notes'), async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 500);
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.drawing || ''));
  if (!text && !m) return bad(res, 'Write a message or draw something');
  const n = { id: uid(), text, memberId: req.body.memberId || '', color: req.body.color || '', at: Date.now() };
  if (m) {
    let buf = Buffer.from(m[1], 'base64');
    if (buf.length > 6 * 1024 * 1024 || buf.slice(1, 4).toString() !== 'PNG') return bad(res, 'That drawing couldn’t be saved');
    try {
      fs.mkdirSync(DOODLE_DIR, { recursive: true });
      // re-encode: checks it's a real image and keeps the file small
      if (sharp) buf = await sharp(buf).resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9, palette: true, colours: 64 }).toBuffer();
      const file = n.id + '.png';
      fs.writeFileSync(path.join(DOODLE_DIR, file), buf);
      n.drawing = '/photos/doodles/' + file;
    } catch (e) { return bad(res, 'That drawing couldn’t be saved'); }
  }
  db().notes.push(n); store.touch(); res.json(n);
});
app.delete('/api/notes/:id', editingAllowed('notes'), (req, res) => {
  db().notes = db().notes.filter(x => x.id !== req.params.id); store.touch(); cleanDoodles(); res.json({ ok: true });
});

// ---------- admin ----------
app.get('/api/admin/session', (req, res) => res.json({ loggedIn: isAdmin(req), passwordSet: !!ADMIN_PASSWORD, version: VERSION }));

const loginAttempts = {};
app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'x';
  const a = loginAttempts[ip] || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60000) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 10) return bad(res, 'Too many attempts, try again in 15 minutes', 429);
  if (!ADMIN_PASSWORD || safeEqual(req.body.password || '', ADMIN_PASSWORD)) {
    delete loginAttempts[ip];
    const exp = Date.now() + 30 * 86400000;
    res.setHeader('Set-Cookie', 'ps_admin=' + exp + '.' + sign(exp) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + 30 * 86400);
    return res.json({ ok: true });
  }
  a.n++; loginAttempts[ip] = a;
  bad(res, 'Wrong password', 401);
});
app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'ps_admin=; Path=/; HttpOnly; Max-Age=0');
  res.json({ ok: true });
});

app.use('/api/admin', requireAdmin);

app.get('/api/admin/db', (req, res) => {
  const d = JSON.parse(JSON.stringify(db()));
  if (d.homeassistant) d.homeassistant = ha.adminConfig();
  res.json(Object.assign(d, { calendarStatus: calendar.status() }));
});

// ---- Windows install: the address to open on tablets, and a notice when a newer installer is out
const PKG_VERSION = require('../package.json').version;
let latestRelease = null;
function newer(a, b) { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
async function checkRelease() {
  try {
    const r = await fetch('https://api.github.com/repos/Averexs/prisma-sky/releases/latest', { headers: { 'User-Agent': 'prisma-sky/' + PKG_VERSION, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return;
    const j = await r.json();
    const asset = (j.assets || []).find(a => /^PrismaSky.*\.msi$/i.test(a.name));
    latestRelease = { version: String(j.tag_name || '').replace(/^v/, ''), url: asset ? asset.browser_download_url : j.html_url, notes: j.html_url };
  } catch (e) {}
}
if (PLATFORM === 'windows') { setTimeout(checkRelease, 20 * 1000).unref(); setInterval(checkRelease, 12 * 3600 * 1000).unref(); }
// Windows settings: port, admin password, keep the PC awake. Changes apply at once, no restart.
app.get('/api/admin/windows', (req, res) => {
  if (!win) return res.status(404).json({ error: 'Only for the Windows install' });
  res.json({ port: PORT, passwordSet: !!ADMIN_PASSWORD, passwordFromEnv: !!process.env.ADMIN_PASSWORD, portFromEnv: !!process.env.PORT, keepAwake: !!winCfg.keepAwake, iniPath: win.INI });
});
app.put('/api/admin/windows', async (req, res) => {
  if (!win) return res.status(404).json({ error: 'Only for the Windows install' });
  const b = req.body || {};
  const next = Object.assign({ port: PORT, password: winCfg.password || '', keepAwake: !!winCfg.keepAwake }, {});
  if (b.password !== undefined) {
    const pw = String(b.password);
    if (/[\r\n]/.test(pw) || pw.length > 200) return bad(res, 'That password can’t be used');
    next.password = pw;
  }
  if (b.keepAwake !== undefined) next.keepAwake = !!b.keepAwake;
  let newPort = PORT;
  if (b.port !== undefined) {
    newPort = parseInt(b.port, 10);
    if (!(newPort > 0 && newPort < 65536)) return bad(res, 'Enter a port between 1 and 65535');
    if (process.env.PORT && newPort !== PORT) return bad(res, 'The port is set by the PORT environment variable');
  }
  // open the new port before letting go of the old one, so a busy port can't leave Prisma Sky unreachable
  if (newPort !== PORT) {
    const ok = !(await ipv4Free(newPort)) ? null : await new Promise(resolve => {
      const srv = app.listen(newPort, () => resolve(srv));
      srv.on('error', () => resolve(null));
    });
    if (!ok) return bad(res, 'Port ' + newPort + ' is already used by another program on this PC');
    const old = httpServer;
    httpServer = ok; PORT = newPort;
    setTimeout(() => { try { old.close(); if (old.closeAllConnections) old.closeAllConnections(); } catch (e) {} }, 1500);
  }
  next.port = PORT;
  if (b.keepAwake !== undefined && !!b.keepAwake !== !!winCfg.keepAwake) await win.keepAwake(next.keepAwake);
  Object.assign(winCfg, next);
  if (!process.env.ADMIN_PASSWORD) ADMIN_PASSWORD = winCfg.password || '';
  try { win.save(winCfg); } catch (e) { return bad(res, 'Couldn’t save the settings: ' + e.message, 500); }
  await win.apply(PORT);
  res.json({ ok: true, port: PORT, passwordSet: !!ADMIN_PASSWORD, keepAwake: winCfg.keepAwake });
});
app.get('/api/admin/about', (req, res) => {
  const os = require('os');
  const ips = [];
  Object.values(os.networkInterfaces()).forEach(list => (list || []).forEach(a => { if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) ips.push(a.address); }));
  res.json({
    platform: PLATFORM, version: PKG_VERSION, port: PORT,
    urls: ips.map(ip => 'http://' + ip + (PORT === 80 ? '' : ':' + PORT) + '/'),
    update: PLATFORM === 'windows' && latestRelease && newer(latestRelease.version, PKG_VERSION) ? latestRelease : null
  });
});
app.get('/api/admin/ha/go2rtc', async (req, res) => {
  try { res.json({ streams: await ha.go2rtcStreams(req.query.url) }); }
  catch (e) { res.status(400).json({ error: e.name === 'TimeoutError' ? 'Couldn’t reach go2rtc at that address. Check it and that port 1984 is open on Frigate.' : (e.cause ? 'Couldn’t reach go2rtc at that address. Check it and that port 1984 is open on Frigate.' : e.message) }); }
});
app.get('/api/admin/ha', (req, res) => res.json({ config: ha.adminConfig(), status: ha.getStatus(), layout: ha.layout() }));
app.put('/api/admin/ha', (req, res) => {
  try { ha.saveConfig(req.body || {}); } catch (e) { return bad(res, e.message === 'Invalid URL' ? 'That Home Assistant address doesn’t look right' : e.message); }
  res.json({ config: ha.adminConfig(), status: ha.getStatus() });
});
app.post('/api/admin/ha/test', async (req, res) => {
  const b = req.body || {};
  let url;
  try { url = ha.normalizeUrl(b.url); } catch (e) { return bad(res, 'That address doesn’t look right — it should be like http://homeassistant.local:8123'); }
  if (!url) return bad(res, 'Enter your Home Assistant address');
  const token = (b.token || '').trim() || (db().homeassistant && db().homeassistant.token) || '';
  if (!token) return bad(res, 'Paste a long-lived access token');
  try { res.json(Object.assign({ ok: true, url }, await ha.probe(url, token))); } catch (e) { bad(res, e.message); }
});
app.get('/api/admin/ha/entities', (req, res) => res.json(ha.entityList()));
app.get('/api/admin/ha/dashboards', async (req, res) => { try { res.json(await ha.dashboards()); } catch (e) { bad(res, e.message); } });
app.get('/api/admin/ha/preview', async (req, res) => { try { res.json(await ha.previewDashboard(String(req.query.dashboard || ''))); } catch (e) { bad(res, /config_not_found|No config/i.test(e.message) ? 'That dashboard is generated automatically by Home Assistant, so it has no layout to copy. Make a dashboard for Prisma Sky in Home Assistant (Settings → Dashboards → Add dashboard) and pick it here.' : e.message); } });
app.post('/api/admin/ha/refresh', async (req, res) => { try { await ha.refreshLayout(); res.json({ layout: ha.layout() }); } catch (e) { bad(res, e.message); } });

app.put('/api/admin/settings', (req, res) => {
  const d = db();
  const b = req.body || {};
  const prevLoc = JSON.stringify(d.settings.location);
  Object.keys(b).forEach(k => {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && d.settings[k] && typeof d.settings[k] === 'object' && !Array.isArray(d.settings[k])) {
      d.settings[k] = Object.assign({}, d.settings[k], b[k]);
    } else {
      d.settings[k] = b[k];
    }
  });
  if (JSON.stringify(d.settings.location) !== prevLoc) weather.invalidate();
  store.touch();
  res.json(d.settings);
});

app.post('/api/admin/settings/reset-layout', (req, res) => {
  db().settings.layout = store.defaultSettings().layout; store.touch(); res.json(db().settings.layout);
});

// Generic CRUD for collections
const ADMIN_COLLECTIONS = ['members', 'calendars', 'events', 'chores', 'rewards', 'meals', 'lists', 'countdowns', 'notes', 'redemptions'];
app.post('/api/admin/:col', (req, res, next) => {
  const col = req.params.col;
  if (ADMIN_COLLECTIONS.indexOf(col) === -1) return next();
  let item = Object.assign({}, req.body, { id: uid() });
  if (col === 'events') { try { item = Object.assign({ id: item.id }, cleanEvent(req.body)); } catch (e) { return bad(res, e.message); } }
  if (col === 'lists' && !Array.isArray(item.items)) item.items = [];
  if (col === 'members' && item.stars === undefined) item.stars = 0;
  db()[col].push(item); store.touch(); res.json(item);
});
app.put('/api/admin/:col/:id', (req, res, next) => {
  const col = req.params.col;
  if (ADMIN_COLLECTIONS.indexOf(col) === -1) return next();
  const arr = db()[col]; const i = arr.findIndex(x => x.id === req.params.id);
  if (i < 0) return bad(res, 'Not found', 404);
  let upd = Object.assign({}, arr[i], req.body, { id: arr[i].id });
  if (col === 'events') { try { upd = Object.assign({ id: arr[i].id, exdates: arr[i].exdates }, cleanEvent(upd)); } catch (e) { return bad(res, e.message); } }
  if (col === 'calendars') calendar.forget(arr[i].id);
  arr[i] = upd; store.touch(); res.json(upd);
});
// ---- family member photos (used instead of the emoji avatar) ----
const AVATAR_DIR = path.join(store.PHOTO_DIR, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 }, fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)) });
function deleteAvatar(webPath) {
  if (!webPath || webPath.indexOf('/photos/avatars/') !== 0) return;
  try { fs.unlinkSync(path.join(AVATAR_DIR, path.basename(webPath))); } catch (e) {}
}
app.post('/api/admin/members/:id/photo', (req, res) => {
  avatarUpload.single('photo')(req, res, async err => {
    if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too large (25 MB max)' : err.message);
    const m = db().members.find(x => x.id === req.params.id);
    if (!m) return bad(res, 'Family member not found', 404);
    if (!req.file) return bad(res, 'Choose a photo (JPEG or PNG)');
    const file = m.id + '-' + Date.now().toString(36) + '.jpg';
    try {
      if (sharp) {
        // square crop centred on the most interesting part (usually the face)
        await sharp(req.file.buffer).rotate().resize(400, 400, { fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 85, mozjpeg: true }).toFile(path.join(AVATAR_DIR, file));
      } else fs.writeFileSync(path.join(AVATAR_DIR, file), req.file.buffer);
    } catch (e) { return bad(res, 'That file couldn’t be read as a photo. Try a JPEG or PNG.'); }
    deleteAvatar(m.photo);
    m.photo = '/photos/avatars/' + file;
    store.touch(); res.json(m);
  });
});
app.delete('/api/admin/members/:id/photo', (req, res) => {
  const m = db().members.find(x => x.id === req.params.id);
  if (!m) return bad(res, 'Family member not found', 404);
  deleteAvatar(m.photo); m.photo = ''; store.touch(); res.json(m);
});

app.delete('/api/admin/:col/:id', (req, res, next) => {
  const col = req.params.col;
  if (ADMIN_COLLECTIONS.indexOf(col) === -1) return next();
  if (col === 'members') { const gone = db().members.find(x => x.id === req.params.id); if (gone) deleteAvatar(gone.photo); }
  db()[col] = db()[col].filter(x => x.id !== req.params.id);
  if (col === 'chores') Object.keys(db().choreDone).forEach(k => { if (k.indexOf(req.params.id + '|') === 0) delete db().choreDone[k]; });
  if (col === 'calendars') calendar.forget(req.params.id);
  store.touch(); res.json({ ok: true });
});
app.post('/api/admin/reorder/:col', (req, res) => {
  const col = req.params.col;
  if (ADMIN_COLLECTIONS.indexOf(col) === -1) return bad(res, 'Bad collection');
  const ids = req.body.ids || [];
  const arr = db()[col];
  arr.sort((a, b) => {
    const ia = ids.indexOf(a.id), ib = ids.indexOf(b.id);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
  });
  store.touch(); res.json({ ok: true });
});

// Calendars
app.post('/api/admin/calendar-test', async (req, res) => {
  try { res.json(await calendar.testUrl(req.body.url)); } catch (e) { bad(res, e.message); }
});
app.post('/api/admin/calendar-refresh', async (req, res) => {
  await calendar.refreshAll(); store.touch(); res.json(calendar.status());
});

// Weather geocode
app.get('/api/admin/geocode', async (req, res) => {
  try { res.json(await weather.geocode(req.query.q || '')); } catch (e) { bad(res, e.message); }
});

// Photos
const upload = multer({
  dest: path.join(store.DATA_DIR, 'tmp'),
  limits: { fileSize: 40 * 1024 * 1024, files: 50 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype))
});
app.post('/api/admin/photos', upload.array('photos', 50), async (req, res) => {
  const added = [];
  for (const f of req.files || []) {
    const id = uid();
    try {
      let file, w, h;
      if (sharp) {
        // Resize so old iPads don't run out of memory in the slideshow.
        file = id + '.jpg';
        const info = await sharp(f.path).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(store.PHOTO_DIR, file));
        w = info.width; h = info.height;
        fs.unlinkSync(f.path);
      } else {
        const ext = (path.extname(f.originalname) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
        file = id + ext;
        fs.renameSync(f.path, path.join(store.PHOTO_DIR, file));
      }
      const p = { id, file, caption: '', original: f.originalname, w, h, uploadedAt: Date.now() };
      await makeThumb(file).catch(() => null);
      db().photos.push(p); added.push(p);
    } catch (e) {
      console.warn('[photos] could not process ' + f.originalname + ': ' + e.message);
      try { fs.unlinkSync(f.path); } catch (x) {}
    }
  }
  store.touch();
  res.json({ added, skipped: (req.files || []).length - added.length });
});
app.put('/api/admin/photos/:id', (req, res) => {
  const p = db().photos.find(x => x.id === req.params.id);
  if (!p) return bad(res, 'Not found', 404);
  if (req.body.caption !== undefined) p.caption = String(req.body.caption).slice(0, 200);
  store.touch(); res.json(p);
});
app.delete('/api/admin/photos/:id', (req, res) => {
  const d = db(); const p = d.photos.find(x => x.id === req.params.id);
  if (p) {
    try { fs.unlinkSync(path.join(store.PHOTO_DIR, p.file)); } catch (e) {}
    try { fs.unlinkSync(path.join(THUMB_DIR, thumbName(p.file))); } catch (e) {}
  }
  d.photos = d.photos.filter(x => x.id !== req.params.id);
  store.touch(); res.json({ ok: true });
});

// Backup / restore
app.get('/api/admin/backup', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="prisma-sky-backup-' + ymd(new Date()) + '.json"');
  res.json(db());
});
app.post('/api/admin/restore', (req, res) => {
  const b = req.body;
  if (!b || typeof b !== 'object' || !b.settings) return bad(res, 'That does not look like a Prisma Sky backup');
  store.replaceAll(b); ha.connect(); res.json({ ok: true });
});
app.post('/api/admin/reset-stars', (req, res) => {
  db().members.forEach(m => { m.stars = 0; }); store.touch(); res.json({ ok: true });
});

app.use('/api', (req, res) => bad(res, 'Not found', 404));

// Housekeeping: prune chore completions older than 60 days, once a day.
setInterval(() => {
  const cutoff = ymd(calendar.addDays(new Date(), -60));
  const d = db(); let changed = false;
  Object.keys(d.choreDone).forEach(k => { if (k.split('|')[1] < cutoff) { delete d.choreDone[k]; changed = true; } });
  const mcut = ymd(calendar.addDays(new Date(), -120));
  const before = d.meals.length; d.meals = d.meals.filter(m => m.date >= mcut);
  if (changed || before !== d.meals.length) store.touch();
}, 24 * 3600 * 1000);

ha.start();
let httpServer = null;
// Is the port free on IPv4 too? Windows lets a program hold it on IPv4 only while
// Node can still open it on IPv6, and tablets connect over IPv4.
function ipv4Free(port) {
  return new Promise(resolve => {
    const t = require('net').createServer();
    t.once('error', () => resolve(false));
    t.listen(port, '0.0.0.0', () => t.close(() => resolve(true)));
  });
}
async function startListening(port, triesLeft) {
  if (win && triesLeft > 0 && !(await ipv4Free(port))) return startListening(port + 1, triesLeft - 1);
  const srv = app.listen(port, () => {
    httpServer = srv;
    if (port !== PORT) {
      // Windows: the usual port was taken (Docker on the same PC, say), so remember the one that worked
      console.log('  Port ' + PORT + ' is in use, so Prisma Sky is using ' + port + ' instead.');
      PORT = port; winCfg.port = port; try { win.save(winCfg); } catch (e) {}
    }
    console.log('Prisma Sky v' + VERSION + ' running on http://0.0.0.0:' + PORT);
    console.log('  Dashboard:  http://<server-ip>:' + PORT + '/');
    console.log('  Admin:      http://<server-ip>:' + PORT + '/admin');
    if (!ADMIN_PASSWORD) console.log('  ⚠  ' + (win ? 'No admin password is set' : 'ADMIN_PASSWORD is not set') + ' — the admin console is open to anyone on your network.');
    if (win) win.apply(PORT);
  });
  srv.on('error', e => {
    if (e.code === 'EADDRINUSE' && win && triesLeft > 0) return startListening(port + 1, triesLeft - 1);
    console.error('Couldn’t start on port ' + port + ': ' + e.message);
    process.exit(1);
  });
}
startListening(PORT, 20);


