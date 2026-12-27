// Bugs that nobody planted: runs Culprit on the code people posted in Stack Overflow questions. Writes bench/stackoverflow.json.
//   npm run bench:so
// The code belongs to its authors (CC BY-SA), so it is fetched each time and not kept here.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

// Chosen (not sampled) from highly voted questions tagged css with "sticky", "z-index" or "overflowing"/"wider" in the title, a runnable
// snippet without scripts, and an accepted answer, whose complaint is one Culprit has a word for. The numbers are the window it breaks in.
// The verdicts were judged by the AI coding assistant, reading the accepted answer next to Culprit's: the same fix, another one that works, or a miss.
const ASKED = [
  [44446671, '.sticky', 390, 400, 'same'], [49848196, '#footerNav', 390, 760, 'same'], [47723554, 'div.sticky', 390, 400, 'same'],
  [5218927, '#over', 1280, 760, 'same'], [20971340, '#relative', 390, 760, 'same'], [32816750, '.up', 390, 760, 'other'], [19841997, '.inner', 390, 760, 'same'], [36073656, '#mtitle', 1280, 760, 'miss'], [35772655, '.div1', 390, 760, 'same'],
  [271067, 'textarea', 390, 760, 'same'], [36230944, 'article', 1280, 760, 'same'], [6601148, 'table', 390, 760, 'other'], [43809612, '.card-wrapper:nth-child(2) .card', 390, 760, 'same'], [12022288, '.container:nth-of-type(2) > div', 390, 760, 'other'],
  [38066204, '#body', 390, 760, 'miss'], [50068078, '.child:last-child', 300, 760, 'other'], [35659540, 'table', 1280, 760, 'other'], [12777034, '#main p', 1280, 760, 'same'],
];

const res = await fetch(`https://api.stackexchange.com/2.3/questions/${ASKED.map((a) => a[0]).join(';')}?site=stackoverflow&filter=withbody&pagesize=100`);
const items = new Map((await res.json()).items.map((q) => [q.question_id, q]));
const server = await serve(4187);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const rows = await Promise.all(ASKED.map(async ([id, sel, width, height, verdict]) => {
  const q = items.get(id);
  const page = await browser.newPage();
  await page.route('**/so.html', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><iframe id=f sandbox="allow-same-origin" style="width:${width}px;height:${height}px;border:0"></iframe>` }));
  await page.goto('http://127.0.0.1:4187/so.html');
  const got = await page.evaluate(ask, { body: q.body, title: q.title, sel }).catch((e) => ({ status: e.message.split('\n')[0] }));
  await page.close();
  return { id, votes: q.score, ...got, verdict };
}));
await browser.close();
server.close();
writeFileSync(fileURLToPath(new URL('../bench/stackoverflow.json', import.meta.url)), JSON.stringify(rows, null, 1) + '\n');
for (const r of rows) console.log(`${r.id} ${r.votes} ${r.title}\n   ${r.symptom || ''} ${r.status} | ${r.line || ''} | ${r.fix || ''}`);

async function ask({ body, title, sel }) {
  const { readPage, LivePage } = await import('/src/page.js');
  const { Search } = await import('/src/engine.js');
  const { complaints, detect } = await import('/src/symptoms.js');
  const doc = new DOMParser().parseFromString(body, 'text/html');
  const code = (lang) => doc.querySelector(`.snippet-code-${lang}`).textContent;
  title = new DOMParser().parseFromString(title, 'text/html').body.textContent;
  const live = await new LivePage(document.querySelector('#f')).load(readPage('<!doctype html>' + code('html'), code('css'))); // Stack Overflow runs snippets with a doctype too
  const el = live.doc.querySelector(sel);
  const seen = complaints(el).filter((c) => c.type !== 'missing');
  const symptom = seen.find((c) => c.type === 'sticksOut') || seen[0] || detect(live.doc).find((c) => c.type === 'scroll');
  if (!symptom) return { title, status: 'nothing measurable' };
  const search = new Search(live, symptom);
  const out = await search.run();
  const fixes = out.status === 'found' || out.status === 'markup' ? await search.repairs(out.answers[0]) : [];
  const say = (d) => `${d.selector} { ${d.prop}: ${d.value} }`;
  return { title, symptom: symptom.type, status: out.status, line: out.answers?.[0]?.set.map(say).join(' + '), fix: fixes[0] && (fixes[0].swap?.text || fixes[0].extra), others: out.answers?.slice(1, 5).map((a) => a.set.map(say).join(' + ')) };
}
