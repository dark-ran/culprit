// The bookmarklet. It runs on the page being debugged, copies its current HTML and CSS, and hands them to Culprit in a new tab.
// Nothing is sent to a server. Kept self-contained because it is turned into a javascript: link.
export function grab(HOME) {
  const w = window.open(HOME + '#grab', '_blank');
  const abs = (css, base) => css.replace(/url\(\s*(["']?)(?!data:|blob:|#)([^"')]+)\1\s*\)/gi, (m, q, u) => { try { return `url(${q}${new URL(u, base).href}${q})`; } catch { return m; } });
  const read = async (s) => {
    const name = s.href ? s.href.split(/[?#]/)[0].split('/').pop() : '';
    if (s.href) { try { const r = await fetch(s.href); if (r.ok) return { name, base: s.href, css: abs(await r.text(), s.href) }; } catch { /* not allowed, use the parsed rules */ } }
    try { return { name, css: abs([...s.cssRules].map((r) => r.cssText).join('\n'), s.href || location.href) }; } catch { return { name, missing: s.href }; }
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
    return { culprit: 1, quirks: document.compatMode === 'BackCompat', width: innerWidth, html: '<!doctype html>' + copy.outerHTML, css };
  })();
  // Listen right away: the new tab can be ready before a slow stylesheet has been read.
  addEventListener('message', async function hi(e) {
    if (e.origin !== to || e.data !== 'culprit-ready') return;
    removeEventListener('message', hi);
    w.postMessage(await copied, to);
  });
}
export const bookmarklet = (home) => 'javascript:' + encodeURIComponent(`(${grab})(${JSON.stringify(home)})`); // encoded, because a link loses its line breaks
