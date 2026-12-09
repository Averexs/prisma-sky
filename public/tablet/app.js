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
    return '<span class="av ' + (cls || '') + '" style="background:' + rgba(m.color, 0.22) + ';border-color:' + esc(m.color) + '">' + esc(m.avatar || m.name.charAt(0)) + '</span>';
  }
  function rem() { return parseFloat(document.documentElement.style.fontSize) || 16; }
  function inRange(hm, start, end) {
    if (!start || !end) return false;
    return start <= end ? (hm >= start && hm < end) : (hm >= start || hm < end);
  }
  function nowHM() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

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
      return days > 1 ? 'All day · ' + MON3[parseYmd(ev.startDate).getMonth()] + ' ' + parseYmd(ev.startDate).getDate() + '–' + addDays(parseYmd(ev.endDate), -1).getDate() : 'All day';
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
    var t = settings().theme || {};
    var root = document.documentElement.style;
    var asleep = settings().sleep && inRange(nowHM(), settings().sleep.start, settings().sleep.end);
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
    var f = portrait ? Math.min(w / 768, h / 1024) : Math.min(w / 1024, h / 768);
    f = Math.max(0.6, Math.min(1.8, f));
    var fs = (S.data && S.data.settings.theme.fontScale) || 1;
    document.documentElement.style.fontSize = (16 * f * fs).toFixed(2) + 'px';
    var b = document.body;
    b.className = b.className.replace(/\b(portrait|landscape)\b/g, '').replace(/\s+/g, ' ') + (portrait ? ' portrait' : ' landscape');
  }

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
    var scrolls = {};
    each(toArr($('main').querySelectorAll('[data-sk]')), function (el) { scrolls[el.getAttribute('data-sk')] = el.scrollTop; });
    var fn = PAGES[S.page] || PAGES.home;
    $('main').innerHTML = '<div class="page">' + fn() + '</div>';
    each(toArr($('main').querySelectorAll('[data-sk]')), function (el) {
      var k = el.getAttribute('data-sk');
      if (scrolls[k] != null) el.scrollTop = scrolls[k];
      else if (el.getAttribute('data-scrollto')) el.scrollTop = Number(el.getAttribute('data-scrollto'));
    });
    tick();
    slideTick(true);
  }
  function renderNav() {
    var h = '';
    each(settings().tabs, function (t) {
      if (t.enabled === false) return;
      h += '<div class="nav-btn' + (S.page === t.id ? ' on' : '') + '" data-a="nav" data-x="' + t.id + '"><span class="ni">' + esc(t.icon) + '</span><span class="nl">' + esc(t.label) + '</span></div>';
    });
    h += '<div class="nav-spacer"></div><div class="nav-clock js-time-s"></div>';
    $('nav').innerHTML = h;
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
        (ms.length ? map(ms, function (m) { return esc(m.title); }).join('<br>') : '<span class="muted">—</span>') + '</div></div>';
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
      h += '<div class="note" style="background:' + rgba(col, 0.22) + '"><span class="x" data-a="note-del" data-x="' + n.id + '">×</span>' + esc(n.text) +
        '<div class="by">' + (m ? esc(m.avatar + ' ' + m.name) + ' · ' : '') + timeAgo(n.at) + '</div></div>';
    });
    if (!notes.length) h = '<div class="empty">No messages. Tap + to leave one.</div>';
    return card(o.title || 'Message Board', h, '<span class="more" data-a="note-new">＋ Add</span>', wid);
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
    var portrait = window.innerHeight > window.innerWidth;
    var h = '<div class="home' + (portrait ? ' flow' : '') + '" style="' + (portrait ? '' : 'top:' + gap / 2 + 'px;left:' + (gap / 2) + 'px;right:' + gap / 2 + 'px;bottom:' + gap / 2 + 'px') + '">';
    var ws = L.widgets.slice();
    if (portrait) ws.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var mainH = $('main').clientHeight || window.innerHeight, mainW = $('main').clientWidth || window.innerWidth;
    each(ws, function (w) {
      var fn = W[w.type]; if (!fn) return;
      var style, pxW, pxH;
      if (portrait) {
        var full = w.w >= 6 || w.type === 'agenda';
        pxW = full ? mainW : mainW / 2; pxH = Math.max(2, w.h) * (mainH / 11);
        style = 'width:' + (full ? 100 : 50) + '%;height:' + Math.round(pxH) + 'px';
      } else {
        style = 'left:' + (w.x / cols * 100) + '%;top:' + (w.y / rows * 100) + '%;width:' + (w.w / cols * 100) + '%;height:' + (w.h / rows * 100) + '%';
        pxW = mainW * w.w / cols; pxH = mainH * w.h / rows;
      }
      var inner = fn(w.options || {}, w.id, { w: pxW - gap, h: pxH - gap });
      h += '<div class="widget" style="' + style + '"><div class="wi" style="position:absolute;top:' + gap / 2 + 'px;left:' + gap / 2 + 'px;right:' + gap / 2 + 'px;bottom:' + gap / 2 + 'px">' + inner + '</div></div>';
    });
    return h + '</div>';
  };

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
    if (v === 'month') body = calMonth(from, d);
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
    each(S.data.members, function (m) { if (!S.cal.hidden[m.id]) lanes.push({ id: m.id, m: m, evs: [] }); });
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
    var hourPx = rem() * 4, allH = hasAll ? rem() * 2.4 : 0, headH = rem() * 4.2;
    var h = '<div class="dayv"><div class="heads">';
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
          esc(e.title) + '<div class="tm">' + esc(evTimeLabel(e, ds)) + '</div></div>';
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
    var h = header('Chores', isToday ? 'Today · ' + fmtDateShort(d) : fmtDateLong(d),
      '<span class="btn icon" data-a="chore-date" data-x="-1">‹</span><span class="btn" data-a="chore-date" data-x="0">Today</span><span class="btn icon" data-a="chore-date" data-x="1">›</span>');
    h += '<div class="pc"><div class="board">';
    var ms = S.data.members;
    if (!ms.length) h += '<div class="empty" style="padding:2rem">Add family members in the admin console.</div>';
    each(ms, function (m) {
      var list = choresFor(m.id, ds);
      var done = filter(list, function (c) { return isDone(c, ds); }).length;
      var pct = list.length ? Math.round(done / list.length * 100) : 0;
      h += '<div class="mcol"><div class="mh">' + avatar(m, 'xl') + '<div class="nm">' + esc(m.name) + '</div>' +
        '<div class="pr"><div style="width:' + pct + '%;background:' + esc(m.color) + '"></div></div><span class="stars">⭐ ' + (m.stars || 0) + '</span></div>' +
        '<div class="scroll" data-sk="mc-' + m.id + '">';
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
    return h + '</div></div>';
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
    var h = header('Meals', MON3[ws.getMonth()] + ' ' + ws.getDate() + ' – ' + MON3[e.getMonth()] + ' ' + e.getDate(),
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
        each(ms, function (m) { h += '<div class="mi" data-a="meal-edit" data-x="' + m.id + '">' + esc(m.title) + '</div>'; });
        if (!ms.length) h += '<div class="add">＋</div>';
        h += '</div>';
      }
      h += '</div>';
    });
    return h + '</div></div>';
  };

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
  PAGES.photos = function () {
    if (!S.data.photos.length) return header('Photos') + '<div class="pc"><div class="empty" style="padding:2rem">No photos yet. Upload some in the admin console.</div></div>';
    return '<div class="photos-page">' + frame('page', settings().screensaver.intervalSeconds || 12, S.photo.fit, true) +
      '<div class="nav-l" data-a="photo-step" data-x="-1"></div><div class="nav-r" data-a="photo-step" data-x="1"></div>' +
      '<div class="ctl"><span class="btn small" data-a="photo-fit">' + (S.photo.fit ? 'Fill' : 'Fit') + '</span><span class="btn small" data-a="saver-start">Slideshow</span></div></div>';
  };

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
    if (settings().tabletEditing.meals === false) {
      if (m) openModal({ title: m.title, body: '<div class="detail-row"><span class="v">' + esc(m.notes || '') + '</span></div>', buttons: [{ label: 'Close', a: 'modal-close' }] });
      return;
    }
    var existing = !m ? filter(S.data.meals, function (x) { return x.date === ds && x.slot === slot; }) : [];
    var recipes = S.data.recipes || [];
    var body = '';
    if (existing.length) {
      body += '<div class="fld"><label>Planned</label>' + map(existing, function (x) { return '<span class="pick plain" data-a="meal-edit" data-x="' + x.id + '">' + esc(x.title) + ' ✎</span>'; }).join('') + '</div>';
    }
    body += '<div class="fld"><label>' + esc((m ? m.slot : slot) + ' · ' + fmtDateShort(parseYmd(m ? m.date : ds))) + '</label><input type="text" id="f-meal" value="' + esc(m ? m.title : '') + '" placeholder="Spaghetti & meatballs"></div>';
    if (recipes.length) {
      body += '<div class="fld"><label>From recipe box</label>' + map(recipes, function (r) { return '<span class="pick plain" data-a="meal-recipe" data-x="' + esc(r.title) + '" data-y="' + r.id + '">' + esc((r.icon ? r.icon + ' ' : '') + r.title) + '</span>'; }).join('') + '</div>';
    }
    body += '<div class="fld"><label>Notes</label><textarea id="f-mnotes">' + esc(m ? m.notes : '') + '</textarea></div>';
    var btns = [{ label: 'Cancel', a: 'modal-close' }, { label: m ? 'Save' : 'Add', a: 'meal-save', cls: 'primary' }];
    if (m) btns.unshift({ label: 'Delete', a: 'meal-del', cls: 'danger', left: true });
    openModal({ title: m ? 'Edit meal' : 'Plan a meal', body: body, buttons: btns });
    S.modal.meal = { id: m ? m.id : null, date: m ? m.date : ds, slot: m ? m.slot : slot, recipeId: m ? m.recipeId : '' };
  }

  // ------------------------------------------------------------------ actions
  var A = {};
  A.nav = function (x) {
    S.page = x;
    if (x === 'chores') S.choreDate = null;
    render();
    $('main').scrollTop = 0;
  };
  A['modal-close'] = closeModal;
  A['modal-bg'] = function (x, y, el, ev) { if (ev.target === el && !S.modal.sticky) closeModal(); };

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
  A['meal-recipe'] = function (title, rid) { $('f-meal').value = title; S.modal.meal.recipeId = rid; };
  A['meal-save'] = function () {
    var mm = S.modal.meal, t = val('f-meal');
    if (!t) { toast('Please enter a meal'); return; }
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
  A['note-del'] = function (id) {
    requirePin(function () { act('DELETE', '/api/notes/' + id); });
  };

  A['photo-step'] = function (x) { var el = document.querySelector('[data-frame="page"]'); if (el) advanceFrame(el, +x); };
  A['photo-fit'] = function () { S.photo.fit = !S.photo.fit; render(); };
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
  function press(el) {
    unpress();
    if (!el) return;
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
    var sv = $('saver'), cls = '', inner = '';
    var hasPhotos = S.data.photos.length > 0;
    if (mode === 'photos' && hasPhotos) {
      inner = frame('saver', settings().screensaver.intervalSeconds || 12, false, true);
      if (settings().screensaver.showClock !== false) inner += '<div class="sv-clock"><div class="time js-time-s"></div><div class="date js-date"></div><div class="wx js-wx"></div></div>';
    } else if (mode === 'black') {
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
    var st = settings(), now = Date.now();
    var sleeping = st.sleep && st.sleep.enabled && inRange(nowHM(), st.sleep.start, st.sleep.end);
    var recentlyWoken = now - S.lastInteract < 2 * 60000;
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
        if (d.version !== S.version) refreshState();
      }
      setTimeout(poll, 8000);
    });
  }

  window.addEventListener('resize', function () { scale(); requestRender(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { scale(); render(); }, 300); });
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
      // Tell the server which emoji this iPad can display (used by the admin's emoji picker).
      setTimeout(function () {
        var v = deviceEmojiVersion();
        if (v) req('POST', '/api/device-info', { emojiVersion: v, ua: navigator.userAgent });
      }, 3000);
    });
  }
  boot();
})();
