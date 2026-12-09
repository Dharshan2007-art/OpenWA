const p2 = (n: number) => String(n).padStart(2, '0');
export function fmtDate(d: Date): string {
  return Number.isNaN(d.getTime()) ? '' : `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function fmtTime(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  return `${h % 12 || 12}:${p2(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}
export function fmtDateTime(d: Date): string {
  return Number.isNaN(d.getTime()) ? '' : `${fmtDate(d)} ${fmtTime(d)}`;
}
