/* Prisma Sky tablet app.
 * Deliberately written in ES5 (no let/const, arrow functions, template strings,
 * fetch, Array.find/includes, Element.closest) so it runs on old iPads (iOS 9+).
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ state
  var S = {
    data: null,
    version: 0,
    base: { from: null, to: null, events: [] },   // always-loaded window around today
    view: { from: null, to: null, events: [] },   // calendar navigation window
    weather: null,
    page: 'home',
    cal: { view: null, date: new Date(), hidden: {} },
    choreDate: null,
    mealWeek: null,
    listId: null,
    photo: { idx: 0, fit: false },
    lastInteract: Date.now(),
    wokeAt: 0,
    saverMode: null,
    modal: null,
    fails: 0,
    bootAt: Date.now(),
    pendingRender: false
  };
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ------------------------------------------------------------------ utils
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function each(a, fn) { for (var i = 0; i < (a ? a.length : 0); i++) fn(a[i], i); }
  function filter(a, fn) { var o = []; each(a, function (x, i) { if (fn(x, i)) o.push(x); }); return o; }
  function map(a, fn) { var o = []; each(a, function (x, i) { o.push(fn(x, i)); }); return o; }
  function find(a, fn) { for (var i = 0; i < (a ? a.length : 0); i++) if (fn(a[i])) return a[i]; return null; }
  function byId(a, id) { return find(a, function (x) { return x.id === id; }); }
  function has(a, v) { return !!a && a.indexOf(v) !== -1; }
  function toArr(nl) { return Array.prototype.slice.call(nl || []); }
  function closest(el, attr) {
    while (el && el !== document) { if (el.getAttribute && el.getAttribute(attr) !== null) return el; el = el.parentNode; }
    return null;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function todayStr() { return ymd(new Date()); }
  function startOfWeek(d) {
    var ws = S.data ? (S.data.settings.weekStart || 0) : 0;
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diff = (x.getDay() - ws + 7) % 7;
    return addDays(x, -diff);
  }
  function settings() { return S.data.settings; }
  function is24() { return settings().timeFormat === '24'; }
  function fmtTime(t, long) {
    var d = new Date(t), h = d.getHours(), m = d.getMinutes();
    if (is24()) return pad(h) + ':' + pad(m);
    var s = (h % 12 || 12) + (m || long ? ':' + pad(m) : '');
    return s + (h < 12 ? 'am' : 'pm');
  }
  function clockParts() {
    var d = new Date(), h = d.getHours(), m = d.getMinutes();
    if (is24()) return { t: pad(h) + ':' + pad(m), ap: '' };
    return { t: (h % 12 || 12) + ':' + pad(m), ap: h < 12 ? 'AM' : 'PM' };
  }
  function fmtDateLong(d) { return DAYS_LONG[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function fmtDateShort(d) { return DAYS[d.getDay()] + ', ' + MON3[d.getMonth()] + ' ' + d.getDate(); }
  function hexRgb(hex) {
    hex = String(hex || '#888888').replace('#', '');
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    var n = parseInt(hex, 16);
    if (isNaN(n)) n = 0x888888;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) { var c = hexRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function ink(hex) { var c = hexRgb(hex); return (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 > 165 ? '#1d1d29' : '#ffffff'; }
  function member(id) { return S.data ? byId(S.data.members, id) : null; }
  function avatar(m, cls) {
    if (!m) return '';
    if (m.photo) return '<span class="av photo ' + (cls || '') + '" style="background-image:url(' + esc(m.photo) + ');border-color:' + esc(m.color) + '"></span>';
    return '<span class="av ' + (cls || '') + '" style="background:' + rgba(m.color, 0.22) + ';border-color:' + esc(m.color) + '">' + esc(m.avatar || m.name.charAt(0)) + '</span>';
  }
  function rem() { return parseFloat(document.documentElement.style.fontSize) || 16; }
  function inRange(hm, start, end) {
    if (!start || !end) return false;
    return start <= end ? (hm >= start && hm < end) : (hm >= start || hm < end);
  }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  // The household's time of day: the server's clock (docker-compose TZ) when it has one.
  function homeHM() { var sc = S.srvClock; return sc && sc.tz && sc.time ? sc.time : nowHM(); }

  // ------------------------------------------------------------------ network
  function req(method, url, body, cb) {
    var x = new XMLHttpRequest();
    if (method === 'GET') url += (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now();
    x.open(method, url, true);
    x.setRequestHeader('Content-Type', 'application/json');
    x.timeout = 25000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(x.responseText); } catch (e) {}
      if (x.status >= 200 && x.status < 300) { cb && cb(null, data); }
      else { cb && cb((data && data.error) || (x.status ? 'Error ' + x.status : 'Cannot reach server'), data); }
    };
    x.send(body ? JSON.stringify(body) : null);
  }
  function act(method, url, body, okMsg) {
    req(method, url, body, function (err) {
      if (err) toast('⚠️ ' + err);
      else if (okMsg) toast(okMsg);
      refreshState();
    });
  }

  function refreshState(cb) {
    req('GET', '/api/state', null, function (err, d) {
      if (err) { cb && cb(err); return; }
      var first = !S.data;
      S.data = d; S.version = d.version;
      applyTheme();
      if (first) {
        S.page = firstPage();
        S.cal.view = d.settings.defaultCalendarView || 'week';
        if (S.phone && S.cal.view === 'week') S.cal.view = 'schedule';
      }
      loadEvents(true);
      requestRender();
      cb && cb();
    });
  }

  function loadEvents(force) {
    var t = today();
    var from = addDays(t, -42), to = addDays(t, 84);
    if (!force && S.base.from && ymd(S.base.from) === ymd(from)) return;
    req('GET', '/api/events?start=' + ymd(from) + '&end=' + ymd(to), null, function (err, d) {
      if (err || !d) return;
      var same = S.base.from && ymd(S.base.from) === ymd(from) && JSON.stringify(S.base.events) === JSON.stringify(d.events);
      S.base = { from: from, to: to, events: d.events };
      if (!same) requestRender();
    });
    if (S.view.from) loadViewEvents(S.view.from, S.view.to);
  }
  function loadViewEvents(from, to) {
    req('GET', '/api/events?start=' + ymd(from) + '&end=' + ymd(to), null, function (err, d) {
      if (err || !d) return;
      var same = S.view.from && ymd(S.view.from) === ymd(from) && ymd(S.view.to) === ymd(to) && JSON.stringify(S.view.events) === JSON.stringify(d.events);
      S.view = { from: from, to: to, events: d.events };
      if (!same) requestRender();
    });
  }
  // Make sure the calendar window [from, to) is loaded.
  function ensureRange(from, to) {
    if (S.base.from && from >= S.base.from && to <= S.base.to) return;
    if (S.view.from && from >= S.view.from && to <= S.view.to) return;
    var f = addDays(from, -14), t2 = addDays(to, 28);
    S.view = { from: f, to: t2, events: S.view.events, loading: true };
    loadViewEvents(f, t2);
  }
  function loadWeather() {
    req('GET', '/api/weather', null, function (err, d) {
      if (!err && d) {
        var same = S.weather && JSON.stringify(S.weather.current) === JSON.stringify(d.current) && JSON.stringify(S.weather.daily) === JSON.stringify(d.daily) && !!S.weather.error === !!d.error;
        S.weather = d;
        if (!same) requestRender();
      }
    });
  }

  // ------------------------------------------------------------------ events
  function evSource(ds) {
    var d = parseYmd(ds);
    if (S.base.from && d >= S.base.from && d < S.base.to) return S.base.events;
    if (S.view.from && d >= S.view.from && d < S.view.to) return S.view.events;
    return S.base.events;
  }
  function occursOn(ev, ds) {
    if (ev.allDay) return ev.startDate <= ds && ds < ev.endDate;
    var a = parseYmd(ds).getTime(), b = addDays(parseYmd(ds), 1).getTime();
    return ev.start < b && (ev.end > a || ev.start >= a);
  }
  function visibleFor(ev, hidden) {
    if (!hidden) return true;
    var ids = ev.memberIds || [];
    if (!ids.length) return !hidden.__none;
    for (var i = 0; i < ids.length; i++) if (!hidden[ids[i]]) return true;
    return false;
  }
  function eventsOn(ds, hidden, memberId) {
    var src = evSource(ds);
    var out = filter(src, function (e) {
      if (!occursOn(e, ds)) return false;
      if (memberId && !has(e.memberIds, memberId)) return false;
      return visibleFor(e, hidden);
    });
    out.sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.start || 0) - (b.start || 0);
    });
    return out;
  }
  function evTimeLabel(ev, ds) {
    if (ev.allDay) {
      var days = Math.round((parseYmd(ev.endDate) - parseYmd(ev.startDate)) / 86400000);
      if (days <= 1) return 'All day';
      var sd = parseYmd(ev.startDate), ed = addDays(parseYmd(ev.endDate), -1);
      return 'All day · ' + MON3[sd.getMonth()] + ' ' + sd.getDate() + ' – ' + (ed.getMonth() !== sd.getMonth() ? MON3[ed.getMonth()] + ' ' : '') + ed.getDate();
    }
    var s = new Date(ev.start), e = new Date(ev.end);
    if (ds && ymd(s) !== ds) return 'Until ' + fmtTime(ev.end);
    var endsNextMidnight = e.getHours() === 0 && e.getMinutes() === 0 && ymd(addDays(e, -1)) === ymd(s);
    if (ymd(s) !== ymd(e) && !endsNextMidnight) return fmtTime(ev.start) + ' → ' + fmtDateShort(e) + ' ' + fmtTime(ev.end);
    return ev.end > ev.start ? fmtTime(ev.start) + ' – ' + fmtTime(ev.end) : fmtTime(ev.start);
  }
  function evAvatars(ev) {
    return map(ev.memberIds || [], function (id) { return avatar(member(id)); }).join('');
  }
  function evRow(ev, ds) {
    return '<div class="ev" data-a="ev-open" data-x="' + esc(ev.id) + '" data-y="' + ds + '">' +
      '<div class="bar" style="background:' + esc(ev.color) + '"></div>' +
      '<div class="body"><div class="tt">' + esc(ev.title) + '</div><div class="tm">' + esc(evTimeLabel(ev, ds)) +
      (ev.location ? ' · ' + esc(ev.location) : '') + '</div></div>' +
      '<div class="avs">' + evAvatars(ev) + '</div></div>';
  }
  function findEvent(id) {
    return find(S.base.events, function (e) { return e.id === id; }) || find(S.view.events, function (e) { return e.id === id; });
  }

  // ------------------------------------------------------------------ chores
  function choreDue(ch, ds) {
    var r = ch.repeat || { type: 'daily' };
    if (ch.startDate && ds < ch.startDate) return false;
    var d = parseYmd(ds);
    if (r.type === 'daily') return true;
    if (r.type === 'weekly') return has(r.days || [], d.getDay());
    if (r.type === 'once') return r.date === ds;
    if (r.type === 'monthly') return d.getDate() === Number(r.dayOfMonth || 1);
    return false;
  }
  function isDone(ch, ds) { return !!S.data.choreDone[ch.id + '|' + ds]; }
  var TOD = ['morning', 'afternoon', 'evening', 'anytime'];
  var TOD_LABEL = { morning: '☀️ Morning', afternoon: '🌤 Afternoon', evening: '🌙 Evening', anytime: 'Anytime' };
  function choresFor(memberId, ds) {
    var list = filter(S.data.chores, function (c) { return c.memberId === memberId && choreDue(c, ds); });
    list.sort(function (a, b) { return TOD.indexOf(a.timeOfDay || 'anytime') - TOD.indexOf(b.timeOfDay || 'anytime'); });
    return list;
  }

  // ------------------------------------------------------------------ theme & scale
  function applyTheme() {
    if (window.PrismaOSK) window.PrismaOSK.setMode(settings().keyboard || 'auto');
    var t = settings().theme || {};
    var root = document.documentElement.style;
    var asleep = settings().sleep && inRange(homeHM(), settings().sleep.start, settings().sleep.end);
    var dark = t.mode === 'dark' || (t.mode === 'auto' && asleep);
    document.body.className = document.body.className.replace(/\bdark\b/g, '') + (dark ? ' dark' : '');
    root.setProperty('--accent', t.accent || '#5b7cfa');
    root.setProperty('--accent-text', ink(t.accent || '#5b7cfa'));
    root.setProperty('--radius', (t.radius == null ? 18 : t.radius) + 'px');
    if (!dark) {
      root.setProperty('--bg', t.background || '#f6f4ef');
      root.setProperty('--surface', t.surface || '#ffffff');
      root.setProperty('--text', t.text || '#22223b');
      var c = hexRgb(t.background || '#f6f4ef');
      var lum = (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
      root.setProperty('--surface2', lum > 128 ? rgba(t.text || '#22223b', 0.055) : 'rgba(255,255,255,0.08)');
    } else {
      root.setProperty('--bg', '#12141c');
      root.removeProperty('--surface'); root.removeProperty('--surface2'); root.removeProperty('--text');
    }
    var fonts = {
      system: '-apple-system, "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif',
      rounded: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", -apple-system, "Helvetica Neue", sans-serif',
      serif: '"New York", Georgia, "Times New Roman", serif',
      mono: 'ui-monospace, Menlo, Courier, monospace'
    };
    root.setProperty('--font', fonts[t.font] || fonts.system);
    document.body.style.fontFamily = fonts[t.font] || fonts.system;
    var bgPhoto = t.backgroundImage ? byId(S.data.photos, t.backgroundImage) : null;
    document.body.style.backgroundImage = bgPhoto && !dark ? 'url(' + bgPhoto.url + ')' : '';
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', dark ? '#12141c' : (t.background || '#f6f4ef'));
    document.title = settings().title || 'Prisma Sky';
    scale();
  }
  function scale() {
    var w = window.innerWidth, h = window.innerHeight;
    var portrait = h > w;
    // Phones get their own layout at normal text size instead of a shrunken tablet layout.
    S.phone = Math.min(w, h) < 600;
    var px;
    if (S.phone) {
      px = 16 * Math.max(0.92, Math.min(1.12, (portrait ? w : h) / 400));
    } else {
      var f = portrait ? Math.min(w / 768, h / 1024) : Math.min(w / 1024, h / 768);
      f = Math.max(0.6, Math.min(3.6, f)); // up to 4K monitors
      px = 16 * f * ((S.data && S.data.settings.theme.fontScale) || 1);
    }
    document.documentElement.style.fontSize = px.toFixed(2) + 'px';
    var b = document.body;
    b.className = b.className.replace(/\b(portrait|landscape|phone)\b/g, '').replace(/\s+/g, ' ') + (portrait ? ' portrait' : ' landscape') + (S.phone ? ' phone' : '');
  }
  // iOS quirk (home-screen web apps): after the on-screen keyboard has been
  // open, iOS can leave the page's viewport shorter than the screen — by about
  // the status bar's height — until the app is force-quit, which shows up as an
  // empty band at the bottom. Hiding and re-showing a full-height element makes
  // iOS measure the screen again. (Technique described by cederhook on dev.to.)
  var tallest = { p: 0, l: 0 };
  function isStandalone() {
    return window.navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  function orientKey() { return (window.orientation === 90 || window.orientation === -90 || window.innerWidth > window.innerHeight * 1.2) ? 'l' : 'p'; }
  function typing() { var ae = document.activeElement; return !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT'); }
  function noteHeight() {
    if (typing()) return; // a keyboard is up: this height isn't the screen's
    var k = orientKey();
    if (window.innerHeight > tallest[k]) tallest[k] = window.innerHeight;
  }
  function fixStuckViewport() {
    if (!isStandalone() || typing()) return;
    var k = orientKey();
    if (!tallest[k] || window.innerHeight >= tallest[k] - 4) { noteHeight(); return; }
    var app = $('app'), scrolls = [];
    each(toArr(document.querySelectorAll('.scroll, [data-sk], .home.flow')), function (el) { scrolls.push([el, el.scrollTop]); });
    app.style.display = 'none';
    void app.offsetHeight; // force iOS to lay out (and measure) again
    app.style.display = '';
    void app.offsetHeight;
    each(scrolls, function (x) { x[0].scrollTop = x[1]; });
    setTimeout(function () { scale(); requestRender(); }, 50);
  }
  noteHeight();
  window.addEventListener('resize', noteHeight, false);
  document.addEventListener('focusout', function () {
    setTimeout(fixStuckViewport, 140);
    setTimeout(fixStuckViewport, 700);
  }, false);
  window.addEventListener('pageshow', function () { setTimeout(fixStuckViewport, 300); }, false);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(fixStuckViewport, 300); }, false);
  window.addEventListener('orientationchange', function () { setTimeout(fixStuckViewport, 600); }, false);

  // ------------------------------------------------------------------ rendering
  function firstPage() {
    var t = find(settings().tabs, function (x) { return x.enabled !== false; });
    return t ? t.id : 'home';
  }
  var renderTimer = null;
  function requestRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () {
      renderTimer = null;
      // A background refresh must never swap the DOM out from under a finger.
      if (S.touching || Date.now() - lastTouchTapAt() < 300) { S.pendingRender = true; requestRenderLater(); return; }
      render();
    }, 30);
  }
  function requestRenderLater() { setTimeout(function () { if (S.pendingRender) requestRender(); }, 250); }
  function lastTouchTapAt() { return typeof lastTouchTap === 'number' ? lastTouchTap : 0; }
  function render() {
    if (!S.data) return;
    // Don't clobber what someone is typing.
    var ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && $('main').contains(ae)) { S.pendingRender = true; return; }
    S.pendingRender = false;
    renderNav();
    var scrolls = {}, typed = {};
    each(toArr($('main').querySelectorAll('[data-sk]')), function (el) { scrolls[el.getAttribute('data-sk')] = el.scrollTop; });
    // keep anything typed but not yet submitted (e.g. the list's "Add" box)
    each(toArr($('main').querySelectorAll('input[id], textarea[id]')), function (el) { if (el.value) typed[el.id + '|' + (el.getAttribute('data-list') || '')] = el.value; });
    var fn = PAGES[S.page] || PAGES.home;
    $('main').innerHTML = '<div class="page">' + fn() + '</div>';
    for (var tk in typed) {
      var tel = $(tk.split('|')[0]);
      if (tel && $('main').contains(tel) && !tel.value && (tel.getAttribute('data-list') || '') === tk.split('|')[1]) tel.value = typed[tk];
    }
    each(toArr($('main').querySelectorAll('[data-sk]')), function (el) {
      var k = el.getAttribute('data-sk');
      if (scrolls[k] != null) el.scrollTop = scrolls[k];
      else if (el.getAttribute('data-scrollto')) el.scrollTop = Number(el.getAttribute('data-scrollto'));
      else if (el.getAttribute('data-scrollsel')) {
        var target = el.querySelector(el.getAttribute('data-scrollsel'));
        if (target) el.scrollTop = Math.max(0, target.offsetTop - el.offsetTop - 8);
      }
    });
    tick();
    slideTick(true);
    if (S.page === 'photos') { loadVisibleThumbs(); if (PV.i >= 0 && $('pv')) showViewerPhoto(); }
    fitWidgets();
    if (typeof haAfterRender === 'function') haAfterRender();
  }
  function navTabs() { return filter(settings().tabs, function (t) { return t.enabled !== false; }); }
  function showSettingsBtn() { return settings().showSettingsButton !== false; }
  var SETTINGS_BTN = '<div class="nav-btn nav-settings" data-a="open-admin"><span class="ni">⚙️</span><span class="nl">Settings</span></div>';
  function renderNav() {
    var h = '', tabs = navTabs(), extra = showSettingsBtn() ? 1 : 0;
    if (S.phone && tabs.length + extra > 5) {
      var main = tabs.slice(0, 4), more = tabs.slice(4);
      var inMore = !!find(more, function (t) { return t.id === S.page; });
      each(main, function (t) { h += navBtn(t); });
      var cur = inMore ? find(more, function (t) { return t.id === S.page; }) : null;
      h += '<div class="nav-btn' + (inMore ? ' on' : '') + '" data-a="nav-more"><span class="ni">' + (cur ? esc(cur.icon) : '•••') + '</span><span class="nl">' + (cur ? esc(cur.label) : 'More') + '</span></div>';
      $('nav').innerHTML = h;
      return;
    }
    if (S.phone) {
      each(tabs, function (t) { h += navBtn(t); });
      if (extra) h += SETTINGS_BTN;
      $('nav').innerHTML = h;
      return;
    }
    each(tabs, function (t) { h += navBtn(t); });
    h += '<div class="nav-spacer"></div>' + (extra ? SETTINGS_BTN : '') + '<div class="nav-clock js-time-s"></div>';
    $('nav').innerHTML = h;
  }

  function navBtn(t) {
    return '<div class="nav-btn' + (S.page === t.id ? ' on' : '') + '" data-a="nav" data-x="' + t.id + '"><span class="ni">' + esc(t.icon) + '</span><span class="nl">' + esc(t.label) + '</span></div>';
  }
  function header(title, sub, right) {
    return '<div class="ph"><h1>' + esc(title) + '</h1>' + (sub ? '<span class="sub">' + sub + '</span>' : '') + '<div class="grow"></div>' + (right || '') + '</div>';
  }

  // ------------------------------------------------------------------ widgets
  var W = {};
  W.clock = function (o, wid, box) {
    var c = clockParts();
    var hello = '';
    if (o.greeting !== false) {
      var h = new Date().getHours();
      hello = (h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + (o.name ? ', ' + o.name : '') + ' 👋';
    }
    var lines = 1 + (o.showDate !== false ? 0.45 : 0) + (hello ? 0.38 : 0);
    var fs = Math.min((box.w - rem() * 2.4) / (is24() ? 3.1 : 3.9), (box.h - rem() * 1.5) / (lines + 0.25)) * (o.size || 1);
    fs = Math.max(rem() * 2, Math.round(fs));
    var sub = Math.max(rem(), Math.round(fs * 0.24));
    return '<div class="card w-clock">' +
      '<div class="time" style="font-size:' + fs + 'px"><span class="js-time">' + c.t + '</span><span class="ampm js-ampm">' + c.ap + '</span></div>' +
      (o.showDate !== false ? '<div class="date js-date" style="font-size:' + sub + 'px">' + fmtDateLong(new Date()) + '</div>' : '') +
      (hello ? '<div class="greet" style="font-size:' + Math.round(sub * 0.85) + 'px">' + esc(hello) + '</div>' : '') + '</div>';
  };

  W.weather = function (o) {
    var wx = S.weather;
    if (!wx) return '<div class="card w-weather"><div class="empty">Loading weather…</div></div>';
    if (wx.error) return '<div class="card w-weather"><div class="empty">' + esc(wx.error) + '</div></div>';
    var c = wx.current, n = Math.max(0, Math.min(7, o.days == null ? 4 : o.days));
    var h = '<div class="card w-weather"><div class="wx-now"><span class="ic">' + c.icon + '</span><span class="t">' + c.temp + '°</span>' +
      '<div class="d"><b>' + esc(c.label) + '</b>H ' + (wx.daily[0] ? wx.daily[0].max : '') + '° · L ' + (wx.daily[0] ? wx.daily[0].min : '') + '°' +
      (o.showLocation !== false && wx.location ? '<br>' + esc(wx.location) : '') + '</div></div>';
    if (n) {
      h += '<div class="wx-days">';
      each(wx.daily.slice(1, n + 1), function (d) {
        h += '<div class="day">' + DAYS[parseYmd(d.date).getDay()] + '<span class="ic">' + d.icon + '</span>' + d.max + '°<span class="lo">' + d.min + '°</span></div>';
      });
      h += '</div>';
    }
    return h + '</div>';
  };

  W.agenda = function (o, wid) {
    var days = Math.max(1, Math.min(30, o.days || 3)), h = '', any = false, t = today(), now = Date.now();
    for (var i = 0; i < days; i++) {
      var ds = ymd(addDays(t, i));
      var evs = eventsOn(ds, null, o.memberId);
      if (i === 0 && o.hidePast !== false) evs = filter(evs, function (e) { return e.allDay || e.end > now; });
      if (!evs.length && i > 0) continue;
      any = true;
      h += '<div class="day-h' + (i === 0 ? ' today' : '') + '">' + (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmtDateShort(addDays(t, i))) + '</div>';
      if (!evs.length) h += '<div class="empty">Nothing else today 🎉</div>';
      each(evs, function (e) { h += evRow(e, ds); });
    }
    if (!any) h = '<div class="empty">No upcoming events</div>';
    return card(o.title || 'Coming Up', h, '<span class="more" data-a="nav" data-x="calendar">Calendar ›</span>', wid);
  };

  W.minical = function (o) {
    var t = today(), first = new Date(t.getFullYear(), t.getMonth(), 1), start = startOfWeek(first);
    var h = '<table class="mm"><tr>';
    for (var i = 0; i < 7; i++) h += '<th>' + DAYS[(i + (settings().weekStart || 0)) % 7].charAt(0) + '</th>';
    h += '</tr>';
    var d = start;
    for (var r = 0; r < 6; r++) {
      h += '<tr>';
      for (var c = 0; c < 7; c++) {
        var ds = ymd(d), evs = eventsOn(ds), dots = '';
        each(evs.slice(0, 3), function (e) { dots += '<i style="background:' + esc(e.color) + '"></i>'; });
        h += '<td class="' + (d.getMonth() !== t.getMonth() ? 'o' : '') + (ds === ymd(t) ? ' t' : '') + '" data-a="cal-goto" data-x="' + ds + '"><span>' + d.getDate() + '</span><div class="dots">' + dots + '</div></td>';
        d = addDays(d, 1);
      }
      h += '</tr>';
      if (d.getMonth() !== t.getMonth() && r >= 3) break;
    }
    h += '</table>';
    return card(o.title || MONTHS[t.getMonth()] + ' ' + t.getFullYear(), h);
  };

  W.chores = function (o, wid) {
    var ds = todayStr(), h = '';
    var ms = o.memberId ? filter(S.data.members, function (m) { return m.id === o.memberId; }) : S.data.members;
    var any = false;
    each(ms, function (m) {
      var list = choresFor(m.id, ds);
      if (!list.length) return;
      any = true;
      var done = filter(list, function (c) { return isDone(c, ds); }).length;
      if (!o.memberId) h += '<div class="day-h" style="color:' + esc(m.color) + '">' + avatar(m) + ' ' + esc(m.name) + ' <span class="muted">' + done + '/' + list.length + '</span></div>';
      each(list, function (c) {
        var dn = isDone(c, ds);
        h += '<div class="ch-row' + (dn ? ' done' : '') + '" data-a="chore-toggle" data-x="' + c.id + '" data-y="' + ds + '">' +
          '<span class="ci">' + esc(c.icon || '•') + '</span><span class="ct">' + esc(c.title) + '</span>' +
          '<span class="check' + (dn ? ' on' : '') + '" style="' + (dn ? 'background:' + esc(m.color) + ';border-color:' + esc(m.color) : '') + '">✓</span></div>';
      });
    });
    if (!any) h = '<div class="empty">No chores today 🎉</div>';
    return card(o.title || "Today's Chores", h, '<span class="more" data-a="nav" data-x="chores">All ›</span>', wid);
  };

  W.meals = function (o) {
    var ds = todayStr(), h = '';
    var slots = settings().mealSlots || [];
    var any = false;
    each(slots, function (s) {
      var ms = filter(S.data.meals, function (m) { return m.date === ds && m.slot === s; });
      if (!ms.length && o.hideEmpty !== false) return;
      any = true;
      h += '<div class="ml-row" data-a="meal-open" data-x="' + ds + '" data-y="' + esc(s) + '"><div class="s">' + esc(s) + '</div><div class="m">' +
        (ms.length ? map(ms, function (m) { var r = m.recipeId ? recipeSum(m.recipeId) : null; return (r ? esc(r.icon || '📖') + ' ' : '') + esc(m.title); }).join('<br>') : '<span class="muted">—</span>') + '</div></div>';
    });
    if (!any) h = '<div class="empty" data-a="nav" data-x="meals">No meals planned. Tap to plan.</div>';
    return card(o.title || "Today's Meals", h, '<span class="more" data-a="nav" data-x="meals">Week ›</span>');
  };

  W.list = function (o, wid) {
    var l = byId(S.data.lists, o.listId) || S.data.lists[0];
    if (!l) return card('List', '<div class="empty">No lists yet</div>');
    var items = filter(l.items, function (i) { return !i.done || o.showDone; });
    var max = o.max || 50, h = '';
    each(items.slice(0, max), function (it) {
      h += '<div class="li' + (it.done ? ' done' : '') + '" data-a="item-toggle" data-x="' + l.id + '" data-y="' + it.id + '">' +
        '<span class="check' + (it.done ? ' on' : '') + '" style="' + (it.done ? 'background:' + esc(l.color) + ';border-color:' + esc(l.color) : 'border-color:' + rgba(l.color, 0.5)) + '">✓</span><span class="t">' + esc(it.text) + '</span></div>';
    });
    if (!items.length) h = '<div class="empty">All done ✨</div>';
    else if (items.length > max) h += '<div class="empty">+ ' + (items.length - max) + ' more</div>';
    return card((l.icon ? l.icon + ' ' : '') + l.name, h, '<span class="more" data-a="list-open" data-x="' + l.id + '">Open ›</span>', wid);
  };

  W.countdowns = function (o) {
    var t = today(), h = '';
    var cds = filter(S.data.countdowns, function (c) { return c.date && parseYmd(c.date) >= t; });
    cds.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    each(cds.slice(0, o.max || 5), function (c) {
      var n = Math.round((parseYmd(c.date) - t) / 86400000);
      h += '<div class="cd"><span class="ic">' + esc(c.icon || '🎉') + '</span><span class="n ellipsis">' + esc(c.title) + '<br><span class="muted" style="font-size:.8rem">' + fmtDateShort(parseYmd(c.date)) + '</span></span>' +
        '<span class="d">' + (n === 0 ? 'Today!' : n + '<small>' + (n === 1 ? 'day' : 'days') + '</small>') + '</span></div>';
    });
    if (!cds.length) h = '<div class="empty">No countdowns. Add some in the admin console.</div>';
    return card(o.title || 'Countdowns', h);
  };

  W.photos = function (o, wid) {
    if (!S.data.photos.length) return '<div class="card"><div class="wb"><div class="scroll"><div class="empty">Upload photos in the admin console.</div></div></div></div>';
    return '<div class="card">' + frame('w-' + wid, o.intervalSeconds || 10, o.fit === 'contain', o.captions !== false) + '</div>';
  };

  W.notes = function (o, wid) {
    var h = '';
    var notes = S.data.notes.slice().reverse();
    each(notes, function (n) {
      var m = member(n.memberId), col = n.color || (m ? m.color : '#ffd166');
      h += '<div class="note' + (n.drawing ? ' doodle' : '') + '" style="background:' + rgba(col, 0.22) + '"><span class="x" data-a="note-del" data-x="' + n.id + '">×</span>' +
        (n.drawing ? '<div class="dd-img" data-a="note-view" data-x="' + n.id + '" style="background-image:url(' + esc(n.drawing) + ')"></div>' : '') + esc(n.text) +
        '<div class="by">' + (m ? (m.photo ? '' : esc(m.avatar || '') + ' ') + esc(m.name) + ' · ' : '') + timeAgo(n.at) + '</div></div>';
    });
    if (!notes.length) h = '<div class="empty">No messages. Tap + to write one or ✏️ to draw one.</div>';
    return card(o.title || 'Message Board', h, '<span class="more" data-a="note-draw">✏️ Draw</span><span class="more" data-a="note-new" style="margin-left:0.9rem">＋ Add</span>', wid);
  };

  W.stars = function (o) {
    var ms = S.data.members.slice().sort(function (a, b) { return (b.stars || 0) - (a.stars || 0); });
    if (o.kidsOnly) ms = filter(ms, function (m) { return m.kid !== false && (m.stars || 0) >= 0; });
    var h = '';
    each(ms, function (m) {
      h += '<div class="st-row" data-a="nav" data-x="rewards">' + avatar(m, 'lg') + '<span class="n">' + esc(m.name) + '</span><span class="s">⭐ ' + (m.stars || 0) + '</span></div>';
    });
    return card(o.title || 'Stars', h);
  };

  W.text = function (o) {
    return '<div class="card w-text" style="font-size:' + (o.size || 1.1) + 'rem;text-align:' + esc(o.align || 'left') + '">' +
      (o.title ? '<div style="font-weight:800;margin-bottom:.4rem">' + esc(o.title) + '</div>' : '') + esc(o.text || '') + '</div>';
  };

  W.iframe = function (o) {
    if (!o.url) return card('Embed', '<div class="empty">Set a URL in the admin console.</div>');
    return '<div class="card w-iframe"><iframe src="' + esc(o.url) + '" scrolling="' + (o.scroll ? 'yes' : 'no') + '"></iframe></div>';
  };

  W.members = function () {
    var h = '<div style="text-align:center;padding-top:.3rem">';
    each(S.data.members, function (m) {
      h += '<div style="display:inline-block;margin:0 .5rem .6rem;text-align:center" data-a="nav" data-x="chores">' + avatar(m, 'xl') + '<div style="font-weight:800;margin-top:.3rem">' + esc(m.name) + '</div></div>';
    });
    return card('Family', h + '</div>');
  };

  function card(title, body, right, sk) {
    return '<div class="card"><div class="wh"><span class="grow ellipsis">' + esc(title) + '</span>' + (right || '') + '</div>' +
      '<div class="wb"><div class="scroll"' + (sk ? ' data-sk="w' + sk + '"' : '') + '>' + body + '</div></div></div>';
  }
  function timeAgo(t) {
    var s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }

  // ------------------------------------------------------------------ slideshow frames
  var frames = {}; // id -> { idx, at, interval }
  function frame(id, interval, contain, captions) {
    if (!frames[id]) frames[id] = { idx: Math.floor(Math.random() * Math.max(1, S.data.photos.length)), at: Date.now(), interval: interval };
    frames[id].interval = interval;
    var p = S.data.photos[frames[id].idx % S.data.photos.length];
    return '<div class="ph-frame' + (contain ? ' contain' : '') + '" data-frame="' + id + '" data-cap="' + (captions ? 1 : 0) + '">' +
      '<div class="img on" style="background-image:url(' + esc(p.url) + ')"></div><div class="img"></div>' +
      (captions && p.caption ? '<div class="ph-cap">' + esc(p.caption) + '</div>' : '') + '</div>';
  }
  function advanceFrame(el, delta) {
    var id = el.getAttribute('data-frame'), f = frames[id], photos = S.data.photos;
    if (!f || !photos.length) return;
    var shuffle = settings().screensaver.shuffle && photos.length > 2 && !delta;
    var next = shuffle ? (f.idx + 1 + Math.floor(Math.random() * (photos.length - 1))) % photos.length : (f.idx + (delta || 1) + photos.length) % photos.length;
    f.idx = next; f.at = Date.now();
    var p = photos[next];
    var img = new Image();
    img.onload = function () {
      var layers = el.querySelectorAll('.img');
      if (layers.length < 2) return;
      var on = layers[0].className.indexOf('on') !== -1 ? layers[0] : layers[1];
      var off = on === layers[0] ? layers[1] : layers[0];
      off.style.backgroundImage = 'url(' + p.url + ')';
      off.className = 'img on'; on.className = 'img';
      var cap = el.querySelector('.ph-cap');
      if (el.getAttribute('data-cap') === '1') {
        if (!cap && p.caption) { cap = document.createElement('div'); cap.className = 'ph-cap'; el.appendChild(cap); }
        if (cap) { cap.innerHTML = esc(p.caption || ''); cap.style.display = p.caption ? '' : 'none'; }
      }
    };
    img.src = p.url;
  }
  function slideTick(skipAdvance) {
    if (skipAdvance) return;
    each(toArr(document.querySelectorAll('[data-frame]')), function (el) {
      var f = frames[el.getAttribute('data-frame')];
      if (f && Date.now() - f.at > f.interval * 1000) advanceFrame(el);
    });
  }

  // ------------------------------------------------------------------ pages
  var PAGES = {};

  PAGES.home = function () {
    var L = settings().layout, gap = L.gap == null ? 12 : L.gap;
    var cols = L.columns || 12, rows = L.rows || 8;
    var portrait = window.innerHeight > window.innerWidth || S.phone;
    var h = '<div class="home' + (portrait ? ' flow' : '') + '" style="' + (portrait ? '' : 'top:' + gap / 2 + 'px;left:' + (gap / 2) + 'px;right:' + gap / 2 + 'px;bottom:' + gap / 2 + 'px') + '">';
    var ws = L.widgets.slice();
    if (portrait) ws.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var mainH = $('main').clientHeight || window.innerHeight, mainW = $('main').clientWidth || window.innerWidth;
    each(ws, function (w) {
      var fn = W[w.type]; if (!fn) return;
      var style, pxW, pxH;
      if (S.phone) {
        var PH = { clock: 9, weather: 11.5, countdowns: 4.5 + 3.2 * Math.min(((w.options || {}).max || 3), Math.max(1, S.data.countdowns.length)), agenda: 24, minical: 19, chores: 22, meals: 12, list: 17, photos: 15, notes: 15, stars: 4 + 3.3 * S.data.members.length, text: 8, iframe: 24, members: 10 };
        pxW = mainW; pxH = (PH[w.type] || 14) * rem();
        style = 'width:100%;height:' + Math.round(pxH) + 'px';
      } else if (portrait) {
        var full = w.w >= 6 || w.type === 'agenda';
        pxW = full ? mainW : mainW / 2; pxH = Math.max(2, w.h) * (mainH / 11);
        style = 'width:' + (full ? 100 : 50) + '%;height:' + Math.round(pxH) + 'px';
      } else {
        style = 'left:' + (w.x / cols * 100) + '%;top:' + (w.y / rows * 100) + '%;width:' + (w.w / cols * 100) + '%;height:' + (w.h / rows * 100) + '%';
        pxW = mainW * w.w / cols; pxH = mainH * w.h / rows;
      }
      var inner = fn(w.options || {}, w.id, { w: pxW - gap, h: pxH - gap });
      var o = w.options || {};
      h += '<div class="widget" style="' + style + '"><div class="wi" style="position:absolute;top:' + gap / 2 + 'px;left:' + gap / 2 + 'px;right:' + gap / 2 + 'px;bottom:' + gap / 2 + 'px">' +
        '<div class="wsc" data-wid="' + esc(w.id) + '" data-wt="' + esc(w.type) + '" data-fit="' + (o.autoscale === false ? 'off' : 'auto') + '" data-scale="' + (Number(o.scale) || 1) + '">' + inner + '</div></div></div>';
    });
    return h + '</div>';
  };

  // ---- widgets scale to the size of their box
  // Each widget's content is laid out at a size that fills its grid box, then
  // zoomed with a CSS transform: bigger boxes get bigger text, small ones
  // shrink a little before they scroll. Results are cached until the box or
  // the content changes, so this costs nothing on most refreshes.
  var FIT_SKIP = { clock: 1, photos: 1, iframe: 1 };                 // size themselves
  var FIT_FILL = { weather: 1, minical: 1, text: 1, members: 1 };    // compact: grow to fill the box
  // default size of each widget in grid cells (matches the admin's widget sizes)
  var FIT_DEF = { weather: [4, 2], countdowns: [4, 2], agenda: [4, 5], minical: [4, 4], chores: [4, 4], meals: [3, 3], list: [3, 3], notes: [3, 3],
    stars: [3, 3], text: [3, 2], members: [4, 2], smarthome: [4, 3] };
  var fitCache = {};
  function setScale(el, k) {
    var pct = (100 / k).toFixed(3) + '%';
    el.style.width = pct; el.style.height = pct;
    var t = k === 1 ? '' : 'scale(' + k.toFixed(4) + ')';
    el.style.webkitTransform = t; el.style.transform = t;
  }
  function clipped(x) { return x && x.scrollWidth > x.clientWidth + 1; }
  function contentFits(el, k, boxH) {
    setScale(el, k);
    el.className = 'wsc wmeasure';
    var c = el.firstChild, need = c ? c.offsetHeight : 0;
    // titles and device names must not be cut off
    var bad = clipped(el.querySelector('.wh .grow')) || clipped(el.querySelector('.ha-grid.compact .ha-n')) || (c && c.scrollWidth > c.offsetWidth + 2);
    el.className = 'wsc';
    return !bad && need * k <= boxH + 1;
  }
  function fitWidgets() {
    if (S.page !== 'home' || S.phone) return;
    var r = rem(), cellW = 4.8 * r, cellH = 6 * r; // a grid cell on a reference iPad layout
    each(toArr(document.querySelectorAll('.wsc')), function (el) {
      var type = el.getAttribute('data-wt');
      if (FIT_SKIP[type]) return;
      if (el.getAttribute('data-fit') === 'off') { setScale(el, Math.max(0.4, Math.min(3, Number(el.getAttribute('data-scale')) || 1))); return; }
      var box = el.parentNode, bw = box.clientWidth, bh = box.clientHeight;
      if (!bw || !bh) return;
      var key = el.getAttribute('data-wid') + '|' + bw + 'x' + bh + '|' + el.innerHTML.length + '|' + r;
      if (fitCache[key]) { setScale(el, fitCache[key]); return; }
      // size from the box: bigger widget → bigger text (damped, so tall lists show more rows rather than huge text)
      var def = FIT_DEF[type] || [4, 3];
      var area = (bw / (def[0] * cellW)) * (bh / (def[1] * cellH));
      var target = Math.max(0.85, Math.min(1.6, Math.pow(area, 0.35)));
      var lo = Math.min(FIT_FILL[type] ? 0.7 : 0.85, target), hi = FIT_FILL[type] ? 2.6 : target, k;
      if (contentFits(el, hi, bh)) k = hi;
      else if (!FIT_FILL[type] && contentFits(el, target, bh)) k = target;
      else if (!contentFits(el, lo, bh)) k = FIT_FILL[type] ? lo : Math.max(lo, Math.min(target, 0.9)); // too much: settle, then scroll
      else {
        var a = lo, b = hi;
        for (var i = 0; i < 7; i++) { var m = (a + b) / 2; if (contentFits(el, m, bh)) a = m; else b = m; }
        k = a;
      }
      k = Math.floor(k * 50) / 50;
      setScale(el, k);
      fitCache[key] = k;
    });
  }

  // ---- calendar
  PAGES.calendar = function () {
    var v = S.cal.view, d = S.cal.date, title, body, from, to;
    if (v === 'month') {
      var first = new Date(d.getFullYear(), d.getMonth(), 1);
      from = startOfWeek(first); to = addDays(from, 42);
      title = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    } else if (v === 'week') {
      from = startOfWeek(d); to = addDays(from, 7);
      var e = addDays(to, -1);
      title = MON3[from.getMonth()] + ' ' + from.getDate() + ' – ' + (e.getMonth() !== from.getMonth() ? MON3[e.getMonth()] + ' ' : '') + e.getDate() + ', ' + e.getFullYear();
    } else if (v === 'day') {
      from = new Date(d.getFullYear(), d.getMonth(), d.getDate()); to = addDays(from, 1);
      title = fmtDateLong(from);
    } else {
      from = new Date(d.getFullYear(), d.getMonth(), d.getDate()); to = addDays(from, 30);
      title = 'Next 30 days';
    }
    ensureRange(from, to);
    if (S.phone && v === 'month') body = calMonthPhone(from, d);
    else if (S.phone && v === 'week') body = calWeekPhone(from);
    else if (v === 'month') body = calMonth(from, d);
    else if (v === 'week') body = calWeek(from);
    else if (v === 'day') body = calDay(from);
    else body = calSchedule(from);

    var chips = '<span class="chips">';
    each(S.data.members, function (m) {
      chips += '<span class="chip' + (S.cal.hidden[m.id] ? ' off' : '') + '" data-a="cal-filter" data-x="' + m.id + '">' + avatar(m) + esc(m.name) + '</span>';
    });
    chips += '</span>';
    var views = '<span class="seg">' + map([['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['schedule', 'List']], function (x) {
      return '<span class="' + (v === x[0] ? 'on' : '') + '" data-a="cal-view" data-x="' + x[0] + '">' + x[1] + '</span>';
    }).join('') + '</span>';
    var canAdd = settings().tabletEditing.events !== false;
    if (S.phone) {
      var addDs = v === 'day' || v === 'month' ? ymd(S.cal.date) : (todayStr() >= ymd(from) && todayStr() < ymd(to) ? todayStr() : ymd(from));
      return header('Calendar', '', canAdd ? '<span class="btn primary" data-a="ev-new" data-x="' + addDs + '">＋</span>' : '') +
        '<div class="ph-bar"><span class="btn icon" data-a="cal-move" data-x="-1">‹</span><span class="title">' + esc(title) + '</span><span class="btn icon" data-a="cal-move" data-x="1">›</span><span class="btn small" data-a="cal-today">Today</span></div>' +
        '<div class="ph-bar">' + views + '</div>' +
        (S.data.members.length ? '<div class="ph-chips hscroll">' + chips + '</div>' : '') +
        '<div class="pc"><div class="cal-wrap">' + body + '</div></div>';
    }
    return header('Calendar', '', chips) +
      '<div class="cal-bar"><span class="btn icon" data-a="cal-move" data-x="-1">‹</span><span class="btn" data-a="cal-today">Today</span><span class="btn icon" data-a="cal-move" data-x="1">›</span>' +
      '<span class="title">' + esc(title) + '</span><span style="flex:1"></span>' + views +
      (canAdd ? '<span class="btn primary" data-a="ev-new" data-x="' + (v === 'day' ? ymd(from) : (todayStr() >= ymd(from) && todayStr() < ymd(to) ? todayStr() : ymd(from))) + '">＋ Event</span>' : '') + '</div>' +
      '<div class="pc"><div class="cal-wrap">' + body + '</div></div>';
  };

  function calMonth(from, d) {
    var h = '<div class="month"><div class="dow">';
    for (var i = 0; i < 7; i++) h += '<div>' + DAYS[(i + (settings().weekStart || 0)) % 7] + '</div>';
    h += '</div>';
    var cur = from, ts = todayStr();
    var rowH = (($('main').clientHeight || 700) - rem() * 9) / 6;
    var maxPills = Math.max(1, Math.floor((rowH - rem() * 2.1) / (rem() * 1.25)));
    for (var r = 0; r < 6; r++) {
      h += '<div class="wk">';
      for (var c = 0; c < 7; c++) {
        var ds = ymd(cur), evs = eventsOn(ds, S.cal.hidden);
        h += '<div class="cell' + (cur.getMonth() !== d.getMonth() ? ' o' : '') + (ds === ts ? ' t' : '') + '" data-a="cal-goto" data-x="' + ds + '"><span class="n">' + cur.getDate() + '</span>';
        var shown = evs.length > maxPills ? maxPills - 1 : evs.length;
        each(evs.slice(0, shown), function (e) {
          if (e.allDay) h += '<span class="pill" style="background:' + esc(e.color) + ';color:' + ink(e.color) + '">' + esc(e.title) + '</span>';
          else h += '<span class="pill timed"><i style="background:' + esc(e.color) + '"></i>' + fmtTime(e.start) + ' ' + esc(e.title) + '</span>';
        });
        if (evs.length > shown) h += '<span class="pill-more">+' + (evs.length - shown) + ' more</span>';
        h += '</div>';
        cur = addDays(cur, 1);
      }
      h += '</div>';
    }
    return h + '</div>';
  }

  // Phone month: compact grid with dots; the selected day's events are listed underneath.
  function calMonthPhone(from, d) {
    var sel = ymd(d), ts = todayStr();
    var h = '<div class="scroll" data-sk="mph"><div class="mph"><div class="dow">';
    for (var i = 0; i < 7; i++) h += '<div>' + DAYS[(i + (settings().weekStart || 0)) % 7].charAt(0) + '</div>';
    h += '</div>';
    var cur = from;
    for (var r = 0; r < 6; r++) {
      h += '<div class="wk">';
      for (var c = 0; c < 7; c++) {
        var ds = ymd(cur), evs = eventsOn(ds, S.cal.hidden), dots = '';
        each(evs.slice(0, 3), function (e) { dots += '<i style="background:' + esc(e.color) + '"></i>'; });
        h += '<div class="cell' + (cur.getMonth() !== d.getMonth() ? ' o' : '') + (ds === ts ? ' t' : '') + (ds === sel ? ' sel' : '') + '" data-a="cal-select" data-x="' + ds + '"><span class="n">' + cur.getDate() + '</span><div class="dots">' + dots + '</div></div>';
        cur = addDays(cur, 1);
      }
      h += '</div>';
    }
    var evs2 = eventsOn(sel, S.cal.hidden);
    h += '</div><div class="ph-list"><div class="day-h' + (sel === ts ? ' today' : '') + '">' + fmtDateLong(parseYmd(sel)) + '</div>';
    each(evs2, function (e) { h += evRow(e, sel); });
    if (!evs2.length) h += '<div class="empty">Nothing planned.</div>';
    return h + '</div></div>';
  }
  // Phone week: a vertical list of the 7 days.
  function calWeekPhone(from) {
    var h = '<div class="scroll" data-sk="wph"><div class="ph-list">', ts = todayStr();
    for (var i = 0; i < 7; i++) {
      var d = addDays(from, i), ds = ymd(d), evs = eventsOn(ds, S.cal.hidden);
      h += '<div class="day-h' + (ds === ts ? ' today' : '') + '" data-a="cal-goto" data-x="' + ds + '">' + (ds === ts ? 'Today · ' : '') + fmtDateShort(d) + '</div>';
      each(evs, function (e) { h += evRow(e, ds); });
      if (!evs.length) h += '<div class="empty">—</div>';
    }
    return h + '</div></div>';
  }

  function calWeek(from) {
    var h = '<div class="week">', ts = todayStr();
    for (var i = 0; i < 7; i++) {
      var d = addDays(from, i), ds = ymd(d), evs = eventsOn(ds, S.cal.hidden);
      h += '<div class="col' + (ds === ts ? ' t' : '') + '"><div class="colh" data-a="cal-goto" data-x="' + ds + '"><div class="dn">' + DAYS[d.getDay()] + '</div><span class="dd">' + d.getDate() + '</span></div>' +
        '<div class="scroll" data-sk="wk' + i + '">';
      each(evs, function (e) {
        var bg = e.allDay ? e.color : rgba(e.color, 0.16);
        var fg = e.allDay ? ink(e.color) : 'inherit';
        h += '<div class="ev" style="background:' + bg + ';color:' + fg + '" data-a="ev-open" data-x="' + esc(e.id) + '" data-y="' + ds + '">' +
          '<div class="body"><div class="tt">' + esc(e.title) + '</div>' +
          (e.allDay ? '' : '<div class="tm" style="color:inherit;opacity:.75">' + esc(evTimeLabel(e, ds)) + '</div>') +
          ((e.memberIds || []).length ? '<div style="margin-top:.2rem;padding-left:.3rem">' + evAvatars(e) + '</div>' : '') + '</div></div>';
      });
      if (settings().tabletEditing.events !== false) h += '<div class="empty" style="text-align:center;font-size:1.4rem;opacity:.35" data-a="ev-new" data-x="' + ds + '">＋</div>';
      h += '</div></div>';
    }
    return h + '</div>';
  }

  function calDay(day) {
    var ds = ymd(day), evs = eventsOn(ds, S.cal.hidden);
    var lanes = [];
    if (!S.phone) each(S.data.members, function (m) { if (!S.cal.hidden[m.id]) lanes.push({ id: m.id, m: m, evs: [] }); });
    var family = { id: '', m: null, evs: [] };
    each(evs, function (e) {
      var placed = false;
      each(lanes, function (l) { if (has(e.memberIds, l.id)) { l.evs.push(e); placed = true; } });
      if (!placed) family.evs.push(e);
    });
    if (family.evs.length || !lanes.length) lanes.unshift(family);
    var startH = 7, endH = 21;
    each(evs, function (e) {
      if (e.allDay) return;
      var s = new Date(e.start), en = new Date(e.end);
      if (ymd(s) === ds) startH = Math.min(startH, s.getHours());
      if (ymd(en) === ds) endH = Math.max(endH, en.getHours() + (en.getMinutes() ? 1 : 0));
      else endH = 24;
      if (ymd(s) !== ds) startH = 0;
    });
    var hasAll = !!filter(evs, function (e) { return e.allDay; }).length;
    var hourPx = rem() * 4, allH = hasAll ? rem() * 2.4 : 0, headH = S.phone ? 0 : rem() * 4.2;
    var h = '<div class="dayv' + (S.phone ? ' single' : '') + '"><div class="heads">';
    each(lanes, function (l) {
      h += '<div class="hd">' + (l.m ? avatar(l.m, 'lg') + '<div class="ellipsis">' + esc(l.m.name) + '</div>' : '<span class="av lg" style="background:var(--surface2);border-color:var(--line)">🏡</span><div>Family</div>') + '</div>';
    });
    h += '</div>';
    if (hasAll) {
      h += '<div class="alld" style="height:' + allH + 'px">';
      each(lanes, function (l) {
        h += '<div class="ac">';
        each(filter(l.evs, function (e) { return e.allDay; }), function (e) {
          h += '<span class="pill" style="background:' + esc(e.color) + ';color:' + ink(e.color) + '" data-a="ev-open" data-x="' + esc(e.id) + '" data-y="' + ds + '">' + esc(e.title) + '</span>';
        });
        h += '</div>';
      });
      h += '</div>';
    }
    var total = (endH - startH) * hourPx;
    var nowD = new Date();
    var scrollTo = ds === todayStr() ? Math.max(0, ((nowD.getHours() - startH) - 1) * hourPx) : 0;
    h += '<div class="grid" style="top:' + (headH + allH) + 'px" data-sk="day-' + ds + '" data-scrollto="' + scrollTo + '"><div class="hours" style="height:' + (total + hourPx * 0.5) + 'px">';
    for (var hr = startH; hr <= endH; hr++) {
      var lab = is24() ? pad(hr % 24) + ':00' : ((hr % 12) || 12) + (hr % 24 < 12 ? 'am' : 'pm');
      h += '<div class="hr" style="top:' + ((hr - startH) * hourPx + hourPx * 0.25) + 'px"><span>' + lab + '</span></div>';
    }
    h += '<div class="lanes" style="top:' + hourPx * 0.25 + 'px">';
    var dayStart = parseYmd(ds).getTime();
    each(lanes, function (l) {
      h += '<div class="lane">';
      var timed = filter(l.evs, function (e) { return !e.allDay; });
      layoutOverlaps(timed);
      each(timed, function (e) {
        var s = Math.max(e.start, dayStart + startH * 3600000), en = Math.min(Math.max(e.end, e.start + 1800000), dayStart + endH * 3600000);
        var top = (s - dayStart - startH * 3600000) / 3600000 * hourPx;
        var ht = Math.max(rem() * 1.6, (en - s) / 3600000 * hourPx - 2);
        var w = 100 / e._cols;
        h += '<div class="blk" style="top:' + top + 'px;height:' + ht + 'px;left:' + (e._col * w) + '%;width:' + w + '%;background:' + rgba(e.color, 0.85) + ';color:' + ink(e.color) + '" data-a="ev-open" data-x="' + esc(e.id) + '" data-y="' + ds + '">' +
          (S.phone && (e.memberIds || []).length ? '<span class="blk-av">' + evAvatars(e) + '</span>' : '') + esc(e.title) + '<div class="tm">' + esc(evTimeLabel(e, ds)) + '</div></div>';
      });
      h += '</div>';
    });
    h += '</div>';
    if (ds === todayStr() && nowD.getHours() >= startH && nowD.getHours() < endH) {
      h += '<div class="now" style="top:' + (((nowD.getHours() - startH) + nowD.getMinutes() / 60) * hourPx + hourPx * 0.25) + 'px"></div>';
    }
    return h + '</div></div></div>';
  }
  function layoutOverlaps(evs) {
    evs.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var cluster = [], colEnds = [], clusterEnd = 0;
    function flush() { each(cluster, function (e) { e._cols = colEnds.length; }); cluster = []; colEnds = []; }
    each(evs, function (e) {
      var end = Math.max(e.end, e.start + 1800000);
      if (cluster.length && e.start >= clusterEnd) flush();
      var placed = false;
      for (var i = 0; i < colEnds.length; i++) if (colEnds[i] <= e.start) { e._col = i; colEnds[i] = end; placed = true; break; }
      if (!placed) { e._col = colEnds.length; colEnds.push(end); }
      cluster.push(e); clusterEnd = Math.max(clusterEnd, end);
    });
    flush();
  }

  function calSchedule(from) {
    var h = '<div class="scroll" data-sk="sched"><div class="sched">', ts = todayStr(), any = false;
    for (var i = 0; i < 30; i++) {
      var d = addDays(from, i), ds = ymd(d), evs = eventsOn(ds, S.cal.hidden);
      if (!evs.length) continue;
      any = true;
      h += '<div class="sd' + (ds === ts ? ' t' : '') + '"><div class="dl" data-a="cal-goto" data-x="' + ds + '"><div class="dn">' + DAYS[d.getDay()] + '</div><div class="dd">' + d.getDate() + '</div><div class="dn">' + MON3[d.getMonth()] + '</div></div><div class="evs">';
      each(evs, function (e) { h += evRow(e, ds); });
      h += '</div></div>';
    }
    if (!any) h += '<div class="empty" style="padding:2rem;text-align:center">Nothing scheduled in the next 30 days</div>';
    return h + '</div></div>';
  }

  // ---- chores
  PAGES.chores = function () {
    var ds = S.choreDate || todayStr(), d = parseYmd(ds), isToday = ds === todayStr();
    var canEdit = settings().tabletEditing.chores !== false;
    var h = header('Chores', S.phone ? '' : (isToday ? 'Today · ' + fmtDateShort(d) : fmtDateLong(d)),
      '<span class="btn icon" data-a="chore-date" data-x="-1">‹</span><span class="btn" data-a="chore-date" data-x="0">' + (S.phone ? (isToday ? 'Today' : fmtDateShort(d)) : 'Today') + '</span><span class="btn icon" data-a="chore-date" data-x="1">›</span>');
    h += '<div class="pc">' + (S.phone ? '<div class="scroll" data-sk="chores-ph"><div class="board ph">' : '<div class="board">');
    var ms = S.data.members;
    if (!ms.length) h += '<div class="empty" style="padding:2rem">Add family members in the admin console.</div>';
    each(ms, function (m) {
      var list = choresFor(m.id, ds);
      var done = filter(list, function (c) { return isDone(c, ds); }).length;
      var pct = list.length ? Math.round(done / list.length * 100) : 0;
      h += '<div class="mcol"><div class="mh">' + avatar(m, 'xl') + '<div class="nm">' + esc(m.name) + '</div>' +
        '<div class="pr"><div style="width:' + pct + '%;background:' + esc(m.color) + '"></div></div><span class="stars">⭐ ' + (m.stars || 0) + '</span></div>' +
        (S.phone ? '<div class="mlist">' : '<div class="scroll" data-sk="mc-' + m.id + '">');
      var lastTod = null;
      each(list, function (c) {
        var tod = c.timeOfDay || 'anytime';
        if (tod !== lastTod && list.length > 2) { h += '<div class="tod">' + TOD_LABEL[tod] + '</div>'; lastTod = tod; }
        var dn = isDone(c, ds);
        h += '<div class="chore' + (dn ? ' done' : '') + '" data-a="chore-toggle" data-x="' + c.id + '" data-y="' + ds + '">' +
          '<span class="ci">' + esc(c.icon || '•') + '</span><span class="ct">' + esc(c.title) + (c.stars ? '<span class="cs">⭐ ' + c.stars + '</span>' : '') + '</span>' +
          '<span class="check' + (dn ? ' on' : '') + '" style="' + (dn ? 'background:' + esc(m.color) + ';border-color:' + esc(m.color) : 'border-color:' + rgba(m.color, 0.45)) + '">✓</span></div>';
      });
      if (list.length && done === list.length) h += '<div class="alldone"><div>🎉</div>All done!</div>';
      if (!list.length) h += '<div class="empty" style="text-align:center">Nothing today</div>';
      if (canEdit) h += '<div class="empty" style="text-align:center;font-size:1.4rem;opacity:.4" data-a="chore-new" data-x="' + m.id + '">＋</div>';
      h += '</div></div>';
    });
    return h + (S.phone ? '</div></div></div>' : '</div></div>');
  };

  // ---- rewards
  PAGES.rewards = function () {
    var h = header('Rewards', '', '');
    h += '<div class="pc"><div class="scroll" data-sk="rw" style="padding-right:.6rem"><div class="rw-members">';
    each(S.data.members, function (m) {
      h += '<div class="rw-m">' + avatar(m, 'xl') + '<div class="nm">' + esc(m.name) + '</div><div class="sc">⭐ ' + (m.stars || 0) + '</div></div>';
    });
    h += '</div><div class="sec-h">Redeem stars</div><div class="rw-grid">';
    each(S.data.rewards, function (r) {
      var who = r.memberId ? member(r.memberId) : null;
      h += '<div class="rw" data-a="reward-open" data-x="' + r.id + '"><div class="ic">' + esc(r.icon || '🎁') + '</div><div class="tt">' + esc(r.title) + '</div>' +
        '<span class="cost">⭐ ' + (r.cost || 0) + '</span>' + (who ? '<div class="who">for ' + esc(who.name) + '</div>' : '') + '</div>';
    });
    if (!S.data.rewards.length) h += '<div class="empty" style="padding:0 .6rem">Add rewards in the admin console.</div>';
    h += '</div>';
    var recent = S.data.redemptions.slice(-8).reverse();
    if (recent.length) {
      h += '<div class="sec-h">Recently redeemed</div><div style="padding:0 1rem 2rem">';
      each(recent, function (x) {
        var m = member(x.memberId);
        h += '<div class="st-row">' + avatar(m) + '<span class="n">' + esc(m ? m.name : '?') + ' — ' + esc(x.rewardTitle) + '</span><span class="muted">' + timeAgo(x.at) + '</span></div>';
      });
      h += '</div>';
    }
    return h + '</div></div>';
  };

  // ---- meals
  PAGES.meals = function () {
    var ws = S.mealWeek || startOfWeek(today()), ts = todayStr();
    var e = addDays(ws, 6);
    var shop = settings().tabletEditing.lists !== false ? '<span class="btn" data-a="meal-shop">🛒 Shop</span>' : '';
    var range = MON3[ws.getMonth()] + ' ' + ws.getDate() + ' – ' + MON3[e.getMonth()] + ' ' + e.getDate();
    if (S.phone) {
      return header('Meals', '', shop) + '<div class="ph-bar"><span class="btn icon" data-a="meal-week" data-x="-1">‹</span><span class="title">' + range + '</span><span class="btn icon" data-a="meal-week" data-x="1">›</span>' +
        (S.mealWeek ? '<span class="btn small" data-a="meal-week" data-x="0">This week</span>' : '') + '</div>' + mealsPhone(ws);
    }
    var h = header('Meals', range, shop +
      '<span class="btn icon" data-a="meal-week" data-x="-1">‹</span><span class="btn" data-a="meal-week" data-x="0">This week</span><span class="btn icon" data-a="meal-week" data-x="1">›</span>');
    h += '<div class="pc"><div class="meals"><div class="mrow hd"><div class="lab"></div>';
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i);
      h += '<div class="dh' + (ymd(d) === ts ? ' t' : '') + '"><div class="dn">' + DAYS[d.getDay()] + '</div><div class="dd">' + d.getDate() + '</div></div>';
    }
    h += '</div>';
    each(settings().mealSlots, function (slot) {
      h += '<div class="mrow"><div class="lab">' + esc(slot) + '</div>';
      for (var i = 0; i < 7; i++) {
        var ds = ymd(addDays(ws, i));
        var ms = filter(S.data.meals, function (m) { return m.date === ds && m.slot === slot; });
        h += '<div class="mc' + (ds === ts ? ' t' : '') + '" data-a="meal-open" data-x="' + ds + '" data-y="' + esc(slot) + '">';
        each(ms, function (m) { h += mealItem(m); });
        if (!ms.length) h += '<div class="add">＋</div>';
        h += '</div>';
      }
      h += '</div>';
    });
    return h + '</div></div>';
  };

  function mealItem(m) {
    var r = m.recipeId ? recipeSum(m.recipeId) : null;
    return '<div class="mi' + (r ? ' rec' : '') + '" data-a="meal-edit" data-x="' + m.id + '">' + (r ? recipeThumb(r, 'sm') : '') + '<span>' + esc(m.title) + '</span></div>';
  }
  function mealsPhone(ws) {
    var ts = todayStr(), h = '<div class="pc"><div class="scroll" data-sk="meals-ph-' + ymd(ws) + '" data-scrollsel=".ph-day.t"><div class="ph-days">';
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i), ds = ymd(d);
      h += '<div class="ph-day' + (ds === ts ? ' t' : '') + '"><div class="ph-dh">' + (ds === ts ? 'Today · ' : '') + fmtDateLong(d) + '</div>';
      each(settings().mealSlots, function (slot) {
        var ms = filter(S.data.meals, function (m) { return m.date === ds && m.slot === slot; });
        h += '<div class="ph-slot" data-a="meal-open" data-x="' + ds + '" data-y="' + esc(slot) + '"><span class="lab">' + esc(slot) + '</span><span class="v">';
        each(ms, function (m) { h += mealItem(m); });
        if (!ms.length) h += '<span class="add">＋ Add</span>';
        h += '</span></div>';
      });
      h += '</div>';
    }
    return h + '</div></div></div>';
  }

  // ---- lists
  PAGES.lists = function () {
    var lists = S.data.lists;
    if (!S.listId || !byId(lists, S.listId)) S.listId = lists[0] ? lists[0].id : null;
    var l = byId(lists, S.listId);
    var h = header('Lists', '', l && filter(l.items, function (i) { return i.done; }).length ? '<span class="btn" data-a="list-clear" data-x="' + l.id + '">Clear completed</span>' : '');
    h += '<div class="pc"><div class="lists"><div class="side"><div class="scroll">';
    each(lists, function (x) {
      var open = filter(x.items, function (i) { return !i.done; }).length;
      h += '<div class="lb' + (x.id === S.listId ? ' on' : '') + '" data-a="list-sel" data-x="' + x.id + '"><span class="ic">' + esc(x.icon || '📝') + '</span><span class="n ellipsis">' + esc(x.name) + '</span><span class="c">' + open + '</span></div>';
    });
    if (!lists.length) h += '<div class="empty">Create lists in the admin console.</div>';
    h += '</div></div><div class="main">';
    if (l) {
      h += '<div class="card" style="display:flex;flex-direction:column">';
      if (settings().tabletEditing.lists !== false) h += '<form class="addrow" data-f="list-add" data-x="' + l.id + '" action="#"><input type="text" id="list-input" data-list="' + l.id + '" placeholder="Add to ' + esc(l.name) + '…" autocomplete="off" autocorrect="on" enterkeyhint="done"><span class="btn primary add-btn" data-a="list-add" data-x="' + l.id + '" data-keepfocus="1">Add</span></form>';
      h += '<div style="flex:1;position:relative"><div class="scroll" data-sk="list-' + l.id + '" style="padding:0 1rem 1rem">';
      var items = l.items.slice().sort(function (a, b) { return (a.done ? 1 : 0) - (b.done ? 1 : 0); });
      each(items, function (it) {
        var m = member(it.memberId);
        h += '<div class="li' + (it.done ? ' done' : '') + '"><span class="check' + (it.done ? ' on' : '') + '" style="' + (it.done ? 'background:' + esc(l.color) + ';border-color:' + esc(l.color) : 'border-color:' + rgba(l.color || '#888', 0.5)) + '" data-a="item-toggle" data-x="' + l.id + '" data-y="' + it.id + '">✓</span>' +
          '<span class="t" data-a="item-toggle" data-x="' + l.id + '" data-y="' + it.id + '">' + esc(it.text) + '</span>' + (m ? avatar(m) : '') +
          (settings().tabletEditing.lists !== false ? '<span class="del" data-a="item-del" data-x="' + l.id + '" data-y="' + it.id + '">×</span>' : '') + '</div>';
      });
      if (!items.length) h += '<div class="empty" style="padding-top:1rem">This list is empty.</div>';
      h += '</div></div></div>';
    }
    return h + '</div></div></div>';
  };

  // ---- photos
  // ---- photos: grid of thumbnails; tap one for full view ----
  PAGES.photos = function () {
    var ps = S.data.photos;
    if (!ps.length) return header('Photos') + '<div class="pc"><div class="empty" style="padding:2rem">No photos yet. Upload some in the admin console.</div></div>';
    var h = header('Photos', ps.length + ' photo' + (ps.length === 1 ? '' : 's'), '<span class="btn" data-a="saver-start">▶ Slideshow</span>');
    h += '<div class="pc"><div class="scroll ph-grid-wrap" data-sk="photos" id="ph-grid-wrap"><div class="ph-grid">';
    each(ps, function (p, i) {
      h += '<div class="ph-tile" data-a="pv-open" data-x="' + i + '"><div class="ph-thumb" data-bg="' + esc(p.thumb || p.url) + '"></div></div>';
    });
    return h + '</div></div></div>';
  };
  // Load thumbnails only as they come near the screen (old iPads have little memory).
  function loadVisibleThumbs() {
    var wrap = $('ph-grid-wrap'); if (!wrap) return;
    var top = wrap.scrollTop - wrap.clientHeight, bottom = wrap.scrollTop + wrap.clientHeight * 2;
    each(toArr(wrap.querySelectorAll('.ph-thumb[data-bg]')), function (el) {
      var t = el.parentNode.offsetTop;
      if (t + el.parentNode.offsetHeight >= top && t <= bottom) {
        el.style.backgroundImage = 'url(' + el.getAttribute('data-bg') + ')';
        el.removeAttribute('data-bg');
      }
    });
  }
  var thumbScrollTimer = null;
  document.addEventListener('scroll', function (e) {
    if (e.target && e.target.id === 'ph-grid-wrap') { clearTimeout(thumbScrollTimer); thumbScrollTimer = setTimeout(loadVisibleThumbs, 60); }
  }, true);

  // Full view
  var PV = { i: -1, bare: false };
  function viewerRoot() {
    var r = $('viewer-root');
    if (!r) { r = document.createElement('div'); r.id = 'viewer-root'; document.body.appendChild(r); }
    return r;
  }
  function openViewer(i) {
    PV.i = +i; PV.bare = false;
    viewerRoot().innerHTML = '<div class="pv" id="pv">' +
      '<div class="pv-img" id="pv-img" data-a="pv-toggle"></div><div class="pv-img pv-full" id="pv-full" data-a="pv-toggle"></div>' +
      '<div class="pv-ui"><div class="pv-top"><span class="pv-btn pv-close" data-a="pv-close" aria-label="Back to all photos">✕</span>' +
      '<span class="pv-count" id="pv-count"></span></div>' +
      '<span class="pv-btn pv-prev" data-a="pv-step" data-x="-1" aria-label="Previous photo">‹</span>' +
      '<span class="pv-btn pv-next" data-a="pv-step" data-x="1" aria-label="Next photo">›</span>' +
      '<div class="pv-cap" id="pv-cap"></div></div></div>';
    var pv = $('pv'), sx = 0, sy = 0;
    pv.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, false);
    pv.addEventListener('touchend', function (e) {
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) stepViewer(dx < 0 ? 1 : -1);
    }, false);
    showViewerPhoto();
  }
  function showViewerPhoto() {
    var ps = S.data.photos;
    if (!ps.length || !$('pv')) { closeViewer(); return; }
    PV.i = (PV.i + ps.length) % ps.length;
    var p = ps[PV.i], idx = PV.i;
    // thumbnail at once, full photo when it has loaded
    $('pv-img').style.backgroundImage = 'url(' + (p.thumb || p.url) + ')';
    var full = $('pv-full'); full.className = 'pv-img pv-full'; full.style.backgroundImage = '';
    var img = new Image();
    img.onload = function () { if (PV.i === idx && $('pv-full')) { full.style.backgroundImage = 'url(' + p.url + ')'; full.className = 'pv-img pv-full on'; } };
    img.src = p.url;
    $('pv-count').innerHTML = (PV.i + 1) + ' of ' + ps.length;
    var cap = $('pv-cap'); cap.innerHTML = esc(p.caption || ''); cap.style.display = p.caption ? '' : 'none';
    // get the neighbours ready so ‹ › feel instant
    each([1, -1], function (d) { var n = ps[(PV.i + d + ps.length) % ps.length]; if (n) { var pre = new Image(); pre.src = n.url; } });
    var one = ps.length < 2;
    each(toArr(document.querySelectorAll('.pv-prev, .pv-next')), function (b) { b.style.display = one ? 'none' : ''; });
  }
  function stepViewer(d) { PV.i += d; showViewerPhoto(); }
  function closeViewer() { PV.i = -1; var r = $('viewer-root'); if (r) r.innerHTML = ''; }
  document.addEventListener('keydown', function (e) {
    if (PV.i < 0 || !$('pv')) return;
    var k = e.keyCode;
    if (k === 37) { stepViewer(-1); e.preventDefault(); }
    else if (k === 39 || k === 32) { stepViewer(1); e.preventDefault(); }
    else if (k === 27) { closeViewer(); e.preventDefault(); }
  }, false);

  // ------------------------------------------------------------------ modals
  function openModal(o) {
    S.modal = o;
    var h = '<div class="modal-bg" data-a="modal-bg"><div class="modal' + (o.wide ? ' wide' : '') + '" id="modal"><div class="mhd"><h2>' + esc(o.title) + '</h2><span class="btn ghost icon" data-a="modal-close">✕</span></div>' +
      '<div class="mbd">' + o.body + '</div>';
    if (o.buttons && o.buttons.length) {
      h += '<div class="mft">';
      var left = filter(o.buttons, function (b) { return b.left; }), right = filter(o.buttons, function (b) { return !b.left; });
      if (left.length) h += '<span class="left">' + map(left, btnHtml).join('') + '</span>';
      h += map(right, btnHtml).join('') + '</div>';
    }
    $('modal-root').innerHTML = h + '</div></div>';
    if (o.mount) o.mount();
  }
  function btnHtml(b) { return '<span class="btn ' + (b.cls || '') + '" data-a="' + b.a + '"' + (b.x ? ' data-x="' + esc(b.x) + '"' : '') + '>' + esc(b.label) + '</span>'; }
  function closeModal() {
    closeEmoji();
    if (S.modal && S.modal.onClose) { try { S.modal.onClose(); } catch (e) {} }
    S.modal = null; $('modal-root').innerHTML = '';
    if (S.pendingRender) requestRender();
  }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function picked(group) {
    return map(toArr(document.querySelectorAll('[data-g="' + group + '"].on')), function (el) { return el.getAttribute('data-v'); });
  }
  function memberPicks(group, selected, multi) {
    return map(S.data.members, function (m) {
      return '<span class="pick' + (has(selected, m.id) ? ' on' : '') + '" data-a="' + (multi ? 'pick' : 'pick-one') + '" data-g="' + group + '" data-v="' + m.id + '">' + avatar(m) + esc(m.name) + '</span>';
    }).join('');
  }

  function requirePin(cb) {
    if (!settings().hasPin) { cb(''); return; }
    var pin = '';
    function dots() {
      var h = ''; for (var i = 0; i < Math.max(4, pin.length); i++) h += '<i class="' + (i < pin.length ? 'on' : '') + '"></i>';
      $('pin-dots').innerHTML = h;
    }
    var keys = '';
    each(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '✓'], function (k, i) {
      keys += '<span data-a="pin-key" data-x="' + k + '">' + k + '</span>' + (i % 3 === 2 ? '<br>' : '');
    });
    openModal({ title: 'Parent PIN', body: '<div class="pin-dots" id="pin-dots"></div><div class="pin-pad">' + keys + '</div>', mount: dots });
    S.modal.pinKey = function (k) {
      if (k === 'C') pin = '';
      else if (k === '✓') {
        req('POST', '/api/verify-pin', { pin: pin }, function (err, d) {
          if (d && d.ok) { closeModal(); cb(pin); }
          else { pin = ''; dots(); var m = $('modal'); m.className = m.className.replace(' shake', ''); void m.offsetWidth; m.className += ' shake'; }
        });
        return;
      } else if (pin.length < 8) pin += k;
      dots();
    };
  }

  // Event detail / editor
  function openEvent(id, ds) {
    var e = findEvent(id);
    if (!e) return;
    var rows = '<div class="detail-row"><span class="k">🕒</span><span class="v">' + esc(fmtDateLong(e.allDay ? parseYmd(e.startDate) : new Date(e.start))) + '<br>' + esc(evTimeLabel(e)) + '</span></div>';
    if (e.location) rows += '<div class="detail-row"><span class="k">📍</span><span class="v">' + esc(e.location) + '</span></div>';
    if ((e.memberIds || []).length) rows += '<div class="detail-row"><span class="k">👥</span><span class="v">' + map(e.memberIds, function (mid) { var m = member(mid); return m ? avatar(m) + ' ' + esc(m.name) : ''; }).join('&nbsp;&nbsp; ') + '</span></div>';
    rows += '<div class="detail-row"><span class="k">📅</span><span class="v"><span style="color:' + esc(e.color) + '">●</span> ' + esc(e.calendarName || '') + '</span></div>';
    if (e.notes) rows += '<div class="detail-row"><span class="k">📝</span><span class="v">' + esc(String(e.notes).slice(0, 1500)) + '</span></div>';
    var btns = [{ label: 'Close', a: 'modal-close' }];
    if (e.editable && settings().tabletEditing.events !== false) {
      btns = [{ label: 'Delete', a: 'ev-del', cls: 'danger', left: true }, { label: 'Close', a: 'modal-close' }, { label: 'Edit', a: 'ev-edit', cls: 'primary' }];
    }
    openModal({ title: e.title, body: rows, buttons: btns });
    S.modal.ev = e;
  }

  function eventForm(e, ds) {
    var allDay = e ? e.allDay : false;
    var sDate, sTime, eDate, eTime;
    if (e && !e.allDay) {
      var s = new Date(e.start), en = new Date(e.end);
      sDate = ymd(s); sTime = pad(s.getHours()) + ':' + pad(s.getMinutes()); eDate = ymd(en); eTime = pad(en.getHours()) + ':' + pad(en.getMinutes());
    } else if (e && e.allDay) {
      sDate = e.startDate; eDate = ymd(addDays(parseYmd(e.endDate), -1)); sTime = '09:00'; eTime = '10:00';
    } else {
      var now = new Date(), hr = Math.min(22, now.getHours() + 1);
      sDate = ds || todayStr(); eDate = sDate; sTime = pad(hr) + ':00'; eTime = pad(hr + 1) + ':00';
    }
    var rep = e ? (e.repeat || 'none') : 'none';
    var body = '<div class="fld"><label>Title</label><input type="text" id="f-title" value="' + esc(e ? e.title : '') + '" placeholder="Soccer practice"></div>' +
      '<div class="fld"><label>All day &nbsp;<span class="toggle' + (allDay ? ' on' : '') + '" id="f-allday" data-a="toggle-allday"></span></label></div>' +
      '<div class="fld-row"><div class="fld"><label>Starts</label><input type="date" id="f-sdate" value="' + sDate + '"></div>' +
      '<div class="fld js-time-f' + (allDay ? ' hidden' : '') + '"><label>&nbsp;</label><input type="time" id="f-stime" value="' + sTime + '"></div></div>' +
      '<div class="fld-row"><div class="fld"><label>Ends</label><input type="date" id="f-edate" value="' + eDate + '"></div>' +
      '<div class="fld js-time-f' + (allDay ? ' hidden' : '') + '"><label>&nbsp;</label><input type="time" id="f-etime" value="' + eTime + '"></div></div>' +
      '<div class="fld"><label>Who</label>' + memberPicks('ev-m', e ? e.memberIds : [], true) + '</div>' +
      '<div class="fld"><label>Repeat</label><select id="f-repeat">' + map([['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year']], function (o) {
        return '<option value="' + o[0] + '"' + (rep === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="fld"><label>Location</label><input type="text" id="f-loc" value="' + esc(e ? e.location : '') + '"></div>' +
      '<div class="fld"><label>Notes</label><textarea id="f-notes">' + esc(e ? e.notes : '') + '</textarea></div>';
    openModal({
      title: e ? 'Edit event' : 'New event', body: body,
      buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Save', a: 'ev-save', cls: 'primary' }]
    });
    S.modal.editId = e ? e.eventId : null;
  }
  function saveEvent() {
    var title = val('f-title').replace(/^\s+|\s+$/g, '');
    if (!title) { toast('Please add a title'); return; }
    var allDay = $('f-allday').className.indexOf('on') !== -1;
    var body = { title: title, allDay: allDay, memberIds: picked('ev-m'), repeat: val('f-repeat'), location: val('f-loc'), notes: val('f-notes') };
    if (allDay) { body.startDate = val('f-sdate'); body.endDate = val('f-edate') || body.startDate; }
    else {
      body.start = localMs(val('f-sdate'), val('f-stime'));
      body.end = localMs(val('f-edate') || val('f-sdate'), val('f-etime'));
      if (!body.start) { toast('Please pick a start time'); return; }
    }
    var id = S.modal.editId;
    closeModal();
    act(id ? 'PUT' : 'POST', '/api/events' + (id ? '/' + id : ''), body, id ? 'Event updated' : 'Event added');
  }
  function localMs(ds, hm) {
    if (!ds) return 0;
    var d = parseYmd(ds), p = String(hm || '00:00').split(':');
    d.setHours(+p[0] || 0, +p[1] || 0, 0, 0);
    return d.getTime();
  }

  function openMeal(ds, slot, mealId) {
    var m = mealId ? byId(S.data.meals, mealId) : null;
    var rec = m && m.recipeId ? recipeSum(m.recipeId) : null;
    if (settings().tabletEditing.meals === false) {
      if (rec) { openRecipe(rec.id); return; }
      if (m) openModal({ title: m.title, body: '<div class="detail-row"><span class="v">' + esc(m.notes || '') + '</span></div>', buttons: [{ label: 'Close', a: 'modal-close' }] });
      return;
    }
    var existing = !m ? filter(S.data.meals, function (x) { return x.date === ds && x.slot === slot; }) : [];
    var recipes = (S.data.recipes || []).slice().sort(function (a, b) { return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (a.title < b.title ? -1 : 1); });
    var curRid = m ? (m.recipeId || '') : '';
    var body = '';
    if (existing.length) {
      body += '<div class="fld"><label>Already planned</label>' + map(existing, function (x) { return '<span class="pick plain" data-a="meal-edit" data-x="' + x.id + '">' + esc(x.title) + ' ✎</span>'; }).join('') + '</div>';
    }
    if (rec) body += '<div class="mr-linked" data-a="meal-open-recipe" data-x="' + rec.id + '">' + recipeThumb(rec) + '<span class="t">' + esc(rec.title) + '<small>Tap to open the recipe</small></span><span class="go">›</span></div>';
    body += '<div class="fld"><label>' + esc((m ? m.slot : slot) + ' · ' + fmtDateShort(parseYmd(m ? m.date : ds))) + '</label><input type="text" id="f-meal" value="' + esc(m ? m.title : '') + '" placeholder="Type a meal, or pick a recipe below"></div>';
    if (recipes.length) {
      body += '<div class="fld"><label>Pick from your recipes</label>' + (recipes.length > 6 ? '<input type="search" id="f-mrq" placeholder="Search recipes" autocomplete="off" style="margin-bottom:.5rem">' : '') + '<div class="mr-list">';
      each(recipes, function (r) {
        body += '<div class="mr-opt' + (r.id === curRid ? ' on' : '') + '" data-a="meal-recipe" data-x="' + r.id + '" data-t="' + esc((r.title + ' ' + (r.tags || []).join(' ')).toLowerCase()) + '">' + recipeThumb(r) +
          '<span class="t">' + esc(r.title) + (r.totalTime ? '<small>⏱ ' + fmtMins(r.totalTime) + '</small>' : '') + '</span>' + (r.favorite ? '<span>❤️</span>' : '') + '</div>';
      });
      body += '</div></div>';
    } else if (canEditRecipes()) {
      body += '<div class="hint" style="margin-bottom:.8rem">Tip: save recipes in the Recipes tab to plan meals with one tap and build shopping lists automatically.</div>';
    }
    body += '<div class="fld"><label>Notes</label><textarea id="f-mnotes">' + esc(m ? m.notes : '') + '</textarea></div>';
    var btns = [{ label: 'Cancel', a: 'modal-close' }, { label: m ? 'Save' : 'Add', a: 'meal-save', cls: 'primary' }];
    if (m) btns.unshift({ label: 'Delete', a: 'meal-del', cls: 'danger', left: true });
    openModal({ title: m ? 'Edit meal' : 'Plan a meal', body: body, buttons: btns });
    S.modal.meal = { id: m ? m.id : null, date: m ? m.date : ds, slot: m ? m.slot : slot, recipeId: curRid };
  }

  // ------------------------------------------------------------------ actions
  var A = {};

  // ------------------------------------------------------------------ recipes
  var RC = { open: null, cache: {}, q: '', tag: '', mult: 1, servings: null, have: {}, step: -1, draft: null, file: null };
  function recipeSum(id) { return byId(S.data.recipes || [], id); }
  function canEditRecipes() { return settings().tabletEditing.recipes !== false; }
  function fmtMins(m) {
    if (!m) return '';
    var h = Math.floor(m / 60), mm = m % 60;
    return h ? h + ' hr' + (mm ? ' ' + mm + ' min' : '') : mm + ' min';
  }
  function recipeThumb(r, cls) {
    if (r && r.image) return '<span class="rthumb ' + (cls || '') + '" style="background-image:url(' + esc(r.image) + ')"></span>';
    return '<span class="rthumb emoji ' + (cls || '') + '">' + esc((r && r.icon) || '🍽️') + '</span>';
  }
  function loadRecipe(id, cb) {
    req('GET', '/api/recipes/' + id, null, function (err, r) {
      if (err) { toast('⚠️ ' + err); return; }
      RC.cache[id] = r; cb && cb(r);
    });
  }

  // ---- quantity scaling ("1 1/2 cups" x2 -> "3 cups")
  var UFRAC = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅕': 0.2 };
  function parseQty(s) {
    s = s.replace(/^\s+|\s+$/g, '');
    var total = 0, parts = s.split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], n;
      if (UFRAC[p] !== undefined) n = UFRAC[p];
      else if (/^\d+\/\d+$/.test(p)) { var f = p.split('/'); n = +f[0] / +f[1]; }
      else if (/^\d+[½⅓⅔¼¾⅛⅜⅝⅞⅕]$/.test(p)) n = +p.slice(0, -1) + UFRAC[p.slice(-1)];
      else n = parseFloat(p);
      if (isNaN(n)) return NaN;
      total += n;
    }
    return total;
  }
  function fmtQty(n) {
    if (n <= 0) return '0';
    var whole = Math.floor(n + 1e-6), frac = n - whole;
    var fr = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
    var best = fr[0], bd = 9;
    each(fr, function (f) { var d = Math.abs(frac - f[0]); if (d < bd) { bd = d; best = f; } });
    if (bd > 0.06) return String(Math.round(n * 100) / 100);
    if (best[0] === 1) { whole += 1; best = fr[0]; }
    return (whole ? whole + (best[1] ? ' ' : '') : '') + (best[1] || (whole ? '' : '0'));
  }
  var QTY_RE = /^(\s*)((?:\d+\s+)?(?:\d+\/\d+|\d*\.?\d+[½⅓⅔¼¾⅛⅜⅝⅞⅕]?|[½⅓⅔¼¾⅛⅜⅝⅞⅕])(?:\s+(?:\d+\/\d+|[½⅓⅔¼¾⅛⅜⅝⅞⅕]))?)(\s*(?:-|–|to)\s*((?:\d+\s+)?(?:\d+\/\d+|\d*\.?\d+|[½⅓⅔¼¾⅛⅜⅝⅞⅕])))?/;
  function scaleLine(line, k) {
    if (k === 1) return esc(line);
    var m = QTY_RE.exec(line);
    if (!m) return esc(line);
    var a = parseQty(m[2]); if (isNaN(a)) return esc(line);
    var q = fmtQty(a * k);
    if (m[3]) { var b = parseQty(m[4]); if (!isNaN(b)) q += '–' + fmtQty(b * k); }
    return m[1] + '<b class="qty">' + esc(q) + '</b>' + esc(line.slice(m[0].length));
  }
  function recipeFactor(r) {
    if (r.servings && RC.servings) return RC.servings / r.servings;
    return RC.mult;
  }

  PAGES.recipes = function () {
    if (RC.open) return recipeDetail(RC.open);
    var all = S.data.recipes || [];
    var tags = {};
    each(all, function (r) { each(r.tags || [], function (t) { var k = t.toLowerCase(); tags[k] = (tags[k] || 0) + 1; }); });
    var tagList = Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; }).slice(0, 14);
    var right = '<span class="rc-search"><input type="search" id="rc-q" placeholder="Search recipes" value="' + esc(RC.q) + '" autocomplete="off"></span>' +
      (canEditRecipes() ? '<span class="btn primary" data-a="rc-add">＋ Add</span>' : '');
    var h = header('Recipes', all.length ? all.length + ' saved' : '', right);
    h += '<div class="pc"><div class="scroll" data-sk="rc-list"><div class="rc-wrap">';
    if (tagList.length) {
      h += '<div class="rc-tags hscroll"><span class="chip' + (!RC.tag ? ' on' : '') + '" data-a="rc-tag" data-x="">All</span>' +
        (filter(all, function (r) { return r.favorite; }).length ? '<span class="chip' + (RC.tag === '__fav' ? ' on' : '') + '" data-a="rc-tag" data-x="__fav">❤️ Favorites</span>' : '');
      each(tagList, function (t) { h += '<span class="chip' + (RC.tag === t ? ' on' : '') + '" data-a="rc-tag" data-x="' + esc(t) + '">' + esc(t) + '</span>'; });
      h += '</div>';
    }
    h += '<div class="rc-grid" id="rc-grid">' + recipeCards() + '</div></div></div></div>';
    return h;
  };
  function recipeCards() {
    var q = RC.q.toLowerCase(), h = '';
    var list = filter(S.data.recipes || [], function (r) {
      if (RC.tag === '__fav' && !r.favorite) return false;
      if (RC.tag && RC.tag !== '__fav' && !find(r.tags || [], function (t) { return t.toLowerCase() === RC.tag; })) return false;
      if (q && (r.title + ' ' + (r.tags || []).join(' ') + ' ' + (r.source || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    list.sort(function (a, b) { return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (a.title < b.title ? -1 : 1); });
    each(list, function (r) {
      var meta = [];
      if (r.totalTime) meta.push('⏱ ' + fmtMins(r.totalTime));
      if (r.servings) meta.push('🍽 ' + r.servings);
      h += '<div class="rc-card" data-a="rc-open" data-x="' + r.id + '">' + recipeThumb(r, 'big') +
        (r.favorite ? '<span class="rc-fav">❤️</span>' : '') +
        '<div class="rc-t">' + esc(r.title) + '</div><div class="rc-m">' + esc(meta.join('  ·  ') || r.source || '') + '</div></div>';
    });
    if (!list.length) {
      h = '<div class="rc-empty"><div>📖</div>' + ((S.data.recipes || []).length ? 'No recipes match.' :
        'No recipes yet.' + (canEditRecipes() ? '<br><span class="btn primary" data-a="rc-add" style="margin:1rem 0 0">＋ Add your first recipe</span>' : '')) + '</div>';
    }
    return h;
  }

  function recipeDetail(id) {
    var r = RC.cache[id];
    if (!r) {
      loadRecipe(id, function () { requestRender(); });
      return header('Recipe', '', '<span class="btn" data-a="rc-back">‹ Recipes</span>') + '<div class="pc"><div class="empty" style="padding:2rem">Loading…</div></div>';
    }
    var k = recipeFactor(r);
    var tools = '<span class="btn" data-a="rc-back">‹ Recipes</span>';
    var fav = '<span class="btn icon" data-a="rc-fav" data-x="' + r.id + '">' + (r.favorite ? '❤️' : '🤍') + '</span>';
    var actions = (settings().tabletEditing.meals !== false ? '<span class="btn" data-a="rc-plan" data-x="' + r.id + '">📅 Plan meal</span>' : '') +
      (settings().tabletEditing.lists !== false && r.ingredients.length ? '<span class="btn" data-a="rc-tolist" data-x="' + r.id + '">🛒 Add to list</span>' : '') +
      (canEditRecipes() ? '<span class="btn" data-a="rc-edit" data-x="' + r.id + '">✏️ Edit</span>' : '');
    // Phones: big labelled buttons under the title instead of a crowded toolbar.
    var h = '<div class="ph rc-top">' + tools + '<div class="grow"></div>' + fav + (S.phone ? '' : actions) + '</div>';
    h += '<div class="pc"><div class="scroll" data-sk="rc-' + r.id + '"><div class="rc-detail">';
    h += '<div class="rc-hero">' + (r.image ? '<div class="rc-img" style="background-image:url(' + esc(r.image) + ')"></div>' : '<div class="rc-img emoji">' + esc(r.icon || '🍽️') + '</div>') +
      '<div class="rc-head"><h1>' + esc(r.title) + '</h1>' + (r.description ? '<p class="rc-desc">' + esc(r.description) + '</p>' : '') +
      (S.phone && actions ? '<div class="rc-actions">' + actions + '</div>' : '') + '<div class="rc-pills">';
    if (r.prepTime) h += '<span class="rc-pill">Prep <b>' + fmtMins(r.prepTime) + '</b></span>';
    if (r.cookTime) h += '<span class="rc-pill">Cook <b>' + fmtMins(r.cookTime) + '</b></span>';
    if (r.totalTime) h += '<span class="rc-pill">Total <b>' + fmtMins(r.totalTime) + '</b></span>';
    if (r.source) h += '<span class="rc-pill">' + (r.url ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.source) + ' ↗</a>' : esc(r.source)) + '</span>';
    h += '</div>';
    // servings / scaling control
    if (r.servings) {
      var sv = RC.servings || r.servings;
      h += '<div class="rc-scale"><span class="lab">Servings</span><span class="btn icon" data-a="rc-serv" data-x="-1">−</span><b>' + sv + '</b><span class="btn icon" data-a="rc-serv" data-x="1">＋</span>' +
        (sv !== r.servings ? '<span class="btn small ghost" data-a="rc-serv" data-x="0">Reset</span>' : '') + '</div>';
    } else {
      h += '<div class="rc-scale"><span class="lab">Amount</span><span class="seg">' + map([[0.5, '½×'], [1, '1×'], [2, '2×'], [3, '3×']], function (x) {
        return '<span class="' + (RC.mult === x[0] ? 'on' : '') + '" data-a="rc-mult" data-x="' + x[0] + '">' + x[1] + '</span>';
      }).join('') + '</span></div>';
    }
    h += '</div></div>';
    h += '<div class="rc-cols"><div class="rc-ing"><h2>Ingredients</h2>';
    if (!r.ingredients.length) h += '<div class="empty">No ingredients listed.</div>';
    each(r.ingredients, function (line, i) {
      if (line.indexOf('## ') === 0) { h += '<div class="rc-sec">' + esc(line.slice(3)) + '</div>'; return; }
      var on = !!RC.have[r.id + ':' + i];
      h += '<div class="rc-li' + (on ? ' done' : '') + '" data-a="rc-have" data-x="' + i + '"><span class="check' + (on ? ' on' : '') + '">✓</span><span class="t">' + scaleLine(line, k) + '</span></div>';
    });
    h += '</div><div class="rc-steps"><h2>Steps</h2>';
    if (!r.steps.length) h += '<div class="empty">No steps listed.' + (r.url ? ' See the original recipe.' : '') + '</div>';
    var n = 0;
    each(r.steps, function (st, i) {
      if (st.indexOf('## ') === 0) { h += '<div class="rc-sec">' + esc(st.slice(3)) + '</div>'; return; }
      n++;
      h += '<div class="rc-step' + (RC.step === i ? ' cur' : '') + '" data-a="rc-step" data-x="' + i + '"><span class="num">' + n + '</span><span class="t">' + esc(st) + '</span></div>';
    });
    h += '</div></div>';
    if (r.notes) h += '<div class="rc-notes"><h2>Notes</h2><div>' + esc(r.notes) + '</div></div>';
    var planned = filter(S.data.meals, function (m) { return m.recipeId === r.id && m.date >= todayStr(); });
    if (planned.length) h += '<div class="rc-notes"><h2>On the meal plan</h2><div>' + map(planned, function (m) { return '📅 ' + fmtDateShort(parseYmd(m.date)) + ' · ' + esc(m.slot); }).join('<br>') + '</div></div>';
    if (canEditRecipes()) h += '<div style="text-align:center;padding:1.5rem 0 2rem"><span class="btn danger" data-a="rc-del" data-x="' + r.id + '">Delete recipe</span></div>';
    return h + '</div></div></div>';
  }
  function openRecipe(id) {
    if (RC.open !== id) { RC.servings = null; RC.mult = 1; RC.step = -1; }
    RC.open = id; S.page = 'recipes';
    loadRecipe(id, function () { if (RC.open === id) requestRender(); });
    render();
  }

  // ---- add / import / edit
  // One box: paste a recipe link OR the recipe's text; Prisma Sky works out which.
  function recipeAddChooser(prefill, message) {
    var body = '<div class="rc-add">' +
      (message ? '<div class="rc-warn" id="rc-add-msg">' + message + '</div>' : '<div class="rc-warn hidden" id="rc-add-msg"></div>') +
      '<div class="fld"><label>Paste a recipe link or the recipe text</label>' +
      '<textarea id="f-rpaste" rows="5" autocapitalize="off" autocorrect="off" placeholder="https://www.example.com/best-lasagna&#10;&#10;— or paste the recipe itself: title, ingredients and steps">' + esc(prefill || '') + '</textarea></div>' +
      '<div class="rc-busy hidden" id="rc-busy"><span class="spin"></span><span id="rc-busy-t">Opening the recipe page…</span></div>' +
      '<div class="rc-add-alt"><span class="link" data-a="rc-manual">✍️ Type it in myself</span>' +
      '<span class="link muted-link" data-a="rc-help">Save from my browser ›</span></div>' +
      '<label class="rc-file-import">📁 Import recipes from another app<small>RecipeSage, Tandoor or any JSON-LD export file</small>' +
      '<input type="file" id="f-rimport" accept=".json,.jsonld,.txt,.html,.htm,application/json,application/ld+json"></label></div>';
    openModal({ title: 'Add a recipe', body: body, buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Add recipe', a: 'rc-import', cls: 'primary', x: '' }],
      mount: function () { var fi = $('f-rimport'); if (fi) fi.onchange = function () { var f = fi.files && fi.files[0]; fi.value = ''; if (f) previewRecipeFile(f); }; } });
    S.modal.sticky = true;
    var ta = $('f-rpaste');
    if (ta && !prefill && !S.phone) setTimeout(function () { try { ta.focus(); } catch (e) {} }, 50);
  }
  // ---- recipe files exported from other apps (RecipeSage JSON-LD, etc.)
  function previewRecipeFile(file) {
    addBusy(true, 'Reading ' + file.name + '…');
    var fd = new FormData(); fd.append('file', file);
    var x = new XMLHttpRequest();
    x.open('POST', '/api/recipes/import-file/preview', true);
    x.timeout = 120000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      addBusy(false);
      var d = null; try { d = JSON.parse(x.responseText); } catch (e) {}
      if (!(x.status >= 200 && x.status < 300)) { addMessage(esc((d && d.error) || (x.status ? 'Import failed' : 'Cannot reach server'))); return; }
      showFilePreview(d);
    };
    x.send(fd);
  }
  function showFilePreview(d) {
    var fresh = d.count - d.duplicates;
    var list = map(d.titles, function (t) {
      return '<div class="fi-row' + (t.dup ? ' dup' : '') + '"><span class="t">' + esc(t.title) + '</span>' +
        (t.dup ? '<span class="fi-tag">already added</span>' : (t.photo ? '<span class="fi-ico">📷</span>' : '')) + '</div>';
    }).join('') + (d.count > d.titles.length ? '<div class="fi-row more">…and ' + (d.count - d.titles.length) + ' more</div>' : '');
    var body = '<p class="fi-sum"><b>' + d.count + ' recipe' + (d.count === 1 ? '' : 's') + '</b> found in ' + esc(d.fileName || 'the file') +
      (d.duplicates ? ' · ' + d.duplicates + ' you already have' : '') + (d.withPhotos ? ' · ' + d.withPhotos + ' with photos' : '') + '</p>' +
      (d.duplicates ? '<label class="fi-dup"><input type="checkbox" id="f-fidup"> Also import the ones I already have</label>' : '') +
      '<div class="fi-list">' + list + '</div>';
    openModal({ title: 'Import recipes', body: body, buttons: [{ label: 'Cancel', a: 'modal-close' },
      { label: fresh ? 'Import ' + fresh + ' recipe' + (fresh === 1 ? '' : 's') : 'Import', a: 'rc-file-commit', cls: 'primary', x: d.token }] });
    S.modal.sticky = true; S.modal.fi = d;
  }
  A['rc-file-commit'] = function (token) {
    if (S.modal && S.modal.busy) return;
    var dup = $('f-fidup'), inc = !!(dup && dup.checked);
    var d = S.modal && S.modal.fi;
    if (d && !inc && d.count === d.duplicates) { toast('You already have all of these recipes'); closeModal(); return; }
    S.modal.busy = true; toast('Importing…');
    req('POST', '/api/recipes/import-file/commit', { token: token, includeDuplicates: inc }, function (err, r) {
      if (S.modal) S.modal.busy = false;
      if (err) { toast('⚠️ ' + err); closeModal(); return; }
      closeModal();
      toast('✅ Imported ' + r.imported + ' recipe' + (r.imported === 1 ? '' : 's') + (r.photos ? ' — photos are loading' : ''));
      refreshState();
      if (r.photos) pollFileJob(r.job, 0);
    });
  };
  function pollFileJob(job, n) {
    setTimeout(function () {
      req('GET', '/api/recipes/import-file/status/' + job, null, function (err, st) {
        if (err || !st || st.finished || n > 400) { refreshState(); return; }
        if (n % 3 === 2) refreshState();
        pollFileJob(job, n + 1);
      });
    }, 3000);
  }

  function addBusy(on, text) {
    var b = $('rc-busy'); if (!b) return;
    b.className = 'rc-busy' + (on ? '' : ' hidden');
    if (text) $('rc-busy-t').innerHTML = esc(text);
    each(toArr(document.querySelectorAll('#modal .mft .btn')), function (x) { x.style.opacity = on ? '0.5' : ''; });
    S.modal && (S.modal.busy = on);
  }
  function addMessage(html) {
    var m = $('rc-add-msg'); if (!m) return;
    m.innerHTML = html; m.className = 'rc-warn';
  }
  function looksLikeLink(t) {
    return t.length < 400 && /https?:\/\/\S+|^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(t) && t.split('\n').length <= 3;
  }
  function recipeForm(r, isNew) {
    RC.draft = r; RC.file = null;
    var img = r.image || r.imageUrl || '';
    var hint = '';
    if (isNew && r.url && !r.complete) hint = 'Couldn’t find full recipe details on that page. Fill in what’s missing below.';
    else if (isNew && r.clipped) hint = 'This page had no recipe card, so Prisma Sky read it from the page. Please check the ingredients and steps.';
    else if (isNew && r.fromText) hint = 'Check that the ingredients and steps landed in the right boxes, then save.';
    var body = (hint ? '<div class="rc-warn">' + hint + '</div>' : '') +
      '<div class="fld"><label>Recipe name</label><input type="text" id="f-rtitle" value="' + esc(r.title || '') + '" placeholder="Chicken tikka masala"></div>' +
      '<div class="fld-row"><div class="fld"><label>Icon</label><input type="hidden" id="f-ricon" value="' + esc(r.icon || '') + '"><span class="emo-choose" id="f-ricon-prev" data-a="emo-open" data-x="f-ricon">' +
      (r.icon ? '<span class="emo-big">' + esc(r.icon) + '</span> Change' : '<span class="emo-ph">＋</span> Choose') + '</span></div>' +
      '<div class="fld"><label>Photo</label><div class="rc-photo">' + (img ? '<span class="rthumb" id="f-rimg" style="background-image:url(' + esc(img) + ')"></span>' : '<span class="rthumb emoji" id="f-rimg">📷</span>') +
      '<label class="btn small rc-file">' + (img ? 'Change' : 'Add photo') + '<input type="file" id="f-rfile" accept="image/*"></label></div></div></div>' +
      '<div class="fld-row"><div class="fld"><label>Servings</label><input type="number" id="f-rserv" min="1" value="' + esc(r.servings || '') + '"></div>' +
      '<div class="fld"><label>Prep (min)</label><input type="number" id="f-rprep" min="0" value="' + esc(r.prepTime || '') + '"></div>' +
      '<div class="fld"><label>Cook (min)</label><input type="number" id="f-rcook" min="0" value="' + esc(r.cookTime || '') + '"></div></div>' +
      '<div class="fld"><label>Ingredients — one per line</label><textarea id="f-ring" rows="8" placeholder="2 cups flour&#10;1 tsp salt">' + esc((r.ingredients || []).join('\n')) + '</textarea></div>' +
      '<div class="fld"><label>Steps — one per line (start a line with ## for a section)</label><textarea id="f-rsteps" rows="8" placeholder="Preheat oven to 375°F.&#10;Mix the dry ingredients.">' + esc((r.steps || []).join('\n')) + '</textarea></div>' +
      '<div class="fld"><label>Notes</label><textarea id="f-rnotes">' + esc(r.notes || '') + '</textarea></div>' +
      '<div class="fld-row"><div class="fld"><label>Tags (comma separated)</label><input type="text" id="f-rtags" value="' + esc((r.tags || []).join(', ')) + '" placeholder="dinner, chicken, quick"></div>' +
      '<div class="fld"><label>Source link</label><input type="url" id="f-rurl2" value="' + esc(r.url || '') + '" autocapitalize="off"></div></div>';
    var btns = [{ label: 'Cancel', a: 'modal-close' }, { label: 'Save recipe', a: 'rc-save', cls: 'primary' }];
    openModal({ title: isNew ? 'New recipe' : 'Edit recipe', body: body, buttons: btns, wide: true });
    S.modal.sticky = true;
    var fi = $('f-rfile');
    if (fi) fi.onchange = function () {
      RC.file = fi.files && fi.files[0];
      if (RC.file && window.URL && URL.createObjectURL) {
        var t = $('f-rimg'); t.className = 'rthumb'; t.innerHTML = ''; t.style.backgroundImage = 'url(' + URL.createObjectURL(RC.file) + ')';
      }
    };
  }
  function uploadRecipePhoto(id, file, cb) {
    var fd = new FormData(); fd.append('photo', file);
    var x = new XMLHttpRequest();
    x.open('POST', '/api/recipes/' + id + '/photo', true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var d = null; try { d = JSON.parse(x.responseText); } catch (e) {}
      cb(x.status >= 200 && x.status < 300 ? null : ((d && d.error) || 'Upload failed'), d);
    };
    x.send(fd);
  }
  function saveRecipe() {
    var d = RC.draft || {};
    var title = val('f-rtitle').replace(/^\s+|\s+$/g, '');
    if (!title) { toast('Please give the recipe a name'); return; }
    var body = {
      title: title, icon: val('f-ricon'), servings: val('f-rserv'), prepTime: val('f-rprep'), cookTime: val('f-rcook'),
      ingredients: val('f-ring'), steps: val('f-rsteps'), notes: val('f-rnotes'), tags: val('f-rtags'), url: val('f-rurl2'),
      description: d.description || '', source: d.source || '', author: d.author || '', yieldText: d.yieldText || ''
    };
    if (!d.id && d.image && /^https?:/.test(d.image)) body.imageUrl = d.image;
    if (body.url && !body.source) { var m = /^https?:\/\/(?:www\.)?([^\/]+)/.exec(body.url); if (m) body.source = m[1]; }
    var file = RC.file, id = d.id;
    toast('Saving…');
    req(id ? 'PUT' : 'POST', '/api/recipes' + (id ? '/' + id : ''), body, function (err, r) {
      if (err) { toast('⚠️ ' + err); return; }
      closeModal();
      function done() { delete RC.cache[r.id]; toast('Recipe saved'); refreshState(); openRecipe(r.id); }
      if (file) uploadRecipePhoto(r.id, file, function (e2) { if (e2) toast('⚠️ Photo: ' + e2); done(); });
      else done();
    });
  }

  function planRecipe(id) {
    var r = recipeSum(id) || RC.cache[id];
    var t = today(), days = '';
    for (var i = 0; i < 14; i++) {
      var d = addDays(t, i);
      days += '<span class="pick plain' + (i === 0 ? ' on' : '') + '" data-a="pick-one" data-g="rp-d" data-v="' + ymd(d) + '">' + (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmtDateShort(d)) + '</span>';
    }
    var slots = map(settings().mealSlots, function (s) {
      return '<span class="pick plain' + (/dinner/i.test(s) ? ' on' : '') + '" data-a="pick-one" data-g="rp-s" data-v="' + esc(s) + '">' + esc(s) + '</span>';
    }).join('');
    openModal({ title: 'Plan “' + (r ? r.title : '') + '”', body: '<div class="fld"><label>Day</label>' + days + '</div><div class="fld"><label>Meal</label>' + slots + '</div>',
      buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Add to meal plan', a: 'rc-plan-save', cls: 'primary', x: id }] });
  }
  function recipeToList(id) {
    var r = RC.cache[id]; if (!r) return;
    var lists = S.data.lists; if (!lists.length) { toast('Create a list first'); return; }
    var groc = find(lists, function (l) { return /grocer|shop/i.test(l.name); }) || lists[0];
    var body = '<div class="fld"><label>Add to</label>' + map(lists, function (l) {
      return '<span class="pick plain' + (l === groc ? ' on' : '') + '" data-a="pick-one" data-g="rl-l" data-v="' + l.id + '">' + esc((l.icon || '') + ' ' + l.name) + '</span>';
    }).join('') + '</div><div class="fld"><label>Ingredients (tap to skip ones you have)</label>' +
      map(filter(r.ingredients, function (x) { return x.indexOf('## ') !== 0; }), function (x) {
        return '<span class="pick plain on rl-ing" data-a="pick" data-g="rl-i" data-v="' + esc(x) + '">' + esc(x) + '</span>';
      }).join('') + '</div>';
    openModal({ title: 'Add to shopping list', body: body, buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Add items', a: 'rc-tolist-save', cls: 'primary', x: id }] });
  }

  // ---- Saving recipes from the user's own browser ----------------------------
  // Big recipe sites only allow real browser visits, so the "Save to Prisma Sky"
  // bookmarklet sends us the page the user already has open in their browser.
  function bookmarkletCode() {
    var H = location.protocol + '//' + location.host;
    return "javascript:(function(){var H='" + H + "',w=window.open(H+'/#import','prismasky');" +
      "if(!w){alert('Please allow pop-ups for this site, then tap Save to Prisma Sky again.');return}" +
      "var d={type:'prisma-sky-import',html:document.documentElement.outerHTML,url:location.href},n=0," +
      "t=setInterval(function(){try{w.postMessage(d,H)}catch(e){}if(++n>60)clearInterval(t)},500);" +
      "window.addEventListener('message',function(e){if(e.origin===H&&e.data==='prisma-sky-received')clearInterval(t)})})();";
  }
  function copyText(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }
  function browserImportHelp(url) {
    var body = '<p><b>Easiest:</b> open the recipe, copy its text, and paste it into <b>Add recipe</b>.</p>' +
      '<p>If you save recipes often from sites that won’t open in Prisma Sky, you can add a <b>“Save to Prisma Sky”</b> bookmark to Safari once. Tap it on any recipe page to send that page to Prisma Sky.</p>' +
      '<div class="fld"><label>Set up the bookmark on iPhone / iPad (once)</label><ol class="help-steps">' +
      '<li>Tap <b>Copy bookmark code</b> below.</li>' +
      '<li>In Safari, bookmark any page (Share → Add Bookmark), name it <b>Save to Prisma Sky</b>.</li>' +
      '<li>Open Bookmarks, tap <b>Edit</b>, choose that bookmark and replace its address with the copied code.</li>' +
      '<li>On a recipe page, open Bookmarks and tap <b>Save to Prisma Sky</b>.</li></ol></div>' +
      '<p class="muted">On a computer, open the admin console → Recipes and drag the button to your bookmarks bar.</p>' +
      (url ? '<p class="muted ellipsis">Recipe: ' + esc(url) + '</p>' : '');
    openModal({ title: 'Save from your browser', body: body, buttons: [
      { label: 'Type it in', a: 'rc-manual', left: true }, { label: 'Close', a: 'modal-close' }, { label: '📋 Copy bookmark code', a: 'rc-copy-bm', cls: 'primary' }] });
  }
  A['rc-copy-bm'] = function () {
    if (copyText(bookmarkletCode())) toast('Copied — now paste it into the bookmark’s address');
    else openModal({ title: 'Copy this code', body: '<p>Select all of this and copy it:</p><textarea class="bm-code" readonly>' + esc(bookmarkletCode()) + '</textarea>', buttons: [{ label: 'Done', a: 'modal-close', cls: 'primary' }] });
  };
  A['rc-help'] = function () { browserImportHelp(''); };
  var lastImport = { key: '', at: 0 };
  function onImportMessage(e) {
    var d = e.data;
    if (!d || typeof d !== 'object' || d.type !== 'prisma-sky-import' || typeof d.html !== 'string') return;
    try { if (e.source) e.source.postMessage('prisma-sky-received', e.origin && e.origin !== 'null' ? e.origin : '*'); } catch (x) {}
    var key = d.url + '|' + d.html.length;
    if (key === lastImport.key && Date.now() - lastImport.at < 30000) return; // repeated sends
    lastImport = { key: key, at: Date.now() };
    if (!S.data) return;
    if (!canEditRecipes()) { toast('Adding recipes from the tablet is turned off'); return; }
    S.page = 'recipes'; RC.open = null; render();
    toast('Reading the recipe…');
    req('POST', '/api/recipes/import-html', { html: d.html, url: d.url }, function (err, r) {
      clearTimeout(toastTimer); $('toast').className = '';
      if (err) { toast('⚠️ ' + err); return; }
      closeModal();
      recipeForm(r, true);
      if (!r.complete) toast('No ingredient list was found on that page — please add it');
    });
  }
  window.addEventListener('message', onImportMessage, false);

  A['rc-add'] = recipeAddChooser;
  A['rc-manual'] = function () { closeModal(); recipeForm({}, true); };
  A['rc-import'] = function () {
    if (S.modal && S.modal.busy) return;
    var t = val('f-rpaste').replace(/^\s+|\s+$/g, '');
    if (!t) { addMessage('Paste a link to a recipe, or copy the recipe’s text and paste it here.'); return; }
    var ta = $('f-rpaste'); if (ta) ta.blur();
    if (looksLikeLink(t)) {
      addBusy(true, 'Opening the recipe page… this can take up to 30 seconds');
      req('POST', '/api/recipes/import', { url: t }, function (err, r) {
        addBusy(false);
        if (err) {
          var why = r && r.details ? '<div class="why">Why: ' + esc(r.details) + '</div>' : '';
          if (/doesn’t allow apps|doesn't allow apps/.test(err)) {
            addMessage('<b>That website turned Prisma Sky away.</b> Open the recipe, select and copy the ingredients and steps, then paste them here instead of the link.' + why);
            if (ta) { ta.value = ''; }
          } else addMessage(esc(err) + why);
          return;
        }
        closeModal();
        recipeForm(r, true);
      });
    } else {
      addBusy(true, 'Reading the recipe…');
      req('POST', '/api/recipes/parse-text', { text: t }, function (err, r) {
        addBusy(false);
        if (err) { addMessage(esc(err)); return; }
        r.fromText = true;
        closeModal();
        recipeForm(r, true);
      });
    }
  };
  A['rc-save'] = saveRecipe;
  A['rc-open'] = function (id) { openRecipe(id); };
  A['rc-back'] = function () { RC.open = null; render(); };
  A['rc-tag'] = function (t) { RC.tag = t || ''; render(); };
  A['rc-edit'] = function (id) { var r = RC.cache[id]; if (r) recipeForm(JSON.parse(JSON.stringify(r)), false); };
  A['rc-fav'] = function (id) {
    var r = RC.cache[id]; if (!r) return;
    r.favorite = !r.favorite; var s = recipeSum(id); if (s) s.favorite = r.favorite; render();
    req('PUT', '/api/recipes/' + id, { favorite: r.favorite }, function () { refreshState(); });
  };
  A['rc-del'] = function (id) {
    var r = RC.cache[id];
    openModal({ title: 'Delete recipe?', body: '<p>Delete “' + esc(r ? r.title : '') + '”? Meals already planned with it will keep their name.</p>',
      buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Delete', a: 'rc-del-yes', cls: 'danger', x: id }] });
  };
  A['rc-del-yes'] = function (id) {
    closeModal();
    requirePin(function () {
      req('DELETE', '/api/recipes/' + id, null, function (err) {
        if (err) { toast('⚠️ ' + err); return; }
        RC.open = null; delete RC.cache[id]; toast('Recipe deleted'); refreshState();
      });
    });
  };
  A['rc-serv'] = function (x) {
    var r = RC.cache[RC.open]; if (!r || !r.servings) return;
    var n = +x;
    RC.servings = n === 0 ? null : Math.max(1, (RC.servings || r.servings) + n);
    if (RC.servings === r.servings) RC.servings = null;
    render();
  };
  A['rc-mult'] = function (x) { RC.mult = +x; render(); };
  A['rc-have'] = function (i) { var k = RC.open + ':' + i; RC.have[k] = !RC.have[k]; render(); };
  A['rc-step'] = function (i) { RC.step = RC.step === +i ? -1 : +i; render(); };
  A['rc-plan'] = function (id) { planRecipe(id); };
  A['rc-plan-save'] = function (id) {
    var d = picked('rp-d')[0], s = picked('rp-s')[0];
    if (!d || !s) { toast('Pick a day and a meal'); return; }
    closeModal();
    act('POST', '/api/meals', { date: d, slot: s, recipeId: id }, '📅 Added to ' + s + ' on ' + fmtDateShort(parseYmd(d)));
  };
  A['rc-tolist'] = function (id) { recipeToList(id); };
  A['rc-tolist-save'] = function (id) {
    var lid = picked('rl-l')[0], items = picked('rl-i');
    if (!items.length) { toast('Nothing selected'); return; }
    closeModal();
    req('POST', '/api/recipes/' + id + '/to-list', { listId: lid, items: items }, function (err, d) {
      if (err) toast('⚠️ ' + err);
      else toast(d.added ? '🛒 Added ' + d.added + ' item' + (d.added === 1 ? '' : 's') + ' to ' + d.list : 'Everything is already on ' + d.list);
      refreshState();
    });
  };
  A['meal-shop'] = function () {
    var ws = S.mealWeek || startOfWeek(today());
    var lists = S.data.lists; if (!lists.length) { toast('Create a list first'); return; }
    var groc = find(lists, function (l) { return /grocer|shop/i.test(l.name); }) || lists[0];
    var planned = filter(S.data.meals, function (m) { return m.recipeId && m.date >= ymd(ws) && m.date <= ymd(addDays(ws, 6)); });
    if (!planned.length) { toast('Plan some meals from recipes first'); return; }
    openModal({ title: 'Shop for this week', body: '<p>Add the ingredients for the ' + planned.length + ' recipe meal' + (planned.length === 1 ? '' : 's') + ' planned ' +
      MON3[ws.getMonth()] + ' ' + ws.getDate() + '–' + addDays(ws, 6).getDate() + '. Items already on the list are skipped.</p><div class="fld"><label>Add to</label>' +
      map(lists, function (l) { return '<span class="pick plain' + (l === groc ? ' on' : '') + '" data-a="pick-one" data-g="ms-l" data-v="' + l.id + '">' + esc((l.icon || '') + ' ' + l.name) + '</span>'; }).join('') + '</div>',
      buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: '🛒 Add ingredients', a: 'meal-shop-go', cls: 'primary' }] });
  };
  A['meal-shop-go'] = function () {
    var ws = S.mealWeek || startOfWeek(today()), lid = picked('ms-l')[0];
    closeModal();
    req('POST', '/api/meals/to-list', { start: ymd(ws), end: ymd(addDays(ws, 6)), listId: lid }, function (err, d) {
      if (err) toast('⚠️ ' + err);
      else toast(d.added ? '🛒 Added ' + d.added + ' item' + (d.added === 1 ? '' : 's') + ' to ' + d.list : 'Everything is already on ' + d.list);
      refreshState();
    });
  };
  // live search (updates the grid only, so the keyboard stays open)
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t && t.id === 'rc-q') { RC.q = t.value.replace(/^\s+|\s+$/g, ''); var g = $('rc-grid'); if (g) g.innerHTML = recipeCards(); }
    if (t && t.id === 'f-mrq') {
      var q = t.value.toLowerCase();
      each(toArr(document.querySelectorAll('.mr-opt')), function (o) { o.style.display = !q || o.getAttribute('data-t').indexOf(q) !== -1 ? '' : 'none'; });
    }
  }, false);
  // Enter in the import box imports
  document.addEventListener('keydown', function (ev) {
  }, false);

  A.nav = function (x) {
    closeViewer();
    if (x === 'recipes' && S.page === 'recipes') RC.open = null;
    S.page = x;
    if (x === 'chores') S.choreDate = null;
    render();
    $('main').scrollTop = 0;
  };
  A['modal-close'] = closeModal;
  A['modal-bg'] = function (x, y, el, ev) { if (ev.target === el && !S.modal.sticky) closeModal(); };

  A['nav-more'] = function () {
    var more = navTabs().slice(4), body = '<div class="more-list">';
    each(more, function (t) { body += '<div class="more-row' + (S.page === t.id ? ' on' : '') + '" data-a="more-go" data-x="' + t.id + '"><span class="ni">' + esc(t.icon) + '</span><span>' + esc(t.label) + '</span><span class="go">›</span></div>'; });
    if (showSettingsBtn()) body += '<div class="more-row" data-a="open-admin"><span class="ni">⚙️</span><span>Settings</span><span class="go">›</span></div>';
    openModal({ title: 'More', body: body + '</div>' });
  };
  A['more-go'] = function (x) { closeModal(); A.nav(x); };
  // photo full view
  A['pv-open'] = function (i) { openViewer(i); };
  A['pv-step'] = function (d) { stepViewer(+d); };
  A['pv-close'] = closeViewer;
  A['pv-toggle'] = function () { PV.bare = !PV.bare; var pv = $('pv'); if (pv) pv.className = 'pv' + (PV.bare ? ' bare' : ''); };
  // Opens the admin console in the same window (a home-screen app has no tabs);
  // the admin then shows "← Back to dashboard".
  A['open-admin'] = function () { closeModal(); location.href = '/admin/?from=dashboard'; };
  A['cal-select'] = function (x) { S.cal.date = parseYmd(x); render(); };
  A['cal-view'] = function (x) { S.cal.view = x; render(); };
  A['cal-today'] = function () { S.cal.date = new Date(); render(); };
  A['cal-move'] = function (x) {
    var n = +x, d = S.cal.date, v = S.cal.view;
    if (v === 'month') S.cal.date = new Date(d.getFullYear(), d.getMonth() + n, 1);
    else if (v === 'week') S.cal.date = addDays(d, 7 * n);
    else if (v === 'day') S.cal.date = addDays(d, n);
    else S.cal.date = addDays(d, 30 * n);
    render();
  };
  A['cal-goto'] = function (x) { S.page = 'calendar'; S.cal.date = parseYmd(x); S.cal.view = 'day'; render(); };
  A['cal-filter'] = function (x) { S.cal.hidden[x] = !S.cal.hidden[x]; render(); };
  A['ev-open'] = function (x, y) { openEvent(x, y); };
  A['ev-new'] = function (x) { eventForm(null, x); };
  A['ev-edit'] = function () { var e = S.modal.ev; closeModal(); eventForm(e); };
  A['ev-save'] = saveEvent;
  A['ev-del'] = function () {
    var e = S.modal.ev;
    function del(scope) {
      requirePin(function () {
        closeModal();
        act('DELETE', '/api/events/' + e.eventId + (scope === 'one' ? '?occurrence=' + e.occurrence : ''), null, 'Event deleted');
      });
    }
    if (e.repeat && e.repeat !== 'none') {
      openModal({ title: 'Delete repeating event', body: '<p>Delete just this one, or every occurrence?</p>', buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Just this one', a: 'ev-del-scope', x: 'one' }, { label: 'All', a: 'ev-del-scope', x: 'all', cls: 'danger' }] });
      S.modal.del = del;
    } else del('all');
  };
  A['ev-del-scope'] = function (x) { S.modal.del(x); };
  A['toggle-allday'] = function (x, y, el) {
    var on = el.className.indexOf('on') === -1;
    el.className = 'toggle' + (on ? ' on' : '');
    each(toArr(document.querySelectorAll('.js-time-f')), function (f) { f.className = f.className.replace(' hidden', '') + (on ? ' hidden' : ''); });
  };
  A.pick = function (x, y, el) { el.className = el.className.indexOf(' on') !== -1 ? el.className.replace(' on', '') : el.className + ' on'; };
  A['pick-one'] = function (x, y, el) {
    each(toArr(document.querySelectorAll('[data-g="' + el.getAttribute('data-g') + '"]')), function (o) { o.className = o.className.replace(' on', ''); });
    el.className += ' on';
  };
  A.toggle = function (x, y, el) { el.className = el.className.indexOf(' on') !== -1 ? el.className.replace(' on', '') : el.className + ' on'; };
  A['pin-key'] = function (x) { if (S.modal && S.modal.pinKey) S.modal.pinKey(x); };

  A['chore-toggle'] = function (id, ds, el) {
    var ch = byId(S.data.chores, id); if (!ch) return;
    if (settings().tabletEditing.chores === false) { toast('Chore editing is turned off'); return; }
    var key = id + '|' + ds, wasDone = !!S.data.choreDone[key];
    var m = member(ch.memberId);
    // optimistic update
    if (wasDone) delete S.data.choreDone[key]; else S.data.choreDone[key] = { at: Date.now() };
    if (m) m.stars = Math.max(0, (m.stars || 0) + (wasDone ? -1 : 1) * (Number(ch.stars) || 0));
    if (!wasDone) burst(el, ch.stars ? '⭐' : '✨');
    render();
    if (!wasDone && m) {
      var left = filter(choresFor(m.id, ds), function (c) { return !isDone(c, ds); }).length;
      if (!left) { toast('🎉 ' + m.name + ' finished everything!'); }
    }
    req('POST', '/api/chores/' + id + '/toggle', { date: ds }, function (err) { if (err) toast('⚠️ ' + err); refreshState(); });
  };
  A['chore-date'] = function (x) {
    var n = +x;
    S.choreDate = n === 0 ? null : ymd(addDays(parseYmd(S.choreDate || todayStr()), n));
    render();
  };
  A['chore-new'] = function (memberId) {
    var body = '<div class="fld"><label>Chore</label><input type="text" id="f-ct" placeholder="Unload dishwasher"></div>' +
      '<div class="fld-row"><div class="fld"><label>Icon</label><input type="hidden" id="f-ci" value=""><span class="emo-choose" id="f-ci-prev" data-a="emo-open" data-x="f-ci"><span class="emo-ph">＋</span> Choose</span></div><div class="fld"><label>Stars</label><input type="number" id="f-cs" value="1" min="0" max="100"></div></div>' +
      '<div class="fld"><label>For</label>' + memberPicks('ch-m', [memberId], false) + '</div>' +
      '<div class="fld"><label>How often</label><span class="pick plain on" data-a="pick-one" data-g="ch-r" data-v="once">Just ' + (S.choreDate && S.choreDate !== todayStr() ? 'that day' : 'today') + '</span><span class="pick plain" data-a="pick-one" data-g="ch-r" data-v="daily">Every day</span><span class="pick plain" data-a="pick-one" data-g="ch-r" data-v="weekly">Every ' + DAYS_LONG[parseYmd(S.choreDate || todayStr()).getDay()] + '</span></div>';
    openModal({ title: 'New chore', body: body, buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Add', a: 'chore-save', cls: 'primary' }] });
  };
  A['chore-save'] = function () {
    var t = val('f-ct'); if (!t) { toast('Please name the chore'); return; }
    var ds = S.choreDate || todayStr(), r = picked('ch-r')[0] || 'once';
    var repeat = r === 'daily' ? { type: 'daily', days: [] } : r === 'weekly' ? { type: 'weekly', days: [parseYmd(ds).getDay()] } : { type: 'once', date: ds, days: [] };
    var body = { title: t, icon: val('f-ci'), stars: +val('f-cs') || 0, memberId: picked('ch-m')[0] || '', repeat: repeat, timeOfDay: 'anytime' };
    closeModal();
    act('POST', '/api/chores', body, 'Chore added');
  };

  A['reward-open'] = function (id) {
    var r = byId(S.data.rewards, id); if (!r) return;
    var ms = r.memberId ? filter(S.data.members, function (m) { return m.id === r.memberId; }) : S.data.members;
    var body = '<div style="text-align:center;font-size:3rem">' + esc(r.icon || '🎁') + '</div><p style="text-align:center;font-weight:700">Costs ⭐ ' + r.cost + '. Who is redeeming?</p><div style="text-align:center">' +
      map(ms, function (m) {
        var ok = (m.stars || 0) >= (r.cost || 0);
        return '<span class="pick" style="' + (ok ? '' : 'opacity:.4') + '" data-a="reward-redeem" data-x="' + m.id + '">' + avatar(m) + esc(m.name) + ' · ⭐ ' + (m.stars || 0) + '</span>';
      }).join('') + '</div>';
    openModal({ title: r.title, body: body, buttons: [{ label: 'Cancel', a: 'modal-close' }] });
    S.modal.reward = r;
  };
  A['reward-redeem'] = function (memberId, y, el) {
    var r = S.modal.reward, m = member(memberId);
    if ((m.stars || 0) < (r.cost || 0)) { toast(m.name + ' needs ' + (r.cost - (m.stars || 0)) + ' more ⭐'); return; }
    closeModal();
    requirePin(function (pin) {
      req('POST', '/api/rewards/' + r.id + '/redeem', { memberId: memberId, pin: pin }, function (err) {
        if (err) toast('⚠️ ' + err);
        else { toast('🎉 ' + m.name + ' redeemed ' + r.title + '!'); burst(document.body, '🎉'); }
        refreshState();
      });
    });
  };

  A['meal-week'] = function (x) { var n = +x; S.mealWeek = n === 0 ? null : addDays(S.mealWeek || startOfWeek(today()), 7 * n); render(); };
  A['meal-open'] = function (ds, slot) { openMeal(ds, slot); };
  A['meal-edit'] = function (id) { closeModal(); openMeal(null, null, id); };
  A['meal-recipe'] = function (rid, y, el) {
    var r = recipeSum(rid); if (!r || !S.modal || !S.modal.meal) return;
    var on = S.modal.meal.recipeId !== rid;
    each(toArr(document.querySelectorAll('.mr-opt')), function (o) { o.className = o.className.replace(' on', ''); });
    if (on) { el.className += ' on'; $('f-meal').value = r.title; S.modal.meal.recipeId = rid; }
    else { S.modal.meal.recipeId = ''; }
  };
  A['meal-open-recipe'] = function (rid) { closeModal(); openRecipe(rid); };
  A['meal-save'] = function () {
    var mm = S.modal.meal, t = val('f-meal');
    if (!t) { toast('Please enter a meal'); return; }
    var rr = mm.recipeId ? recipeSum(mm.recipeId) : null;
    if (rr && rr.title !== t && !mm.id) mm.recipeId = '';   // they typed something else instead
    var body = { date: mm.date, slot: mm.slot, title: t, notes: val('f-mnotes'), recipeId: mm.recipeId || '' };
    closeModal();
    act(mm.id ? 'PUT' : 'POST', '/api/meals' + (mm.id ? '/' + mm.id : ''), body);
  };
  A['meal-del'] = function () { var id = S.modal.meal.id; closeModal(); act('DELETE', '/api/meals/' + id, null, 'Meal removed'); };

  A['list-sel'] = function (x) { S.listId = x; render(); };
  A['list-open'] = function (x) { S.listId = x; S.page = 'lists'; render(); };
  A['item-toggle'] = function (lid, iid) {
    if (settings().tabletEditing.lists === false) return;
    var l = byId(S.data.lists, lid), it = l && byId(l.items, iid);
    if (!it) return;
    it.done = !it.done; render();
    req('PATCH', '/api/lists/' + lid + '/items/' + iid, { done: it.done }, function () { refreshState(); });
  };
  A['item-del'] = function (lid, iid) {
    var l = byId(S.data.lists, lid); if (!l) return;
    l.items = filter(l.items, function (i) { return i.id !== iid; }); render();
    req('DELETE', '/api/lists/' + lid + '/items/' + iid, null, function () { refreshState(); });
  };
  A['list-clear'] = function (lid) { act('POST', '/api/lists/' + lid + '/clear-done', null, 'Cleared'); };

  A['note-new'] = function () {
    var body = '<div class="fld"><label>Message</label><textarea id="f-note" placeholder="Leave a note for the family…"></textarea></div><div class="fld"><label>From</label>' + memberPicks('n-m', [], false) + '</div>';
    openModal({ title: 'New message', body: body, buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Post', a: 'note-save', cls: 'primary' }] });
  };
  A['note-save'] = function () {
    var t = val('f-note'); if (!t) return;
    var mid = picked('n-m')[0] || '';
    closeModal(); act('POST', '/api/notes', { text: t, memberId: mid });
  };
  // ---- Drawn notes ------------------------------------------------------------
  // A finger-painting pad. Strokes are kept so Undo can redraw; the picture is
  // saved as a PNG. Works with touch (iPad, Pi touchscreen) and a mouse.
  var DD = null, DD_W = 960, DD_H = 640;
  var DD_COLORS = ['#1b1d24', '#e03131', '#f76707', '#f2c200', '#2f9e44', '#1c7ed6', '#7048e8', '#e64980', '#8d5524'];
  var DD_SIZES = [[4, 'Thin'], [9, 'Medium'], [18, 'Thick']];
  A['note-draw'] = function () {
    DD = { strokes: [], cur: null, color: DD_COLORS[0], size: 9, erase: false, lastTouch: 0 };
    var tools = '<div class="dd-tools">' + map(DD_COLORS, function (c, i) {
      return '<span class="dd-sw' + (i === 0 ? ' on' : '') + '" style="background:' + c + '" data-a="dd-color" data-x="' + c + '"></span>';
    }).join('') + '<span class="dd-sep"></span>' + map(DD_SIZES, function (z) {
      return '<span class="dd-size' + (z[0] === 9 ? ' on' : '') + '" data-a="dd-size" data-x="' + z[0] + '" title="' + z[1] + '"><i style="width:' + (z[0] * 0.09 + 0.3) + 'rem;height:' + (z[0] * 0.09 + 0.3) + 'rem"></i></span>';
    }).join('') + '<span class="dd-sep"></span><span class="btn small dd-er" data-a="dd-erase">🧽 Eraser</span><span class="btn small" data-a="dd-undo">↶ Undo</span><span class="btn small" data-a="dd-clear">Clear</span></div>';
    var body = tools + '<div class="dd-pad"><canvas id="dd-c" width="' + DD_W + '" height="' + DD_H + '"></canvas></div>' +
      '<div class="fld" style="margin-top:0.7rem"><label>From</label>' + memberPicks('dd-m', [], false) + '</div>';
    openModal({ title: 'Draw a note', body: body, wide: true, buttons: [{ label: 'Cancel', a: 'modal-close' }, { label: 'Post', a: 'note-draw-save', cls: 'primary' }], mount: ddWire });
    S.modal.sticky = true; // a stray touch on the backdrop shouldn't throw the drawing away
  };
  function ddCtx() { var c = $('dd-c'); return c ? c.getContext('2d') : null; }
  function ddLine(ctx, st, a, b) {
    ctx.strokeStyle = st.erase ? '#ffffff' : st.color; ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = st.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (!b) { ctx.beginPath(); ctx.arc(a[0], a[1], st.size / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  function ddRedraw() {
    var ctx = ddCtx(); if (!ctx) return;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, DD_W, DD_H);
    each(DD.strokes, function (st) {
      ddLine(ctx, st, st.pts[0]);
      for (var i = 1; i < st.pts.length; i++) ddLine(ctx, st, st.pts[i - 1], st.pts[i]);
    });
  }
  function ddWire() {
    var c = $('dd-c'); if (!c) return;
    ddRedraw();
    function pt(x, y) { var r = c.getBoundingClientRect(); return [Math.round((x - r.left) / r.width * DD_W), Math.round((y - r.top) / r.height * DD_H)]; }
    function begin(x, y) {
      var p = pt(x, y);
      DD.cur = { color: DD.color, size: DD.erase ? DD.size * 2.5 : DD.size, erase: DD.erase, pts: [p] };
      DD.strokes.push(DD.cur); ddLine(ddCtx(), DD.cur, p);
    }
    function move(x, y) {
      if (!DD.cur) return;
      var p = pt(x, y), last = DD.cur.pts[DD.cur.pts.length - 1];
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) return;
      DD.cur.pts.push(p); ddLine(ddCtx(), DD.cur, last, p);
    }
    function end() { DD.cur = null; }
    c.addEventListener('touchstart', function (e) { DD.lastTouch = Date.now(); if (e.cancelable) e.preventDefault(); if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY); }, opts(false));
    c.addEventListener('touchmove', function (e) { DD.lastTouch = Date.now(); if (e.cancelable) e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); }, opts(false));
    c.addEventListener('touchend', function () { DD.lastTouch = Date.now(); end(); }, false);
    c.addEventListener('touchcancel', end, false);
    // a mouse — but not the copy of a touch that a Pi touch monitor also sends
    c.addEventListener('mousedown', function (e) {
      if (Date.now() - DD.lastTouch < 1000) return;
      e.preventDefault(); begin(e.clientX, e.clientY);
      function mv(ev) { move(ev.clientX, ev.clientY); }
      function up() { document.removeEventListener('mousemove', mv, false); document.removeEventListener('mouseup', up, false); end(); }
      document.addEventListener('mousemove', mv, false); document.addEventListener('mouseup', up, false);
    }, false);
  }
  function ddMark(sel, el) { each(toArr(document.querySelectorAll(sel)), function (x) { x.className = x.className.replace(/\s*\bon\b/g, ''); }); if (el) el.className += ' on'; }
  A['dd-color'] = function (c, y, el) { if (!DD) return; DD.color = c; DD.erase = false; ddMark('.dd-sw, .dd-er', el); };
  A['dd-size'] = function (z, y, el) { if (!DD) return; DD.size = Number(z) || 9; ddMark('.dd-size', el); };
  A['dd-erase'] = function (x, y, el) { if (!DD) return; DD.erase = true; ddMark('.dd-sw, .dd-er', el); };
  A['dd-undo'] = function () { if (!DD || !DD.strokes.length) return; DD.strokes.pop(); ddRedraw(); };
  A['dd-clear'] = function () { if (!DD) return; DD.strokes = []; ddRedraw(); };
  A['note-draw-save'] = function () {
    var c = $('dd-c');
    if (!DD || !c || !filter(DD.strokes, function (st) { return !st.erase; }).length) { toast('Draw something first'); return; }
    var png; try { png = c.toDataURL('image/png'); } catch (e) { toast('⚠️ Couldn’t save the drawing'); return; }
    var mid = picked('dd-m')[0] || '';
    closeModal(); DD = null;
    act('POST', '/api/notes', { drawing: png, memberId: mid }, 'Posted');
  };
  A['note-view'] = function (id) {
    var n = byId(S.data.notes, id); if (!n || !n.drawing) return;
    var m = member(n.memberId);
    openModal({ title: m ? 'From ' + m.name : 'Drawing', wide: true, body: '<img class="dd-big" src="' + esc(n.drawing) + '" alt="">' + (n.text ? '<p>' + esc(n.text) + '</p>' : '') +
      '<div class="muted small" style="margin-top:0.4rem">' + timeAgo(n.at) + '</div>', buttons: [{ label: 'Close', a: 'modal-close' }] });
  };
  A['note-del'] = function (id) {
    requirePin(function () { act('DELETE', '/api/notes/' + id); });
  };

  A['saver-start'] = function () { showSaver('photos'); };
  A['saver-wake'] = function () { hideSaver(); S.wokeAt = Date.now(); };

  // ---- Emoji picker (touch) ------------------------------------------------
  var EMO_ICONS = ['😀', '👋', '🐶', '🍔', '🚗', '⚽', '💡', '❤️', '🏁'];
  var emo = { target: null, cat: 0, q: '' };
  function deviceEmojiVersion() {
    return window.PSEmojiSupport ? window.PSEmojiSupport.detect() : 0;
  }
  function loadScript(src, cb) {
    var sc = document.createElement('script');
    sc.src = src; sc.onload = function () { cb(); }; sc.onerror = function () { cb('fail'); };
    document.body.appendChild(sc);
  }
  function withEmojiData(cb) {
    if (window.PS_EMOJI) { cb(); return; }
    toast('Loading emoji…');
    loadScript('/shared/emoji-data.js?v=1', function (err) {
      if (err || !window.PS_EMOJI) { toast('⚠️ Could not load emoji'); return; }
      clearTimeout(toastTimer); $('toast').className = '';
      cb();
    });
  }
  function emoRoot() {
    var r = $('emoji-root');
    if (!r) { r = document.createElement('div'); r.id = 'emoji-root'; document.body.appendChild(r); }
    return r;
  }
  function openEmoji(targetId) {
    withEmojiData(function () {
      emo.target = targetId; emo.q = '';
      var groups = window.PS_EMOJI.groups, h = '';
      h += '<div class="emo-bg" data-a="emo-bg"><div class="emo-panel"><div class="emo-hd"><h2>Choose an icon</h2>' +
        '<input type="text" id="emo-q" placeholder="Search: dog, pizza, star…" autocomplete="off" autocorrect="off">' +
        '<span class="btn ghost icon" data-a="emo-close">✕</span></div><div class="emo-tabs">';
      each(groups, function (g, i) { h += '<span class="emo-tab' + (i === emo.cat ? ' on' : '') + '" data-a="emo-cat" data-x="' + i + '">' + (EMO_ICONS[i] || '•') + '</span>'; });
      h += '</div><div class="emo-body"><div class="scroll" id="emo-grid"></div></div></div></div>';
      emoRoot().innerHTML = h;
      drawEmoji();
    });
  }
  function drawEmoji() {
    var grid = $('emo-grid'); if (!grid) return;
    var groups = window.PS_EMOJI.groups, maxV = deviceEmojiVersion() || 99, h = '', count = 0;
    var cur = emo.target && $(emo.target) ? $(emo.target).value : '';
    function cell(x) { count++; return '<span class="emo' + (x[0] === cur ? ' cur' : '') + '" data-a="emo-pick" data-x="' + esc(x[0]) + '">' + x[0] + '</span>'; }
    if (emo.q) {
      var words = emo.q.toLowerCase().split(/\s+/);
      each(groups, function (g) {
        each(g.e, function (x) {
          if (x[2] > maxV || count >= 400) return;
          for (var i = 0; i < words.length; i++) if (x[1].indexOf(words[i]) === -1) return;
          h += cell(x);
        });
      });
      if (!count) h = '<div class="empty" style="padding:1rem">No emoji match “' + esc(emo.q) + '”</div>';
    } else {
      var g = groups[emo.cat];
      h += '<div class="emo-gh">' + esc(g.n) + '</div>';
      each(g.e, function (x) { if (x[2] <= maxV) h += cell(x); });
    }
    grid.innerHTML = h;
    grid.scrollTop = 0;
  }
  function closeEmoji() { var r = $('emoji-root'); if (r) r.innerHTML = ''; emo.target = null; }
  A['emo-open'] = function (target) { openEmoji(target); };
  A['emo-close'] = closeEmoji;
  A['emo-bg'] = function (x, y, el, ev) { if (ev.target === el) closeEmoji(); };
  A['emo-cat'] = function (i) {
    emo.cat = +i; emo.q = ''; var q = $('emo-q'); if (q) { q.value = ''; q.blur(); }
    each(toArr(document.querySelectorAll('.emo-tab')), function (t, j) { t.className = 'emo-tab' + (j === emo.cat ? ' on' : ''); });
    drawEmoji();
  };
  A['emo-pick'] = function (e) {
    var t = emo.target && $(emo.target);
    if (t) t.value = e;
    var prev = $(emo.target + '-prev');
    if (prev) prev.innerHTML = '<span class="emo-big">' + esc(e) + '</span> Change';
    closeEmoji();
  };
  document.addEventListener('input', function (ev) {
    if (ev.target && ev.target.id === 'emo-q') { emo.q = ev.target.value.replace(/^\s+|\s+$/g, ''); drawEmoji(); }
  }, false);

  // ---- Tap handling -------------------------------------------------------
  // iOS Safari is unreliable with plain "click" on non-link elements: it waits
  // ~300ms, drops taps where the finger moved a few pixels, and loses taps when
  // the DOM is re-rendered mid-touch. We detect taps ourselves from touch events,
  // fire the action immediately on touchend, and suppress the later ghost click.
  function runAction(el, target) {
    S.lastInteract = Date.now();
    var a = el.getAttribute('data-a');
    if (A[a]) A[a](el.getAttribute('data-x'), el.getAttribute('data-y'), el, { target: target });
  }
  var TAP_SLOP = 12;         // px of finger movement still counted as a tap
  var touch = null, lastTouchTap = 0, lastTapX = -99, lastTapY = -99, pressedEl = null;
  var passiveOk = false;
  try {
    var po = Object.defineProperty({}, 'passive', { get: function () { passiveOk = true; return true; } });
    window.addEventListener('ptest', null, po); window.removeEventListener('ptest', null, po);
  } catch (e) {}
  function opts(passive) { return passiveOk ? { passive: passive, capture: false } : false; }
  function isField(el) {
    var t = el && el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || t === 'BUTTON' || t === 'LABEL' || t === 'OPTION';
  }
  function scroller(el) {
    while (el && el !== document.body && el.nodeType === 1) {
      var c = ' ' + el.className + ' ';
      if (/ (scroll|grid|mbd|hscroll|flow) /.test(c)) return el;
      el = el.parentNode;
    }
    return null;
  }
  // Backdrops and full-screen layers are tappable too, but dimming them would fade
  // everything on top of them (a sheet's dimmer, sliders…), so they get no feedback.
  var NO_PRESS = { 'modal-bg': 1, 'saver-wake': 1 };
  function press(el) {
    unpress();
    if (!el || NO_PRESS[el.getAttribute('data-a')]) return;
    pressedEl = el;
    el.className += ' pressed';
  }
  function unpress() {
    if (pressedEl) { pressedEl.className = pressedEl.className.replace(/\s*pressed/g, ''); pressedEl = null; }
  }

  document.addEventListener('touchstart', function (e) {
    S.lastInteract = Date.now();
    if (e.touches.length > 1) { touch = null; unpress(); return; }
    var t = e.touches[0];
    var sc = scroller(e.target);
    touch = { x: t.clientX, y: t.clientY, at: Date.now(), moved: false, sc: sc, scTop: sc ? sc.scrollTop : 0, field: isField(e.target) || !!closest(e.target, 'data-f') };
    S.touching = true;
    // Visual feedback right away (iOS doesn't apply :active reliably).
    var el = closest(e.target, 'data-a');
    if (el && !isField(e.target)) press(el);
  }, opts(true));

  document.addEventListener('touchmove', function (e) {
    if (!touch) return;
    var t = e.touches[0];
    if (!touch.moved && (Math.abs(t.clientX - touch.x) > TAP_SLOP || Math.abs(t.clientY - touch.y) > TAP_SLOP)) {
      touch.moved = true; unpress();
    }
    // Stop the whole app from rubber-banding, but let real scroll areas scroll.
    if (!touch.sc && !touch.field && e.cancelable) e.preventDefault();
  }, opts(false));

  function endTouch() {
    S.touching = false; unpress();
    if (S.pendingRender) setTimeout(function () { if (!S.touching) requestRender(); }, 60);
  }
  document.addEventListener('touchend', function (e) {
    var tc = touch; touch = null;
    endTouch();
    if (!tc || tc.moved || e.touches.length) return;
    if (Date.now() - tc.at > 1200) return;                       // long press: ignore
    if (tc.sc && Math.abs(tc.sc.scrollTop - tc.scTop) > 2) return; // it was a scroll
    var ct = e.changedTouches[0];
    // Use what is under the finger *now*, in case the page re-rendered mid-tap.
    var target = document.elementFromPoint(ct.clientX, ct.clientY) || e.target;
    if (isField(target)) return; // let iOS focus inputs / open pickers natively
    var el = closest(target, 'data-a');
    if (!el) return;
    e.preventDefault(); // cancels the delayed ghost click
    lastTouchTap = Date.now(); lastTapX = ct.clientX; lastTapY = ct.clientY;
    var ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !el.contains(ae) && !el.getAttribute('data-keepfocus')) ae.blur();
    runAction(el, target);
  }, opts(false));
  document.addEventListener('touchcancel', function () { touch = null; endTouch(); }, opts(true));

  // Mouse / desktop fallback (and anything the touch path didn't handle).
  document.addEventListener('click', function (ev) {
    // Swallow only the ghost click iOS may still send for a tap we already handled:
    // same spot, right after, and never on form controls (Enter-to-submit and the
    // Add button synthesize clicks that must go through).
    if (Date.now() - lastTouchTap < 700 && !isField(ev.target) &&
        Math.abs((ev.clientX || 0) - lastTapX) < 30 && Math.abs((ev.clientY || 0) - lastTapY) < 30) {
      if (ev.preventDefault) ev.preventDefault();
      return;
    }
    S.lastInteract = Date.now();
    var el = closest(ev.target, 'data-a');
    if (el) runAction(el, ev.target);
  }, false);
  // Add an item to a list from the list page's input. Keeps the keyboard open
  // so several items can be entered in a row.
  function addListItem(lid) {
    var input = $('list-input');
    if (!input) return;
    var text = input.value.replace(/^\s+|\s+$/g, '');
    if (!text) { input.focus(); return; }
    var l = byId(S.data.lists, lid);
    input.value = '';
    if (l) l.items.push({ id: 'tmp' + Date.now(), text: text, done: false });
    req('POST', '/api/lists/' + lid + '/items', { text: text }, function (err) {
      if (err) toast('⚠️ ' + err); else toast('Added “' + text + '”');
      refreshState();
    });
    // Show it immediately without a full re-render (which would close the keyboard).
    var sc = document.querySelector('[data-sk="list-' + lid + '"]');
    if (sc && l) {
      var row = document.createElement('div');
      row.className = 'li';
      row.innerHTML = '<span class="check" style="border-color:' + rgba(l.color || '#888', 0.5) + '">✓</span><span class="t">' + esc(text) + '</span>';
      var firstDone = sc.querySelector('.li.done');
      if (firstDone) sc.insertBefore(row, firstDone); else sc.appendChild(row);
      var empty = sc.querySelector('.empty'); if (empty) empty.parentNode.removeChild(empty);
    }
  }
  A['list-add'] = function (lid) { addListItem(lid); };
  document.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = ev.target;
    if (f.getAttribute('data-f') === 'list-add') addListItem(f.getAttribute('data-x'));
  }, false);
  // Return / Done on the iPad keyboard
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if ((ev.keyCode === 13 || ev.key === 'Enter') && t && t.id === 'list-input') {
      ev.preventDefault();
      addListItem(t.getAttribute('data-list'));
    }
  }, false);
  document.addEventListener('focusout', function () { setTimeout(function () { if (S.pendingRender) requestRender(); }, 300); }, false);
  // Kiosk screens: a long press shouldn't open the browser's menu (text boxes keep theirs).
  document.addEventListener('contextmenu', function (ev) { if (!isField(ev.target)) ev.preventDefault(); }, false);
  document.addEventListener('dragstart', function (ev) { if (!isField(ev.target)) ev.preventDefault(); }, false);
  // Hide the mouse pointer on touchscreens. A Pi's touch monitor often reports
  // itself as a mouse, so the CSS media query alone misses it: hide the pointer
  // when the screen has touch or is touched, and bring it back when a real mouse
  // moves. ?cursor=hide / ?cursor=show forces it for this screen (remembered).
  (function () {
    var root = document.documentElement, lastTouch = 0, pref = '', hidden = false;
    try {
      var m = /[?&]cursor=(hide|show|auto)/.exec(location.search);
      if (m) { if (m[1] === 'auto') localStorage.removeItem('ps_cursor'); else localStorage.setItem('ps_cursor', m[1]); }
      pref = localStorage.getItem('ps_cursor') || '';
    } catch (e) {}
    function set(h) { if (h === hidden) return; hidden = h; if (h) root.className += ' no-cursor'; else root.className = root.className.replace(/\s*no-cursor/g, ''); }
    if (pref === 'show') return;
    if (pref === 'hide' || (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window) set(true);
    document.addEventListener('touchstart', function () { lastTouch = Date.now(); set(true); }, true);
    if (pref === 'hide') return;
    var moved = 0, lx = -1, ly = -1;
    document.addEventListener('mousemove', function (ev) {
      if (Date.now() - lastTouch < 1500 || !hidden) return;                // the mouse events a touch creates
      if (lx >= 0 && (Math.abs(ev.clientX - lx) + Math.abs(ev.clientY - ly)) > 0) moved++;
      lx = ev.clientX; ly = ev.clientY;
      if (moved > 3) { moved = 0; set(false); }
    }, true);
  })();
  each(['mousedown', 'keydown'], function (t) {
    document.addEventListener(t, function () { S.lastInteract = Date.now(); }, true);
  });

  // ------------------------------------------------------------------ fx
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.innerHTML = esc(msg); t.className = 'on';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = ''; }, 2600);
  }
  function burst(el, ch) {
    var r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (var i = 0; i < 7; i++) {
      (function (i) {
        var s = document.createElement('div');
        s.className = 'burst'; s.innerHTML = ch;
        s.style.left = (cx - 16) + 'px'; s.style.top = (cy - 16) + 'px';
        document.body.appendChild(s);
        var ang = (i / 7) * Math.PI * 2, dist = 60 + Math.random() * 50;
        setTimeout(function () {
          var tr = 'translate(' + Math.round(Math.cos(ang) * dist) + 'px,' + Math.round(Math.sin(ang) * dist - 30) + 'px) scale(1.3)';
          s.style.webkitTransform = tr; s.style.transform = tr; s.style.opacity = '0';
        }, 20);
        setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1100);
      })(i);
    }
  }

  // ------------------------------------------------------------------ screensaver & sleep
  function showSaver(mode) {
    if (S.saverMode === mode) return;
    S.saverMode = mode;
    if (mode && S.modal && S.modal.haE && S.modal.onClose) S.modal.onClose(); // don't keep a camera stream running behind the screensaver
    var sv = $('saver'), cls = '', inner = '';
    var hasPhotos = S.data.photos.length > 0;
    if (mode === 'photos' && hasPhotos) {
      inner = frame('saver', settings().screensaver.intervalSeconds || 12, false, true);
      if (settings().screensaver.showClock !== false) inner += '<div class="sv-clock"><div class="time js-time-s"></div><div class="date js-date"></div><div class="wx js-wx"></div></div>';
    } else if (mode === 'black' || mode === 'off') {
      cls = 'black';
    } else if (mode === 'dim') {
      cls = 'dim center'; inner = '<div class="sv-clock"><div class="time js-time-s"></div><div class="date js-date"></div></div>';
    } else {
      cls = 'center'; inner = '<div class="sv-clock"><div class="time js-time-s"></div><div class="date js-date"></div><div class="wx js-wx"></div></div>';
    }
    sv.className = cls;
    sv.innerHTML = inner + '<div style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:5" data-a="saver-wake"></div>';
    closeModal();
    tick();
  }
  function hideSaver() {
    S.saverMode = null;
    $('saver').className = 'hidden'; $('saver').innerHTML = '';
  }
  function checkSaver() {
    if (!S.data) return;
    if (S.phone) { if (S.saverMode) hideSaver(); return; }
    var st = settings(), now = Date.now();
    // When the server knows the household's time zone, it decides (its clock is the
    // one in docker-compose's TZ); otherwise go by this screen's own clock.
    var sc = S.srvClock;
    var sleeping = sc && sc.tz ? !!sc.asleep : !!(st.sleep && st.sleep.enabled && inRange(nowHM(), st.sleep.start, st.sleep.end));
    var recentlyWoken = now - S.lastInteract < Math.max(1, (st.sleep && st.sleep.wakeMinutes) || 2) * 60000;
    if (sleeping && !recentlyWoken) { showSaver(st.sleep.mode || 'clock'); return; }
    var idleMs = (st.screensaver.idleMinutes || 10) * 60000;
    if (!sleeping && st.screensaver.enabled && S.data.photos.length && now - S.lastInteract > idleMs && S.page !== 'photos') { showSaver('photos'); return; }
    if (S.saverMode && S.saverMode !== 'photos' && !sleeping) hideSaver();
  }

  // ------------------------------------------------------------------ clocks & timers
  function tick() {
    if (!S.data) return;
    var c = clockParts(), d = new Date();
    each(toArr(document.querySelectorAll('.js-time')), function (el) { el.innerHTML = c.t; });
    each(toArr(document.querySelectorAll('.js-ampm')), function (el) { el.innerHTML = c.ap; });
    each(toArr(document.querySelectorAll('.js-time-s')), function (el) { el.innerHTML = c.t + (c.ap ? ' <span style="font-size:.45em;opacity:.7">' + c.ap + '</span>' : ''); });
    each(toArr(document.querySelectorAll('.js-date')), function (el) { el.innerHTML = fmtDateLong(d); });
    if (S.weather && S.weather.current) {
      each(toArr(document.querySelectorAll('.js-wx')), function (el) { el.innerHTML = S.weather.current.icon + ' ' + S.weather.current.temp + '° ' + esc(S.weather.current.label); });
    }
  }

  var lastDay = todayStr(), lastMinute = -1;
  setInterval(function () {
    slideTick(false);
    var d = new Date();
    if (d.getMinutes() !== lastMinute) {
      lastMinute = d.getMinutes();
      tick();
      checkSaver();
      if (S.data && settings().theme.mode === 'auto') applyTheme();
      if (S.page === 'calendar' && S.cal.view === 'day' && d.getMinutes() % 5 === 0) requestRender();
    }
    if (todayStr() !== lastDay) {
      lastDay = todayStr();
      S.cal.date = new Date(); S.choreDate = null; S.mealWeek = null;
      loadEvents(true); loadWeather();
    }
    // Long-running kiosk hygiene: reload once a night (picks up app updates, frees memory).
    if (d.getHours() === 3 && d.getMinutes() === 30 && Date.now() - S.bootAt > 3 * 3600000) location.reload();
  }, 1000);

  setInterval(function () { if (haVisible()) haCams(false); }, 10000);
  function poll() {
    req('GET', '/api/version', null, function (err, d) {
      if (err) {
        S.fails++;
        if (S.fails >= 3 && !$('offline')) {
          var o = document.createElement('div'); o.id = 'offline'; o.className = 'offline'; o.innerHTML = 'Can’t reach server — retrying…';
          document.body.appendChild(o);
        }
      } else {
        if (S.fails && $('offline')) $('offline').parentNode.removeChild($('offline'));
        S.fails = 0;
        var hadClock = S.srvClock;
        S.srvClock = d.clock || null;
        if (S.srvClock && (!hadClock || hadClock.asleep !== S.srvClock.asleep)) checkSaver();
        if (d.version !== S.version) refreshState();
      }
      setTimeout(poll, 8000);
      setTimeout(haPoll, 500);
    });
  }

  window.addEventListener('resize', function () { scale(); requestRender(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { scale(); render(); }, 300); });
  // ------------------------------------------------------------------ smart home (Home Assistant)
  // The server holds the Home Assistant connection; we poll it for the states of
  // the devices on the layout and patch the tiles in place.
  var HAS = { seq: 0, states: {}, status: '', error: '', view: 0, at: 0, timer: null, pend: {}, camAt: 0 };
  function haInfo() { return (S.data && S.data.ha) || { configured: false, views: [], favorites: [] }; }
  function haDom(id) { return String(id).split('.')[0]; }
  function haSt(id) { return HAS.states[id] || null; }
  var HA_ICONS = { light: '💡', switch: '🔌', input_boolean: '🔘', fan: '🌀', climate: '🌡️', cover: '🪟', lock: '🔒', scene: '🎬', script: '📜', button: '🔲', input_button: '🔲',
    automation: '🤖', media_player: '📺', camera: '📷', sensor: '📈', binary_sensor: '⚪', weather: '⛅', vacuum: '🧹', person: '🧑', device_tracker: '📍', input_number: '🔢',
    number: '🔢', input_select: '📋', select: '📋', alarm_control_panel: '🛡️', sun: '☀️', update: '⬆️', siren: '🚨', humidifier: '💧', water_heater: '♨️', valve: '🚰', lawn_mower: '🌱', timer: '⏲️', counter: '🔢', event: '🔔' };
  var HA_DC = { door: '🚪', garage_door: '🚗', window: '🪟', opening: '🚪', motion: '🏃', occupancy: '🏃', presence: '🏠', moisture: '💧', smoke: '🔥', gas: '⚠️', carbon_monoxide: '⚠️',
    temperature: '🌡️', humidity: '💧', battery: '🔋', power: '⚡', energy: '⚡', illuminance: '☀️', garage: '🚗', gate: '🚧', blind: '🪟', shade: '🪟', curtain: '🪟', shutter: '🪟',
    tv: '📺', speaker: '🔊', receiver: '🔊', outlet: '🔌', plug: '🔌', lock: '🔒', vibration: '〰️', sound: '🔊', problem: '⚠️', connectivity: '📶', pm25: '🌫️', co2: '🌫️' };
  function haIcon(id, st) {
    var d = haDom(id), a = (st && st.a) || {}, s = st ? st.s : '';
    if (d === 'lock') return s === 'unlocked' || s === 'open' ? '🔓' : '🔒';
    if (d === 'person' || d === 'device_tracker') return s === 'home' ? '🏠' : '🧑';
    if (d === 'weather') return { sunny: '☀️', 'clear-night': '🌙', partlycloudy: '⛅', cloudy: '☁️', rainy: '🌧️', pouring: '🌧️', snowy: '🌨️', lightning: '🌩️', 'lightning-rainy': '⛈️', fog: '🌫️', windy: '💨' }[s] || '⛅';
    if (d === 'binary_sensor' && a.device_class === 'opening' && s === 'on') return '🔓';
    if (a.device_class && HA_DC[a.device_class] && d !== 'light') return HA_DC[a.device_class];
    return HA_ICONS[d] || '•';
  }
  function haName(item, st) { return item.name || (st && st.a.friendly_name) || item.e; }
  function cap(s) { s = String(s || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); }
  function haNum(v) { var n = Number(v); if (!isFinite(n)) return v; return Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10); }
  function haDeg(v) { return v == null ? '' : haNum(v) + '°'; }
  // Is the device "on" (lit up tile)?
  function haOn(id, st) {
    if (!st) return false;
    var d = haDom(id), s = st.s;
    if (d === 'climate') return s !== 'off' && s !== 'unavailable';
    if (d === 'cover' || d === 'valve') return s === 'open' || s === 'opening' || s === 'closing';
    if (d === 'lock') return s === 'unlocked' || s === 'open' || s === 'jammed';
    if (d === 'media_player') return s === 'playing' || s === 'on' || s === 'paused' || s === 'buffering';
    if (d === 'vacuum' || d === 'lawn_mower') return s === 'cleaning' || s === 'mowing' || s === 'returning';
    if (d === 'person' || d === 'device_tracker') return s === 'home';
    if (d === 'alarm_control_panel') return s.indexOf('armed') === 0 || s === 'triggered';
    return s === 'on';
  }
  function haWarn(id, st) {
    if (!st) return false;
    var d = haDom(id), dc = st.a.device_class;
    if (d === 'lock') return st.s !== 'locked';
    if ((d === 'cover') && (dc === 'garage' || dc === 'gate')) return st.s !== 'closed';
    if (d === 'binary_sensor' && st.s === 'on' && /^(door|garage_door|window|opening|moisture|smoke|gas|carbon_monoxide|problem|safety|tamper)$/.test(dc || '')) return true;
    if (d === 'alarm_control_panel') return st.s === 'triggered';
    return false;
  }
  function haStateText(id, st) {
    if (!st) return 'Not found';
    var d = haDom(id), a = st.a, s = st.s;
    if (s === 'unavailable') return 'Unavailable';
    if (s === 'unknown' && d !== 'scene' && d !== 'button' && d !== 'input_button') return '—';
    switch (d) {
      case 'light': return s === 'on' ? (a.brightness != null ? Math.round(a.brightness / 2.55) + '%' : 'On') : 'Off';
      case 'fan': return s === 'on' ? (a.percentage != null ? a.percentage + '%' : 'On') : 'Off';
      case 'climate':
        var act = a.hvac_action ? cap(a.hvac_action) : cap(s);
        return (a.current_temperature != null ? haDeg(a.current_temperature) + ' · ' : '') + (s === 'off' ? 'Off' : act + (a.temperature != null ? ' to ' + haDeg(a.temperature) : ''));
      case 'water_heater': return cap(s) + (a.temperature != null ? ' · ' + haDeg(a.temperature) : '');
      case 'cover': case 'valve':
        return cap(s) + (a.current_position != null && s === 'open' && a.current_position < 100 ? ' · ' + a.current_position + '%' : '');
      case 'lock': return cap(s);
      case 'scene': case 'script': return s === 'on' ? 'Running…' : 'Tap to run';
      case 'button': case 'input_button': return 'Tap to press';
      case 'media_player':
        if (s === 'playing' || s === 'paused') return (s === 'paused' ? '⏸ ' : '▶ ') + (a.media_title || a.app_name || cap(s)) + (a.media_artist ? ' · ' + a.media_artist : '');
        return cap(s);
      case 'binary_sensor':
        var dc = a.device_class || '';
        if (/^(door|garage_door|window|opening)$/.test(dc)) return s === 'on' ? 'Open' : 'Closed';
        if (/^(motion|occupancy|presence)$/.test(dc)) return s === 'on' ? 'Detected' : 'Clear';
        if (dc === 'moisture') return s === 'on' ? 'Wet' : 'Dry';
        if (dc === 'lock') return s === 'on' ? 'Unlocked' : 'Locked';
        if (dc === 'connectivity') return s === 'on' ? 'Connected' : 'Disconnected';
        if (dc === 'battery') return s === 'on' ? 'Low' : 'Normal';
        if (/^(smoke|gas|carbon_monoxide|problem|safety|sound|vibration|tamper)$/.test(dc)) return s === 'on' ? 'Detected' : 'Clear';
        return s === 'on' ? 'On' : 'Off';
      case 'sensor': case 'input_number': case 'number': case 'counter':
        return haNum(s) + (a.unit_of_measurement ? (a.unit_of_measurement.length <= 2 && a.unit_of_measurement !== 'lx' ? '' : ' ') + a.unit_of_measurement : '');
      case 'person': case 'device_tracker': return s === 'home' ? 'Home' : s === 'not_home' ? 'Away' : cap(s);
      case 'weather': return cap(s) + (a.temperature != null ? ' · ' + haDeg(a.temperature) : '');
      case 'vacuum': return cap(s) + (a.battery_level != null ? ' · 🔋' + a.battery_level + '%' : '');
      case 'alarm_control_panel': return cap(s.replace('armed_', 'Armed ').replace('_', ' '));
      case 'sun': return s === 'above_horizon' ? 'Up' : 'Down';
      case 'update': return s === 'on' ? 'Update available' : 'Up to date';
      case 'camera': return '';
      default: return cap(s);
    }
  }
  // tap = do the obvious thing; complex devices open a sheet
  var HA_TOGGLE = { light: 1, switch: 1, input_boolean: 1, fan: 1, automation: 1, siren: 1, humidifier: 1 };
  var HA_RUN = { scene: 1, script: 1, button: 1, input_button: 1 };
  function haHasMore(id, st) {
    var d = haDom(id), a = (st && st.a) || {};
    if (d === 'light') { var m = a.supported_color_modes || []; return m.length && !(m.length === 1 && m[0] === 'onoff'); }
    if (d === 'fan') return a.percentage != null;
    return false;
  }
  function haTileColor(id, st) {
    if (!st || !haOn(id, st)) return '';
    var d = haDom(id), a = st.a;
    if (d === 'light' && a.rgb_color && a.rgb_color.length === 3) return 'rgb(' + a.rgb_color.join(',') + ')';
    if (d === 'light') return '#ffc94a';
    if (d === 'climate') return a.hvac_action === 'cooling' || st.s === 'cool' ? '#4aa3ff' : a.hvac_action === 'idle' ? '' : '#ff8a3d';
    return '';
  }
  function haSig(item, st) { return st ? st.s + '|' + JSON.stringify(st.a) : 'x'; }
  function haTile(item, compact) {
    if (item.text) return '<div class="ha-tile ha-text wide">' + (item.title ? '<b>' + esc(item.title) + '</b><br>' : '') + esc(item.text) + '</div>';
    var id = item.e, st = haSt(id), d = haDom(id), on = haOn(id, st), warn = haWarn(id, st);
    var cls = 'ha-tile' + (on ? ' on' : '') + (warn ? ' warn' : '') + (!st || st.s === 'unavailable' ? ' unav' : '') + (item.wide && !compact ? ' wide' : '') + (d === 'camera' ? ' cam' : '');
    var attrs = ' data-he="' + esc(id) + '"' + (item.name ? ' data-hn="' + esc(item.name) + '"' : '') + (item.wide ? ' data-hw="1"' : '') + (item.rows ? ' data-hr="' + item.rows + '" data-hf="' + (item.w || 1) + '"' : '') + (compact ? ' data-hc="1"' : '') + ' data-sig="' + esc(haSig(item, st)) + '"';
    if (d === 'camera') {
      // a height set in Home Assistant (rows) — one row matches one tile, like HA's grid
      var camH = item.rows && !compact ? ' style="padding-bottom:' + haCamPct(item.rows, item.w || 1) + '%"' : '';
      return '<div class="' + cls + '" data-a="ha-tap" data-x="' + esc(id) + '"' + attrs + '><div class="ha-cam" data-cam="' + esc(id) + '"' + camH + '></div>' +
        '<div class="ha-camname">' + esc(haName(item, st)) + '</div></div>';
    }
    var col = haTileColor(id, st);
    var h = '<div class="' + cls + '" data-a="ha-tap" data-x="' + esc(id) + '"' + attrs + '>' +
      '<span class="ha-ic' + (HA_TOGGLE[d] ? ' tap' : '') + '"' + (HA_TOGGLE[d] ? ' data-a="ha-sheet" data-x="' + esc(id) + '"' : '') + (col ? ' style="background:' + col + '"' : '') + '>' + haIcon(id, st) + '</span>' +
      '<span class="ha-tx"><span class="ha-n">' + esc(haName(item, st)) + '</span><span class="ha-s">' + esc(haStateText(id, st)) + '</span></span>';
    return h + '</div>';
  }
  // Keep Home Assistant's proportions for a camera sized on its grid: rows are 56px
  // with 8px gaps, and a 12-column section is about 400px wide.
  function haCamPct(rows, w) {
    var cols = Math.max(1, Math.round(w * 12)), colW = (400 - 11 * 8) / 12;
    return ((rows * 56 + (rows - 1) * 8) / (cols * colW + (cols - 1) * 8) * 100).toFixed(2);
  }
  function haBadge(item) {
    var st = haSt(item.e);
    return '<span class="ha-badge' + (haWarn(item.e, st) ? ' warn' : '') + '" data-a="ha-tap" data-x="' + esc(item.e) + '" data-hb="1">' + haIcon(item.e, st) + ' ' +
      esc(haStateText(item.e, st)) + '</span>';
  }

  PAGES.smarthome = function () {
    var info = haInfo();
    if (!info.configured) return header('Smart Home') + '<div class="pc"><div class="empty" style="padding:2rem">Connect Home Assistant in the admin console under <b>Smart Home</b>.</div></div>';
    var views = info.views || [];
    if (HAS.view >= views.length) HAS.view = 0;
    var right = '';
    if (views.length > 1) {
      right = '<div class="ha-views hscroll">';
      each(views, function (v, i) { right += '<span class="chip' + (i === HAS.view ? ' on' : '') + '" data-a="ha-view" data-x="' + i + '">' + esc(v.title) + '</span>'; });
      right += '</div>';
    }
    var h = header('Smart Home', '', S.phone ? '' : right);
    h += '<div class="pc"><div class="scroll" data-sk="ha-' + HAS.view + '"><div class="ha-wrap">';
    if (S.phone && right) h += right;
    if (HAS.status === 'error' || (HAS.seq && HAS.status && HAS.status !== 'connected')) h += '<div class="ha-banner">⚠️ ' + esc(HAS.error || 'Can’t reach Home Assistant right now.') + '</div>';
    var v = views[HAS.view];
    if (!v) h += '<div class="empty" style="padding:2rem">No devices to show yet. Choose a dashboard or devices in the admin console under <b>Smart Home</b>.</div>';
    else if (v.layout === 'sections') h += haSections(v);
    else each(v.groups, function (g) {
      if (g.badges) { h += '<div class="ha-badges">' + map(g.items, haBadge).join('') + '</div>'; return; }
      if (g.title) h += '<div class="ha-gt">' + esc(g.title) + '</div>';
      h += '<div class="ha-grid">' + map(g.items, function (it) { return haTile(it); }).join('') + '</div>';
    });
    return h + '</div></div></div>';
  };
  // A Home Assistant "sections" view, laid out like Home Assistant: sections side
  // by side (as many as fit, up to the view's maximum), and every card at the
  // width it has on its section's 12-column grid.
  function haSections(v) {
    var h = '', secs = [], bySec = {};
    each(v.groups, function (g) {
      if (g.badges) { h += '<div class="ha-badges">' + map(g.items, haBadge).join('') + '</div>'; return; }
      var k = g.sec == null ? 'x' : g.sec;
      if (!bySec[k]) { bySec[k] = { span: (v.spans && v.spans[g.sec]) || 1, groups: [] }; secs.push(bySec[k]); }
      bySec[k].groups.push(g);
    });
    var main = $('main'), rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    var widthRem = ((main && main.offsetWidth) || window.innerWidth) / rem;
    var total = 0; each(secs, function (x) { total += x.span; });
    var n = Math.max(1, Math.min(v.cols || 4, total, Math.floor(widthRem / (S.phone ? 30 : 17.5))));
    h += '<div class="ha-secs">';
    each(secs, function (x) {
      h += '<div class="ha-sec" style="width:' + (Math.min(n, x.span) / n * 100).toFixed(3) + '%">';
      each(x.groups, function (g) {
        if (g.title) h += '<div class="ha-gt">' + esc(g.title) + '</div>';
        h += '<div class="ha-grid sg">' + map(g.items, function (it) {
          var w = it.w || (it.wide ? 1 : 0.5);
          return '<div class="ha-cell' + (w < 0.3 ? ' narrow' : '') + '" style="width:' + (w * 100).toFixed(2) + '%">' + haTile(it) + '</div>';
        }).join('') + '</div>';
      });
      h += '</div>';
    });
    return h + '</div>';
  }
  W.smarthome = function (o, wid) {
    var info = haInfo();
    var right = '<span class="more" data-a="nav" data-x="smarthome">All ›</span>';
    if (!info.configured) return card(o.title || 'Smart Home', '<div class="empty">Connect Home Assistant in the admin console.</div>');
    if (!info.favorites.length) return card(o.title || 'Smart Home', '<div class="empty">Pick favorite devices in the admin console under Smart Home.</div>', right, wid);
    return card(o.title || 'Smart Home', '<div class="ha-grid compact">' + map(info.favorites, function (e) { return haTile({ e: e }, true); }).join('') + '</div>', right, wid);
  };

  // Replace tiles whose state changed. Never while a finger is down.
  function haPatch() {
    if (S.touching) { setTimeout(haPatch, 300); return; }
    each(toArr(document.querySelectorAll('[data-he]')), function (el) {
      var item = { e: el.getAttribute('data-he'), name: el.getAttribute('data-hn') || '', wide: !!el.getAttribute('data-hw'), rows: parseInt(el.getAttribute('data-hr'), 10) || 0, w: parseFloat(el.getAttribute('data-hf')) || 0 };
      if (el.getAttribute('data-sig') === haSig(item, haSt(item.e))) return;
      var tmp = document.createElement('div'); tmp.innerHTML = haTile(item, !!el.getAttribute('data-hc'));
      var nu = tmp.firstChild, cam = el.querySelector('.ha-cam');
      if (cam && nu.querySelector('.ha-cam')) nu.querySelector('.ha-cam').style.backgroundImage = cam.style.backgroundImage;
      el.parentNode.replaceChild(nu, el);
    });
    each(toArr(document.querySelectorAll('[data-hb]')), function (el) {
      var e = el.getAttribute('data-x'), tmp = document.createElement('div'); tmp.innerHTML = haBadge({ e: e });
      if (tmp.firstChild.innerHTML !== el.innerHTML || tmp.firstChild.className !== el.className) el.parentNode.replaceChild(tmp.firstChild, el);
    });
    if (S.modal && S.modal.haE && !S.modal.haBusy) haSheetRefresh();
  }
  function haCams(force) {
    if (document.hidden || S.saverMode) return;
    var now = Date.now();
    if (!force && now - HAS.camAt < 9000) return;
    HAS.camAt = now;
    each(toArr(document.querySelectorAll('[data-cam]')), function (el) {
      var w = Math.min(1200, Math.round((el.offsetWidth || 400) * (window.devicePixelRatio || 1)));
      var src = '/api/ha/camera/' + encodeURIComponent(el.getAttribute('data-cam')) + '?w=' + w + '&t=' + now;
      var img = new Image();
      img.onload = function () { el.style.backgroundImage = 'url(' + src + ')'; el.className = el.className.replace(' err', ''); };
      img.onerror = function () { if (el.className.indexOf(' err') < 0) el.className += ' err'; };
      img.src = src;
    });
  }
  function haVisible() {
    return S.page === 'smarthome' || !!document.querySelector('[data-he]') || !!(S.modal && S.modal.haE);
  }
  function haPoll() {
    clearTimeout(HAS.timer);
    var info = haInfo();
    if (!info.configured || document.hidden) { HAS.timer = setTimeout(haPoll, 15000); return; }
    req('GET', '/api/ha/state?since=' + HAS.seq, null, function (err, d) {
      HAS.at = Date.now();
      if (!err && d && !d.same) {
        HAS.seq = d.seq; HAS.status = d.status; HAS.error = d.error || '';
        var st = d.states || {};
        // keep an optimistic value briefly, until Home Assistant reports a change
        for (var k in HAS.pend) {
          if (HAS.pend[k].until > Date.now() && HAS.states[k] && st[k] && haSig({}, st[k]) === HAS.pend[k].from) st[k] = HAS.states[k];
          else delete HAS.pend[k];
        }
        HAS.states = st;
        haPatch();
        if (S.page === 'smarthome' && !document.querySelector('.ha-banner') !== (HAS.status === 'connected' || !HAS.status)) requestRender();
      }
      haCams(false);
      var fast = S.page === 'smarthome' || (S.modal && S.modal.haE);
      HAS.timer = setTimeout(haPoll, err ? 8000 : fast ? 1500 : haVisible() ? 4000 : 20000);
    });
  }
  function haAfterRender() {
    if (!haInfo().configured) return;
    if (haVisible()) {
      if (Date.now() - HAS.at > 2500) haPoll();
      haCams(true);
    }
  }

  // ---- actions
  function haNeedsPin(id, action) {
    var info = haInfo(), pin = info.pin || {}, st = haSt(id), d = haDom(id), dc = st && st.a.device_class;
    if (!settings().hasPin) return false;
    if (d === 'lock' && pin.locks && (action === 'unlock' || action === 'open' || (action === 'toggle' && st && st.s === 'locked'))) return true;
    if ((d === 'cover' || d === 'valve') && pin.garage && (dc === 'garage' || dc === 'gate') && (action === 'open' || action === 'position' || action === 'toggle')) return true;
    if (d === 'alarm_control_panel' && pin.alarm && action === 'disarm') return true;
    return false;
  }
  function haOptimistic(id, action, value) {
    var st = haSt(id); if (!st) return;
    var d = haDom(id), from = haSig({}, st), n = { s: st.s, a: JSON.parse(JSON.stringify(st.a)), lc: st.lc };
    if (action === 'toggle' && HA_TOGGLE[d]) n.s = st.s === 'on' ? 'off' : 'on';
    else if (action === 'brightness') { n.s = value > 0 ? 'on' : 'off'; n.a.brightness = Math.round(value * 2.55); }
    else if (action === 'percentage') { n.s = value > 0 ? 'on' : 'off'; n.a.percentage = value; }
    else if (action === 'temp') n.a.temperature = value;
    else if (action === 'hvac') n.s = value;
    else if (action === 'volume') n.a.volume_level = value / 100;
    else if (action === 'option') n.s = value;
    else if (action === 'lock') n.s = 'locking';
    else if (action === 'unlock') n.s = 'unlocking';
    else if (action === 'open') n.s = 'opening';
    else if (action === 'close') n.s = 'closing';
    else if (action === 'play_pause') n.s = st.s === 'playing' ? 'paused' : 'playing';
    else return;
    HAS.states[id] = n; HAS.pend[id] = { until: Date.now() + 4000, from: HAS.pend[id] ? HAS.pend[id].from : from };
    haPatch();
  }
  function haSend(id, action, value, pin) {
    if (pin == null && haNeedsPin(id, action)) {
      var keep = S.modal && S.modal.haE ? S.modal.haE : null;
      requirePin(function (p) { haSend(id, action, value, p); if (keep) haSheet(keep); });
      return;
    }
    haOptimistic(id, action, value);
    req('POST', '/api/ha/act', { e: id, action: action, value: value, pin: pin || '' }, function (err, d) {
      if (err) {
        delete HAS.pend[id];
        if (d && d.pin) { requirePin(function (p) { haSend(id, action, value, p); }); return; }
        toast('⚠️ ' + err);
      }
      HAS.seq = 0; setTimeout(haPoll, 350);
    });
  }
  A['ha-view'] = function (i) { HAS.view = Number(i) || 0; render(); };
  A['ha-tap'] = function (id) {
    var st = haSt(id), d = haDom(id);
    if (!st || st.s === 'unavailable') { haSheet(id); return; }
    if (HA_TOGGLE[d]) { haSend(id, 'toggle'); return; }
    if (HA_RUN[d]) {
      haSend(id, 'run');
      var el = document.querySelector('[data-he="' + id + '"] .ha-s'); if (el) el.innerHTML = '✓ Done';
      return;
    }
    haSheet(id);
  };
  A['ha-sheet'] = function (id) { haSheet(id); };
  A['ha-do'] = function (id, spec) {
    var i = String(spec).indexOf(':'), action = i < 0 ? spec : spec.slice(0, i), value = i < 0 ? undefined : spec.slice(i + 1);
    if (value !== undefined && /^-?\d+(\.\d+)?$/.test(value)) value = Number(value);
    if (action === 'color') value = map(String(value).split(','), Number);
    haSend(id, action, value);
  };
  // thermostat +/-: change the number right away, send once tapping stops
  var haTempTimer = null;
  A['ha-temp'] = function (id, delta) {
    var st = haSt(id); if (!st) return;
    var step = st.a.target_temp_step || (st.a.temperature_unit === '°C' ? 0.5 : 1);
    var cur = S.modal.haTemp != null ? S.modal.haTemp : (st.a.temperature != null ? st.a.temperature : st.a.current_temperature || 70);
    var v = Math.round((cur + Number(delta) * step) / step) * step;
    if (st.a.min_temp != null) v = Math.max(st.a.min_temp, v);
    if (st.a.max_temp != null) v = Math.min(st.a.max_temp, v);
    S.modal.haTemp = v; S.modal.haBusy = true;
    var el = $('ha-target'); if (el) el.innerHTML = haDeg(v);
    clearTimeout(haTempTimer);
    haTempTimer = setTimeout(function () { if (S.modal) { S.modal.haBusy = false; S.modal.haTemp = null; } haSend(id, 'temp', v); }, 900);
  };
  // sliders (brightness, volume, position, fan speed)
  document.addEventListener('change', function (e) {
    var t = e.target, act = t && t.getAttribute && t.getAttribute('data-ha-act');
    if (!act) return;
    if (S.modal) S.modal.haBusy = false;
    haSend(t.getAttribute('data-ha-e'), act, Number(t.value));
  }, false);
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.getAttribute || !t.getAttribute('data-ha-act')) return;
    if (S.modal) S.modal.haBusy = true;
    var lab = $('ha-rv-' + t.getAttribute('data-ha-act')); if (lab) lab.innerHTML = t.value + '%';
  }, false);

  // ---- detail sheet
  function haRange(id, act, label, v) {
    return '<div class="ha-rng"><div class="ha-rl"><span>' + label + '</span><b id="ha-rv-' + act + '">' + Math.round(v) + '%</b></div>' +
      '<input type="range" min="0" max="100" step="1" value="' + Math.round(v) + '" data-ha-act="' + act + '" data-ha-e="' + esc(id) + '"></div>';
  }
  // Home Assistant–style dimmer: a tall bar you drag up and down
  function haDimmer(id, act, v, color) {
    v = Math.round(v);
    return '<div class="ha-dimwrap"><div class="ha-dim" data-ha-dim="' + act + '" data-ha-e="' + esc(id) + '" data-v="' + v + '">' +
      '<div class="ha-dimfill" style="height:' + v + '%;background:' + (color || 'var(--accent)') + '"></div>' +
      '<div class="ha-dimlab">' + (v ? v + '%' : 'Off') + '</div></div></div>';
  }
  function wireDimmer() {
    var el = document.querySelector('[data-ha-dim]');
    if (!el || el.getAttribute('data-wired')) return;
    el.setAttribute('data-wired', '1');
    var fill = el.firstChild, lab = el.lastChild, cur = Number(el.getAttribute('data-v')) || 0, dragging = false, startV = cur;
    // The label sits at the top of the bar. Once the fill reaches it, switch
    // to dark or white text depending on how bright the fill color is.
    var onFill = '#fff';
    try {
      var m = /(\d+)\D+(\d+)\D+(\d+)/.exec(window.getComputedStyle(fill).backgroundColor || '');
      if (m && (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) / 255 > 0.6) onFill = '#1b1d24';
    } catch (e) {}
    function paintLabel() {
      var covered = (lab.offsetTop + lab.offsetHeight / 2) >= el.offsetHeight * (1 - cur / 100);
      lab.style.color = covered ? onFill : '';
    }
    function at(y) {
      var r = el.getBoundingClientRect();
      cur = Math.max(0, Math.min(100, Math.round((r.bottom - y) / r.height * 100)));
      fill.style.height = cur + '%'; lab.innerHTML = cur ? cur + '%' : 'Off';
      paintLabel();
    }
    paintLabel();
    function begin(y) { dragging = true; startV = cur; if (S.modal) S.modal.haBusy = true; el.className = 'ha-dim active'; at(y); }
    function finish() {
      if (!dragging) return; dragging = false; el.className = 'ha-dim';
      if (S.modal) S.modal.haBusy = false;
      haSend(el.getAttribute('data-ha-e'), el.getAttribute('data-ha-dim'), cur);
    }
    el.addEventListener('touchstart', function (e) { if (e.touches.length === 1) begin(e.touches[0].clientY); }, opts(true));
    el.addEventListener('touchmove', function (e) { if (!dragging) return; if (e.cancelable) e.preventDefault(); at(e.touches[0].clientY); }, opts(false));
    el.addEventListener('touchend', finish, false);
    el.addEventListener('touchcancel', finish, false);
    el.addEventListener('mousedown', function (e) {
      if (lastTouchTap && Date.now() - lastTouchTap < 800) return;
      e.preventDefault(); begin(e.clientY);
      function mv(ev) { at(ev.clientY); }
      function up() { document.removeEventListener('mousemove', mv, false); document.removeEventListener('mouseup', up, false); finish(); }
      document.addEventListener('mousemove', mv, false); document.addEventListener('mouseup', up, false);
    }, false);
  }
  function haBtn(id, spec, label, cls) { return '<span class="btn ' + (cls || '') + '" data-a="ha-do" data-x="' + esc(id) + '" data-y="' + esc(spec) + '">' + label + '</span>'; }
  function haSheetBody(id) {
    var st = haSt(id), d = haDom(id);
    if (!st) return '<p class="muted">This device isn’t available in Home Assistant right now.</p>';
    var a = st.a, s = st.s, h = '<div class="ha-sh-top"><span class="ha-ic big' + (haOn(id, st) ? ' on' : '') + '"' + (haTileColor(id, st) ? ' style="background:' + haTileColor(id, st) + '"' : '') + '>' + haIcon(id, st) + '</span>' +
      '<div><div class="ha-sh-s">' + esc(haStateText(id, st) || cap(s)) + '</div>' + (st.lc ? '<div class="muted small">Changed ' + timeAgo(st.lc) + '</div>' : '') + '</div></div>';
    if (s === 'unavailable') return h + '<p class="muted">Home Assistant says this device is unavailable.</p>';
    if (d === 'light') {
      if (haHasMore(id, st)) h += haDimmer(id, 'brightness', s === 'on' ? (a.brightness != null ? a.brightness / 2.55 : 100) : 0, a.rgb_color && a.rgb_color.length === 3 ? 'rgb(' + a.rgb_color.join(',') + ')' : '#ffc94a');
      h += '<div class="ha-row">' + haBtn(id, 'on', 'On', s === 'on' ? 'primary' : '') + haBtn(id, 'off', 'Off', s !== 'on' ? 'primary' : '') + '</div>';
      var cm = a.supported_color_modes || [];
      if (cm.join(',').match(/rgb|hs|xy/)) {
        h += '<div class="ha-colors">';
        each([[255, 180, 100], [255, 255, 255], [255, 80, 60], [255, 160, 40], [255, 230, 60], [80, 220, 100], [60, 160, 255], [150, 90, 255], [255, 90, 200]], function (c) {
          h += '<span class="ha-sw" style="background:rgb(' + c.join(',') + ')" data-a="ha-do" data-x="' + esc(id) + '" data-y="color:' + c.join(',') + '"></span>';
        });
        h += '</div>';
      }
    } else if (d === 'fan') {
      if (a.percentage != null) h += haDimmer(id, 'percentage', s === 'on' ? a.percentage : 0);
      h += '<div class="ha-row">' + haBtn(id, 'on', 'On', s === 'on' ? 'primary' : '') + haBtn(id, 'off', 'Off', s !== 'on' ? 'primary' : '') + '</div>';
    } else if (d === 'climate' || d === 'water_heater') {
      var tgt = a.temperature;
      if (tgt != null) h += '<div class="ha-thermo"><span class="btn icon big" data-a="ha-temp" data-x="' + esc(id) + '" data-y="-1">−</span><div><div class="ha-target" id="ha-target">' + haDeg(tgt) + '</div><div class="muted small">' +
        (a.current_temperature != null ? 'Now ' + haDeg(a.current_temperature) : 'Target') + '</div></div><span class="btn icon big" data-a="ha-temp" data-x="' + esc(id) + '" data-y="1">+</span></div>';
      else if (a.target_temp_low != null) h += '<p class="muted">Range ' + haDeg(a.target_temp_low) + ' – ' + haDeg(a.target_temp_high) + ' (change it in Home Assistant)</p>';
      if (a.hvac_modes && a.hvac_modes.length) {
        h += '<div class="ha-row wrap">';
        each(a.hvac_modes, function (m) { h += haBtn(id, 'hvac:' + m, ({ heat_cool: 'Auto', fan_only: 'Fan' }[m]) || cap(m), m === s ? 'primary' : ''); });
        h += '</div>';
      }
    } else if (d === 'cover' || d === 'valve') {
      h += '<div class="ha-row">' + haBtn(id, 'open', '▲ Open') + haBtn(id, 'stop', '■ Stop') + haBtn(id, 'close', '▼ Close') + '</div>';
      if (d === 'cover' && a.current_position != null) h += haRange(id, 'position', 'Position', a.current_position);
    } else if (d === 'lock') {
      h += '<div class="ha-row">' + haBtn(id, 'lock', '🔒 Lock', s === 'locked' ? 'primary' : '') + haBtn(id, 'unlock', '🔓 Unlock', s === 'unlocked' ? 'primary' : '') + '</div>';
    } else if (d === 'media_player') {
      if (s !== 'off') h += '<div class="ha-row">' + haBtn(id, 'previous', '⏮') + haBtn(id, 'play_pause', s === 'playing' ? '⏸' : '▶', 'primary') + haBtn(id, 'next', '⏭') + '</div>';
      if (a.volume_level != null) h += haRange(id, 'volume', 'Volume', a.volume_level * 100);
      h += '<div class="ha-row">' + haBtn(id, s === 'off' ? 'on' : 'off', s === 'off' ? 'Turn on' : 'Turn off') + '</div>';
    } else if (d === 'vacuum' || d === 'lawn_mower') {
      h += '<div class="ha-row">' + haBtn(id, d === 'vacuum' ? 'start' : 'toggle', '▶ Start', 'primary') + (d === 'vacuum' ? haBtn(id, 'dock', '⌂ Dock') : '') + '</div>';
    } else if (d === 'input_select' || d === 'select') {
      h += '<div class="ha-row wrap">';
      each(a.options || [], function (o) { h += haBtn(id, 'option:' + o, esc(o), o === s ? 'primary' : ''); });
      h += '</div>';
    } else if (d === 'camera') {
      h = '<div class="ha-livebox"><div class="ha-cam big" data-cam="' + esc(id) + '"></div>' +
        '<img class="ha-live" alt="" style="display:none"><span class="ha-livetag" style="display:none">● LIVE</span></div>';
    } else if (HA_RUN[d]) {
      h += '<div class="ha-row">' + haBtn(id, 'run', d === 'scene' ? 'Activate' : d === 'script' ? 'Run' : 'Press', 'primary') + '</div>';
    } else if (HA_TOGGLE[d]) {
      h += '<div class="ha-row">' + haBtn(id, 'on', 'On', s === 'on' ? 'primary' : '') + haBtn(id, 'off', 'Off', s !== 'on' ? 'primary' : '') + '</div>';
    }
    return h;
  }
  function haSheet(id) {
    var st = haSt(id), title = (st && st.a.friendly_name) || id;
    var it = document.querySelector('[data-he="' + id + '"]'); if (it && it.getAttribute('data-hn')) title = it.getAttribute('data-hn');
    openModal({ title: title, body: '<div id="ha-sheet">' + haSheetBody(id) + '</div>', wide: haDom(id) === 'camera' });
    S.modal.haE = id; S.modal.haSig = haSig({}, st);
    wireDimmer();
    if (haDom(id) === 'camera') { haCams(true); haLive(id); S.modal.onClose = haLiveStop; }
    haPoll();
  }
  // Live view in the camera sheet: Home Assistant's MJPEG stream in an <img>.
  // If it can't play, fall back to a snapshot every 2 seconds.
  var BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  // Smooth video straight from go2rtc (built into Frigate) when it's set up and the
  // browser can play it; otherwise Home Assistant's picture stream below.
  function haGo2rtc(id) {
    var live = haInfo().live;
    if (!live || !live.url) return '';
    if (!(window.MediaSource || window.ManagedMediaSource)) return '';                 // old iPads
    if (location.protocol === 'https:' && live.url.indexOf('http:') === 0) return '';   // browsers block http inside https
    var name = (live.streams && live.streams[id]) || id.replace(/^camera\./, '');
    return live.url.replace(/\/+$/, '') + '/stream.html?src=' + encodeURIComponent(name) + '&mode=mse';
  }
  function haLive(id) {
    haLiveStop();
    var box = document.querySelector('#ha-sheet .ha-livebox'); if (!box) return;
    var g2 = haGo2rtc(id);
    if (g2) {
      box.innerHTML = '<div class="ha-g2"><iframe src="' + esc(g2) + '" allow="autoplay; fullscreen" scrolling="no"></iframe></div><span class="ha-livetag">● LIVE</span>';
      return;
    }
    var img = box.querySelector('.ha-live'), snap = box.querySelector('.ha-cam'), tag = box.querySelector('.ha-livetag');
    var shown = false;
    img.onload = function () {
      if (shown || img.src === BLANK) return; shown = true;
      img.style.display = 'block'; tag.style.display = ''; snap.style.display = 'none'; snap.removeAttribute('data-cam');
    };
    img.onerror = function () {
      if (img.src === BLANK) return;
      img.style.display = 'none'; tag.style.display = 'none'; snap.style.display = ''; snap.setAttribute('data-cam', id);
      HAS.liveTimer = setInterval(function () { if (!document.hidden) haCams(true); }, 2000);
    };
    var w = Math.min(1920, Math.round((box.offsetWidth || 800) * (window.devicePixelRatio || 1)));
    img.src = '/api/ha/camera/' + encodeURIComponent(id) + '/live?w=' + w + '&t=' + Date.now();
    // the server ends a stream after 10 minutes; reconnect while the sheet is still open
    HAS.liveRenew = setTimeout(function () { if (S.modal && S.modal.haE === id && !S.saverMode && !document.hidden) haLive(id); else haLiveStop(); }, 9 * 60 * 1000);
  }
  function haLiveStop() {
    clearInterval(HAS.liveTimer); clearTimeout(HAS.liveRenew);
    each(toArr(document.querySelectorAll('img.ha-live')), function (img) { img.onload = img.onerror = null; img.src = BLANK; });
    each(toArr(document.querySelectorAll('.ha-g2 iframe')), function (f) { f.src = 'about:blank'; });
  }
  function haSheetRefresh() {
    var id = S.modal.haE, st = haSt(id), box = $('ha-sheet');
    if (!box || haDom(id) === 'camera') { haCams(false); return; }
    var sig = haSig({}, st); if (sig === S.modal.haSig) return;
    S.modal.haSig = sig; box.innerHTML = haSheetBody(id); wireDimmer();
  }

  window.addEventListener('pageshow', function () { refreshState(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { refreshState(); loadWeather(); } });

  // ------------------------------------------------------------------ boot
  function boot() {
    scale();
    refreshState(function (err) {
      if (err) { $('boot-msg').innerHTML = 'Can’t reach the Prisma Sky server.<br>Retrying…'; setTimeout(boot, 4000); return; }
      document.body.className = document.body.className.replace('loading', '');
      loadWeather();
      setInterval(loadWeather, 15 * 60000);
      setInterval(function () { loadEvents(true); }, 10 * 60000);
      setTimeout(poll, 8000);
      if (location.hash === '#import') {
        S.page = 'recipes'; render();
        toast('Waiting for the recipe from your browser…');
        try { history.replaceState(null, '', location.pathname); } catch (x) {}
      }
      // Tell the server which emoji this iPad can display (used by the admin's emoji picker).
      setTimeout(function () {
        var v = deviceEmojiVersion();
        if (v) req('POST', '/api/device-info', { emojiVersion: v, ua: navigator.userAgent });
      }, 3000);
    });
  }
  boot();
})();
