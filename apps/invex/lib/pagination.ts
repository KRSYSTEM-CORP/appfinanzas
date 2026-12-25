// Bound offsets and keep malformed or repeated query parameters on the first page.
export function singleQuery(value: string | string[] | undefined, maxLength = 128) {
  return typeof value === "string" ? value.slice(0, maxLength) : undefined;
}

export function pageWindow(value: string | string[] | undefined, total: number, size: number) {
  const requested = typeof value === "string" && /^\d{1,7}$/.test(value) ? Number(value) : 1;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, requested), pages);
  return { page, pages, skip: (page - 1) * size, take: size };
}

export function pageHref(base: string, params: Record<string, string | undefined>, key: string, page: number) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (name !== key && value) query.set(name, value);
  if (page > 1) query.set(key, String(page));
  return base + (query.size ? `?${query.toString()}` : "");
}
