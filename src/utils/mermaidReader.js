import { useEffect } from 'react';

let library;
let diagramId = 0;

function loadMermaid() {
  library ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true });
    return mermaid;
  }).catch(error => {
    library = undefined;
    throw error;
  });
  return library;
}

// Keep the preview outside innerHTML so edits, annotations and exports retain the source.
export function useMermaidReader(ref, enabled = true) {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    const sources = new WeakMap();
    let active = true;

    async function draw(host, source) {
      const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
      shadow.replaceChildren(document.createElement('slot'));
      const current = () => active && root.contains(host) && sources.get(host) === source;
      try {
        const mermaid = await loadMermaid();
        if (!current()) return;
        const { svg } = await mermaid.render(`sutta-diagram-${++diagramId}`, source);
        if (!current()) return;
        const image = new Image();
        image.alt = 'Sơ đồ Mermaid';
        image.style.cssText = 'display:block;max-width:100%;height:auto;margin:1em auto;background:white';
        image.onload = () => host.dispatchEvent(new Event('diagram-layout', { bubbles: true }));
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        shadow.replaceChildren(image);
      } catch {
        if (!current()) return;
        const message = document.createElement('small');
        message.textContent = 'Không thể hiển thị sơ đồ Mermaid.';
        shadow.replaceChildren(message, document.createElement('slot'));
      }
    }

    function refresh() {
      for (const host of root.querySelectorAll('div.sutta-mermaid')) {
        const source = host.querySelector('pre > code[class~="language-mermaid" i]')?.textContent;
        if (source !== undefined && sources.get(host) !== source) {
          sources.set(host, source);
          draw(host, source);
        }
      }
    }

    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [ref, enabled]);
}
