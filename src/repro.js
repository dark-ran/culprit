// Builds the smallest page that still shows the bug: only the guilty lines, the lines they need, and the elements they need.
import { LivePage } from './page.js';
import { Search } from './engine.js';
import { SYMPTOMS, isVisible, pageOverflow } from './symptoms.js';

export async function minimalPage(frame, page, symptom, path, nearPath, guilty) {
  const live = await new LivePage(frame).load(page);
  const el = path < 0 ? null : live.doc.body.getElementsByTagName('*')[path];
  const search = new Search(live, { type: symptom.type, el, near: live.doc.body.getElementsByTagName('*')[nearPath] });
  search.before = await search.test(new Set());
  search.seen = !!el && isVisible(el);
  const mine = guilty.map((g) => live.decls.find((d) => d.start === g.start && !d.inline === !g.inline && (d.inline ? order(d.inline) === order(g.inline) : d.sheet === g.sheet)));
  if (!search.before.broken || mine.includes(undefined)) return null;
  search.patience = 20000;
  let keep = live.decls;
  // Where the element is on the page. If the guilty line doesn't move it here, it must not move it in the small page either.
  const place = () => { const r = el.getBoundingClientRect(); return [r.left + live.win.scrollX, r.top + live.win.scrollY]; };
  const near = (a, b) => Math.abs(a[0] - b[0]) < 3 && Math.abs(a[1] - b[1]) < 3;
  const watch = symptom.type === 'covered';
  let stays = false;
  // The report has to show something: a box without its text or its background can be hidden without anyone noticing.
  const says = () => !!el.textContent.trim(), ground = () => live.win.getComputedStyle(el).backgroundColor;
  const visible = el && symptom.type !== 'scroll' && { says: says(), ground: ground() };
  // Without the guilty line the small page must fit too, not just the element that was named.
  await search.test(new Set(mine));
  const limit = Math.max(1, pageOverflow(live.doc));
  const shows = async (lines = keep) => {
    const others = new Set(live.decls.filter((d) => !lines.includes(d)));
    const without = new Set([...others, ...mine]);
    const m = await search.test(others);
    if (!m.broken || !search.same(m)) return false;
    if (visible && (says() !== visible.says || ground() !== visible.ground)) return false;
    // Every guilty line still has to do the damage on its own.
    if (mine.length > 1) for (const g of mine) {
      const one = await search.test(new Set([...others, ...mine.filter((x) => x !== g)]));
      if (symptom.type === 'scroll' ? pageOverflow(live.doc) <= limit : !one.broken) return false;
    }
    const was = watch && place();
    return (await search.fixes(without)) && (!stays || near(was, place())) && (symptom.type !== 'scroll' || pageOverflow(live.doc) <= limit);
  };
  if (watch) { await search.test(new Set()); const was = place(); await search.test(new Set(mine)); stays = near(was, place()); }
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
      if (child === el || child === search.before.cover || !child.children.length || /^(ul|ol|li|dl|dt|dd|table|tr|td|th|thead|tbody|select|option)$/.test(child.localName)) continue;
      const kids = [...child.childNodes];
      child.replaceWith(...kids);
      if (await shows()) continue;
      kids[0].before(child);
      child.append(...kids);
    }
  };
  if (!(await shows())) return null;
  await visit(live.doc.body); // with the page small, every test after this is quick
  keep = await search.repro(mine, (lines) => shows(live.decls.filter((d) => lines.includes(d))));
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
  css = css.replace(/<\/(?=style)/gi, '<\\/'); // a string in the CSS must not be able to end the style element
  for (const e of live.doc.body.querySelectorAll('style')) e.remove(); // what they held is in `css`
  const at = el ? order(el) : -1;
  const inline = mine.filter((d) => d.inline).map((d) => `<!-- the culprit: ${text(d).replace(/--/g, '- -')} in a style attribute -->\n`).join('');
  const body = inline + tidy(live.doc.body);
  const html = `<!doctype html>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n${css ? `<style>\n${css}</style>\n` : ''}${body}\n`;

  // Load the result from scratch and measure it, so what gets copied is known to work.
  const broken = async (sheet, whole) => {
    const again = await new LivePage(frame).load({ html: html.replace(/<style>[\s\S]*?<\/style>/, '<style data-culprit-sheet="0"></style>'), sheets: css ? [{ name: 'repro', css: sheet }] : [] });
    return SYMPTOMS[symptom.type].measure(again.doc, el && !(whole && symptom.type === 'scroll') ? again.doc.body.getElementsByTagName('*')[at] : null).broken;
  };
  const ok = (await broken(css)) && (inline || !(await broken(css.replace(/^.*\/\* the culprit \*\/$/gm, ''), true)));
  return ok ? { html, lines: html.trim().split('\n').length } : null;
}

const order = (e) => [...e.ownerDocument.body.getElementsByTagName('*')].indexOf(e);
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
