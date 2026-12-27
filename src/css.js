// Finds every declaration in a stylesheet and remembers exactly where it sits in the source,
// so a declaration can be switched off by blanking its characters. Nothing else in the file moves.

// Blocks whose contents are ordinary rules. Everything else starting with @ (keyframes, font-face, page…) is left alone.
const GROUPING = /^@(media|supports|layer|container|scope|starting-style|document|-moz-document)\b/i;

export function parseCss(css) {
  const decls = [];
  const n = css.length;
  let i = 0;

  const skipComment = () => {
    const end = css.indexOf('*/', i + 2);
    i = end < 0 ? n : end + 2;
  };
  const skipString = () => {
    const quote = css[i++];
    while (i < n && css[i] !== quote) {
      if (css[i] === '\n') return; // an unclosed string ends at the line break
      i += css[i] === '\\' ? 2 : 1;
    }
    i++;
  };
  const skipBalanced = () => {
    // i is on an opening bracket
    const stack = [];
    const close = { '(': ')', '[': ']', '{': '}' };
    if (css[i] === '(' && /url$/i.test(css.slice(Math.max(0, i - 3), i)) && !/^\(\s*["']/.test(css.slice(i, i + 40))) {
      while (i < n && css[i] !== ')') i += css[i] === '\\' ? 2 : 1;
      i++;
      return;
    }
    while (i < n) {
      const c = css[i];
      if (c === '/' && css[i + 1] === '*') { skipComment(); continue; }
      if (c === '"' || c === "'") { skipString(); continue; }
      if (c === '\\') { i += 2; continue; }
      if (c === '(' && stack.length && /url$/i.test(css.slice(Math.max(0, i - 3), i))) { skipBalanced(); continue; }
      if (close[c]) stack.push(close[c]);
      else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) { i++; return; } }
      i++;
    }
  };

  // Reads one prelude or declaration. Stops on ; { or } at the top level.
  const readChunk = () => {
    const start = i;
    while (i < n) {
      const c = css[i];
      if (c === '/' && css[i + 1] === '*') skipComment();
      else if (c === '"' || c === "'") skipString();
      else if (c === '\\') i += 2;
      else if (c === '(' || c === '[') skipBalanced();
      else if (c === '{' && /^\s*--[\w-]*\s*:/.test(css.slice(start, i))) skipBalanced(); // --x: { … }
      else if (c === ';' || c === '{' || c === '}') break;
      else i++;
    }
    return css.slice(start, i);
  };

  const block = (selector, at, rule) => {
    while (i < n) {
      if (/\s/.test(css[i])) { i++; continue; }
      if (css[i] === '/' && css[i + 1] === '*') { skipComment(); continue; }
      if (css.startsWith('<!--', i)) { i += 4; continue; }
      if (css.startsWith('-->', i)) { i += 3; continue; }
      if (css[i] === '}') { i++; return; }
      if (css[i] === ';') { i++; continue; }
      const start = i;
      const text = readChunk();
      const stop = css[i];
      if (stop === '{') {
        i++;
        const prelude = clean(text);
        if (prelude[0] !== '@') {
          const nested = selector ? nest(selector, prelude) : prelude;
          block(nested, at, { start, id: start });
        } else if (GROUPING.test(prelude)) {
          block(selector, [...at, prelude], rule);
        } else {
          i--;
          skipBalanced();
        }
        continue;
      }
      if (stop === ';') i++;
      const colon = text.indexOf(':');
      if (!selector || text[0] === '@' || colon < 1) continue;
      const prop = clean(text.slice(0, colon));
      if (!/^-{0,2}[a-z_][\w-]*$/i.test(prop) && !prop.startsWith('--')) continue;
      const raw = clean(text.slice(colon + 1));
      const important = /!\s*important$/i.test(raw);
      decls.push({
        start, end: i, rule: rule.id, selector, at,
        prop: prop.startsWith('--') ? prop : prop.toLowerCase(),
        value: raw.replace(/\s*!\s*important$/i, ''), important,
      });
    }
  };
  while (i < n) block('', [], null); // a stray } at the top level must not end the parse
  let line = 1, at = 0;
  for (const d of decls) {
    for (; at < d.start; at++) if (css[at] === '\n') line++;
    d.line = line;
  }
  return decls;
}

const clean = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();

function nest(parent, child) {
  const p = parent.includes(',') ? `:is(${parent})` : parent;
  return child.includes('&') ? child.replaceAll('&', p) : /^[>+~]/.test(child) ? `${p} ${child}` : `${p} ${child.replace(/,\s*/g, `, ${p} `)}`;
}

// Minified CSS gets one declaration per line, so that "line 812" means something. Only adds white space between statements.
export function spread(css) {
  if (css.length < 400 || css.length / css.split('\n').length < 200) return css;
  let depth = 0, out = '';
  // Comments, strings, brackets and escapes are copied whole.
  for (const [t] of css.matchAll(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\([^)"']*\)|\\[\s\S]|[^\\]/g)) {
    if (t === '}') { depth = Math.max(0, depth - 1); out = out.trimEnd() + '\n' + '  '.repeat(depth) + '}\n' + '  '.repeat(depth); continue; }
    out += t;
    if (t === '{') depth++;
    if (t === '{' || t === ';') out += '\n' + '  '.repeat(depth);
  }
  return out;
}

// The stylesheet with the given declarations replaced by spaces. Line numbers and offsets stay the same.
export function blank(css, decls) {
  if (!decls.length) return css;
  const sorted = [...decls].sort((a, b) => a.start - b.start);
  let out = '', from = 0;
  for (const d of sorted) {
    out += css.slice(from, d.start) + css.slice(d.start, d.end).replace(/[^\n]/g, ' ');
    from = d.end;
  }
  return out + css.slice(from);
}
