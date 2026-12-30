/** The first plus separates the site from the opaque ID, which may itself contain plus signs. */
export function parsePlayRecordKey(key: string) {
  const separator = typeof key === 'string' ? key.indexOf('+') : -1;
  if (separator <= 0) return { source: '', id: '' };
  return { source: key.slice(0, separator), id: key.slice(separator + 1) };
}
