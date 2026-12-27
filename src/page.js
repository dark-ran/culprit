// Turns pasted HTML and CSS into a page inside a sandboxed frame whose declarations can be switched on and off.
import { parseCss, blank, spread } from './css.js';

const FRAME_CSS = `*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;scroll-behavior:auto!important;pointer-events:auto!important}[data-culprit-through]::before,[data-culprit-through]::after{pointer-events:none!important}html{scrollbar-width:none!important}`;
// (Hit-testing has to see everything that is painted. And a desktop scrollbar would make a 390px phone 375px wide.)

export const NO_DOCTYPE = 'This page has no doctype, so browsers show it in quirks mode. Culprit can only test it in standards mode, where some sizes differ.';

// Returns { html, sheets:[{name, css}], notes:[] }. Scripts never survive this step, and the frame does not allow them either.
export function readPage(html, css = '', cssName = 'style.css') {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const notes = [];
  if (/<(html|head)[\s>]/i.test(html) && doc.compatMode === 'BackCompat') notes.push(NO_DOCTYPE);
  const scripts = doc.querySelectorAll('script');
  if (scripts.length) notes.push(`${scripts.length} script${scripts.length > 1 ? 's were' : ' was'} left out. Culprit tests the HTML as written.`);
  doc.querySelectorAll('script, noscript, frame, meta[http-equiv], link[rel~="preload"], link[rel~="modulepreload"]').forEach((e) => e.remove());
  for (const el of doc.querySelectorAll('*')) for (const a of [...el.attributes]) {
    if (/^on/i.test(a.name) || (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^javascript:/i.test(a.value.replace(/[\0-\x20]/g, '')))) el.removeAttribute(a.name);
  }
  // Embedded pages stay as empty boxes: their size can be the whole problem, their contents never are.
  for (const el of doc.querySelectorAll('iframe, embed, object')) for (const a of ['src', 'srcdoc', 'data']) el.removeAttribute(a);
  doc.querySelectorAll('link[rel~="alternate"][rel~="stylesheet"], link[rel~="stylesheet"][disabled]').forEach((e) => e.remove()); // not in use
  const sheets = [];
  // Where each <style> starts in the pasted file, so that line numbers are those of the file.
  const starts = [...html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')).matchAll(/<style\b[^>]*>/gi)].map((m) => html.slice(0, m.index + m[0].length).split('\n').length - 1);
  if (starts.length !== doc.querySelectorAll('style').length) starts.length = 0;
  let used = !css.trim();
  const links = [];
  let count = 0;
  for (const el of [...doc.querySelectorAll('style, link[rel~="stylesheet"]')]) {
    const media = el.getAttribute('media') || '';
    if (el.localName === 'style') {
      sheets.push({ name: el.dataset.from || `<style> ${++count}`, css: el.textContent, media, from: starts[count - 1] || 0 });
      el.replaceWith(slot(doc, sheets.length - 1));
    } else {
      const href = el.getAttribute('href') || '';
      // <link href="style.css"> next to pasted CSS: that is the file they pasted.
      if (!used && !/^(https?:)?\/\//.test(href) && [...doc.querySelectorAll('link[rel~="stylesheet"]')].filter((l) => !/^(https?:)?\/\//.test(l.getAttribute('href') || '')).length === 1) {
        sheets.push({ name: href.split(/[?#]/)[0].split('/').pop() || cssName, css, media });
        el.replaceWith(slot(doc, sheets.length - 1));
        used = true;
        continue;
      }
      sheets.push({ name: href.split(/[?#]/)[0].split('/').pop() || href, css: '', media });
      links.push({ sheet: sheets.length - 1, href });
      el.replaceWith(slot(doc, sheets.length - 1));
    }
  }
  if (!used) {
    sheets.push({ name: cssName, css, media: '' });
    doc.head.append(slot(doc, sheets.length - 1));
  }
  return { html: '<!doctype html>\n' + doc.documentElement.outerHTML, sheets, links, notes };
}

function slot(doc, i) {
  const s = doc.createElement('style');
  s.dataset.culpritSheet = i;
  return s;
}

// Linked stylesheets can only be read when their server allows it (most CDNs do).
export async function loadLinks(page, fetcher = fetch) {
  await Promise.all(page.links.map(async ({ sheet, href }) => {
    try {
      const url = new URL(href);
      if (!/^https?:$/.test(url.protocol)) throw 0;
      const res = await fetcher(url, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
      if (!res.ok) throw 0;
      page.sheets[sheet].css = absolute(await res.text(), url);
      page.sheets[sheet].base = url.href;
    } catch {
      page.notes.push(`Could not read ${href}. If its contents are not in the CSS box yet, paste them there.`);
    }
  }));
  await loadImports(page, fetcher);
  return page;
}

// Pulls in stylesheets that are loaded with @import, so that their lines can be switched off too.
export async function loadImports(page, fetcher = fetch) {
  const read = async (css, base, depth) => {
    const parts = [];
    const rest = css.replace(/^((?:\s|\/\*[\s\S]*?\*\/|@charset[^;]*;|@layer[^;{]*;)*)@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')([^;]*);/i, (_, before, a, b, c, d, e, media) => { parts.push({ href: a || b || c || d || e, media: media.trim() }); return before; });
    if (!parts.length) return css;
    const [{ href, media }] = parts;
    const after = await read(rest, base, depth);
    try {
      if (depth > 3 || /layer|supports/i.test(media)) throw 0;
      const url = new URL(href, base);
      const res = await fetcher(url, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
      if (!res.ok) throw 0;
      const got = await read(absolute(await res.text(), url), url, depth + 1);
      return `${media ? `@media ${media} {\n${got}\n}` : got}\n${after}`;
    } catch {
      page.notes.push(`Could not read ${href}, which is loaded with @import, so it was left out.`);
      return after;
    }
  };
  await Promise.all(page.sheets.map(async (s) => { s.css = await read(s.css, s.base, 0); }));
  return page;
}

const absolute = (css, base) => css.replace(/url\(\s*(["']?)(?!data:|https?:|\/\/|#)([^"')]+)\1\s*\)/gi, (_, q, u) => `url(${q}${new URL(u, base)}${q})`);

export class LivePage {
  constructor(frame) { this.frame = frame; }

  async load(page) {
    const frame = this.frame;
    await new Promise((done) => { frame.onload = done; frame.srcdoc = page.html; });
    this.doc = frame.contentDocument;
    this.win = frame.contentWindow;
    const base = this.doc.createElement('style');
    base.textContent = FRAME_CSS;
    this.doc.head.append(base);
    this.sheets = page.sheets.map((s, i) => {
      const el = this.doc.querySelector(`style[data-culprit-sheet="${i}"]`) || this.doc.head.appendChild(this.doc.createElement('style'));
      if (s.media) el.media = s.media;
      const css = spread(s.css);
      return { name: css === s.css ? s.name : `${s.name} (unminified)`, css, from: css === s.css ? s.from || 0 : 0, set: (t) => { el.textContent = t; } };
    });
    // Each style="" attribute is a one-rule stylesheet of its own.
    for (const el of this.doc.body.querySelectorAll('[style]')) {
      const css = el.getAttribute('style');
      if (css.trim()) this.sheets.push({ name: 'style attribute', inline: el, css, set: (t) => el.setAttribute('style', t) });
    }
    this.index();
    this.added = this.doc.createElement('style');
    this.doc.head.append(this.added);
    this.apply(new Set());
    await this.settle();
    return this;
  }

  index() {
    this.sheets.forEach((s, i) => {
      s.decls = s.inline
        ? parseCss('x{' + s.css).map((d) => ({ ...d, start: d.start - 2, end: Math.min(d.end - 2, s.css.length), selector: describe(s.inline), line: 0, inline: s.inline }))
        : parseCss(s.css);
      s.decls.forEach((d) => { d.sheet = i; });
      s.current = null;
    });
    this.decls = this.sheets.flatMap((s) => s.decls);
  }

  // Makes a change permanent, so the next search starts from the repaired page.
  keep(off, swap = null, extra = '') {
    this.apply(off, swap, extra);
    for (const s of this.sheets) s.css = s.current;
    if (extra) {
      const el = this.doc.createElement('style');
      this.added.before(el);
      this.sheets.push({ name: 'added by you', css: extra, set: (t) => { el.textContent = t; } });
    }
    this.index();
    this.apply(new Set());
  }

  async settle() {
    const images = [...this.doc.images].filter((i) => !i.complete);
    await Promise.race([
      Promise.all([this.doc.fonts.ready, ...images.map((i) => new Promise((r) => { i.onload = i.onerror = r; }))]),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  }

  // Switches off every declaration in `off`. `swap` maps a declaration to replacement text, `extra` is CSS added at the end.
  apply(off, swap = null, extra = '') {
    for (const s of this.sheets) {
      let text;
      if (swap && this.sheets[swap.decl.sheet] === s) {
        const others = s.decls.filter((d) => off.has(d) && d !== swap.decl);
        text = blank(s.css, others);
        text = text.slice(0, swap.decl.start) + swap.text + ';' + text.slice(swap.decl.end);
      } else text = blank(s.css, off.size ? s.decls.filter((d) => off.has(d)) : []);
      if (text !== s.current) { s.set(text); s.current = text; }
    }
    if (this.added.textContent !== extra) this.added.textContent = extra;
  }

  get frameWidth() { return this.frame.offsetWidth; }

  // Runs something with the page at another screen width, then puts the width back.
  at(width, fn) {
    const was = this.frame.style.width;
    this.frame.style.width = `${width}px`;
    try { return fn(); } finally { this.frame.style.width = was; }
  }

  get width() { return this.doc.documentElement.clientWidth; }

  // The size of every positioned ::before and ::after. They have no box to ask for, but a fix can still squash them.
  shapes() {
    this.ghosts ??= [...this.doc.body.getElementsByTagName('*')].slice(0, 20000).flatMap((e) => ['::before', '::after'].filter((p) => { const s = this.win.getComputedStyle(e, p); return !/^(none|normal)$/.test(s.content) && /absolute|fixed/.test(s.position); }).map((p) => [e, p]));
    return this.ghosts.map(([e, p]) => { const s = this.win.getComputedStyle(e, p); return [parseFloat(s.width) || 0, parseFloat(s.height) || 0]; });
  }

  // Where every box is, ignoring scroll. Used to count what else a change moves.
  boxes() {
    this.win.scrollTo(0, 0);
    const all = this.doc.body.getElementsByTagName('*');
    const out = [];
    for (let i = 0; i < all.length && i < 20000; i++) {
      const r = all[i].getBoundingClientRect();
      out.push([r.left, r.top, r.width, r.height]);
    }
    return out;
  }
}

// scrollIntoView also scrolls everything the frame sits in. This one leaves that where it was.
export function bring(el) {
  const around = [];
  for (let p = el.ownerDocument.defaultView.frameElement; p; p = p.parentElement) around.push([p, p.scrollLeft, p.scrollTop]);
  for (let p = el.parentElement; p && p !== p.ownerDocument.body; p = p.parentElement) if (/hidden/.test(p.ownerDocument.defaultView.getComputedStyle(p).overflow)) around.push([p, p.scrollLeft, p.scrollTop]); // nobody can scroll these by hand
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  for (const [p, x, y] of around) if (p.scrollLeft !== x || p.scrollTop !== y) p.scrollTo(x, y);
}

export function describe(el) {
  if (!el) return '';
  if (el.id) return `${el.localName}#${el.id}`;
  const c = [...el.classList].slice(0, 2).map((x) => '.' + x).join('');
  return el.localName + c;
}

// A selector that means this element only.
export function exactly(el) {
  const s = selectorFor(el);
  if (el.ownerDocument.querySelectorAll(s).length === 1) return s;
  return `${s}:${el.nextElementSibling ? `nth-child(${[...el.parentElement.children].indexOf(el) + 1})` : 'last-child'}`;
}

// A selector for this element that a person would write, unique if possible.
export function selectorFor(el) {
  const doc = el.ownerDocument;
  const esc = (s) => doc.defaultView.CSS.escape(s);
  if (el === doc.body || el === doc.documentElement) return el.localName;
  if (el.id) return '#' + esc(el.id);
  if (el.classList.length) {
    const names = [...el.classList].map((c) => '.' + esc(c));
    return names.find((c) => doc.querySelectorAll(c).length === 1) || names.slice(0, 2).join('');
  }
  const p = el.parentElement;
  return p ? `${selectorFor(p)} > ${el.localName}` : el.localName;
}
