import { initialSuttas } from './initialData.js';

export function sampleText(sutta) {
  return sutta.content.flatMap(section => [
    ...(section.heading ? [`## ${section.heading}`] : []),
    ...section.blocks.map(block => block.text),
  ]).join('\n\n');
}

export const publicSamples = initialSuttas.map(sutta => ({
  id: sutta.id,
  title: sutta.title,
  subtitle: sutta.subtitle,
  text: sampleText(sutta),
  summary: sutta.summaryContent || '',
  format: 'plain',
  createdAt: sutta.createdAt,
  updatedAt: null,
  revision: 1,
}));
