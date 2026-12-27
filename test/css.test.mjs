import test from 'node:test';
import assert from 'node:assert/strict';
import { ddmin } from '../src/engine.js';
import { parseCss, blank, spread } from '../src/css.js';

const list = (css) => parseCss(css).map((d) => `${d.selector}|${d.prop}|${d.value}${d.important ? '!' : ''}`);

test('plain rules, missing last semicolon, important', () => {
  assert.deepEqual(list('a{color:red;width:1px}\nb { margin : 0 auto !important ; }'), ['a|color|red', 'a|width|1px', 'b|margin|0 auto!']);
});
test('semicolons and braces inside strings, urls and comments do not split', () => {
  assert.deepEqual(list(`a{content:"};{";background:url(data:image/png;base64,AA==);/* x:y; } */color:red}`),
    ['a|content|"};{"', 'a|background|url(data:image/png;base64,AA==)', 'a|color|red']);
});
test('media and supports are entered, keyframes and font-face are not', () => {
  const d = parseCss('@charset "utf-8";@media (max-width:9px){@supports (display:grid){a{width:1px}}}@keyframes k{from{left:0}to{left:1px}}@font-face{font-family:x;src:url(x)}b{top:0}');
  assert.deepEqual(d.map((x) => x.prop), ['width', 'top']);
  assert.deepEqual(d[0].at, ['@media (max-width:9px)', '@supports (display:grid)']);
});
test('nesting', () => {
  assert.deepEqual(list('.a{color:red;&:hover{color:blue}.b,.c{top:0}> p{left:0}@media print{right:0}}'),
    ['.a|color|red', '.a:hover|color|blue', '.a .b, .a .c|top|0', '.a > p|left|0', '.a|right|0']);
});
test('custom properties, including empty and braced values', () => {
  assert.deepEqual(list('a{--x:{a:b;c:d};--y: ;--Z:1px;width:var(--Z)}').map((s) => s.split('|')[1]), ['--x', '--y', '--Z', 'width']);
});
test('broken input neither hangs nor throws, and later rules survive a stray brace', () => {
  for (const s of ['a{', 'a{b', '}', 'a{x:"', '/*', 'a{x:url(', '@media{', 'a{b:c}}d{e:f}']) assert.ok(Array.isArray(parseCss(s)), s);
  assert.deepEqual(list('a{b:c}}d{e:f}'), ['a|b|c', 'd|e|f']);
});
test('blanking keeps length, lines and every other declaration', () => {
  const css = 'a{\n  color:red;\n  width:\n 1px;\n  top:0\n}';
  const d = parseCss(css);
  const out = blank(css, [d[1]]);
  assert.equal(out.length, css.length);
  assert.equal(out.split('\n').length, css.split('\n').length);
  assert.deepEqual(parseCss(out).map((x) => [x.prop, x.line]), [['color', 2], ['top', 5]]);
  assert.deepEqual(d.map((x) => x.line), [2, 3, 5]);
});

test('spreading out minified css keeps every declaration', () => {
  const css = `@charset "UTF-8";/*! a;b{} */` + `:root{--x:1;--u:url(data:image/svg+xml;base64,AA==)}.a:not(.b){content:";}";background:url("a;b.png");width:calc(1px + (2px*3))}@media (min-width:10px){.c\\;d{color:red;margin:0!important}}`.repeat(3);
  const pick = (d) => [d.selector, d.prop, d.value, d.important, d.at.join()];
  const wide = spread(css);
  assert.deepEqual(parseCss(wide).map(pick), parseCss(css).map(pick));
  assert.ok(new Set(parseCss(wide).map((d) => d.line)).size === parseCss(css).length);
  assert.equal(spread('.a { color: red; }'), '.a { color: red; }');
});
test('delta debugging keeps exactly the items that matter together', async () => {
  const items = Array.from({ length: 200 }, (_, i) => i);
  assert.deepEqual(await ddmin(items, async (x) => x.includes(17) && x.includes(180)), [17, 180]);
});

test('shrunk and moved away are told apart', async () => {
  const { why } = await import('../src/why.js');
  const say = (value, prop = 'transform') => why({ prop, value, selector: '.a' }, 'missing', 'x');
  for (const v of ['scale(0)', 'scaleY(0)', 'rotate(9deg) scale(0, 1)']) assert.match(say(v), /shrunk/);
  for (const v of ['translate(-100%, 0)', 'translateX(-900px)', 'scale(0.5) translateX(-900px)']) assert.match(say(v), /moved/);
  assert.match(say('0', 'scale'), /shrunk/);
});
