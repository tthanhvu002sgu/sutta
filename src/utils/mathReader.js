import { useEffect } from 'react';
import { mathChain, drawChain } from './mathChain.js';

// Shadow DOM keeps generated MathML out of saved HTML and annotation offsets.
export function useMathReader(ref, enabled) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    const rendered = new WeakMap();
    let active = true;
    async function refresh() {
      const hosts = root.querySelectorAll('span.sutta-math');
      if (!hosts.length) return;
      let katex;
      let changed = false;
      for (const host of hosts) {
        const source = host.textContent;
        if (rendered.get(host) === source || !root.contains(host)) continue;
        rendered.set(host, source);
        const displayMode = host.classList.contains('display');
        const delimiter = displayMode ? '$$' : '$';
        const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
        const preview = document.createElement('span');
        if (source.startsWith(delimiter) && source.endsWith(delimiter)) {
          const tex = source.slice(delimiter.length, -delimiter.length);
          const parts = displayMode && mathChain(tex);
          if (parts) {
            drawChain(parts, preview);
          } else {
            try {
              katex ??= (await import('katex')).default;
              if (!active) return;
              if (source !== host.textContent) continue;
              katex.render(tex, preview, {
                displayMode, output: 'mathml', strict: 'ignore', trust: false,
              });
            } catch {
              // Leave incomplete expressions readable while editing.
            }
          }
        }
        shadow.replaceChildren(preview.firstChild ? preview : document.createElement('slot'));
        changed = true;
      }
      if (changed) root.dispatchEvent(new Event('diagram-layout', { bubbles: true }));
    }
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [ref, enabled]);
}
