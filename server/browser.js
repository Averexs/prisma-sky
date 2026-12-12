'use strict';
// Recipe import through a real (headless) Chromium — the approach RecipeSage
// uses with its Browserless container, built into the Prisma Sky image instead.
//
// Why: many recipe pages only contain the recipe after their JavaScript runs,
// and some sites refuse plain downloads. Opening the page in a real browser
// handles both. The browser is not disguised: it identifies itself as headless
// Chrome, so sites that refuse automated browsers will still refuse it (the
// "paste recipe text" import covers those).
//
// Safety: one page at a time; images/media/fonts are skipped; every request the
// page makes to a private / home-network address is refused, so a malicious page
// can't use the browser to reach devices on your network. Chromium is shut down
// after 90 seconds without imports.
const fs = require('fs');
const dns = require('dns').promises;
const net = require('net');

let puppeteer = null;
try { puppeteer = require('puppeteer-core'); } catch (e) {}

const WIN = (process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'), WIN64 = (process.env.ProgramFiles || 'C:\\Program Files');
const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].concat(process.platform === 'win32' ? [
  // Windows install: Microsoft Edge is on every PC; Chrome if it's there
  WIN + '\\Microsoft\\Edge\\Application\\msedge.exe', WIN64 + '\\Microsoft\\Edge\\Application\\msedge.exe',
  WIN64 + '\\Google\\Chrome\\Application\\chrome.exe', WIN + '\\Google\\Chrome\\Application\\chrome.exe'
] : []);
function executable() {
  for (const c of CANDIDATES) if (c && fs.existsSync(c)) return c;
  return null;
}
function available() {
  return process.env.BROWSER_IMPORT !== '0' && !!puppeteer && !!executable();
}

let browserPromise = null;
let idleTimer = null;
let queue = Promise.resolve();

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      executablePath: executable(),
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-first-run', '--no-zygote',
        '--mute-audio', '--disable-extensions', '--disable-background-networking', '--disable-sync'],
      protocolTimeout: 60000
    }).then(b => {
      b.on('disconnected', () => { browserPromise = null; });
      return b;
    }, e => { browserPromise = null; throw e; });
  }
  return browserPromise;
}
function scheduleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const p = browserPromise; browserPromise = null;
    if (p) { try { (await p).close(); } catch (e) {} }
  }, 90000);
}

// --- home-network guard for every request the page makes -------------------
const dnsCache = new Map();
async function isPrivateHost(host, isPrivateIp) {
  host = String(host).replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) return true;
  if (net.isIP(host)) return isPrivateIp(host);
  const hit = dnsCache.get(host);
  if (hit && Date.now() - hit.at < 300000) return hit.priv;
  let priv = false;
  try { priv = (await dns.lookup(host, { all: true })).some(a => isPrivateIp(a.address)); } catch (e) { priv = false; }
  dnsCache.set(host, { priv, at: Date.now() });
  return priv;
}

// --- recipe "clipper" that runs inside the page -----------------------------
// Our own heuristics (inspired by RecipeSage's RecipeClipper idea, not its
// code): find an "Ingredients" heading or ingredient-named container, then the
// list that follows it; same for Instructions / Directions / Method.
/* istanbul ignore next — runs in the browser */
function clipInPage() {
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  const ING = /^(ingredients?|ingredient list|you will need|what you(’|')?ll need|shopping list)\s*:?$/i;
  const STEP = /^(instructions?|directions?|method|preparation|steps|how to make( it| this)?|to make)\s*:?$/i;
  const isHeading = el => /^H[1-6]$/.test(el.tagName) || (el.children.length === 0 && /^(STRONG|B|P|SPAN|DIV|DT|LABEL)$/.test(el.tagName) && norm(el.innerText).length < 40 && (ING.test(norm(el.innerText)) || STEP.test(norm(el.innerText))));
  const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  function itemsOf(el) {
    if (/^(UL|OL)$/.test(el.tagName)) return [...el.querySelectorAll(':scope > li')].map(li => norm(li.innerText)).filter(Boolean);
    return [...el.querySelectorAll('li')].map(li => norm(li.innerText)).filter(Boolean);
  }
  function collectAfter(head, wantParagraphs) {
    const out = [];
    let node = head;
    for (let up = 0; up < 4 && node && out.length === 0; up++) {
      let sib = node.nextElementSibling;
      let guard = 0;
      while (sib && guard++ < 40) {
        if (isHeading(sib) || sib.querySelector('h1,h2,h3,h4')) {
          if (out.length) break;
          if (/^H[1-6]$/.test(sib.tagName)) break;
        }
        if (visible(sib)) {
          const lis = itemsOf(sib);
          if (lis.length) out.push(...lis);
          else if (wantParagraphs && /^(P|DIV)$/.test(sib.tagName)) {
            const t = norm(sib.innerText);
            if (t && t.length > 15 && t.length < 1200 && !isHeading(sib)) out.push(t);
          }
        }
        if (out.length >= 80) break;
        sib = sib.nextElementSibling;
      }
      node = node.parentElement;
    }
    return out;
  }
  function byHeading(re, paragraphs) {
    const cands = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,strong,b,p,span,div,dt,label')]
      .filter(el => el.children.length <= 1 && re.test(norm(el.innerText)) && visible(el));
    for (const h of cands) {
      const items = collectAfter(h, paragraphs).filter(t => t.length < 1500);
      if (items.length >= 2) return items;
    }
    return [];
  }
  function byClass(word, exclude) {
    const els = [...document.querySelectorAll('[class*="' + word + '" i], [id*="' + word + '" i]')]
      .filter(el => visible(el) && !(exclude && exclude.test(el.className + ' ' + el.id)));
    let best = [];
    for (const el of els) {
      const items = itemsOf(el);
      if (items.length > best.length && items.length <= 80) best = items;
    }
    return best.length >= 2 ? best : [];
  }
  const ingredients = byHeading(ING, false).length ? byHeading(ING, false) : byClass('ingredient', /nutrition|related|comment/i);
  let steps = byHeading(STEP, true);
  if (!steps.length) steps = byClass('instruction', /nutrition|comment/i);
  if (!steps.length) steps = byClass('direction', /nutrition|comment/i);
  const og = document.querySelector('meta[property="og:title"]');
  const h1 = document.querySelector('h1');
  return {
    title: norm((h1 && h1.innerText) || (og && og.content) || document.title).slice(0, 200),
    ingredients: ingredients.slice(0, 80),
    steps: steps.slice(0, 60)
  };
}

function looksLikeChallenge(title, html) {
  return /just a moment|attention required|access denied|verify you are human|are you a robot|one more step|request blocked/i.test(title || '') ||
    /cf-browser-verification|_cf_chl_opt|captcha-delivery\.com|px-captcha/i.test(String(html).slice(0, 30000));
}

async function withPage(fn, guard) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1280, height: 900 });
    await page.setRequestInterception(true);
    page.on('request', async req => {
      let decided = false;
      const abort = () => { if (!decided) { decided = true; req.abort('blockedbyclient').catch(() => {}); } };
      const go = () => { if (!decided) { decided = true; req.continue().catch(() => {}); } };
      try {
        const u = new URL(req.url());
        if (u.protocol === 'data:' || u.protocol === 'blob:') return go();
        if (!/^https?:$/.test(u.protocol)) return abort();
        if (['image', 'media', 'font'].includes(req.resourceType())) return abort();
        if (guard && await guard(u)) return abort();
        go();
      } catch (e) { abort(); }
    });
    return await fn(page);
  } finally {
    page.close().catch(() => {});
    scheduleClose();
  }
}

function serialize(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

// Open a URL like a person would, let its scripts run, return the final HTML
// plus the in-page clip.
function render(url, opts) {
  opts = opts || {};
  const guard = opts.allowPrivate ? null : (u => isPrivateHost(u.hostname, opts.isPrivateIp));
  return serialize(() => withPage(async page => {
    let resp;
    try {
      resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (e) {
      if (/net::ERR_BLOCKED_BY_CLIENT/.test(e.message)) throw new Error('Local network addresses can’t be imported');
      if (/timeout/i.test(e.message)) throw new Error('The website took too long to load');
      throw new Error('Couldn’t open that page');
    }
    // Give the page time to finish loading its recipe (many add it with JavaScript).
    await Promise.race([
      page.waitForFunction(() => [...document.querySelectorAll('script[type="application/ld+json"]')]
        .some(s => /"Recipe"/.test(s.textContent)), { timeout: 9000 }).catch(() => {}),
      page.waitForNetworkIdle({ idleTime: 700, timeout: 9000 }).catch(() => {})
    ]);
    let title = await page.title().catch(() => '');
    let html = await page.content();
    // A real browser sometimes sees a short "checking your browser" page that
    // moves on by itself after a few seconds; wait for that, like a person would.
    if (looksLikeChallenge(title, html)) {
      await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 12000 }).catch(() => {});
      title = await page.title().catch(() => '');
      html = await page.content();
    }
    const status = resp ? resp.status() : 0;
    const protection = opts.protectionName && resp ? opts.protectionName(resp.headers(), html) : '';
    const hasRecipe = /"@type"\s*:\s*(\[[^\]]*)?"Recipe"/.test(html);
    if (!hasRecipe && (looksLikeChallenge(title, html) || status === 403 || status === 401 || status === 429)) {
      return { blocked: true, status, title: String(title || '').slice(0, 80), protection };
    }
    const clip = await page.evaluate(clipInPage).catch(() => null);
    return { html, url: page.url(), status, clip };
  }, guard));
}

// Run the clipper on HTML we already have (e.g. from a plain download or the
// browser bookmark), with JavaScript and all network access turned off.
function clipHtml(html, baseUrl) {
  return serialize(() => withPage(async page => {
    await page.setJavaScriptEnabled(false);
    await page.setContent(String(html).replace(/<head([^>]*)>/i, '<head$1><base href="' + String(baseUrl || '').replace(/"/g, '') + '">'), { waitUntil: 'domcontentloaded', timeout: 15000 });
    return page.evaluate(clipInPage);
  }, () => true));
}

module.exports = { available, render, clipHtml, executable };
