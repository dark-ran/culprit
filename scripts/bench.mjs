// How often does Culprit find the line? Takes healthy open-source pages, plants one bad declaration in a random rule,
// and checks whether that exact declaration is named. Same seed, same result. Writes bench/results.json.
//   npm run bench            300 planted bugs
//   npm run bench -- 60 7    60 bugs, seed 7
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const WANT = +(process.argv[2] || 300), SEED = +(process.argv[3] || 1);
const root = fileURLToPath(new URL('..', import.meta.url));
// MIT-licensed templates by Start Bootstrap, fetched from npm at a fixed version. Not redistributed here.
const TEMPLATES = [
  ['startbootstrap-agency', '7.0.12'], ['startbootstrap-clean-blog', '6.0.9'], ['startbootstrap-creative', '7.0.7'],
  ['startbootstrap-freelancer', '7.0.7'], ['startbootstrap-grayscale', '7.0.6'], ['startbootstrap-landing-page', '6.0.6'],
  ['startbootstrap-new-age', '6.0.7'], ['startbootstrap-resume', '7.0.6'], ['startbootstrap-stylish-portfolio', '6.0.6'],
];

const pages = [];
for (const [name, version] of TEMPLATES) {
  const dir = `${root}.cache/${name}`;
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    try {
      const res = await fetch(`https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`);
      if (!res.ok) throw new Error(res.status);
      writeFileSync(`${dir}/p.tgz`, Buffer.from(await res.arrayBuffer()));
      execFileSync('tar', ['xzf', 'p.tgz', '--strip-components=1'], { cwd: dir });
    } catch (e) { console.error('skipped', name, String(e)); continue; }
  }
  const html = `${dir}/dist/index.html`, css = `${dir}/dist/css/styles.css`;
  if (existsSync(html) && existsSync(css)) pages.push({ name, html: readFileSync(html, 'utf8').replace(/<link[^>]+stylesheet[^>]*>/g, ''), css: readFileSync(css, 'utf8') });
}

const server = await serve(4182);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const rows = [];
const each = Math.ceil(WANT / pages.length / 2);
const queue = [...pages, ...pages].map((p, i) => [i, p]); // every page twice, with different seeds
await Promise.all(Array.from({ length: Math.max(1, Math.floor(cpus().length / 2)) }, async () => {
  const page = await browser.newPage();
  await page.route('**/bench.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><iframe id=f sandbox="allow-same-origin" style="width:390px;height:760px;border:0"></iframe>' }));
  for (let job; (job = queue.shift());) {
    const [i, p] = job;
    await page.goto('http://127.0.0.1:4182/bench.html');
    const got = await page.evaluate(plant, { p, each, seed: SEED * 1000 + i });
    rows.push(...got.map((r) => ({ ...r, job: i })));
    console.log(`${p.name.padEnd(34)} ${got.length} bugs, named first ${got.filter((r) => r.rank === 1).length}, in the list ${got.filter((r) => r.rank > 0).length}`);
  }
}));
rows.sort((a, b) => a.job - b.job);
await browser.close();
server.close();

const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sum = (rs) => ({ bugs: rs.length, first: rs.filter((r) => r.rank === 1).length, listed: rs.filter((r) => r.rank > 0).length, medianTests: median(rs.map((r) => r.tests)), medianMs: median(rs.map((r) => r.ms)), maxMs: Math.max(...rs.map((r) => r.ms)) });
const summary = { seed: SEED, pages: pages.length, declarations: pages.map((p) => [p.name, rows.find((r) => r.page === p.name)?.decls]), all: sum(rows), byType: Object.fromEntries([...Map.groupBy(rows, (r) => r.type)].map(([k, v]) => [k, sum(v)])) };
mkdirSync(`${root}bench`, { recursive: true });
writeFileSync(`${root}bench/results.json`, JSON.stringify({ summary, rows }, null, 1) + '\n');
console.log(JSON.stringify(summary.all), '\n' + JSON.stringify(summary.byType));
for (const r of rows.filter((x) => x.rank !== 1).slice(0, 15)) console.log(r.page, r.type, 'planted', r.planted, '| rank', r.rank, '| named', r.named, r.status);

async function plant({ p, each, seed }) {
  const { readPage, LivePage } = await import('/src/page.js');
  const { Search } = await import('/src/engine.js');
  const { detect, complaints } = await import('/src/symptoms.js');
  const { parseCss } = await import('/src/css.js');
  let s = seed;
  const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const frame = document.querySelector('#f');
  const PLANTS = {
    scroll: ['width: 820px', 'min-width: 640px', 'margin-right: -240px', 'padding-left: 460px', 'width: 130vw', 'margin-left: 300px', 'min-width: 110%', 'flex: 0 0 700px', 'letter-spacing: 60px', 'white-space: nowrap'],
    missing: ['opacity: 0', 'visibility: hidden', 'display: none', 'max-height: 0; overflow: hidden', 'position: absolute; left: -9999px', 'transform: scale(0)', 'clip-path: inset(100%)'],
    covered: ['transform: translateZ(0)', 'opacity: 0.99', 'filter: brightness(1)', 'will-change: transform', 'isolation: isolate', 'position: relative; z-index: 0'],
    sticky: ['overflow: hidden', 'overflow-x: hidden', 'overflow-y: auto', 'overflow-x: clip; overflow-y: hidden'],
  };
  const live = new LivePage(frame);
  const html = p.html.replace('</body>', '');
  await live.load(readPage(html, p.css));
  const cleanScroll = !detect(live.doc).some((d) => d.type === 'scroll');
  const every = [...live.doc.body.querySelectorAll('*')];
  const rules = [...Map.groupBy(live.sheets.at(0).decls, (d) => d.rule).values()].filter((r) => !r[0].at.length || /min-width|supports/.test(r[0].at.join()) === false).map((r) => {
    try { return { last: r.at(-1), els: [...live.doc.querySelectorAll(r[0].selector)].filter((e) => e.getBoundingClientRect().width).map((e) => every.indexOf(e)).filter((n) => n >= 0) }; } catch { return { els: [] }; }
  }).filter((r) => r.els.length && r.els.length < 12);
  const out = [];
  for (let tries = 0; out.length < each && tries < each * 25; tries++) {
    const type = pick(cleanScroll ? ['scroll', 'missing', 'sticky', 'covered'] : ['missing', 'sticky', 'covered']);
    const rule = pick(rules);
    const text = pick(PLANTS[type]);
    const path = pick(rule.els);
    const at = rule.last.end;
    const lead = p.css[at - 1] === ';' ? '' : ';';
    const css = p.css.slice(0, at) + `${lead} ${text};` + p.css.slice(at);
    const bug = new LivePage(frame);
    await bug.load(readPage(html, css));
    const h = bug.doc.body.querySelectorAll('*')[path];
    let symptom;
    if (type === 'scroll') symptom = detect(bug.doc).find((d) => d.type === 'scroll');
    else if (type === 'covered') {
      // A drop-down inside the element, and a positioned box after it. Fine until something on the way up starts a stacking context.
      if (/^(img|input|br|hr|svg|path)$/.test(h.localName)) continue;
      const menu = bug.doc.createElement('ul'), next = bug.doc.createElement('section');
      menu.setAttribute('style', 'position:absolute;z-index:9999;width:180px;height:120px;margin:0;background:#fff');
      menu.innerHTML = '<li>One</li><li>Two</li>';
      next.setAttribute('style', 'position:relative;z-index:1;height:300px;background:#ddd');
      h.append(menu);
      h.after(next);
      symptom = complaints(menu).find((c) => c.type === type);
    }
    else {
      const inside = [...h.querySelectorAll('h1,h2,h3,p,a,button,img')];
      const el = inside.length ? pick(inside) : h;
      if (type === 'sticky') {
        if (!inside.length) continue;
        el.setAttribute('style', 'position:sticky;top:0');
        bug.doc.body.style.minHeight = '4000px'; h.style.minHeight = '1500px';
      }
      symptom = complaints(el).find((c) => c.type === type);
    }
    if (symptom && (type !== 'scroll' || symptom.el)) {
      // It only counts as planted if the page is healthy without the planted text.
      const planted = parseCss(` x{${text}}`);
      const mine = bug.decls.filter((d) => d.start >= at && d.start < at + text.length + 2);
      const search = new Search(bug, symptom);
      if (!(await search.test(new Set(mine))).broken) {
        const t = performance.now();
        const r = await search.run();
        const ms = Math.round(performance.now() - t);
        const rank = r.answers ? 1 + r.answers.findIndex((a) => a.set.some((d) => mine.includes(d))) : 0;
        const a = r.answers?.[0];
        out.push({ page: p.name, type, decls: bug.decls.length, planted: `${rule.last.selector.slice(0, 60)} { ${planted.map((d) => d.prop + ': ' + d.value).join('; ')} }`, rank, named: a ? a.set.map((d) => `${d.selector.slice(0, 50)} { ${d.prop}: ${d.value} }`).join(' + ') : null, answers: r.answers?.length || 0, tests: r.tests, ms, status: r.status });
      }
    }
  }
  return out;
}
