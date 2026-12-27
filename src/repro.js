// Builds the smallest page that still shows the bug: only the guilty lines, the lines they need, and the elements they need.
import { LivePage } from './page.js';
import { Search } from './engine.js';
import { SYMPTOMS, isVisible } from './symptoms.js';

export async function minimalPage(frame, page, symptom, path, nearPath, guilty) {
  const live = await new LivePage(frame).load(page);
  const el = path < 0 ? null : live.doc.body.getElementsByTagName('*')[path];
  const search = new Search(live, { type: symptom.type, el, near: live.doc.body.getElementsByTagName('*')[nearPath] });
  search.before = await search.test(new Set());
  search.seen = !!el && isVisible(el);
  const mine = guilty.map((g) => live.decls.find((d) => d.sheet === g.sheet && d.start === g.start));
  if (!search.before.broken || mine.includes(undefined)) return null;
  search.patience = 20000;
  let keep = live.decls;
  const shows = async (lines = keep) => {
    const others = new Set(live.decls.filter((d) => !lines.includes(d)));
    const without = new Set([...others, ...mine]);
    const m = await search.test(others);
    return m.broken && search.same(m) && search.fixes(without);
  };
  // Take elements out one at a time, outermost first, and put back the ones the bug needs.
  if (symptom.type === 'sticky') { // one tall block can stand in for everything that made the page long
    const tall = live.doc.createElement('div');
    tall.setAttribute('style', 'height: 200vh');
    el.parentElement.append(tall);
    if (!(await shows())) tall.remove();
  }
  const visit = async (parent) => {
    for (const child of [...parent.childNodes]) {
      const next = child.nextSibling;
      child.remove();
      const gone = (!el || !child.contains(el)) && (child.nodeType !== 1 || !search.before.cover || !child.contains(search.before.cover)) && (await shows());
      if (gone) continue;
      parent.insertBefore(child, next);
      if (child.nodeType !== 1) continue;
      await visit(child);
      // A wrapper the bug doesn't need: try its contents on their own.
      if (child === el || child === search.before.cover || !child.children.length) continue;
      const kids = [...child.childNodes];
      child.replaceWith(...kids);
      if (await shows()) continue;
      kids[0].before(child);
      child.append(...kids);
    }
  };
  if (!(await shows())) return null;
  await visit(live.doc.body); // with the page small, every test after this is quick
  keep = await search.repro(mine);
  if (!(await shows())) return null;
  try {
    search.tests = search.spent = 0;
    await visit(live.doc.body);
    // Lines that only mattered to elements that are now gone.
    for (const d of keep.filter((x) => !mine.includes(x))) { const fewer = keep.filter((x) => x !== d); if (await shows(fewer)) keep = fewer; }
  } catch (e) { if (e.message !== 'limit') throw e; }

  const used = keep.map((d) => `${d.selector} ${d.value.replace(/attr\(\s*([\w-]+)/g, '[$1')}`).join(' ');
  for (const e of live.doc.body.querySelectorAll('*')) for (const a of [...e.attributes]) {
    if (a.name === 'class') {
      const left = [...e.classList].filter((c) => used.includes('.' + live.win.CSS.escape(c)));
      if (left.length) e.className = left.join(' '); else e.removeAttribute('class');
    } else if (!(a.name === 'id' && used.includes('#')) && !/^(src|width|height|viewBox|type|colspan|rowspan|rows|cols|size|dir|open|hidden)$/.test(a.name) && !used.includes(`[${a.name}`) && a.name !== 'style') e.removeAttribute(a.name);
  }
  for (const s of live.sheets.filter((x) => x.inline)) {
    const left = s.decls.filter((d) => keep.includes(d));
    if (left.length) s.inline.setAttribute('style', left.map(text).join(' ')); else s.inline.removeAttribute('style');
  }
  let css = write(keep.filter((d) => !d.inline), new Set(mine));
  // A registered custom property has a starting value that the kept lines may rely on.
  const registered = new Map(live.sheets.flatMap((s) => [...s.css.matchAll(/@property\s+(--[\w-]+)\s*\{[^}]*\}/g)].map((m) => [m[1], m[0]])));
  for (const [name, rule] of registered) if (css.includes(`var(${name}`)) css = `${rule}\n${css}`;
  const body = tidy(live.doc.body);
  const html = `<!doctype html>\n<meta name="viewport" content="width=device-width">\n<style>\n${css}</style>\n${body}\n`;

  // Load the result from scratch and measure it, so what gets copied is known to work.
  const again = await new LivePage(frame).load({ html: html.replace(/<style>[\s\S]*?<\/style>/, '<style data-culprit-sheet="0"></style>'), sheets: [{ name: 'repro', css }] });
  const all = [...again.doc.body.getElementsByTagName('*')];
  const at = el ? [...live.doc.body.getElementsByTagName('*')].indexOf(el) : -1;
  const ok = SYMPTOMS[symptom.type].measure(again.doc, el ? all[at] : null).broken;
  return ok ? { html, lines: html.trim().split('\n').length } : null;
}

const text = (d) => `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`;

function write(decls, guilty) {
  let out = '';
  for (const group of Map.groupBy(decls, (d) => `${d.sheet}:${d.rule}`).values()) {
    const { selector, at } = group[0];
    const pad = '  '.repeat(at.length);
    out += at.map((a, i) => '  '.repeat(i) + a + ' {\n').join('');
    out += `${pad}${selector} {\n${group.map((d) => `${pad}  ${text(d)}${guilty.has(d) ? ' /* the culprit */' : ''}\n`).join('')}${pad}}\n`;
    out += at.map((_, i) => '  '.repeat(at.length - 1 - i) + '}\n').join('');
  }
  return out;
}

function tidy(body) {
  const lines = [];
  const walk = (node, depth) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3 && c.textContent.trim()) lines.push('  '.repeat(depth) + escape(c.textContent.trim().replace(/\s+/g, ' ')));
      if (c.nodeType !== 1) continue;
      const open = c.cloneNode(false).outerHTML;
      const end = `</${c.localName}>`;
      if (!c.children.length) lines.push('  '.repeat(depth) + open.replace(end, '') + escape(c.textContent.trim().replace(/\s+/g, ' ')) + (open.endsWith(end) ? end : ''));
      else { lines.push('  '.repeat(depth) + open.replace(end, '')); walk(c, depth + 1); lines.push('  '.repeat(depth) + end); }
    }
  };
  walk(body, 0);
  return lines.join('\n');
}
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
