// The search. Every answer comes from rendering the page and measuring it, never from guessing at the CSS.
//
//  1. Shrink: switch off ever larger groups of declarations while the page stays broken (delta debugging, Zeller & Hildebrandt 2002).
//     What survives is a minimal set that still breaks the page in the same way.
//  2. Accuse: put the whole stylesheet back and switch off one line at a time, survivors first, then every line that touches this
//     part of the page. A line is guilty if that alone fixes the page. (CSS lines can cancel each other out, so step 1 alone can miss one.)
//  3. If no single line is enough, the page is broken twice: switch one survivor off, shrink again, and look for pairs and triples.
//  4. Judge: rank the guilty by how much of the rest of the page moves without them, on a phone and on a desktop.
import { SYMPTOMS, isVisible } from './symptoms.js';
import { selectorFor, exactly } from './page.js';

const LIMIT = 6000; // tests
const PATIENCE = 6000; // milliseconds spent looking, not counting the time taken to show progress

export class Search {
  constructor(live, symptom, onTest = null) {
    this.live = live;
    this.symptom = symptom;
    this.onTest = onTest;
    this.tests = 0;
    this.spent = 0;
    this.patience = PATIENCE;
  }

  async test(off, swap, extra) {
    if (++this.tests > LIMIT || this.spent > this.patience) throw new Error('limit');
    const t = performance.now();
    this.live.apply(off, swap, extra);
    const m = SYMPTOMS[this.symptom.type].measure(this.live.doc, this.symptom.el);
    this.spent += performance.now() - t;
    if (this.onTest) await this.onTest({ off, broken: m.broken, tests: this.tests, swap });
    return m;
  }

  // Fixed means: the symptom is gone and the element it was about can still be seen, if it could be before.
  async fixes(off, swap, extra) {
    const m = await this.test(off, swap, extra);
    if (m.broken) return false;
    // Something else may still be too wide, but this change has to have made the page narrower.
    if (this.symptom.type === 'scroll' && m.amount > 1 && m.amount > this.before.amount - 1) return false;
    if (this.symptom.type === 'covered' && m.amount > 0.05) return false; // half out from under is not out
    const { el, type } = this.symptom;
    return !el || type === 'missing' || !this.seen || isVisible(el);
  }

  // A minimal set of declarations that keeps the page broken when everything else is off, or null if the page is broken without any CSS.
  async shrink(off = new Set()) {
    const all = this.live.decls.filter((d) => !off.has(d));
    const only = async (keep) => {
      const k = new Set(keep);
      const m = await this.test(new Set(this.live.decls.filter((d) => !k.has(d))));
      return m.broken && this.same(m);
    };
    if (await only([])) return null;
    // Rules that touch the element, its ancestors or its neighbours are the likely ones. One test tells if they are enough.
    let keep = all;
    const near = all.filter((d) => this.touches(d));
    if (near.length < all.length * 0.8 && (await only(near))) keep = near;
    const rules = Map.groupBy(keep, (d) => `${d.sheet}:${d.inline ? 'i' : d.rule}`);
    keep = (await ddmin([...rules.values()], (groups) => only(groups.flat()))).flat();
    return ddmin(keep, only);
  }

  // The same failure, not merely another one: hidden behind the same thing.
  same(m) { return this.symptom.type !== 'covered' || m.cover === this.before.cover; }

  touches(d) {
    const el = this.symptom.el || this.symptom.near;
    if (!el) return true;
    this.near ??= nearby(el);
    if (d.inline) return this.near.has(d.inline);
    this.match ??= new Map();
    if (!this.match.has(d.selector)) {
      let hit = false;
      try { hit = [...this.live.doc.querySelectorAll(d.selector.replace(/::?(before|after|hover|focus|focus-within|focus-visible|active)\b/g, ''))].some((e) => this.near.has(e)); } catch { hit = true; }
      this.match.set(d.selector, hit);
    }
    return this.match.get(d.selector);
  }

  async run() {
    const full = await this.test(new Set());
    if (!full.broken) return { status: 'fine', tests: this.tests };
    this.before = full;
    this.seen = !!this.symptom.el && isVisible(this.symptom.el);
    this.boxes = this.live.boxes();
    this.shapes = this.live.shapes();
    let survivors, answers = [], capped = false;
    try {
      if (this.idle() && (await this.fixes(new Set(), null, `${selectorFor(this.symptom.el)} { position: relative; }`))) return { status: 'markup', idle: true, answers: [], tests: this.tests, before: full };
      survivors = await this.shrink();
      const first = new Set(survivors);
      for (const d of [...first, ...this.live.decls.filter((x) => !first.has(x) && this.touches(x))]) {
        if (this.symptom.type === 'covered' && PAINT.test(d.prop)) continue;
        if (await this.fixes(new Set([d]))) answers.push([d]);
      }
      if (!answers.length && survivors) answers = await this.accuse(survivors);
    } catch (e) {
      if (e.message !== 'limit') throw e;
      capped = true;
    }
    this.searchTests = this.tests;
    this.ms = this.spent;
    this.tests = this.spent = 0; // judging what was found gets its own allowance
    const ranked = [];
    try {
      for (const set of answers.slice(0, 40)) ranked.push({ set, ...(await this.judge(new Set(set))) });
    } catch (e) {
      if (e.message !== 'limit') throw e;
      capped = true; // what has been judged so far still counts
    }
    // Without `content` a ::before is gone altogether, which fixes nothing.
    // And squeezing a fixed bar to one side uncovers things, but nobody wants that.
    this.live.apply(new Set());
    const bar = !!this.bar();
    const erases = (a) => a.set.some((d) => d.prop === 'content' || (bar && d.prop !== 'position'));
    ranked.sort((a, b) => a.set.length - b.set.length || erases(a) - erases(b) || a.moved - b.moved || usual(this.symptom.type, a.set[0]) - usual(this.symptom.type, b.set[0]) || a.shift - b.shift);
    this.live.apply(new Set());
    return { status: ranked.length ? 'found' : capped ? 'capped' : 'markup', survivors, answers: ranked, tests: this.searchTests, before: full, capped };
  }

  // The bar pinned to the window that covers an element which never asked to be on top.
  bar() {
    const { el, type } = this.symptom, css = (e) => this.live.win.getComputedStyle(e);
    let bar = type === 'covered' ? this.before.cover : null;
    while (bar && css(bar).position !== 'fixed') bar = bar.parentElement;
    return bar && !bar.contains(el) && !(+css(el).zIndex > 0) ? bar : null;
  }

  // A z-index that does nothing, because its element is neither positioned nor a flex or grid item.
  idle() {
    const { el, type } = this.symptom;
    if (type !== 'covered') return false;
    const s = this.live.win.getComputedStyle(el);
    return s.position === 'static' && s.zIndex !== 'auto' && !/flex|grid/.test(this.live.win.getComputedStyle(el.parentElement).display);
  }

  async accuse(survivors) {
    const found = [];
    let level = survivors.map((d) => [d]);
    for (let size = 2; size <= 3; size++) {
      const next = [], seen = new Set();
      for (const set of level) {
        const again = await this.shrink(new Set(set));
        for (const d of again || []) {
          const both = [...set, d];
          const key = both.map((x) => this.live.decls.indexOf(x)).sort((a, b) => a - b).join();
          if (seen.has(key)) continue;
          seen.add(key);
          if (await this.fixes(new Set(both))) found.push(both); else next.push(both);
        }
      }
      if (found.length) return found;
      level = next;
    }
    return found;
  }

  // More than three lines that each do the damage: start with every line off and put back all that can be put back.
  async cut() {
    this.tests = this.spent = 0;
    try {
      const all = this.live.decls;
      if (!(await this.fixes(new Set(all)))) return [];
      const rules = Map.groupBy(all, (d) => `${d.sheet}:${d.inline ? 'i' : d.rule}`);
      const off = (groups) => this.fixes(new Set(groups.flat()));
      const set = await ddmin((await ddmin([...rules.values()], off)).flat(), off);
      return [{ set, ...(await this.judge(new Set(set))) }];
    } catch (e) {
      if (e.message !== 'limit') throw e;
      return [];
    } finally { this.live.apply(new Set()); }
  }

  // How much else moves when this change is made, here and at the other screen size, and whether the page is all right there too.
  // The guilty line should move little.
  async judge(off, swap, extra) {
    const after = await this.test(off, swap, extra);
    const here = this.compare(this.boxes, this.live.boxes());
    const bent = this.live.shapes().filter(([w, h], i) => Math.abs(w - this.shapes[i][0]) > 2 || Math.abs(h - this.shapes[i][1]) > 2).length;
    const away = this.live.at(this.awayWidth, () => {
      const now = this.live.boxes();
      const fine = !SYMPTOMS[this.symptom.type].measure(this.live.doc, this.symptom.el).broken;
      this.live.apply(new Set());
      const was = this.live.boxes();
      // The edited box itself, at the width where nothing was wrong: a fix that squeezes it there has a price worth telling.
      let own = null;
      if (swap && !swap.decl.inline) try { own = [...this.live.doc.body.getElementsByTagName('*')].findIndex((e) => e.matches(swap.decl.selector)); } catch { /* a selector with ::before */ }
      const size = own >= 0 && own !== null && Math.abs(was[own][2] - now[own][2]) > 1.5 ? [was[own][2], now[own][2]] : null;
      const shut = own >= 0 && own !== null && !was[own][2];
      return { fine, size, shut, ...this.compare(was, now) };
    });
    return { after, moved: new Set([...here.moved, ...away.moved]).size, fineAway: away.fine, size: away.size, shut: away.shut, bent, shift: here.shift + away.shift };
  }

  get awayWidth() { return this.live.frameWidth >= 800 ? 390 : 1280; }

  compare(before, now) {
    const el = this.symptom.el || this.symptom.near;
    const all = this.live.doc.body.getElementsByTagName('*');
    const moved = [];
    let shift = 0;
    now.forEach((b, i) => {
      const a = before[i];
      const d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]);
      if (d <= 1.5) return;
      shift += d;
      if (!el || !(el === all[i] || el.contains(all[i]) || all[i].contains(el))) moved.push(i);
    });
    return { moved, shift };
  }

  // The smallest set of declarations around the guilty ones for which `check` holds.
  async repro(guilty, check) {
    this.tests = this.spent = 0;
    const g = new Set(guilty);
    const all = this.live.decls;
    const shows = (keep) => check([...keep, ...g]);
    const rest = all.filter((d) => !g.has(d));
    let keep;
    if (await shows([])) keep = [];
    else {
      const near = rest.filter((d) => this.touches(d));
      keep = (await shows(near)) ? near : rest;
      const rules = Map.groupBy(keep, (d) => `${d.sheet}:${d.inline ? 'i' : d.rule}`);
      keep = await ddmin((await ddmin([...rules.values()], (x) => shows(x.flat()))).flat(), shows);
    }
    this.live.apply(new Set());
    const k = new Set([...keep, ...g]);
    return all.filter((d) => k.has(d));
  }

  // Gentler edits than deleting the line, each one rendered and measured before it is offered.
  async repairs(answer) {
    const out = [];
    this.live.apply(new Set());
    const { type, el } = this.symptom;
    const d = answer?.set.length === 1 ? answer.set[0] : null;
    const tries = [];
    const { CSS } = this.live.win;
    const valid = (text) => text.replace(/\s*!important/g, '').split(';').every((x) => { const i = x.indexOf(':'); return CSS.supports(x.slice(0, i).trim(), x.slice(i + 1).trim()); });
    // A new line does nothing if the same rule sets that property again further down.
    // shortcut: later rules that override it are not checked, compare computed styles if that ever misleads.
    const later = d ? this.live.decls.filter((x) => x.sheet === d.sheet && x.rule === d.rule && x.start > d.start && !(d.important && !x.important)).map((x) => x.prop) : [];
    const counts = (text) => text.split(';').every((x) => !later.includes(x.slice(0, x.indexOf(':')).trim()));
    // Text that is cut off with dots is meant to stay on one line. The box around it is what has to give way.
    let dots = false;
    try { dots = d?.prop === 'white-space' && !d.inline && this.live.win.getComputedStyle(this.live.doc.querySelector(d.selector)).textOverflow === 'ellipsis'; } catch { /* a selector we can't look up */ }
    if (d && !dots) for (const text of swaps(d, type).filter((t) => valid(t) && counts(t))) tries.push({ swap: { decl: d, text } });
    // A bar that stays on screen is meant to be on top. The content has to start below it, not climb over it.
    const bar = this.bar();
    if (bar) tries.push({ extra: `body { padding-top: ${Math.ceil(bar.getBoundingClientRect().bottom)}px; }` });
    else if (el) {
      for (let e = el, up = 0; e && e !== this.live.doc.body && up < 5; e = e.parentElement, up++) for (const text of [...additions(type, !answer), ...(type === 'sticky' && up ? ['display: contents'] : [])]) {
        // Something already positioned stays the way it is: `position: relative` would unstick a sticky header.
        const placed = type === 'covered' && this.live.win.getComputedStyle(e).position !== 'static';
        const rest = placed ? text.replace(/^position: relative(; )?/, '') : text;
        if (rest) tries.push({ extra: `${selectorFor(e)} { ${rest}; }`, up });
      }
    }
    // A tooltip that hangs over the edge keeps its shape if it is lined up with the edge instead.
    const { near } = this.symptom;
    if (!el && near) for (const p of ['::before', '::after']) {
      if (!this.live.ghosts?.some(([e, q]) => e === near && q === p)) continue;
      tries.push({ extra: `${exactly(near)}${p} { left: auto; right: 0; transform: none; translate: none; }` });
    }
    this.tests = this.spent = 0;
    // Boxes next to the element that are narrower than what is in them, so that their text runs into the next one.
    const tight = () => (el ? [...el.parentElement.children].filter((e) => e.scrollWidth > e.clientWidth + 1 && this.live.win.getComputedStyle(e).overflowX === 'visible').length : 0);
    const was = tight();
    try {
      for (const t of tries) {
        const off = new Set(t.swap ? [d] : []);
        if (!(await this.fixes(off, t.swap, t.extra))) continue;
        const left = type === 'scroll' && el ? el.getBoundingClientRect().left + this.live.win.scrollX : 0;
        if (left < -1) continue; // it still hangs out on the left, where nobody can scroll to
        // Breaking anywhere is for web addresses. It would cut ordinary words in half.
        const chops = /overflow-wrap/.test(t.extra) && Math.max(...el.textContent.split(/\s+/).map((x) => x.length)) <= 20;
        const spills = /^(scroll|sticksOut)$/.test(type) && tight() > was;
        const r = await this.judge(off, t.swap, t.extra);
        out.push({ ...t, ...r, chops, spills, worse: !r.fineAway && !!answer?.fineAway }); // worse than deleting the line
      }
    } catch (e) { if (e.message !== 'limit') throw e; }
    // Changing the guilty line beats adding a new one, and hiding the overflow comes last.
    // When something sticks out of its parent, making the parent bigger is no answer either.
    const theirs = type === 'sticksOut' && d && !d.inline && !el.matches(d.selector.replace(/::?(before|after)\b/g, ''));
    const kind = (r) => (r.swap ? (theirs ? 3 : 0) : /overflow-x|contents/.test(r.extra) ? 2 : 1);
    out.sort((a, b) => a.worse - b.worse || (a.chops || a.spills) - (b.chops || b.spills) || a.bent - b.bent || kind(a) - kind(b) || (kind(a) === 2 ? a.up - b.up : 0) || a.moved - b.moved || a.shift - b.shift);
    this.live.apply(new Set());
    return out;
  }
}

// A see-through cover is still on top, so its colour is never the reason.
const PAINT = /^(background|border|box-shadow|color|outline)/;

// Between lines that move equally little, suspect the ones that cause this kind of trouble as a side effect.
const USUAL = {
  scroll: /^(min-width|width|inline-size|white-space|flex|flex-shrink|flex-basis|flex-wrap|left|right|transform|translate|(margin|padding)(-left|-right|-inline.*)?|grid-template.*|grid-auto.*|gap|column-gap|letter-spacing)$/,
  covered: /^(transform|translate|scale|rotate|filter|backdrop-filter|perspective|will-change|contain|isolation|opacity|mix-blend-mode|clip-path|mask|z-index)$/,
};
USUAL.sticksOut = USUAL.scroll;
const usual = (type, d) => (!USUAL[type] || USUAL[type].test(d.prop) ? 0 : 1);

function nearby(el) {
  const s = new Set([el]);
  for (let p = el.parentElement; p; p = p.parentElement) { s.add(p); for (const c of p.children) s.add(c); }
  for (const c of el.getElementsByTagName('*')) s.add(c);
  return s;
}

function swaps(d, type) {
  const v = d.value;
  const imp = d.important ? ' !important' : '';
  const out = [];
  if (type === 'scroll' || type === 'sticksOut') {
    if (d.prop === 'min-width') out.push(`min-width: min(${v}, 100%)`, `box-sizing: border-box; min-width: min(${v}, 100%)`);
    if (/^(width|inline-size)$/.test(d.prop) && /\d/.test(v)) out.push(`box-sizing: border-box; ${d.prop}: ${v}`, ...(/%|vw/.test(v) ? [] : [`max-width: ${v}`]), `width: min(${v}, 100%)`, 'width: 100%');
    if (/max-content/.test(v)) out.push(`${d.prop}: ${v.replace(/max-content/g, 'fit-content')}`);
    if (d.prop === 'white-space') out.push('white-space: normal');
    if (/^grid-template(-columns)?$/.test(d.prop)) out.push(`${d.prop}: ${v.replace(/repeat\(\s*\d+\s*,\s*minmax\(\s*([\d.]+\w+)\s*,/g, 'repeat(auto-fit, minmax(min($1, 100%),')}`, `${d.prop}: ${v.replace(/(^|[\s,(])(\d*\.?\d+fr)/g, '$1minmax(0, $2)')}`, `${d.prop}: ${v.replace(/minmax\(\s*([\d.]+\w+)\s*,/g, 'minmax(min($1, 100%),')}`);
    if (d.prop === 'flex' && /^\S+\s+0\s+\S/.test(v)) out.push(`flex: ${v.replace(/^(\S+)\s+0/, '$1 1')}`);
    if (d.prop === 'flex-wrap') out.push('flex-wrap: wrap');
    if (d.prop === 'display' && v === 'flex') out.push('display: flex; flex-wrap: wrap');
  }
  if (type === 'sticky' && /^overflow/.test(d.prop)) out.push(`${d.prop}: ${v.replace(/hidden|auto|scroll/g, 'clip')}`);
  if (type === 'covered' && d.prop === 'z-index') out.push('z-index: auto');
  return [...new Set(out)].filter((t) => t !== `${d.prop}: ${v}`).map((t) => t + imp);
}

function additions(type, last) {
  // A scroll area only hides the problem, so it is offered only when there is no line to blame.
  if (type === 'scroll' || type === 'sticksOut') return ['overflow-wrap: anywhere', 'max-width: 100%', 'max-width: 100%; box-sizing: border-box', 'min-width: 0', 'flex-wrap: wrap', ...(last ? ['overflow-x: auto'] : [])];
  if (type === 'sticky') return ['top: 0', 'align-self: start'];
  if (type === 'covered') return ['position: relative', 'position: relative; z-index: 1', 'position: relative; z-index: 1000'];
  return [];
}

// Smallest sublist for which `bad` still holds, such that no single item can be dropped.
export async function ddmin(items, bad) {
  let n = 2;
  while (items.length > 1) {
    const size = Math.ceil(items.length / n);
    const parts = [];
    for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
    let next = null;
    if (n === 2) for (const p of parts) if (await bad(p)) { next = p; n = 2; break; }
    if (!next) for (let i = 0; i < parts.length; i++) {
      const rest = parts.flatMap((p, j) => (j === i ? [] : p));
      if (rest.length && (await bad(rest))) { next = rest; n = Math.max(n - 1, 2); break; }
    }
    if (next) { items = next; continue; }
    if (n >= items.length) break;
    n = Math.min(items.length, n * 2);
  }
  return items;
}
