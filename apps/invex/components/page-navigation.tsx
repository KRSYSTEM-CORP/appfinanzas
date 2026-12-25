import Link from "next/link";
import { pageHref } from "@/lib/pagination";

export function PageNavigation({ base, params = {}, queryKey = "pagina", page, pages, label }: {
  base: string; params?: Record<string, string | undefined>; queryKey?: string;
  page: number; pages: number; label: string;
}) {
  if (pages <= 1) return null;
  return <nav aria-label={label} className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs font-semibold text-brand">
    {page > 1 ? <Link href={pageHref(base, params, queryKey, page - 1)}>Anterior</Link> : <span />}
    <span className="text-ink-muted">Página {page} de {pages}</span>
    {page < pages ? <Link href={pageHref(base, params, queryKey, page + 1)}>Siguiente</Link> : <span />}
  </nav>;
}
