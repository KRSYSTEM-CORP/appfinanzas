import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, History, UsersRound } from "lucide-react";
import { PlatformShell } from "@/components/app-shell";
import { CompanyControls } from "@/components/admin/company-controls";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { getInvexCompany } from "@/lib/company-admin-data";
import { COMPANY_CONTACT_FIELDS } from "@/lib/company-contact";
import { COMPANY_EVENT_LABELS, companyStatus } from "@/lib/company-status";

export const dynamic = "force-dynamic";
const dateFormat = new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Caracas" });

function DataField({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className="min-w-0"><dt className="text-xs text-ink-muted">{label}</dt>
    <dd className="mt-1 break-words text-sm font-medium">{value || "No indicado"}</dd></div>;
}

export default async function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireInvexPlatformAdmin();
  const { id } = await params;
  const company = await getInvexCompany(id);
  if (!company) notFound();
  const status = company.archivedAt ? "DELETED" : company.approvalStatus;
  const contact = {
    contactName: company.contactName, contactEmail: company.contactEmail, phone: company.phone,
    fiscalLegalName: company.fiscalLegalName, fiscalRif: company.fiscalRif, fiscalAddress: company.fiscalAddress,
    fiscalPhone: company.fiscalPhone, businessCountry: company.businessCountry,
    businessWhatsapp: company.businessWhatsapp, businessInstagram: company.businessInstagram, ownerPhone: company.ownerPhone,
  };
  return <PlatformShell admin={admin}>
    <Link href="/admin/empresas" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-brand"><ArrowLeft size={16} />Empresas</Link>
    <header className="mb-5 flex items-start gap-3">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><Building2 size={24} /></span>
      <div className="min-w-0"><h1 className="invex-page-title break-words">{company.name}</h1>
        <span className="mt-2 inline-block rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand">{companyStatus(status)}</span></div>
    </header>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <h2 className="mb-4 text-lg font-semibold">Información de contacto</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <DataField label="Contacto" value={company.contactName} />
            <DataField label="Correo de contacto" value={company.contactEmail} />
            <DataField label="Teléfono registrado" value={company.phone} />
            {COMPANY_CONTACT_FIELDS.map((field) => <DataField key={field.key} label={field.label} value={company[field.key]} />)}
          </dl>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><UsersRound size={19} className="text-brand" />Administradores de empresa</h2>
          {company.users.length ? <ul className="space-y-3">{company.users.slice(0, 50).map((user) => <li key={user.id} className="border-t border-line pt-3 text-sm">
            <strong>{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Nombre no indicado"}</strong>
            <p className="break-all text-ink-muted">{user.email}{user.phone ? ` · ${user.phone}` : ""}</p>
            <p className="mt-1 text-xs text-ink-muted">{user.status === "ACTIVE" ? "Activo" : user.status === "PENDING" ? "Pendiente" : "Suspendido"}</p>
          </li>)}</ul> : <p className="text-sm text-ink-muted">No hay administradores registrados.</p>}
          {company.users.length > 50 && <p className="mt-3 text-xs text-ink-muted">Se muestran los primeros 50 administradores.</p>}
        </section>
        <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><History size={19} className="text-brand" />Historial administrativo</h2>
          {company.approvalAudits.length ? <ol className="space-y-3">{company.approvalAudits.slice(0, 50).map((event) => <li key={event.id} className="border-t border-line pt-3 text-sm">
            <strong>{COMPANY_EVENT_LABELS[event.action] ?? event.action}</strong>
            <p className="mt-1 break-all text-xs text-ink-muted">{dateFormat.format(event.createdAt)} · {event.platformAdminId === admin.id ? admin.name : `Administrador ${event.platformAdminId}`}</p>
            {event.reason && <p className="mt-1 break-words text-ink-muted">{event.reason}</p>}
          </li>)}</ol> : <p className="text-sm text-ink-muted">No hay eventos administrativos registrados.</p>}
          {company.approvalAudits.length > 50 && <p className="mt-3 text-xs text-ink-muted">Se muestran los 50 eventos más recientes.</p>}
        </section>
      </div>
      <aside className="min-w-0 space-y-4">
        <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <h2 className="mb-3 text-lg font-semibold">Acceso de empresa</h2>
          <dl className="mb-4 grid gap-3">
            <DataField label="Registro" value={dateFormat.format(company.createdAt)} />
            {company.approvedAt && <DataField label="Aprobación" value={dateFormat.format(company.approvedAt)} />}
            {company.rejectedAt && <DataField label="Rechazo" value={`${dateFormat.format(company.rejectedAt)} · ${company.rejectionReason ?? ""}`} />}
            {company.suspendedAt && <DataField label="Suspensión" value={`${dateFormat.format(company.suspendedAt)} · ${company.suspensionReason ?? ""}`} />}
            {company.archivedAt && <DataField label="Baja" value={`${dateFormat.format(company.archivedAt)} · ${company.archiveReason ?? ""}`} />}
          </dl>
          <CompanyControls id={company.id} name={company.name} status={status} canReactivate={company.canReactivate} contact={contact} />
        </section>
      </aside>
    </div>
  </PlatformShell>;
}
