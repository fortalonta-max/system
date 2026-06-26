let _symbol = "$";
export function setCurrencySymbol(s: string) { _symbol = s || "$"; }
export function money(n: number) {
  const v = Number.isFinite(n) ? n : 0;
  return `${_symbol}${v.toFixed(2)}`;
}
export function fmtDate(ts: number) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString();
}
export function fmtDateTime(ts: number) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString();
}
export function startOfDay(d = new Date()) {
  const x = new Date(d); x.setHours(0,0,0,0); return x.getTime();
}
export function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}
