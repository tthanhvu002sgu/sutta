export const compactReaderQuery = '(max-width: 768px), (max-height: 500px) and (pointer: coarse)';

export function defaultFontSize() {
  return window.matchMedia(compactReaderQuery).matches ? 19 : 17;
}
