// Drives the real page in Chrome, the way a person would. `npm run test:browser`, or with a deployed copy: BASE=https://… npm run test:browser
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
import { grab } from '../src/grab.js';

const local = process.env.BASE ? null : await serve(4184);
const BASE = (process.env.BASE || 'http://127.0.0.1:4184/').replace(/\/?$/, '/');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const shots = process.env.SHOTS;

const BROKEN = '<!doctype html><html><head><title>t</title><link rel="stylesheet" href="site.css"></head><body><div class="wrap"><form class="card"><input value="secret-typed"><b>Hello</b></form></div><script>document.querySelector("b").textContent="Made by script"</script></body></html>';
const CSS = 'body { margin: 0; }\n.wrap { padding: 10px; }\n.card { color: teal;\n  min-width: 1700px; }\n';
const site = createServer((q, r) => { const css = q.url.endsWith('.css'); r.setHeader('content-type', css ? 'text/css' : 'text/html'); setTimeout(() => r.end(css ? CSS : BROKEN), css && q.headers['sec-fetch-dest'] === 'empty' ? 1500 : 0); }) /* slow for the bookmark: the new tab is ready first */.listen(4185);

const checks = {};
const text = (p) => p.innerText('#verdict');
const find = async (p) => { await p.click('#go'); await p.waitForFunction(() => /Found it|isn’t to blame|stopped/.test(document.querySelector('#verdict h2')?.textContent), null, { timeout: 15000 }); return text(p); };
const start = async (p, id = '') => { await p.goto(`${BASE}#${id}`); await p.waitForSelector('#go', { timeout: 8000 }); };

const ANSWERS = { scroll: 'min-width: 460px;', sticky: 'overflow-x: hidden;', covered: 'transform: translateZ(0);', twice: 'width: 560px;' };
for (const [id, want] of Object.entries(ANSWERS)) checks[`sample ${id}`] = async (p) => {
  await start(p, id);
  assert.match(await find(p), /Found it/);
  assert.equal(await p.locator('.guilty code').first().innerText(), want);
  assert.equal(await p.locator('.guilty').count(), id === 'twice' ? 2 : 1);
  // The switch really breaks and repairs the page.
  assert.ok(await p.locator('.proof.ok').count());
  await p.click('.switch');
  assert.ok(await p.locator('.proof.bad').count());
  if (id === 'scroll') assert.ok(await p.evaluate(() => { const d = document.querySelector('#frame').contentDocument.documentElement; return d.scrollWidth > d.clientWidth; }));
  await p.click('.switch');
  assert.ok(await p.locator('.proof.ok').count());
  await p.getByText('Make a minimal example').click();
  await p.waitForSelector('.repro', { timeout: 15000 });
  assert.ok((await p.innerText('.repro')).includes('/* the culprit */'));
  await p.getByText('Keep the fix and look again').click();
  assert.match(await text(p), /Fixed\. Nothing else/);
};
checks['sample markup'] = async (p) => {
  await start(p, 'markup');
  assert.match(await find(p), /isn’t to blame[\s\S]*overflow-wrap: anywhere/);
  await p.getByText('Keep the fix and look again').click();
  assert.match(await text(p), /Fixed/);
};
checks['switching pages in the middle of a search'] = async (p) => {
  await start(p, 'covered');
  await p.click('#go');
  await p.waitForTimeout(150);
  await p.click('[data-id="twice"]');
  await p.waitForSelector('#go');
  assert.match(await text(p), /scrolls sideways/);
  assert.match(await find(p), /takes 2 lines/);
};
checks['other screen widths'] = async (p) => {
  await start(p, 'scroll');
  await p.click('[data-w="1280"]');
  assert.match(await text(p), /Nothing is obviously broken/);
  await p.click('[data-w="390"]');
  assert.match(await find(p), /Found it/);
};
checks['pasting a page'] = async (p) => {
  await start(p);
  await p.click('#open-own');
  await p.click('#own-go');
  assert.match(await p.innerText('#own-error'), /Paste some HTML/);
  await p.fill('#own-html', '<div class="a"><p>Hi</p></div><script>parent.HACKED=1</script><img src=x onerror="parent.HACKED=1">');
  await p.fill('#own-css', '.a{padding:4px}\n.a p{width:900px}');
  await p.click('#own-go');
  await p.waitForFunction(() => document.querySelector('#source-count').textContent.startsWith('2'));
  await p.waitForSelector('#go');
  assert.match(await find(p), /width: 900px/);
  assert.equal(await p.evaluate(() => window.HACKED), undefined);
};
checks['pointing at something'] = async (p) => {
  await start(p);
  await p.click('#open-own');
  await p.fill('#own-html', '<div class="wrap"><p class="wide">Too wide for its box</p></div><p class="ghost">Where am I</p>');
  await p.fill('#own-css', '.wrap{width:200px;background:#eee}\n.wide{margin:0;width:300px;height:80px;background:#fc0}\n.ghost{opacity:0}');
  await p.click('#own-go');
  await p.waitForSelector('select');
  await p.click('#point');
  const g = await p.locator('#glass').boundingBox();
  await p.mouse.click(g.x + 40, g.y + 40);
  assert.match(await text(p), /p\.wide sticks out/);
  assert.match(await find(p), /width: 300px/);
  await p.getByText('Keep the fix and look again').click();
  await p.selectOption('select', '0');
  assert.match(await find(p), /opacity: 0/);
};
checks['dropping files'] = async (p) => {
  await start(p);
  await p.evaluate(([html, css]) => { const d = new DataTransfer(); d.items.add(new File([css], 'site.css')); d.items.add(new File([html], 'index.html')); dispatchEvent(new DragEvent('drop', { dataTransfer: d, cancelable: true })); }, [BROKEN, CSS]);
  await p.waitForFunction(() => document.querySelector('#source-name').textContent === 'site.css');
  await p.waitForSelector('#go');
  assert.match(await find(p), /min-width: 1700px/);
};
checks['the bookmark, from another site'] = async (p) => {
  await p.goto('http://127.0.0.1:4185/');
  const [tab] = await Promise.all([p.context().waitForEvent('page'), p.evaluate(`(${grab})(${JSON.stringify(BASE)})`)]);
  await tab.waitForSelector('#go', { timeout: 10000 });
  assert.ok(!(await tab.evaluate(() => document.querySelector('#frame').contentDocument.documentElement.outerHTML)).includes('secret-typed'));
  assert.match(await find(tab), /min-width: 1700px;[\s\S]*line 4/);
};
checks['keyboard only'] = async (p) => {
  await start(p, 'sticky');
  await p.focus('#go');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.switch', { timeout: 15000 });
  await p.focus('.switch');
  await p.keyboard.press('Space');
  assert.equal(await p.getAttribute('.switch', 'aria-checked'), 'true');
};
for (const [w, hgt] of [[320, 568], [360, 640], [390, 664], [768, 1024], [1024, 700], [1360, 860]]) checks[`layout ${w}×${hgt}`] = async (p) => {
  await p.setViewportSize({ width: w, height: hgt });
  const tidy = async (step) => {
    const bad = await p.evaluate(() => {
      const out = [], root = document.documentElement;
      if (root.scrollWidth > root.clientWidth) out.push(`page ${root.scrollWidth}`);
      for (const e of document.querySelectorAll('.verdict *, .own *, .top *, .view__bar *, .source__bar *')) {
        const r = e.getBoundingClientRect();
        if (!r.width || e.closest('pre')) continue;
        if (r.right > root.clientWidth + 1 || r.left < -1) out.push(`${e.className || e.localName} ${Math.round(r.left)}–${Math.round(r.right)}`);
        if (innerWidth <= 900 && /^(BUTTON|SELECT|SUMMARY)$/.test(e.tagName) && !e.closest('.where') && r.height < 28) out.push(`small target ${e.textContent}`);
      }
      return out;
    });
    assert.deepEqual(bad, [], step);
    if (shots) await p.screenshot({ path: `${shots}/${w}-${step}.png`, fullPage: w <= 900 && step !== 'start' });
  };
  await start(p);
  assert.equal(await p.evaluate(() => scrollY), 0, 'the page moved by itself');
  const go = await p.locator('#go').boundingBox();
  assert.ok(go.y + go.height <= hgt, `the button is below the first screen: ${Math.round(go.y + go.height)}`);
  await tidy('start');
  await find(p);
  // The guilty line is really drawn inside the code panel, not just marked somewhere.
  await p.waitForFunction(() => { const r = document.querySelector('.row.hit').getBoundingClientRect(), c = document.querySelector('#code').getBoundingClientRect(); return r.top >= c.top && r.bottom <= c.bottom; }, null, { timeout: 2000 });
  await tidy('found');
  await p.click('[data-id="covered"]');
  await p.waitForSelector('#go');
  await find(p);
  await p.getByText('Make a minimal example').click();
  await p.waitForSelector('.repro');
  await tidy('covered');
  await p.click('#open-own');
  await tidy('own');
};

const only = process.argv[2];
let failed = 0;
const queue = Object.entries(checks).filter(([n]) => !only || n.includes(only));
const total = queue.length;
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let job; (job = queue.shift());) {
    const [name, run] = job;
    const context = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    const errors = [];
    context.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); });
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    try { await run(p); assert.deepEqual(errors, []); console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 12).join('\n     ')}`); }
    await context.close();
  }
}));
await browser.close();
local?.close();
site.close();
console.log(`${total - failed} of ${total} passed`);
process.exit(failed ? 1 : 0);
