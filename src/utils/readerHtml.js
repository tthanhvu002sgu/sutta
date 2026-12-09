import DOMPurify from 'dompurify';
import { renderMarkdownInHtml } from './markdownHtml';

function migrateText(text, annotations, blockId) {
  if (!text) return '';
  if (text.includes('<mark')) return text;

  const tokens = [];
  const re = /(\S+)/g;
  let lastIndex = 0;
  let m;
  let wordIdx = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      tokens.push(text.slice(lastIndex, m.index));
    }
    const tokenKey = `${blockId}-${wordIdx}`;
    if (annotations && annotations[tokenKey]) {
      tokens.push(`<mark data-annotation-id="${tokenKey}" class="annotated">${m[0]}</mark>`);
    } else {
      tokens.push(m[0]);
    }
    wordIdx++;
    lastIndex = re.lastIndex;
  }
  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens.join('');
}

export function migrateSuttaToHtml(sutta) {
  if (sutta.htmlContent) return sutta.htmlContent;
  let html = '';
  sutta.content?.forEach(section => {
    if (section.heading) html += `<h2>${section.heading}</h2>`;
    section.blocks?.forEach(block => {
      const pText = migrateText(block.text, sutta.annotations, block.id);
      html += `<p class="sutta-paragraph">${pText}</p>`;
    });
  });
  return html || '<p class="sutta-paragraph"><br/></p>';
}

export function readerHtml(sutta, markdownEnabled) {
  const raw = migrateSuttaToHtml(sutta);
  const html = markdownEnabled ? renderMarkdownInHtml(raw) : raw;
  return sutta.apiFormat
    ? DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ['target'], FORBID_ATTR: ['style'] })
    : html;
}