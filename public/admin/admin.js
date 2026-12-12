/* Prisma Sky admin console */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let DB = null;
let APP_VERSION = '';
let section = location.hash.slice(1) || 'layout';

// ---------------------------------------------------------------- api
// 03/12/2015 (or 3/12/2015) → 2015-03-12; null if it isn't a real date
function parseMdy(v) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(String(v || ''));
  if (!m) return null;
  const mo = +m[1], d = +m[2], y = +m[3], dt = new Date(y, mo - 1, d);
  if (y < 1900 || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// 2015-03-12 → 03/12/2015 (dates are stored as YYYY-MM-DD)
function mdy(v) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[2]}/${m[3]}/${m[1]}` : (v || ''); }
async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (res.status === 401 && url !== '/api/admin/login') { showLogin(); throw new Error('Please sign in'); }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || 'Error ' + res.status), { data });
  return data;
}
async function reload() { DB = await api('GET', '/api/admin/db'); if (window.PrismaOSK) window.PrismaOSK.setMode(DB.settings.keyboard || 'auto'); }
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 2600);
}
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e.message, true); throw e; }
}

// ---------------------------------------------------------------- back to the dashboard
// Opened from the dashboard's ⚙️ Settings button, or running as a home-screen
// app (no browser tabs): dashboard links go back in the same window.
const RETURN_TO_DASH = (function () {
  const fromDash = /[?&]from=dashboard\b/.test(location.search) || sessionStorage.getItem('ps_from_dash') === '1';
  const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (fromDash) try { sessionStorage.setItem('ps_from_dash', '1'); } catch (e) {}
  if (/[?&]from=dashboard\b/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
  if (!fromDash && !standalone) return false;
  document.querySelectorAll('a[href="/"]').forEach(a => {
    a.removeAttribute('target');
    a.textContent = a.classList.contains('top-open') ? '← Dashboard' : '← Back to dashboard';
  });
  return true;
})();

// Login screen opened from the dashboard (e.g. someone tapped ⚙️ Settings on the
// kitchen iPad): go back to the dashboard after 30 seconds without typing.
const LOGIN_TIMEOUT_S = 30;
let loginTimer = null, loginLeft = LOGIN_TIMEOUT_S;
function showLoginCountdown() {
  const el = $('#login-timeout');
  el.textContent = 'Going back to the dashboard in ' + loginLeft + ' second' + (loginLeft === 1 ? '' : 's');
  el.classList.toggle('soon', loginLeft <= 10);
}
function startLoginTimeout() {
  if (!RETURN_TO_DASH) return;
  stopLoginTimeout();
  loginLeft = LOGIN_TIMEOUT_S;
  $('#login-timeout').classList.remove('hidden');
  showLoginCountdown();
  loginTimer = setInterval(() => {
    loginLeft--;
    if (loginLeft <= 0) { stopLoginTimeout(); location.href = '/'; return; }
    showLoginCountdown();
  }, 1000);
}
function resetLoginTimeout() { if (loginTimer) { loginLeft = LOGIN_TIMEOUT_S; showLoginCountdown(); } }
function stopLoginTimeout() { clearInterval(loginTimer); loginTimer = null; $('#login-timeout').classList.add('hidden'); }
['input', 'keydown', 'pointerdown', 'focusin'].forEach(t => $('#login').addEventListener(t, resetLoginTimeout));

// ---------------------------------------------------------------- auth
function showLogin() { $('#shell').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#login-pw').focus(); startLoginTimeout(); }
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api('POST', '/api/admin/login', { password: $('#login-pw').value });
    stopLoginTimeout();
    $('#login').classList.add('hidden'); start();
  } catch (err) { $('#login-err').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await api('POST', '/api/admin/logout'); location.reload(); });

// ---------------------------------------------------------------- helpers
const memberOpts = (blank = 'Everyone') => [['', blank]].concat((DB.members || []).map(m => [m.id, `${m.avatar || ''} ${m.name}`]));
const memberById = id => DB.members.find(m => m.id === id);
const avatar = m => !m ? '' : m.photo ? `<span class="av photo" style="border-color:${esc(m.color)};background-image:url('${esc(m.photo)}')"></span>`
  : `<span class="av" style="border-color:${esc(m.color)};background:${esc(m.color)}22">${esc(m.avatar || m.name[0])}</span>`;
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function setPath(o, p, v) {
  const ks = p.split('.'); let cur = o;
  ks.slice(0, -1).forEach(k => { if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = {}; cur = cur[k]; });
  cur[ks[ks.length - 1]] = v;
}
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dtLocal = ms => { const d = new Date(ms); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDT = ms => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* Field definitions: { k: 'path.to.key', l: 'Label', t: type, ... }
   types: text, emoji, color, number, date, datetime, time, select, checkbox, textarea, weekdays, members, url, password */
function fieldHtml(f, obj) {
  if (f.show && !f.show(obj)) return '';
  let v = getPath(obj, f.k);
  if (v === undefined) v = f.def;
  const id = 'f_' + f.k.replace(/\./g, '_');
  const wide = f.wide || f.t === 'textarea' || f.t === 'members' ? ' wide' : '';
  let input;
  switch (f.t) {
    case 'checkbox':
      return `<div class="f${wide}"><label>&nbsp;</label><label class="check"><input type="checkbox" data-k="${f.k}" data-t="checkbox" ${v ? 'checked' : ''}> ${esc(f.l)}</label>${f.hint ? `<span class="hint">${f.hint}</span>` : ''}</div>`;
    case 'select': {
      const opts = typeof f.o === 'function' ? f.o() : f.o;
      input = `<select id="${id}" data-k="${f.k}" data-t="${f.num ? 'number' : 'text'}">${opts.map(o => {
        const [val, lab] = Array.isArray(o) ? o : [o, o];
        return `<option value="${esc(val)}" ${String(val) === String(v ?? '') ? 'selected' : ''}>${esc(lab)}</option>`;
      }).join('')}</select>`; break;
    }
    case 'textarea': input = `<textarea id="${id}" data-k="${f.k}" data-t="text" placeholder="${esc(f.ph || '')}">${esc(v || '')}</textarea>`; break;
    case 'color': input = `<div class="row"><input type="color" id="${id}" data-k="${f.k}" data-t="text" value="${esc(v || '#5b7cfa')}"><input type="text" value="${esc(v || '')}" data-mirror="${id}" style="width:110px"></div>`; break;
    case 'number': input = `<input type="number" id="${id}" data-k="${f.k}" data-t="number" value="${esc(v ?? '')}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} step="${f.step || 'any'}">`; break;
    case 'datetime': input = `<input type="datetime-local" id="${id}" data-k="${f.k}" data-t="datetime" value="${v ? dtLocal(v) : ''}">`; break;
    case 'weekdays':
      input = `<div class="days">${DAYS.map((d, i) => `<label><input type="checkbox" data-k="${f.k}" data-t="weekdays" value="${i}" ${(v || []).includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>`; break;
    case 'members':
      input = `<div class="days chips">${DB.members.map(m => `<label><input type="checkbox" data-k="${f.k}" data-t="members" value="${m.id}" ${(v || []).includes(m.id) ? 'checked' : ''}>${esc(m.avatar || '')} ${esc(m.name)}</label>`).join('') || '<span class="hint">Add family members first</span>'}</div>`; break;
    case 'emoji':
      input = emojiField(id, `data-k="${f.k}" data-t="text"`, v); break;
    case 'mdy': // a date typed as mm/dd/yyyy (stored as YYYY-MM-DD)
      input = `<input type="text" id="${id}" data-k="${f.k}" data-t="mdy" value="${esc(mdy(v))}" placeholder="mm/dd/yyyy" inputmode="numeric" maxlength="10" autocomplete="off">`; break;
    default:
      input = `<input type="${f.t || 'text'}" id="${id}" data-k="${f.k}" data-t="text" value="${esc(v ?? '')}" placeholder="${esc(f.ph || '')}">`;
  }
  return `<div class="f${wide}"><label for="${id}">${esc(f.l)}</label>${input}${f.hint ? `<span class="hint">${f.hint}</span>` : ''}</div>`;
}
function formHtml(fields, obj) { return `<div class="form-grid">${fields.map(f => fieldHtml(f, obj)).join('')}</div>`; }
function readForm(root, base) {
  const out = JSON.parse(JSON.stringify(base || {}));
  const multi = {};
  $$('[data-k]', root).forEach(el => {
    const k = el.dataset.k, t = el.dataset.t;
    if (t === 'checkbox') setPath(out, k, el.checked);
    else if (t === 'weekdays' || t === 'members') {
      if (!multi[k]) { multi[k] = []; }
      if (el.checked) multi[k].push(t === 'weekdays' ? Number(el.value) : el.value);
    } else if (t === 'number') setPath(out, k, el.value === '' ? '' : Number(el.value));
    else if (t === 'datetime') setPath(out, k, el.value ? new Date(el.value).getTime() : null);
    else if (t === 'mdy') setPath(out, k, parseMdy(el.value) || '');
    else setPath(out, k, el.value);
  });
  Object.keys(multi).forEach(k => setPath(out, k, multi[k]));
  return out;
}
function wireForm(root, fields, obj, onChange) {
  root.addEventListener('input', e => {
    if (e.target.dataset.t === 'mdy' && !(e.inputType || '').startsWith('delete')) {
      // add the slashes as you type: 0312 → 03/12/
      const d = e.target.value.replace(/\D/g, '').slice(0, 8);
      e.target.value = d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}${d.length === 4 ? '/' : ''}` : d + (d.length === 2 ? '/' : '');
      e.target.classList.remove('bad');
    }
    const m = e.target.dataset.mirror;
    if (m) { const c = $('#' + m, root); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) c.value = e.target.value; }
    if (e.target.type === 'color') { const t = $(`[data-mirror="${e.target.id}"]`, root); if (t) t.value = e.target.value; }
  });
  if (fields.some(f => f.show)) {
    root.addEventListener('change', e => {
      // Only selects/checkboxes can toggle conditional fields; re-rendering on text
      // changes would steal focus from the next field the user taps.
      if (!(e.target.tagName === 'SELECT' || e.target.type === 'checkbox')) return;
      const cur = readForm(root, obj);
      root.querySelector('.form-grid').outerHTML = formHtml(fields, cur);
      onChange && onChange(cur);
    });
  }
}

function dialog(title, bodyHtml, { onSave, onDelete, saveLabel = 'Save', wide } = {}) {
  const bg = document.createElement('div');
  bg.className = 'dlg-bg';
  bg.innerHTML = `<div class="dlg" ${wide ? 'style="width:860px"' : ''}><header><h2>${esc(title)}</h2><button class="btn ghost" data-x>✕</button></header><div class="body">${bodyHtml}</div>
    <footer>${onDelete ? '<button class="btn danger" data-del>Delete</button>' : ''}<span class="spacer"></span><button class="btn" data-x>Cancel</button>${onSave ? `<button class="btn primary" data-save>${esc(saveLabel)}</button>` : ''}</footer></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  $$('[data-x]', bg).forEach(b => b.onclick = close);
  if (onSave) $('[data-save]', bg).onclick = async () => { try { if (await onSave($('.body', bg)) !== false) close(); } catch (e) {} };
  if (onDelete) $('[data-del]', bg).onclick = async () => { if (confirm('Delete this? This cannot be undone.')) { await onDelete(); close(); } };
  const first = $('input[type=text],textarea', bg); if (first) first.focus();
  return bg;
}

// ---------------------------------------------------------------- emoji picker
// An emoji field = a big button showing the current icon (opens the picker)
// plus a small text box for pasting anything custom.
function emojiField(id, attrs, v) {
  return `<div class="emo-field"><button type="button" class="emo-btn" data-emo-for="${id}" title="Choose an emoji">${v ? esc(v) : '<span class="emo-ph">＋</span>'}</button>` +
    `<input type="text" id="${id}" ${attrs} value="${esc(v ?? '')}" class="emo-text" placeholder="or paste" maxlength="16"></div>`;
}
const EMO = window.PS_EMOJI || { groups: [], tests: [] };
const GROUP_ICONS = { 'Smileys & Emotion': '😀', 'People & Body': '👋', 'Animals & Nature': '🐶', 'Food & Drink': '🍔', 'Travel & Places': '🚗', 'Activities': '⚽', 'Objects': '💡', 'Symbols': '❤️', 'Flags': '🏁' };
const RECENT_KEY = 'ps_recent_emoji';
function recentEmoji() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; } }
function pushRecent(e) { try { const r = [e].concat(recentEmoji().filter(x => x !== e)).slice(0, 24); localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch (x) {} }

function openEmojiPicker(current, onPick) {
  const dev = DB.deviceInfo && DB.deviceInfo.emojiVersion;
  const total = EMO.groups.reduce((n, g) => n + g.e.length, 0);
  const supportedCount = dev ? EMO.groups.reduce((n, g) => n + g.e.filter(x => x[2] <= dev).length, 0) : total;
  let onlyDevice = !!dev;
  const bg = dialog('Choose an icon', `
    <div class="emo-top">
      <input type="text" id="emo-q" placeholder="Search ${total.toLocaleString()} emoji — e.g. dog, pizza, star, soccer…" autocomplete="off">
      ${dev ? `<label class="check emo-dev"><input type="checkbox" id="emo-only" checked> Only emoji your iPad can show <span class="tag">${supportedCount.toLocaleString()} of ${total.toLocaleString()}</span></label>`
            : `<span class="hint">Open the dashboard on your iPad once and this picker will hide emoji it can’t display.</span>`}
    </div>
    <div class="emo-cats">${EMO.groups.map((g, i) => `<button type="button" class="btn small" data-emo-cat="${i}" title="${esc(g.n)}">${GROUP_ICONS[g.n] || '•'} <span>${esc(g.n)}</span></button>`).join('')}</div>
    <div class="emo-grid" id="emo-grid"></div>
    <div class="emo-foot"><span id="emo-hover" class="hint">Hover an emoji to see its name</span></div>`, {});
  bg.classList.add('emo-dlg');
  const grid = $('#emo-grid', bg);
  const cell = x => `<button type="button" class="emo${dev && x[2] > dev ? ' unsup' : ''}${x[0] === current ? ' cur' : ''}" data-e="${esc(x[0])}" title="${esc(x[1])}${dev && x[2] > dev ? ' — not supported on your iPad (Emoji ' + x[2] + ')' : ''}">${x[0]}</button>`;
  const keep = x => !onlyDevice || !dev || x[2] <= dev;
  function draw() {
    const q = $('#emo-q', bg).value.trim().toLowerCase();
    let h = '';
    if (q) {
      const words = q.split(/\s+/);
      const hits = [];
      EMO.groups.forEach(g => g.e.forEach(x => { if (keep(x) && words.every(w => x[1].includes(w) || g.n.toLowerCase().includes(w))) hits.push(x); }));
      h = hits.length ? `<div class="emo-h">${hits.length} match${hits.length === 1 ? '' : 'es'}</div><div class="emo-set">${hits.map(cell).join('')}</div>` : '<div class="empty">No emoji match that search.</div>';
    } else {
      const rec = recentEmoji();
      if (rec.length) h += `<div class="emo-h">Recently used</div><div class="emo-set">${rec.map(e => cell([e, 'recent', 0])).join('')}</div>`;
      EMO.groups.forEach((g, i) => {
        const list = g.e.filter(keep);
        if (list.length) h += `<div class="emo-h" id="emo-g${i}">${GROUP_ICONS[g.n] || ''} ${esc(g.n)} <span class="muted">${list.length}</span></div><div class="emo-set">${list.map(cell).join('')}</div>`;
      });
    }
    grid.innerHTML = h;
    grid.scrollTop = 0;
  }
  draw();
  $('#emo-q', bg).addEventListener('input', draw);
  const only = $('#emo-only', bg);
  if (only) only.addEventListener('change', () => { onlyDevice = only.checked; draw(); });
  $$('[data-emo-cat]', bg).forEach(b => b.onclick = () => {
    $('#emo-q', bg).value = ''; draw();
    const t = $('#emo-g' + b.dataset.emoCat, bg);
    if (t) grid.scrollTop = t.offsetTop - grid.offsetTop;
  });
  grid.addEventListener('mouseover', e => { const b = e.target.closest('.emo'); if (b) $('#emo-hover', bg).textContent = b.dataset.e + '  ' + b.title; });
  grid.addEventListener('click', e => {
    const b = e.target.closest('.emo'); if (!b) return;
    pushRecent(b.dataset.e); onPick(b.dataset.e); bg.remove();
  });
  $('#emo-q', bg).focus();
}
// Any emoji button anywhere in the admin opens the picker for its text box.
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-emo-for]');
  if (!btn) return;
  e.preventDefault();
  const input = document.getElementById(btn.dataset.emoFor);
  openEmojiPicker(input.value, emo => {
    input.value = emo;
    btn.textContent = emo;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
});
document.addEventListener('input', e => {
  // keep the big button in sync when someone pastes into the small box
  if (!e.target.classList.contains('emo-text')) return;
  const btn = document.querySelector(`[data-emo-for="${e.target.id}"]`);
  if (btn) btn.innerHTML = e.target.value ? esc(e.target.value) : '<span class="emo-ph">＋</span>';
});

// ---------------------------------------------------------------- collection definitions
const COLS = {
  members: {
    title: 'Family', icon: '👨‍👩‍👧‍👦', single: 'family member',
    lead: 'Profiles color-code calendar events and own chores, stars and rewards.',
    fields: [
      { k: 'name', l: 'Name' }, { k: 'avatar', l: 'Emoji (used when there’s no photo)', t: 'emoji', def: '🙂' },
      { k: 'color', l: 'Color', t: 'color', def: '#5b7cfa' }, { k: 'birthday', l: 'Birthday', t: 'mdy', hint: 'mm/dd/yyyy · shows on the calendar every year' },
      { k: 'stars', l: 'Stars', t: 'number', def: 0, min: 0 }
    ],
    cols: [['', m => avatar(m)], ['Name', m => esc(m.name)], ['Color', m => `<span class="dot" style="background:${esc(m.color)}"></span>${esc(m.color)}`], ['Birthday', m => esc(mdy(m.birthday) || '—')], ['Stars', m => '⭐ ' + (m.stars || 0)]],
    reorder: true
  },
  calendars: {
    title: 'Calendars', icon: '🔗', single: 'calendar',
    lead: 'Subscribe to any iCal / ICS feed: Google Calendar ("Secret address in iCal format"), iCloud (public calendar link), Outlook ("Publish calendar" → ICS link), school & sports calendars. Events sync every few minutes. Events you create on the tablet are stored locally in Prisma Sky.',
    fields: [
      { k: 'name', l: 'Name', ph: 'Mom’s work' },
      { k: 'url', l: 'ICS / webcal URL', wide: true, ph: 'https://calendar.google.com/calendar/ical/…/basic.ics' },
      { k: 'memberId', l: 'Belongs to', t: 'select', o: () => memberOpts('Whole family') },
      { k: 'color', l: 'Color (overrides member color)', t: 'color', def: '#5b7cfa' },
      { k: 'enabled', l: 'Enabled', t: 'checkbox', def: true }
    ],
    cols: [['', c => `<span class="dot" style="background:${esc(c.color)}"></span>`], ['Name', c => esc(c.name)], ['Member', c => { const m = memberById(c.memberId); return m ? avatar(m) + ' ' + esc(m.name) : 'Family'; }],
      ['Status', c => { const s = (DB.calendarStatus || []).find(x => x.id === c.id); if (c.enabled === false) return '<span class="tag">Disabled</span>'; if (!s || !s.fetchedAt) return '<span class="tag">Pending</span>'; return s.error ? `<span class="tag err" title="${esc(s.error)}">Error: ${esc(s.error.slice(0, 40))}</span>` : `<span class="tag ok">${s.count} events</span>`; }]],
    extraButtons: '<button class="btn" id="cal-refresh">↻ Refresh all now</button>',
    dialogExtra: '<div class="row" style="margin-top:12px"><button class="btn small" id="cal-test" type="button">Test URL</button><span id="cal-test-res" class="hint"></span></div>'
  },
  events: {
    title: 'Events', icon: '📆', single: 'event',
    lead: 'Family events stored in Prisma Sky (also creatable from the tablet). Subscribed calendars are read-only and not listed here.',
    fields: [
      { k: 'title', l: 'Title', wide: true },
      { k: 'allDay', l: 'All-day event', t: 'checkbox', def: false },
      { k: 'startDate', l: 'Start date', t: 'date', show: o => o.allDay }, { k: 'endDate', l: 'End date', t: 'date', show: o => o.allDay },
      { k: 'start', l: 'Starts', t: 'datetime', show: o => !o.allDay }, { k: 'end', l: 'Ends', t: 'datetime', show: o => !o.allDay },
      { k: 'repeat', l: 'Repeat', t: 'select', def: 'none', o: [['none', 'Does not repeat'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly'], ['yearly', 'Yearly']] },
      { k: 'repeatUntil', l: 'Repeat until', t: 'date', show: o => o.repeat && o.repeat !== 'none' },
      { k: 'memberIds', l: 'Who', t: 'members' },
      { k: 'location', l: 'Location' }, { k: 'color', l: 'Color (optional)', t: 'text', ph: '#ff8800' },
      { k: 'notes', l: 'Notes', t: 'textarea' }
    ],
    sort: (a, b) => (a.start || Date.parse(a.startDate)) - (b.start || Date.parse(b.startDate)),
    cols: [['When', e => e.allDay ? esc(e.startDate + (e.endDate && e.endDate !== e.startDate ? ' → ' + e.endDate : '')) : esc(fmtDT(e.start))], ['Title', e => esc(e.title)],
      ['Repeat', e => e.repeat && e.repeat !== 'none' ? `<span class="tag">${esc(e.repeat)}</span>` : ''], ['Who', e => (e.memberIds || []).map(id => avatar(memberById(id))).join('')]],
    newDefaults: () => { const s = new Date(); s.setMinutes(0, 0, 0); s.setHours(s.getHours() + 1); return { allDay: false, start: s.getTime(), end: s.getTime() + 3600000, startDate: ymd(s), endDate: ymd(s), repeat: 'none', memberIds: [] }; }
  },
  chores: {
    title: 'Chores & Routines', icon: '✅', single: 'chore',
    lead: 'Chores appear on each person’s chore chart. Completing them earns stars, which can be spent on rewards. Use “time of day” to build morning / evening routines.',
    fields: [
      { k: 'title', l: 'Chore' }, { k: 'icon', l: 'Icon (emoji)', t: 'emoji' },
      { k: 'memberId', l: 'Assigned to', t: 'select', o: () => memberOpts('— choose —') },
      { k: 'stars', l: 'Stars earned', t: 'number', def: 1, min: 0 },
      { k: 'timeOfDay', l: 'Time of day', t: 'select', def: 'anytime', o: [['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['anytime', 'Anytime']] },
      { k: 'repeat.type', l: 'Repeats', t: 'select', def: 'daily', o: [['daily', 'Every day'], ['weekly', 'On certain weekdays'], ['monthly', 'Monthly'], ['once', 'Once']] },
      { k: 'repeat.days', l: 'Weekdays', t: 'weekdays', show: o => getPath(o, 'repeat.type') === 'weekly', wide: true },
      { k: 'repeat.dayOfMonth', l: 'Day of month', t: 'number', min: 1, max: 31, def: 1, show: o => getPath(o, 'repeat.type') === 'monthly' },
      { k: 'repeat.date', l: 'Date', t: 'date', show: o => getPath(o, 'repeat.type') === 'once' }
    ],
    cols: [['', c => `<span style="font-size:20px">${esc(c.icon || '•')}</span>`], ['Chore', c => esc(c.title)], ['Who', c => { const m = memberById(c.memberId); return m ? avatar(m) + ' ' + esc(m.name) : '—'; }],
      ['Schedule', c => { const r = c.repeat || {}; return esc(r.type === 'weekly' ? (r.days || []).map(d => DAYS[d]).join(', ') : r.type === 'once' ? 'Once · ' + (r.date || '') : r.type === 'monthly' ? 'Monthly on ' + (r.dayOfMonth || 1) : 'Daily'); }],
      ['When', c => esc(c.timeOfDay || 'anytime')], ['Stars', c => '⭐ ' + (c.stars || 0)]],
    reorder: true,
    newDefaults: () => ({ repeat: { type: 'daily', days: [] }, stars: 1, timeOfDay: 'anytime' })
  },
  rewards: {
    title: 'Rewards', icon: '🎁', single: 'reward',
    lead: 'Kids redeem stars for rewards on the tablet. Set a Parent PIN under Settings to require approval.',
    fields: [{ k: 'title', l: 'Reward' }, { k: 'icon', l: 'Icon (emoji)', t: 'emoji', def: '🎁' }, { k: 'cost', l: 'Cost (stars)', t: 'number', def: 10, min: 0 }, { k: 'memberId', l: 'Only for', t: 'select', o: () => memberOpts('Anyone') }],
    cols: [['', r => `<span style="font-size:20px">${esc(r.icon)}</span>`], ['Reward', r => esc(r.title)], ['Cost', r => '⭐ ' + r.cost], ['For', r => { const m = memberById(r.memberId); return m ? esc(m.name) : 'Anyone'; }]],
    reorder: true
  },
  meals: {
    title: 'Meal Plan', icon: '🍽️', single: 'meal',
    lead: 'Plan meals here or on the tablet. Meal slots (breakfast, lunch…) are configured under Settings.',
    fields: [{ k: 'date', l: 'Date', t: 'date' }, { k: 'slot', l: 'Meal', t: 'select', o: () => DB.settings.mealSlots }, { k: 'title', l: 'Dish' },
      { k: 'recipeId', l: 'Recipe', t: 'select', o: () => [['', '—']].concat(DB.recipes.map(r => [r.id, r.title])) }, { k: 'notes', l: 'Notes', t: 'textarea' }],
    sort: (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : DB.settings.mealSlots.indexOf(a.slot) - DB.settings.mealSlots.indexOf(b.slot),
    filterRows: rows => rows.filter(m => m.date >= ymd(new Date(Date.now() - 7 * 864e5))),
    cols: [['Date', m => esc(new Date(m.date + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))], ['Meal', m => esc(m.slot)], ['Dish', m => { const r = m.recipeId && DB.recipes.find(x => x.id === m.recipeId); return (r ? esc(r.icon || '📖') + ' ' : '') + esc(m.title); }]],
    newDefaults: () => ({ date: ymd(new Date()), slot: 'Dinner' })
  },
  lists: {
    title: 'Lists', icon: '📝', single: 'list',
    lead: 'Grocery, to-do, packing lists — anything. Items are added and checked off on the tablet; you can also manage them here.',
    fields: [{ k: 'name', l: 'Name' }, { k: 'icon', l: 'Icon', t: 'emoji', def: '📝' }, { k: 'color', l: 'Color', t: 'color', def: '#2a9d8f' }],
    cols: [['', l => esc(l.icon)], ['List', l => esc(l.name)], ['Items', l => `${l.items.filter(i => !i.done).length} open · ${l.items.filter(i => i.done).length} done`]],
    reorder: true,
    rowActions: l => `<button class="btn small" data-items="${l.id}">Items</button>`
  },
  countdowns: {
    title: 'Countdowns', icon: '⏳', single: 'countdown',
    fields: [{ k: 'title', l: 'Title' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'icon', l: 'Icon', t: 'emoji', def: '🎉' }],
    sort: (a, b) => a.date < b.date ? -1 : 1,
    cols: [['', c => esc(c.icon)], ['Title', c => esc(c.title)], ['Date', c => esc(c.date)], ['Days left', c => Math.round((new Date(c.date + 'T00:00') - new Date(ymd(new Date()) + 'T00:00')) / 864e5)]]
  },
  notes: {
    title: 'Message Board', icon: '💬', single: 'message',
    fields: [{ k: 'text', l: 'Message', t: 'textarea' }, { k: 'memberId', l: 'From', t: 'select', o: () => memberOpts('—') }],
    cols: [['Message', n => (n.drawing ? `<img src="${esc(n.drawing)}" alt="Drawing" style="height:54px;border-radius:6px;background:#fff;box-shadow:0 0 0 1px #ddd;vertical-align:middle;margin-right:8px">` : '') + esc(n.text)], ['From', n => { const m = memberById(n.memberId); return m ? avatar(m) : ''; }], ['Posted', n => n.at ? esc(fmtDT(n.at)) : '']],
    newDefaults: () => ({ at: Date.now() })
  }
};

// ---------------------------------------------------------------- menu
const MENU = [
  ['Dashboard'], ['layout', '🧩', 'Home layout'], ['appearance', '🎨', 'Appearance'], ['tabs', '🗂️', 'Navigation tabs'],
  ['Family'], ['members'], ['calendars'], ['events'], ['chores'], ['rewards'],
  ['Home'], ['meals'], ['recipes', '📖', 'Recipes'], ['lists'], ['countdowns'], ['notes'], ['photos', '🖼️', 'Photos'], ['smarthome', '💡', 'Smart Home'],
  ['System'], ['settings', '⚙️', 'Settings'], ['sleep', '🌙', 'Sleep & screensaver'], ['backup', '💾', 'Backup & restore'], ['setup', '📱', 'iPad & iPhone setup']
];
function renderMenu() {
  $('#menu').innerHTML = MENU.map(m => {
    if (m.length === 1 && !COLS[m[0]]) return `<div class="grp">${m[0]}</div>`;
    const [id, ic, lab] = COLS[m[0]] ? [m[0], COLS[m[0]].icon, COLS[m[0]].title] : m;
    return `<a href="#${id}" class="${section === id ? 'on' : ''}"><span class="ic">${ic}</span>${esc(lab)}</a>`;
  }).join('');
}
window.addEventListener('hashchange', () => { section = location.hash.slice(1) || 'layout'; render(); window.scrollTo(0, 0); $('#content').scrollTop = 0; });
$('#menu-btn').addEventListener('click', () => document.body.classList.toggle('drawer-open'));
$('#scrim').addEventListener('click', closeDrawer);

function closeDrawer() { document.body.classList.remove('drawer-open'); }
function render() {
  closeDrawer();
  renderMenu();
  const item = MENU.find(m => m[0] === section);
  $('#top-title').textContent = item ? (COLS[section] ? COLS[section].title : item[2]) : 'Prisma Sky';
  const c = $('#content');
  if (COLS[section]) return renderCollection(section, c);
  const fn = SECTIONS[section] || SECTIONS.layout;
  fn(c);
}

// ---------------------------------------------------------------- generic collection page
function renderCollection(col, c) {
  const def = COLS[col];
  let rows = DB[col].slice();
  if (def.filterRows) rows = def.filterRows(rows);
  if (def.sort) rows.sort(def.sort);
  c.innerHTML = `<div class="row"><h1>${def.icon} ${esc(def.title)}</h1><span class="spacer"></span>${def.extraButtons || ''}<button class="btn primary" id="add">＋ Add ${esc(def.single)}</button></div>
    ${def.lead ? `<p class="lead">${def.lead}</p>` : '<p></p>'}
    ${rows.length ? `<table class="items"><thead><tr>${def.cols.map(x => `<th>${x[0]}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr data-id="${r.id}">${def.cols.map(x => `<td data-label="${esc(x[0])}">${x[1](r)}</td>`).join('')}<td class="act">${def.rowActions ? def.rowActions(r) : ''}
        ${def.reorder ? `<button class="btn small ghost" data-up="${r.id}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn small ghost" data-down="${r.id}" ${i === rows.length - 1 ? 'disabled' : ''}>↓</button>` : ''}
        <button class="btn small" data-edit="${r.id}">Edit</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="panel empty">Nothing here yet. Click “Add ${esc(def.single)}”.</div>`}`;
  $('#add').onclick = () => editItem(col, null);
  $$('[data-edit]', c).forEach(b => b.onclick = () => editItem(col, DB[col].find(x => x.id === b.dataset.edit)));
  $$('[data-up],[data-down]', c).forEach(b => b.onclick = async () => {
    const id = b.dataset.up || b.dataset.down, ids = DB[col].map(x => x.id), i = ids.indexOf(id), j = i + (b.dataset.up ? -1 : 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await run(() => api('POST', '/api/admin/reorder/' + col, { ids })); await reload(); render();
  });
  if (col === 'calendars') $('#cal-refresh').onclick = async () => { await run(() => api('POST', '/api/admin/calendar-refresh'), 'Calendars refreshed'); await reload(); render(); };
  if (col === 'lists') $$('[data-items]', c).forEach(b => b.onclick = () => editListItems(b.dataset.items));
}

function editItem(col, item) {
  const def = COLS[col];
  const obj = item ? JSON.parse(JSON.stringify(item)) : Object.assign({}, def.newDefaults ? def.newDefaults() : {});
  if (!item) def.fields.forEach(f => { if (f.def !== undefined && getPath(obj, f.k) === undefined) setPath(obj, f.k, f.def); });
  // family members: optional photo instead of the emoji
  let avFile = null, avRemove = false;
  const photoRow = col === 'members' ? `<div class="rc-photo-row av-row"><span class="av-prev" id="av-prev"></span>
      <div><label class="btn small">Choose photo<input type="file" id="av-file" accept="image/*" hidden></label>
      <button class="btn small ghost danger ${obj.photo ? '' : 'hidden'}" id="av-rm" type="button">Remove photo</button>
      <div class="hint" style="color:var(--muted);font-size:12px;margin-top:6px">Optional. Shown instead of the emoji everywhere on the dashboard. It’s cropped to a circle automatically.</div></div></div>` : '';
  const dlg = dialog((item ? 'Edit ' : 'New ') + def.single, `${photoRow}<div class="formroot">${formHtml(def.fields, obj)}</div>${def.dialogExtra || ''}`, {
    onSave: async body => {
      const badDate = $$('[data-t="mdy"]', body).find(el => el.value.trim() && !parseMdy(el.value));
      if (badDate) { badDate.classList.add('bad'); badDate.focus(); toast('Enter the date as mm/dd/yyyy, e.g. 03/12/2015', true); return false; }
      const data = readForm($('.formroot', body), obj);
      if (col === 'members') {
        if (!String(data.name || '').trim()) { toast('Enter a name', true); return false; }
        const saved = await run(() => item ? api('PUT', `/api/admin/members/${item.id}`, data) : api('POST', '/api/admin/members', data));
        if (avFile) { const fd = new FormData(); fd.append('photo', avFile); await run(() => api('POST', `/api/admin/members/${saved.id}/photo`, fd)); }
        else if (avRemove && item && item.photo) await run(() => api('DELETE', `/api/admin/members/${item.id}/photo`));
        toast('Saved'); await reload(); render(); return;
      }
      if (col === 'events' && !data.allDay && !data.start) { toast('Pick a start time', true); return false; }
      if (col === 'chores' && !data.memberId) { toast('Choose who the chore is for', true); return false; }
      if (col === 'chores' && data.repeat && data.repeat.type === 'weekly' && !(data.repeat.days || []).length) { toast('Pick at least one weekday', true); return false; }
      await run(() => item ? api('PUT', `/api/admin/${col}/${item.id}`, data) : api('POST', `/api/admin/${col}`, data), 'Saved');
      await reload(); render();
    },
    onDelete: item ? async () => { await run(() => api('DELETE', `/api/admin/${col}/${item.id}`), 'Deleted'); await reload(); render(); } : null
  });
  const root = $('.formroot', dlg);
  wireForm(root, def.fields, obj, cur => Object.assign(obj, cur));
  if (col === 'members') {
    const prev = $('#av-prev', dlg);
    const draw = () => {
      const src = avFile ? URL.createObjectURL(avFile) : (!avRemove && obj.photo) || '';
      const color = ($('[data-k=color]', dlg) || {}).value || obj.color || '#5b7cfa';
      const emo = ($('[data-k=avatar]', dlg) || {}).value || obj.avatar || '🙂';
      prev.style.borderColor = color;
      prev.style.backgroundImage = src ? `url('${src}')` : '';
      prev.style.backgroundColor = src ? '' : color + '22';
      prev.textContent = src ? '' : emo;
      $('#av-rm', dlg).classList.toggle('hidden', !src);
    };
    $('#av-file', dlg).onchange = e => { const f = e.target.files[0]; if (f) { avFile = f; avRemove = false; draw(); } };
    $('#av-rm', dlg).onclick = () => { avFile = null; avRemove = true; $('#av-file', dlg).value = ''; draw(); };
    dlg.addEventListener('input', draw); dlg.addEventListener('change', draw); dlg.addEventListener('click', () => setTimeout(draw, 50));
    draw();
  }
  if (col === 'calendars') {
    $('#cal-test', dlg).onclick = async () => {
      const url = $('[data-k=url]', dlg).value; $('#cal-test-res').textContent = 'Testing…';
      try { const r = await api('POST', '/api/admin/calendar-test', { url }); $('#cal-test-res').textContent = `✅ Found ${r.events} events${r.name ? ' in “' + r.name + '”' : ''}`; const n = $('[data-k=name]', dlg); if (r.name && !n.value) n.value = r.name; }
      catch (e) { $('#cal-test-res').textContent = '❌ ' + e.message; }
    };
  }
}

function editListItems(listId) {
  const l = DB.lists.find(x => x.id === listId);
  const body = () => `<div id="li-rows">${l.items.map(i => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)"><label class="check" style="flex:1"><input type="checkbox" data-done="${i.id}" ${i.done ? 'checked' : ''}> ${esc(i.text)}</label><button class="btn small ghost danger" data-rm="${i.id}">✕</button></div>`).join('') || '<div class="empty">Empty list</div>'}</div>
    <div class="f" style="margin-top:14px"><label>Add items (one per line)</label><textarea id="li-new"></textarea></div>`;
  const dlg = dialog(`${l.icon || ''} ${l.name}`, body(), {
    saveLabel: 'Add items',
    onSave: async () => {
      const lines = $('#li-new').value.split('\n').map(s => s.trim()).filter(Boolean);
      for (const t of lines) await api('POST', `/api/lists/${l.id}/items`, { text: t });
      if (lines.length) toast(`Added ${lines.length} item(s)`);
      await reload(); render();
    }
  });
  dlg.addEventListener('click', async e => {
    const rm = e.target.dataset.rm;
    if (rm) { await api('DELETE', `/api/lists/${l.id}/items/${rm}`); l.items = l.items.filter(i => i.id !== rm); e.target.closest('.row').remove(); }
  });
  dlg.addEventListener('change', async e => {
    const d = e.target.dataset.done;
    if (d) await api('PATCH', `/api/lists/${l.id}/items/${d}`, { done: e.target.checked });
  });
}
// ---------------------------------------------------------------- settings save helper
async function saveSettings(patch, msg = 'Saved') {
  await run(() => api('PUT', '/api/admin/settings', patch), msg);
  await reload();
}
function settingsPage(c, title, lead, fields, keyMap) {
  const obj = JSON.parse(JSON.stringify(DB.settings));
  c.innerHTML = `<h1>${title}</h1><p class="lead">${lead}</p><div class="panel formroot">${formHtml(fields, obj)}</div><button class="btn primary" id="save">Save changes</button>`;
  wireForm($('.formroot', c), fields, obj, cur => Object.assign(obj, cur));
  $('#save').onclick = async () => {
    const data = readForm($('.formroot', c), obj);
    const patch = {};
    keyMap.forEach(k => { patch[k] = data[k]; });
    await saveSettings(patch); render();
  };
}

// ---------------------------------------------------------------- widget catalog
const WIDGETS = {
  clock: { icon: '🕒', name: 'Clock', size: [4, 2], fields: [{ k: 'showDate', l: 'Show date', t: 'checkbox', def: true }, { k: 'greeting', l: 'Show greeting', t: 'checkbox', def: true }, { k: 'name', l: 'Greeting name', ph: 'Smith family' }, { k: 'size', l: 'Size multiplier', t: 'number', def: 1, step: 0.1, min: 0.3, max: 3 }] },
  weather: { icon: '⛅', name: 'Weather', size: [4, 2], fields: [{ k: 'days', l: 'Forecast days', t: 'number', def: 4, min: 0, max: 6 }, { k: 'showLocation', l: 'Show location name', t: 'checkbox', def: true }] },
  agenda: { icon: '🗓️', name: 'Agenda', size: [4, 5], fields: [{ k: 'title', l: 'Title', def: 'Coming Up' }, { k: 'days', l: 'Days to show', t: 'number', def: 3, min: 1, max: 30 }, { k: 'memberId', l: 'Only for', t: 'select', o: () => memberOpts('Everyone') }, { k: 'hidePast', l: 'Hide finished events', t: 'checkbox', def: true }] },
  minical: { icon: '📅', name: 'Month calendar', size: [4, 4], fields: [{ k: 'title', l: 'Title (blank = month name)' }] },
  chores: { icon: '✅', name: 'Chores', size: [4, 4], fields: [{ k: 'title', l: 'Title', def: "Today's Chores" }, { k: 'memberId', l: 'Only for', t: 'select', o: () => memberOpts('Everyone') }] },
  meals: { icon: '🍽️', name: "Today's meals", size: [3, 3], fields: [{ k: 'title', l: 'Title', def: "Today's Meals" }, { k: 'hideEmpty', l: 'Hide empty meal slots', t: 'checkbox', def: true }] },
  list: { icon: '🛒', name: 'List', size: [3, 3], fields: [{ k: 'listId', l: 'List', t: 'select', o: () => DB.lists.map(l => [l.id, l.icon + ' ' + l.name]) }, { k: 'max', l: 'Max items', t: 'number', def: 8, min: 1 }, { k: 'showDone', l: 'Show checked items', t: 'checkbox', def: false }] },
  countdowns: { icon: '⏳', name: 'Countdowns', size: [4, 2], fields: [{ k: 'title', l: 'Title', def: 'Countdowns' }, { k: 'max', l: 'Max shown', t: 'number', def: 3, min: 1 }] },
  photos: { icon: '🖼️', name: 'Photo frame', size: [4, 3], fields: [{ k: 'intervalSeconds', l: 'Seconds per photo', t: 'number', def: 10, min: 3 }, { k: 'fit', l: 'Fit', t: 'select', def: 'cover', o: [['cover', 'Fill (crop)'], ['contain', 'Fit (no crop)']] }, { k: 'captions', l: 'Show captions', t: 'checkbox', def: true }] },
  notes: { icon: '💬', name: 'Message board', size: [4, 3], fields: [{ k: 'title', l: 'Title', def: 'Message Board' }] },
  stars: { icon: '⭐', name: 'Star chart', size: [3, 3], fields: [{ k: 'title', l: 'Title', def: 'Stars' }] },
  members: { icon: '👨‍👩‍👧', name: 'Family', size: [4, 2], fields: [] },
  text: { icon: '🔤', name: 'Text / note', size: [3, 2], fields: [{ k: 'title', l: 'Heading' }, { k: 'text', l: 'Text', t: 'textarea', ph: 'Wi-Fi: HomeNet / pw: …' }, { k: 'size', l: 'Text size (rem)', t: 'number', def: 1.1, step: 0.1 }, { k: 'align', l: 'Align', t: 'select', def: 'left', o: ['left', 'center', 'right'] }] },
  smarthome: { icon: '💡', name: 'Smart Home', size: [4, 3], fields: [{ k: 'title', l: 'Title', def: 'Smart Home' }], hint: 'Shows the favorite devices you pick under Smart Home in this admin console.' },
  iframe: { icon: '🌐', name: 'Web embed', size: [4, 4], fields: [{ k: 'url', l: 'URL', wide: true, ph: 'http://homeassistant.local:8123/…' }, { k: 'scroll', l: 'Allow scrolling', t: 'checkbox', def: false }], hint: 'The site must allow being embedded (no X-Frame-Options: DENY).' }
};

// ---------------------------------------------------------------- sections
const SECTIONS = {};

SECTIONS.layout = c => {
  const L = JSON.parse(JSON.stringify(DB.settings.layout));
  let sel = null;
  c.innerHTML = `<div class="row"><h1>🧩 Home layout</h1><span class="spacer"></span>
    <button class="btn" id="le-reset">Reset to default</button><button class="btn primary" id="le-save">Save layout</button></div>
    <p class="lead">Drag widgets to move them, drag the corner to resize. Widgets snap to a ${L.columns}×${L.rows} grid shaped like a landscape iPad. In portrait, widgets stack automatically.</p>
    <div class="le"><div class="le-canvas-wrap"><div class="le-canvas" id="canvas"></div>
      <div class="row" style="margin-top:12px"><label>Columns <input type="number" id="le-cols" value="${L.columns}" min="4" max="24" style="width:70px"></label>
      <label>Rows <input type="number" id="le-rows" value="${L.rows}" min="4" max="16" style="width:70px"></label>
      <label>Gap (px) <input type="number" id="le-gap" value="${L.gap}" min="0" max="40" style="width:70px"></label></div></div>
    <div class="le-side"><div class="panel"><h2>Add a widget</h2><div class="palette">${Object.entries(WIDGETS).map(([k, w]) => `<button class="btn small" data-add="${k}">${w.icon} ${esc(w.name)}</button>`).join('')}</div></div>
      <div class="panel" id="le-props"></div></div></div>`;
  const canvas = $('#canvas');

  function draw() { drawCanvas(); props(); }
  function drawCanvas() {
    let h = '';
    for (let i = 1; i < L.columns; i++) h += `<div class="gl" style="left:${i / L.columns * 100}%;top:0;bottom:0;width:1px"></div>`;
    for (let i = 1; i < L.rows; i++) h += `<div class="gl" style="top:${i / L.rows * 100}%;left:0;right:0;height:1px"></div>`;
    L.widgets.forEach(w => {
      const d = WIDGETS[w.type] || { icon: '?', name: w.type };
      const label = (w.options && (w.options.title || (w.type === 'list' && (DB.lists.find(l => l.id === w.options.listId) || {}).name))) || d.name;
      h += `<div class="le-w${sel === w.id ? ' sel' : ''}" data-id="${w.id}" style="left:calc(${w.x / L.columns * 100}% + 3px);top:calc(${w.y / L.rows * 100}% + 3px);width:calc(${w.w / L.columns * 100}% - 6px);height:calc(${w.h / L.rows * 100}% - 6px)">
        <div class="ic">${d.icon}</div><div class="nm">${esc(label)}</div><div class="sz">${w.w}×${w.h}</div><div class="rs" data-rs></div></div>`;
    });
    canvas.innerHTML = h;
  }
  function props() {
    const w = L.widgets.find(x => x.id === sel), p = $('#le-props');
    if (!w) { p.innerHTML = '<h2>Widget settings</h2><p class="hint" style="color:var(--muted)">Select a widget on the canvas to edit it.</p>'; return; }
    const d = WIDGETS[w.type];
    const fields = [{ k: 'x', l: 'Column', t: 'number', min: 0 }, { k: 'y', l: 'Row', t: 'number', min: 0 }, { k: 'w', l: 'Width', t: 'number', min: 1 }, { k: 'h', l: 'Height', t: 'number', min: 1 }]
      .concat(d.fields.map(f => Object.assign({}, f, { k: 'options.' + f.k })))
      .concat(['clock', 'photos', 'iframe'].includes(w.type) ? [] : [
        { k: 'options.autoscale', l: 'Auto-size to fit the widget', t: 'checkbox', def: true, hint: 'Text and icons grow or shrink with the widget’s size' },
        { k: 'options.scale', l: 'Size (when auto-size is off)', t: 'number', def: 1, step: 0.1, min: 0.5, max: 3 }
      ]);
    p.innerHTML = `<div class="row"><h2 style="margin:0">${d.icon} ${esc(d.name)}</h2><span class="spacer"></span><button class="btn small danger" id="le-del">Remove</button></div>
      ${d.hint ? `<p class="hint" style="color:var(--muted)">${d.hint}</p>` : ''}<div class="formroot" style="margin-top:12px">${formHtml(fields, w)}</div>`;
    const root = $('.formroot', p);
    const apply = () => {
      const data = readForm(root, w);
      Object.assign(w, data); clamp(w);
      drawCanvas();
    };
    root.addEventListener('input', apply); root.addEventListener('change', apply);
    $('#le-del').onclick = () => { L.widgets = L.widgets.filter(x => x.id !== sel); sel = null; draw(); };
  }
  function clamp(w) {
    w.w = Math.max(1, Math.min(L.columns, Math.round(w.w))); w.h = Math.max(1, Math.min(L.rows, Math.round(w.h)));
    w.x = Math.max(0, Math.min(L.columns - w.w, Math.round(w.x))); w.y = Math.max(0, Math.min(L.rows - w.h, Math.round(w.y)));
  }
  // drag & resize with pointer events
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    const el = e.target.closest('.le-w'); if (!el) { sel = null; draw(); return; }
    const w = L.widgets.find(x => x.id === el.dataset.id);
    if (sel !== w.id) { sel = w.id; draw(); }
    const r = canvas.getBoundingClientRect();
    drag = { w, mode: e.target.dataset.rs !== undefined ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, ox: w.x, oy: w.y, ow: w.w, oh: w.h, cw: r.width / L.columns, ch: r.height / L.rows };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = Math.round((e.clientX - drag.sx) / drag.cw), dy = Math.round((e.clientY - drag.sy) / drag.ch), w = drag.w;
    if (drag.mode === 'move') { w.x = drag.ox + dx; w.y = drag.oy + dy; } else { w.w = drag.ow + dx; w.h = drag.oh + dy; }
    clamp(w);
    const el = $(`.le-w[data-id="${w.id}"]`, canvas);
    el.style.left = `calc(${w.x / L.columns * 100}% + 3px)`; el.style.top = `calc(${w.y / L.rows * 100}% + 3px)`;
    el.style.width = `calc(${w.w / L.columns * 100}% - 6px)`; el.style.height = `calc(${w.h / L.rows * 100}% - 6px)`;
    $('.sz', el).textContent = `${w.w}×${w.h}`; el.classList.add('dragging');
  });
  const end = () => { if (drag) { drag = null; draw(); } };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);

  $$('[data-add]', c).forEach(b => b.onclick = () => {
    const t = b.dataset.add, d = WIDGETS[t];
    const w = { id: 'w' + Math.random().toString(36).slice(2, 8), type: t, x: 0, y: 0, w: d.size[0], h: d.size[1], options: {} };
    d.fields.forEach(f => { if (f.def !== undefined) w.options[f.k] = f.def; });
    if (t === 'list' && DB.lists[0]) w.options.listId = DB.lists[0].id;
    // find first free spot
    const occ = (x, y) => L.widgets.some(o => x < o.x + o.w && x + w.w > o.x && y < o.y + o.h && y + w.h > o.y);
    let found = false;
    outer: for (let y = 0; y <= L.rows - w.h; y++) for (let x = 0; x <= L.columns - w.w; x++) if (!occ(x, y)) { w.x = x; w.y = y; found = true; break outer; }
    if (!found) toast('No free space for that size — it was placed on top. Shrink or move widgets to make room.', true);
    L.widgets.push(w); sel = w.id; draw();
  });
  ['cols', 'rows', 'gap'].forEach(k => $('#le-' + k).onchange = e => {
    const v = Number(e.target.value);
    if (k === 'cols') L.columns = v; else if (k === 'rows') L.rows = v; else L.gap = v;
    L.widgets.forEach(clamp); draw();
  });
  $('#le-save').onclick = async () => { await saveSettings({ layout: L }, 'Layout saved — the iPad updates within a few seconds'); };
  $('#le-reset').onclick = async () => { if (!confirm('Reset the home layout to the default?')) return; await run(() => api('POST', '/api/admin/settings/reset-layout')); await reload(); render(); };
  draw();
};

SECTIONS.appearance = c => {
  const photoOpts = () => [['', 'None']].concat(DB.photos.map(p => [p.id, p.original || p.file]));
  settingsPage(c, '🎨 Appearance', 'Colors, fonts and sizing for the tablet. “Auto” switches to dark mode during the sleep schedule.', [
    { k: 'title', l: 'Dashboard name' },
    { k: 'theme.mode', l: 'Theme', t: 'select', o: [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto (dark at night)']] },
    { k: 'theme.accent', l: 'Accent color', t: 'color' },
    { k: 'theme.background', l: 'Background color', t: 'color' },
    { k: 'theme.surface', l: 'Card color', t: 'color' },
    { k: 'theme.text', l: 'Text color', t: 'color' },
    { k: 'theme.backgroundImage', l: 'Background photo', t: 'select', o: photoOpts },
    { k: 'theme.font', l: 'Font', t: 'select', o: [['system', 'System (San Francisco)'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Monospace']] },
    { k: 'theme.fontScale', l: 'Text size', t: 'number', step: 0.05, min: 0.6, max: 1.8, hint: '1 = default. Increase for viewing from across the room.' },
    { k: 'theme.radius', l: 'Corner roundness (px)', t: 'number', min: 0, max: 40 }
  ], ['title', 'theme']);
  c.insertAdjacentHTML('beforeend', `<h2 style="margin-top:30px">Presets</h2><div class="row">${[
    ['Warm linen', { accent: '#5b7cfa', background: '#f6f4ef', surface: '#ffffff', text: '#22223b' }],
    ['Sage', { accent: '#2f855a', background: '#eef3ec', surface: '#ffffff', text: '#1f2d24' }],
    ['Blush', { accent: '#d6457a', background: '#fbf1f2', surface: '#ffffff', text: '#3a2230' }],
    ['Ocean', { accent: '#0077b6', background: '#eaf4fa', surface: '#ffffff', text: '#0b2638' }],
    ['Sunshine', { accent: '#f29e05', background: '#fff8e6', surface: '#ffffff', text: '#3a2c05' }],
    ['Midnight', { accent: '#8b9cff', background: '#12141c', surface: '#1f2230', text: '#eceef6', mode: 'dark' }]
  ].map(([n, t]) => `<button class="btn" data-preset='${JSON.stringify(t)}'><span class="dot" style="background:${t.background};border:2px solid ${t.accent}"></span>${n}</button>`).join('')}</div>
  <h2 style="margin-top:30px">Live preview</h2><iframe class="preview-frame" src="/" style="max-width:900px"></iframe>`);
  $$('[data-preset]', c).forEach(b => b.onclick = async () => {
    const t = JSON.parse(b.dataset.preset);
    await saveSettings({ theme: Object.assign({ mode: 'light' }, t) }, 'Theme applied'); render();
  });
};

SECTIONS.tabs = c => {
  const tabs = JSON.parse(JSON.stringify(DB.settings.tabs));
  const draw = () => {
    c.innerHTML = `<h1>🗂️ Navigation tabs</h1><p class="lead">Choose which screens appear in the tablet’s side bar, their order, names and icons. The first enabled tab is the start screen.</p>
      <div class="panel tabs-list">${tabs.map((t, i) => `<div class="tab-row"><input type="checkbox" data-en="${i}" ${t.enabled !== false ? 'checked' : ''}>
        ${emojiField('tab-ic-' + i, `data-ic="${i}"`, t.icon)}<input type="text" data-lb="${i}" value="${esc(t.label)}" style="width:200px">
        <span class="tag">${t.id}</span><span class="spacer"></span>
        <button class="btn small ghost" data-mv="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn small ghost" data-mv="${i}" data-d="1" ${i === tabs.length - 1 ? 'disabled' : ''}>↓</button></div>`).join('')}</div>
      <h2>Tablet permissions</h2><div class="panel formroot">${formHtml([
        { k: 'tabletEditing.events', l: 'Add / edit events on tablet', t: 'checkbox' },
        { k: 'tabletEditing.chores', l: 'Check off & add chores', t: 'checkbox' },
        { k: 'tabletEditing.meals', l: 'Plan meals', t: 'checkbox' },
        { k: 'tabletEditing.lists', l: 'Edit lists', t: 'checkbox' },
        { k: 'tabletEditing.notes', l: 'Post messages', t: 'checkbox' },
        { k: 'showSettingsButton', l: 'Show ⚙️ Settings button (opens this admin console)', t: 'checkbox', def: true }], DB.settings)}</div>
      <button class="btn primary" id="save">Save</button>`;
    $$('[data-mv]', c).forEach(b => b.onclick = () => { sync(); const i = +b.dataset.mv, j = i + +b.dataset.d;[tabs[i], tabs[j]] = [tabs[j], tabs[i]]; draw(); });
    $('#save').onclick = async () => { sync(); const f = readForm($('.formroot', c), {}); await saveSettings({ tabs, tabletEditing: f.tabletEditing, showSettingsButton: f.showSettingsButton !== false }); };
  };
  const sync = () => tabs.forEach((t, i) => { t.enabled = $(`[data-en="${i}"]`).checked; t.icon = $(`[data-ic="${i}"]`).value; t.label = $(`[data-lb="${i}"]`).value; });
  draw();
};

SECTIONS.settings = c => {
  settingsPage(c, '⚙️ Settings', 'General options for the dashboard.', [
    { k: 'timeFormat', l: 'Clock', t: 'select', o: [['12', '12-hour (3:30pm)'], ['24', '24-hour (15:30)']] },
    { k: 'weekStart', l: 'Week starts on', t: 'select', num: true, o: [[0, 'Sunday'], [1, 'Monday'], [6, 'Saturday']] },
    { k: 'defaultCalendarView', l: 'Default calendar view', t: 'select', o: [['day', 'Day (columns per person)'], ['week', 'Week'], ['month', 'Month'], ['schedule', 'List']] },
    { k: 'calendarRefreshMinutes', l: 'Calendar sync interval (minutes)', t: 'number', min: 1, max: 1440 },
    { k: 'parentPin', l: 'Parent PIN', t: 'password', hint: 'Optional, digits only. Required on the tablet to redeem rewards and delete events/messages.' },
    { k: 'mealSlotsText', l: 'Meal slots (comma separated)', wide: true },
    { k: 'keyboard', l: 'On-screen keyboard', t: 'select', o: [['auto', 'Automatic: touchscreens without a keyboard (e.g. a Raspberry Pi)'], ['on', 'Always show'], ['off', 'Never show']], hint: 'iPads and phones use their own keyboard. To change this on one screen only, add ?keyboard=on or ?keyboard=off to its address.' }
  ], []);
  $('[data-k=mealSlotsText]').value = DB.settings.mealSlots.join(', ');
  $('#save').onclick = async () => {
    const d = readForm($('.formroot', c), {});
    if (d.parentPin && !/^\d{3,8}$/.test(d.parentPin)) return toast('PIN must be 3–8 digits', true);
    await saveSettings({
      timeFormat: d.timeFormat, weekStart: Number(d.weekStart), defaultCalendarView: d.defaultCalendarView, calendarRefreshMinutes: d.calendarRefreshMinutes || 15,
      parentPin: d.parentPin, mealSlots: d.mealSlotsText.split(',').map(s => s.trim()).filter(Boolean), keyboard: d.keyboard || 'auto'
    });
    render();
  };
  // Weather location
  const loc = DB.settings.location;
  c.insertAdjacentHTML('beforeend', `<h1 style="margin-top:36px">⛅ Weather location</h1><p class="lead">Weather is provided by Open-Meteo (free, no API key).</p>
    <div class="panel"><div class="row"><input type="text" id="geo-q" placeholder="Search a city…" style="max-width:320px"><button class="btn" id="geo-go">Search</button></div>
    <div id="geo-res" style="margin:10px 0"></div>
    <div class="form-grid" id="loc-form">${formHtml([{ k: 'name', l: 'Display name' }, { k: 'lat', l: 'Latitude', t: 'number' }, { k: 'lon', l: 'Longitude', t: 'number' }, { k: 'units', l: 'Units', t: 'select', o: [['fahrenheit', '°F / mph'], ['celsius', '°C / km/h']] }], loc)}</div>
    <div style="margin-top:14px"><button class="btn primary" id="loc-save">Save location</button></div></div>`);
  $('#geo-go').onclick = async () => {
    const res = await run(() => api('GET', '/api/admin/geocode?q=' + encodeURIComponent($('#geo-q').value)));
    $('#geo-res').innerHTML = res.length ? res.map((r, i) => `<button class="btn small" data-geo="${i}" style="margin:2px">${esc(r.name)}</button>`).join('') : 'No matches';
    $$('[data-geo]').forEach(b => b.onclick = () => { const r = res[b.dataset.geo]; $('#loc-form [data-k=name]').value = r.name; $('#loc-form [data-k=lat]').value = r.lat; $('#loc-form [data-k=lon]').value = r.lon; });
  };
  $('#geo-q').onkeydown = e => { if (e.key === 'Enter') $('#geo-go').click(); };
  $('#loc-save').onclick = () => saveSettings({ location: readForm($('#loc-form'), loc) }, 'Location saved');
};

SECTIONS.sleep = c => { sleepPage(c); sleepClock(c); };
// Shows the clock that decides sleep (the server's) next to this computer's, so a
// wrong time zone is easy to spot.
async function sleepClock(c) {
  let v; try { v = await api('GET', '/api/version'); } catch (e) { return; }
  const k = v.clock || {}, mine = new Date(), pad = n => String(n).padStart(2, '0');
  const myHM = pad(mine.getHours()) + ':' + pad(mine.getMinutes());
  const myTZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
  const fmt = hm => { if (!hm) return ''; const [h, m] = hm.split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const mins = hm => { const [h, m] = (hm || '0:0').split(':').map(Number); return h * 60 + m; };
  const off = Math.abs(mins(k.time) - mins(myHM)) % 1440;
  const mismatch = Math.min(off, 1440 - off) > 2;
  const sl = DB.settings.sleep || {};
  let msg;
  if (!k.tz) msg = `<div class="warn">⚠️ The server doesn’t know your time zone, so it’s using UTC (it thinks it’s <b>${esc(fmt(k.time))}</b>). Add <code>- TZ=${esc(myTZ || 'America/New_York')}</code> under <code>environment:</code> in Prisma Sky’s docker-compose file and restart it. Until then, each screen sleeps by its own clock.</div>`;
  else if (mismatch) msg = `<div class="warn">⚠️ The server’s time zone is <b>${esc(k.tz)}</b> (it’s <b>${esc(fmt(k.time))}</b> there), but this computer says <b>${esc(fmt(myHM))}</b>${myTZ ? ' (' + esc(myTZ) + ')' : ''}. Screens follow the server, so if that’s the wrong time zone, ${k.platform === 'windows' ? 'change the time zone on the PC that runs Prisma Sky (Settings → Time &amp; language), then restart the “Prisma Sky” service or the PC' : 'change <code>TZ</code> in Prisma Sky’s docker-compose file and restart it'}.</div>`;
  else msg = `<p class="hint" style="margin:0">🕒 Screens follow the server’s clock: it’s <b>${esc(fmt(k.time))}</b> (${esc(k.tz)}). ${!sl.enabled ? 'Nightly sleep is off.' : k.asleep ? `The dashboard is asleep now, until ${esc(fmt(sl.end))}.` : `The dashboard goes to sleep at ${esc(fmt(sl.start))}.`} After a tap, a screen stays awake for ${Number(sl.wakeMinutes) || 2} minute${(Number(sl.wakeMinutes) || 2) === 1 ? '' : 's'} before it goes back to sleep.</p>`;
  const box = document.createElement('div'); box.className = 'panel'; box.innerHTML = msg;
  const lead = $('.lead', c); if (lead) lead.after(box);
}
const sleepPage = c => settingsPage(c, '🌙 Sleep & screensaver', 'The dashboard can turn into a photo frame when nobody is using it, and sleep overnight. An iPad can only show a dark screen (web apps can’t switch its backlight off). A Raspberry Pi display can turn the monitor fully off: choose “Turn the screen off” and install the display helper (see prisma-sky.com → Raspberry Pi).', [
  { k: 'screensaver.enabled', l: 'Photo screensaver when idle', t: 'checkbox' },
  { k: 'screensaver.idleMinutes', l: 'Start after (minutes idle)', t: 'number', min: 1 },
  { k: 'screensaver.intervalSeconds', l: 'Seconds per photo', t: 'number', min: 3 },
  { k: 'screensaver.showClock', l: 'Show clock & weather on photos', t: 'checkbox' },
  { k: 'screensaver.shuffle', l: 'Shuffle photos', t: 'checkbox' },
  { k: 'sleep.enabled', l: 'Nightly sleep mode', t: 'checkbox' },
  { k: 'sleep.start', l: 'Sleep at', t: 'time' }, { k: 'sleep.end', l: 'Wake at', t: 'time' },
  { k: 'sleep.mode', l: 'While asleep show', t: 'select', o: [['clock', 'Dim clock'], ['dim', 'Darkened screen with clock'], ['black', 'Black screen'], ['photos', 'Photo slideshow'], ['off', 'Turn the screen off (Raspberry Pi with the Prisma Sky display helper)']] },
  { k: 'sleep.wakeMinutes', l: 'After a tap at night, stay awake for (minutes)', t: 'number', min: 1, max: 60, def: 2 }
], ['screensaver', 'sleep']);

// ---------------------------------------------------------------- Smart Home (Home Assistant)
const HA_ICON = { light: '💡', switch: '🔌', input_boolean: '🔘', fan: '🌀', climate: '🌡️', cover: '🪟', lock: '🔒', scene: '🎬', script: '📜', button: '🔲', input_button: '🔲',
  automation: '🤖', media_player: '📺', camera: '📷', sensor: '📈', binary_sensor: '🚪', weather: '⛅', vacuum: '🧹', person: '🧑', device_tracker: '📍', input_number: '🔢',
  number: '🔢', input_select: '📋', select: '📋', alarm_control_panel: '🛡️', sun: '☀️', update: '⬆️', siren: '🚨', humidifier: '💧', water_heater: '♨️', valve: '🚰', lawn_mower: '🌱' };
const haIcon = id => HA_ICON[String(id).split('.')[0]] || '•';
let HA = null, HA_ENTS = null;
async function haLoad() {
  HA = await api('GET', '/api/admin/ha');
  HA_ENTS = HA.status.state === 'connected' ? await api('GET', '/api/admin/ha/entities').catch(() => []) : [];
}
const haName = id => { const e = (HA_ENTS || []).find(x => x.id === id); return e ? e.name : id; };
async function haSave(patch, quiet) {
  const r = await api('PUT', '/api/admin/ha', patch);
  HA.config = r.config; HA.status = r.status;
  if (!quiet) toast('Saved');
  return r;
}
function haChip(id, extra) {
  return `<span class="ha-chip" data-id="${esc(id)}"><span>${haIcon(id)}</span><span class="n">${esc(haName(id))}</span>${extra || ''}</span>`;
}
// Device picker: search + tick boxes, grouped by kind.
function haPicker(title, selected, onPick) {
  const sel = new Set(selected);
  const list = HA_ENTS || [];
  const dlg = dialog(title, `<input type="search" id="hp-q" placeholder="Search ${list.length} devices and sensors" style="margin-bottom:10px">
    <div class="hp-list" id="hp-list">${list.map(e => `<label class="hp-row" data-t="${esc((e.name + ' ' + e.id).toLowerCase())}"><input type="checkbox" value="${esc(e.id)}" ${sel.has(e.id) ? 'checked' : ''}>
      <span class="ic">${haIcon(e.id)}</span><span class="n">${esc(e.name)}<small>${esc(e.id)}</small></span><span class="st">${esc(e.state + (e.unit ? ' ' + e.unit : ''))}</span></label>`).join('') || '<div class="empty">No devices found.</div>'}</div>`, {
    saveLabel: 'Done',
    onSave: async body => {
      const picked = $$('input[type=checkbox]', body).filter(x => x.checked).map(x => x.value);
      // keep the existing order, add new ones at the end
      const order = selected.filter(x => picked.includes(x)).concat(picked.filter(x => !selected.includes(x)));
      await onPick(order);
      return true;
    }
  });
  const q = $('#hp-q', dlg);
  q.oninput = () => { const v = q.value.toLowerCase(); $$('.hp-row', dlg).forEach(r => r.style.display = r.dataset.t.includes(v) ? '' : 'none'); };
  setTimeout(() => q.focus(), 50);
}

SECTIONS.smarthome = async c => {
  c.innerHTML = '<h1>💡 Smart Home</h1><p class="lead">Loading…</p>';
  try { await haLoad(); } catch (e) { c.innerHTML = `<h1>💡 Smart Home</h1><div class="panel">${esc(e.message)}</div>`; return; }
  const cf = HA.config, st = HA.status, connected = st.state === 'connected';
  const pill = !st.configured ? '<span class="ha-pill off">Not connected</span>'
    : connected ? `<span class="ha-pill ok">● Connected · Home Assistant ${esc(st.version)} · ${st.entities} entities</span>`
    : st.state === 'connecting' ? '<span class="ha-pill wait">Connecting…</span>'
    : `<span class="ha-pill bad">⚠ ${esc(st.error || 'Not connected')}</span>`;
  const hasPin = !!DB.settings.parentPin;
  c.innerHTML = `<h1>💡 Smart Home</h1>
    <p class="lead">Control your Home Assistant devices from the Smart Home tab and a Home screen widget. Prisma Sky’s server connects to Home Assistant — the iPad never sees your token, and it can only control the devices you choose here.</p>
    <div class="panel"><div class="row" style="align-items:center"><h2 style="margin:0">1. Connect to Home Assistant</h2><span class="spacer"></span>${pill}</div>
      <div class="ha-form">
        <label class="f"><span>Home Assistant address</span><input type="url" id="ha-url" value="${esc(cf.url)}" placeholder="http://homeassistant.local:8123"></label>
        <label class="f"><span>Long-lived access token</span><input type="password" id="ha-token" autocomplete="off" placeholder="${cf.tokenSet ? 'Saved (' + esc(cf.tokenHint) + ') — paste a new one to replace it' : 'Paste the token here'}"></label>
      </div>
      <details class="hint" style="margin:6px 0 0"><summary>How do I get a token?</summary>
        <ol style="margin:8px 0 0;padding-left:20px;line-height:1.6">
          <li>In Home Assistant, click your name at the bottom of the left sidebar.</li>
          <li>Open the <b>Security</b> tab and scroll to <b>Long-lived access tokens</b>.</li>
          <li>Click <b>Create token</b>, name it “Prisma Sky”, and copy it — it’s only shown once.</li>
        </ol>
        <p style="margin:8px 0 0">Use the address you’d type into a browser on your home network. A local <b>http://</b> address is the most reliable; Home Assistant behind HTTPS needs a valid certificate.</p></details>
      <div class="row" style="margin-top:12px"><button class="btn" id="ha-test">Test connection</button><button class="btn primary" id="ha-save">${st.configured ? 'Save' : 'Save & connect'}</button>
        <span id="ha-msg" class="hint" style="margin:0"></span>${cf.tokenSet ? '<span class="spacer"></span><button class="btn ghost danger small" id="ha-forget">Disconnect</button>' : ''}</div></div>
    <div id="ha-more"></div>`;
  const msg = (t, bad) => { const m = $('#ha-msg'); m.textContent = t; m.style.color = bad ? 'var(--danger,#d33)' : 'var(--muted)'; };
  $('#ha-test').onclick = async () => {
    msg('Connecting…');
    try { const r = await api('POST', '/api/admin/ha/test', { url: $('#ha-url').value, token: $('#ha-token').value }); msg(`✅ Connected to Home Assistant ${r.version} — ${r.entities} entities found.`); }
    catch (e) { msg(e.message, true); }
  };
  $('#ha-save').onclick = async () => {
    const url = $('#ha-url').value.trim(), token = $('#ha-token').value.trim();
    if (!url) return msg('Enter your Home Assistant address', true);
    if (!token && !cf.tokenSet) return msg('Paste a long-lived access token', true);
    msg('Connecting…');
    try {
      await api('POST', '/api/admin/ha/test', { url, token });
      await haSave({ url, token }, true);
      for (let i = 0; i < 20 && HA.status.state !== 'connected'; i++) { await new Promise(r => setTimeout(r, 400)); HA = await api('GET', '/api/admin/ha'); }
      await reload(); toast('Connected to Home Assistant'); SECTIONS.smarthome(c);
    } catch (e) { msg(e.message, true); }
  };
  if ($('#ha-forget')) $('#ha-forget').onclick = async () => {
    if (!confirm('Disconnect from Home Assistant? Your layout choices are kept.')) return;
    await haSave({ clearToken: true }, true); await reload(); SECTIONS.smarthome(c);
  };
  if (!st.configured) return;
  if (!connected) {
    $('#ha-more').innerHTML = '<div class="panel"><p class="hint" style="margin:0">Once Prisma Sky can reach Home Assistant, you can choose what appears on the tablet here.</p></div>';
    return;
  }

  const more = $('#ha-more');
  more.innerHTML = `<div class="panel"><h2>2. Choose what appears in the Smart Home tab</h2>
      <div class="ha-src">
        <label class="ha-opt ${cf.source === 'lovelace' ? 'on' : ''}"><input type="radio" name="ha-src" value="lovelace" ${cf.source === 'lovelace' ? 'checked' : ''}><b>Use a Home Assistant dashboard</b><small>Design it in Home Assistant; edits show up on the tablet automatically.</small></label>
        <label class="ha-opt ${cf.source === 'manual' ? 'on' : ''}"><input type="radio" name="ha-src" value="manual" ${cf.source === 'manual' ? 'checked' : ''}><b>Pick devices here</b><small>Choose devices and sort them into groups in this console.</small></label>
      </div>
      <div id="ha-src-body"></div></div>
    <div class="panel"><h2>3. Home screen widget</h2>
      <p class="hint" style="margin-top:0">Favorite devices for the <b>💡 Smart Home</b> widget. Add the widget under <a href="#layout">Home layout</a>.</p>
      <div class="ha-chips" id="ha-favs">${(cf.favorites || []).map(id => haChip(id, `<button class="x" data-rm="${esc(id)}" title="Remove">✕</button>`)).join('') || '<span class="hint">No favorites yet.</span>'}</div>
      <div class="row" style="margin-top:10px"><button class="btn small" id="ha-fav-add">＋ Choose favorites</button></div></div>
    <div class="panel"><h2>4. Ask for the parent PIN</h2>
      <p class="hint" style="margin-top:0">${hasPin ? 'The tablet asks for the parent PIN before these actions. Locking and closing never ask.' : 'Set a parent PIN under <a href="#settings">Settings</a> to protect these actions.'}</p>
      <label class="check"><input type="checkbox" data-pin="locks" ${cf.pin.locks ? 'checked' : ''}> Unlocking doors</label>
      <label class="check"><input type="checkbox" data-pin="garage" ${cf.pin.garage ? 'checked' : ''}> Opening garage doors and gates</label>
      <label class="check"><input type="checkbox" data-pin="alarm" ${cf.pin.alarm ? 'checked' : ''}> Disarming the alarm</label></div>
    <div class="panel"><h2>5. Smooth live video <small class="hint" style="font-weight:600">optional · for Frigate</small></h2>
      <p class="hint" style="margin-top:0">Tapping a camera opens live video. Through Home Assistant, Frigate cameras only send a couple of pictures a second. If you use Frigate, enter its go2rtc address and screens that can play it get full, smooth video straight from Frigate. Old iPads keep using Home Assistant. You need port <b>1984</b> open on Frigate (<code>- "1984:1984"</code> under <code>ports:</code> in its Docker compose file).</p>
      <div class="row" style="align-items:flex-end"><label class="f" style="flex:1;max-width:420px"><span>go2rtc address</span><input type="url" id="g2-url" value="${esc((cf.live || {}).url || '')}" placeholder="http://192.168.1.4:1984"></label>
        <button class="btn" id="g2-check">Check</button><button class="btn primary" id="g2-save">Save</button></div>
      <p id="g2-msg" class="hint"></p>
      <div id="g2-cams"></div></div>`;
  $$('input[name=ha-src]', more).forEach(r => r.onchange = async () => { await haSave({ source: r.value }); SECTIONS.smarthome(c); });
  $$('[data-pin]', more).forEach(x => x.onchange = () => haSave({ pin: Object.assign({}, cf.pin, { [x.dataset.pin]: x.checked }) }));
  $('#ha-fav-add').onclick = () => haPicker('Favorites for the Home screen', cf.favorites || [], async ids => { await haSave({ favorites: ids }); SECTIONS.smarthome(c); });
  $$('#ha-favs [data-rm]').forEach(b => b.onclick = async () => { await haSave({ favorites: cf.favorites.filter(x => x !== b.dataset.rm) }); SECTIONS.smarthome(c); });

  // smooth live video: go2rtc address + which stream each camera uses
  const g2msg = (t, bad) => { const m = $('#g2-msg'); m.textContent = t; m.style.color = bad ? 'var(--danger,#d33)' : 'var(--muted)'; };
  const camIds = (() => {
    const all = [];
    ((HA.layout && HA.layout.views) || []).forEach(v => v.groups.forEach(g => g.items.forEach(i => all.push(i.e))));
    (cf.favorites || []).forEach(e => all.push(e));
    return [...new Set(all.filter(e => e && e.indexOf('camera.') === 0))];
  })();
  const showCams = streams => {
    const live = cf.live || { streams: {} }, box = $('#g2-cams');
    if (!camIds.length) { box.innerHTML = '<p class="hint">No cameras on the Smart Home layout yet.</p>'; return; }
    box.innerHTML = '<p class="hint" style="margin-bottom:6px">Stream for each camera. <b>Automatic</b> uses the stream with the camera’s name. Pick a smaller sub-stream for slow screens like a Raspberry Pi 3.</p>' + camIds.map(id => {
      const auto = id.replace(/^camera\./, ''), cur = (live.streams || {})[id] || '';
      const opts = [`<option value="">Automatic (${esc(auto)})</option>`].concat((streams || []).map(n => `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`));
      if (cur && !(streams || []).includes(cur)) opts.push(`<option selected>${esc(cur)}</option>`);
      return `<label class="f" style="max-width:420px"><span>📷 ${esc(haName(id))}</span><select data-g2cam="${esc(id)}">${opts.join('')}</select></label>`;
    }).join('');
    $$('[data-g2cam]', box).forEach(sel => sel.onchange = async () => {
      const streams2 = {}; $$('[data-g2cam]', box).forEach(x => { if (x.value) streams2[x.dataset.g2cam] = x.value; });
      await haSave({ live: { streams: streams2 } }); cf.live = Object.assign({}, cf.live, { streams: streams2 }); toast('Saved');
    });
  };
  const g2check = async quiet => {
    const url = $('#g2-url').value.trim();
    if (!url) { if (!quiet) g2msg('Enter the go2rtc address, e.g. http://192.168.1.4:1984', true); showCams([]); return null; }
    if (!quiet) g2msg('Checking…');
    try {
      const r = await api('GET', '/api/admin/ha/go2rtc?url=' + encodeURIComponent(url));
      g2msg(`✅ Found go2rtc with ${r.streams.length} stream${r.streams.length === 1 ? '' : 's'}: ${r.streams.join(', ')}`);
      const missing = camIds.filter(id => !(cf.live && cf.live.streams && cf.live.streams[id]) && !r.streams.includes(id.replace(/^camera\./, '')));
      if (missing.length) g2msg(`✅ Found go2rtc with ${r.streams.length} streams. Pick a stream for: ${missing.map(haName).join(', ')}`);
      showCams(r.streams); return r.streams;
    } catch (e) { g2msg(e.message, true); showCams([]); return null; }
  };
  $('#g2-check').onclick = () => g2check(false);
  $('#g2-save').onclick = async () => {
    const url = $('#g2-url').value.trim();
    if (url && !(await g2check(false))) return;
    await haSave({ live: { url } }); cf.live = Object.assign({}, cf.live, { url }); await reload(); toast(url ? 'Smooth live video is on' : 'Smooth live video is off');
  };
  if ((cf.live || {}).url) g2check(true); else showCams([]);

  const body = $('#ha-src-body');
  if (cf.source === 'lovelace') {
    body.innerHTML = `<div class="row" style="align-items:flex-end;margin-top:12px"><label class="f" style="flex:1;max-width:420px"><span>Dashboard</span><select id="ha-dash"><option>Loading…</option></select></label>
      <button class="btn small" id="ha-reload" title="Read the dashboard again">↻ Refresh</button></div>
      <p class="hint">Tip: in Home Assistant, go to <b>Settings → Dashboards → Add dashboard</b> and make one just for Prisma Sky. Every card’s devices become tiles here; headings and titles become groups, and each view becomes a tab.</p>
      <div id="ha-preview"></div>`;
    let dashes = [];
    try { dashes = await api('GET', '/api/admin/ha/dashboards'); } catch (e) {}
    $('#ha-dash').innerHTML = dashes.map(d => `<option value="${esc(d.url_path)}" ${d.url_path === (cf.dashboard || '') ? 'selected' : ''}>${esc(d.title)}</option>`).join('');
    const showPreview = async () => {
      const pv = $('#ha-preview'); pv.innerHTML = '<p class="hint">Reading the dashboard…</p>';
      let L;
      try { L = (await api('POST', '/api/admin/ha/refresh', {})).layout; } catch (e) { pv.innerHTML = `<div class="warn">${esc(e.message)}</div>`; return; }
      const hidden = new Set(HA.config.hidden || []);
      pv.innerHTML = (L.warnings || []).map(w => `<div class="warn">${esc(w)}</div>`).join('') +
        (L.views.length ? `<p class="hint">Tap a device to hide it from the tablet. ${hidden.size ? hidden.size + ' hidden.' : ''}</p>` : '') +
        L.views.map(v => `<div class="ha-view"><div class="ha-vt">${esc(v.title)}</div>${v.groups.map(g => `<div class="ha-group">${g.title ? `<div class="ha-gt">${esc(g.title)}</div>` : ''}<div class="ha-chips">${
          g.items.map(i => i.e ? haChip(i.e).replace('class="ha-chip"', `class="ha-chip toggle${hidden.has(i.e) ? ' hid' : ''}" title="${hidden.has(i.e) ? 'Hidden — click to show' : 'Click to hide'}"`).replace(`<span class="n">${esc(haName(i.e))}</span>`, `<span class="n">${esc(i.name || haName(i.e))}</span>`) : `<span class="ha-chip text">📝 ${esc((i.text || '').slice(0, 40))}</span>`).join('')}</div></div>`).join('')}</div>`).join('');
      $$('.ha-chip.toggle', pv).forEach(ch => ch.onclick = async () => {
        const id = ch.dataset.id, h = new Set(HA.config.hidden || []);
        h.has(id) ? h.delete(id) : h.add(id);
        await haSave({ hidden: [...h] }, true);
        ch.classList.toggle('hid', h.has(id));
      });
    };
    $('#ha-dash').onchange = async e => { await haSave({ dashboard: e.target.value }, true); showPreview(); };
    $('#ha-reload').onclick = showPreview;
    showPreview();
  } else {
    const groups = (cf.manual || []).map(g => ({ title: g.title, entities: g.entities.slice() }));
    const saveGroups = async () => { await haSave({ manual: groups }, true); drawGroups(); };
    const drawGroups = () => {
      body.innerHTML = groups.map((g, gi) => `<div class="ha-mgroup" data-gi="${gi}"><div class="row" style="align-items:center">
          <input type="text" class="ha-gtitle" value="${esc(g.title)}" placeholder="Group name (e.g. Living Room)" style="max-width:320px">
          <span class="spacer"></span>${gi > 0 ? '<button class="btn small ghost" data-up title="Move up">↑</button>' : ''}<button class="btn small" data-add>＋ Devices</button><button class="btn small ghost danger" data-del title="Remove group">✕</button></div>
        <div class="ha-chips" style="margin-top:8px">${g.entities.map((id, ei) => haChip(id, `${ei > 0 ? `<button class="x" data-left="${ei}" title="Move left">‹</button>` : ''}<button class="x" data-rm="${ei}" title="Remove">✕</button>`)).join('') || '<span class="hint">No devices yet.</span>'}</div></div>`).join('') +
        `<div class="row" style="margin-top:12px"><button class="btn small" id="ha-gadd">＋ Add a group</button></div>`;
      $$('.ha-mgroup', body).forEach(el => {
        const g = groups[+el.dataset.gi];
        $('.ha-gtitle', el).onchange = e => { g.title = e.target.value; saveGroups(); };
        $('[data-add]', el).onclick = () => haPicker('Devices for ' + (g.title || 'this group'), g.entities, async ids => { g.entities = ids; await saveGroups(); });
        $('[data-del]', el).onclick = () => { if (g.entities.length && !confirm('Remove this group?')) return; groups.splice(+el.dataset.gi, 1); saveGroups(); };
        const up = $('[data-up]', el); if (up) up.onclick = () => { const i = +el.dataset.gi; groups.splice(i - 1, 0, groups.splice(i, 1)[0]); saveGroups(); };
        $$('[data-rm]', el).forEach(b => b.onclick = () => { g.entities.splice(+b.dataset.rm, 1); saveGroups(); });
        $$('[data-left]', el).forEach(b => b.onclick = () => { const i = +b.dataset.left; g.entities.splice(i - 1, 0, g.entities.splice(i, 1)[0]); saveGroups(); });
      });
      $('#ha-gadd').onclick = () => { groups.push({ title: '', entities: [] }); drawGroups(); $$('.ha-gtitle', body).pop().focus(); };
    };
    if (!groups.length) groups.push({ title: '', entities: [] });
    drawGroups();
  }
};

SECTIONS.photos = c => {
  c.innerHTML = `<h1>🖼️ Photos</h1><p class="lead">Photos are used by the Photo frame widget, the Photos tab and the screensaver. Large photos are automatically resized so older iPads don’t run out of memory. (HEIC: export as JPEG first.)</p>
    <div class="drop" id="drop">Drag photos here or <label class="btn" style="margin-left:6px">Choose files<input type="file" id="file" accept="image/*" multiple hidden></label><div id="up-status" style="margin-top:8px"></div></div>
    <div class="photo-grid">${DB.photos.map(p => `<div class="photo"><div class="img" style="background-image:url('/photos/${esc(p.file)}')"></div>
      <div class="meta"><input type="text" value="${esc(p.caption || '')}" placeholder="Caption" data-cap="${p.id}"><button class="btn small danger" data-del="${p.id}">✕</button></div></div>`).join('')}</div>
    ${DB.photos.length ? '' : '<div class="panel empty">No photos yet.</div>'}`;
  const upload = async files => {
    files = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    for (let i = 0; i < files.length; i += 10) {
      $('#up-status').textContent = `Uploading ${Math.min(i + 10, files.length)} of ${files.length}…`;
      const fd = new FormData(); files.slice(i, i + 10).forEach(f => fd.append('photos', f));
      await run(() => api('POST', '/api/admin/photos', fd));
    }
    toast(`Uploaded ${files.length} photo(s)`); await reload(); render();
  };
  $('#file').onchange = e => upload(e.target.files);
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files); };
  $$('[data-cap]', c).forEach(i => i.onchange = () => run(() => api('PUT', '/api/admin/photos/' + i.dataset.cap, { caption: i.value }), 'Caption saved'));
  $$('[data-del]', c).forEach(b => b.onclick = async () => { if (!confirm('Delete this photo?')) return; await run(() => api('DELETE', '/api/admin/photos/' + b.dataset.del)); await reload(); render(); });
};

SECTIONS.backup = c => {
  c.innerHTML = `<h1>💾 Backup & restore</h1><p class="lead">Everything (settings, family, chores, lists, meals, local events) lives in <code>/data/db.json</code> inside the Docker volume. Photos are in <code>/data/photos</code>.</p>
    <div class="panel"><h2>Download backup</h2><p>Saves all data except photo files as JSON.</p><a class="btn primary" href="/api/admin/backup">Download backup</a></div>
    <div class="panel"><h2>Restore</h2><p>Replaces all current data with a backup file.</p><input type="file" id="restore" accept="application/json,.json"></div>
    <div class="panel"><h2>Reset stars</h2><p>Set every family member’s stars back to zero (e.g. at the start of a new week).</p><button class="btn danger" id="reset-stars">Reset all stars</button></div>`;
  $('#restore').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!confirm('Replace ALL current data with this backup?')) return;
    let data; try { data = JSON.parse(await f.text()); } catch (err) { return toast('Not a valid JSON file', true); }
    await run(() => api('POST', '/api/admin/restore', data), 'Restored'); await reload(); render();
  };
  $('#reset-stars').onclick = async () => { if (!confirm('Reset all stars to 0?')) return; await run(() => api('POST', '/api/admin/reset-stars'), 'Stars reset'); await reload(); };
};

SECTIONS.setup = c => {
  const url = location.origin + '/';
  c.innerHTML = `<h1>📱 iPad setup</h1><p class="lead">Turn an old iPad into a full-screen family dashboard.</p>
  <div class="panel"><h2>1. Install as a web app</h2><ol>
    <li>On the iPad, open <b>Safari</b> and go to <code>${esc(url)}</code></li>
    <li>Tap the <b>Share</b> button → <b>Add to Home Screen</b> → <b>Add</b>.</li>
    <li>Launch <b>Prisma Sky</b> from the home screen. It opens full-screen with no Safari toolbars.</li></ol>
    <p class="hint">Tip: give the server a fixed IP (DHCP reservation in your router) so the bookmark keeps working.</p></div>
  <div class="panel"><h2>2. Keep the screen on</h2><ul>
    <li><b>Settings → Display & Brightness → Auto-Lock → Never</b>.</li>
    <li>Keep the iPad plugged in. On iPadOS 17+, consider <b>Settings → Battery → Battery Health → Optimized Charging</b>, or a smart plug on a schedule to protect the battery.</li></ul></div>
  <div class="panel"><h2>3. Lock it to the dashboard (optional)</h2><ul>
    <li><b>Settings → Accessibility → Guided Access</b> → turn on, set a passcode.</li>
    <li>Open Prisma Sky and triple-click the Home (or top) button → <b>Start</b>. Kids can’t leave the app.</li>
    <li>In Guided Access options you can also set <b>Display Auto-Lock: Never</b>.</li></ul></div>
  <div class="panel"><h2>4. Night time</h2><p>Web apps can’t turn off the backlight, so use <b>Sleep & screensaver</b> to show a dim clock or a black screen at night, and optionally lower brightness with a <b>Shortcuts → Automation → Time of Day → Set Brightness</b> automation (iPadOS 13+).</p></div>
  <div class="panel"><h2>On your iPhone</h2><p>Open <code>${esc(url)}</code> in Safari on your phone. The dashboard switches to a phone layout automatically: tabs at the bottom (extra tabs under <b>More</b>), full-size text, and screens that scroll. Tap Share → <b>Add to Home Screen</b> for an app icon. This admin console also works on a phone — use the ☰ menu at the top.</p><p class="hint" style="color:var(--muted)">The first four enabled tabs go in the phone's bottom bar, so put the ones you use most on your phone first under <a href="#tabs">Navigation tabs</a>.</p></div>
  <div class="panel"><h2>Version</h2><p>You are running <b>Prisma Sky v${esc(APP_VERSION)}</b>. See <a href="https://github.com/Averexs/prisma-sky/releases" target="_blank" rel="noopener">what’s new</a>. To update: <code>docker compose pull &amp;&amp; docker compose up -d</code></p></div>
  <div class="panel"><h2>Compatibility</h2><p>The dashboard is written for Safari on iOS 9.3 and later (iPad 2/3/4, iPad mini 1–4, iPad Air 1–2 and every newer iPad). Older iOS versions may not show some newer emoji — pick classic emoji for icons on very old devices.</p></div>`;
};

// ---------------------------------------------------------------- recipes
const fmtMins = m => { if (!m) return ''; const h = Math.floor(m / 60), mm = m % 60; return h ? `${h} hr${mm ? ' ' + mm + ' min' : ''}` : `${mm} min`; };
const recipeThumb = r => r.image ? `<span class="rthumb" style="background-image:url('${esc(r.image)}')"></span>` : `<span class="rthumb emoji">${esc(r.icon || '🍽️')}</span>`;
// ---- "Save to Prisma Sky" from the user's own browser -----------------------
// Many large recipe sites only allow real browser visits. The bookmarklet sends
// the page the user is already looking at to the dashboard, which opens the
// review form. (Same code as the tablet app's.)
function bookmarkletCode() {
  const H = location.origin;
  return "javascript:(function(){var H='" + H + "',w=window.open(H+'/#import','prismasky');" +
    "if(!w){alert('Please allow pop-ups for this site, then tap Save to Prisma Sky again.');return}" +
    "var d={type:'prisma-sky-import',html:document.documentElement.outerHTML,url:location.href},n=0," +
    "t=setInterval(function(){try{w.postMessage(d,H)}catch(e){}if(++n>60)clearInterval(t)},500);" +
    "window.addEventListener('message',function(e){if(e.origin===H&&e.data==='prisma-sky-received')clearInterval(t)})})();";
}
function copyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
  ta.remove();
  if (!ok && navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(text); ok = true; }
  return ok;
}
function browserImportPanel() {
  const endpoint = location.origin + '/api/recipes/import-html';
  return `<div id="bm-panel" style="margin-top:12px">
    <p>Some recipe sites don’t let apps read their pages. Pasting the recipe text always works, but if you save recipes from such sites often, a bookmark is quicker: on a recipe page it sends the page you are looking at to Prisma Sky for review.</p>
    <div class="bm-grid">
      <div><h3>💻 On a computer</h3><p>Drag this button to your browser’s bookmarks bar. On a recipe page, click it.</p>
        <p><a class="bm-btn" id="bm-link" href="${esc(bookmarkletCode())}">🌈 Save to Prisma Sky</a></p></div>
      <div><h3>📱 On iPhone or iPad (Safari)</h3><ol>
        <li><button class="btn small" id="bm-copy" type="button">📋 Copy bookmark code</button></li>
        <li>Bookmark any page (Share → <b>Add Bookmark</b>) and name it <b>Save to Prisma Sky</b>.</li>
        <li>Open Bookmarks → <b>Edit</b> → that bookmark, and replace its address with the copied code.</li>
        <li>On a recipe page, open Bookmarks and tap <b>Save to Prisma Sky</b>. Prisma Sky opens with the recipe ready to review.</li></ol>
        <textarea id="bm-code" class="bm-code hidden" readonly>${esc(bookmarkletCode())}</textarea></div>
    </div>
    <details class="bm-shortcut"><summary>Optional: add it to the iPhone Share menu with a Shortcut</summary>
      <p>This saves recipes straight from Safari’s <b>Share</b> button, without a review step. In the <b>Shortcuts</b> app, create a new shortcut:</p><ol>
        <li>Tap ⓘ (or the shortcut name) → turn on <b>Show in Share Sheet</b>, and set it to receive <b>Safari web pages</b>.</li>
        <li>Add <b>Run JavaScript on Web Page</b> and replace its code with:<br><code>completion(document.documentElement.outerHTML);</code></li>
        <li>Add <b>Get Contents of URL</b>: URL <code>${esc(endpoint)}</code>, Method <b>POST</b>, Request Body <b>JSON</b> with three fields — <code>html</code> (Text) = <i>JavaScript Result</i>, <code>url</code> (Text) = <i>Shortcut Input</i>, <code>save</code> (Boolean) = <b>True</b>.</li>
        <li>Add <b>Get Dictionary Value</b> for key <code>message</code>, then <b>Show Notification</b> with that value.</li>
        <li>Name it <b>Save to Prisma Sky</b>. On a recipe in Safari, tap Share → <b>Save to Prisma Sky</b>.</li></ol>
      <p class="hint" style="color:var(--muted)">The phone has to be on the same network as Prisma Sky (or connected through your VPN).</p></details>
  </div>`;
}
function wireBrowserImportPanel(c) {
  const link = $('#bm-link', c);
  if (link) link.addEventListener('click', e => { e.preventDefault(); toast('Drag this button to your bookmarks bar — then click it on a recipe page'); });
  const copy = $('#bm-copy', c);
  if (copy) copy.onclick = () => {
    if (copyText(bookmarkletCode())) toast('Copied — now paste it into the bookmark’s address');
    else { const t = $('#bm-code', c); t.classList.remove('hidden'); t.focus(); t.select(); toast('Select the code and copy it', true); }
  };
  const go = $('#rc-goto-bm', c);
  if (go) go.onclick = e => { e.preventDefault(); $('#bm-panel').scrollIntoView({ behavior: 'smooth' }); };
}

// Recipe files exported from other apps (RecipeSage JSON-LD, Tandoor, …)
function wireFileImport(c) {
  const input = $('#fi-file', c), drop = $('#fi-drop', c), out = $('#fi-preview', c);
  const preview = async file => {
    out.innerHTML = `<p class="hint">Reading ${esc(file.name)}…</p>`;
    const fd = new FormData(); fd.append('file', file);
    let d;
    try { d = await api('POST', '/api/recipes/import-file/preview', fd); }
    catch (e) { out.innerHTML = `<p class="hint" style="color:var(--danger,#d33)">${esc(e.message)}</p>`; return; }
    const fresh = d.count - d.duplicates;
    out.innerHTML = `<p style="margin:12px 0 8px"><b>${d.count} recipe${d.count === 1 ? '' : 's'}</b> found in ${esc(d.fileName)}${d.duplicates ? ` · ${d.duplicates} you already have` : ''}${d.withPhotos ? ` · ${d.withPhotos} with photos` : ''}</p>
      <div class="fi-list">${d.titles.map(t => `<div class="fi-row${t.dup ? ' dup' : ''}"><span>${esc(t.title)}</span><span class="hint">${t.dup ? 'already added' : (t.photo ? '📷 ' : '') + t.ingredients + ' ingredients'}</span></div>`).join('')}
      ${d.count > d.titles.length ? `<div class="fi-row"><span class="hint">…and ${d.count - d.titles.length} more</span></div>` : ''}</div>
      ${d.duplicates ? '<label class="check" style="margin-top:10px"><input type="checkbox" id="fi-dup"> Also import the ones I already have</label>' : ''}
      <div class="row" style="margin-top:12px"><button class="btn primary" id="fi-go">${fresh ? `Import ${fresh} recipe${fresh === 1 ? '' : 's'}` : 'Import'}</button><button class="btn" id="fi-cancel">Cancel</button></div>`;
    $('#fi-cancel').onclick = () => { out.innerHTML = ''; };
    $('#fi-go').onclick = async () => {
      const inc = !!($('#fi-dup') && $('#fi-dup').checked);
      if (!inc && !fresh) { toast('You already have all of these recipes'); out.innerHTML = ''; return; }
      $('#fi-go').disabled = true;
      try {
        const r = await api('POST', '/api/recipes/import-file/commit', { token: d.token, includeDuplicates: inc });
        toast(`Imported ${r.imported} recipe${r.imported === 1 ? '' : 's'}`);
        await reload(); render();
        if (r.photos) watchPhotos(r.job, r.photos);
      } catch (e) { toast(e.message, true); $('#fi-go').disabled = false; }
    };
  };
  $('#fi-sharpen', c).onclick = async e => {
    e.target.disabled = true;
    try {
      const r = await api('POST', '/api/recipes/sharpen-photos', {});
      if (!r.count) { toast('All recipe photos with a website link are already sharp'); e.target.disabled = false; return; }
      watchPhotos(r.job, r.count, true);
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  input.onchange = () => { const f = input.files[0]; input.value = ''; if (f) preview(f); };
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) preview(f); });
}
// Photos download in the background after a file import; refresh the grid as they arrive.
function watchPhotos(job, total, sharpening) {
  const tick = async () => {
    let st; try { st = await api('GET', '/api/recipes/import-file/status/' + job); } catch (e) { return; }
    if ($('#fi-panel') && !document.querySelector('.dlg-bg') && !$('#fi-preview').innerHTML) {
      const y = window.scrollY, f = $('#rc-filter') && $('#rc-filter').value;
      await reload(); render(); window.scrollTo(0, y);
      if (f) { $('#rc-filter').value = f; $('#rc-filter').oninput({ target: $('#rc-filter') }); }
    }
    if (st.finished) {
      const b = $('#fi-sharpen'); if (b) b.disabled = false;
      const parts = [];
      if (st.improved) parts.push(`${st.improved} sharper photo${st.improved === 1 ? '' : 's'} from the original websites`);
      else if (sharpening) parts.push('No sharper photos were found on the original websites');
      if (st.failed) parts.push(`${st.failed} photo${st.failed === 1 ? '' : 's'} couldn’t be downloaded`);
      if (parts.length) toast(parts.join(' · '), !st.improved && !!st.failed);
      return;
    }
    setTimeout(tick, 4000);
  };
  toast(sharpening ? `Looking for sharper photos for ${total} recipe${total === 1 ? '' : 's'}… this runs in the background` : `Getting photos for ${total} recipe${total === 1 ? '' : 's'} in the background…`);
  setTimeout(tick, 3000);
}

SECTIONS.recipes = c => {
  const rs = DB.recipes.slice().sort((a, b) => a.title.localeCompare(b.title));
  c.innerHTML = `<div class="row"><h1>📖 Recipes</h1><span class="spacer"></span><button class="btn primary" id="rc-new">＋ Type in a recipe</button></div>
    <p class="lead">Recipes appear in the Recipes tab on the iPad and phone, can be planned as meals with one tap, and their ingredients can be sent to a shopping list.</p>
    <div class="panel"><h2>Add a recipe</h2>
      <label class="f"><span style="font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Paste a recipe link or the recipe text</span>
      <textarea id="rc-url" rows="4" placeholder="https://www.example.com/best-lasagna&#10;&#10;— or paste the recipe itself: title, ingredients and steps"></textarea></label>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="rc-import">Add recipe</button><span id="rc-busy" class="hint" style="color:var(--muted)"></span></div>
      <p class="hint" id="rc-msg" style="margin:10px 0 0;color:var(--muted)">Prisma Sky opens the page like a browser and reads the recipe. You can check everything before saving.</p></div>
    <div class="panel" id="fi-panel"><h2>Import from another app</h2>
      <p class="hint" style="margin-top:0">Moving from RecipeSage, Tandoor or another recipe app? Export your recipes as <b>JSON-LD</b> and bring them all in at once.
      In RecipeSage: <b>Settings → Export Recipe Data → JSON-LD</b>.</p>
      <label class="fi-drop" id="fi-drop"><input type="file" id="fi-file" accept=".json,.jsonld,.txt,.html,.htm,application/json,application/ld+json">
        <span>📁 <b>Choose an export file</b> or drop it here</span></label>
      <div id="fi-preview"></div>
      <div class="row" style="margin-top:14px;align-items:center"><button class="btn small" id="fi-sharpen">✨ Get sharper photos</button>
        <span class="hint" style="margin:0;color:var(--muted)">Replaces small or blurry recipe photos with the full-size photo from each recipe’s original website.</span></div>
      <p class="hint" style="margin:12px 0 0">Going the other way? <a href="/api/recipes/export.jsonld" download>Download all ${DB.recipes.length} recipes as JSON-LD</a> — RecipeSage, Tandoor and Prisma Sky can all import it.</p></div>
    <details class="panel adv" id="bm-details"><summary><b>Advanced:</b> save recipes from your browser with a bookmark</summary>${browserImportPanel()}</details>
    <div class="row" style="margin-bottom:12px"><input type="search" id="rc-filter" placeholder="Search ${rs.length} recipe${rs.length === 1 ? '' : 's'}" style="max-width:340px"></div>
    <div class="rc-grid" id="rc-grid">${rs.map(r => {
      const planned = DB.meals.filter(m => m.recipeId === r.id && m.date >= ymd(new Date())).length;
      return `<div class="rc-card" data-id="${r.id}" data-t="${esc((r.title + ' ' + (r.tags || []).join(' ')).toLowerCase())}">${recipeThumb(r)}
        <div class="rc-body"><div class="rc-t">${r.favorite ? '❤️ ' : ''}${esc(r.title)}</div>
        <div class="rc-m">${[r.totalTime ? '⏱ ' + fmtMins(r.totalTime) : '', r.servings ? '🍽 ' + r.servings : '', (r.ingredients || []).length + ' ingredients', planned ? '📅 planned ' + planned + '×' : ''].filter(Boolean).join(' · ')}</div>
        ${(r.tags || []).length ? `<div>${r.tags.slice(0, 4).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}</div></div>`;
    }).join('') || '<div class="panel empty">No recipes yet — import one above or type one in.</div>'}</div>`;
  $('#rc-new').onclick = () => editRecipe({}, true);
  const doImport = async () => {
    const t = $('#rc-url').value.trim(), msg = $('#rc-msg');
    if (!t) { msg.textContent = 'Paste a link to a recipe, or copy the recipe’s text and paste it here.'; return; }
    const isLink = t.length < 400 && t.split('\n').length <= 3 && /https?:\/\/\S+|^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(t);
    const btn = $('#rc-import'); btn.disabled = true;
    $('#rc-busy').textContent = isLink ? 'Opening the recipe page… this can take up to 30 seconds' : 'Reading the recipe…';
    try {
      const r = isLink ? await api('POST', '/api/recipes/import', { url: t }) : Object.assign(await api('POST', '/api/recipes/parse-text', { text: t }), { fromText: true });
      msg.textContent = 'Prisma Sky opens the page like a browser and reads the recipe. You can check everything before saving.';
      editRecipe(r, true);
    } catch (e) {
      const why = e.data && e.data.details ? `<div style="margin-top:6px;font-size:12px">Why: ${esc(e.data.details)}</div>` : '';
      if (/doesn’t allow apps/.test(e.message)) {
        msg.innerHTML = '<b style="color:var(--text)">That website turned Prisma Sky away.</b> Open the recipe, copy the ingredients and steps, and paste them in the box above instead of the link.' + why;
        $('#rc-url').value = ''; $('#rc-url').focus();
      } else { msg.innerHTML = esc(e.message) + why; }
    } finally { btn.disabled = false; $('#rc-busy').textContent = ''; }
  };
  $('#rc-import').onclick = doImport;
  wireFileImport(c);
  wireBrowserImportPanel(c);
  $('#rc-url').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) doImport(); };
  $('#rc-filter').oninput = e => { const q = e.target.value.toLowerCase(); $$('.rc-card', c).forEach(x => x.style.display = x.dataset.t.includes(q) ? '' : 'none'); };
  $$('.rc-card', c).forEach(el => el.onclick = async () => editRecipe(await api('GET', '/api/recipes/' + el.dataset.id), false));
};
function editRecipe(r, isNew) {
  const img = r.image || '';
  let file = null, removeImage = false;
  const fields = [
    { k: 'title', l: 'Recipe name', wide: true }, { k: 'icon', l: 'Icon', t: 'emoji' },
    { k: 'servings', l: 'Servings', t: 'number', min: 1 }, { k: 'prepTime', l: 'Prep (minutes)', t: 'number', min: 0 }, { k: 'cookTime', l: 'Cook (minutes)', t: 'number', min: 0 },
    { k: 'description', l: 'Short description', t: 'textarea' },
    { k: 'ingredientsText', l: 'Ingredients — one per line', t: 'textarea' },
    { k: 'stepsText', l: 'Steps — one per line (start a line with ## for a section heading)', t: 'textarea' },
    { k: 'notes', l: 'Notes', t: 'textarea' },
    { k: 'tagsText', l: 'Tags (comma separated)', ph: 'dinner, chicken, quick' }, { k: 'url', l: 'Source link', t: 'url' }
  ];
  const obj = Object.assign({}, r, { ingredientsText: (r.ingredients || []).join('\n'), stepsText: (r.steps || []).join('\n'), tagsText: (r.tags || []).join(', ') });
  const warn = isNew && r.url && r.complete === false ? '<div class="warn">Couldn’t find full recipe details on that page — fill in what’s missing.</div>'
    : isNew && r.clipped ? '<div class="warn">This page had no recipe card, so Prisma Sky read it from the page. Please check the ingredients and steps.</div>'
    : isNew && r.fromText ? '<div class="warn">Check that the ingredients and steps landed in the right boxes, then save.</div>' : '';
  const dlg = dialog(isNew ? (r.url ? 'Imported recipe — review & save' : 'New recipe') : 'Edit recipe', `${warn}
    <div class="rc-photo-row">${img ? `<span class="rthumb big" id="rc-img" style="background-image:url('${esc(img)}')"></span>` : `<span class="rthumb big emoji" id="rc-img">📷</span>`}
      <div><label class="btn small">Choose photo<input type="file" id="rc-file" accept="image/*" hidden></label>
      ${img ? '<button class="btn small ghost danger" id="rc-rm" type="button">Remove photo</button>' : ''}
      <div class="hint" style="color:var(--muted);font-size:12px;margin-top:6px">${isNew && img ? 'Photo from the website will be saved with the recipe.' : 'JPEG or PNG. Large photos are resized automatically.'}</div></div></div>
    <div class="formroot">${formHtml(fields, obj)}</div>
    ${!isNew ? `<div class="row" style="margin-top:14px"><button class="btn small" id="rc-tolist" type="button">🛒 Add ingredients to a list</button><a class="btn small" href="/api/recipes/export.jsonld?id=${encodeURIComponent(r.id)}" download>⬇️ Export</a><button class="btn small" id="rc-fav" type="button">${r.favorite ? '💔 Remove from favorites' : '❤️ Add to favorites'}</button></div>` : ''}`, {
    saveLabel: 'Save recipe',
    onSave: async body => {
      const d = readForm($('.formroot', body), obj);
      if (!String(d.title || '').trim()) { toast('Give the recipe a name', true); return false; }
      const payload = {
        title: d.title, icon: d.icon, servings: d.servings, prepTime: d.prepTime, cookTime: d.cookTime, description: d.description,
        ingredients: d.ingredientsText, steps: d.stepsText, notes: d.notes, tags: d.tagsText, url: d.url,
        source: r.source || (d.url ? (d.url.match(/^https?:\/\/(?:www\.)?([^/]+)/) || [])[1] || '' : ''), author: r.author || '', yieldText: r.yieldText || ''
      };
      if (isNew && r.image && /^https?:/.test(r.image) && !removeImage) payload.imageUrl = r.image;
      if (removeImage) payload.removeImage = true;
      const saved = await run(() => isNew ? api('POST', '/api/recipes', payload) : api('PUT', '/api/recipes/' + r.id, payload));
      if (file) { const fd = new FormData(); fd.append('photo', file); await run(() => api('POST', `/api/recipes/${saved.id}/photo`, fd)); }
      toast('Recipe saved'); await reload(); render();
    },
    onDelete: isNew ? null : async () => { await run(() => api('DELETE', '/api/recipes/' + r.id), 'Recipe deleted'); await reload(); render(); }
  });
  $('#rc-file', dlg).onchange = e => {
    file = e.target.files[0]; removeImage = false;
    if (file) { const t = $('#rc-img', dlg); t.classList.remove('emoji'); t.textContent = ''; t.style.backgroundImage = `url('${URL.createObjectURL(file)}')`; }
  };
  const rm = $('#rc-rm', dlg);
  if (rm) rm.onclick = () => { removeImage = true; file = null; const t = $('#rc-img', dlg); t.style.backgroundImage = ''; t.classList.add('emoji'); t.textContent = '📷'; rm.remove(); };
  const tl = $('#rc-tolist', dlg);
  if (tl) tl.onclick = () => {
    if (!DB.lists.length) return toast('Create a list first', true);
    const groc = DB.lists.find(l => /grocer|shop/i.test(l.name)) || DB.lists[0];
    dialog('Add ingredients to a list', `<div class="f"><label>List</label><select id="g-list">${DB.lists.map(l => `<option value="${l.id}" ${l === groc ? 'selected' : ''}>${esc((l.icon || '') + ' ' + l.name)}</option>`).join('')}</select></div>
      <div class="f" style="margin-top:12px"><label>Ingredients (untick what you already have)</label><div class="ing-picks">${(r.ingredients || []).filter(x => !x.startsWith('## ')).map((x, i) => `<label class="check"><input type="checkbox" checked value="${esc(x)}"> ${esc(x)}</label>`).join('')}</div></div>`, {
      saveLabel: 'Add to list', onSave: async b2 => {
        const items = $$('.ing-picks input:checked', b2).map(x => x.value);
        const out = await run(() => api('POST', `/api/recipes/${r.id}/to-list`, { listId: $('#g-list', b2).value, items }));
        toast(out.added ? `Added ${out.added} item(s) to ${out.list}` : `Everything is already on ${out.list}`); await reload();
      }
    });
  };
  const fv = $('#rc-fav', dlg);
  if (fv) fv.onclick = async () => { await run(() => api('PUT', '/api/recipes/' + r.id, { favorite: !r.favorite }), r.favorite ? 'Removed from favorites' : 'Added to favorites'); dlg.remove(); await reload(); render(); };
}

// Windows install: show the address tablets should open, and a newer installer when there is one
function winInfo(a) {
  const box = document.createElement('div'); box.className = 'win-info';
  box.innerHTML = (a.urls.length ? `<div class="hint">📱 On tablets, open</div>${a.urls.map(u => `<div class="win-url">${esc(u)}</div>`).join('')}` : '') +
    `<a class="btn block" href="#windows">🪟 Windows settings</a>` +
    (a.update ? `<a class="btn block primary" href="${esc(a.update.url)}" target="_blank" rel="noopener">⬇️ Update to ${esc(a.update.version)}</a><div class="hint">Run the download to update. Your data stays.</div>` : '');
  const foot = $('.side-foot'); foot.insertBefore(box, foot.firstChild);
}

// Windows install: port, admin password, keeping the PC awake
SECTIONS.windows = async c => {
  $('#top-title').textContent = 'Windows settings';
  let w;
  try { w = await api('GET', '/api/admin/windows'); } catch (e) { c.innerHTML = '<p class="lead">These settings are only for Prisma Sky installed with the Windows installer.</p>'; return; }
  c.innerHTML = `<h1>🪟 Windows settings</h1><p class="lead">Settings for the PC that runs Prisma Sky. They take effect straight away.</p>
    <div class="panel"><h2>Admin password</h2>
      <p class="hint" style="margin-top:0">${w.passwordSet ? '🔒 This console is protected by a password.' : '⚠️ No password is set, so anyone on your home network can open this console.'}</p>
      ${w.passwordFromEnv ? '<p class="hint">The password is set by the ADMIN_PASSWORD environment variable.</p>' : `
      <div class="row" style="align-items:flex-end"><label class="f" style="flex:1;max-width:320px"><span>${w.passwordSet ? 'New password' : 'Password'}</span><input type="password" id="wp-pw" autocomplete="new-password"></label>
      <button class="btn primary" id="wp-pw-save">${w.passwordSet ? 'Change' : 'Set password'}</button>${w.passwordSet ? '<button class="btn" id="wp-pw-clear">Remove password</button>' : ''}</div>`}</div>
    <div class="panel"><h2>Keep this PC awake</h2>
      <label class="check"><input type="checkbox" id="wp-awake" ${w.keepAwake ? 'checked' : ''}> Don’t let this PC go to sleep while it’s plugged in</label>
      <p class="hint">If the PC sleeps, tablets can’t load the dashboard. When you turn this off, Windows goes back to sleeping after 30 minutes.</p></div>
    <div class="panel"><h2>Port</h2>
      ${w.portFromEnv ? '<p class="hint">The port is set by the PORT environment variable.</p>' : `
      <p class="hint" style="margin-top:0">Prisma Sky answers on port <b>${w.port}</b>. Only change it if another program needs this one. Tablets and screens will then need the new address.</p>
      <div class="row" style="align-items:flex-end"><label class="f" style="max-width:160px"><span>Port</span><input type="number" id="wp-port" min="1" max="65535" value="${w.port}"></label><button class="btn" id="wp-port-save">Change port</button></div>`}</div>
    <p class="hint">Saved in <code>${esc(w.iniPath)}</code>.</p>`;
  const put = body => api('PUT', '/api/admin/windows', body);
  const pwSave = $('#wp-pw-save', c);
  if (pwSave) pwSave.onclick = async () => {
    const pw = $('#wp-pw', c).value;
    if (pw.length < 4) return toast('Use at least 4 characters', true);
    try { await put({ password: pw }); toast('Password saved'); SECTIONS.windows(c); } catch (e) { toast(e.message, true); }
  };
  const pwClear = $('#wp-pw-clear', c);
  if (pwClear) pwClear.onclick = async () => {
    if (!confirm('Remove the admin password? Anyone on your home network will be able to open this console.')) return;
    try { await put({ password: '' }); toast('Password removed'); SECTIONS.windows(c); } catch (e) { toast(e.message, true); }
  };
  $('#wp-awake', c).onchange = async e => {
    try { await put({ keepAwake: e.target.checked }); toast(e.target.checked ? 'This PC will stay awake while plugged in' : 'This PC can sleep again'); } catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
  };
  const portSave = $('#wp-port-save', c);
  if (portSave) portSave.onclick = async () => {
    const port = parseInt($('#wp-port', c).value, 10);
    if (port === w.port) return toast('That’s already the port');
    if (!confirm(`Switch Prisma Sky to port ${port}? Tablets and screens will need the new address, ending in :${port}.`)) return;
    try {
      await put({ port });
      toast('Switching to port ' + port + '…');
      setTimeout(() => { location.href = location.protocol + '//' + location.hostname + ':' + port + '/admin/#windows'; }, 1200);
    } catch (e) { toast(e.message, true); }
  };
};

// ---------------------------------------------------------------- boot
async function start() {
  try {
    const s = await api('GET', '/api/admin/session');
    if (!s.loggedIn) return showLogin();
    await reload();
    APP_VERSION = s.version || '';
    if (APP_VERSION) $('#app-ver').textContent = 'Prisma Sky v' + APP_VERSION + ' · What’s new ↗';
    $('#shell').classList.remove('hidden');
    render();
    const about = await api('GET', '/api/admin/about').catch(() => null);
    if (about && about.platform === 'windows') winInfo(about);
    if (!s.passwordSet) toast(about && about.platform === 'windows' ? 'Tip: set an admin password under 🪟 Windows settings to protect this console' : 'Tip: set ADMIN_PASSWORD in docker-compose.yml to protect this console');
  } catch (e) { if (!$('#login').classList.contains('hidden')) return; toast(e.message, true); }
}
start();
