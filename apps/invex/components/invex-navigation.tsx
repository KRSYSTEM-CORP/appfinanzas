"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowUpFromLine, BarChart3, Boxes, Check, ChevronDown,
  ClipboardCheck, ClipboardList, Command, History, Home, LogOut, Moon, MoreHorizontal,
  ScanLine, Search, Sun, UsersRound, Barcode, Building2, X,
} from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";

import type { NavIcon, NavItem } from "@/lib/invex-navigation";
const icons = {
  home: Home, warehouse: Boxes, orders: ClipboardList, in: ArrowDownToLine,
  out: ArrowUpFromLine, codes: Barcode, reports: BarChart3, team: UsersRound,
  approvals: ClipboardCheck, history: History, companies: Building2,
};

function NavGlyph({ name, size = 20 }: { name: NavIcon; size?: number }) {
  const Icon = icons[name];
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />;
}

function subscribeTheme(callback: () => void) {
  window.addEventListener("invex-theme-change", callback);
  return () => window.removeEventListener("invex-theme-change", callback);
}

function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme === "dark", () => false);
  function toggle() {
    const next = document.documentElement.dataset.theme !== "dark";
    document.documentElement.dataset.theme = next ? "dark" : "light";
    document.cookie = `invex_theme=${next ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    window.dispatchEvent(new Event("invex-theme-change"));
  }
  return <button type="button" className="invex-theme" onClick={toggle} aria-label={dark ? "Activar modo claro" : "Activar modo oscuro"} aria-pressed={dark}>
    {dark ? <Sun size={17} /> : <Moon size={17} />}<span>{dark ? "Modo claro" : "Modo oscuro"}</span>
  </button>;
}

function Modal({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className="invex-dialog" aria-labelledby={titleId} onClose={onClose} onClick={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div className="invex-dialog-inner">
      <div className="invex-dialog-head"><h2 id={titleId}>{title}</h2><button type="button" className="invex-icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></div>
      {children}
    </div>
  </dialog>;
}

export function InvexFrame({ items, company, branch, person, role, logoutAction, switchAction, children, scanItems = [] }: {
  items: NavItem[]; company: string; branch: string; person: string; role: string;
  switchAction?: () => Promise<void>; logoutAction: () => Promise<void>; children: ReactNode; scanItems?: NavItem[];
}) {
  const pathname = usePathname();
  const [modal, setModal] = useState<"search" | "more" | "scan" | null>(null);
  const [query, setQuery] = useState("");
  const isActive = (href: string) => href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
  const groups = [...new Set(items.map((item) => item.group))];
  const initials = person.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "I";
  const canScan = scanItems.length > 0;
  const mobileItems = [
    items.find((item) => item.icon === "home"),
    items.find((item) => item.icon === "warehouse") ?? items.find((item) => item.icon === "in"),
    items.find((item) => item.icon === "out") ?? items.find((item) => item.icon === "codes" || item.icon === "approvals"),
  ].filter((item): item is NavItem => Boolean(item));
  const searchItems = items.filter((item) => item.label.toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")));
  const inventory = items.find((item) => item.icon === "warehouse");
  const codes = items.find((item) => item.icon === "codes");
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault(); setQuery(""); setModal("search");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function startMobileScan() {
    // Draft panels mark their section only while the document is editable.
    // Keep the current route and draft when requesting the camera.
    if (document.querySelector("[data-invex-camera-context]")) {
      window.dispatchEvent(new Event("invex:open-camera"));
      return;
    }
    setModal("scan");
  }

  function navLink(item: NavItem, mobile = false) {
    const active = isActive(item.href);
    return <Link key={item.href} href={item.href} data-tone={item.icon} className={mobile ? "invex-mobile-link" : "invex-nav-link"}
      aria-current={active ? "page" : undefined} onClick={() => setModal(null)}>
      <NavGlyph name={item.icon} size={mobile ? 21 : 20} /><span>{item.label}</span>
    </Link>;
  }

  return <div className="invex-shell">
    <aside className="invex-sidebar">
      <Link href={items[0]?.href ?? "/"} className="invex-side-logo" aria-label="Invex, dashboard"><InvexLogo /><span>Inventario y movimientos</span></Link>
      <div className="invex-workspace"><span className="invex-workspace-icon"><Boxes size={19} /></span>
        <span className="min-w-0"><strong>{company}</strong><small>{branch}</small></span>
      </div>
      <nav aria-label="Módulos Invex" className="invex-side-nav">
        {groups.map((group) => <div className="invex-nav-group" key={group}>
          <p>{group}</p>{items.filter((item) => item.group === group).map((item) => navLink(item))}
        </div>)}
      </nav>
      <div className="invex-side-footer">
        <ThemeToggle />
        <div className="invex-profile"><span className="invex-avatar">{initials}</span>
          <span className="min-w-0"><strong>{person}</strong><small>{role}</small></span>
          {switchAction && <form action={switchAction}><button type="submit" className="invex-icon-button" aria-label="Cambiar perfil" title="Cambiar perfil"><UsersRound size={17}/></button></form>}
          <form action={logoutAction}><button type="submit" className="invex-icon-button" aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={17} /></button></form>
        </div>
      </div>
    </aside>
    <div className="invex-workarea">
      <header className="invex-topbar">
        <div className="invex-top-context"><span className="invex-mobile-logo"><InvexLogo compact /></span>
          <span className="invex-desktop-context">Espacio de trabajo <ChevronDown size={14} className="rotate-[-90deg]" /> <strong>{items.find((item) => isActive(item.href))?.label ?? "Invex"}</strong></span>
        </div>
        <button type="button" className="invex-search-button" onClick={() => { setQuery(""); setModal("search"); }} aria-label="Buscar módulos o productos">
          <Search size={18} /><span>Buscar</span><kbd><Command size={11} /> K</kbd>
        </button>
      </header>
      <main className="invex-content" key={pathname}>{children}</main>
    </div>
    <nav aria-label="Navegación móvil" className="invex-mobile-nav">
      {mobileItems.slice(0, 2).map((item) => navLink(item, true))}
      {canScan && <button type="button" className="invex-mobile-link invex-scan-action" onClick={startMobileScan}><span><ScanLine size={21} /></span>Escanear</button>}
      {mobileItems.slice(2).map((item) => navLink(item, true))}
      <button type="button" className="invex-mobile-link" onClick={() => setModal("more")}><MoreHorizontal size={22} />Más</button>
    </nav>
    <Modal title="Escanear" open={modal === "scan"} onClose={() => setModal(null)}>
      <p className="text-sm text-ink-muted">Elige la operación para continuar.</p>
      <div className="invex-dialog-links">{scanItems.map((item) =>
        <Link key={item.href} href={item.href} onClick={() => setModal(null)}>
          <NavGlyph name={item.icon} size={18} />{item.label}
        </Link>
      )}</div>
    </Modal>
    <Modal title="Buscar" open={modal === "search"} onClose={() => setModal(null)}>
      <label className="invex-search-field"><Search size={18} /><span className="sr-only">Buscar módulos o productos</span>
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Módulo o producto" />
      </label>
      <div className="invex-dialog-links">
        {searchItems.map((item) => navLink(item))}
        {query.trim() && inventory && <Link href={`/inventario?q=${encodeURIComponent(query.trim())}`} onClick={() => setModal(null)}><Search size={18} />Buscar en almacén</Link>}
        {query.trim() && codes && <Link href={`/codigos?q=${encodeURIComponent(query.trim())}`} onClick={() => setModal(null)}><Barcode size={18} />Buscar códigos</Link>}
        {!searchItems.length && !inventory && !codes && <p className="text-sm text-ink-muted">Sin módulos coincidentes.</p>}
      </div>
    </Modal>
    <Modal title="Más" open={modal === "more"} onClose={() => setModal(null)}>
      <div className="invex-dialog-links">{items.map((item) => navLink(item))}</div>
      <div className="invex-more-footer">{switchAction && <form action={switchAction}><button className="invex-theme" type="submit"><UsersRound size={17}/>Cambiar perfil</button></form>}<ThemeToggle /><form action={logoutAction}><button type="submit" className="invex-theme"><LogOut size={17} />Cerrar sesión</button></form></div>
      <p className="mt-2 break-words text-xs text-ink-muted"><Check size={13} className="mr-1 inline" />{person} · {role}</p>
    </Modal>
  </div>;
}
