"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, Check, CheckCircle2, Clock3, LoaderCircle, Mail, Phone, Search, ShieldAlert, ShieldCheck, UserRound, X } from "lucide-react";
import { reviewInvexRegistration } from "@/lib/actions";

export type InvexRegistrationRequestSummary = {
  id: string;
  companyName: string;
  ownerName: string;
  email: string;
  phone?: string | null;
  submittedAt: string | Date;
  status?: string;
};

type ReviewDecision = "APPROVE" | "REJECT" | "SUSPEND";

function formatDate(value: string | Date) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function InvexApprovalQueue({ requests }: { requests: InvexRegistrationRequestSummary[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(requests[0]?.id ?? "");
  const [decision, setDecision] = useState<ReviewDecision>("APPROVE");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  const visibleRequests = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("es");
    if (!normalized) return requests;
    return requests.filter((request) => [request.companyName, request.ownerName, request.email].some((value) => value.toLocaleLowerCase("es").includes(normalized)));
  }, [query, requests]);
  const selectedRequest = visibleRequests.find((request) => request.id === selectedId) ?? visibleRequests[0] ?? null;

  function chooseRequest(id: string) {
    setSelectedId(id);
    setDecision("APPROVE");
    setReason("");
    setError("");
    setNotice("");
  }

  function submitReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRequest) return;
    if (decision !== "APPROVE" && reason.trim().length < 5) {
      setError("Escribe un motivo de al menos 5 caracteres para guardar esta decisión.");
      return;
    }
    setError("");
    setNotice("");
    startTransition(async () => {
      try {
        const result = await reviewInvexRegistration(selectedRequest.id, decision, reason.trim());
        if (!result.success) {
          setError(result.error ?? "No se pudo guardar la decisión.");
          return;
        }
        setNotice(decision === "APPROVE" ? "La empresa ya puede acceder a Invex." : decision === "REJECT" ? "La solicitud fue rechazada." : "El acceso quedó suspendido.");
        setReason("");
        router.refresh();
      } catch {
        setError("Ocurrió un error al guardar la decisión. Intenta de nuevo.");
      }
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(310px,.85fr)_minmax(0,1.45fr)] lg:gap-5">
      <section className="min-w-0 overflow-hidden rounded-[24px] border border-line bg-surface shadow-sm">
        <div className="border-b border-line p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="text-sm font-semibold">Bandeja de entrada</h2><p className="mt-1 text-xs text-ink-muted">Solicitudes que esperan revisión</p></div>
            <span className="rounded-full bg-amber/10 px-2.5 py-1 text-[10px] font-semibold text-amber">{requests.length} pendientes</span>
          </div>
          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Buscar empresa o correo" aria-label="Buscar solicitudes" className="h-10 w-full rounded-xl border border-line bg-canvas pl-9 pr-3 text-xs outline-none placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
          </label>
        </div>
        {visibleRequests.length ? (
          <ul className="max-h-[620px] overflow-y-auto p-2">
            {visibleRequests.map((request) => {
              const active = selectedRequest?.id === request.id;
              return (
                <li key={request.id}>
                  <button type="button" aria-current={active ? "true" : undefined} onClick={() => chooseRequest(request.id)} className={`w-full rounded-2xl p-3.5 text-left transition sm:p-4 ${active ? "bg-brand/8 ring-1 ring-brand/20" : "hover:bg-surface-soft"}`}>
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0"><strong className="block truncate text-sm font-semibold">{request.companyName}</strong><span className="mt-1 block truncate text-xs text-ink-muted">{request.ownerName}</span></span>
                      <span className="mt-0.5 size-2 shrink-0 rounded-full bg-amber" aria-label="Pendiente" />
                    </span>
                    <span className="mt-3 flex items-center justify-between gap-3 text-[10px] text-ink-muted"><span className="truncate">{request.email}</span><span className="shrink-0">{formatDate(request.submittedAt)}</span></span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-5 py-10 text-center"><Search className="mx-auto size-5 text-ink-muted" /><p className="mt-3 text-sm font-medium">No encontramos solicitudes</p><p className="mt-1 text-xs text-ink-muted">Prueba con otro nombre o correo.</p></div>
        )}
      </section>

      <section className="min-w-0 rounded-[24px] border border-line bg-surface p-4 shadow-sm sm:p-6 lg:p-7">
        {selectedRequest ? (
          <>
            <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber/10 px-2.5 py-1 text-[10px] font-semibold text-amber"><Clock3 className="size-3" />Pendiente de revisión</span>
                <h2 className="mt-3 truncate text-xl font-semibold tracking-tight sm:text-2xl">{selectedRequest.companyName}</h2>
                <p className="mt-1 text-xs text-ink-muted">Registro recibido el {formatDate(selectedRequest.submittedAt)}</p>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-[11px] text-ink-muted"><ShieldCheck className="size-4 text-brand" />Invex independiente</div>
            </div>

            <div className="grid gap-3 py-5 sm:grid-cols-2">
              <InfoCard icon={<UserRound className="size-4" />} label="Responsable" value={selectedRequest.ownerName} />
              <InfoCard icon={<Mail className="size-4" />} label="Correo de contacto" value={selectedRequest.email} href={`mailto:${selectedRequest.email}`} />
              <InfoCard icon={<Building2 className="size-4" />} label="Empresa" value={selectedRequest.companyName} />
              <InfoCard icon={<Phone className="size-4" />} label="Teléfono" value={selectedRequest.phone || "No indicado"} href={selectedRequest.phone ? `tel:${selectedRequest.phone}` : undefined} />
            </div>

            <form onSubmit={submitReview} className="rounded-2xl border border-line bg-canvas p-4 sm:p-5">
              <div className="mb-3"><h3 className="text-sm font-semibold">Decisión de acceso</h3><p className="mt-1 text-xs leading-5 text-ink-muted">La revisión queda registrada para esta solicitud.</p></div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <DecisionButton active={decision === "APPROVE"} onClick={() => setDecision("APPROVE")} icon={<CheckCircle2 className="size-4" />} label="Aprobar" tone="green" />
                <DecisionButton active={decision === "REJECT"} onClick={() => setDecision("REJECT")} icon={<X className="size-4" />} label="Rechazar" tone="red" />
                <DecisionButton active={decision === "SUSPEND"} onClick={() => setDecision("SUSPEND")} icon={<ShieldAlert className="size-4" />} label="Suspender" tone="amber" />
              </div>
              {decision !== "APPROVE" && (
                <label className="mt-3 block">
                  <span className="mb-1.5 block text-xs font-medium">Motivo de {decision === "REJECT" ? "rechazo" : "suspensión"}</span>
                  <textarea required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} placeholder="Indica brevemente el motivo de esta decisión…" className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
                  <span className="mt-1 block text-right text-[10px] text-ink-muted">{reason.length}/500</span>
                </label>
              )}
              {error && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{error}</p>}
              {notice && <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-green/20 bg-green/5 px-3 py-2.5 text-xs leading-5 text-green"><Check className="mt-0.5 size-3.5 shrink-0" />{notice}</p>}
              <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-[330px] text-[10px] leading-4 text-ink-muted">El acceso operativo se habilita únicamente tras aprobar la solicitud.</p>
                <button disabled={pending || (decision !== "APPROVE" && reason.trim().length < 5)} type="submit" className={`inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white shadow-sm transition disabled:cursor-wait disabled:opacity-60 sm:w-auto ${decision === "APPROVE" ? "bg-green hover:opacity-90" : decision === "REJECT" ? "bg-red hover:opacity-90" : "bg-amber hover:opacity-90"}`}>
                  {pending ? <><LoaderCircle className="size-4 animate-spin" />Guardando…</> : decision === "APPROVE" ? <><CheckCircle2 className="size-4" />Aprobar acceso</> : decision === "REJECT" ? <><X className="size-4" />Guardar rechazo</> : <><ShieldAlert className="size-4" />Suspender acceso</>}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="grid min-h-[360px] place-items-center text-center">
            <div><span className="mx-auto grid size-12 place-items-center rounded-2xl bg-green/10 text-green"><CheckCircle2 className="size-5" /></span><h2 className="mt-4 text-lg font-semibold">Todo está al día</h2><p className="mt-1 max-w-[280px] text-sm leading-6 text-ink-muted">Las nuevas solicitudes de acceso aparecerán aquí para su revisión.</p></div>
          </div>
        )}
      </section>
    </div>
  );
}

function InfoCard({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: string; href?: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-2xl border border-line bg-surface p-3.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-soft text-ink-muted">{icon}</span>
      <span className="min-w-0 pt-0.5"><span className="block text-[10px] text-ink-muted">{label}</span>{href ? <a className="mt-1 block truncate text-xs font-semibold text-brand hover:underline" href={href}>{value}</a> : <strong className="mt-1 block truncate text-xs font-semibold">{value}</strong>}</span>
    </div>
  );
}

function DecisionButton({ active, onClick, icon, label, tone }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; tone: "green" | "red" | "amber" }) {
  const selectedClasses = tone === "green" ? "border-green/30 bg-green/10 text-green" : tone === "red" ? "border-red/30 bg-red/10 text-red" : "border-amber/30 bg-amber/10 text-amber";
  return <button type="button" aria-pressed={active} onClick={onClick} className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition ${active ? selectedClasses : "border-line bg-surface text-ink-muted hover:bg-surface-soft hover:text-ink"}`}>{icon}{label}</button>;
}
