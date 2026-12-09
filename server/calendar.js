'use strict';
// Calendar aggregation: subscribed ICS feeds (Google, iCloud, Outlook, etc.)
// plus local events created from the tablet or admin console.
const ical = require('node-ical');
const store = require('./store');

const cache = {}; // calendarId -> { fetchedAt, data, error }

function pad(n) { return (n < 10 ? '0' : '') + n; }
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseYmd(s) { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(d, n) { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }

function normalizeUrl(url) {
  url = String(url || '').trim();
  if (url.indexOf('webcal://') === 0) url = 'https://' + url.slice(9);
  return url;
}

async function fetchCalendar(cal, force) {
  const ttl = Math.max(1, store.get().settings.calendarRefreshMinutes || 15) * 60 * 1000;
  const c = cache[cal.id];
  if (!force && c && c.url === cal.url && Date.now() - c.fetchedAt < ttl) return c;
  try {
    const res = await fetch(normalizeUrl(cal.url), {
      headers: { 'User-Agent': 'PrismaSky/1.0 (+self-hosted)' },
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    if (text.indexOf('BEGIN:VCALENDAR') === -1) throw new Error('Response is not an iCalendar (.ics) feed');
    const data = ical.sync.parseICS(text);
    cache[cal.id] = { url: cal.url, fetchedAt: Date.now(), data, error: null };
  } catch (e) {
    console.warn('[calendar] ' + cal.name + ': ' + e.message);
    // Keep stale data if we had some; retry sooner.
    cache[cal.id] = Object.assign({}, c || { data: {} }, {
      url: cal.url, fetchedAt: Date.now() - ttl + 60000, error: e.message
    });
  }
  return cache[cal.id];
}

function icsEvents(cal, data, from, to) {
  const out = [];
  const db = store.get();
  const member = db.members.find(m => m.id === cal.memberId);
  const color = cal.color || (member && member.color) || '#5b7cfa';
  Object.values(data || {}).forEach(ev => {
    if (!ev || ev.type !== 'VEVENT' || !ev.start) return;
    if (ev.recurrenceid && !ev.rrule) return; // overrides are applied by expandRecurringEvent on the parent
    if (String(ev.status || '').toUpperCase() === 'CANCELLED') return;
    let instances;
    try {
      instances = ical.expandRecurringEvent(ev, { from, to, expandOngoing: true });
    } catch (e) {
      return;
    }
    instances.forEach((inst, i) => {
      const src = inst.event || ev;
      const allDay = !!inst.isFullDay;
      const e = {
        id: 'ics-' + cal.id + '-' + (ev.uid || '') + '-' + inst.start.getTime() + '-' + i,
        title: (src.summary && (src.summary.val || src.summary)) || inst.summary || '(No title)',
        allDay,
        location: (src.location && (src.location.val || src.location)) || '',
        notes: (src.description && (src.description.val || src.description)) || '',
        color,
        memberIds: cal.memberId ? [cal.memberId] : [],
        calendarId: cal.id,
        calendarName: cal.name,
        source: 'ics',
        editable: false
      };
      if (allDay) {
        e.startDate = ymd(inst.start);
        let end = inst.end ? ymd(inst.end) : ymd(addDays(inst.start, 1));
        if (end <= e.startDate) end = ymd(addDays(parseYmd(e.startDate), 1));
        e.endDate = end; // exclusive
      } else {
        e.start = inst.start.getTime();
        e.end = inst.end ? inst.end.getTime() : e.start + 3600000;
      }
      out.push(e);
    });
  });
  return out;
}

// Local events: allDay -> startDate/endDate (YYYY-MM-DD, endDate inclusive in storage)
// timed -> start/end epoch ms. repeat: none|daily|weekly|monthly|yearly, repeatUntil YYYY-MM-DD
function localEvents(from, to) {
  const db = store.get();
  const out = [];
  db.events.forEach(ev => {
    const color = ev.color || (function () {
      const m = db.members.find(x => (ev.memberIds || [])[0] === x.id);
      return m ? m.color : db.settings.theme.accent;
    })();
    const base = {
      title: ev.title || '(No title)', location: ev.location || '', notes: ev.notes || '',
      color, memberIds: ev.memberIds || [], calendarId: 'local', calendarName: 'Family',
      source: 'local', editable: true, eventId: ev.id, repeat: ev.repeat || 'none', allDay: !!ev.allDay
    };
    let s, durMs;
    if (ev.allDay) {
      s = parseYmd(ev.startDate);
      const e = parseYmd(ev.endDate || ev.startDate);
      durMs = Math.max(0, Math.round((e - s) / 86400000));
    } else {
      s = new Date(ev.start);
      durMs = Math.max(0, (ev.end || ev.start + 3600000) - ev.start);
    }
    if (isNaN(s.getTime())) return;
    const until = ev.repeatUntil ? addDays(parseYmd(ev.repeatUntil), 1) : null;
    const repeat = ev.repeat || 'none';
    const exdates = ev.exdates || [];
    let cur = new Date(s.getTime());
    let n = 0;
    while (cur < to && n < 2000) {
      if (until && cur >= until) break;
      let occEnd;
      if (ev.allDay) occEnd = addDays(cur, durMs + 1);
      else occEnd = new Date(cur.getTime() + durMs);
      if (occEnd > from && exdates.indexOf(ymd(cur)) === -1) {
        const o = Object.assign({}, base, { id: 'local-' + ev.id + '-' + ymd(cur), occurrence: ymd(cur) });
        if (ev.allDay) { o.startDate = ymd(cur); o.endDate = ymd(occEnd); }
        else { o.start = cur.getTime(); o.end = occEnd.getTime(); }
        out.push(o);
      }
      if (repeat === 'none') break;
      n++;
      const nx = new Date(s.getTime());
      if (repeat === 'daily') nx.setDate(s.getDate() + n);
      else if (repeat === 'weekly') nx.setDate(s.getDate() + 7 * n);
      else if (repeat === 'biweekly') nx.setDate(s.getDate() + 14 * n);
      else if (repeat === 'monthly') nx.setMonth(s.getMonth() + n);
      else if (repeat === 'yearly') nx.setFullYear(s.getFullYear() + n);
      else break;
      cur = nx;
    }
  });
  return out;
}

async function getEvents(from, to) {
  const db = store.get();
  const cals = db.calendars.filter(c => c.enabled !== false && c.url);
  const results = await Promise.all(cals.map(async cal => {
    const c = await fetchCalendar(cal, false);
    return icsEvents(cal, c.data, from, to);
  }));
  let all = localEvents(from, to);
  results.forEach(r => { all = all.concat(r); });
  // Birthdays from member profiles
  db.members.forEach(m => {
    if (!m.birthday) return;
    const p = String(m.birthday).split('-');
    for (let y = from.getFullYear(); y <= to.getFullYear(); y++) {
      const d = new Date(y, +p[1] - 1, +p[2]);
      if (d >= addDays(from, -1) && d < to) {
        all.push({
          id: 'bday-' + m.id + '-' + y, title: m.name + "'s Birthday 🎂", allDay: true,
          startDate: ymd(d), endDate: ymd(addDays(d, 1)), color: m.color, memberIds: [m.id],
          calendarId: 'birthdays', calendarName: 'Birthdays', source: 'birthday', editable: false
        });
      }
    }
  });
  all.sort((a, b) => sortKey(a) - sortKey(b));
  return all;
}
function sortKey(e) { return e.allDay ? parseYmd(e.startDate).getTime() - 1 : e.start; }

function status() {
  const db = store.get();
  return db.calendars.map(c => {
    const x = cache[c.id];
    return {
      id: c.id,
      fetchedAt: x ? x.fetchedAt : null,
      error: x ? x.error : null,
      count: x && x.data ? Object.values(x.data).filter(e => e && e.type === 'VEVENT').length : 0
    };
  });
}

async function refreshAll() {
  const db = store.get();
  await Promise.all(db.calendars.filter(c => c.enabled !== false && c.url).map(c => fetchCalendar(c, true)));
}

async function testUrl(url) {
  const res = await fetch(normalizeUrl(url), { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'PrismaSky/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const text = await res.text();
  if (text.indexOf('BEGIN:VCALENDAR') === -1) throw new Error('That URL did not return an iCalendar (.ics) feed');
  const data = ical.sync.parseICS(text);
  const events = Object.values(data).filter(e => e && e.type === 'VEVENT').length;
  const name = (Object.values(data).find(e => e && e.type === 'VCALENDAR') || {})['WR-CALNAME'] || '';
  return { events, name };
}

function forget(id) { delete cache[id]; }

module.exports = { getEvents, status, refreshAll, testUrl, forget, ymd, parseYmd, addDays };
