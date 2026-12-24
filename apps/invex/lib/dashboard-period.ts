export const dashboardPeriods = [
  ["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"],
  ["meses", "Meses"], ["ano", "Año"], ["rango", "Rango"],
] as const;
export type DashboardPeriod = typeof dashboardPeriods[number][0];
const DAY = 86_400_000;

function parseDay(value?: string): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function dayKey(date: Date): string { return date.toISOString().slice(0, 10); }

export function dashboardWindow(params: { periodo?: string; desde?: string; hasta?: string }, now = new Date()) {
  const todayParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => todayParts.find((p) => p.type === type)?.value ?? "";
  const today = parseDay(`${part("year")}-${part("month")}-${part("day")}`)!;
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const period = dashboardPeriods.some(([key]) => key === params.periodo) ? params.periodo as DashboardPeriod : "mes";
  const requestedFrom = parseDay(params.desde);
  const requestedTo = parseDay(params.hasta);
  const invalid = period === "rango" && (!requestedFrom || !requestedTo || requestedFrom > requestedTo);
  let start = new Date(today);
  let end = new Date(today.getTime() + DAY);
  if (period === "semana") start = new Date(today.getTime() - 6 * DAY);
  if (period === "mes") start = new Date(Date.UTC(year, month, 1));
  if (period === "meses") start = new Date(Date.UTC(year, month - 5, 1));
  if (period === "ano") start = new Date(Date.UTC(year, 0, 1));
  if (period === "rango" && requestedFrom && requestedTo && !invalid) {
    start = requestedFrom;
    end = new Date(requestedTo.getTime() + DAY);
  }
  // Business days in Venezuela start at 04:00 UTC.
  const timestampStart = new Date(start.getTime() + 4 * 3_600_000);
  const timestampEnd = new Date(end.getTime() + 4 * 3_600_000);
  const buckets: { start: Date; end: Date; label: string; description: string }[] = [];
  const monthBuckets = period === "meses" || period === "ano";
  const dayCount = Math.round((end.getTime() - start.getTime()) / DAY);
  const step = Math.max(1, Math.ceil(dayCount / 8));
  const shortDate = new Intl.DateTimeFormat("es-VE", { day: "numeric", month: "short", timeZone: "UTC" });
  const shortMonth = new Intl.DateTimeFormat("es-VE", { month: "short", timeZone: "UTC" });
  for (let cursor = new Date(start); cursor < end;) {
    const next = monthBuckets
      ? new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
      : new Date(cursor.getTime() + step * DAY);
    const until = next > end ? end : next;
    const last = new Date(until.getTime() - DAY);
    const sameMonth = cursor.getUTCFullYear() === last.getUTCFullYear() && cursor.getUTCMonth() === last.getUTCMonth();
    const sameDay = cursor.getTime() === last.getTime();
    const label = monthBuckets ? shortMonth.format(cursor)
      : sameDay ? shortDate.format(cursor)
        : sameMonth ? `${cursor.getUTCDate()}–${shortDate.format(last)}`
          : `${shortDate.format(cursor)}–${shortDate.format(last)}`;
    const description = sameDay ? dayKey(cursor) : `${dayKey(cursor)} a ${dayKey(last)}`;
    buckets.push({ start: cursor, end: until, label, description });
    cursor = until;
  }
  return { period, start, end, timestampStart, timestampEnd, buckets, invalid, today };
}
