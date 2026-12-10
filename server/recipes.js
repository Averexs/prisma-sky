'use strict';
// Recipe import (from any recipe web page) and helpers.
// Most recipe sites embed schema.org/Recipe data as JSON-LD for Google; we read
// that first, then fall back to microdata (itemprop=...), then Open Graph tags.
const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const browser = require('./browser');

let sharp = null;
try { sharp = require('sharp'); } catch (e) {}

const RECIPE_DIR = path.join(store.PHOTO_DIR, 'recipes');
fs.mkdirSync(RECIPE_DIR, { recursive: true });

// Prisma Sky identifies itself honestly. (Earlier versions claimed to be Safari;
// some site protections block requests whose browser claim doesn't add up.)
const VERSION = require('../package.json').version;
const UA = 'Mozilla/5.0 (compatible; PrismaSky/' + VERSION + '; recipe import; +https://github.com/Averexs/prisma-sky)';

// Name the protection service behind a refusal, when its headers make that clear.
function protectionName(h, body) {
  const get = k => String((h.get ? h.get(k) : h[k]) || '').toLowerCase();
  const server = get('server'), cookies = get('set-cookie');
  if (get('cf-ray') || server.includes('cloudflare')) return 'Cloudflare';
  if (get('x-sucuri-id') || server.includes('sucuri')) return 'Sucuri';
  if (get('x-datadome') || cookies.includes('datadome')) return 'DataDome';
  if (server.includes('akamai') || get('akamai-grn')) return 'Akamai';
  if (get('x-iinfo') || cookies.includes('incap_ses')) return 'Imperva';
  if (cookies.includes('_px') || get('x-px')) return 'HUMAN (PerimeterX)';
  if (/wordfence/i.test(String(body || '').slice(0, 20000))) return 'Wordfence';
  return '';
}
const MAX_PAGE = 6 * 1024 * 1024;
const MAX_IMAGE = 15 * 1024 * 1024;

// ---------------------------------------------------------------- safety
// The import endpoint is reachable from the tablet without a login, so don't
// let it be used to probe the home network.
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch (e) { throw new Error('That doesn’t look like a web address'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links can be imported');
  if (process.env.ALLOW_PRIVATE_FETCH === '1') return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Local network addresses can’t be imported');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new Error('Couldn’t find that website'); });
  if (addrs.some(a => isPrivateIp(a.address))) throw new Error('Local network addresses can’t be imported');
  return u;
}

// Many large recipe sites only allow real browser visits. In that case the
// user saves the recipe from their own browser instead (bookmarklet or iOS
// Shortcut → importFromHtml below), which is a normal page visit by them.
const BLOCKED_MSG = 'This website doesn’t allow apps like Prisma Sky to read its recipes. ' +
  'Copy the recipe text from the page and choose “Paste recipe text” instead.';

async function fetchLimited(url, maxBytes, accept) {
  let current = await assertPublicUrl(url);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      headers: { 'User-Agent': UA, 'Accept': accept, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(20000)
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = await assertPublicUrl(new URL(res.headers.get('location'), current).href);
      continue;
    }
    if (!res.ok) {
      let body = ''; try { body = (await res.text()).slice(0, 20000); } catch (e) {}
      const prot = protectionName(res.headers, body);
      const detail = 'HTTP ' + res.status + (prot ? ' from ' + prot : '');
      if (res.status === 403 || res.status === 429 || res.status === 503 || res.status === 401) throw Object.assign(new Error(BLOCKED_MSG), { blocked: true, detail });
      throw Object.assign(new Error('The website answered with HTTP ' + res.status), { detail });
    }
    const reader = res.body.getReader();
    const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) { reader.cancel(); throw new Error('That page is too large to import'); }
      chunks.push(value);
    }
    return { buffer: Buffer.concat(chunks), url: current.href, type: res.headers.get('content-type') || '' };
  }
  throw new Error('Too many redirects');
}

// ---------------------------------------------------------------- text helpers
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', deg: '°', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', eacute: 'é', egrave: 'è', iuml: 'ï', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', times: '×', reg: '®', copy: '©', trade: '™', frasl: '⁄', bull: '•' };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch (x) { return m; }
    }
    return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
  });
}
function clean(s) {
  if (s == null) return '';
  if (typeof s === 'object') s = s.text || s.name || s['@value'] || '';
  let t = decodeEntities(String(s));
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div|h\d)>/gi, '\n').replace(/<[^>]+>/g, '');
  t = decodeEntities(t); // double-encoded content is common
  return t.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function oneLine(s) { return clean(s).replace(/\s*\n\s*/g, ' ').trim(); }

// ISO-8601 duration (PT1H30M) -> minutes
function isoMinutes(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Math.round(v);
  const s = String(v).trim();
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(s);
  if (m) {
    const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + Math.round((+m[4] || 0) / 60);
    return mins || null;
  }
  const h = /(\d+)\s*h/i.exec(s), mm = /(\d+)\s*m/i.exec(s);
  if (h || mm) return (h ? +h[1] * 60 : 0) + (mm ? +mm[1] : 0) || null;
  return /^\d+$/.test(s) ? +s : null;
}
function asArray(v) { return v == null ? [] : Array.isArray(v) ? v : [v]; }
function typeIs(node, t) { return asArray(node && node['@type']).some(x => String(x).toLowerCase() === t.toLowerCase()); }

function imageUrl(img, base) {
  let u = null;
  for (const x of asArray(img)) {
    if (!x) continue;
    if (typeof x === 'string') { u = x; break; }
    if (x.url || x.contentUrl || x['@id']) { u = x.url || x.contentUrl || x['@id']; break; }
  }
  if (!u) return '';
  try { return new URL(decodeEntities(u), base).href; } catch (e) { return ''; }
}

// Instructions come as a string, a list of strings, HowToStep objects, or
// HowToSection objects containing steps. Sections become "## Heading" lines.
function flattenSteps(v, out = []) {
  for (const x of asArray(v)) {
    if (!x) continue;
    if (typeof x === 'string') {
      clean(x).split(/\n+/).map(s => s.trim()).filter(Boolean).forEach(s => out.push(s));
    } else if (typeIs(x, 'HowToSection')) {
      if (x.name) out.push('## ' + oneLine(x.name));
      flattenSteps(x.itemListElement || x.steps, out);
    } else if (typeIs(x, 'ItemList')) {
      flattenSteps(x.itemListElement, out);
    } else {
      const t = clean(x.text || x.name || x.description || '');
      if (t) t.split(/\n+/).filter(Boolean).forEach(s => out.push(s.trim()));
      else if (x.itemListElement) flattenSteps(x.itemListElement, out);
    }
  }
  return out.map(s => s.replace(/^(step\s*)?\d+[.)]\s+/i, '')).filter(Boolean);
}

function yieldToServings(y) {
  const vals = asArray(y).map(oneLine).filter(Boolean);
  let servings = null;
  for (const v of vals) { const m = /(\d+)/.exec(v); if (m) { servings = +m[1]; break; } }
  // prefer the most descriptive text ("8 slices" over "8")
  const text = vals.slice().sort((a, b) => b.length - a.length)[0] || '';
  return { servings, yieldText: text };
}

// ---------------------------------------------------------------- parsing
function findRecipeNodes(json, out = []) {
  if (!json || typeof json !== 'object') return out;
  if (Array.isArray(json)) { json.forEach(j => findRecipeNodes(j, out)); return out; }
  if (typeIs(json, 'Recipe')) out.push(json);
  if (json['@graph']) findRecipeNodes(json['@graph'], out);
  if (json.mainEntity) findRecipeNodes(json.mainEntity, out);
  if (json.mainEntityOfPage && typeof json.mainEntityOfPage === 'object') findRecipeNodes(json.mainEntityOfPage, out);
  if (json.itemListElement) findRecipeNodes(asArray(json.itemListElement).map(x => x && x.item ? x.item : x), out);
  return out;
}

function fromJsonLd(html, base) {
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let raw = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    let data;
    try { data = JSON.parse(raw); }
    catch (e) {
      // Some sites put raw newlines/control chars inside strings.
      try { data = JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' ')); } catch (e2) { continue; }
    }
    const nodes = findRecipeNodes(data);
    if (!nodes.length) continue;
    return fromRecipeNode(nodes[0], base);
  }
  return null;
}

// One schema.org Recipe object → our fields.
function fromRecipeNode(r, base, maxTags) {
  const y = yieldToServings(r.recipeYield);
  return {
    title: oneLine(r.name || r.headline),
    description: clean(r.description).slice(0, 600),
    image: imageUrl(r.image || r.thumbnailUrl, base),
    ingredients: asArray(r.recipeIngredient || r.ingredients).map(x => typeof x === 'object' && x ? (x.text || x.name || '') : x).map(oneLine).filter(Boolean),
    steps: flattenSteps(r.recipeInstructions),
    servings: y.servings, yieldText: y.yieldText,
    prepTime: isoMinutes(r.prepTime), cookTime: isoMinutes(r.cookTime), totalTime: isoMinutes(r.totalTime),
    tags: [...new Set([].concat(asArray(r.recipeCategory), asArray(r.recipeCuisine),
      typeof r.keywords === 'string' ? r.keywords.split(',') : asArray(r.keywords))
      .map(oneLine).filter(t => t && t.length < 30))].slice(0, maxTags || 8),
    author: oneLine(asArray(r.author).map(a => (a && a.name) || a)[0] || '')
  };
}

function attr(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : null;
}
function itempropValues(html, prop) {
  const out = [];
  const re = new RegExp('<([a-z0-9]+)([^>]*\\bitemprop\\s*=\\s*["\'][^"\']*\\b' + prop + '\\b[^"\']*["\'][^>]*)>', 'gi');
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0], name = m[1].toLowerCase();
    const content = attr(tag, 'content');
    if (content != null) { out.push(content); continue; }
    if (name === 'img' || name === 'meta' || name === 'link') { out.push(attr(tag, 'src') || attr(tag, 'href') || ''); continue; }
    // take inner text up to the matching close tag (good enough for li/span/p/div)
    const rest = html.slice(re.lastIndex);
    const close = new RegExp('</' + name + '>', 'i').exec(rest);
    out.push(close ? rest.slice(0, close.index) : '');
  }
  return out;
}
function fromMicrodata(html, base) {
  if (!/itemtype\s*=\s*["'][^"']*schema\.org\/Recipe/i.test(html)) return null;
  const ingredients = itempropValues(html, 'recipeIngredient').concat(itempropValues(html, 'ingredients')).map(oneLine).filter(Boolean);
  const steps = flattenSteps(itempropValues(html, 'recipeInstructions').join('\n'));
  const y = yieldToServings(itempropValues(html, 'recipeYield'));
  const img = itempropValues(html, 'image')[0];
  return {
    title: oneLine(itempropValues(html, 'name')[0] || ''),
    description: clean(itempropValues(html, 'description')[0] || '').slice(0, 600),
    image: img ? imageUrl(img, base) : '',
    ingredients, steps, servings: y.servings, yieldText: y.yieldText,
    prepTime: isoMinutes(itempropValues(html, 'prepTime')[0]),
    cookTime: isoMinutes(itempropValues(html, 'cookTime')[0]),
    totalTime: isoMinutes(itempropValues(html, 'totalTime')[0]),
    tags: [], author: ''
  };
}
function metaContent(html, key) {
  const re = /<meta\b[^>]*>/gi; let m;
  while ((m = re.exec(html))) {
    const p = (attr(m[0], 'property') || attr(m[0], 'name') || '').toLowerCase();
    if (p === key) return attr(m[0], 'content') || '';
  }
  return '';
}

function parseRecipeHtml(html, url) {
  let r = fromJsonLd(html, url) || fromMicrodata(html, url);
  const found = !!(r && (r.ingredients.length || r.steps.length));
  if (!r) r = { title: '', description: '', image: '', ingredients: [], steps: [], servings: null, yieldText: '', prepTime: null, cookTime: null, totalTime: null, tags: [], author: '' };
  if (!r.title) r.title = oneLine(metaContent(html, 'og:title') || (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
  if (!r.image) { const og = metaContent(html, 'og:image'); if (og) r.image = imageUrl(og, url); }
  if (!r.description) r.description = clean(metaContent(html, 'og:description') || metaContent(html, 'description')).slice(0, 600);
  if (!r.totalTime && (r.prepTime || r.cookTime)) r.totalTime = (r.prepTime || 0) + (r.cookTime || 0);
  r.url = url;
  try { r.source = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { r.source = ''; }
  r.complete = found;
  return r;
}

// Fill gaps from the page "clipper" (headings / class names) when the page had
// no structured recipe data.
function applyClip(r, clip) {
  if (!clip) return r;
  if (!r.ingredients.length && clip.ingredients && clip.ingredients.length >= 2) { r.ingredients = clip.ingredients.map(clean).filter(Boolean); r.clipped = true; }
  if (!r.steps.length && clip.steps && clip.steps.length) { r.steps = clip.steps.map(clean).filter(Boolean); r.clipped = true; }
  if (!r.title && clip.title) r.title = oneLine(clip.title);
  r.complete = !!(r.ingredients.length || r.steps.length);
  return r;
}

// Pull the first web address out of whatever was pasted ("Check out this
// recipe! https://…" from a share sheet works too).
function extractUrl(input) {
  const m = /https?:\/\/[^\s<>"']+/i.exec(String(input || ''));
  if (m) return m[0].replace(/[),.;!?]+$/, '');
  const t = String(input || '').trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)) return 'https://' + t;
  throw new Error('That doesn’t look like a web address');
}

async function importFromUrl(input) {
  const url = extractUrl(input);
  const trace = [];
  const fail = (msg, extra) => Object.assign(new Error(msg), extra || {}, { details: trace.join(' · ') });
  let html = null, finalUrl = url, blocked = false, r = null;
  // 1. Quick direct download (works for most sites).
  try {
    const page = await fetchLimited(url, MAX_PAGE, 'text/html,application/xhtml+xml,*/*;q=0.8');
    html = page.buffer.toString('utf8'); finalUrl = page.url;
    r = parseRecipeHtml(html, finalUrl);
    trace.push('Direct download: OK, ' + (r.complete ? 'recipe found' : 'no recipe data on the page'));
    if (r.complete) return r;
  } catch (e) {
    trace.push('Direct download: ' + (e.detail || e.message));
    if (!e.blocked && !browser.available()) throw fail(e.message);
    if (!e.blocked && /local network|web address|Only http/i.test(e.message)) throw fail(e.message);
    blocked = !!e.blocked;
  }
  if (!browser.available()) trace.push('Browser: not available' + (process.env.BROWSER_IMPORT === '0' ? ' (BROWSER_IMPORT=0)' : ''));
  if (browser.available()) {
    // 2. No structured data: read the Ingredients / Instructions sections.
    if (html && r) {
      const clip = await browser.clipHtml(html, finalUrl).catch(() => null);
      applyClip(r, clip);
      if (r.complete && r.ingredients.length) { trace.push('Read from page sections'); return r; }
    }
    // 3. Open the page in a real browser (runs its JavaScript).
    let page = null;
    try {
      page = await browser.render(finalUrl, { isPrivateIp, protectionName, allowPrivate: process.env.ALLOW_PRIVATE_FETCH === '1' });
    } catch (e) {
      trace.push('Browser: ' + e.message);
      if (!r) throw fail(e.message);
    }
    if (page && page.blocked) {
      blocked = true;
      trace.push('Browser: ' + (page.title ? '“' + page.title + '” page' : 'blocked') + (page.status ? ', HTTP ' + page.status : '') + (page.protection ? ' from ' + page.protection : ''));
    } else if (page && page.html) {
      const r2 = applyClip(parseRecipeHtml(page.html, page.url), page.clip);
      trace.push('Browser: HTTP ' + page.status + ', ' + (r2.complete ? 'recipe found' : 'no recipe found'));
      if (r2.complete || !r) r = r2;
      if (r.complete) return r;
      blocked = false;
    }
  }
  const details = trace.join(' · ');
  console.warn('[recipes] import failed for ' + finalUrl + ' — ' + details);
  if (blocked && !(r && r.complete)) throw fail(BLOCKED_MSG, { blocked: true });
  if (!r || (!r.complete && !r.title)) throw fail('No recipe found on that page. Try “Paste recipe text” instead.');
  return r;
}

// Import from a page the user's own browser already opened (bookmark or iOS
// Shortcut sends us the page's HTML).
async function importFromHtml(html, url) {
  if (typeof html !== 'string' || html.length < 50) throw new Error('No page content was received');
  if (html.length > 8 * 1024 * 1024) throw new Error('That page is too large to import');
  let u = '';
  try { u = new URL(String(url || '')).href; } catch (e) {}
  const r = parseRecipeHtml(html, u || 'https://example.invalid/');
  if (!u) { r.url = ''; r.source = ''; }
  if (!r.complete && browser.available()) applyClip(r, await browser.clipHtml(html, u).catch(() => null));
  if (!r.complete && !r.title) throw new Error('No recipe was found on that page.');
  return r;
}

// ---------------------------------------------------------------- pasted text
// Turn copied recipe text into a recipe: finds the title, "Ingredients" /
// "Instructions" sections, servings and times. Without headings, short lines
// that start with an amount become ingredients and sentences become steps.
const T_ING = /^(ingredients?|ingredient list|you will need|what you(’|')?ll need|shopping list)\s*:?$/i;
const T_STEP = /^(instructions?|directions?|method|preparation|steps|how to make( it| this)?)\s*:?$/i;
const T_NOTE = /^(notes?|tips?|cook'?s notes?|recipe notes?)\s*:?$/i;
const QTY = /^(\d|[½¼¾⅓⅔⅛⅜⅝⅞]|a |an |one |two |three |four |half |pinch|dash|handful|few |juice of|zest of|salt|pepper|to taste)/i;
const UNIT = /\b(cups?|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|grams?|g|kg|ml|l|liters?|litres?|cloves?|cans?|packages?|sticks?|slices?|pinch|bunch|large|medium|small)\b/i;
function looseMinutes(s) {
  const t = String(s).toLowerCase();
  const h = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/.exec(t), m = /(\d+)\s*(m|min|mins|minute|minutes)\b/.exec(t);
  const v = (h ? parseFloat(h[1]) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
  return v || null;
}
function parseRecipeText(text) {
  const raw = String(text || '').replace(/\r/g, '').slice(0, 100000);
  const lines = raw.split('\n').map(l => l.replace(/ /g, ' ').replace(/^[\s•●▪◦▢☐□*–—-]+/, '').trim());
  const r = { title: '', description: '', image: '', ingredients: [], steps: [], notes: '', servings: null, yieldText: '', prepTime: null, cookTime: null, totalTime: null, tags: [], author: '', url: '', source: '' };
  let mode = null, sawHeadings = false;
  const loose = [], notes = [];
  for (const line of lines) {
    if (!line) continue;
    if (T_ING.test(line)) { mode = 'ing'; sawHeadings = true; continue; }
    if (T_STEP.test(line)) { mode = 'step'; sawHeadings = true; continue; }
    if (T_NOTE.test(line)) { mode = 'note'; continue; }
    const serv = /^(serves|servings|yield|yields|makes)\s*:?\s*(\d+)/i.exec(line);
    if (serv && mode !== 'step') { r.servings = parseInt(serv[2], 10); r.yieldText = line; continue; }
    const time = /^(prep(?:aration)?|cook(?:ing)?|total|bake|baking)\s*time\s*:?\s*(.+)$/i.exec(line);
    if (time && mode !== 'step') {
      const v = looseMinutes(time[2]);
      if (/^prep/i.test(time[1])) r.prepTime = v; else if (/^total/i.test(time[1])) r.totalTime = v; else r.cookTime = v;
      continue;
    }
    if (!r.title && !mode) { r.title = line.slice(0, 200); continue; }
    if (mode === 'ing') {
      if (/:$/.test(line) && line.length < 50 && !QTY.test(line)) r.ingredients.push('## ' + line.replace(/:$/, ''));
      else r.ingredients.push(line);
    } else if (mode === 'step') {
      if (/:$/.test(line) && line.length < 50) { r.steps.push('## ' + line.replace(/:$/, '')); continue; }
      const t = line.replace(/^(step\s*)?\d+\s*[.):-]\s*/i, '').trim();
      if (/^step\s*\d+$/i.test(line)) continue;
      if (t) r.steps.push(t);
    } else if (mode === 'note') notes.push(line);
    else loose.push(line);
  }
  if (!sawHeadings) {
    // No headings: guess from what each line looks like.
    loose.forEach(l => {
      const t = l.replace(/^(step\s*)?\d+\s*[.)]\s+/i, '');
      if (l.length <= 80 && (QTY.test(l) || UNIT.test(l)) && !/[.!?]$/.test(l) && !/^\d+\s*[.)]\s+[A-Z]/.test(l)) r.ingredients.push(l);
      else if (l.length > 25) r.steps.push(t);
    });
  } else if (loose.length) {
    r.description = loose.filter(l => l.length > 20).slice(0, 2).join(' ').slice(0, 600);
  }
  r.notes = notes.join('\n');
  if (!r.totalTime && (r.prepTime || r.cookTime)) r.totalTime = (r.prepTime || 0) + (r.cookTime || 0);
  r.complete = !!(r.ingredients.length || r.steps.length);
  if (!r.title && !r.complete) throw new Error('Paste the recipe’s text — the title, ingredients and steps.');
  return r;
}

// ---------------------------------------------------------------- images
async function saveImageBuffer(buf, id) {
  const file = id + '-' + Date.now().toString(36) + '.jpg';
  const dest = path.join(RECIPE_DIR, file);
  if (sharp) {
    await sharp(buf).rotate().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toFile(dest);
  } else {
    fs.writeFileSync(dest, buf);
  }
  return '/photos/recipes/' + file;
}
async function downloadImage(url, id) {
  const img = await fetchLimited(url, MAX_IMAGE, 'image/avif,image/webp,image/*,*/*;q=0.8');
  if (!/^image\//i.test(img.type) && !sharp) throw new Error('Not an image');
  return saveImageBuffer(img.buffer, id);
}
function deleteImage(webPath) {
  if (!webPath || webPath.indexOf('/photos/recipes/') !== 0) return;
  try { fs.unlinkSync(path.join(RECIPE_DIR, path.basename(webPath))); } catch (e) {}
}

// ---------------------------------------------------------------- recipe files from other apps
// JSON-LD exports (RecipeSage "Export as JSON-LD", Tandoor's RecipeSage format,
// or any file of schema.org Recipe objects): one recipe, a list, or @graph.
function commentText(c) {
  return asArray(c).map(x => typeof x === 'string' ? x : x && (x.text || x.description || '')).map(clean).filter(Boolean).join('\n\n');
}
// RecipeSage writes section headers as "[Sauce]"; ours are "## Sauce".
function headers(lines) {
  return lines.map(l => { const m = /^\[(.+)\]$/.exec(l.trim()); return m ? '## ' + m[1].trim() : l; });
}
function urlOrEmpty(v) {
  const u = oneLine(asArray(v).map(x => (x && (x.url || x['@id'])) || x)[0] || '');
  return /^https?:\/\//i.test(u) ? u : '';
}
function parseRecipeFile(text) {
  let data;
  const raw = String(text || '').replace(/^﻿/, '').trim();
  if (!raw) throw new Error('That file is empty.');
  if (raw[0] === '<') {
    // a saved web page: read the recipe on it
    const r = parseRecipeHtml(raw, 'https://example.invalid/');
    if (!r.complete) throw new Error('No recipe was found in that file.');
    if (/example\.invalid/.test(r.url)) { r.url = ''; r.source = ''; }
    return [r];
  }
  try { data = JSON.parse(raw); }
  catch (e) {
    // some exporters write one recipe per line
    try { data = raw.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l)); }
    catch (e2) { throw new Error('That file isn’t a recipe export Prisma Sky can read (it should be a JSON-LD file).'); }
  }
  let nodes = findRecipeNodes(data);
  // Some exports omit "@type" — accept objects that clearly look like recipes.
  if (!nodes.length) nodes = asArray(Array.isArray(data) ? data : (data && (data.recipes || data.items)) || data)
    .filter(x => x && typeof x === 'object' && (x.recipeIngredient || x.recipeInstructions) && (x.name || x.title));
  if (!nodes.length) throw new Error('No recipes were found in that file. In RecipeSage, use Settings → Export Recipe Data → JSON-LD.');
  return nodes.slice(0, 5000).map(n => {
    const r = fromRecipeNode(Object.assign({ name: n.title }, n), 'https://example.invalid/', 12);
    r.ingredients = headers(r.ingredients);
    r.steps = headers(r.steps);
    r.notes = commentText(n.comment || n.notes).slice(0, 5000);
    r.url = urlOrEmpty(n.isBasedOn) || urlOrEmpty(n.url) || urlOrEmpty(n.mainEntityOfPage);
    let source = oneLine(n.creditText || (n.publisher && (n.publisher.name || n.publisher)) || '');
    if (!source && r.url) { try { source = new URL(r.url).hostname.replace(/^www\./, ''); } catch (e) {} }
    r.source = source.slice(0, 200);
    // images: web addresses, or pictures embedded in the file
    const imgs = asArray(n.image).map(x => typeof x === 'string' ? x : x && (x.url || x.contentUrl)).filter(Boolean);
    r.image = imgs.find(x => /^https?:\/\//i.test(x) || /^data:image\//i.test(x)) || '';
    r.complete = !!(r.ingredients.length || r.steps.length);
    return r;
  }).filter(r => r.title || r.complete);
}
// Our recipe → schema.org Recipe (same shape RecipeSage exports and re-imports).
function toJsonLd(r, origin) {
  const iso = m => m ? 'PT' + (m >= 60 ? Math.floor(m / 60) + 'H' : '') + (m % 60 ? (m % 60) + 'M' : '') : undefined;
  const hdr = l => { const m = /^##\s*(.+)$/.exec(l); return m ? '[' + m[1].trim() + ']' : l; };
  const out = {
    '@context': 'http://schema.org', '@type': 'Recipe',
    name: r.title, description: r.description || '',
    image: r.image ? [/^https?:/.test(r.image) ? r.image : origin + r.image] : [],
    recipeYield: r.yieldText || (r.servings ? r.servings + ' servings' : ''),
    prepTime: iso(r.prepTime), cookTime: iso(r.cookTime), totalTime: iso(r.totalTime),
    recipeIngredient: (r.ingredients || []).map(hdr),
    recipeInstructions: (r.steps || []).map(t => ({ '@type': 'HowToStep', text: hdr(t) })),
    recipeCategory: r.tags || [],
    creditText: r.source || '', isBasedOn: r.url || '',
    author: r.author ? { '@type': 'Person', name: r.author } : undefined,
    datePublished: r.createdAt ? new Date(r.createdAt).toISOString() : undefined,
    comment: r.notes ? [{ '@type': 'Comment', name: 'Author Notes', text: r.notes }] : []
  };
  Object.keys(out).forEach(k => out[k] === undefined && delete out[k]);
  return out;
}
// Exported photos are often small (RecipeSage free accounts keep 200×200 copies).
// If a recipe links to its original page, fetch the full-size photo from there.
const SHARP_ENOUGH = 700; // longest side, px
async function storedImageSize(webPath) {
  if (!sharp || !webPath || webPath.indexOf('/photos/recipes/') !== 0) return null;
  const m = await sharp(path.join(RECIPE_DIR, path.basename(webPath))).metadata();
  return Math.max(m.width || 0, m.height || 0);
}
async function sharperImage(r) {
  if (!sharp || !r || !/^https?:\/\//i.test(r.url || '')) return null;
  const cur = r.image ? await storedImageSize(r.image).catch(() => null) : 0;
  if (cur == null && r.image) return null;            // not one of our files
  if (cur >= SHARP_ENOUGH) return null;
  let found = null;
  try { found = await importFromUrl(r.url); } catch (e) { return null; }
  if (!found || !found.image) return null;
  let img;
  try { img = await fetchLimited(found.image, MAX_IMAGE, 'image/avif,image/webp,image/*,*/*;q=0.8'); } catch (e) { return null; }
  const m = await sharp(img.buffer).metadata().catch(() => null);
  const size = m ? Math.max(m.width || 0, m.height || 0) : 0;
  if (!size || size <= cur * 1.25) return null;     // not meaningfully better
  return saveImageBuffer(img.buffer, r.id);
}
function dedupeKey(r) { return String(r.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
async function imageFromFileEntry(src, id) {
  const m = /^data:image\/[a-z+]+;base64,(.+)$/i.exec(src);
  if (m) return saveImageBuffer(Buffer.from(m[1], 'base64'), id);
  return downloadImage(src, id);
}

// ---------------------------------------------------------------- normalizing stored recipes
function toLines(v) {
  if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
  return String(v || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
}
function normalize(b, existing) {
  const r = Object.assign({}, existing || {});
  const str = (k, max) => { if (b[k] !== undefined) r[k] = String(b[k] || '').slice(0, max); };
  const num = k => { if (b[k] !== undefined) { const n = parseInt(b[k], 10); r[k] = isNaN(n) || n <= 0 ? null : Math.min(n, 100000); } };
  str('title', 200); str('icon', 16); str('description', 1000); str('notes', 5000); str('url', 1000); str('source', 200); str('yieldText', 100); str('author', 200);
  num('servings'); num('prepTime'); num('cookTime'); num('totalTime');
  if (b.ingredients !== undefined) r.ingredients = toLines(b.ingredients).slice(0, 200).map(s => s.slice(0, 300));
  if (b.steps !== undefined) r.steps = toLines(b.steps).slice(0, 200).map(s => s.slice(0, 2000));
  if (b.tags !== undefined) r.tags = (Array.isArray(b.tags) ? b.tags : String(b.tags || '').split(',')).map(t => String(t).trim()).filter(Boolean).slice(0, 12);
  if (!r.ingredients) r.ingredients = [];
  if (!r.steps) r.steps = [];
  if (!r.tags) r.tags = [];
  if (!r.title) r.title = 'Untitled recipe';
  if (!r.totalTime && (r.prepTime || r.cookTime)) r.totalTime = (r.prepTime || 0) + (r.cookTime || 0);
  return r;
}
// Older versions stored ingredients as one text blob and had no steps.
function migrate(db) {
  let changed = false;
  db.recipes.forEach(r => {
    if (!Array.isArray(r.ingredients)) { r.ingredients = toLines(r.ingredients); changed = true; }
    if (!Array.isArray(r.steps)) { r.steps = []; changed = true; }
    if (!Array.isArray(r.tags)) { r.tags = []; changed = true; }
  });
  return changed;
}
function summary(r) {
  return {
    id: r.id, title: r.title, icon: r.icon || '', image: r.image || '', servings: r.servings || null,
    totalTime: r.totalTime || null, tags: r.tags || [], source: r.source || '', favorite: !!r.favorite,
    ingredientCount: (r.ingredients || []).length
  };
}

module.exports = { sharperImage, storedImageSize, toJsonLd, parseRecipeFile, dedupeKey, imageFromFileEntry, protectionName, importFromUrl, importFromHtml, parseRecipeText, extractUrl, parseRecipeHtml, downloadImage, saveImageBuffer, deleteImage, normalize, migrate, summary, isoMinutes, isPrivateIp };
