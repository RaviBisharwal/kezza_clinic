#!/usr/bin/env node
/**
 * Kezza Clinic — SEO consistency checker (zero dependencies).
 *
 *     npm run seo:check        (or: node tools/seo/check-seo.js)
 *
 * Fails (exit code 1) on anything that would hurt indexing or NAP consistency:
 *   • canonical / og:url not on https://www.kezza.co.in, or the old kezzaclinic.com domain anywhere
 *   • missing/duplicate title, description, canonical, lang="en-IN" (lang="hi-IN" on Hindi pages)
 *   • hreflang alternates that point at missing pages or are not returned by the other page
 *   • JSON-LD that doesn't parse, phone numbers or opening hours that don't match tools/seo/site-data.json
 *   • FAQPage questions that aren't visible on the page
 *   • internal links, images or og:images that point at files that don't exist
 *   • indexable pages missing from sitemap.xml (or sitemap URLs with no file)
 * Warns on title/description lengths outside Google's display limits.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const FE = path.join(ROOT, 'frontend');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'site-data.json'), 'utf8'));
const BASE = DATA.base_url;
const surgeonImage = '/images/og/doctor-dr-harshit-sharma.jpg';
const imageHash = require('crypto').createHash('md5')
  .update(fs.readFileSync(path.join(FE, surgeonImage))).digest('hex').slice(0, 8);
const surgeonUrl = surgeonImage + '?v=' + imageHash;
const digits = (s) => String(s).replace(/\D/g, '').slice(-10);
const PHONES = new Set([DATA.organization.telephone, ...Object.values(DATA.branches).flatMap((b) => b.phones)].map(digits));
const SKIP_DIRS = new Set(['images', 'video', 'posters', 'uploads', 'css', 'js']);

const errors = [];
const warnings = [];
const err = (f, m) => errors.push(`${f}: ${m}`);
const warn = (f, m) => warnings.push(`${f}: ${m}`);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return SKIP_DIRS.has(d.name) ? [] : walk(p);
    if (/^google[a-z0-9]+\.html$/i.test(d.name)) return [];
    return d.name.endsWith('.html') ? [p] : [];
  });
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—')
  .replace(/&rsquo;/g, '’').replace(/&ldquo;|&rdquo;/g, '"').replace(/&middot;/g, '·').replace(/&bull;/g, '•');
const textOf = (html) => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
const norm = (s) => decode(s).toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim(); // keeps Devanagari

function localTarget(fromFile, href) {
  if (href && href.includes('${')) return null;                  // JS template strings
  if (!href || /^(https?:|mailto:|tel:|javascript:|data:|#|\/\/)/i.test(href)) {
    if (href && href.startsWith(BASE)) href = href.slice(BASE.length) || '/';
    else return null;
  }
  const clean = decodeURI(href.split('#')[0].split('?')[0]);
  if (!clean) return null;
  let target = clean.startsWith('/') ? path.join(FE, clean) : path.resolve(path.dirname(fromFile), clean);
  if (clean.endsWith('/')) target = path.join(target, 'index.html');
  return target;
}

function urlToFile(url) {
  let p = decodeURI(url.replace(BASE, '').split('#')[0].split('?')[0]) || '/';
  if (p.endsWith('/')) p += 'index.html';
  return path.join(FE, p);
}

const pages = walk(FE);
const indexable = [];
const hreflang = new Map(); // page URL -> Set of alternate URLs it declares

for (const file of pages) {
  const rel = path.relative(FE, file).replace(/\\/g, '/');
  const html = fs.readFileSync(file, 'utf8');
  const noindex = /<meta\s+[^>]*name="robots"[^>]*content="[^"]*noindex/i.test(html) || /<meta\s+[^>]*content="[^"]*noindex[^"]*"[^>]*name="robots"/i.test(html);

  if (rel === 'face-scanner.html' && !noindex) err(rel, 'AI scanner utility page must remain noindex');

  // The teal Book Consultation button is the only booking action in the global header.
  const navbar = html.match(/<nav\b(?=[^>]*\bclass="[^"]*\bnavbar\b[^"]*")[\s\S]*?<\/nav>/i);
  if (navbar) {
    const headerText = textOf(navbar[0]);
    if (/book\s+a\s+consultation/i.test(headerText)) {
      err(rel, 'legacy "Book a consultation" duplicate remains in the global header');
    }
    if (/\bbtn-nav-scanner\b/i.test(navbar[0])) {
      err(rel, 'AI Scanner link belongs in nav-menu beside SERVICES, not nav-cta');
    }
    const headerCtas = [...navbar[0].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].filter((m) => {
      const classes = (m[1].match(/\bclass="([^"]*)"/i) || [])[1] || '';
      return /(?:^|\s)btn-primary(?:\s|$)/i.test(classes) && norm(textOf(m[2])) === 'book consultation';
    });
    if (headerCtas.length !== 1) err(rel, `expected one Book Consultation header CTA, found ${headerCtas.length}`);
    const dock = html.match(/<div\b[^>]*class="floating-quick-dock"[^>]*>[\s\S]*?<\/div>/i);
    for (const [name, block] of [['header', navbar[0]], ['bottom bar', dock?.[0] || '']]) {
      const actions = [...block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
      const scanners = actions.filter(m => /\bhref="\/face-scanner\.html"/.test(m[1]));
      if (scanners.length !== 1 || norm(textOf(scanners[0][2])) !== 'ai scanner') {
        err(rel, `expected one AI Scanner link in the ${name}`);
      }
      if (actions.some(m => /\bdock-scan\b/.test(m[1]) && !m[1].includes('href="/face-scanner.html"'))) {
        err(rel, 'floating scanner must never point to booking');
      }
    }
  }

  const words = textOf(html);
  if (/\bankit\b|अंकित\s+भालोथिया/i.test(html)) err(rel, 'retired doctor attribution remains');
  if (/\/images\/(?:treatments\/(?:blepharoplasty|scar-revision)\/|treatments\/cosmetic-surgery\/cosmetic-surgery-team-|og\/(?:blepharoplasty|scar-revision)\.jpg)/i.test(html)) {
    err(rel, 'retired surgeon banner referenced');
  }
  if (/^(?:blepharoplasty|scar-revision)\/index\.html$/.test(rel)) {
    for (const key of ['og:image', 'twitter:image']) {
      const tags = (html.match(/<meta\b[^>]*>/gi) || []).filter(t => t.includes('="' + key + '"'));
      if (tags.length !== 1 || !tags[0].includes('content="' + BASE + surgeonUrl + '"')) {
        err(rel, key + ' must use the approved, versioned surgeon image');
      }
    }
    if (!html.includes('href="' + surgeonUrl + '"') || !html.includes('src="' + surgeonUrl + '"')) {
      err(rel, 'hero and preload must use the same approved surgeon image');
    }
    const ogAltTag = html.match(/<meta\b(?=[^>]*property="og:image:alt")[^>]*>/i);
    if (!ogAltTag || !/content="[^"]*Dr\. Harshit Sharma/i.test(ogAltTag[0])) {
      err(rel, 'social-sharing image alt text does not identify the approved surgeon');
    }
  }
  if (rel === 'rhinoplasty/index.html' &&
      (!words.includes('Dr. Mandhata Sharma') || !words.includes('Dr. Nakul Somani') || !words.includes('₹80,000'))) {
    err(rel, 'approved Rhinoplasty surgeons or starting price changed');
  }
  if (rel === 'cosmetic-surgery/index.html' &&
      (!words.includes('₹80,000') || !words.includes('₹30,000') || !words.includes('₹25,000'))) {
    err(rel, 'cosmetic surgery pricing changed');
  }
  if (rel === 'blepharoplasty/index.html' && !words.includes('₹30,000')) err(rel, 'Blepharoplasty pricing changed');
  if (rel === 'scar-revision/index.html' && !words.includes('₹25,000 per session')) err(rel, 'Scar Revision pricing changed');

  if (/kezzaclinic\.com/i.test(html)) err(rel, 'references the dead domain kezzaclinic.com');
  if (!/<html[^>]*\blang="(en-IN|hi-IN)"/.test(html)) err(rel, 'missing lang="en-IN" (or "hi-IN" on Hindi pages)');
  if (/Dr\.\s*Krishna/.test(html)) err(rel, 'Krishna is the PMU artist, not a doctor ("Dr. Krishna")');

  // Links, images, scripts, stylesheets that resolve to local files
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const t = localTarget(file, m[1]);
    if (t && !fs.existsSync(t)) err(rel, `broken local reference: ${m[1]}`);
  }
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) {
    for (const part of m[1].split(',')) {
      const t = localTarget(file, part.trim().split(/\s+/)[0]);
      if (t && !fs.existsSync(t)) err(rel, `broken srcset image: ${part.trim()}`);
    }
  }
  if (noindex) continue;
  indexable.push(rel);

  const titles = [...html.matchAll(/<title>([\s\S]*?)<\/title>/g)];
  if (titles.length !== 1) err(rel, `expected 1 <title>, found ${titles.length}`);
  else {
    const t = decode(titles[0][1].trim());
    if (t.length > 60) warn(rel, `title is ${t.length} chars (Google shows ~60): "${t}"`);
  }
  const descs = [
    ...[...html.matchAll(/<meta\s+[^>]*name="description"[^>]*content="([^"]*)"/gi)].map(m => m[1]),
    ...[...html.matchAll(/<meta\s+[^>]*content="([^"]*)"[^>]*name="description"/gi)].map(m => m[1])
  ];
  if (descs.length !== 1) err(rel, `expected 1 meta description, found ${descs.length}`);
  else {
    const d = decode(descs[0]);
    if (d.length > 160 || d.length < 70) warn(rel, `meta description is ${d.length} chars (aim for 110–160)`);
  }
  const canon = [
    ...[...html.matchAll(/<link\s+[^>]*rel="canonical"[^>]*href="([^"]+)"/gi)].map((m) => m[1]),
    ...[...html.matchAll(/<link\s+[^>]*href="([^"]+)"[^>]*rel="canonical"/gi)].map((m) => m[1])
  ];
  if (canon.length !== 1) err(rel, `expected 1 canonical, found ${canon.length}`);
  else {
    if (!canon[0].startsWith(BASE + '/')) err(rel, `canonical not on ${BASE}: ${canon[0]}`);
    if (!fs.existsSync(urlToFile(canon[0]))) err(rel, `canonical points at a page that doesn't exist: ${canon[0]}`);
    const og = (html.match(/property="og:url"[^>]*content="([^"]+)"/i) || html.match(/content="([^"]+)"[^>]*property="og:url"/i) || [])[1];
    if (og !== canon[0]) err(rel, `og:url (${og}) differs from canonical (${canon[0]})`);
    const alts = [
      ...[...html.matchAll(/<link\s+[^>]*rel="alternate"[^>]*href="([^"]+)"/gi)].map((m) => m[1]),
      ...[...html.matchAll(/<link\s+[^>]*href="([^"]+)"[^>]*rel="alternate"/gi)].map((m) => m[1])
    ];
    if (alts.length) hreflang.set(canon[0], new Set(alts));
  }
  const ogImg = (html.match(/property="og:image"[^>]*content="([^"]+)"/i) || html.match(/content="([^"]+)"[^>]*property="og:image"/i) || [])[1];
  if (!ogImg) err(rel, 'missing og:image');
  else if (!fs.existsSync(urlToFile(ogImg))) err(rel, `og:image file missing: ${ogImg}`);
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) warn(rel, `${h1} <h1> tags (expected 1)`);

  // Structured data
  const blocks = [...html.matchAll(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!blocks.length) warn(rel, 'no JSON-LD');
  const visible = norm(textOf(html));
  for (const b of blocks) {
    let data;
    try { data = JSON.parse(b[1]); } catch (e) { err(rel, `JSON-LD does not parse: ${e.message}`); continue; }
    const nodes = data['@graph'] || [data];
    const all = JSON.stringify(data);
    for (const m of all.matchAll(/"telephone":"([^"]+)"/g)) {
      if (!PHONES.has(digits(m[1]))) err(rel, `schema telephone ${m[1]} is not in site-data.json`);
    }
    for (const m of all.matchAll(/"(opens|closes)":"([^"]+)"/g)) {
      if (m[2] !== DATA.hours[m[1]]) err(rel, `schema ${m[1]} ${m[2]} doesn't match site-data.json (${DATA.hours[m[1]]})`);
    }
    if (/"openingHours"/.test(all)) err(rel, 'uses legacy "openingHours" text; use openingHoursSpecification');
    for (const m of all.matchAll(/"(?:url|item|@id)":"(https:\/\/www\.kezza\.co\.in\/[^"#]*)/g)) {
      if (!fs.existsSync(urlToFile(m[1]))) err(rel, `schema URL has no page: ${m[1]}`);
    }
    for (const n of nodes) {
      if (n['@type'] === 'FAQPage') {
        for (const q of n.mainEntity || []) {
          if (!visible.includes(norm(q.name))) err(rel, `FAQ question not visible on page: "${q.name}"`);
        }
      }
    }
  }
}

// hreflang: every alternate must exist and list this page back
for (const [url, alts] of hreflang) {
  if (!alts.has(url)) err(url, 'hreflang set does not include the page itself');
  for (const a of alts) {
    if (a === url) continue;
    const back = hreflang.get(a);
    if (!back || !back.has(url)) err(url, `hreflang alternate ${a} does not link back`);
  }
}

// Sitemap
const sitemap = fs.readFileSync(path.join(FE, 'sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
for (const l of locs) {
  if (!l.startsWith(BASE + '/')) err('sitemap.xml', `URL not on ${BASE}: ${l}`);
  if (!fs.existsSync(urlToFile(l))) err('sitemap.xml', `URL has no file: ${l}`);
}
const inSitemap = new Set(locs.map((l) => path.relative(FE, urlToFile(l)).replace(/\\/g, '/')));
for (const rel of indexable) {
  if (rel === '404.html') continue;
  if (!inSitemap.has(rel)) err('sitemap.xml', `indexable page missing: ${rel}`);
}
const robots = fs.readFileSync(path.join(FE, 'robots.txt'), 'utf8');
if (!robots.includes(`Sitemap: ${BASE}/sitemap.xml`)) err('robots.txt', 'Sitemap line must point at ' + BASE + '/sitemap.xml');
if (!fs.existsSync(path.join(FE, 'llms.txt'))) err('llms.txt', 'missing (must be lowercase: /llms.txt)');

console.log(`Checked ${pages.length} pages (${indexable.length} indexable), ${locs.length} sitemap URLs.`);
warnings.forEach((w) => console.log('  warn  ' + w));
errors.forEach((e) => console.log('  ERROR ' + e));
console.log(errors.length ? `\n${errors.length} error(s), ${warnings.length} warning(s)` : `\nOK: no errors, ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
