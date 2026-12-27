import { readPage, loadLinks, loadImports, NO_DOCTYPE, LivePage, describe, bring, exactly } from './page.js';
import { SYMPTOMS, detect, complaints, isVisible } from './symptoms.js';
import { Search } from './engine.js';
import { minimalPage } from './repro.js';
import { why } from './why.js';
import { bookmarklet } from './grab.js';
import { SAMPLES } from '../samples/samples.js';

const $ = (id) => document.getElementById(id);
const frame = $('frame'), stage = $('stage'), fit = $('fit'), glass = $('glass'), box = $('box'), verdict = $('verdict'), code = $('code'), map = $('map');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let live = null, page = null, width = 390, height = 700, scale = 1, pan = 0;
let symptom = null, result = null, busy = false, turn = 0;
let rows = new Map(); // declaration → its rows in the code view

// Small DOM builder, so nothing from a pasted page is ever put into our own page as HTML.
function h(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of Object.keys(props)) if (k.startsWith('aria-') || k === 'role') e.setAttribute(k, props[k]);
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}
const show = (...kids) => verdict.replaceChildren(...kids.flat().filter(Boolean));
const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const frameTurn = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });

// ---------- loading ----------

async function open(next, startWidth) {
  const mine = ++turn;
  busy = false;
  stage.classList.remove('testing');
  page = next;
  result = symptom = null;
  setPointing(false);
  if (startWidth) width = startWidth;
  $('widths').querySelector('[data-w="custom"]').hidden = true;
  size();
  live = await new LivePage(frame).load(page);
  if (mine !== turn) return;
  live.win.addEventListener('scroll', () => drawBox());
  const lost = [...live.doc.images].filter((i) => i.complete && !i.naturalWidth && (i.getAttribute('src') || i.srcset)).length;
  const lostNote = `${lost} image${lost > 1 ? 's' : ''} did not load, for example because the file is on your computer. Culprit can’t see how big ${lost > 1 ? 'they are' : 'it is'}, so a picture that is too wide goes unnoticed here.`;
  if (lost && !page.notes.includes(lostNote)) page.notes.push(lostNote);
  renderCode();
  look();
}

function setWidth(w) {
  if (!live || busy) return;
  width = w;
  size();
  result = null;
  live.apply(new Set());
  renderCode();
  look();
}

function size() {
  const room = stage.getBoundingClientRect();
  height = Math.round(Math.max(560, Math.min(width < 600 ? 780 : width * 0.8, room.height * (width / room.width) || 700)));
  // On a phone the preview fills the width and is panned, because shrinking it to fit leaves nothing to see.
  scale = Math.min(1, room.width / width, innerWidth <= 600 ? Infinity : room.height / height);
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  // A page sent from a window of another size keeps that size, and gets a button of its own.
  const [custom] = $('widths').querySelectorAll('[data-w="custom"]');
  if (![390, 768, 1280].includes(width)) { custom.hidden = false; custom.textContent = `${width}px`; custom.value = width; }
  for (const b of $('widths').children) b.setAttribute('aria-pressed', (+b.dataset.w || +b.value) === width);
  drawBox();
  setPan(pan);
}

// Moves the preview up inside its window when it is taller than the window. Returns whether it moved.
function setPan(y) {
  const was = pan;
  pan = Math.max(0, Math.min(y, height - stage.clientHeight / scale));
  fit.style.transform = `scale(${scale}) translate(-50%, ${-pan}px)`;
  return pan !== was;
}

// ---------- what is wrong ----------

function look() {
  const found = detect(live.doc);
  if (found.length === 1) { accuse(found[0]); return 1; }
  symptom = null;
  drawBox();
  if (found.length) {
    show(h('h2', { textContent: `${found.length} things are wrong with this page` }),
      h('div', { className: 'choice' }, found.slice(0, 6).map((f) => h('button', { className: 'button', type: 'button', textContent: SYMPTOMS[f.type].title(f.el), onclick: () => accuse(f) }))), notes());
    return found.length;
  }
  const loose = looseSticky();
  // The frame has no scrollbar, so that a phone is as wide as a phone. On a desktop, 100vw includes the scrollbar.
  const full = width > 600 && live.doc.documentElement.scrollHeight > height && live.decls.find((d) => /^(min-)?width$/.test(d.prop) && /^100vw$/.test(d.value));
  show(h('h2', { textContent: 'Nothing is obviously broken at this width' }),
    h('p', { textContent: `It doesn’t scroll sideways, and nothing with a z-index is covered by something that asks for less.${loose ? ` ${describe(loose.el)} is sticky but scrolls away with the page, which can be on purpose.` : ''}${full ? ` One thing to know: ${short(full.selector)} is 100vw wide, and that includes the scrollbar. On a computer where scrollbars take up room, the page does scroll sideways by that much. Use width: 100% there.` : ''} If something still looks wrong, pick it yourself, or try another screen width.` }),
    h('div', { className: 'actions' }, loose && h('button', { className: 'button', type: 'button', textContent: `Why doesn’t ${describe(loose.el)} stick?`, onclick: () => accuse(loose) }), h('button', { className: 'button button--solid', type: 'button', textContent: 'Pick an element', onclick: () => setPointing(true) }), hiddenPicker()), notes());
}

// Sticky by name only: no offset, or a parent with no room in it.
function looseSticky() {
  for (const el of live.doc.body.getElementsByTagName('*')) {
    if (live.win.getComputedStyle(el).position !== 'sticky') continue;
    const c = complaints(el).find((x) => x.type === 'sticky');
    if (c) return c;
  }
}

// Things that are not on screen cannot be clicked, so they get a list.
function hiddenPicker() {
  const list = [];
  const seeable = 'img,svg,video,canvas,input,button,select,textarea';
  for (const el of live.doc.body.querySelectorAll('*:not(style,script,template,br,wbr,source,option,datalist,datalist *,svg *)')) {
    if (list.length >= 40) break;
    if (list.some((x) => x.el.contains(el))) continue;
    if (isVisible(el) || !(el.textContent.trim() || el.matches(seeable) || el.querySelector(seeable)) || [...el.querySelectorAll('*')].some(isVisible)) continue;
    list.push({ type: 'missing', el, m: SYMPTOMS.missing.measure(live.doc, el) });
  }
  if (!list.length) return null;
  const s = h('select', { className: 'button', 'aria-label': 'Something that should be visible', onchange: () => accuse(list[s.value]) },
    h('option', { textContent: 'Something is missing…', value: '' }),
    list.map((c, i) => h('option', { value: i, textContent: `${describe(c.el)} ${c.el.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)}` })));
  return s;
}

const suspects = () => (live.decls.length > 1 ? `of the ${plural(live.decls.length, 'line')} of CSS` : 'line of CSS');

const notes = () => page.notes.map((n) => h('p', { className: 'soft', textContent: n }));

function accuse(s) {
  symptom = s;
  result = null;
  live.apply(new Set());
  const m = SYMPTOMS[s.type].measure(live.doc, s.el);
  if (s.type === 'sticky' || s.type === 'scroll') live.win.scrollTo(0, 0);
  if (s.type === 'scroll' && (s.el || s.near)) { bring(s.el || s.near); live.win.scrollTo(0, live.win.scrollY); }
  drawBox();
  show(h('h2', { textContent: SYMPTOMS[s.type].title(s.el) }), h('p', { textContent: SYMPTOMS[s.type].says(m, live.doc, s.el) }),
    s.type === 'scroll' && !s.el && s.near ? h('p', { textContent: `No box on the page is that wide. It comes from ${ghost(s.near)}. Which ${suspects()} makes it do that?` })
      : s.type === 'scroll' && s.el ? h('p', { textContent: `${describe(s.el)} reaches furthest. But which ${suspects()} makes it do that?` }) : h('p', { textContent: `Which ${suspects()} is to blame?` }),
    h('div', { className: 'actions' }, h('button', { className: 'button button--solid button--big', type: 'button', id: 'go', textContent: 'Find the line', onclick: search })), notes());
}

// Names the ::before or ::after that has no box to outline, and says so if nobody can see it.
function ghost(el, which = /./) {
  // Both can qualify. The one to name is the one whose removal makes the page narrower.
  const wide = () => SYMPTOMS.scroll.measure(live.doc, null).amount;
  live.apply(new Set());
  const all = wide();
  const less = (p) => { live.apply(new Set(), null, `${exactly(el)}${p} { content: none !important; }`); const w = wide(); live.apply(new Set()); return all - w; };
  for (const p of ['::before', '::after'].filter((x) => which.test(x)).map((x) => [x, less(x)]).sort((a, b) => b[1] - a[1]).map(([x]) => x)) {
    const s = live.win.getComputedStyle(el, p);
    if (/^(none|normal)$/.test(s.content) || !/absolute|fixed/.test(s.position)) continue;
    return `the ${p} of ${describe(el)}${+s.opacity === 0 || s.visibility === 'hidden' ? ', which is invisible right now but still takes up room' : ''}`;
  }
  return `something without a box of its own inside ${describe(el)}`;
}

// ---------- the search ----------

async function search() {
  if (busy) return;
  busy = true;
  const mine = turn;
  const total = live.decls.length;
  const num = h('b', { textContent: total.toLocaleString('en') }), label = h('span', { textContent: `of ${plural(total, 'line')} still under suspicion` });
  show(h('h2', { textContent: 'Switching lines off…' }), h('div', { className: 'count', 'aria-hidden': 'true' }, num, label));
  stage.classList.add('testing');
  box.hidden = true;
  let left = total, last = performance.now(), slow = 0, alone = false;
  const s = new Search(live, symptom, async ({ off, broken, swap }) => {
    if (mine !== turn) throw new Error('left');
    // A smaller set that is still broken: everything outside it is cleared.
    const kept = total - off.size;
    if (off.size === 1 && !alone) { // done shrinking, or there was nothing to shrink: the page can be broken with no CSS at all
      alone = true;
      if (left === total) mark(new Set());
      label.textContent = `${left === total ? 'lines' : `of ${plural(total, 'line')} under suspicion`}. Now switching them off one at a time`;
    }
    if (!swap && !alone && broken && kept && off.size && kept < left) {
      left = kept;
      num.textContent = kept.toLocaleString('en');
      mark(off);
      // Each step down is shown for a moment. The first few carry most of the story.
      if (!calm.matches && slow++ < 14) { await new Promise((r) => setTimeout(r, 90)); last = performance.now(); return; }
    }
    if (performance.now() - last > 40) { await frameTurn(); last = performance.now(); }
  });
  try {
    const r = await s.run();
    r.search = s;
    r.repairs = await s.repairs(r.answers?.[0]);
    if (r.status === 'markup' && r.survivors && !r.repairs.length) {
      r.answers = await s.cut();
      if (r.answers.length) r.tests += s.tests;
    }
    if (mine !== turn) return;
    result = r;
    result.pick = 0;
  } catch (e) {
    if (mine === turn && e.message !== 'left') { console.error(e); show(h('h2', { textContent: 'The search stopped' }), h('p', { textContent: `Something in this page could not be tested: ${e.message}` })); }
    return;
  } finally {
    if (mine === turn) { busy = false; stage.classList.remove('testing'); }
  }
  if (result.answers?.length) verdictFound(true); else if (result.capped) verdictCapped(); else verdictMarkup();
  refocus();
}

// The button that was pressed is gone, so the keyboard goes on from the heading of what replaced it.
function refocus() {
  const title = verdict.querySelector('h2');
  if (document.activeElement !== document.body || !title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

// The element a line applies to, if that can be shown: the one that reaches furthest right.
function hitBy(d) {
  if (d.inline) return d.inline;
  try { return [...live.doc.querySelectorAll(d.selector.replace(/::?(before|after)\b/g, ''))].sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0] || null; } catch { return null; }
}

// Whether a line sits on the covered element, on something around it, or on what lies over it.
function roleOf(d) {
  if (/::?(before|after)\b/.test(d.selector)) return 'over';
  let hits = d.inline ? [d.inline] : [];
  try { if (!d.inline) hits = [...live.doc.querySelectorAll(d.selector)]; } catch { /* a selector we can't look up */ }
  return hits.includes(symptom.el) ? 'self' : hits.some((e) => e.contains(symptom.el)) ? 'around' : 'over';
}

// The numbers behind the explanation, read from the page while it is broken.
function measured(d) {
  if (symptom.type !== 'scroll' || !symptom.el || !/width|size|flex|space/.test(d.prop)) return '';
  live.apply(new Set());
  const e = hitBy(d), w = live.doc.documentElement.clientWidth;
  return e && e.getBoundingClientRect().right > w ? ` It starts ${Math.round(e.getBoundingClientRect().left + live.win.scrollX)}px from the left and is ${Math.round(e.offsetWidth)}px wide, in a ${w}px window.` : '';
}

function verdictCapped() {
  live.apply(new Set());
  mark(new Set());
  settleView(true);
  show(h('h2', { textContent: 'Out of time' }),
    h('p', { textContent: `Culprit tested ${plural(result.tests, 'version')} of this page and has not found the line yet. It may still be in the CSS. A narrower question helps: pick the element that looks wrong, or paste only the part of the page that breaks.` }),
    h('div', { className: 'actions' }, h('button', { className: 'button button--solid', type: 'button', textContent: 'Pick an element', onclick: () => setPointing(true) })), notes());
}

function verdictFound(fresh = false) {
  const { answers, pick, repairs, tests, before } = result;
  const answer = answers[pick];
  const set = answer.set;
  const off = new Set(set);
  const name = describe(symptom.el);
  let on = fresh && !calm.matches; // show it broken for a moment, then repaired
  let timer = 0;
  const proof = h('p', { className: 'proof' });
  const flip = h('button', { className: 'switch', type: 'button', role: 'switch', onclick: () => { clearTimeout(timer); on = !on; draw(); } }, h('i'), h('em'));
  const bars = set.map((d, i) => h('div', { className: 'guilty' },
    h('code', { textContent: line(d) }), i === 0 ? flip : null,
    h('span', { className: 'where' }, `${d.selector.length > 80 ? d.selector.slice(0, 80) + '…' : d.selector}${d.at.length ? ' in ' + d.at.join(' ') : ''}, `, d.inline ? 'style attribute' : h('button', { className: 'link', type: 'button', textContent: `line ${lineOf(d)}`, onclick: () => { scrollToDecl(d); code.scrollIntoView({ block: 'nearest' }); } }), page.sheets.length > 1 && !d.inline ? ` of ${live.sheets[d.sheet].name}` : '')));
  const draw = () => {
    live.apply(on ? new Set() : off);
    flip.setAttribute('aria-checked', on);
    flip.setAttribute('aria-label', set.length > 1 ? 'These lines' : 'This line');
    flip.lastChild.textContent = on ? 'On, broken' : 'Off, fixed';
    bars.forEach((b) => b.classList.toggle('is-off', !on));
    const m = on ? before : answer.after;
    proof.className = `proof ${on ? 'bad' : 'ok'}`;
    proof.textContent = tell(m, on);
    settleView(on);
    mark(null, off, !on);
  };
  const best = pick === 0 ? repairs[0] : null;
  const also = answers.filter((_, i) => i !== pick).slice(0, 6);
  const reason = set.length === 1 ? why(set[0], symptom.type, name, symptom.type === 'covered' && live.win.getComputedStyle(symptom.el).zIndex, symptom.type === 'covered' && roleOf(set[0])) + measured(set[0]) : `Switching off just one of them is not enough, because the ${set.length > 2 ? 'others still do' : 'other still does'} the damage. That is why this is so hard to find by hand.`;
  // Spacing is rarely wrong in itself. It is the last thing that doesn't fit into a box that is too narrow or can't shrink.
  const tips = symptom.type === 'scroll' && set.length === 1 && best?.extra && /^(margin|padding|gap|column-gap)/.test(set[0].prop) && !/-[\d.]/.test(set[0].value);
  const target = hitBy(set[0]);
  const unseen = target && !isVisible(target);
  const hidden = !symptom.el && symptom.near && /::?(before|after)/.test(set[0].selector) ? ` This is ${ghost(symptom.near, /before$/.test(set[0].selector) ? /before/ : /after$/.test(set[0].selector) ? /after/ : /./)}.` : '';
  show(
    h('h2', { textContent: set.length === 1 ? (tips ? 'Found it. This line tips it over.' : 'Found it. This line did it.') : `Found it. ${set.length === 2 ? 'Both' : `All ${set.length}`} lines have to go.` }),
    h('div', { className: 'lines' }, bars),
    proof,
    h('p', { textContent: reason + hidden + (tips ? ' The box around it had no room to spare, so the fix below may be the better place to look.' : '') }),
    !answer.fineAway && h('p', { className: 'soft', textContent: `At ${result.search.awayWidth}px the page is still broken without ${set.length > 1 ? 'these lines' : 'this line'}. Look there next.` }),
    best && h('details', { open: true }, h('summary', { textContent: 'A gentler fix than deleting it' }), h('div', { className: 'fix' }, diff(best, set[0]), copyButton('Copy fix', () => best.swap ? `/* ${set[0].selector}, ${set[0].inline ? 'in its style attribute' : `line ${lineOf(set[0])} of ${live.sheets[set[0].sheet].name}`}. Replaces ${line(set[0])} */\n${best.swap.text};` : best.extra)),
      h('p', { className: 'soft', textContent: `Tested at ${width}px${best.fineAway ? ` and ${result.search.awayWidth}px` : ''}: the problem is gone and ${best.moved ? plural(best.moved, 'other element') + ' moved' : 'nothing around it moved'}.${unseen ? ' It is hidden right now, so open it and look once.' : best.shut ? ` At ${result.search.awayWidth}px this part is closed, so open it there and look once.` : ''}${best.bent ? ' A ::before or ::after changes shape, so look at it once.' : ''}${best.chops ? ' It breaks words in the middle.' : ''}${best.spills ? ' Some text runs out of its box with it, so look at it once.' : ''}${best.size ? ` At ${result.search.awayWidth}px, ${short(set[0].selector)} itself goes from ${Math.round(best.size[0])}px to ${Math.round(best.size[1])}px wide.` : ''}${best.worse ? ` At ${result.search.awayWidth}px it is not enough.` : ''}${/:nth-child/.test(best.extra) ? ' It counts elements to find this one, so give it a class of its own if the order can change.' : ''}` })),
    h('div', { className: 'actions' }, reproButton(set), h('button', { className: 'button', type: 'button', textContent: 'Keep the fix and look again', onclick: () => keepFix(off, best) })),
    also.length > 0 && h('details', {}, h('summary', { textContent: `${plural(also.length, 'other way')} to fix it` }), pick === 0 && h('p', { className: 'soft', textContent: 'Culprit names the one that disturbs the rest of the page least.' }), h('ul', { className: 'others' }, also.map((a) => h('li', {}, h('button', { className: 'link', type: 'button', onclick: () => { result.pick = answers.indexOf(a); verdictFound(); } }, h('code', { textContent: a.set.map((d) => `${short(d.selector)} { ${line(d)} }`).join('  +  ') })), h('span', { className: 'soft', textContent: a.moved ? `moves ${plural(a.moved, 'other element')}` : 'moves nothing else' }))))),
    h('p', { className: 'soft', textContent: `Tested ${plural(tests, 'version')} of this page${result.capped ? '. The search ran out of time, so there may be better answers' : ''}.` }),
  );
  draw();
  if (on) timer = setTimeout(() => { if (flip.isConnected) { on = false; draw(); } }, 900);
  scrollToDecl(set[0]);
}

function verdictMarkup() {
  const [best] = result.repairs;
  live.apply(new Set(), best?.swap, best?.extra);
  settleView(!best);
  mark(new Set());
  const name = describe(symptom.el);
  const room = symptom.type === 'sticky' && (SYMPTOMS.sticky.measure(live.doc, symptom.el).noOffset || best?.extra?.includes('top:') ? `${name} has no top value, so it never learns where to stop.`
    : `${name} can only travel inside ${describe(symptom.el.parentElement)}, and there is no room left in it.`);
  show(
    h('h2', { textContent: result.idle ? 'A line is missing' : result.survivors ? 'No single line is to blame' : 'No line is to blame' }),
    h('p', { textContent: result.idle ? `${name} asks for z-index ${live.win.getComputedStyle(symptom.el).zIndex}, but z-index only works on positioned elements, and this one isn’t. With this line it is:`
      : room ? `${room}${best ? ' With this line it sticks:' : ' Put it next to the content it should stay with, not in a box of its own.'}`
      : `${result.survivors ? 'Switching off lines one by one, and in the likely pairs, didn’t fix it.' : 'The page is broken even with every line switched off.'} ${best ? 'One line is missing that would handle it:' : result.survivors ? 'It may take more lines at once than Culprit could try, or the content is simply too big.' : 'The content itself is the problem.'}` }),
    best ? [h('div', { className: 'lines' }, diff(best)), h('p', { className: 'proof ok', textContent: `${tell(best.after, false)} ${best.moved ? plural(best.moved, 'other element') + ' moved.' : 'Nothing around it moved.'}${best.chops ? ' It breaks words in the middle, though.' : ''}` }),
      h('div', { className: 'actions' }, copyButton('Copy fix', () => best.extra), h('button', { className: 'button', type: 'button', textContent: 'Keep the fix and look again', onclick: () => keepFix(new Set(), best) }))]
      : !room && h('p', { textContent: `None of the usual additions fixed it either. ${symptom.type === 'missing' ? 'Look for a hidden attribute in the HTML, or a script that was meant to show it.' : symptom.type === 'covered' ? 'Look at the order of the elements in the HTML.' : 'Check the size of images, long words and fixed-size elements in the HTML.'}` }),
    h('p', { className: 'soft', textContent: `Tested ${plural(result.tests, 'version')} of this page.` }),
  );
}

function tell(m, on) {
  const w = live.doc.documentElement.clientWidth;
  const name = describe(symptom.el);
  switch (symptom.type) {
    case 'scroll': return on ? `The page is ${Math.round(w + m.amount)}px wide in a ${w}px window.` : m.amount > 1 ? `${name} fits now. Something else still makes the page ${Math.round(w + m.amount)}px wide: keep this fix and look again.` : `The page fits its ${w}px window. No more sideways scroll.`;
    case 'sticky': return on ? `${name} scrolls away with the page.` : `${name} stays put while the page scrolls.`;
    case 'covered': return on ? `${Math.round(m.amount * 100)}% of ${name} is covered.` : `${name} is in front again.`;
    case 'missing': return on ? `${name} can’t be seen.` : `${name} is visible.`;
    default: return on ? `${name} sticks out by ${Math.round(m.amount)}px.` : `${name} fits inside its parent.`;
  }
}

// Scrolls the page to where the difference can be seen, and outlines the element.
function settleView(broken) {
  const { type } = symptom, el = symptom.el || symptom.near;
  live.win.scrollTo(0, 0);
  if (type === 'sticky') live.win.scrollTo(0, result?.before?.gone || 260);
  else if (el) { bring(el); live.win.scrollTo(0, live.win.scrollY); }
  box.classList.toggle('ok', !broken);
  drawBox();
}

function keepFix(off, fix) {
  if (fix) live.keep(new Set(), fix.swap, fix.extra); else live.keep(off);
  result = null;
  renderCode();
  if (!look()) verdict.querySelector('h2').textContent = 'Fixed. Nothing else is obviously broken at this width.';
  refocus();
}

function reproButton(set) {
  const b = h('button', { className: 'button', type: 'button', textContent: 'Make a minimal example' });
  b.onclick = async () => {
    b.disabled = true;
    b.textContent = 'Shrinking the page…';
    const spare = $('spare');
    spare.style.width = `${width}px`;
    spare.style.height = `${height}px`;
    const mine = turn;
    const all = [...live.doc.body.getElementsByTagName('*')];
    // The spare copy starts from the CSS as it is now, including fixes already kept.
    const now = { ...page, sheets: live.sheets.filter((s) => !s.inline).map((s, i) => ({ name: s.name, css: s.css, media: page.sheets[i]?.media || '' })) };
    const doc = new DOMParser().parseFromString(page.html, 'text/html');
    const styled = [...doc.body.querySelectorAll('[style]')].filter((e) => e.getAttribute('style').trim());
    live.sheets.filter((s) => s.inline).forEach((s, i) => styled[i]?.setAttribute('style', s.css || ' '));
    now.html = (doc.doctype ? '<!doctype html>' : '') + doc.documentElement.outerHTML;
    let out = null;
    try { out = await minimalPage(spare, now, symptom, all.indexOf(symptom.el), all.indexOf(symptom.near), set); } catch (e) { console.error(e); }
    if (mine !== turn) return;
    if (!out) { b.replaceWith(h('span', { className: 'soft', textContent: 'This one only shows up on the full page.' })); return; }
    const made = h('details', { open: true }, h('summary', { textContent: `The same bug in ${out.lines} lines` }),
      h('p', { className: 'soft', textContent: 'A whole page to paste into a bug report. Loaded and measured before it was shown to you.' }),
      h('pre', { className: 'repro', tabIndex: 0, textContent: out.html }), h('div', { className: 'actions' }, copyButton('Copy page', () => out.html)));
    b.closest('.actions').after(made);
    b.remove();
    made.scrollIntoView({ block: 'nearest' });
  };
  return b;
}

const lineOf = (d) => d.line + (live.sheets[d.sheet].from || 0);
const line = (d) => `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`;
const short = (s) => (s.length > 48 ? s.slice(0, 48) + '…' : s);

function diff(fix, d) {
  if (fix.swap) return h('div', { className: 'diff' }, h('div', { className: 'minus', textContent: `- ${line(d)}` }), h('div', { className: 'plus', textContent: `+ ${fix.swap.text};` }));
  return h('div', { className: 'diff' }, h('div', { className: 'plus', textContent: `+ ${fix.extra}` }));
}

function copyButton(label, text) {
  const b = h('button', { className: 'button', type: 'button', textContent: label });
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(text()); b.textContent = 'Copied'; } catch { b.textContent = 'Copying is blocked here'; }
    setTimeout(() => { b.textContent = label; }, 1600);
  };
  return b;
}

// ---------- the code ----------

function renderCode() {
  rows = new Map();
  const parts = [];
  const sheets = live.sheets.filter((s) => !s.inline);
  for (const s of sheets) {
    if (!s.css.trim()) continue;
    if (sheets.length > 1) parts.push(h('h3', { textContent: s.name }));
    const list = s.css.split('\n').map((t, i) => h('div', { className: 'row' }, h('span', { textContent: i + 1 + (s.from || 0) }), h('code', { textContent: t || ' ' })));
    for (const d of s.decls) {
      const n = s.css.slice(d.start, d.end).split('\n').length;
      rows.set(d, list.slice(d.line - 1, d.line - 1 + n));
    }
    for (let i = 0; i < list.length; i += 60) {
      const c = h('div', { className: 'chunk' }, list.slice(i, i + 60));
      c.style.containIntrinsicSize = `auto ${Math.min(60, list.length - i) * 21.7}px`;
      parts.push(c);
    }
  }
  code.replaceChildren(...parts);
  code.scrollTop = 0;
  $('source-name').textContent = sheets.length === 1 ? sheets[0].name : plural(sheets.length, 'stylesheet');
  $('source-count').textContent = `${plural(live.decls.length, 'line')} to switch off`;
  mark(new Set());
}

let marked = [];
// Dims the cleared lines, or highlights the guilty ones.
function mark(cleared, guilty = null, isOff = false) {
  for (const r of marked) { r.className = 'row'; if (r.lastChild.firstElementChild) r.lastChild.textContent = r.lastChild.textContent; }
  marked = [];
  const put = (d, cls) => { for (const r of rows.get(d) || []) { if (r.className === 'row') { r.className = `row ${cls}`; marked.push(r); } } };
  const ds = live.decls;
  if (guilty) for (const d of guilty) {
    put(d, `hit${isOff ? ' off' : ''}`);
    const list = rows.get(d) || [], css = live.sheets.find((s) => !s.inline && s.decls.includes(d))?.css;
    if (list.length !== 1 || list[0].lastChild.firstElementChild) continue;
    // Several declarations on one line: only the guilty one is struck out.
    const from = d.start - css.lastIndexOf('\n', d.start - 1) - 1, all = list[0].lastChild.textContent;
    list[0].lastChild.replaceChildren(all.slice(0, from), h('b', { textContent: all.slice(from, from + d.end - d.start) }), all.slice(from + d.end - d.start));
  }
  else if (cleared.size) {
    const few = ds.length - cleared.size <= 40;
    if (few) for (const d of ds) if (!cleared.has(d)) put(d, 'left');
    for (const d of cleared) put(d, 'out');
  }
  // The strip on the right: one tick per declaration.
  const hgt = map.clientHeight || 420;
  if (map.height !== hgt) map.height = hgt;
  const g = map.getContext('2d');
  g.clearRect(0, 0, 28, hgt);
  const step = hgt / ds.length;
  ds.forEach((d, i) => {
    const hit = guilty?.has(d);
    if (cleared?.has(d)) return;
    g.fillStyle = hit ? '#c4123b' : guilty ? '#dcdee3' : '#5b5e68';
    g.fillRect(hit ? 2 : 6, i * step, hit ? 24 : 16, hit ? Math.max(4, step) : Math.max(0.6, step - Math.min(1, step / 3)));
  });
}

function scrollToDecl(d) {
  const r = rows.get(d)?.[0];
  if (!r) return;
  // Twice, because rows that were never drawn only have an estimated height the first time.
  for (let i = 0; i < 2; i++) code.scrollTop += r.getBoundingClientRect().top - code.getBoundingClientRect().top - code.clientHeight / 2;
}

// ---------- pointing at the page ----------

function setPointing(on) {
  stage.classList.toggle('pointing', on);
  $('point').setAttribute('aria-pressed', on);
  $('point').textContent = on ? 'Click what looks wrong' : 'Pick an element';
  $('point').title = on ? 'Or use the arrow keys, then Enter. Escape stops.' : '';
  if (!on && at) $('verdict').querySelector('h2').textContent = asked;
  at = null;
  drawBox();
}

// A second outline for the element the guilty line sits on, when that is not the element in trouble.
function drawHit() {
  const hit = $('hit');
  const e = result?.answers?.length ? hitBy(result.answers[result.pick].set[0]) : null;
  const r = e?.getBoundingClientRect();
  hit.hidden = !e || busy || e === symptom.el || e === symptom.near || !r.width || !r.height || r.height > height * 0.8 || r.bottom < 0 || r.top > height;
  if (hit.hidden) return;
  Object.assign(hit.style, { left: `${Math.max(0, r.left)}px`, top: `${Math.max(0, r.top)}px`, width: `${Math.min(r.right, width) - Math.max(0, r.left)}px`, height: `${Math.min(r.bottom, height) - Math.max(0, r.top)}px` });
}

function drawBox(target) {
  drawHit();
  const el = target?.nodeType === 1 ? target : symptom?.el || symptom?.near;
  if (!el || busy || !live || (!target && symptom?.type === 'scroll' && !$('hit').hidden)) { box.hidden = true; return; } // one outline is enough: the guilty box
  const r = el.getBoundingClientRect();
  box.hidden = !(r.width && r.height);
  const right = Math.min(r.right, width);
  const left = Math.max(0, r.left), top = Math.max(0, r.top), bottom = Math.min(r.bottom, height);
  if (bottom < top) { box.hidden = true; return; }
  Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${Math.max(6, right - left)}px`, height: `${Math.max(6, bottom - top)}px`, borderRightStyle: r.right > width + 1 ? 'dashed' : 'solid' });
  if (!result && !target) box.classList.remove('ok');
  box.classList.toggle('low', top < 26);
  box.classList.toggle('end', left > width * 0.6);
  $('box-name').textContent = symptom && !symptom.el && el === symptom.near ? `hidden inside this ${el.localName}` : describe(el);
  if (height * scale > stage.clientHeight + 1 && !target) setPan(Math.min(top - 30, (top + bottom) / 2 - stage.clientHeight / scale / 2));
}

const under = (e) => {
  const r = glass.getBoundingClientRect();
  let el = live.doc.elementFromPoint((e.clientX - r.left) / scale, (e.clientY - r.top) / scale);
  if (el && el === live.doc.documentElement) el = live.doc.body;
  return el?.closest('svg') || el;
};
let drag = null;
glass.addEventListener('wheel', (e) => {
  if (!live || busy) return;
  const before = live.win.scrollY + live.win.scrollX;
  const moved = !e.shiftKey && setPan(pan + e.deltaY / scale);
  if (!moved) live.win.scrollBy(e.shiftKey ? e.deltaY : e.deltaX, e.shiftKey ? 0 : e.deltaY);
  if (moved || live.win.scrollY + live.win.scrollX !== before) e.preventDefault();
}, { passive: false });
glass.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; glass.setPointerCapture(e.pointerId); });
glass.addEventListener('pointermove', (e) => {
  if (!live || busy) return;
  if (drag) {
    const dx = drag.x - e.clientX, dy = drag.y - e.clientY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag = { x: e.clientX, y: e.clientY, moved: true };
    const y = live.win.scrollY;
    const slid = setPan(pan + dy / scale);
    live.win.scrollBy(dx / scale, slid ? 0 : dy / scale);
    if (!slid && e.pointerType === 'touch' && live.win.scrollY === y && Math.abs(dy) > Math.abs(dx)) scrollBy(0, dy);
  } else if (stage.classList.contains('pointing')) drawBox(under(e));
});
glass.addEventListener('pointercancel', () => { drag = null; });
glass.addEventListener('pointerup', (e) => {
  const click = drag && !drag.moved;
  drag = null;
  if (!click || !live || busy || !stage.classList.contains('pointing')) return;
  const r = glass.getBoundingClientRect();
  picked(under(e), live.doc.elementsFromPoint((e.clientX - r.left) / scale, (e.clientY - r.top) / scale));
});
// Without a mouse: the arrow keys walk through what can be seen, Enter picks, Escape stops.
let at = null, asked = '';
addEventListener('keydown', (e) => {
  if (!live || busy || document.querySelector('dialog[open]') || !stage.classList.contains('pointing')) return;
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (e.key === 'Escape') { setPointing(false); drawBox(); }
  else if (step) {
    const all = [...live.doc.body.getElementsByTagName('*')].filter(isVisible);
    const title = $('verdict').querySelector('h2');
    if (!at) asked = title.textContent;
    at = all.at((all.indexOf(at) + (at || step > 0 ? step : 0)) % all.length);
    bring(at);
    drawBox(at);
    title.textContent = `${describe(at)}?`;
  } else if (e.key === 'Enter' && at) picked(at, []);
  else return;
  e.preventDefault();
}, true);

function picked(el, under) {
  if (!el) return;
  if (result) { live.apply(new Set()); result = null; mark(new Set()); }
  setPointing(false);
  // The clicked element first, then what it is inside of, then what it is hiding.
  const chain = [];
  for (let x = el, i = 0; x && x !== live.doc.body && i < 4; x = x.parentElement, i++) chain.push(x);
  for (const x of under) if (!chain.includes(x) && x !== live.doc.body && x !== live.doc.documentElement) chain.push(x);
  const list = chain.flatMap(complaints).concat(detect(live.doc).filter((f) => f.type === 'scroll'));
  symptom = { type: 'missing', el };
  drawBox();
  if (list.length === 1) return accuse(list[0]);
  if (!list.length) {
    symptom = null;
    const { amount: part, cover, ghost } = SYMPTOMS.covered.measure(live.doc, el);
    show(h('h2', { textContent: `${describe(el)} ${part ? 'is partly covered' : 'measures fine'}` }), h('p', { textContent: `It is visible, it doesn’t stick out of its parent sideways, and ${part ? `about ${Math.round(part * 100)}% of it is under ${describe(cover)}${ghost}. Culprit only searches for the line when more than a quarter is covered.` : 'Culprit found no box with a background or a picture hiding it.'}${stickyWord(el)} Culprit looks for things that scroll sideways, stick out, hide, disappear or don’t stick. It does not notice text that runs into other text.` }),
      h('div', { className: 'actions' }, h('button', { className: 'button button--solid', type: 'button', textContent: 'Pick something else', onclick: () => setPointing(true) })));
    return;
  }
  show(h('h2', { textContent: 'What’s wrong with it?' }), h('div', { className: 'choice' }, list.slice(0, 6).map((c) => h('button', { className: 'button', type: 'button', textContent: SYMPTOMS[c.type].title(c.el), onclick: () => accuse(c) }))));
}
function stickyWord(el) {
  if (live.win.getComputedStyle(el).position !== 'sticky') return '';
  const m = SYMPTOMS.sticky.measure(live.doc, el);
  return m.unknown ? ' The page is too short to scroll, so there is no telling whether it sticks.' : m.stuck ? ' It sticks to the top while the page scrolls.' : ' It is sticky, but Culprit only tests whether things stick to the top of the page.';
}
$('point').onclick = () => { if (!busy) setPointing(!stage.classList.contains('pointing')); };
$('widths').onclick = (e) => { if (e.target.dataset.w) setWidth(+e.target.dataset.w || +e.target.value); };
new ResizeObserver(() => { if (live && !busy) size(); }).observe(stage);

// ---------- samples and your own page ----------

const base = fetch(new URL('../samples/base.css', import.meta.url)).then((r) => r.text());
async function openSample(s) {
  press(s.id);
  await open(readPage(s.html, `${await base}\n${s.css}`), s.width);
}
const press = (id) => { for (const b of $('samples').children) {
  b.setAttribute('aria-pressed', b.dataset.id === id);
  if (b.dataset.id === id) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft - 40; // the row scrolls on a phone
} };
$('samples').append(...SAMPLES.map((s) => {
  const b = h('button', { type: 'button', textContent: s.label, onclick: () => openSample(s) });
  b.dataset.id = s.id;
  return b;
}));

const own = $('own');
$('open-own').onclick = () => own.showModal();
$('own-go').onclick = async () => {
  const html = $('own-html').value, css = $('own-css').value.replace(/<\/?style\b[^>]*>/gi, '');
  if (!html.trim()) { $('own-error').textContent = 'Paste some HTML first. CSS alone has nothing to break.'; return; }
  $('own-error').textContent = '';
  waiting.length = 0;
  own.close();
  press(null);
  await openOwn(readPage(html, css));
};
async function openOwn(p, w) {
  show(h('h2', { textContent: 'Loading your page…' }));
  const mine = ++turn;
  busy = false;
  await loadLinks(p);
  if (mine !== turn) return; // something else was opened in the meantime
  await open(p, w || 390);
}
function neverCame() {
  show(h('h2', { textContent: 'The page never arrived' }), h('p', { textContent: 'Some sites stop other tabs from talking to them. Save the page from your browser instead, then drop the .html and .css files here.' }), h('div', { className: 'actions' }, h('button', { className: 'button button--solid', type: 'button', textContent: 'Use your own page', onclick: () => own.showModal() })));
}
const home = new URL('../', import.meta.url).href;
$('bookmark').href = bookmarklet(home);
$('bookmark').onclick = (e) => { e.preventDefault(); $('own-error').textContent = 'That button works from your bookmarks bar. Drag it there first.'; };

const waiting = []; // stylesheets dropped before their page
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  const files = await Promise.all([...e.dataTransfer.files].map(async (f) => ({ name: f.name, text: await f.text() })));
  const html = files.find((f) => /\.html?$/i.test(f.name));
  const css = [...waiting.splice(0), ...files.filter((f) => /\.css$/i.test(f.name))];
  if (own.open) own.close();
  if (!html) {
    waiting.push(...css);
    if (css.length) $('own-css').value = css.map((f) => f.text).join('\n');
    $('own-error').textContent = css.length ? 'Now add the HTML that goes with it.' : 'Drop an .html file, and its .css files with it.';
    own.showModal();
    return;
  }
  press(null);
  // Dropped stylesheets take the place of the links that load them, so the order stays right.
  const p = readPage(html.text);
  p.links = p.links.filter((l) => {
    const f = css.find((c) => c.name === p.sheets[l.sheet].name);
    if (f) { p.sheets[l.sheet].css = f.text; css.splice(css.indexOf(f), 1); }
    return !f;
  });
  if (css.length) { const extra = readPage(p.html, css.map((f) => f.text).join('\n'), css.map((f) => f.name).join(' + ')); p.html = extra.html.replace(/data-culprit-sheet="0"(?=><\/style><\/head>)/, `data-culprit-sheet="${p.sheets.length}"`); p.sheets.push(extra.sheets.at(-1)); }
  await openOwn(p);
});

// A page sent by the bookmarklet.
addEventListener('message', async (e) => {
  if (e.source !== opener || !opener || e.data?.culprit !== 1) return;
  const { html, css, width: w, quirks, shadow, imports = {} } = e.data;
  history.replaceState(null, '', location.pathname); // the page is only sent once, so a reload starts over
  const p = readPage(html);
  if (quirks) p.notes.push(NO_DOCTYPE);
  if (shadow) p.notes.push('Parts of this page are web components with a shadow root. Their insides could not be copied, so they are not tested.');
  p.sheets = [];
  p.links = [];
  const doc = new DOMParser().parseFromString(p.html, 'text/html');
  doc.querySelectorAll('[data-culprit-sheet]').forEach((x) => x.remove());
  css.forEach((s, i) => {
    p.sheets.push({ name: s.name || `<style> ${i + 1}`, css: s.css || '', media: s.media || '', base: s.base || doc.baseURI });
    const slot = doc.createElement('style');
    slot.dataset.culpritSheet = i;
    doc.head.append(slot);
    if (s.missing) p.notes.push(`The browser would not let Culprit read ${s.missing}, so its lines can’t be tested.`);
  });
  p.html = '<!doctype html>\n' + doc.documentElement.outerHTML;
  press(null);
  await loadImports(p, async (url, how) => (Object.hasOwn(imports, url.href) ? new Response(imports[url.href]) : fetch(url, how))); // the bookmark could read what we may not
  await open(p, Math.max(280, Math.min(w, 2560)));
});

if (location.hash === '#grab' && !opener) neverCame();
else if (location.hash === '#grab') {
  show(h('h2', { textContent: 'Waiting for the page…' }));
  opener.postMessage('culprit-ready', '*');
  setTimeout(() => {
    if (!live) neverCame();
  }, 20000);
} else openSample(SAMPLES.find((s) => location.hash === `#${s.id}`) || SAMPLES[0]);
