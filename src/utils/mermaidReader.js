import DOMPurify from 'dompurify';
import { useEffect } from 'react';
import { codeBlockText } from './markdownHtml.js';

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

function openDiagram(svg) {
  const dialog = document.createElement('dialog');
  dialog.className = 'diagram-viewer';
  dialog.setAttribute('aria-label', 'Xem sơ đồ Mermaid');
  const toolbar = document.createElement('div');
  const viewport = document.createElement('div');
  viewport.className = 'diagram-viewport';
  viewport.tabIndex = 0;
  const canvas = document.createElement('div');
  // Isolate Mermaid's styles and marker IDs from the page and the inline preview.
  const copy = svg.cloneNode(true);
  canvas.attachShadow({ mode: 'open' }).append(copy);
  viewport.append(canvas);
  dialog.append(toolbar, viewport);

  function button(text, label, action) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn btn-sm';
    control.textContent = text;
    control.setAttribute('aria-label', label);
    control.onclick = action;
    toolbar.append(control);
    return control;
  }

  let scale = 1;
  const smaller = button('−', 'Thu nhỏ', () => resize(scale / 1.3));
  const larger = button('+', 'Phóng to', () => resize(scale * 1.3));
  button('Vừa khung', 'Vừa khung', () => resize(fit()));
  button('Đóng', 'Đóng', () => dialog.close()).autofocus = true;
  dialog.onclick = event => {
    if (event.target === dialog) dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  const box = svg.viewBox.baseVal;
  const width = box.width || svg.clientWidth;
  const height = box.height || svg.clientHeight;
  const fit = () => Math.min(viewport.clientWidth / width, viewport.clientHeight / height);
  function resize(next) {
    scale = Math.max(Math.min(fit(), 0.25), Math.min(next, 5));
    smaller.disabled = scale <= Math.min(fit(), 0.25);
    larger.disabled = scale >= 5;
    Object.assign(copy.style, { maxWidth: 'none', margin: 'auto', width: `${width * scale}px` });
  }
  resize(Math.max(1.25, fit()));
  return dialog;
}

// Keep the preview outside innerHTML so edits, annotations and exports retain the source.
export function useMermaidReader(ref, enabled = true) {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    const previews = new WeakMap();
    let viewer;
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
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.title = 'Phóng to sơ đồ';
        trigger.setAttribute('aria-label', trigger.title);
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.style.cssText = 'display:block;width:100%;padding:0;border:0;background:none;font:inherit;cursor:zoom-in';
        trigger.onclick = event => {
          event.stopPropagation();
          viewer = openDiagram(svg);
          viewer.addEventListener('close', () => { viewer = null; }, { once: true });
        };
        trigger.append(svg);
        shadow.replaceChildren(trigger);
        host.dispatchEvent(new Event('diagram-layout', { bubbles: true }));
        // Re-measure labels once web fonts arrive. A slow font request needn't hold up the preview.
        loadingFont?.then(faces => {
          if (faces.length && current()) draw(host, preview);
        });
      } catch (error) {
        if (!current()) return;
        const line = error?.message?.match(/\b(?:parse|lexical) error on line (\d+)/i)?.[1];
        const message = document.createElement('small');
        if (line) {
          message.textContent = `Không thể hiển thị sơ đồ Mermaid. Kiểm tra cú pháp quanh dòng ${line}.`;
        } else if (error?.name === 'UnknownDiagramError' || error?.message?.includes('No diagram type detected')) {
          message.textContent = 'Không nhận ra loại sơ đồ Mermaid. Kiểm tra dòng đầu tiên, ví dụ “flowchart TD”.';
        } else if (/dynamically imported module|module script|loading chunk/i.test(error?.message)) {
          message.textContent = 'Không tải được thư viện Mermaid. Kiểm tra kết nối mạng và tải lại trang.';
        } else {
          message.textContent = `Không thể hiển thị sơ đồ Mermaid. ${error?.message?.split('\n')[0] || ''}`.trim();
        }
        shadow.replaceChildren(message, document.createElement('slot'));
      }
    }

    function refresh() {
      const fontFamily = getComputedStyle(root).fontFamily;
      for (const host of root.querySelectorAll('div.sutta-mermaid')) {
        const code = host.querySelector('pre > code[class~="language-mermaid" i]');
        if (!code) continue;
        const source = codeBlockText(code);
        const previous = previews.get(host);
        if (previous?.source !== source || previous.fontFamily !== fontFamily) {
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
      viewer?.close();
      observer.disconnect();
    };
  }, [ref, enabled]);
}
