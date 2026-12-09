'use strict';
// Recipe import (from any recipe web page) and helpers.
// Most recipe sites embed schema.org/Recipe data as JSON-LD for Google; we read
// that first, then fall back to microdata (itemprop=...), then Open Graph tags.
const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const path = require('path');
const store = require('./store');

let sharp = null;
try { sharp = require('sharp'); } catch (e) {}

const RECIPE_DIR = path.join(store.PHOTO_DIR, 'recipes');
fs.mkdirSync(RECIPE_DIR, { recursive: true });

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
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
const BLOCKED_MSG = 'This website only allows recipes to be saved from a web browser. ' +
  'Open the recipe in Safari or Chrome and use the “Save to Prisma Sky” button (set it up under Admin → Recipes → Save from your browser), or type the recipe in.';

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
      if (res.status === 403 || res.status === 429 || res.status === 503) throw Object.assign(new Error(BLOCKED_MSG), { blocked: true });
      throw new Error('The website answered with HTTP ' + res.status);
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
    const r = nodes[0];
    const y = yieldToServings(r.recipeYield);
    return {
      title: oneLine(r.name || r.headline),
      description: clean(r.description).slice(0, 600),
      image: imageUrl(r.image || r.thumbnailUrl, base),
      ingredients: asArray(r.recipeIngredient || r.ingredients).map(oneLine).filter(Boolean),
      steps: flattenSteps(r.recipeInstructions),
      servings: y.servings, yieldText: y.yieldText,
      prepTime: isoMinutes(r.prepTime), cookTime: isoMinutes(r.cookTime), totalTime: isoMinutes(r.totalTime),
      tags: [...new Set([].concat(asArray(r.recipeCategory), asArray(r.recipeCuisine),
        typeof r.keywords === 'string' ? r.keywords.split(',') : asArray(r.keywords))
        .map(oneLine).filter(t => t && t.length < 30))].slice(0, 8),
      author: oneLine(asArray(r.author).map(a => (a && a.name) || a)[0] || '')
    };
  }
  return null;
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

async function importFromUrl(url) {
  const page = await fetchLimited(url, MAX_PAGE, 'text/html,application/xhtml+xml,*/*;q=0.8');
  const html = page.buffer.toString('utf8');
  const r = parseRecipeHtml(html, page.url);
  if (!r.complete && !r.title) throw new Error('No recipe found on that page. You can enter it manually instead.');
  return r;
}

// Import from a page the user's own browser already opened (bookmarklet or
// iOS Shortcut sends us the page's HTML).
function importFromHtml(html, url) {
  if (typeof html !== 'string' || html.length < 50) throw new Error('No page content was received');
  if (html.length > 8 * 1024 * 1024) throw new Error('That page is too large to import');
  let u = '';
  try { u = new URL(String(url || '')).href; } catch (e) {}
  const r = parseRecipeHtml(html, u || 'https://example.invalid/');
  if (!u) { r.url = ''; r.source = ''; }
  if (!r.complete && !r.title) throw new Error('No recipe was found on that page.');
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

module.exports = { importFromUrl, importFromHtml, parseRecipeHtml, downloadImage, saveImageBuffer, deleteImage, normalize, migrate, summary, isoMinutes, isPrivateIp };
