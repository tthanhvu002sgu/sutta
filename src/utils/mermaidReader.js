import DOMPurify from 'dompurify';
import { useEffect } from 'react';

let library;
let diagramId = 0;

function loadMermaid() {
  library ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      suppressErrorRendering: true,
      fontFamily: 'var(--font-family)',
      themeCSS: 'text, tspan { font-family: var(--font-family) !important; }',
    });
    return mermaid;
  }).catch(error => {
    library = undefined;
    throw error;
  });
  return library;
}

function normalizePastedDiagram(source) {
  const clean = source.replace(/^[ \t\u200B\uFEFF]+/gm, indent => indent.replace(/[\u200B\uFEFF]/g, ''));
  if (!/^\s*(?:flowchart|graph)\b/i.test(clean)) return clean;

  // Keep Mermaid's straight delimiters and use typographic quotes inside labels.
  const quoteLabel = label => `"${label.replace(/"([^"]*)"/g, '“$1”').replaceAll('"', '”')}"`;
  return clean
    .replace(/\[["“]([^\]\r\n]*?)["”]\]/g, (_, label) => `[${quoteLabel(label)}]`)
    .replace(/\|["“]([^|\r\n]*?)["”]\|/g, (_, label) => `|${quoteLabel(label)}|`);
}

// Keep the preview outside innerHTML so edits, annotations and exports retain the source.
export function useMermaidReader(ref, enabled = true) {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    const previews = new WeakMap();
    let active = true;

    async function draw(host, preview) {
      const { source, fontFamily } = preview;
      const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
      if (!shadow.firstChild) shadow.append(document.createElement('slot'));
      const current = () => active && root.contains(host) && previews.get(host) === preview;
      try {
        const font = `16px ${fontFamily}`;
        const fonts = document.fonts;
        const loadingFont = fonts && !fonts.check(font, source) ? fonts.load(font, source).catch(() => []) : null;
        const mermaid = await loadMermaid();
        if (!current()) return;
        let rendered;
        try {
          rendered = await mermaid.render(`sutta-diagram-${++diagramId}`, source);
        } catch (error) {
          if (!current()) return;
          const normalized = normalizePastedDiagram(source);
          if (normalized === source) throw error;
          rendered = await mermaid.render(`sutta-diagram-${++diagramId}`, normalized);
        }
        if (!current()) return;
        // SVG images cannot inherit the document's web fonts. Keep the sanitized SVG in the shadow root.
        const fragment = DOMPurify.sanitize(rendered.svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          RETURN_DOM_FRAGMENT: true,
        });
        const svg = fragment.querySelector('svg');
        if (!svg) throw new Error('Missing Mermaid SVG');
        if (!svg.hasAttribute('aria-labelledby')) svg.setAttribute('aria-label', 'Sơ đồ Mermaid');
        Object.assign(svg.style, {
          display: 'block',
          maxWidth: svg.style.maxWidth ? `min(100%, ${svg.style.maxWidth})` : '100%',
          height: 'auto',
          margin: '1em auto',
          background: 'white',
        });
        shadow.replaceChildren(svg);
        host.dispatchEvent(new Event('diagram-layout', { bubbles: true }));
        // Re-measure labels once web fonts arrive. A slow font request needn't hold up the preview.
        loadingFont?.then(faces => {
          if (faces.length && current()) draw(host, preview);
        });
      } catch (error) {
        if (!current()) return;
        const line = error?.message?.match(/\b(?:parse|lexical) error on line (\d+)/i)?.[1];
        const message = document.createElement('small');
        message.textContent = line
          ? `Không thể hiển thị sơ đồ Mermaid. Kiểm tra cú pháp quanh dòng ${line}.`
          : 'Không thể hiển thị sơ đồ Mermaid.';
        shadow.replaceChildren(message, document.createElement('slot'));
      }
    }

    function refresh() {
      const fontFamily = getComputedStyle(root).fontFamily;
      for (const host of root.querySelectorAll('div.sutta-mermaid')) {
        const source = host.querySelector('pre > code[class~="language-mermaid" i]')?.textContent;
        const previous = previews.get(host);
        if (source !== undefined && (previous?.source !== source || previous.fontFamily !== fontFamily)) {
          const preview = { source, fontFamily };
          previews.set(host, preview);
          draw(host, preview);
        }
      }
    }

    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [ref, enabled]);
}
