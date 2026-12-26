"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { manageInvexCompany, saveInvexCompanyContact } from "@/lib/company-admin-actions";
import { COMPANY_CONTACT_FIELDS, type CompanyContactFields } from "@/lib/company-contact";

type Decision = "SUSPEND" | "REACTIVATE" | "DELETE";
type Contact = CompanyContactFields & { contactName: string | null; contactEmail: string | null; phone: string | null };

const inputClass = "h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10";
const secondaryClass = "inline-flex min-h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold hover:border-brand";
const primaryClass = "inline-flex min-h-10 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-60";

export function CompanyControls({ id, name, status, canReactivate, contact }: {
  id: string; name: string; status: string; canReactivate: boolean; contact: Contact;
}) {
  const router = useRouter();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function openDecision(value: Decision) {
    setMessage(""); setError(""); setEditing(false); setDecision(value);
  }
  function submit(form: FormData, operation: "lifecycle" | "contact") {
    setMessage(""); setError("");
    startTransition(async () => {
      try {
        const result = operation === "lifecycle" ? await manageInvexCompany(id, form) : await saveInvexCompanyContact(id, form);
        if (!result.success) { setError(result.error); return; }
        setDecision(null); setEditing(false);
        setMessage(operation === "contact" ? "Datos de contacto guardados." : "Estado de la empresa actualizado.");
        router.refresh();
      } catch {
        setError("No pudimos completar la operación. Actualiza la página e intenta de nuevo.");
      }
    });
  }
  if (status === "DELETED") return <p className="rounded-xl border border-line bg-surface-soft p-4 text-sm text-ink-muted">Esta empresa fue dada de baja. Su historial permanece disponible. Puede recuperar el acceso si KR System aprueba una apelación.</p>;
  return <section className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={secondaryClass} onClick={() => { setDecision(null); setError(""); setMessage(""); setEditing(!editing); }}><Pencil size={16} />Editar contacto</button>
      {status === "APPROVED" && <button type="button" className={secondaryClass} onClick={() => openDecision("SUSPEND")}><ShieldAlert size={16} />Suspender acceso</button>}
      {canReactivate && <button type="button" className={secondaryClass} onClick={() => openDecision("REACTIVATE")}>Reactivar acceso</button>}
      <button type="button" className={secondaryClass + " text-red"} onClick={() => openDecision("DELETE")}><Trash2 size={16} />Dar de baja</button>
    </div>
    {message && <p role="status" className="text-sm text-brand">{message}</p>}
    {error && <p role="alert" className="rounded-xl bg-red/5 p-3 text-sm text-red">{error}</p>}
    {decision && <form className="space-y-3 rounded-2xl border border-line bg-surface p-4" action={(form) => submit(form, "lifecycle")}>
      <input type="hidden" name="decision" value={decision} />
      <h3 className="font-semibold">{decision === "DELETE" ? "Confirmar baja de empresa" : decision === "SUSPEND" ? "Suspender empresa" : "Reactivar empresa"}</h3>
      <p className="text-sm text-ink-muted">{decision === "DELETE"
        ? "Se bloqueará el acceso y se conservarán los movimientos y las auditorías. La empresa podrá apelar la baja."
        : decision === "SUSPEND" ? "Se cerrarán las sesiones de la empresa. Sus datos e historial se conservarán."
        : "Se habilitará el acceso de los usuarios que continúen activos."}</p>
      <label className="block"><span className="mb-1 block text-xs font-semibold">Motivo</span>
        <textarea name="reason" required minLength={5} maxLength={500} rows={3} className={inputClass + " h-auto py-2"} /></label>
      {decision === "DELETE" && <label className="block"><span className="mb-1 block text-xs font-semibold">Escribe el nombre de la empresa para confirmar</span>
        <input name="confirmation" required autoComplete="off" placeholder={name} className={inputClass} /></label>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={primaryClass}>{pending ? "Guardando…" : "Confirmar"}</button>
        <button type="button" disabled={pending} className={secondaryClass} onClick={() => setDecision(null)}>Cancelar</button>
      </div>
    </form>}
    {editing && <form className="space-y-3 rounded-2xl border border-line bg-surface p-4" action={(form) => submit(form, "contact")}>
      <h3 className="font-semibold">Datos de contacto</h3>
      <p className="text-sm text-ink-muted">El correo de contacto es independiente del correo de acceso de cada usuario.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          { key: "contactName", label: "Nombre del contacto", max: 120, type: "text" },
          { key: "contactEmail", label: "Correo de contacto", max: 254, type: "email" },
          { key: "phone", label: "Teléfono registrado", max: 40, type: "tel" },
        ] as const).map((field) => <label key={field.key}><span className="mb-1 block text-xs font-semibold">{field.label}</span>
          <input name={field.key} type={field.type} maxLength={field.max} defaultValue={contact[field.key] ?? ""} className={inputClass} /></label>)}
        {COMPANY_CONTACT_FIELDS.map((field) => <label key={field.key}><span className="mb-1 block text-xs font-semibold">{field.label}</span>
          <input name={field.key} maxLength={field.max} defaultValue={contact[field.key] ?? ""} className={inputClass} /></label>)}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={primaryClass}>{pending ? "Guardando…" : "Guardar contacto"}</button>
        <button type="button" disabled={pending} className={secondaryClass} onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    </form>}
  </section>;
}
