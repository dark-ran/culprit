// What "broken" means. Each symptom is a yes/no question about the rendered page, answered by measuring it.
import { describe, bring } from './page.js';

const opacityOf = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= +e.ownerDocument.defaultView.getComputedStyle(e).opacity; return o; };
const css = (el) => el.ownerDocument.defaultView.getComputedStyle(el);

// The union of the element's own box and the text inside it (floats can leave the box itself with no height).
function visualRect(el) {
  const r = el.getBoundingClientRect();
  if (r.width > 0.5 && r.height > 0.5) return r;
  if (!el.textContent.trim() || css(el).overflowX !== 'visible') return r; // a box that clips shows nothing past its own edge
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

// The part of the element that its clipping ancestors leave visible.
function clippedRect(el) {
  const r = visualRect(el);
  let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  let fixed = css(el).position === 'fixed', abs = css(el).position === 'absolute';
  for (let p = el.parentElement; p && p !== el.ownerDocument.body && !fixed; p = p.parentElement) {
    const s = css(p);
    if (abs && s.position === 'static' && s.transform === 'none') continue;
    abs = s.position === 'absolute';
    fixed = s.position === 'fixed';
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const q = p.getBoundingClientRect();
    if (s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll') { box.left = Math.max(box.left, q.left); box.right = Math.min(box.right, q.right); }
    if (s.overflowY !== 'visible' && s.overflowY !== 'auto' && s.overflowY !== 'scroll') { box.top = Math.max(box.top, q.top); box.bottom = Math.min(box.bottom, q.bottom); }
  }
  return box;
}

// In a carousel, what lies past the edge is a swipe away.
function swipes(el) {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(css(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
  return false;
}

export function isVisible(el) {
  const s = css(el);
  if (s.visibility !== 'visible' || s.display === 'none') return false;
  const b = clippedRect(el);
  if (b.right - b.left < 1 || b.bottom - b.top < 1) return false;
  const root = el.ownerDocument.scrollingElement, w = el.ownerDocument.defaultView;
  if (b.right <= 0 || b.bottom + w.scrollY <= 0 || b.left >= root.clientWidth && root.scrollWidth <= root.clientWidth + 1 && !swipes(el)) return false;
  return opacityOf(el) > 0.05;
}

// How far right the element goes, counting text that runs out of its own box.
function reach(el) {
  const right = el.getBoundingClientRect().right;
  if (el.scrollWidth <= el.clientWidth + 1 || css(el).overflowX !== 'visible') return right;
  const range = el.ownerDocument.createRange();
  let far = right;
  for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) { range.selectNode(n); far = Math.max(far, range.getBoundingClientRect().right); }
  return far;
}

export function pageOverflow(doc) {
  const root = doc.documentElement;
  const w = doc.defaultView;
  const hides = (e) => /hidden|clip/.test(w.getComputedStyle(e).overflowX);
  if (hides(root) || (w.getComputedStyle(root).overflowX === 'visible' && hides(doc.body))) return 0;
  return Math.max(0, root.scrollWidth - root.clientWidth);
}

// The innermost elements that reach furthest past the right edge without being clipped on the way.
export function overflowing(doc) {
  const edge = doc.documentElement.clientWidth + 1;
  const found = [];
  for (const el of doc.body.getElementsByTagName('*')) {
    const r = el.getBoundingClientRect(), right = reach(el);
    if (right <= edge || !r.width || !r.height || css(el).visibility !== 'visible') continue;
    let clipped = false; // fixed boxes never make the page scroll, and neither does anything inside them
    for (let p = el; p && p !== doc.body && !clipped; p = p.parentElement) {
      const c = css(p);
      clipped = c.position === 'fixed' || (p !== el && c.overflowX !== 'visible' && p.getBoundingClientRect().right <= edge);
    }
    if (!clipped) found.push({ el, right });
  }
  const far = Math.max(0, ...found.map((f) => f.right));
  // Outermost element that reaches the far edge: its children only follow it.
  return found.filter((f) => f.right > far - 1).map((f) => f.el).filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
}

const CLEAR = /^(transparent|rgba\(.*, 0\))$/;

// Whether anything can be seen of what lies on top. A clear layer over a label hides nothing.
function paints(top, el) {
  if (opacityOf(top) <= 0.05) return false;
  if (top.contains(el)) { // an ancestor only covers what a negative z-index has sent behind it (the page's own background is behind everything)
    if (top === el.ownerDocument.body || top === el.ownerDocument.documentElement) return false;
    let below = false;
    for (let e = el; e !== top; e = e.parentElement) below ||= +css(e).zIndex < 0;
    const s = css(top);
    return below && (s.backgroundImage !== 'none' || !CLEAR.test(s.backgroundColor));
  }
  if (/^(img|video|canvas|picture|iframe)$/.test(top.localName) || top.ownerSVGElement) return true;
  for (let e = top; e && !e.contains(el); e = e.parentElement) {
    const s = css(e);
    if (s.backgroundImage !== 'none' || !CLEAR.test(s.backgroundColor)) return true;
  }
  return false;
}

// The browser reports a ::before or ::after as the element it belongs to. Returns which one hides this point, if letting clicks through it reaches something else.
// A see-through one is left alone: tinting a picture is what they are mostly for.
function ghostAt(top, x, y) {
  const p = ['::before', '::after'].find((q) => {
    const s = top.ownerDocument.defaultView.getComputedStyle(top, q), image = s.backgroundImage;
    return !/^(none|normal)$/.test(s.content) && +s.opacity > 0.9 && opacityOf(top) > 0.05 && ((image !== 'none' && !/rgba|transparent/.test(image)) || !/^(transparent|rgba\()/.test(s.backgroundColor));
  });
  if (!p) return null;
  top.setAttribute('data-culprit-through', '');
  const past = top.ownerDocument.elementFromPoint(x, y) !== top;
  top.removeAttribute('data-culprit-through');
  return past ? p : null;
}

// When no box reaches past the edge, something without a box of its own does, usually a ::before or ::after.
// Follow it down: the innermost element that makes the page fit when what sticks out of it is clipped. Clipping moves nothing.
function locate(doc) {
  const fits = (el) => {
    const was = el.getAttribute('style');
    el.style.setProperty('overflow', 'clip', 'important');
    const ok = pageOverflow(doc) <= 1;
    if (was === null) el.removeAttribute('style'); else el.setAttribute('style', was);
    return ok;
  };
  let at = null;
  for (let next = [...doc.body.children].find(fits); next; next = [...next.children].find(fits)) at = next;
  return at;
}

// Of a box without a background, only what is in it can be covered: the words of a heading, not the empty rest of its line.
function inkRect(el) {
  const b = clippedRect(el), s = css(el);
  if (!el.childNodes.length || s.backgroundImage !== 'none' || !CLEAR.test(s.backgroundColor)) return b;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return b;
  return { left: Math.max(b.left, r.left), right: Math.min(b.right, r.right), top: Math.max(b.top, r.top), bottom: Math.min(b.bottom, r.bottom) };
}

function topAt(el) {
  const doc = el.ownerDocument, w = doc.defaultView;
  let b = inkRect(el);
  if (b.top < 0 || b.bottom > w.innerHeight || b.left < 0 || b.right > w.innerWidth) { bring(el); b = inkRect(el); }
  const x0 = Math.max(b.left, 0), x1 = Math.min(b.right, doc.documentElement.clientWidth), y0 = Math.max(b.top, 0), y1 = Math.min(b.bottom, w.innerHeight);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  let hidden = 0, total = 0;
  const by = new Map(), ghosts = new Map();
  for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const fy of [0.15, 0.5, 0.85]) {
    const x = x0 + (x1 - x0) * fx, y = y0 + (y1 - y0) * fy, top = doc.elementFromPoint(x, y);
    total++;
    if (!top || el.contains(top)) continue;
    const ghost = paints(top, el) ? '' : ghostAt(top, x, y);
    if (ghost !== null) { hidden++; by.set(top, (by.get(top) || 0) + 1); if (ghost) ghosts.set(top, ghost); }
  }
  const [cover] = [...by].sort((a, b) => b[1] - a[1])[0] || [null];
  return { part: hidden / total, cover, ghost: ghosts.get(cover) || '' };
}

export function stickyState(el) {
  const doc = el.ownerDocument, w = doc.defaultView;
  if (css(el).position !== 'sticky') return { stuck: false, notSticky: true };
  w.scrollTo(0, 0);
  const offset = parseFloat(css(el).top);
  const start = el.getBoundingClientRect().top;
  const room = doc.scrollingElement.scrollHeight - w.innerHeight;
  const goal = Math.min(room, start - (offset || 0) + 60); // a little past the point where it should catch
  if (Number.isNaN(offset)) return { stuck: false, noOffset: true, drift: 60 };
  if (goal <= start - offset + 4) return { stuck: true, unknown: true }; // the page is too short to tell
  // Stuck means scrolling a bit further no longer moves it. (Its exact place can be shifted by a transform.)
  w.scrollTo(0, goal - Math.min(12, (goal - start + offset) / 2));
  const from = el.getBoundingClientRect().top;
  const y = w.scrollY;
  w.scrollTo(0, goal);
  const drift = from - el.getBoundingClientRect().top, went = w.scrollY - y;
  w.scrollTo(0, 0);
  if (Math.abs(drift) >= went / 2) return { stuck: false, drift };
  // It sticks at first, but it leaves when its parent ends. That is a bug if what comes after it runs on past that parent.
  const p = el.parentElement, end = p.getBoundingClientRect().bottom;
  const next = [...p.children].slice([...p.children].indexOf(el) + 1);
  if (room > end + 20 && next.some((c) => /static|relative/.test(css(c).position) && c.getBoundingClientRect().bottom > end + 72)) return { stuck: false, drift: 60, gone: end + 20 };
  return { stuck: true, drift };
}

export const SYMPTOMS = {
  scroll: {
    title: () => 'The page scrolls sideways',
    measure(doc, el) {
      const over = pageOverflow(doc);
      const past = el ? reach(el) - doc.documentElement.clientWidth : over;
      return { broken: over > 1 && past > 1, amount: over };
    },
    says: (m, doc) => `The page is ${Math.round(doc.documentElement.clientWidth + m.amount)}px wide in a ${doc.documentElement.clientWidth}px window.`,
  },
  sticksOut: {
    title: (el) => `${describe(el)} sticks out of its parent`,
    measure(doc, el) {
      const p = el.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect();
      const amount = Math.max(reach(el) - p.right, p.left - r.left, 0);
      return { broken: amount > 1, amount };
    },
    says: (m, _, el) => `It reaches ${Math.round(m.amount)}px past ${describe(el.parentElement)}.`,
  },
  covered: {
    title: (el) => `${describe(el)} is hidden behind something`,
    measure(doc, el) {
      const t = topAt(el);
      return { broken: !!t && t.part > 0.25, amount: t ? t.part : 0, cover: t?.cover, ghost: t?.ghost };
    },
    says: (m) => `${Math.round(m.amount * 100)}% of it is under ${describe(m.cover)}${m.ghost}.`,
  },
  missing: {
    title: (el) => `${describe(el)} doesn’t show up`,
    measure: (doc, el) => ({ broken: !isVisible(el), amount: 1 }),
    says: () => 'It is in the HTML, but nothing of it is painted.',
  },
  sticky: {
    title: (el) => `${describe(el)} is sticky but doesn’t stick`,
    measure(doc, el) {
      const s = stickyState(el);
      return { broken: !s.stuck || !!s.unknown, amount: s.drift || 0, ...s };
    },
    says: (m) => (m.noOffset ? 'It has no top value, so it has nowhere to stick.' : 'Scroll down and it leaves with the rest of the page.'),
  },
};

// The highest z-index an element or anything around it asks for. Being under something that asks for more is no accident.
const zOf = (el) => { let z = 0; for (let e = el; e; e = e.parentElement) z = Math.max(z, +css(e).zIndex || 0); return z; };

// Everything that is measurably wrong without anyone pointing at it.
export function detect(doc) {
  const out = [];
  if (pageOverflow(doc) > 1) {
    const [el] = overflowing(doc).sort((a, b) => a.childElementCount - b.childElementCount); // on a tie, the simplest one
    out.push({ type: 'scroll', el: el || null, near: el || locate(doc) });
  }
  for (const el of doc.body.getElementsByTagName('*')) {
    const s = css(el);
    if (s.position === 'sticky' && s.display !== 'none' && s.top !== 'auto' && !insideScroller(el)) {
      const st = stickyState(el);
      // With no spare height in its parent it has nowhere to travel, which is often on purpose. Pointing at it still works.
      if (!st.stuck && el.parentElement.offsetHeight - el.offsetHeight > 72) out.push({ type: 'sticky', el });
    }
    // Skip links and other screen-reader text are cut to nothing with clip, on purpose.
    if (+s.zIndex > 0 && s.clip === 'auto' && s.clipPath !== 'inset(50%)' && isVisible(el) && el.textContent.trim()) {
      const m = SYMPTOMS.covered.measure(doc, el);
      if (m.broken && Math.max(zOf(m.cover), (m.ghost && +doc.defaultView.getComputedStyle(m.cover, m.ghost).zIndex) || 0) < +s.zIndex && !out.some((o) => o.type === 'covered' && o.el.contains(el))) out.push({ type: 'covered', el });
    }
  }
  doc.defaultView.scrollTo(0, 0);
  return out;
}

// A sticky element inside a real scroll area (one that has something to scroll) sticks to that area, which is fine.
function insideScroller(el) {
  for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
    if (/auto|scroll/.test(css(p).overflowY) && p.scrollHeight > p.clientHeight + 4) return true;
  }
  return false;
}

// Sticks to the bottom or to a side. Culprit only measures the top, so it has no opinion.
function elsewhere(el) { const s = css(el); return s.top === 'auto' && [s.left, s.right, s.bottom].some((v) => v !== 'auto'); }

// What is true about one element the user clicked.
export function complaints(el) {
  const doc = el.ownerDocument;
  const list = [];
  for (const type of ['sticky', 'covered', 'sticksOut', 'missing']) {
    if (type === 'sticky' && (css(el).position !== 'sticky' || insideScroller(el) || elsewhere(el))) continue;
    if (type === 'sticksOut' && (!el.parentElement || el === doc.body || /auto|scroll/.test(css(el.parentElement).overflowX))) continue;
    if (type !== 'missing' && !isVisible(el)) continue;
    const m = SYMPTOMS[type].measure(doc, el);
    if (m.unknown && el.parentElement.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom > 4) continue; // too short a page to tell, and there is room to travel
    if (m.broken) list.push({ type, el, m });
  }
  doc.defaultView.scrollTo(0, 0);
  return list;
}
