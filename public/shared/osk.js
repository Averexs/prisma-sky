/* Prisma Sky on-screen keyboard.
 *
 * iPads and phones bring their own keyboard. A touchscreen on a Raspberry Pi
 * (FullPageOS / Chromium kiosk) doesn't, so this one pops up when a text box
 * is tapped. Plain ES5 so it also loads on old iPads (where it stays off).
 *
 * Modes: 'auto' (default: Linux/Windows touchscreens), 'on', 'off'.
 *   - the dashboard passes the admin setting with PrismaOSK.setMode()
 *   - add ?keyboard=on|off|auto to the address to force it on one device
 *     (remembered on that device)
 */
(function () {
  'use strict';
  if (window.PrismaOSK) return;

  var LS_DEVICE = 'ps_osk_device', LS_MODE = 'ps_osk_mode';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }

  // ?keyboard=on|off|auto (per device)
  var m = /[?&]keyboard=(on|off|auto)\b/.exec(location.search);
  if (m) lsSet(LS_DEVICE, m[1] === 'auto' ? null : m[1]);

  var ua = navigator.userAgent || '';
  var mobileOS = /iPhone|iPad|iPod|Android/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  var mode = lsGet(LS_MODE) || 'auto';
  var physicalKeyboard = false;   // a real key was pressed: stop popping up (auto mode)

  function wanted() {
    var dev = lsGet(LS_DEVICE);
    if (dev === 'on') return true;
    if (dev === 'off') return false;
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return touch && !mobileOS && !physicalKeyboard;
  }

  var TEXT_TYPES = { text: 1, search: 1, email: 1, url: 1, tel: 1, password: 1, number: 1, '': 1 };
  function editable(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.getAttribute && el.getAttribute('data-osk') === 'off') return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') return !!TEXT_TYPES[(el.getAttribute('type') || '').toLowerCase()];
    return !!el.isContentEditable;
  }

  // ------------------------------------------------------------------ layouts
  var L = {
    lower: [['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'], ['{shift}', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '{bksp}'], ['{nums}', '{alt}', '{space}', '.', '{enter}']],
    nums: [['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'], ['{syms}', '.', ',', '?', '!', "'", '{bksp}'], ['{abc}', '{alt}', '{space}', '.', '{enter}']],
    syms: [['[', ']', '{', '}', '#', '%', '^', '*', '+', '='], ['_', '\\', '|', '~', '<', '>', '€', '£', '¥', '•'], ['{nums}', '.', ',', '?', '!', "'", '{bksp}'], ['{abc}', '{alt}', '{space}', '.', '{enter}']],
    pad: [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['-', '0', '.'], ['{bksp}', '{enter}']]
  };
  var LABEL = { '{shift}': '⇧', '{bksp}': '⌫', '{nums}': '123', '{syms}': '#+=', '{abc}': 'ABC', '{space}': 'space', '{enter}': 'return', '{hide}': '⌄' };

  var root = null, field = null, layout = 'lower', shift = 0 /* 0 off, 1 once, 2 caps lock */, lastShift = 0, hideTimer = null;

  function css() {
    if (document.getElementById('osk-css')) return;
    var s = document.createElement('style');
    s.id = 'osk-css';
    s.textContent =
      '#osk{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#d5d8de;padding:8px 8px 10px;box-shadow:0 -6px 24px rgba(0,0,0,.18);' +
      'font:500 18px/1 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-user-select:none;user-select:none;touch-action:none;-webkit-tap-highlight-color:transparent;' +
      // closed: slide fully off screen (the Hide tab sits above the keyboard), then hide it once the slide is done
      'transform:translateY(calc(100% + var(--okh,54px) + 24px));visibility:hidden;transition:transform .16s ease,visibility 0s linear .16s}' +
      '#osk.on{transform:none;visibility:visible;transition:transform .16s ease,visibility 0s}#osk.dark{background:#2b2d35}' +
      '#osk .ok-in{max-width:1100px;margin:0 auto;position:relative}' +
      '#osk .ok-row{display:flex;justify-content:center;margin-top:7px}#osk .ok-row:first-child{margin-top:0}' +
      '#osk .ok-k{flex:1 1 0;max-width:110px;margin:0 3px;height:var(--okh,54px);border-radius:8px;background:#fff;color:#111;display:flex;align-items:center;justify-content:center;' +
      'font-size:calc(var(--okh,54px)*.42);box-shadow:0 1px 0 rgba(0,0,0,.28);cursor:pointer}' +
      '#osk.dark .ok-k{background:#4b4e59;color:#fff;box-shadow:0 1px 0 rgba(0,0,0,.5)}' +
      '#osk .ok-k.f{background:#aeb3be;font-size:calc(var(--okh,54px)*.3);font-weight:600}#osk.dark .ok-k.f{background:#363842}' +
      '#osk .ok-k.w15{flex-grow:1.5;max-width:165px}#osk .ok-k.w2{flex-grow:2.2;max-width:240px}#osk .ok-k.sp{flex-grow:5.5;max-width:560px}' +
      '#osk .ok-k.en{background:#5b7cfa;color:#fff}#osk .ok-k.lock{background:#fff;color:#5b7cfa;box-shadow:inset 0 -3px 0 #5b7cfa}' +
      '#osk .ok-k.down{background:#9da3b0;transform:translateY(1px)}#osk.dark .ok-k.down{background:#686c7a}#osk .ok-k.en.down{background:#4362de}' +
      '#osk .ok-hide{position:absolute;right:0;top:calc(-1 * var(--okh,54px) * .78 - 14px);height:calc(var(--okh,54px)*.78);padding:0 16px;border-radius:10px 10px 0 0;' +
      'background:inherit;display:flex;align-items:center;font-size:15px;font-weight:600;color:#555;cursor:pointer;background:#d5d8de}#osk.dark .ok-hide{background:#2b2d35;color:#ccc}' +
      '#osk.pad .ok-in{max-width:420px}#osk.pad .ok-k{max-width:none}' +
      'html.osk-open body{padding-bottom:var(--osk-h,0)}';
    (document.head || document.documentElement).appendChild(s);
  }

  function isDark() {
    var c = window.getComputedStyle(document.body).backgroundColor || '';
    var x = /(\d+)\D+(\d+)\D+(\d+)/.exec(c);
    return !!x && (0.299 * x[1] + 0.587 * x[2] + 0.114 * x[3]) < 110;
  }

  function keyHTML(k) {
    var label = LABEL[k], cls = 'ok-k';
    if (label) cls += ' f';
    if (k === '{space}') cls += ' sp';
    if (k === '{enter}') { cls += ' en w2'; label = enterLabel(); }
    if (k === '{shift}' || k === '{bksp}') cls += ' w15';
    if (k === '{nums}' || k === '{abc}' || k === '{syms}') cls += ' w15';
    if (k === '{shift}' && shift) cls += ' lock';
    if (k === '{alt}') { k = altKey(); label = null; }
    var text = label || (layout === 'lower' && shift ? k.toUpperCase() : k);
    return '<div class="' + cls + '" data-k="' + k.replace(/"/g, '&quot;') + '">' + text.replace(/</g, '&lt;') + '</div>';
  }
  function altKey() {
    var t = field && (field.getAttribute('type') || '').toLowerCase();
    return t === 'email' || t === 'url' ? '@' : ',';
  }
  function enterLabel() {
    if (field && field.tagName === 'TEXTAREA') return '↵';
    var hint = field && (field.getAttribute('enterkeyhint') || '');
    if (hint) return hint === 'search' ? 'Search' : hint.charAt(0).toUpperCase() + hint.slice(1);
    return field && field.form ? 'Go' : 'Done';
  }
  function draw() {
    if (!root) return;
    var isPad = field && (field.getAttribute('type') || '').toLowerCase() === 'number';
    var rows = isPad ? L.pad : L[layout];
    var h = '<div class="ok-in"><div class="ok-hide" data-k="{hide}">⌄ Hide</div>';
    for (var i = 0; i < rows.length; i++) {
      h += '<div class="ok-row">';
      for (var j = 0; j < rows[i].length; j++) h += keyHTML(rows[i][j]);
      h += '</div>';
    }
    root.innerHTML = h + '</div>';
    root.className = 'on' + (isDark() ? ' dark' : '') + (isPad ? ' pad' : '');
    var kh = Math.round(Math.max(44, Math.min(78, window.innerHeight * 0.068)));
    root.style.setProperty('--okh', kh + 'px');
    setTimeout(function () {
      if (!root) return;
      document.documentElement.style.setProperty('--osk-h', root.offsetHeight + 'px');
    }, 0);
  }

  // ------------------------------------------------------------------ typing
  function fire(el, type) {
    var ev;
    try { ev = new Event(type, { bubbles: true }); } catch (e) { ev = document.createEvent('Event'); ev.initEvent(type, true, true); }
    el.dispatchEvent(ev);
  }
  function canSelect(el) { try { return typeof el.selectionStart === 'number'; } catch (e) { return false; } }
  function insert(text) {
    var el = field; if (!el) return;
    var v = el.value || '', max = el.maxLength > 0 ? el.maxLength : Infinity;
    if (canSelect(el)) {
      var s = el.selectionStart, e = el.selectionEnd;
      if (v.length - (e - s) + text.length > max) return;
      el.value = v.slice(0, s) + text + v.slice(e);
      try { el.setSelectionRange(s + text.length, s + text.length); } catch (x) {}
    } else {
      if (v.length + text.length > max) return;
      el.value = v + text;
    }
    fire(el, 'input');
  }
  function backspace() {
    var el = field; if (!el) return;
    var v = el.value || '';
    if (canSelect(el)) {
      var s = el.selectionStart, e = el.selectionEnd;
      if (s === e && s === 0) return;
      var from = s === e ? s - 1 : s;
      el.value = v.slice(0, from) + v.slice(e);
      try { el.setSelectionRange(from, from); } catch (x) {}
    } else el.value = v.slice(0, -1);
    fire(el, 'input');
  }
  function enter() {
    var el = field; if (!el) return;
    if (el.tagName === 'TEXTAREA') { insert('\n'); return; }
    // let the page's own Enter handling run first (e.g. the list "Add" box)
    var ev;
    try { ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }); } catch (e) { ev = document.createEvent('Event'); ev.initEvent('keydown', true, true); ev.key = 'Enter'; }
    try { Object.defineProperty(ev, 'keyCode', { get: function () { return 13; } }); Object.defineProperty(ev, 'which', { get: function () { return 13; } }); } catch (e) {}
    ev.__osk = true;
    var ok = el.dispatchEvent(ev);
    if (ok && el.form) {
      if (el.form.requestSubmit) el.form.requestSubmit(); else fire(el.form, 'submit');
    } else if (ok) hide(true);
  }
  function press(k) {
    if (k === '{shift}') {
      var now = Date.now();
      shift = shift ? (now - lastShift < 350 ? 2 : 0) : 1;
      lastShift = now; draw(); return;
    }
    if (k === '{bksp}') { backspace(); return; }
    if (k === '{enter}') { enter(); return; }
    if (k === '{hide}') { hide(true); return; }
    if (k === '{nums}') { layout = 'nums'; draw(); return; }
    if (k === '{syms}') { layout = 'syms'; draw(); return; }
    if (k === '{abc}') { layout = 'lower'; draw(); return; }
    if (k === '{space}') k = ' ';
    insert(layout === 'lower' && shift ? k.toUpperCase() : k);
    if (shift === 1) { shift = 0; draw(); }
    // after a sentence ends, go back to letters
    if (layout !== 'lower' && k === ' ') { layout = 'lower'; draw(); }
  }

  // ------------------------------------------------------------------ show / hide
  function show(el) {
    clearTimeout(hideTimer);
    var changed = field !== el;
    field = el;
    css();
    if (!root) {
      root = document.createElement('div');
      root.id = 'osk';
      root.setAttribute('aria-hidden', 'true'); // the real input stays the accessible control
      document.body.appendChild(root);
      wire(root);
    }
    if (changed) { layout = 'lower'; shift = autoCap(el) ? 1 : 0; }
    draw();
    document.documentElement.className += /\bosk-open\b/.test(document.documentElement.className) ? '' : ' osk-open';
    setTimeout(function () { if (field && field.scrollIntoView) { try { field.scrollIntoView({ block: 'nearest' }); } catch (e) { field.scrollIntoView(false); } } }, 200);
  }
  function autoCap(el) {
    var t = (el.getAttribute('type') || '').toLowerCase();
    if (t === 'email' || t === 'url' || t === 'password' || el.getAttribute('autocapitalize') === 'off') return false;
    return !(el.value || '');
  }
  function hide(blur) {
    if (!root) return;
    root.className = root.className.replace(/\bon\b/, '');
    document.documentElement.className = document.documentElement.className.replace(/\s*\bosk-open\b/g, '');
    document.documentElement.style.removeProperty('--osk-h');
    var f = field; field = null;
    if (blur && f && f.blur) f.blur();
  }

  function wire(el) {
    var down = null, repeatT = null, repeatI = null, lastTouch = 0;
    // A touch monitor on a Raspberry Pi also acts as a mouse, so one tap arrives
    // as a touch AND as a mouse click. Ignore the mouse right after a touch.
    function fromMouse() { return Date.now() - lastTouch < 1000; }
    function keyAt(t) { while (t && t !== el) { if (t.getAttribute && t.getAttribute('data-k')) return t; t = t.parentNode; } return null; }
    function start(t) {
      var k = keyAt(t); if (!k) return;
      down = k; k.className += ' down';
      if (k.getAttribute('data-k') === '{bksp}') {
        backspace();
        repeatT = setTimeout(function () { repeatI = setInterval(backspace, 70); }, 450);
      }
    }
    function end(t, cancel) {
      clearTimeout(repeatT); clearInterval(repeatI);
      var k = down; down = null;
      if (!k) return;
      k.className = k.className.replace(/\s*down\b/g, '');
      var hit = keyAt(t);
      if (!cancel && hit === k && k.getAttribute('data-k') !== '{bksp}') press(k.getAttribute('data-k'));
    }
    // preventDefault keeps the focus in the text box
    el.addEventListener('touchstart', function (e) { lastTouch = Date.now(); e.preventDefault(); start(e.target); }, false);
    el.addEventListener('touchmove', function (e) {
      e.preventDefault();
      var p = e.touches[0], t = document.elementFromPoint(p.clientX, p.clientY);
      var k = keyAt(t);
      if (down && k !== down) { down.className = down.className.replace(/\s*down\b/g, ''); clearTimeout(repeatT); clearInterval(repeatI); down = null; if (k) start(k); }
    }, false);
    el.addEventListener('touchend', function (e) {
      lastTouch = Date.now();
      e.preventDefault();
      var p = e.changedTouches[0];
      end(document.elementFromPoint(p.clientX, p.clientY));
    }, false);
    el.addEventListener('touchcancel', function () { lastTouch = Date.now(); end(null, true); }, false);
    el.addEventListener('mousedown', function (e) { e.preventDefault(); if (fromMouse()) return; start(e.target); }, false);
    el.addEventListener('mouseup', function (e) { if (fromMouse()) return; end(e.target); }, false);
    el.addEventListener('mouseleave', function () { if (down && !fromMouse()) end(null, true); }, false);
  }

  document.addEventListener('focusin', function (e) {
    if (editable(e.target) && wanted()) show(e.target);
    else if (root && field && e.target !== field) hide(false);
  }, true);
  document.addEventListener('focusout', function (e) {
    if (e.target !== field) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      var a = document.activeElement;
      if (!(a && editable(a) && wanted())) hide(false);
    }, 120);
  }, true);
  // Tapping a text box that already has the focus brings the keyboard back after "Hide".
  document.addEventListener('click', function (e) {
    if (editable(e.target) && e.target === document.activeElement && wanted() && field !== e.target) show(e.target);
  }, true);
  // A real keyboard: get out of the way (auto mode only).
  document.addEventListener('keydown', function (e) {
    if (e.__osk || e.isTrusted === false) return;
    if (mode === 'auto' && !lsGet(LS_DEVICE) && e.key && e.key.length === 1) {
      physicalKeyboard = true;
      hide(false);
    }
  }, true);
  window.addEventListener('resize', function () { if (field && root) draw(); }, false);

  window.PrismaOSK = {
    setMode: function (m) {
      mode = m === 'on' || m === 'off' ? m : 'auto';
      lsSet(LS_MODE, mode === 'auto' ? null : mode);
      if (!wanted()) hide(false);
    },
    enabled: wanted,
    hide: function () { hide(true); }
  };
})();
