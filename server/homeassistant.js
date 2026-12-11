'use strict';
// Home Assistant connection.
//
// Prisma Sky's server keeps one WebSocket connection to Home Assistant using a
// long-lived access token. The token never leaves the server: tablets and
// phones only see the entities that are on the Smart Home layout, and can only
// control those.
//
// Layout comes from either a Lovelace dashboard (read from HA and turned into
// Prisma Sky tiles) or a list of devices picked in the admin console.

const store = require('./store');

let sharp = null;
try { sharp = require('sharp'); } catch (e) {}

const db = () => store.get();

function defaults() {
  return {
    url: '',               // e.g. http://homeassistant.local:8123
    token: '',             // long-lived access token
    source: 'lovelace',    // lovelace | manual
    dashboard: '',         // Lovelace url_path ('' = the default "Overview" dashboard)
    manual: [],            // [{ title, entities: [entity_id] }]
    favorites: [],         // entity_ids for the Home screen widget
    pin: { locks: true, garage: true, alarm: true }, // ask for the parent PIN to unlock / open
    hidden: [],            // entity_ids hidden from the Lovelace layout
    live: { url: '', streams: {} } // optional go2rtc (Frigate) address for smooth live video; streams: { camera entity: go2rtc stream name }
  };
}
function cfg() {
  const d = db();
  if (!d.homeassistant || typeof d.homeassistant !== 'object') d.homeassistant = defaults();
  const c = d.homeassistant, def = defaults();
  Object.keys(def).forEach(k => { if (c[k] === undefined) c[k] = def[k]; });
  if (!c.pin || typeof c.pin !== 'object') c.pin = def.pin;
  if (!c.live || typeof c.live !== 'object') c.live = def.live;
  if (!c.live.streams || typeof c.live.streams !== 'object') c.live.streams = {};
  return c;
}
function configured() { const c = cfg(); return !!(c.url && c.token); }

// ------------------------------------------------------------------ state
const states = new Map();      // entity_id -> { s, a, lc }
let seq = 1;                   // bumps on every change the tablets care about
let layoutCache = null;        // { views, warnings, at }
let lovelaceRaw = null;
let status = { state: 'off', error: '', version: '', since: 0 };
let haConfig = null;           // HA's own config (units, location name)

const KEEP_ATTRS = ['friendly_name', 'unit_of_measurement', 'device_class', 'brightness', 'color_mode', 'supported_color_modes', 'rgb_color',
  'current_temperature', 'temperature', 'target_temp_low', 'target_temp_high', 'target_temp_step', 'min_temp', 'max_temp', 'hvac_modes', 'hvac_action',
  'current_humidity', 'humidity', 'preset_mode', 'fan_mode',
  'current_position', 'media_title', 'media_artist', 'app_name', 'source', 'volume_level', 'is_volume_muted', 'percentage', 'supported_features',
  'battery_level', 'min', 'max', 'step', 'mode', 'options', 'code_format', 'last_triggered', 'next_rising', 'next_setting', 'forecast',
  'temperature_unit', 'installed_version', 'latest_version', 'status', 'icon'];
function slim(st) {
  const a = {};
  const src = st.attributes || {};
  KEEP_ATTRS.forEach(k => { if (src[k] !== undefined) a[k] = src[k]; });
  if (Array.isArray(a.options)) a.options = a.options.slice(0, 40);
  delete a.forecast;
  return { s: st.state, a, lc: st.last_changed ? Date.parse(st.last_changed) : 0 };
}

// ------------------------------------------------------------------ connection
let ws = null, msgId = 1, pending = new Map(), retryTimer = null, retryDelay = 3000, connGen = 0;

function wsUrl(base) {
  const u = new URL(base);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = u.pathname.replace(/\/+$/, '') + '/api/websocket';
  u.search = ''; u.hash = '';
  return u.href;
}
function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  const u = new URL(s);
  // people paste dashboard links: keep just the server
  return u.protocol + '//' + u.host;
}

function send(msg, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1 || status.state !== 'connected') return reject(new Error('Not connected to Home Assistant'));
    const id = msgId++;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('Home Assistant didn’t answer in time')); }, timeoutMs || 15000);
    pending.set(id, { resolve, reject, t });
    ws.send(JSON.stringify(Object.assign({ id }, msg)));
  });
}

function disconnect() {
  connGen++;
  clearTimeout(retryTimer); retryTimer = null;
  if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} }
  ws = null;
  pending.forEach(p => { clearTimeout(p.t); p.reject(new Error('Disconnected')); });
  pending.clear();
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 60000);
}

// One-off connection used by the admin "Test connection" button.
function probe(url, token) {
  return new Promise((resolve, reject) => {
    let sock, done = false;
    const finish = (err, val) => { if (done) return; done = true; clearTimeout(t); try { sock.close(); } catch (e) {} err ? reject(err) : resolve(val); };
    const t = setTimeout(() => finish(new Error('No answer from ' + url + ' — check the address and that Home Assistant is running.')), 10000);
    try { sock = new WebSocket(wsUrl(url)); } catch (e) { return finish(new Error('That address doesn’t look right.')); }
    let version = '';
    sock.onerror = () => finish(new Error('Couldn’t reach Home Assistant at ' + url + '. Check the address (including the :8123 port) and that the Prisma Sky server can reach it.'));
    sock.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'auth_required') { version = m.ha_version || ''; sock.send(JSON.stringify({ type: 'auth', access_token: token })); }
      else if (m.type === 'auth_invalid') finish(new Error('Home Assistant rejected the token. Create a new long-lived access token and paste it again.'));
      else if (m.type === 'auth_ok') sock.send(JSON.stringify({ id: 1, type: 'get_states' }));
      else if (m.type === 'result' && m.id === 1) finish(null, { version: version || m.ha_version || '', entities: (m.result || []).length });
    };
  });
}

function connect() {
  disconnect();
  if (!configured()) { status = { state: 'off', error: '', version: '', since: Date.now() }; bump(); return; }
  const c = cfg(), gen = connGen;
  status = Object.assign({}, status, { state: 'connecting' });
  let sock;
  try { sock = new WebSocket(wsUrl(c.url)); } catch (e) { status = { state: 'error', error: 'Invalid Home Assistant address', version: '', since: Date.now() }; bump(); return; }
  ws = sock;
  sock.onopen = () => {};
  sock.onerror = () => {};
  sock.onclose = () => {
    if (gen !== connGen) return;
    const was = status.state;
    if (was !== 'error') status = Object.assign({}, status, { state: 'error', error: was === 'connected' ? 'Lost the connection to Home Assistant — reconnecting…' : 'Couldn’t reach Home Assistant at ' + c.url, since: Date.now() });
    pending.forEach(p => { clearTimeout(p.t); p.reject(new Error('Disconnected')); }); pending.clear();
    bump();
    scheduleRetry();
  };
  sock.onmessage = ev => {
    if (gen !== connGen) return;
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.type === 'auth_required') { status.version = m.ha_version || ''; sock.send(JSON.stringify({ type: 'auth', access_token: c.token })); return; }
    if (m.type === 'auth_invalid') {
      status = { state: 'error', error: 'Home Assistant rejected the access token. Create a new one and paste it in Admin → Smart Home.', version: status.version, since: Date.now() };
      bump(); disconnect(); retryTimer = setTimeout(connect, 5 * 60000); return;
    }
    if (m.type === 'auth_ok') {
      status = { state: 'connected', error: '', version: m.ha_version || status.version, since: Date.now() };
      retryDelay = 3000;
      onConnected().catch(e => console.warn('[homeassistant] setup failed:', e.message));
      return;
    }
    if (m.type === 'result' || m.type === 'pong') {
      const p = pending.get(m.id); if (!p) return;
      pending.delete(m.id); clearTimeout(p.t);
      if (m.type === 'pong' || m.success) p.resolve(m.result);
      else p.reject(new Error((m.error && m.error.message) || 'Home Assistant refused that'));
      return;
    }
    if (m.type === 'event' && m.event) {
      const e = m.event;
      if (e.event_type === 'state_changed' && e.data) {
        const id = e.data.entity_id;
        if (!e.data.new_state) { if (states.delete(id) && isAllowed(id)) bump(false); return; }
        const prev = states.get(id), next = slim(e.data.new_state);
        states.set(id, next);
        if (isAllowed(id) && (!prev || prev.s !== next.s || JSON.stringify(prev.a) !== JSON.stringify(next.a))) bump(false);
      } else if (e.event_type === 'lovelace_updated') {
        const path = e.data && e.data.url_path;
        if (cfg().source === 'lovelace' && (path || '') === (cfg().dashboard || '')) refreshLayout().catch(() => {});
      }
    }
  };
}

let pingTimer = null;
async function onConnected() {
  const [all, conf] = await Promise.all([send({ type: 'get_states' }, 30000), send({ type: 'get_config' }).catch(() => null)]);
  haConfig = conf;
  states.clear();
  (all || []).forEach(st => states.set(st.entity_id, slim(st)));
  await send({ type: 'subscribe_events', event_type: 'state_changed' });
  await send({ type: 'subscribe_events', event_type: 'lovelace_updated' }).catch(() => {});
  await refreshLayout().catch(e => console.warn('[homeassistant] layout:', e.message));
  console.log('[homeassistant] connected to Home Assistant ' + status.version + ' (' + states.size + ' entities)');
  bump();
  clearInterval(pingTimer);
  pingTimer = setInterval(() => { if (status.state === 'connected') send({ type: 'ping' }, 10000).catch(() => { try { ws && ws.close(); } catch (e) {} }); }, 45000);
}

function bump(layoutChanged) { if (layoutChanged !== false) invalidateAllowed(); seq++; changeListeners.forEach(f => { try { f(); } catch (e) {} }); }
const changeListeners = [];

// ------------------------------------------------------------------ layout
const ACTIVE_DOMAINS = ['light', 'switch', 'input_boolean', 'fan', 'climate', 'cover', 'lock', 'scene', 'script', 'button', 'input_button', 'automation',
  'media_player', 'camera', 'sensor', 'binary_sensor', 'weather', 'vacuum', 'person', 'device_tracker', 'input_number', 'number', 'input_select',
  'select', 'alarm_control_panel', 'sun', 'update', 'siren', 'humidifier', 'water_heater', 'valve', 'lawn_mower', 'event', 'timer', 'counter', 'zone'];
function domainOf(id) { return String(id || '').split('.')[0]; }
function isEntityId(v) { return typeof v === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(v); }

// Turn a Lovelace dashboard config into views → groups → tiles.
function translateLovelace(conf) {
  const warnings = new Set();
  const views = [];
  if (!conf || typeof conf !== 'object') return { views, warnings: ['The dashboard is empty.'] };
  if (conf.strategy) {
    return { views, warnings: ['That dashboard is generated automatically by Home Assistant, so it has no layout to copy. In Home Assistant, go to Settings → Dashboards → Add dashboard, make one for Prisma Sky, then pick it here.'], auto: true };
  }
  const item = (e, extra) => {
    if (typeof e === 'string') e = { entity: e };
    if (!e || !isEntityId(e.entity)) return null;
    const out = { e: e.entity };
    if (e.name && typeof e.name === 'string') out.name = e.name.slice(0, 60);
    if (extra) Object.assign(out, extra);
    return out;
  };
  // Sections views: Home Assistant sizes every card on a 12-column grid inside
  // its section (the card's Layout tab). Mirror that as a fraction of the section.
  const FULL_BY_DEFAULT = { tile: 0.5, button: 0.25, entity: 0.5, sensor: 0.5, gauge: 0.5, statistic: 0.5, light: 0.5 };
  function cardFrac(card, type) {
    const go = card.grid_options || {}, lo = card.layout_options || {};
    if (go.columns === 'full' || lo.grid_columns === 'full') return 1;
    if (typeof go.columns === 'number' && go.columns > 0) return Math.min(12, go.columns) / 12;
    if (typeof lo.grid_columns === 'number' && lo.grid_columns > 0) return Math.min(4, lo.grid_columns) / 4;
    return FULL_BY_DEFAULT[type] || 1;
  }
  function cardRows(card) {
    const go = card.grid_options || {}, lo = card.layout_options || {};
    const r = typeof go.rows === 'number' ? go.rows : typeof lo.grid_rows === 'number' ? lo.grid_rows : 0;
    return r > 0 ? Math.min(12, r) : 0;
  }
  let curSec = null;
  function walk(card, group, groups, depth, fr) {
    if (!card || typeof card !== 'object' || depth > 8) return group;
    const type = String(card.type || '');
    // fr = how much of the section's width this card gets (sections views only)
    let f = null, rows = 0;
    if (fr != null) { f = fr * cardFrac(card, type); rows = cardRows(card); }
    const sized = (it, w, isCam) => {
      if (!it || f == null) return it;
      it.w = Math.round(Math.max(0.05, Math.min(1, w == null ? f : w)) * 1000) / 1000;
      if (isCam && rows) it.rows = rows;
      delete it.wide;
      return it;
    };
    const push = (it, w) => { if (it) group.items.push(sized(it, w, domainOf(it.e || '') === 'camera')); };
    const newGroup = title => { const g = { title: title || '', items: [] }; if (curSec != null) g.sec = curSec; groups.push(g); return g; };
    switch (type) {
      case 'heading':
        return newGroup(card.heading || '');
      case 'entities': case 'glance': {
        const g = card.title ? newGroup(card.title) : group;
        const rowsOf = (card.entities || []).filter(e => !(e && typeof e === 'object' && !e.entity)); // skip dividers, section labels
        // a list card: two rows side by side when it's wide, one per row when it's narrow
        const per = f == null ? null : type === 'glance' ? f / Math.max(1, Math.min(rowsOf.length, f >= 0.5 ? 3 : 2)) : (f >= 0.5 ? f / 2 : f);
        rowsOf.forEach(e => { const it = sized(item(e), per); if (it) g.items.push(it); });
        return card.title ? newGroup('') : group;
      }
      case 'entity-filter': (card.entities || []).forEach(e => push(item(e), f == null ? null : (f >= 0.5 ? f / 2 : f))); return group;
      case 'grid': case 'horizontal-stack': case 'vertical-stack': {
        let g = card.title ? newGroup(card.title) : group;
        const kids = card.cards || [];
        // children share the stack's width: side by side, in a grid of N columns, or stacked
        let kf = null;
        if (f != null) kf = type === 'horizontal-stack' ? f / Math.max(1, kids.length) : type === 'grid' ? f / Math.max(1, Math.min(kids.length || 1, Number(card.columns) || 3)) : f;
        kids.forEach(c => { g = walk(c, g, groups, depth + 1, kf == null ? null : kf / cardFrac(c, String(c && c.type || ''))); });
        return card.title ? newGroup('') : g;
      }
      case 'conditional': return walk(card.card, group, groups, depth + 1, f == null ? null : f / cardFrac(card.card || {}, String((card.card || {}).type || '')));
      case 'picture-glance': {
        const g = card.title ? newGroup(card.title) : group;
        if (isEntityId(card.camera_image)) g.items.push(sized({ e: card.camera_image, wide: true }, null, true));
        (card.entities || []).forEach(e => { const it = sized(item(e), f == null ? null : (f >= 0.5 ? f / 2 : f)); if (it) g.items.push(it); });
        return card.title ? newGroup('') : group;
      }
      case 'picture-entity':
        push(item(card, domainOf(card.entity) === 'camera' ? { wide: true } : null)); return group;
      case 'markdown': {
        const txt = String(card.content || '').trim();
        if (txt && !/\{[{%]/.test(txt)) group.items.push(sized({ text: txt.replace(/[#*_`>]/g, '').slice(0, 400), title: card.title || '', wide: true }));
        else if (txt) warnings.add('Markdown cards with templates are skipped.');
        return group;
      }
      case 'media-control': push(item(card, { wide: true })); return group;
      case 'tile': case 'button': case 'light': case 'thermostat': case 'humidifier': case 'sensor': case 'gauge': case 'entity':
      case 'alarm-panel': case 'weather-forecast': case 'plant-status': case 'statistic': case 'history-graph': case 'area':
        if (card.entity) push(item(card));
        else if (Array.isArray(card.entities)) card.entities.forEach(e => push(item(e), f == null ? null : (f >= 0.5 ? f / 2 : f)));
        else if (type === 'area') warnings.add('Area cards are skipped — add the area’s devices as tiles instead.');
        return group;
      default: {
        // custom cards (HACS) and anything else: use whatever entities they name
        const found = [];
        (function dig(o, d) {
          if (!o || typeof o !== 'object' || d > 5) return;
          if (Array.isArray(o)) return o.forEach(x => dig(x, d + 1));
          if (isEntityId(o.entity)) found.push(item(o));
          else if (isEntityId(o.camera_entity)) found.push(item({ entity: o.camera_entity, name: o.title || o.name })); // Advanced Camera Card (Frigate)
          if (Array.isArray(o.entities)) o.entities.forEach(e => { if (typeof e === 'string' && isEntityId(e)) found.push(item(e)); else dig(e, d + 1); });
          if (Array.isArray(o.cameras)) o.cameras.forEach(x => dig(x, d + 1));
          if (o.card) dig(o.card, d + 1);
          if (Array.isArray(o.cards)) o.cards.forEach(c => { group = walk(c, group, groups, depth + 1, f == null ? null : f / cardFrac(c, String(c && c.type || ''))); });
        })(card, 0);
        const seen = new Set();
        found.filter(it => it && !seen.has(it.e) && seen.add(it.e)).forEach(it => push(it));
        if (type) warnings.add((type.indexOf('custom:') === 0 ? 'Custom card “' + type.slice(7) + '”' : '“' + type + '” cards') + ' shown as simple tiles.');
        return group;
      }
    }
  }
  (conf.views || []).forEach((v, vi) => {
    if (!v || typeof v !== 'object') return;
    if (v.subview) return;
    const groups = [];
    let g = { title: '', items: [] }; groups.push(g);
    const secs = Array.isArray(v.sections) ? v.sections.filter(x => x && typeof x === 'object') : [];
    const spans = [];
    secs.forEach((sec, si) => {
      curSec = si; spans[si] = Math.max(1, Math.min(4, Number(sec.column_span) || 1));
      g = { title: sec.title || '', items: [], sec: si }; groups.push(g);
      (sec.cards || []).forEach(c => { g = walk(c, g, groups, 0, 1); });
    });
    curSec = null;
    (v.cards || []).forEach(c => { g = walk(c, g, groups, 0); });
    if (Array.isArray(v.badges)) {
      const bg = v.badges.map(b => item(typeof b === 'string' ? b : b)).filter(Boolean);
      if (bg.length) groups.unshift({ title: '', items: bg, badges: true });
    }
    if (v.strategy) warnings.add('View “' + (v.title || vi + 1) + '” is generated automatically and was skipped.');
    const clean = groups.filter(x => x.items.length);
    if (!clean.length) return;
    const out = { title: v.title || ('View ' + (vi + 1)), groups: clean };
    if (secs.length) { out.layout = 'sections'; out.cols = Math.max(1, Math.min(10, Number(v.max_columns) || 4)); out.spans = spans; }
    views.push(out);
  });
  if (!views.length && !warnings.size) warnings.add('No devices were found on that dashboard.');
  return { views, warnings: [...warnings] };
}

function manualLayout() {
  const groups = (cfg().manual || []).map(g => ({ title: String(g.title || ''), items: (g.entities || []).filter(isEntityId).map(e => ({ e })) })).filter(g => g.items.length);
  return { views: groups.length ? [{ title: 'Home', groups }] : [], warnings: [] };
}

async function fetchLovelace(dashboard) {
  return send({ type: 'lovelace/config', url_path: dashboard || null, force: false });
}

async function refreshLayout() {
  const c = cfg();
  if (c.source === 'manual') { layoutCache = Object.assign(manualLayout(), { at: Date.now() }); bump(); store.touch(); return layoutCache; }
  if (status.state !== 'connected') return layoutCache;
  try {
    lovelaceRaw = await fetchLovelace(c.dashboard);
    layoutCache = Object.assign(translateLovelace(lovelaceRaw), { at: Date.now() });
  } catch (e) {
    const msg = /config_not_found|No config found/i.test(e.message)
      ? 'That dashboard is generated automatically by Home Assistant, so it has no layout to copy. In Home Assistant, go to Settings → Dashboards → Add dashboard, make one for Prisma Sky, then pick it here.'
      : 'Couldn’t read the dashboard: ' + e.message;
    layoutCache = { views: [], warnings: [msg], at: Date.now() };
  }
  // keep a copy so tablets still show the layout while HA is restarting
  c.lastLayout = { views: layoutCache.views, at: layoutCache.at };
  store.touch();
  bump();
  return layoutCache;
}

function layout() {
  const c = cfg();
  if (c.source === 'manual') return manualLayout();
  if (layoutCache) return layoutCache;
  if (c.lastLayout) return { views: c.lastLayout.views || [], warnings: [] };
  return { views: [], warnings: [] };
}
function visibleLayout() {
  const hidden = new Set(cfg().hidden || []);
  return layout().views.map(v => Object.assign({}, v, { groups: v.groups.map(g => Object.assign({}, g, { items: g.items.filter(i => !i.e || !hidden.has(i.e)) })).filter(g => g.items.length) })).filter(v => v.groups.length);
}
function allowedSet() {
  const s = new Set();
  visibleLayout().forEach(v => v.groups.forEach(g => g.items.forEach(i => { if (i.e) s.add(i.e); })));
  (cfg().favorites || []).forEach(e => s.add(e));
  return s;
}
let allowedCache = null;
function invalidateAllowed() { allowedCache = null; }
function isAllowed(id) {
  if (!allowedCache) allowedCache = allowedSet();
  return allowedCache.has(id);
}

// ------------------------------------------------------------------ what tablets get
function publicInfo() {
  const c = cfg();
  return {
    configured: configured(),
    connected: status.state === 'connected',
    views: configured() ? visibleLayout() : [],
    favorites: (c.favorites || []).filter(isEntityId),
    pin: c.pin,
    live: c.live.url ? { url: c.live.url, streams: c.live.streams } : null
  };
}
function snapshot(since) {
  if (+since === seq) return { seq, same: true };
  const out = {};
  allowedSet().forEach(id => { const st = states.get(id); if (st) out[id] = st; });
  return { seq, status: status.state, error: status.state === 'error' ? status.error : '', states: out };
}

// ------------------------------------------------------------------ actions
function needsPin(id, action) {
  const c = cfg(), d = domainOf(id), st = states.get(id), dc = st && st.a.device_class;
  if (d === 'lock' && c.pin.locks && (action === 'unlock' || action === 'open' || (action === 'toggle' && st && st.s === 'locked'))) return true;
  if ((d === 'cover' || d === 'valve') && c.pin.garage && (dc === 'garage' || dc === 'gate') && (action === 'open' || action === 'position' || action === 'toggle')) return true;
  if (d === 'alarm_control_panel' && c.pin.alarm && action === 'disarm') return true;
  return false;
}

const TOGGLE = ['light', 'switch', 'input_boolean', 'fan', 'automation', 'siren', 'humidifier', 'media_player', 'cover', 'valve'];
function serviceFor(id, action, value) {
  const d = domainOf(id), st = states.get(id) || { s: '', a: {} };
  const num = (v, lo, hi) => { const n = Number(v); if (!isFinite(n)) throw new Error('Bad value'); return Math.max(lo, Math.min(hi, n)); };
  switch (action) {
    case 'toggle':
      if (d === 'lock') return [d, st.s === 'locked' ? 'unlock' : 'lock'];
      if (d === 'scene' || d === 'script') return [d, 'turn_on'];
      if (d === 'button' || d === 'input_button') return [d, 'press'];
      if (d === 'vacuum' || d === 'lawn_mower') return [d, /clean|mow|on/.test(st.s) ? (d === 'vacuum' ? 'return_to_base' : 'dock') : (d === 'vacuum' ? 'start' : 'start_mowing')];
      if (d === 'media_player') return [d, 'media_play_pause'];
      if (TOGGLE.indexOf(d) >= 0) return [d, 'toggle'];
      if (d === 'climate') return [d, st.s === 'off' ? 'turn_on' : 'turn_off'];
      break;
    case 'on': case 'off':
      if (TOGGLE.indexOf(d) >= 0 || d === 'climate' || d === 'media_player' || d === 'water_heater') return [d, 'turn_' + action];
      break;
    case 'brightness':
      if (d === 'light') { const v = num(value, 0, 100); return v <= 0 ? [d, 'turn_off'] : [d, 'turn_on', { brightness_pct: Math.round(v) }]; }
      break;
    case 'color':
      if (d === 'light' && Array.isArray(value) && value.length === 3) return [d, 'turn_on', { rgb_color: value.map(x => Math.round(num(x, 0, 255))) }];
      break;
    case 'temp':
      if (d === 'climate' || d === 'water_heater') return [d, 'set_temperature', { temperature: num(value, -50, 500) }];
      break;
    case 'hvac':
      if (d === 'climate' && (st.a.hvac_modes || []).indexOf(value) >= 0) return [d, 'set_hvac_mode', { hvac_mode: value }];
      break;
    case 'open': if (d === 'cover') return [d, 'open_cover']; if (d === 'valve') return [d, 'open_valve']; if (d === 'lock') return [d, 'open']; break;
    case 'close': if (d === 'cover') return [d, 'close_cover']; if (d === 'valve') return [d, 'close_valve']; break;
    case 'stop': if (d === 'cover') return [d, 'stop_cover']; if (d === 'valve') return [d, 'stop_valve']; break;
    case 'position': if (d === 'cover') return [d, 'set_cover_position', { position: Math.round(num(value, 0, 100)) }]; break;
    case 'lock': case 'unlock': if (d === 'lock') return [d, action]; break;
    case 'play_pause': case 'next': case 'previous':
      if (d === 'media_player') return [d, { play_pause: 'media_play_pause', next: 'media_next_track', previous: 'media_previous_track' }[action]];
      break;
    case 'volume': if (d === 'media_player') return [d, 'volume_set', { volume_level: num(value, 0, 100) / 100 }]; break;
    case 'percentage': if (d === 'fan') return [d, 'set_percentage', { percentage: Math.round(num(value, 0, 100)) }]; break;
    case 'value': if (d === 'input_number' || d === 'number') return [d, 'set_value', { value: num(value, -1e9, 1e9) }]; break;
    case 'option': if ((d === 'input_select' || d === 'select') && (st.a.options || []).indexOf(value) >= 0) return [d, 'select_option', { option: value }]; break;
    case 'run': if (d === 'scene' || d === 'script') return [d, 'turn_on']; if (d === 'button' || d === 'input_button') return [d, 'press']; break;
    case 'dock': if (d === 'vacuum') return [d, 'return_to_base']; break;
    case 'start': if (d === 'vacuum') return [d, 'start']; break;
  }
  throw new Error('That can’t be done from Prisma Sky');
}

async function act(id, action, value, pin) {
  if (!isEntityId(id) || !allowedSet().has(id)) throw Object.assign(new Error('That device isn’t on the Smart Home layout'), { code: 403 });
  if (needsPin(id, action)) {
    const want = db().settings.parentPin;
    if (want && String(pin || '') !== String(want)) throw Object.assign(new Error('PIN required'), { code: 401, pin: true });
  }
  const [domain, service, data] = serviceFor(id, action, value);
  await send({ type: 'call_service', domain, service, service_data: data || {}, target: { entity_id: id } });
  return { ok: true };
}

// Camera snapshots, shrunk for old iPads.
const camCache = new Map();
async function cameraImage(id, width) {
  if (!isEntityId(id) || domainOf(id) !== 'camera' || !allowedSet().has(id)) throw Object.assign(new Error('Not allowed'), { code: 403 });
  const key = id + ':' + width, hit = camCache.get(key);
  if (hit && Date.now() - hit.at < 4000) return hit;
  const c = cfg();
  const r = await fetch(c.url.replace(/\/+$/, '') + '/api/camera_proxy/' + id, { headers: { Authorization: 'Bearer ' + c.token }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Object.assign(new Error('Camera unavailable (HTTP ' + r.status + ')'), { code: 502 });
  let buf = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || 'image/jpeg';
  if (sharp) {
    try { buf = await sharp(buf).resize(width, width, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer(); type = 'image/jpeg'; } catch (e) {}
  }
  const out = { buf, type, at: Date.now() };
  camCache.set(key, out);
  if (camCache.size > 30) camCache.delete(camCache.keys().next().value);
  return out;
}

// Live view (the fallback when go2rtc isn't set up, and on old iPads): Home
// Assistant's MJPEG stream, re-sent as newest-frame-only. If a screen can't keep
// up, old frames are dropped instead of queuing, so the picture never falls
// behind; frames are also shrunk to the screen's size, which slow screens need.
let liveCount = 0;
const LIVE_MAX = 4, LIVE_MAX_MS = 10 * 60 * 1000;
function indexOfBuf(buf, needle, from) { return buf.indexOf(needle, from || 0); }
async function cameraStream(id, req, res) {
  if (!isEntityId(id) || domainOf(id) !== 'camera' || !allowedSet().has(id)) return res.status(403).end();
  if (liveCount >= LIVE_MAX) return res.status(503).end();
  const c = cfg();
  if (!c.url || !c.token) return res.status(502).end();
  const width = Math.max(240, Math.min(1920, parseInt(req.query.w, 10) || 960));
  const ctl = new AbortController();
  let done = false, latest = null, sending = false, sent = 0;
  liveCount++;
  const finish = () => { if (done) return; done = true; liveCount--; clearTimeout(cap); ctl.abort(); try { res.end(); } catch (e) {} };
  const cap = setTimeout(finish, LIVE_MAX_MS); // the tablet reopens it if it's still showing
  req.on('close', finish);

  const B = 'prismaframe';
  async function pump() {
    if (sending || done) return;
    sending = true;
    try {
      while (latest && !done) {
        let jpg = latest; latest = null;
        if (sharp) {
          try { jpg = await sharp(jpg).resize(width, width, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer(); } catch (e) {}
        }
        if (done) break;
        const ok = res.write(Buffer.concat([Buffer.from('--' + B + '\r\nContent-Type: image/jpeg\r\nContent-Length: ' + jpg.length + '\r\n\r\n'), jpg, Buffer.from('\r\n')]));
        sent++;
        if (!ok) await new Promise(r => { res.once('drain', r); res.once('close', r); });
      }
    } finally { sending = false; }
  }

  try {
    const r = await fetch(c.url.replace(/\/+$/, '') + '/api/camera_proxy_stream/' + id, { headers: { Authorization: 'Bearer ' + c.token }, signal: ctl.signal });
    if (!r.ok || !r.body) { if (!res.headersSent) res.status(502); return finish(); }
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=' + B, 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', Connection: 'close' });
    if (res.socket) res.socket.setNoDelay(true);
    // pull whole JPEGs out of the stream: from a start marker (FFD8) to the next part's boundary or end marker
    const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
    const m = /boundary="?([^";]+)"?/i.exec(r.headers.get('content-type') || '');
    const bnd = m ? Buffer.from('--' + m[1].replace(/^--/, '')) : null;
    let buf = Buffer.alloc(0);
    const reader = r.body.getReader();
    while (!done) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf = buf.length ? Buffer.concat([buf, Buffer.from(value)]) : Buffer.from(value);
      for (;;) {
        const s0 = indexOfBuf(buf, SOI);
        if (s0 < 0) { buf = buf.slice(Math.max(0, buf.length - 1)); break; }
        let e0 = -1;
        if (bnd) { const b0 = indexOfBuf(buf, bnd, s0 + 2); if (b0 >= 0) { e0 = buf.lastIndexOf(EOI, b0); if (e0 < s0) e0 = -1; else e0 += 2; } }
        else { const x = indexOfBuf(buf, EOI, s0 + 2); if (x >= 0) e0 = x + 2; }
        if (e0 < 0) { if (s0 > 0) buf = buf.slice(s0); if (buf.length > 8e6) buf = Buffer.alloc(0); break; }
        latest = buf.slice(s0, e0);
        buf = buf.slice(e0);
      }
      if (latest) pump();
    }
  } catch (e) {
    if (!res.headersSent && !done) res.status(502);
  }
  finish();
}

// The streams go2rtc (built into Frigate) offers, for the admin console's picker.
async function go2rtcStreams(url) {
  const base = normalizeUrl(url || cfg().live.url || '');
  if (!base) throw new Error('Enter the go2rtc address first.');
  const r = await fetch(base + '/api/streams', { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('go2rtc answered HTTP ' + r.status + '. Check the address and that port 1984 is open on Frigate.');
  const j = await r.json();
  return Object.keys(j || {}).sort();
}

// ------------------------------------------------------------------ admin helpers
function adminConfig() {
  const c = Object.assign({}, cfg());
  const t = c.token || '';
  c.tokenSet = !!t;
  c.tokenHint = t ? '…' + t.slice(-6) : '';
  delete c.token; delete c.lastLayout;
  return c;
}
function saveConfig(b) {
  const c = cfg();
  const before = JSON.stringify([c.url, c.token]);
  if (b.url !== undefined) c.url = normalizeUrl(b.url);
  if (typeof b.token === 'string' && b.token.trim()) c.token = b.token.trim();
  if (b.clearToken) c.token = '';
  if (b.source === 'lovelace' || b.source === 'manual') c.source = b.source;
  if (typeof b.dashboard === 'string') c.dashboard = b.dashboard;
  if (Array.isArray(b.manual)) c.manual = b.manual.slice(0, 40).map(g => ({ title: String(g.title || '').slice(0, 60), entities: (g.entities || []).filter(isEntityId).slice(0, 100) }));
  if (Array.isArray(b.favorites)) c.favorites = b.favorites.filter(isEntityId).slice(0, 24);
  if (Array.isArray(b.hidden)) c.hidden = b.hidden.filter(isEntityId).slice(0, 500);
  if (b.pin && typeof b.pin === 'object') c.pin = { locks: !!b.pin.locks, garage: !!b.pin.garage, alarm: !!b.pin.alarm };
  if (b.live && typeof b.live === 'object') {
    if (typeof b.live.url === 'string') c.live.url = b.live.url.trim() ? normalizeUrl(b.live.url) : '';
    if (b.live.streams && typeof b.live.streams === 'object') {
      const out = {};
      Object.keys(b.live.streams).forEach(k => { const v = String(b.live.streams[k] || '').trim(); if (isEntityId(k) && /^[\w.:@-]{1,80}$/.test(v)) out[k] = v; });
      c.live.streams = out;
    }
  }
  // first time it's set up: switch the Smart Home tab on
  if (configured()) {
    const tab = (db().settings.tabs || []).find(t => t.id === 'smarthome');
    if (tab && !c.tabShownOnce) { tab.enabled = true; c.tabShownOnce = true; }
  }
  store.touch();
  if (JSON.stringify([c.url, c.token]) !== before) { layoutCache = null; connect(); }
  else { layoutCache = c.source === 'manual' ? null : layoutCache; refreshLayout().catch(() => {}); }
  bump();
}
function entityList() {
  const out = [];
  states.forEach((st, id) => {
    const d = domainOf(id);
    if (ACTIVE_DOMAINS.indexOf(d) < 0) return;
    out.push({ id, name: st.a.friendly_name || id, domain: d, state: st.s, unit: st.a.unit_of_measurement || '', dc: st.a.device_class || '' });
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
async function dashboards() {
  const list = await send({ type: 'lovelace/dashboards/list' });
  return [{ url_path: '', title: 'Overview (default dashboard)' }].concat((list || []).filter(d => d.mode !== 'yaml' || true).map(d => ({ url_path: d.url_path, title: d.title || d.url_path })));
}
async function previewDashboard(path) {
  const conf = await fetchLovelace(path);
  return translateLovelace(conf);
}

function getStatus() { return Object.assign({}, status, { entities: states.size, configured: configured() }); }
function onChange(f) { changeListeners.push(f); }

function start() { cfg(); if (configured()) connect(); }

module.exports = {
  start, connect, probe, publicInfo, snapshot, act, cameraImage, cameraStream, go2rtcStreams, adminConfig, saveConfig, entityList, dashboards, previewDashboard,
  getStatus, layout, refreshLayout, translateLovelace, normalizeUrl, needsPin, onChange, seq: () => seq, units: () => haConfig && haConfig.unit_system
};
