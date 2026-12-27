// Drives the real page in Chrome, the way a person would. `npm run test:browser`, or with a deployed copy: BASE=https://… npm run test:browser
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const local = process.env.BASE ? null : await serve(4184);
const BASE = (process.env.BASE || 'http://127.0.0.1:4184/').replace(/\/?$/, '/');
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const shots = process.env.SHOTS;

const BROKEN = '<!doctype html><html><head><title>t</title><link rel="stylesheet" href="site.css"></head><body><div class="wrap"><form class="card"><input value="secret-typed"><b>Hello</b></form></div><script>document.querySelector("b").textContent="Made by script"</script></body></html>';
const CSS = 'body { margin: 0; }\n.wrap { padding: 10px; }\n.card { color: teal;\n  min-width: 1700px; }\n';
const site = createServer((q, r) => { const css = q.url.endsWith('.css'); r.setHeader('content-type', css ? 'text/css' : 'text/html'); setTimeout(() => r.end(css ? CSS : BROKEN), css && q.headers['sec-fetch-dest'] === 'empty' ? 1500 : 0); }) /* slow for the bookmark: the new tab is ready first */.listen(4185);

// Clicks the real bookmark: the link from the page, as a link, on another site.
const first = await browser.newPage();
await first.goto(BASE);
const bookmark = await first.getAttribute('#bookmark', 'href');
await first.close();
const press = (p) => p.evaluate((h) => { const a = document.createElement('a'); a.href = h; document.body.append(a); a.click(); a.remove(); }, bookmark);
const checks = {};
const text = (p) => p.innerText('#verdict');
const find = async (p) => { await p.click('#go'); await p.waitForFunction(() => /Found it|No line is|Out of time|stopped/.test(document.querySelector('#verdict h2')?.textContent), null, { timeout: 15000 }); return text(p); };
const start = async (p, id = '') => { await p.goto(`${BASE}#${id}`); await p.waitForSelector('#go', { timeout: 8000 }); };

const ANSWERS = { scroll: 'min-width: 460px;', sticky: 'overflow-x: hidden;', covered: 'transform: translateZ(0);', twice: 'width: 560px;', ghost: 'white-space: nowrap;' };
for (const [id, want] of Object.entries(ANSWERS)) checks[`sample ${id}`] = async (p) => {
  await start(p, id);
  assert.match(await find(p), /Found it/);
  assert.equal(await p.locator('.guilty code').first().innerText(), want);
  assert.equal(await p.locator('.guilty').count(), id === 'twice' ? 2 : 1);
  // Shown broken for a moment, then repaired. After that the switch does it.
  await p.waitForSelector('.proof.ok');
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
  assert.match(await find(p), /No line is to blame[\s\S]*overflow-wrap: anywhere/);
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
  assert.match(await find(p), /Both lines have to go/);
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
  await p.waitForFunction(() => document.querySelector('#source-count').textContent.startsWith('2 '));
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
  const [tab] = await Promise.all([p.context().waitForEvent('page'), press(p)]);
  await tab.waitForSelector('#go', { timeout: 10000 });
  assert.ok(!(await tab.evaluate(() => document.querySelector('#frame').contentDocument.documentElement.outerHTML)).includes('secret-typed'));
  assert.match(await find(tab), /min-width: 1700px;[\s\S]*line 4/);
};
checks['the bookmark keeps the window size'] = async (p) => {
  await p.setViewportSize({ width: 1100, height: 700 });
  await p.goto('http://127.0.0.1:4185/');
  const [tab] = await Promise.all([p.context().waitForEvent('page'), press(p)]);
  await tab.waitForSelector('#go');
  assert.equal(await tab.locator('#widths [aria-pressed="true"]').innerText(), '1100px');
};
checks['a skip link is not reported as covered'] = async (p) => {
  await start(p);
  await p.click('#open-own');
  await p.fill('#own-html', '<a class="skip" href="#m">Skip to content</a><div class="bar">Bar</div>');
  await p.fill('#own-css', '.skip{position:absolute;top:0;left:0;z-index:2;clip:rect(1px,1px,1px,1px);clip-path:inset(50%)}\n.bar{position:absolute;top:0;left:0;width:300px;height:60px;z-index:1;background:#eee}');
  await p.click('#own-go');
  await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent));
};
checks['the found line does not hide the next one'] = async (p) => {
  await start(p);
  await find(p);
  const [hit, next] = await p.evaluate(() => { const r = document.querySelector('.row.hit'); return [r.getBoundingClientRect().bottom, r.nextElementSibling.getBoundingClientRect().top]; });
  assert.ok(next >= hit - 1, `${next} < ${hit}`);
};
checks['a z-index without a position'] = async (p) => {
  await start(p);
  await p.click('#open-own');
  await p.fill('#own-html', '<!doctype html><div class="menu">Menu</div><div class="bar">Bar</div>');
  await p.fill('#own-css', '.menu{height:100px;z-index:100;background:#fc0}\n.bar{height:100px;margin-top:-100px;position:relative;background:#eee}');
  await p.click('#own-go');
  await p.waitForFunction(() => /div\.menu is hidden/.test(document.querySelector('#verdict').textContent));
  await p.click('#go');
  await p.waitForFunction(() => /A line is missing/.test(document.querySelector('#verdict').textContent));
  assert.match(await text(p), /z-index 100[\s\S]*position: relative;/);
};
checks['the copied fix is the fix on screen'] = async (p) => {
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(p, 'scroll');
  await find(p);
  await p.getByText('Copy fix').click();
  const copied = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^\/\* \.signup__field, line 178 of style\.css\. Replaces min-width: 460px; \*\/\nmin-width: min\(460px, 100%\);$/);
};
const own = async (p, html, css) => { await start(p); await p.click('#open-own'); await p.fill('#own-html', `<!doctype html>${html}`); await p.fill('#own-css', css); await p.click('#own-go'); await p.waitForFunction(() => !document.querySelector('#own').open && !/Loading your page/.test(document.querySelector('.verdict').textContent)); };
checks['a fix never unsticks a sticky header'] = async (p) => {
  await own(p, '<header><ul class="menu"><li>One<li>Two</ul></header><div class="bar">Bar</div>', 'body{margin:0}header{position:sticky;top:0;height:40px;z-index:1}\n.menu{position:absolute;top:0;margin:0;width:200px;height:200px;z-index:99;background:#fc0}\n.bar{position:relative;z-index:2;height:1500px;background:#ddd}');
  await p.waitForFunction(() => /ul\.menu is hidden/.test(document.querySelector('#verdict').textContent));
  const said = await find(p);
  assert.doesNotMatch(said, /header \{ position: relative/);
};
checks['picking with the keyboard'] = async (p) => {
  await start(p);
  await p.focus('#point');
  await p.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowDown');
  assert.match(await p.innerText('#verdict h2'), /\?$/);
  await p.keyboard.press('Escape');
  assert.equal(await p.getAttribute('#point', 'aria-pressed'), 'false');
  assert.doesNotMatch(await p.innerText('#verdict h2'), /\?$/);
  await p.keyboard.press('Enter');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  assert.equal(await p.getAttribute('#point', 'aria-pressed'), 'false');
};
checks['the right pseudo-element is named'] = async (p) => {
  await own(p, '<p class="t">Hi</p>', '.t{position:relative}.t::before{content:"";position:absolute;width:9px;height:9px}\n.t::after{content:"";position:absolute;left:0;width:700px;height:9px;opacity:0}');
  await p.waitForFunction(() => /::after of p\.t/.test(document.querySelector('#verdict').textContent));
  assert.match(await find(p), /width: 700px/);
};
// Copies the minimal example and opens it as a page of its own, with and without the line marked as the culprit.
const example = async (p) => {
  await p.getByText('Make a minimal example').click();
  await p.waitForSelector('.repro', { timeout: 30000 });
  const html = await p.locator('.repro').textContent();
  const q = await p.context().newPage();
  await q.setViewportSize({ width: 390, height: 780 });
  const see = async (h, fn) => { await q.setContent(h); return q.evaluate(fn); };
  return { html, see, fixed: html.replace(/^.*\/\* the culprit \*\/$/gm, '') };
};
checks['minimal example: the menu comes to the front in place'] = async (p) => {
  await start(p, 'covered');
  await find(p);
  const { html, see, fixed } = await example(p);
  const top = () => { const m = document.querySelector('ul'), r = m.getBoundingClientRect(); const e = document.elementFromPoint(r.left + 30, r.top + r.height / 2); return { front: !!e && m.contains(e), y: r.top }; };
  const a = await see(html, top), b = await see(fixed, top);
  assert.match(html, /z-index: 9999/);
  assert.equal(a.front, false);
  assert.equal(b.front, true);
  assert.ok(Math.abs(a.y - b.y) < 3 && b.y < 400, JSON.stringify([a, b]));
};
const wide = () => document.documentElement.scrollWidth > innerWidth;
checks['minimal example: every sample loses the bug with the line'] = async (p) => {
  for (const id of ['scroll', 'sticky', 'twice', 'ghost']) {
    await p.goto('about:blank');
    await start(p, id);
    await find(p);
    const { html, see, fixed } = await example(p);
    if (id === 'sticky') { assert.match(html, /the culprit/); continue; }
    assert.equal(await see(html, wide), true, id);
    assert.equal(await see(fixed, wide), false, id);
  }
};
checks['minimal example: style in the body, scripts in strings'] = async (p) => {
  await own(p, '<div class="a">wide</div><style>.a{width:700px}</style>', '.a::after { content: "</style><script>document.title=1</script>" }');
  await find(p);
  const { html, see, fixed } = await example(p);
  assert.equal(html.match(/width: ?700px/g).length, 1);
  assert.equal(await see(fixed, wide), false);
  assert.equal(await see(html, () => document.title), '');
};
checks['minimal example: after keeping a fix in a style attribute'] = async (p) => {
  await own(p, '<div style="width: 900px">inline wide</div><div class="b">second wide</div>', '.b { width: 800px; }');
  assert.match(await find(p), /style attribute/);
  await p.getByText('Keep the fix and look again').click();
  assert.match(await find(p), /800px/);
  const { see, fixed, html } = await example(p);
  assert.equal(await see(html, wide), true);
  assert.equal(await see(fixed, wide), false);
};
checks['minimal example: nothing else sticks out once the line is gone'] = async (p) => {
  await own(p, '<div class="r"><div class="a">A</div><div class="c"><pre>const aVeryLongVariableName = anotherVeryLongFunctionName(withArguments, andMoreArguments, more);</pre></div></div>', 'body{margin:0}\n.r{display:flex}\n.a{width:50px}\n.c{flex:1}\npre{overflow:auto}');
  await find(p);
  const { html, see, fixed } = await example(p);
  assert.equal(await see(html, wide), true);
  assert.equal(await see(fixed, wide), false);
};
checks['sticky without top, or without room, is not called fine'] = async (p) => {
  for (const [html, css, says] of [
    ['<div><header class="h">Head</header><div class="long">x</div></div>', 'body{margin:0}\n.h{position:sticky}\n.long{height:2000px}', /no top value[\s\S]*top: 0/],
    ['<div class="w"><header class="h">Head</header></div><div class="long">x</div>', '.h{position:sticky;top:0}\n.long{height:2000px}', /no room left/],
    ['<div class="l"><aside class="h">side</aside><main class="long">main</main></div>', '.l{display:flex}\n.h{position:sticky;top:0;width:80px}\n.long{height:2000px}', /display: flex|align-self/]]) {
    await p.goto('about:blank');
    await own(p, html, css);
    await p.locator('#verdict button', { hasText: 'stick?' }).click();
    assert.match(await find(p), says);
  }
};
checks['one line, two declarations: only the guilty one is struck'] = async (p) => {
  await own(p, '<div class="a">x</div>', '.a{width:900px;background:red}');
  await find(p);
  await p.waitForSelector('.proof.ok');
  assert.match(await p.locator('.row.off b').innerText(), /^width:900px;?$/);
  assert.equal(await p.locator('.row.off > code').evaluate((e) => getComputedStyle(e).textDecorationLine), 'none');
};
checks['hidden javascript: links are removed'] = async (p) => {
  await own(p, '<a class="a" href="java&#9;script:alert(1)">x</a>', '.a[href]{display:block;width:900px}');
  await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent));
  assert.equal(await p.evaluate(() => /script:/.test(document.querySelector('#frame').contentDocument.body.innerHTML)), false);
};
checks['several lines that each do the damage'] = async (p) => {
  const drop = (html, n) => { let i = 0; return html.replace(/^.*\/\* the culprit \*\/$/gm, (l) => (i++ === n ? '' : l)); };
  for (const [names, says] of [['ab', /Both lines have to go/], ['abcd', /All 4 lines have to go/]]) {
    await p.goto('about:blank');
    await own(p, [...names].map((n) => `<div class="${n}">box ${n}</div>`).join(''), [...names].map((n) => `.${n} { width: 500px; }`).join('\n'));
    assert.match(await find(p), says);
    const { html, see, fixed } = await example(p);
    assert.equal(await see(html, wide), true);
    assert.equal(await see(fixed, wide), false);
    for (let i = 0; i < names.length; i++) assert.equal(await see(drop(html, i), wide), true); // none is there for show
  }
};
checks['minimal example: a covered box keeps what makes it visible'] = async (p) => {
  await own(p, '<header class="top"><div class="drop">Dropdown menu item</div></header><section class="banner">Banner</section>', 'body{margin:0}\n.top{position:relative;height:50px;transform:translateZ(0)}\n.drop{position:absolute;top:20px;z-index:9999;background:white;height:80px;width:200px}\n.banner{position:relative;height:150px;background:navy}');
  await find(p);
  const { html, fixed } = await example(p);
  assert.match(html, /Dropdown menu item/);
  assert.match(html, /background: ?white/);
  const q = await p.context().newPage(), shot = async (h) => { await q.setContent(h); return (await q.screenshot()).toString('base64'); };
  assert.notEqual(await shot(html), await shot(fixed));
};
checks['a link to the stylesheet that was pasted'] = async (p) => {
  await own(p, '<html><head><link rel="stylesheet" href="style.css"></head><body><div class="hero">Hi</div></body></html>', '.hero { width: 600px; }');
  assert.doesNotMatch(await find(p), /Could not read/);
};
const pick = async (p, sel, from = 0) => { // click an element of the page under test, through the glass
  await p.waitForFunction((q) => document.querySelector('#frame').contentDocument?.querySelector(q), sel);
  await p.waitForTimeout(150);
  await p.click('#point');
  const at = await p.evaluate((q) => { const f = document.querySelector('#frame').contentDocument, r = f.querySelector(q[0]).getBoundingClientRect(), g = document.querySelector('#glass').getBoundingClientRect(), k = g.width / f.defaultView.innerWidth; return [g.x + (r.x + q[1] + Math.min(r.width, 60) / 2) * k, g.y + (r.y + r.height / 2) * k]; }, [sel, from]);
  await p.mouse.click(...at);
  return text(p);
};
checks['sticky things that work are left alone'] = async (p) => {
  for (const [html, css, sel] of [
    ['<header class="top">Head</header><p>short page</p>', '.top{position:sticky;top:0;background:#ccc}', '.top'],
    [`<footer class="bar">Buy now</footer>${'<p>para</p>'.repeat(40)}`, '.bar{position:sticky;bottom:0;background:gold}', '.bar'],
    ['<div class="scroller"><table><tr><th class="name">Name</th><td class="w">data</td></tr></table></div>', '.scroller{overflow-x:auto}.name{position:sticky;left:0;background:white}.w{min-width:900px}', '.name'],
    [`<div class="s"><b class="in">In</b>${'<p>para</p>'.repeat(40)}</div>`, '.s{height:200px;overflow:auto}.in{position:sticky;top:0;display:block}', '.in']]) {
    await p.goto('about:blank');
    await own(p, html, css);
    const said = await pick(p, sel);
    assert.match(said, /measures fine/, sel + said);
  }
};
checks['things that are gone can be found in the list'] = async (p) => {
  for (const [html, css, want] of [
    ['<div class="card"><div class="price">$19 per month</div></div>', '.price{height:0;overflow:hidden}', /height: 0|overflow: hidden/],
    ['<div class="bar"><button class="buy">Buy</button><div class="big">content</div></div>', '.bar{display:flex;width:300px}.buy{width:0;padding:0;border:0;overflow:hidden}.big{width:300px}', /width: 0|overflow: hidden/],
    ['<h1>t</h1><div class="note">Important note for you</div>', '.note{display:none}', /display: none/]]) {
    await p.goto('about:blank');
    await own(p, html, css);
    await p.selectOption('#verdict select', { index: 1 });
    assert.match(await find(p), want);
  }
};
checks['pasted css goes where its link was'] = async (p) => {
  await own(p, '<html><head><link rel="stylesheet" href="style.css"><style>.box { width: auto; }</style></head><body><div class="box">hi</div></body></html>', '.box { width: 900px; }');
  await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent));
};
checks['a picture that did not load is mentioned'] = async (p) => {
  await own(p, '<h1>My photos</h1><img src="no-such-photo.jpg" alt="photo">', 'h1{color:teal}');
  assert.match(await text(p), /1 image did not load/);
  await p.goto('about:blank');
  await own(p, '<h1>Dot</h1><img alt="dot" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">', 'h1{color:teal}');
  assert.doesNotMatch(await text(p), /did not load/);
};
checks['a slightly covered element is not called uncovered'] = async (p) => {
  await own(p, '<aside class="side">Side menu</aside><main><p class="t">Our shop opens every day at nine in the morning and closes late in the evening, come and visit us.</p></main>', 'body{margin:0;font:18px sans-serif}.side{position:absolute;top:0;left:0;width:60px;height:300px;background:#333;color:#fff}.t{margin:0}');
  assert.match(await pick(p, '.t', 100), /partly covered.*20% of it is under aside\.side/s);
};
checks['covered by a ::before or ::after'] = async (p) => {
  const hero = '<div class="hero"><h1 class="t">Summer sale</h1><a class="btn">Shop now</a></div>', base = '.hero{position:relative;padding:20px}';
  await own(p, hero, base + '.hero::before{content:"";position:absolute;inset:0;background:#335}');
  assert.match(await pick(p, '.t'), /hidden behind[^]*under div\.hero::before/);
  assert.match(await find(p), /::before/);
  assert.match(await text(p), /positioned/);
  if (process.env.SHOW) await p.screenshot({ path: process.env.SHOW });
  const { html, fixed } = await example(p);
  assert.match(html, /::before/);
  assert.notEqual(html, fixed);
  for (const css of ['.hero::before{content:"";position:absolute;inset:0;background:#335;z-index:-1}', '.hero::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.4)}', '.hero::before{content:"";position:absolute;inset:0;background:#335}.t{position:relative}']) {
    await p.goto('about:blank');
    await own(p, hero, base + css);
    assert.match(await pick(p, '.t'), /measures fine/, css);
  }
  await p.goto('about:blank');
  await own(p, hero, base + '.t{position:relative;z-index:1}.hero::after{content:"";position:absolute;inset:0;background:#335;z-index:2}');
  assert.match(await text(p), /Nothing is obviously broken/);
};
checks['css dropped first, html second'] = async (p) => {
  await start(p);
  const drop = (name, body) => p.evaluate(([n, b]) => { const d = new DataTransfer(); d.items.add(new File([b], n)); dispatchEvent(new DragEvent('drop', { dataTransfer: d, cancelable: true })); }, [name, body]);
  await drop('a.css', '.c{width:900px}');
  await p.waitForSelector('#own[open]');
  await drop('a.html', '<!doctype html><div class="c">x</div>');
  await p.waitForFunction(() => /900|908/.test(document.querySelector('#verdict').textContent));
};
checks['bookmark: the css as written, and what it imports'] = async (p) => {
  const pages = { '/': '<!doctype html><head><base href="/assets/"><link rel="stylesheet" href="main.css"><style>:root{--pad:40px}\n.box{width:100%;padding:var(--pad);padding-top:0}</style></head><body style="margin:0"><div class="box">hello</div><div class="hero">h</div></body>', '/assets/main.css': '@import "more.css";\nbody{margin:0}', '/assets/more.css': '.hero{width:700px}' };
  const s = createServer((q, r) => { r.setHeader('content-type', q.url.endsWith('.css') ? 'text/css' : 'text/html'); r.end(pages[q.url] || ''); });
  await new Promise((r) => s.listen(0, r));
  try {
    await p.setViewportSize({ width: 390, height: 780 });
    await p.goto(`http://localhost:${s.address().port}/`);
    const [q] = await Promise.all([p.waitForEvent('popup'), press(p)]);
    await q.setViewportSize({ width: 1280, height: 800 });
    await q.waitForSelector('#go', { timeout: 15000 });
    const code = await q.textContent('#code');
    assert.match(code, /padding:var\(--pad\);padding-top:0/);
    assert.match(code, /\.hero\{width:700px\}/);
    assert.match(await text(q), /700px wide/);
    assert.doesNotMatch(await text(q), /Could not read/);
    await q.close();
  } finally { s.close(); }
};
checks['the reason fits the case'] = async (p) => {
  for (const [html, css, want, not] of [
    ['<div class="box">Hello</div>', 'body{margin:0}.box{width:100%;padding:20px}', /100% is all the room|padding/i, /no matter how narrow/],
    ['<div class="box">Hello</div>', 'body{margin:0}.box{width:calc(100% + 40px)}', /works out wider/, /no matter how narrow|max-width: calc/]]) {
    await p.goto('about:blank');
    await own(p, html, css);
    const said = await find(p);
    assert.match(said, want);
    assert.doesNotMatch(said, not);
  }
  for (const css of ['opacity:0.9', 'transform:translateZ(0)']) {
    await p.goto('about:blank');
    await own(p, '<div class="menu">Menu item text here</div><div class="banner">Banner</div>', `body{margin:0}.menu{position:absolute;top:0;width:200px;height:60px;background:#fc0}\n.banner{height:100px;background:navy;color:#fff;\n${css}}`);
    await pick(p, '.menu');
    const said = await find(p);
    assert.match(said, /puts (it|\.banner) over div\.menu/);
    assert.doesNotMatch(said, /the auto/);
  }
};
checks['sticky in a body that is only one screen tall'] = async (p) => {
  await own(p, '<header class="h">Head</header><p style="height:2000px">long</p>', 'html,body{margin:0;height:100%}\n.h{position:sticky;top:0;background:#eee}');
  assert.match(await find(p), /height: 100%[\s\S]*runs out of room/);
  await p.waitForSelector('.proof.ok');
  const top = () => p.evaluate(() => document.querySelector('#frame').contentDocument.querySelector('.h').getBoundingClientRect().top);
  assert.ok(Math.abs(await top()) < 2);
  await p.click('.switch');
  assert.ok((await top()) < -10); // and it can be seen leaving
};
checks['sent behind its parent by a negative z-index'] = async (p) => {
  await own(p, '<section class="hero"><h1>Title</h1><a class="btn">Click me now</a></section>', '.hero{position:relative;background:#234;color:#fff;padding:30px}\n.btn{position:relative;z-index:-1;background:gold;color:#000;padding:8px;display:inline-block}');
  await pick(p, '.btn');
  assert.match(await find(p), /z-index: -1[\s\S]*sends \.btn behind/);
};
checks['a slow stylesheet does not replace what was opened after it'] = async (p) => {
  await p.route('https://slow.test/**', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '.x{width:700px}' }); });
  await own(p, '<html><head><link rel="stylesheet" href="https://slow.test/a.css"></head><body><div class="x">x</div></body></html>', '');
  await p.click('#samples button[data-id="covered"]');
  await p.waitForTimeout(1800);
  assert.match(await text(p), /ul\.account__menu/);
};
checks['a hidden tooltip: the line that erases it is not the answer'] = async (p) => {
  await own(p, '<div class="bar"><span class="tip" data-t="A long tooltip that sticks out to the right">x</span></div>', 'body{margin:0}.bar{display:flex;justify-content:flex-end}.tip{position:relative}\n.tip::after{content:attr(data-t);position:absolute;left:0;top:20px;white-space:nowrap;opacity:0}');
  await find(p);
  assert.doesNotMatch(await p.locator('.guilty code').first().innerText(), /^content/);
};
checks['line numbers are those of the pasted file'] = async (p) => {
  const file = '<html>\n<head>\n<!-- <style> -->\n<style>\nbody { margin: 0; }\n</style>\n<style media="all">\n.x {\n  width: 700px;\n}\n</style>\n</head>\n<body><div class="x">x</div></body>\n</html>';
  await own(p, file, '');
  assert.match(await find(p), /line 9 of/);
  assert.equal(await p.locator('.row.hit > span').innerText(), '9');
};
checks['pointer-events does not decide what is covered'] = async (p) => {
  await own(p, '<div class="wrap"><div class="photo"></div><span class="cap">Caption on photo</span></div>', '.wrap{position:relative;width:300px}.photo{height:200px;background:#469}.cap{position:absolute;bottom:10px;left:10px;color:#fff;pointer-events:none;z-index:1}');
  await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent));
  await p.goto('about:blank');
  await own(p, '<div class="wrap"><p class="t">Text under it</p><div class="fade"></div></div>', '.wrap{position:relative}.fade{position:absolute;inset:0;background:white;pointer-events:none}');
  assert.match(await pick(p, '.t'), /hidden behind/);
};
checks['a phone is 390px wide, scrollbar or not'] = async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const p = await b.newPage();
    await own(p, '<div class="card">card</div><div class="full">full</div><p style="height:3000px">long</p>', 'body{margin:0}.card{width:380px}.full{width:100vw}');
    await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent), null, { timeout: 8000 });
  } finally { await b.close(); }
};
checks['css pasted with its style tags'] = async (p) => {
  await own(p, '<div class="a">x</div>', '<style>\n.a { width: 700px; }\n</style>');
  assert.match(await find(p), /width: 700px;/);
};
checks['a heading under a fixed header'] = async (p) => {
  for (const [link, more] of [['Logo', ''], ['Fernway Plant Shop', 'header a{color:#fff}']]) {
    await p.goto('about:blank');
    await own(p, `<header><a href="#">${link}</a></header><h1>Page title</h1>${'<p>Text text text.</p>'.repeat(60)}`, `body{margin:0}\nheader{position:fixed;top:0;left:0;right:0;height:60px;background:#222}\nh1{margin:0;padding:10px}\n${more}`);
    await pick(p, 'h1');
    const said = await find(p);
    assert.match(said, /position: fixed;[\s\S]*pins it to the window[\s\S]*body \{ padding-top: 60px; \}/);
    assert.doesNotMatch(said, /position: relative/);
  }
};
checks['keeping one fix of three does not say all is well'] = async (p) => {
  await own(p, `<div class="a">a</div><div class="menu"><div class="drop">Dropdown item</div></div><div class="banner">Banner</div><div class="m2"><div class="d2">Second menu</div></div><div class="b2">Banner</div>`, 'body{margin:0}.a{width:700px}\n.menu,.m2{position:relative;z-index:1}.drop,.d2{position:absolute;z-index:99;background:#fff;top:0;height:30px;width:200px}.banner,.b2{position:relative;z-index:2;background:#f00;height:80px}');
  await p.locator('.choice button', { hasText: 'scrolls sideways' }).click();
  await find(p);
  await p.getByText('Keep the fix and look again').click();
  assert.match(await text(p), /2 things are wrong/);
};
checks['100vw and the scrollbar'] = async (p) => {
  await own(p, '<div class="hero">Hero</div><p style="height:3000px">x</p>', 'body{margin:0}.hero{width:100vw}');
  await p.click('#widths [data-w="1280"]');
  await p.waitForFunction(() => /includes the scrollbar/.test(document.querySelector('#verdict').textContent));
};
checks['a carousel is not missing anything'] = async (p) => {
  await own(p, '<div class="rail"><div>A</div><div>B</div><div>C</div><div>D</div></div>', '.rail{display:flex;gap:8px;overflow-x:auto}.rail div{flex:0 0 200px;height:100px;background:#ddd}');
  await p.waitForFunction(() => /Nothing is obviously/.test(document.querySelector('#verdict').textContent));
  assert.equal(await p.locator('#verdict select').count(), 0);
};
checks['long code scrolls in its own box'] = async (p) => {
  await own(p, '<div class="content"><h1>Article</h1><p>Some words before it.</p><pre>const result = await fetchEverythingFromTheServer({ retries: 3, timeout: 10000 });</pre></div>', '.content{padding:16px}');
  assert.match(await find(p), /pre \{ overflow-x: auto; \}/);
};
checks['dots at the end of a line are kept'] = async (p) => {
  await own(p, '<div class="row"><img width=40 height=40><div class="t"><p class="n">A very long file name that should be cut off with dots because it never fits on a phone screen.pdf</p></div></div>', '.row{display:flex;gap:8px}\n.n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}');
  assert.match(await find(p), /\.t \{ min-width: 0; \}/);
};
checks['sticky under an overflow that was hiding something wide'] = async (p) => {
  await own(p, `<div class="page"><header class="h">Head</header>${'<p>Some text here and more text to fill.</p>'.repeat(60)}<div class="wide">banner</div></div>`, '.page{overflow-x:hidden}\n.h{position:sticky;top:0;background:#fff}\n.wide{width:600px}');
  assert.match(await find(p), /overflow-x: hidden;[\s\S]*overflow-x: clip/);
};
checks['minimal example: a line that also moves the box'] = async (p) => {
  await own(p, '<div class="head"><div class="drop">Dropdown option one</div></div><div class="hero">Hero</div>', '.head{transform:translateZ(0);height:30px}\n.drop{position:absolute;z-index:999;background:#fff;top:20px;height:60px;width:200px}\n.hero{position:relative;height:200px;background:orange}');
  await find(p);
  assert.match((await example(p)).html, /the culprit/);
};
checks['fixes that hurt are not offered first'] = async (p) => {
  await own(p, '<nav class="n"><a>Home</a><a>Products</a><a>Pricing</a><a>Documentation</a><a>Contact us</a></nav>', '.n{display:flex;\ngap:40px;\npadding:10px}');
  assert.match(await find(p), /flex-wrap: wrap/);
  await p.goto('about:blank');
  await own(p, '<div class="w"><div class="row">Row text</div></div>', 'body{margin:0}\n.row{margin:0 -30px;background:#ccc}');
  assert.doesNotMatch(await find(p), /max-width: 100%/);
};
checks['a page that never arrives'] = async (p) => {
  await p.goto(`${BASE}#grab`);
  await p.waitForFunction(() => /never arrived/.test(document.querySelector('#verdict').textContent));
};
checks['embedded pages, imports and buttons'] = async (p) => {
  await p.route('https://css.test/**', (r) => r.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '.x { width: 700px; }' }));
  await start(p);
  const load = async (html, css) => { const n = await p.innerText('#verdict'); await p.click('#open-own'); await p.fill('#own-html', html); await p.fill('#own-css', css); await p.click('#own-go'); await p.waitForFunction((x) => document.querySelector('#verdict').innerText !== x, n); await p.waitForSelector('#go'); return find(p); };
  assert.match(await load('<iframe width="560" src="https://example.com"></iframe>', 'body { margin: 0; }'), /max-width: 100%/);
  assert.match(await load('<div class="x">x</div>', '@import url("https://css.test/a;b.css");\nbody { margin: 0; }'), /width: 700px/);
};
checks['a fix that adds a line, then a minimal example'] = async (p) => {
  await start(p);
  const n = await p.innerText('#verdict');
  await p.click('#open-own');
  await p.fill('#own-html', '<div class="h"><ul class="m"><li>One</li></ul></div><div class="n">Next</div><p class="w">wide</p>');
  await p.fill('#own-css', '.h{position:relative;z-index:0;height:20px}.m{position:absolute;margin:0;top:10px;z-index:9;background:#fff}.n{position:relative;z-index:1;height:200px;background:#eee}.w{width:700px}');
  await p.click('#own-go');
  await p.waitForFunction((x) => document.querySelector('#verdict').innerText !== x, n);
  await p.locator('.choice button', { hasText: 'hidden behind' }).click();
  assert.match(await find(p), /z-index: 0[\s\S]*counts for nothing outside/);
  await p.getByText('Keep the fix and look again').click();
  assert.match(await find(p), /width: 700px/);
  await p.getByText('Make a minimal example').click();
  await p.waitForSelector('.repro', { timeout: 15000 });
};
checks['the search itself, on tiny pages'] = async (p) => {
  await p.goto(BASE);
  const got = await p.evaluate(async () => {
    const at = (x) => new URL(x, location.href).href;
    const [{ readPage, LivePage }, { Search }, { detect, complaints }] = await Promise.all(['src/page.js', 'src/engine.js', 'src/symptoms.js'].map((x) => import(at(x))));
    const frame = Object.assign(document.createElement('iframe'), { sandbox: 'allow-same-origin', style: 'position:fixed;width:390px;height:700px' });
    document.body.append(frame);
    const run = async (html, css, pick, limit = Infinity) => {
      const live = await new LivePage(frame).load(readPage(html, css));
      const s = new Search(live, pick ? complaints(live.doc.querySelector(pick))[0] : detect(live.doc)[0]);
      const test = s.test.bind(s);
      let n = 0;
      s.test = (...a) => { if (++n > limit) throw new Error('limit'); return test(...a); };
      const r = await s.run();
      return [r.status, ...(r.answers[0]?.set.map((d) => d.prop) || [])].join(' ');
    };
    const wide = ['<div class="a">x</div><div class="b">y</div>', 'body{margin:0}.a{width:800px}.b{min-width:800px}'];
    const live = await new LivePage(frame).load(readPage('<div class="g"><i>a</i><i>b</i><i>c</i></div>', '.g{display:grid;grid-template-columns:repeat(3, minmax(300px, 1fr))}'));
    const s = new Search(live, detect(live.doc)[0]);
    const [fix] = await s.repairs((await s.run()).answers[0]);
    return {
      grid: fix.swap.text,
      twoBoxes: await run(...wide),
      outOfTime: await run(...wide, null, 4),
      image: await run('<img width="900" height="20">', 'body{margin:0}'),
      stretched: await run('<div class="w"><div class="c">Hi <b>there</b></div><p>text</p></div>', '.w{display:grid}.c{min-width:620px}'),
      layers: await run('<div class="h"><ul class="m"><li>One</li></ul></div><div class="n">Next</div>', '.h{filter:blur(0);height:20px}.m{position:absolute;margin:0;top:10px;z-index:9;background:#fff}.n{position:relative;z-index:1;height:200px;background:#eee}', '.m'),
    };
  });
  assert.deepEqual(got, { grid: 'grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr))', twoBoxes: 'found width min-width', outOfTime: 'capped', image: 'markup', stretched: 'found min-width', layers: 'found filter' });
};
checks['keyboard only'] = async (p) => {
  await start(p, 'sticky');
  await p.focus('#go');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.switch', { timeout: 15000 });
  await p.waitForSelector('.switch[aria-checked="false"]');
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
