// Opens live home pages, clicks the bookmark the way a visitor would, and writes what Culprit says to bench/real-sites.json.
//   npm run bench:real
// Sites change, so the results are dated. A page that is fine by now is recorded as fine.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const SITES = [['www.apache.org', 768], ['nodejs.org/en', 390], ['nodejs.org/en', 360], ['vuejs.org', 768], ['www.haskell.org', 768], ['lesscss.org', 768], ['elixir-lang.org', 360], ['www.r-project.org', 320]];
const server = await serve(4195);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const home = await browser.newPage();
await home.goto('http://127.0.0.1:4195/');
const href = await home.getAttribute('#bookmark', 'href');
const rows = await Promise.all(SITES.map(async ([site, width]) => {
  const row = { site, width, date: new Date().toISOString().slice(0, 10) };
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  try {
    const page = await context.newPage();
    for (row.visits = 1; ; row.visits++) { // nodejs.org shuffles its logos, so it is broken on some visits only
      await page.goto(`https://${site}`, { waitUntil: 'load', timeout: 20000 });
      await page.waitForTimeout(900);
      row.scrollsBy = await page.evaluate(() => { scrollTo(9999, 0); const x = scrollX; scrollTo(0, 0); return Math.round(x); });
      if (row.scrollsBy || row.visits === 6) break;
    }
    const opened = context.waitForEvent('page', { timeout: 9000 });
    await page.evaluate((h) => { const a = document.createElement('a'); a.href = h; document.body.append(a); a.click(); }, href);
    const tab = await opened;
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.waitForFunction(() => /wrong|Nothing|scrolls|hidden|arrived|stick/.test(document.querySelector('#verdict').textContent), null, { timeout: 25000 });
    const choice = tab.locator('.choice button').filter({ hasText: 'sideways' });
    if (await choice.count()) await choice.click();
    row.says = await tab.innerText('#verdict h2');
    if (await tab.locator('#go').count()) {
      row.lines = parseInt((await tab.innerText('#source-count')).replace(/\D/g, ''), 10);
      const t = Date.now();
      await tab.click('#go');
      await tab.waitForFunction(() => /Found it|No .*line is|A line is|Out of|stopped/.test(document.querySelector('#verdict h2').textContent), null, { timeout: 40000 });
      row.seconds = +((Date.now() - t) / 1000).toFixed(1);
      await tab.waitForFunction(() => document.querySelector('.proof.ok'), null, { timeout: 5000 });
      await tab.waitForTimeout(500); // the switch slides
      row.line = `${await tab.innerText('.guilty code')} in ${(await tab.innerText('.guilty .where')).replace(/\s+/g, ' ')}`;
      row.fix = (await tab.locator('.fix .plus').count()) ? (await tab.locator('.fix .plus').first().innerText()).replace(/^\+ /, '') : null;
      row.after = await tab.innerText('.proof');
      if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/${site.replace(/\W/g, '')}${width}.png` });
    }
  } catch (e) { row.error = e.message.split('\n')[0]; }
  await context.close();
  return row;
}));
await browser.close();
server.close();
writeFileSync(fileURLToPath(new URL('../bench/real-sites.json', import.meta.url)), JSON.stringify(rows, null, 1) + '\n');
for (const r of rows) console.log(JSON.stringify(r));
