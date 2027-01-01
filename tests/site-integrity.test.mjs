// Run offline with node --test tests/site-integrity.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = new URL('https://williamjiamin.github.io/simple-visual-noise-web/');
const external = new Set(['doi.org', 'creativecommons.org', 'rippaxlabs.com', 'apps.apple.com', 'www.apple.com', 'reportaproblem.apple.com', 'policies.google.com']);
const retired = /\b(?:pay\.rippaxlabs\.com|freequicknews\.com|learn-language-free\.com)\b/i;

function list(dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith('.') || ['node_modules', 'tests'].includes(entry.name)) return [];
    const path = dir + entry.name;
    return entry.isDirectory() ? list(path + '/') : entry.isFile() ? [path] : [];
  });
}

// GitHub Pages is case sensitive, even when the local checkout is on Windows.
const files = new Set(list());
const read = path => readFileSync(join(root, path), 'utf8');
const pages = [...files].filter(path => path.endsWith('.html'));
function elements(path) {
  const source = read(path).replace(/<!--[\\s\\S]*?-->/g, '');
  return source.match(/<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
}

function attributes(tag) {
  const attrs = {};
  for (const [, name, double, single, bare] of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[name.toLowerCase()] = double ?? single ?? bare;
  }
  return attrs;
}

function resolve(from, raw) {
  const message = from + ' → ' + raw;
  assert.ok(raw.trim() && raw.trim() !== '#', message);
  assert.doesNotMatch(raw.trim(), /^[\\/]|\\|%2f|%5c/i, message);
  const url = new URL(raw, new URL(from, base));
  if (['mailto:', 'tel:'].includes(url.protocol)) return null;
  assert.equal(url.protocol, 'https:', message);
  assert.doesNotMatch(url.hostname, retired, message);
  if (url.origin !== base.origin) {
    assert.ok(external.has(url.host), message);
    return null;
  }
  const path = decodeURIComponent(url.pathname);
  assert.ok(path.startsWith(base.pathname), message);
  const local = path.slice(base.pathname.length) + (path.endsWith('/') ? 'index.html' : '');
  assert.ok(files.has(local), message);
  if (url.hash) {
    const id = decodeURIComponent(url.hash.slice(1));
    assert.ok(elements(local).some(tag => attributes(tag).id === id), message);
  }
  return local;
}

function links(page) {
  return elements(page).filter(tag => /^<a\b/i.test(tag)).map(tag => attributes(tag).href);
}

test('every local URL and fragment resolves inside ' + base.pathname, () => {
  assert.ok(pages.includes('index.html'));
  for (const page of pages) {
    for (const tag of elements(page)) {
      const attrs = attributes(tag);
      assert.doesNotMatch(tag, /^<base\b/i, page);
      for (const name of ['href', 'src', 'poster']) {
        if (name in attrs) resolve(page, attrs[name]);
      }
      if (attrs.property === 'og:image') resolve(page, attrs.content);
      if (attrs.srcset) {
        for (const item of attrs.srcset.split(',')) resolve(page, item.trim().split(/\s+/)[0]);
      }
      if (/^<img\b/i.test(tag)) {
        assert.ok(attrs.src && attrs.alt?.trim(), page + ' → ' + tag);
      }
    }
  }
});

const scripts = [...files].filter(path => path.endsWith('.js'));

test('public pages and assets avoid retired domains and unrelated exam branding', () => {
  for (const file of files) {
    if (!/\.(html|js|css|json|svg|txt)$/i.test(file)) continue;
    const source = read(file);
    assert.doesNotMatch(source, retired, file);
    assert.doesNotMatch(source, /\bJLPT\b/i, file);
    for (const [, url] of source.matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi)) {
      if (file === 'js/main.js' && url === './assets/moods/${mood.image || mood.slug}.png') continue; // checked below
      resolve(file, url);
    }
  }
});

test('demo scripts, module imports and the audio worklet are present', () => {
  const entries = { 'index.html': 'js/main.js', 'moods.html': 'js/gallery.js', 'science.html': 'js/science.js' };
  const reachable = new Set();
  for (const [page, entry] of Object.entries(entries)) {
    const modules = elements(page).filter(tag => /^<script\b/i.test(tag)).map(attributes);
    assert.ok(modules.some(script => script.type === 'module' && resolve(page, script.src) === entry), entry);
    reachable.add(entry);
  }
  for (const file of reachable) {
    const source = read(file);
    assert.ok(source.trim(), file);
    for (const [, specifier] of source.matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*|\bnew URL\(\s*)['"]([^'"]+)['"]/g)) {
      const target = resolve(file, specifier);
      assert.ok(target?.endsWith('.js'), specifier);
      reachable.add(target);
    }
  }
  assert.ok(reachable.has('js/audio/noise-processor.js'));
  assert.deepEqual(reachable, new Set(scripts));
});

test('the demo, gallery, science, press and journal link to privacy, support and the studio', () => {
  const publicPages = ['index.html', 'moods.html', 'science.html', 'press.html', 'blog/index.html',
    ...pages.filter(page => page.startsWith('blog/') && page !== 'blog/index.html')];
  for (const page of publicPages) {
    const hrefs = links(page);
    assert.ok(hrefs.includes('https://rippaxlabs.com/products/'), page);
    const locals = hrefs.map(href => resolve(page, href));
    for (const target of ['legal/privacy-policy.html', 'legal/support.html', 'moods.html']) {
      assert.ok(locals.includes(target), page + ' → ' + target);
    }
  }
});

test('all eleven shared presets have playable parameters and a matching image', async () => {
  const { moods } = await import('../js/moods.js');
  const { PatternList } = await import('../js/audio/patterns.js');
  const image = elements('js/gallery.js').find(tag => /^<img\b/i.test(tag));
  assert.ok(image, 'missing gallery image');
  const template = attributes(image);
  assert.equal(template.alt, '${mood.label}');
  assert.ok(read('js/main.js').includes('url(' + template.src + ')'), 'homepage and gallery image templates differ');
  assert.equal(moods.length, 11);
  assert.equal(new Set(moods.map(mood => mood.slug)).size, 11);
  for (const mood of moods) {
    assert.ok(mood.label.trim() && PatternList.some(pattern => pattern.mode === mood.mode), mood.slug);
    assert.ok(['pink', 'white', 'brown', 'custom'].includes(mood.color), mood.slug);
    assert.ok(mood.tilt >= -2 && mood.tilt <= 2 && mood.gain > 0 && mood.gain <= 1, mood.slug);
    const src = template.src.replace('${mood.image || mood.slug}', mood.image || mood.slug);
    const expected = mood.slug === 'mood-sleeping-cat' ? 'mood-cabin-fireplace' : mood.slug;
    assert.equal(src, './assets/moods/' + expected + '.png');
    resolve('moods.html', src);
  }
});
