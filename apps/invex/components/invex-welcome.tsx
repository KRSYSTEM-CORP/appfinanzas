import Link from "next/link";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Barcode, Boxes, Check, ClipboardList, ScanLine } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";

export function InvexWelcome() {
  return <main className="invex-welcome">
    <header className="invex-welcome-header">
      <Link href="/" aria-label="Invex, dashboard"><InvexLogo /></Link>
      <div className="invex-welcome-actions">
        <Link href="/login" className="invex-welcome-login">Iniciar sesión</Link>
        <Link href="/registro" className="invex-welcome-register">Registrar empresa <ArrowRight size={16} /></Link>
      </div>
    </header>
    <div className="invex-welcome-body">
      <section className="invex-welcome-hero">
        <div className="invex-welcome-copy">
          <InvexLogo onDark />
          <h1>Inventario en movimiento.</h1>
          <div className="invex-welcome-actions">
            <Link href="/login" className="invex-welcome-primary">Iniciar sesión <ArrowRight size={17} /></Link>
            <Link href="/registro" className="invex-welcome-secondary">Registrar empresa</Link>
          </div>
        </div>
        <div className="invex-welcome-preview" role="img" aria-label="Vista previa ilustrativa de Invex">
          <div className="invex-preview-window" aria-hidden="true">
            <div className="invex-preview-top"><InvexLogo compact /><span>Vista previa</span></div>
            <div className="invex-preview-content">
              <div className="invex-preview-title">Dashboard</div>
              <div className="invex-preview-hero">
                <div><small>Existencias actuales</small><strong>Almacén</strong></div>
                <div className="invex-preview-donut"><Boxes size={25} /></div>
              </div>
              <div className="invex-preview-tiles">
                {[[ArrowDownToLine, "Entrada"], [ArrowUpFromLine, "Salida"], [Barcode, "Códigos"]].map(([Icon, label]) => {
                  const Glyph = Icon as typeof Boxes;
                  return <div key={String(label)}><Glyph size={18} />{String(label)}</div>;
                })}
              </div>
              <div className="invex-preview-row"><ClipboardList size={16} />Actividad reciente <Check size={15} /></div>
            </div>
          </div>
          <div className="invex-preview-scan" aria-hidden="true"><ScanLine size={20} /></div>
        </div>
      </section>
      <section className="invex-welcome-features" aria-label="Funciones de Invex">
        {[[Boxes, "Almacén"], [ArrowDownToLine, "Entradas"], [ArrowUpFromLine, "Salidas"], [Barcode, "Códigos"]].map(([Icon, label]) => {
          const Glyph = Icon as typeof Boxes;
          return <div key={String(label)}><Glyph size={20} /><span>{String(label)}</span></div>;
        })}
      </section>
    </div>
  </main>;
}
