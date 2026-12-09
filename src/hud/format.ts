// HUD number formatting. Money is whole dollars (Fortune Bay's currency); digit grouping follows the reader's locale.

export function formatMoney(n: number, locale?: string): string {
  const v = Math.round(n);
  return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString(locale);
}

export function formatDelta(n: number, locale?: string): string {
  return (n < 0 ? "" : "+") + formatMoney(n, locale);
}

export const formatClock = (hour: number, minute: number) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
