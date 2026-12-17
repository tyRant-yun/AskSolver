// Run from the product root. No dependencies, network, or solver required.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

const base = 'https://tyrant-yun.github.io/poker_coach/';
const repo = 'https://github.com/tyRant-yun/poker_coach';
const release = repo + '/releases';
const version = 'v0.1.0-preview.4';
const zip = release + '/download/' + version + '/Riverline-Windows-x64-GPU-Beta.zip';
const notes = release + '/tag/' + version;
const read = path => readFileSync(join('site', path), 'utf8');

// Reject unexpected files or symlinks before uploading a public Pages artifact.
const allowed = new Set([
  '.nojekyll', 'index.html', 'en/index.html', 'site.css', 'site.js', 'robots.txt',
  'sitemap.xml', 'windows-installation.md', 'quick-start.md', 'examples/river-ranges.txt',
  'media/aces.svg', 'media/riverline.svg', 'media/guided-river.png',
  'media/hu-workbench-preview-2.png', 'media/river-workbench-preview3.png',
  'media/riverline-product-tour.mp4', 'media/riverline-product-tour.webp',
  'media/riverline-product-tour.en.vtt', 'media/riverline-product-tour.zh.vtt',
]);
assert(lstatSync('site').isDirectory());
function checkDirectory(dir) {
  for (const item of readdirSync(join('site', dir), { withFileTypes: true })) {
    const path = dir + item.name;
    if (item.isDirectory()) checkDirectory(path + '/');
    else assert(item.isFile() && allowed.has(path), 'Unexpected public file: ' + path);
  }
}
checkDirectory('');
for (const path of allowed) assert(lstatSync(join('site', path)).isFile(), path);

for (const language of ['', 'en/']) {
  const path = language + 'index.html';
  const page = read(path);
  assert(!page.includes('riverline-releases/releases/download/'), path + ' links to an archived binary');
  assert.equal(page.split(zip).length - 1, 2, path + ' must link both CTAs to the exact asset');
  for (const warning of ['GPU Beta', 'NVIDIA', 'CPython', 'FP32']) assert(page.includes(warning), path + ' missing ' + warning);
  for (const target of [
    'rel="canonical" href="' + base + language + '"', zip, notes,
    repo + '/blob/main/site/quick-start.md', repo + '/blob/main/site/windows-installation.md',
    repo + '/issues/new?template=bug.yml', repo + '/issues/new?template=collaboration.yml',
    'riverline-product-tour.mp4', 'riverline-product-tour.en.vtt', 'riverline-product-tour.zh.vtt',
  ]) assert(page.includes(target), path + ' missing ' + target);
  for (const [, ref] of page.matchAll(/(?:href|src|poster)="([^"]+)"/g)) {
    const url = new URL(ref, base + path);
    if (url.origin !== new URL(base).origin) {
      if (ref.includes('riverline-releases')) assert([zip, notes].includes(ref), ref);
      continue;
    }
    assert(url.href.startsWith(base), ref);
    const asset = url.href.slice(base.length).split('#')[0];
    assert(allowed.has(asset.endsWith('/') || !asset ? asset + 'index.html' : asset), ref);
    if (ref.startsWith('#')) assert(page.includes('id="' + ref.slice(1) + '"'), ref);
  }
  assert(read('sitemap.xml').includes('<loc>' + base + language + '</loc>'));
}
assert(read('robots.txt').includes(base + 'sitemap.xml'));
assert(read('windows-installation.md').includes(zip));
for (const id of ['bug', 'collaboration']) {
  assert(lstatSync('.github/ISSUE_TEMPLATE/' + id + '.yml').isFile());
}
console.log('Release site: bilingual pages, local assets, Preview 4 GPU Beta links and feedback forms verified locally (no remote availability implied).');
