// The bookmarklet. It runs on the page being debugged, copies its current HTML and CSS, and hands them to Culprit in a new tab.
// Nothing is sent to a server. Kept self-contained because it is turned into a javascript: link.
export function grab(HOME) {
  const w = window.open(HOME + '#grab', '_blank');
  const abs = (css, base) => css.replace(/url\(\s*(["']?)(?!data:|blob:|#)([^"')]+)\1\s*\)/gi, (m, q, u) => { try { return `url(${q}${new URL(u, base).href}${q})`; } catch { return m; } });
  const imports = {}; // what @import loads, as far as this page may read it
  const follow = async (s) => {
    let rules = [];
    try { rules = [...s.cssRules]; } catch { /* not allowed */ }
    for (const { styleSheet: x } of rules) if (x) { const got = await read(x); if (got.css !== undefined) imports[x.href] = got.css; }
  };
  // The text of a <style> as written, unless a script has changed its rules since.
  const written = (s) => {
    const css = s.ownerNode?.localName === 'style' ? s.ownerNode.textContent : '';
    if (!css.trim()) return null;
    const fresh = new CSSStyleSheet();
    fresh.replaceSync(css);
    return fresh.cssRules.length === [...s.cssRules].filter((r) => !r.styleSheet && r.type !== 3).length ? css : null;
  };
  const read = async (s) => {
    await follow(s);
    const name = s.href ? s.href.split(/[?#]/)[0].split('/').pop() : '';
    if (s.href) { try { const r = await fetch(s.href); if (r.ok) return { name, base: s.href, css: abs(await r.text(), s.href) }; } catch { /* not allowed, use the parsed rules */ } }
    try { return { name, base: s.href || document.baseURI, css: abs(written(s) ?? [...s.cssRules].map((r) => r.cssText).join('\n'), s.href || document.baseURI) }; } catch { return { name, missing: s.href }; }
  };
  if (!w) { alert('Culprit: please allow pop-ups for this page and click the bookmark again.'); return; }
  const to = new URL(HOME).origin;
  const copied = (async () => {
    const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])].filter((s) => !s.disabled);
    const css = await Promise.all(sheets.map(async (s) => ({ ...(await read(s)), media: s.media ? s.media.mediaText : '' })));
    const copy = document.documentElement.cloneNode(true);
    copy.querySelectorAll('style,script,noscript,link[rel~="stylesheet"]').forEach((e) => e.remove());
    copy.querySelectorAll('iframe').forEach((e) => { e.removeAttribute('src'); e.removeAttribute('srcdoc'); });
    copy.querySelectorAll('[value]:not([type=submit],[type=button],[type=reset],button)').forEach((e) => e.removeAttribute('value')); // whatever was typed into forms stays here
    copy.querySelectorAll('textarea').forEach((e) => { e.textContent = ''; });
    let b = copy.querySelector('base');
    if (!b) { b = document.createElement('base'); copy.querySelector('head').prepend(b); }
    b.href = document.baseURI;
    return { culprit: 1, imports, shadow: [...document.querySelectorAll('*')].some((e) => e.shadowRoot), quirks: document.compatMode === 'BackCompat', width: innerWidth, html: '<!doctype html>' + copy.outerHTML, css };
  })();
  // Listen right away: the new tab can be ready before a slow stylesheet has been read.
  addEventListener('message', async function hi(e) {
    if (e.origin !== to || e.data !== 'culprit-ready') return;
    removeEventListener('message', hi);
    w.postMessage(await copied, to);
  });
}
export const bookmarklet = (home) => 'javascript:' + encodeURIComponent(`(${grab})(${JSON.stringify(home)})`); // encoded, because a link loses its line breaks
