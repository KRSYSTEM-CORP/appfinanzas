import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Barcode,
  Boxes,
  ClipboardList,
  LogOut,
  UsersRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { InvexLogo } from "@/components/invex-logo";
import { logout } from "@/lib/actions";
import type { InvexSession } from "@/lib/auth";

type ModuleLink = { href: string; label: string; icon: typeof Boxes; admin?: boolean; warehouse?: boolean; codes?: boolean; teamAdmin?: boolean };

const modules: ModuleLink[] = [
  { href: "/inventario", label: "Almacén", icon: Boxes, warehouse: true },
  { href: "/ordenes", label: "Órdenes de compra", icon: ClipboardList, admin: true },
  { href: "/recepciones", label: "Entradas", icon: ArrowDownToLine, admin: true },
  { href: "/salidas", label: "Salidas", icon: ArrowUpFromLine, warehouse: true },
  { href: "/codigos", label: "Códigos", icon: Barcode, codes: true },
  { href: "/reportes", label: "Reportes", icon: BarChart3, admin: true },
  { href: "/equipo", label: "Equipo", icon: UsersRound, teamAdmin: true },
];

export function AppShell({ session, active, children }: { session: InvexSession; active: string; children: ReactNode }) {
  const isAdmin = session.canManagePurchases;
  const homeHref = session.canManageWarehouse ? "/inventario" : session.canManagePurchases ? "/ordenes" : "/codigos";
  const visibleModules = modules.filter((module) =>
    (!module.admin || isAdmin)
    && (!module.warehouse || session.canManageWarehouse)
    && (!module.codes || session.canManageWarehouse || session.canManagePurchases || session.canManageBarcodes)
    && (!module.teamAdmin || session.canManageTeam)
  );
  const profile = session.roleName ?? (isAdmin ? "Gerente" : "Almacenista");

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-[1480px] items-center justify-between gap-4 px-4 sm:h-[70px] sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-4">
            <Link href={homeHref} aria-label="Invex, ir al módulo principal"><InvexLogo compact /></Link>
            <span className="hidden h-8 w-px bg-line md:block" />
            <div className="hidden min-w-0 md:block">
              <p className="max-w-[240px] truncate text-xs font-semibold">{session.companyName}</p>
              <p className="mt-0.5 truncate text-[10px] text-ink-muted">{session.branchName ?? "Todas las sucursales"}</p>
            </div>
          </div>
          <nav aria-label="Módulos Invex" className="hidden items-center gap-1 lg:flex">
            {visibleModules.map((module) => {
              const Icon = module.icon;
              const selected = active === module.href;
              return (
                <Link key={module.href} href={module.href} aria-current={selected ? "page" : undefined}
                  className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-medium transition ${selected ? "bg-brand/10 text-brand" : "text-ink-muted hover:bg-surface-soft hover:text-ink"}`}>
                  <Icon className="size-3.5" />{module.label}
                </Link>
              );
            })}
          </nav>
          <div className="flex shrink-0 items-center gap-2.5">
            <div className="hidden text-right sm:block">
              <p className="max-w-[170px] truncate text-xs font-semibold">{session.displayName}</p>
              <p className="mt-0.5 text-[10px] text-ink-muted">{profile}</p>
            </div>
            <form action={logout}>
              <button aria-label="Cerrar sesión" title="Cerrar sesión" className="grid size-9 place-items-center rounded-xl border border-line text-ink-muted transition hover:bg-surface-soft hover:text-ink">
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
        <nav aria-label="Módulos Invex" className="scrollbar-none flex gap-1 overflow-x-auto border-t border-line/70 px-3 py-2 lg:hidden">
          {visibleModules.map((module) => {
            const Icon = module.icon;
            const selected = active === module.href;
            return (
              <Link key={module.href} href={module.href} aria-current={selected ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-medium ${selected ? "bg-brand/10 text-brand" : "text-ink-muted"}`}>
                <Icon className="size-3.5" />{module.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[1480px] px-4 pb-12 pt-6 sm:px-6 sm:pt-9 lg:px-10">{children}</main>
    </div>
  );
}
