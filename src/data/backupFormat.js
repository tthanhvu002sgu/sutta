export function isSuttaBackup(value) {
  return Array.isArray(value) && value.every(sutta =>
    sutta && typeof sutta === 'object' &&
    typeof sutta.id === 'string' && sutta.id.trim() &&
    typeof sutta.title === 'string'
  ) && new Set(value.map(sutta => sutta.id)).size === value.length;
}
