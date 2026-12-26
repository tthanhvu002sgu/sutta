import { textToHtml } from './markdownHtml.js';

let idSequence = 0;

export function generateId() {
  idSequence = (idSequence + 1) % 1679616; // 36^4
  return (
    Date.now().toString(36)
    + idSequence.toString(36).padStart(4, '0')
    + Math.random().toString(36).slice(2, 6)
  );
}

// Parse plain text into sutta content structure (kept for backward compatibility)
export function parseText(text) {
  const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
  const sections = [];
  let current = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) {
      if (current) sections.push(current);
      current = {
        id: 'section-' + generateId(),
        type: 'section',
        heading: trimmed.replace(/^#+\s*/, ''),
        blocks: []
      };
    } else {
      if (!current) {
        current = { id: 'section-' + generateId(), type: 'section', heading: '', blocks: [] };
      }
      current.blocks.push({
        id: 'block-' + generateId(),
        type: 'paragraph',
        text: trimmed
      });
    }
  }
  if (current && (current.blocks.length > 0 || current.heading)) sections.push(current);
  return sections;
}

export function titleFromFileName(fileName) {
  const name = String(fileName || '').trim();
  if (!name) return '';
  return name.replace(/\.[^.]+$/, '') || name;
}

export function isSupportedImportFile(file) {
  if (!file) return false;
  const name = String(file.name || '').toLowerCase();
  if (/\.(txt|md|markdown)$/.test(name)) return true;
  const mime = String(file.type || '').toLowerCase();
  return mime.startsWith('text/');
}

export function buildImportedSutta({
  title,
  subtitle = '',
  text,
  type = 'sutta',
  formatMode = 'markdown',
  createdAt = new Date().toISOString(),
}) {
  const cleanTitle = String(title || '').trim();
  const rawText = String(text || '');
  if (!cleanTitle || !rawText.trim()) return null;

  const content = parseText(rawText);
  if (content.length === 0) return null;

  // Store raw block HTML so toggling Markdown ON/OFF on the main reader
  // switches non-destructively between formatted Markdown and plain text.
  const htmlContent = textToHtml(rawText, { enableMarkdown: false });

  return {
    id: 'sutta-' + generateId(),
    type: type === 'docs' ? 'docs' : 'sutta',
    title: cleanTitle,
    subtitle: String(subtitle || '').trim(),
    createdAt,
    content,
    htmlContent,
    markdownSource: formatMode === 'markdown' ? rawText : undefined,
    annotations: {},
  };
}

export function buildImportedSuttas(items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  const baseTime = options.createdAt ? new Date(options.createdAt).getTime() : Date.now();
  const suttas = [];

  for (let index = 0; index < list.length; index += 1) {
    const item = list[index];
    const sutta = buildImportedSutta({
      title: item?.title,
      subtitle: item?.subtitle ?? '',
      text: item?.text,
      type: item?.type ?? options.type,
      formatMode: item?.formatMode ?? options.formatMode,
      createdAt: new Date(baseTime + index).toISOString(),
    });
    if (sutta) suttas.push(sutta);
  }

  return suttas;
}
