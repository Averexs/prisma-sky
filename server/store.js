'use strict';
// Tiny JSON-file database. Atomic writes, debounced saves, version counter
// that the tablet polls to know when to refresh.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');

fs.mkdirSync(PHOTO_DIR, { recursive: true });

const COLLECTIONS = [
  'members', 'calendars', 'events', 'chores', 'rewards', 'redemptions',
  'meals', 'recipes', 'lists', 'countdowns', 'notes', 'photos'
];

function uid() {
  return crypto.randomBytes(6).toString('hex');
}

function defaultSettings() {
  return {
    title: 'Our Family',
    timeFormat: '12',          // '12' | '24'
    weekStart: 0,              // 0 = Sunday, 1 = Monday
    theme: {
      mode: 'light',           // light | dark | auto (follows sleep schedule)
      accent: '#5b7cfa',
      background: '#f6f4ef',
      backgroundImage: '',     // photo id or empty
      surface: '#ffffff',
      text: '#22223b',
      fontScale: 1,
      radius: 18,
      font: 'system'           // system | rounded | serif
    },
    location: { name: 'New York, NY', lat: 40.7128, lon: -74.006, units: 'fahrenheit' },
    sleep: { enabled: true, start: '22:00', end: '06:30', mode: 'clock', wakeMinutes: 2 }, // clock | black | dim | photos | off (Pi turns the monitor off)
    keyboard: 'auto', // on-screen keyboard: auto | on | off
    screensaver: { enabled: true, idleMinutes: 10, intervalSeconds: 12, showClock: true, shuffle: true },
    calendarRefreshMinutes: 15,
    parentPin: '',             // optional: required to redeem rewards / delete on tablet
    tabletEditing: { events: true, meals: true, lists: true, chores: true, notes: true, recipes: true },
    tabs: [
      { id: 'home', label: 'Home', icon: '🏠', enabled: true },
      { id: 'calendar', label: 'Calendar', icon: '📅', enabled: true },
      { id: 'chores', label: 'Chores', icon: '✅', enabled: true },
      { id: 'rewards', label: 'Rewards', icon: '⭐', enabled: true },
      { id: 'meals', label: 'Meals', icon: '🍽️', enabled: true },
      { id: 'recipes', label: 'Recipes', icon: '📖', enabled: true },
      { id: 'lists', label: 'Lists', icon: '📝', enabled: true },
      { id: 'photos', label: 'Photos', icon: '🖼️', enabled: true },
      { id: 'smarthome', label: 'Smart Home', icon: '💡', enabled: false } // switched on when Home Assistant is connected
    ],
    showSettingsButton: true,  // ⚙️ Settings button in the dashboard's menu (opens the admin console)
    defaultCalendarView: 'week', // month | week | day | schedule
    mealSlots: ['Breakfast', 'Lunch', 'Dinner', 'Snack'],
    layout: {
      columns: 12,
      rows: 8,
      gap: 12,
      widgets: [
        { id: 'w1', type: 'clock', x: 0, y: 0, w: 4, h: 2, options: { showDate: true } },
        { id: 'w2', type: 'weather', x: 4, y: 0, w: 4, h: 2, options: { days: 4 } },
        { id: 'w3', type: 'countdowns', x: 8, y: 0, w: 4, h: 2, options: { max: 3 } },
        { id: 'w4', type: 'agenda', x: 0, y: 2, w: 5, h: 6, options: { days: 3, title: 'Coming Up' } },
        { id: 'w5', type: 'chores', x: 5, y: 2, w: 4, h: 4, options: { title: "Today's Chores" } },
        { id: 'w6', type: 'meals', x: 9, y: 2, w: 3, h: 3, options: { title: "Today's Meals" } },
        { id: 'w7', type: 'list', x: 9, y: 5, w: 3, h: 3, options: { listId: '', max: 8 } },
        { id: 'w8', type: 'photos', x: 5, y: 6, w: 4, h: 2, options: { intervalSeconds: 10 } }
      ]
    }
  };
}

function seed() {
  const m1 = uid(), m2 = uid(), m3 = uid(), m4 = uid();
  const groceries = uid();
  const db = {
    version: 1,
    settings: defaultSettings(),
    members: [
      { id: m1, name: 'Mom', color: '#e76f51', avatar: '👩', stars: 0 },
      { id: m2, name: 'Dad', color: '#2a9d8f', avatar: '👨', stars: 0 },
      { id: m3, name: 'Emma', color: '#9b5de5', avatar: '👧', stars: 12 },
      { id: m4, name: 'Leo', color: '#f4a261', avatar: '👦', stars: 7 }
    ],
    calendars: [],
    events: [],
    chores: [
      { id: uid(), title: 'Make bed', icon: '🛏️', memberId: m3, stars: 1, repeat: { type: 'daily', days: [], date: '' }, timeOfDay: 'morning' },
      { id: uid(), title: 'Brush teeth', icon: '🦷', memberId: m3, stars: 1, repeat: { type: 'daily', days: [], date: '' }, timeOfDay: 'morning' },
      { id: uid(), title: 'Feed the dog', icon: '🐶', memberId: m4, stars: 2, repeat: { type: 'daily', days: [], date: '' }, timeOfDay: 'evening' },
      { id: uid(), title: 'Homework', icon: '📚', memberId: m4, stars: 2, repeat: { type: 'weekly', days: [1, 2, 3, 4], date: '' }, timeOfDay: 'afternoon' },
      { id: uid(), title: 'Take out trash', icon: '🗑️', memberId: m2, stars: 0, repeat: { type: 'weekly', days: [2, 5], date: '' }, timeOfDay: 'evening' },
      { id: uid(), title: 'Water plants', icon: '🌱', memberId: m1, stars: 0, repeat: { type: 'weekly', days: [0, 3], date: '' }, timeOfDay: 'anytime' }
    ],
    choreDone: {},
    rewards: [
      { id: uid(), title: 'Ice cream trip', icon: '🍦', cost: 15, memberId: '' },
      { id: uid(), title: 'Extra screen time (30m)', icon: '📱', cost: 10, memberId: '' },
      { id: uid(), title: 'Pick movie night film', icon: '🎬', cost: 20, memberId: '' }
    ],
    redemptions: [],
    meals: [],
    recipes: [],
    lists: [
      { id: groceries, name: 'Groceries', icon: '🛒', color: '#2a9d8f', items: [
        { id: uid(), text: 'Milk', done: false },
        { id: uid(), text: 'Eggs', done: false },
        { id: uid(), text: 'Bananas', done: false }
      ] },
      { id: uid(), name: 'To-Do', icon: '📌', color: '#5b7cfa', items: [] }
    ],
    countdowns: [],
    notes: [],
    photos: []
  };
  db.settings.layout.widgets.forEach(function (w) { if (w.type === 'list') w.options.listId = groceries; });
  return db;
}

// Merge stored settings over defaults so new settings keys appear after upgrades.
function mergeDefaults(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def && typeof def === 'object') {
    const out = {};
    const v = val && typeof val === 'object' ? val : {};
    Object.keys(def).forEach(k => { out[k] = mergeDefaults(def[k], v[k]); });
    Object.keys(v).forEach(k => { if (!(k in out)) out[k] = v[k]; });
    return out;
  }
  return val === undefined ? def : val;
}

let db;
function load() {
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (e) {
      console.error('[store] db.json is corrupt, backing it up and starting fresh:', e.message);
      fs.copyFileSync(DB_FILE, DB_FILE + '.corrupt-' + Date.now());
      db = seed();
    }
  } else {
    db = seed();
  }
  db.settings = mergeDefaults(defaultSettings(), db.settings);
  // Make sure any tabs added in newer versions show up.
  const defTabs = defaultSettings().tabs;
  defTabs.forEach((t, i) => {
    if (db.settings.tabs.find(x => x.id === t.id)) return;
    // insert new tabs next to the tab that precedes them in the defaults
    const prev = i > 0 ? db.settings.tabs.findIndex(x => x.id === defTabs[i - 1].id) : -1;
    db.settings.tabs.splice(prev >= 0 ? prev + 1 : db.settings.tabs.length, 0, t);
  });
  COLLECTIONS.forEach(c => { if (!Array.isArray(db[c])) db[c] = []; });
  if (!db.choreDone || typeof db.choreDone !== 'object') db.choreDone = {};
  if (!db.version) db.version = 1;
  saveNow();
}

function saveNow() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

let saveTimer = null;
function touch() {
  db.version++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 150);
}

function get() { return db; }

function replaceAll(newDb) {
  const fresh = seed();
  db = Object.assign(fresh, newDb);
  db.settings = mergeDefaults(defaultSettings(), newDb.settings);
  COLLECTIONS.forEach(c => { if (!Array.isArray(db[c])) db[c] = []; });
  if (!db.choreDone) db.choreDone = {};
  db.version = (db.version || 1) + 1;
  saveNow();
}

process.on('SIGTERM', () => { try { saveNow(); } catch (e) {} process.exit(0); });
process.on('SIGINT', () => { try { saveNow(); } catch (e) {} process.exit(0); });

module.exports = { load, get, touch, saveNow, uid, replaceAll, COLLECTIONS, DATA_DIR, PHOTO_DIR, defaultSettings };
