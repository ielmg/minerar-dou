// Funções de texto (porte do programa PowerShell MonitorDOUANM)
export function normalize(s) {
  if (!s || !String(s).trim()) return '';
  return String(s).normalize('NFD').replace(/\p{Mn}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
}
export const digits = (s) => String(s ?? '').replace(/\D/g, '');
export function foldKeepCase(s) {
  if (!s) return '';
  return String(s).normalize('NFD').replace(/\p{Mn}/gu, '');
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', ordf: 'ª', deg: '°', ccedil: 'ç', Ccedil: 'Ç', atilde: 'ã', Atilde: 'Ã', otilde: 'õ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', Agrave: 'À', ndash: '–', mdash: '—' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (m, g) => {
    if (g[0] === '#') {
      const n = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return Object.prototype.hasOwnProperty.call(ENT, g) ? ENT[g] : m;
  });
}
export function htmlToText(html) {
  if (!html || !String(html).trim()) return '';
  let s = String(html);
  s = s.replace(/<br\s*\/?>/gis, '\n').replace(/<\/p\s*>/gis, '\n\n').replace(/<\/div\s*>/gis, '\n').replace(/<[^>]+>/gs, ' ');
  s = decodeEntities(s);
  s = s.replace(/[\t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
export function iso(d) { return d.toISOString().slice(0, 10); }
export function parseIso(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
}
export function addDays(dateIso, n) { const d = parseIso(dateIso); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
export function addYears(dateIso, n) { const d = parseIso(dateIso); d.setUTCFullYear(d.getUTCFullYear() + n); return iso(d); }
export function diffDays(a, b) { return Math.round((parseIso(b) - parseIso(a)) / 86400000); }
export function hojeBrasilia() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return iso(d);
}
export function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
