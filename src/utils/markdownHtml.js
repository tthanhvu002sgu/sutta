// Markdown <-> HTML utilities that support both Markdown and plain-text suttas
// while preserving inline <mark data-annotation-id="..." class="annotated"> tags.

export function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSafeUrl(url) {
  const trimmed = (url || '').trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/')
  );
}

/**
 * Format inline Markdown syntax inside an HTML fragment while preserving
 * existing HTML tags (such as <mark class="annotated">, <em>, <strong>, <code>).
 */
export function formatInlineMarkdownInHtml(html) {
  if (!html) return '';

  // Fast exit when there are no inline markdown trigger characters
  if (!/[$*_~`[\]\\]|&lt;br\s*\/?&gt;/i.test(html)) {
    return html;
  }

  const protectedChunks = [];
  const stash = (chunk) => {
    const idx = protectedChunks.length;
    protectedChunks.push(chunk);
    return `\uE000${idx}\uE001`;
  };

  // 1. Protect existing <code>...</code> and <a ...>...</a> blocks so we never double-parse them
  let work = html.replace(/<(code|pre|a)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => stash(m));

  // Keep TeX intact across edits. The reader draws the preview in a shadow root.
  work = work.replace(/<span class="sutta-math(?: display)?">[^<]*<\/span>/g, stash);
  work = work.replace(/^\s*\$\$((?:(?:<br\s*\/?>)|[^<$])+)\$\$\s*$/i, (full, body) => {
    if (body.includes('\uE000') || !body.trim()) return full;
    return stash('<span class="sutta-math display">$$' + body.replace(/<br\s*\/?>/gi, ' ').trim() + '$$</span>');
  });
  work = work.replace(/\\<br\s*\/?>/gi, '<br>');
  work = work.replace(/<[^>]+>/g, stash);
  work = work.replace(/`([^`\n]+)`/g, (_, code) => stash('<code>' + code + '</code>'));
  work = work.replace(/(?<![\\$])(\${1,2})(?![\s$])([^$<\n]+?)(?<![\s\\])\1(?![$\d])/g,
    (full, delimiter, body) => {
      if (body.includes('\uE000')) return full;
      const cls = delimiter === '$$' ? 'sutta-math display' : 'sutta-math';
      return stash('<span class="' + cls + '">' + full + '</span>');
    });

  work = work.replace(/\\?&lt;br\s*\/?&gt;/gi, '<br>');

  // Protect escaped markdown punctuation
  work = work.replace(/\\([*_~`[\]\\>#-])/g, (_, ch) => stash(ch));

  // 5. Links: [label](url)
  work = work.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label, url) => {
    if (!isSafeUrl(url) || url.includes('\uE000')) return full;
    const open = `<a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">`;
    return stash(open) + label + stash('</a>');
  });

  // 6. Bold + Italic: ***text***
  work = work.replace(/\*\*\*(?!\s)([\s\S]+?)(?<!\s)\*\*\*/g, '<strong><em>$1</em></strong>');

  // 7. Bold: **text** (supports nested *italic* inside)
  work = work.replace(/\*\*(?!\s)([\s\S]+?)(?<!\s)\*\*/g, '<strong>$1</strong>');

  // 8. Bold with underscores: __text__ (word-boundary guarded)
  work = work.replace(/(^|[^\p{L}\p{N}_])__(?!\s)([\s\S]+?)(?<!\s)__(?=[^\p{L}\p{N}_]|$)/gu, '$1<strong>$2</strong>');

  // 9. Italic: *text* (does not match lone asterisks or spaces around *)
  work = work.replace(/(?<!\*)\*(?!\s|\*)([^*\n]+?)(?<!\s)\*(?!\*)/g, '<em>$1</em>');

  // 10. Italic with underscores: _text_ (word-boundary guarded so snake_case stays plain)
  work = work.replace(/(^|[^\p{L}\p{N}_])_(?!\s|_)([^_\n]+?)(?<!\s)_(?=[^\p{L}\p{N}_]|$)/gu, '$1<em>$2</em>');

  // 11. Strikethrough: ~~text~~
  work = work.replace(/~~(?!\s)([\s\S]+?)(?<!\s)~~/g, '<del>$1</del>');

  // Restore protected chunks (run twice in case a link/code contained stashed tags)
  for (let pass = 0; pass < 3; pass++) {
    if (!work.includes('\uE000')) break;
    work = work.replace(/\uE000(\d+)\uE001/g, (_, i) => protectedChunks[Number(i)]);
  }

  return work;
}

function isHorizontalRule(text) {
  return /^(?:[-*_]\s*){3,}$/.test(text.trim());
}

function isTableRow(text) {
  const t = text.trim();
  return t.includes('|') && /^\|?.+\|.+\|?$/.test(t);
}

function isTableSeparator(text) {
  const t = text.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(t);
}

function splitTableCells(rowHtml, separator) {
  let trimmed = rowHtml.trim();
  if (separator === '|') trimmed = trimmed.replace(/^\||\|$/g, '');
  return trimmed.split(separator).map((cell) => formatInlineMarkdownInHtml(cell.trim()));
}

function buildTableHtml(headerHtml, bodyRowsHtml, separator = '|') {
  const headers = splitTableCells(headerHtml, separator);
  const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`;
  const tbody = bodyRowsHtml.length
    ? `<tbody>${bodyRowsHtml
        .map((r) => `<tr>${splitTableCells(r, separator).map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody>`
    : '';
  return `<div class="sutta-table-wrap"><table class="sutta-table">${thead}${tbody}</table></div>`;
}

// contentEditable may split a marker across inline elements or use a nonbreaking space.
function stripLeadingMarkerHtml(block, pattern) {
  let remaining = block.textContent.match(pattern)?.[0].length || 0;
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  while (remaining > 0 && walker.nextNode()) {
    const text = walker.currentNode;
    const count = Math.min(remaining, text.length);
    text.deleteData(0, count);
    remaining -= count;
  }
  return block.innerHTML.trim();
}

// Tables copied from a rendered page use tabs instead of Markdown pipes.
function pastedBlock(first, start, read) {
  if (first.includes('\t')) {
    const width = first.split('\t').length;
    const rows = [];
    let row;
    while ((row = read(start + rows.length + 1)) && row.split('\t').length === width) {
      rows.push(row);
    }
    if (rows.length >= 2) return { html: buildTableHtml(first, rows, '\t'), end: start + rows.length };
  }
  if (!first.startsWith('$$') || first.slice(2).includes('$') || first.includes('<')) return null;
  const lines = [first.slice(2).trim()];
  for (let j = start + 1; ; j++) {
    const line = read(j);
    if (line == null || line.includes('<') || line.startsWith('```')) return null;
    if (line.endsWith('$$') && !line.slice(0, -2).includes('$')) {
      lines.push(line.slice(0, -2));
      const body = lines.join(' ').trim();
      if (!body) return null;
      const source = '$$' + body + '$$';
      return { html: '<p class="sutta-paragraph">' + formatInlineMarkdownInHtml(source) + '</p>', end: j };
    }
    if (line.includes('$')) return null;
    lines.push(line);
  }
}

/**
 * Convert raw plain text or Markdown text (e.g. from UploadModal) to semantic HTML.
 * - When enableMarkdown is true: parses Markdown blocks & inline syntax, while keeping
 *   single-newline plain paragraphs separate so non-MD .txt suttas work identically.
 * - When enableMarkdown is false: only treats # lines as headings, everything else as plain <p>.
 */
export function textToHtml(text, { enableMarkdown = true } = {}) {
  if (!text || !text.trim()) {
    return '<p class="sutta-paragraph"><br/></p>';
  }

  const rawLines = text.replace(/\r\n?/g, '\n').split('\n');

  if (!enableMarkdown) {
    const out = [];
    let inMermaidBlock = false;
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (inMermaidBlock || isMermaidFence(trimmed)) {
        out.push(`<p class="sutta-paragraph">${escapeHtml(line)}</p>`);
        if (trimmed.startsWith('```')) inMermaidBlock = !inMermaidBlock;
        continue;
      }
      if (!trimmed) continue;
      if (trimmed.startsWith('#')) {
        out.push(`<h2>${escapeHtml(trimmed.replace(/^#+\s*/, ''))}</h2>`);
      } else {
        out.push(`<p class="sutta-paragraph">${escapeHtml(trimmed)}</p>`);
      }
    }
    return out.join('') || '<p class="sutta-paragraph"><br/></p>';
  }

  // Convert each raw line into a temporary <p> or pass through the unified block parser
  const out = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length) i++; // skip closing ```
      out.push(fencedBlock(trimmed, codeLines));
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(trimmed)) {
      out.push('<hr class="sutta-hr" />');
      i++;
      continue;
    }

    // Headings # .. ######
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length));
      // Use h2 for top-level # inside body since page already has h1.sutta-title
      const tag = level === 1 ? 'h2' : `h${level}`;
      out.push(`<${tag}>${formatInlineMarkdownInHtml(escapeHtml(headingMatch[2].trim()))}</${tag}>`);
      i++;
      continue;
    }

    if (trimmed.startsWith('$$') || trimmed.includes('\t')) {
      const block = pastedBlock(escapeHtml(trimmed), i, j => rawLines[j] == null ? null : escapeHtml(rawLines[j].trim()));
      if (block) {
        out.push(block.html);
        i = block.end + 1;
        continue;
      }
    }

    // GFM Table
    if (
      isTableRow(trimmed) &&
      i + 1 < rawLines.length &&
      isTableSeparator(rawLines[i + 1])
    ) {
      const headerHtml = escapeHtml(trimmed);
      i += 2;
      const bodyRows = [];
      while (i < rawLines.length && rawLines[i].trim() && isTableRow(rawLines[i])) {
        bodyRows.push(escapeHtml(rawLines[i].trim()));
        i++;
      }
      out.push(buildTableHtml(headerHtml, bodyRows));
      continue;
    }

    // Blockquote >
    if (/^>\s?/.test(trimmed)) {
      const quoteParas = [];
      while (i < rawLines.length && /^>\s?/.test(rawLines[i].trim())) {
        const content = rawLines[i].trim().replace(/^>\s?/, '');
        if (content) {
          quoteParas.push(`<p>${formatInlineMarkdownInHtml(escapeHtml(content))}</p>`);
        }
        i++;
      }
      if (quoteParas.length > 0) {
        out.push(`<blockquote class="sutta-blockquote">${quoteParas.join('')}</blockquote>`);
      }
      continue;
    }

    // Unordered list (- , * , + )
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < rawLines.length && /^[-*+]\s+/.test(rawLines[i].trim())) {
        const content = rawLines[i].trim().replace(/^[-*+]\s+/, '');
        items.push(`<li>${formatInlineMarkdownInHtml(escapeHtml(content))}</li>`);
        i++;
      }
      out.push(`<ul class="sutta-list">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < rawLines.length && /^\d+\.\s+/.test(rawLines[i].trim())) {
        const content = rawLines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(`<li>${formatInlineMarkdownInHtml(escapeHtml(content))}</li>`);
        i++;
      }
      out.push(`<ol class="sutta-list">${items.join('')}</ol>`);
      continue;
    }

    // Standard paragraph (works for both Markdown and plain text)
    out.push(`<p class="sutta-paragraph">${formatInlineMarkdownInHtml(escapeHtml(trimmed))}</p>`);
    i++;
  }

  return out.join('') || '<p class="sutta-paragraph"><br/></p>';
}

// Rich-text editors can store several source lines in a single block.
export function codeBlockText(node) {
  if (!node.querySelector?.('br')) return node.textContent || '';
  const copy = node.cloneNode(true);
  copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  return copy.textContent;
}

/**
 * Transform an existing HTML string (such as sutta.htmlContent already stored in IndexedDB)
 * so any raw Markdown blocks or inline syntax render cleanly, while preserving:
 * - plain-text non-Markdown content untouched
 * - all <mark data-annotation-id="..." class="annotated"> tags
 * - existing semantic HTML elements
 */
export function renderMarkdownInHtml(html) {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return formatInlineMarkdownInHtml(html);
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Previously saved rich-text pastes can nest paragraphs inside a wrapper
  // or split one formula over styled spans. Preserve any annotation markup.
  if (html.includes('$$')) {
    for (const el of doc.body.querySelectorAll('p, div, td, li')) {
      if (el.closest('pre, code, .sutta-mermaid') || el.querySelector('p, div, table, ul, ol, mark, code, a, img, .sutta-math')) continue;
      const source = el.textContent.trim();
      if (/^\$\$[^$]+\$\$$/.test(source) && el.children.length && !el.querySelector(':not(span, b, i, strong, em, br, font)')) {
        el.querySelectorAll('br').forEach(br => br.replaceWith(' '));
        el.textContent = el.textContent.trim();
      }
      if (el.parentElement !== doc.body && /^\$\$[^$]+\$\$$/.test(source) && !el.children.length) {
        el.innerHTML = formatInlineMarkdownInHtml(el.innerHTML);
      }
    }
  }
  // The first line typed into an empty editor may have no paragraph wrapper.
  // Keep adjacent inline elements (especially annotations) on that same line.
  const nodes = [];
  let paragraph;
  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE || node.matches?.('strong, b, em, i, span, mark, a, code, del, u')) {
      if (!paragraph) {
        if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) continue;
        paragraph = doc.createElement('p');
        nodes.push(paragraph);
      }
      paragraph.append(node);
    } else {
      if (!paragraph || node.nodeName !== 'BR') nodes.push(node);
      paragraph = null;
    }
  }
  const out = [];

  const isSimpleBlock = (node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = node.tagName;
    if (tag !== 'P' && tag !== 'DIV') return false;
    return !node.querySelector('p, div, blockquote, ul, ol, table, pre, hr, h1, h2, h3, h4');
  };

  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i];

    if (node.nodeType !== Node.ELEMENT_NODE) {
      i++;
      continue;
    }

    const tag = node.tagName;

    // Headings: format inline markdown inside existing <h1>..<h6>
    if (/^H[1-6]$/.test(tag)) {
      const lower = tag.toLowerCase();
      out.push(`<${lower}>${formatInlineMarkdownInHtml(node.innerHTML)}</${lower}>`);
      i++;
      continue;
    }

    // Already structured blocks: preserve structure, format inline markdown in non-code children
    if (tag === 'PRE' || tag === 'HR' || tag === 'TABLE') {
      if (tag === 'TABLE') {
        for (const cell of node.querySelectorAll('th, td')) {
          if (/&lt;br\s*\/?&gt;|\\<br\s*\/?>/i.test(cell.innerHTML)) {
            cell.innerHTML = formatInlineMarkdownInHtml(cell.innerHTML);
          }
        }
      }
      if (tag === 'PRE' && node.querySelector('code.language-mermaid')) {
        out.push(`<div class="sutta-mermaid">${node.outerHTML}</div>`);
      } else {
        out.push(node.outerHTML);
      }
      i++;
      continue;
    }

    if (tag === 'BLOCKQUOTE' || tag === 'UL' || tag === 'OL') {
      const clone = node.cloneNode(true);
      clone.querySelectorAll('p, li').forEach((el) => {
        el.innerHTML = formatInlineMarkdownInHtml(el.innerHTML);
      });
      if (!clone.querySelector('p, li')) {
        clone.innerHTML = formatInlineMarkdownInHtml(clone.innerHTML);
      }
      out.push(clone.outerHTML);
      i++;
      continue;
    }

    if (!isSimpleBlock(node)) {
      out.push(node.outerHTML);
      i++;
      continue;
    }

    const text = (node.textContent || '').trim();
    const inner = node.innerHTML.trim();

    // Empty paragraph (e.g. <p><br/></p>)
    if (!text) {
      out.push(node.outerHTML);
      i++;
      continue;
    }

    // A fence may share a paragraph with the diagram and its closing fence.
    if (text.startsWith('```')) {
      const codeLines = [];
      let lines = codeBlockText(nodes[i++]).split(/\r?\n/);
      const fence = lines.shift().trim();
      let rest = '';
      while (true) {
        const end = lines.findIndex(line => line.trimStart().startsWith('```'));
        if (end !== -1) {
          codeLines.push(...lines.slice(0, end));
          rest = lines.slice(end + 1).join('\n');
          break;
        }
        codeLines.push(...lines);
        if (i === nodes.length) break;
        lines = codeBlockText(nodes[i++]).split(/\r?\n/);
      }
      out.push(fencedBlock(fence, codeLines));
      if (rest.trim()) out.push(textToHtml(rest));
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(text)) {
      out.push('<hr class="sutta-hr" />');
      i++;
      continue;
    }

    // Markdown heading inside <p> / <div>
    const headingMatch = text.match(/^(#{1,6})\s+/);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length));
      const hTag = level === 1 ? 'h2' : `h${level}`;
      const stripped = stripLeadingMarkerHtml(node, /^\s*#{1,6}\s+/);
      out.push(`<${hTag}>${formatInlineMarkdownInHtml(stripped)}</${hTag}>`);
      i++;
      continue;
    }

    if (inner.startsWith('$$') || text.includes('\t')) {
      const block = pastedBlock(inner, i, j => nodes[j] && isSimpleBlock(nodes[j]) ? nodes[j].innerHTML.trim() : null);
      if (block) {
        out.push(block.html);
        i = block.end + 1;
        continue;
      }
    }

    // GFM Table across consecutive simple blocks
    if (
      isTableRow(text) &&
      i + 1 < nodes.length &&
      isSimpleBlock(nodes[i + 1]) &&
      isTableSeparator(nodes[i + 1].textContent || '')
    ) {
      const headerHtml = inner;
      i += 2;
      const bodyRows = [];
      while (
        i < nodes.length &&
        isSimpleBlock(nodes[i]) &&
        isTableRow(nodes[i].textContent || '')
      ) {
        bodyRows.push(nodes[i].innerHTML.trim());
        i++;
      }
      out.push(buildTableHtml(headerHtml, bodyRows));
      continue;
    }

    // Blockquote across consecutive simple blocks starting with >
    if (/^>\s?/.test(text)) {
      const quoteParas = [];
      while (
        i < nodes.length &&
        isSimpleBlock(nodes[i]) &&
        /^>\s?/.test((nodes[i].textContent || '').trim())
      ) {
        const qInner = stripLeadingMarkerHtml(nodes[i], /^\s*>\s?/);
        if (qInner.trim()) {
          quoteParas.push(`<p>${formatInlineMarkdownInHtml(qInner)}</p>`);
        }
        i++;
      }
      if (quoteParas.length > 0) {
        out.push(`<blockquote class="sutta-blockquote">${quoteParas.join('')}</blockquote>`);
      }
      continue;
    }

    // Unordered list across consecutive simple blocks
    if (/^[-*+]\s+/.test(text)) {
      const items = [];
      while (
        i < nodes.length &&
        isSimpleBlock(nodes[i]) &&
        /^[-*+]\s+/.test((nodes[i].textContent || '').trim())
      ) {
        const liInner = stripLeadingMarkerHtml(nodes[i], /^\s*[-*+]\s+/);
        items.push(`<li>${formatInlineMarkdownInHtml(liInner)}</li>`);
        i++;
      }
      out.push(`<ul class="sutta-list">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list across consecutive simple blocks
    if (/^\d+\.\s+/.test(text)) {
      const items = [];
      while (
        i < nodes.length &&
        isSimpleBlock(nodes[i]) &&
        /^\d+\.\s+/.test((nodes[i].textContent || '').trim())
      ) {
        const liInner = stripLeadingMarkerHtml(nodes[i], /^\s*\d+\.\s+/);
        items.push(`<li>${formatInlineMarkdownInHtml(liInner)}</li>`);
        i++;
      }
      out.push(`<ol class="sutta-list">${items.join('')}</ol>`);
      continue;
    }

    // Normal paragraph: preserve class & attributes, apply inline markdown formatting
    const formatted = formatInlineMarkdownInHtml(node.innerHTML);
    const cls = node.className ? ` class="${node.className}"` : ' class="sutta-paragraph"';
    out.push(`<p${cls}>${formatted}</p>`);
    i++;
  }

  return out.join('');
}

function isMermaidFence(fence) {
  return /^`{3}\s*mermaid(?:\s|$)/i.test(fence);
}

function fencedBlock(fence, lines) {
  const source = escapeHtml(lines.join('\n'));
  if (isMermaidFence(fence)) {
    return `<div class="sutta-mermaid"><pre class="sutta-pre"><code class="language-mermaid">${source}</code></pre></div>`;
  }
  return `<pre class="sutta-pre"><code>${source}</code></pre>`;
}
