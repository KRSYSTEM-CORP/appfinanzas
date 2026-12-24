import { Boxes, Check, ShieldCheck } from "lucide-react";
import { InvexLogo } from "@/components/invex-logo";

export function AuthVisual() {
  return <aside className="invex-auth-art">
    <InvexLogo inverse />
    <div>
      <h2>Inventario en movimiento.</h2>
      <div className="invex-auth-visual" aria-hidden="true">
        <div className="flex items-center gap-2 font-semibold"><Boxes size={19} />Almacén</div>
        <div className="invex-auth-bar"><i /></div>
        <div className="invex-auth-row">Entrada confirmada <Check size={16} /></div>
        <div className="invex-auth-row">Existencias actualizadas <Check size={16} /></div>
      </div>
    </div>
    <div className="invex-auth-signature flex items-center gap-2 text-xs text-white/75"><ShieldCheck size={16} />Invex · KR System</div>
  </aside>;
}
