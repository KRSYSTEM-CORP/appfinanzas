"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { ArrowLeft, ArrowRight, LoaderCircle, LockKeyhole, UserRound } from "lucide-react";
import { createFirstManagerPin, logout, unlockProfile, type InvexProfile } from "@/lib/actions";

export function ProfileGate({ companyName, profiles }: { companyName: string; profiles: InvexProfile[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<InvexProfile | null>(null);
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setError("");
    startTransition(async () => {
      const result = selected.access === "create"
        ? await createFirstManagerPin(selected.id, pin, confirmation)
        : await unlockProfile(selected.id, pin);
      if (!result.success) {
        setError(result.error ?? "No se pudo validar el perfil.");
        setPin("");
        setConfirmation("");
        return;
      }
      router.replace("/");
      router.refresh();
    });
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-8 sm:px-6">
      <section className="w-full max-w-[520px] rounded-[28px] border border-line bg-surface p-5 shadow-card sm:p-8">
        <div className="mb-7 flex items-center justify-between gap-4">
          <div><p className="text-xs font-medium text-ink-muted">INVEX · {companyName}</p><h1 className="mt-1 text-xl font-semibold tracking-tight">Selecciona tu perfil</h1></div>
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><LockKeyhole className="size-5" /></span>
        </div>

        {!selected ? (
          <div className="space-y-2">
            {profiles.length === 0 ? <p className="rounded-2xl bg-surface-soft p-4 text-sm leading-6 text-ink-muted">No hay perfiles activos en esta empresa. Cierra sesión y consulta con el administrador.</p> : profiles.map((profile) => (
              <button key={profile.id} type="button" onClick={() => { setSelected(profile); setPin(""); setConfirmation(""); setError(""); }} className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line px-3.5 py-3 text-left transition hover:border-brand/40 hover:bg-surface-soft/70">
                <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-soft text-ink-muted">
                  {profile.photoDataUrl ? <Image src={profile.photoDataUrl} width={40} height={40} alt="" unoptimized className="size-full object-cover" /> : <UserRound className="size-5" />}
                </span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{profile.name}</span><span className="mt-0.5 block text-xs text-ink-muted">{profile.roleName ?? (profile.role === "GERENTE" ? "Gerente" : "Vendedor")}{profile.access !== "pin" ? " · requiere configuración" : ""}</span></span>
                <ArrowRight className="size-4 shrink-0 text-ink-muted" />
              </button>
            ))}
            <form action={logout} className="pt-4"><button className="w-full rounded-xl py-2 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-ink">Cerrar sesión</button></form>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <button type="button" onClick={() => { setSelected(null); setPin(""); setConfirmation(""); setError(""); }} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"><ArrowLeft className="size-3.5" />Cambiar perfil</button>
            <div className="rounded-2xl bg-surface-soft/70 px-4 py-3"><p className="text-sm font-semibold">{selected.name}</p><p className="mt-0.5 text-xs text-ink-muted">{selected.roleName ?? (selected.role === "GERENTE" ? "Gerente" : "Vendedor")}</p></div>
            {selected.access === "ask-manager" ? (
              <div className="rounded-2xl border border-line p-4 text-sm leading-6 text-ink-muted">Este perfil todavía no tiene PIN. Pídele al gerente que asigne uno desde KR POS y vuelve a intentarlo.</div>
            ) : (
              <>
                <label className="block"><span className="mb-1.5 block text-xs font-medium">{selected.access === "create" ? "Crea tu PIN de cuatro números" : "PIN de cuatro números"}</span><input type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-center text-xl tracking-[0.5em] outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" aria-label="PIN de cuatro números" /></label>
                {selected.access === "create" && <label className="block"><span className="mb-1.5 block text-xs font-medium">Confirma el PIN</span><input type="password" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4}" maxLength={4} value={confirmation} onChange={(event) => setConfirmation(event.target.value.replace(/\D/g, "").slice(0, 4))} className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-center text-xl tracking-[0.5em] outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" aria-label="Confirma el PIN de cuatro números" /></label>}
                {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red">{error}</p>}
                <button disabled={pending || pin.length !== 4 || (selected.access === "create" && confirmation.length !== 4)} type="submit" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60">
                  {pending ? <LoaderCircle className="size-4 animate-spin" /> : <>{selected.access === "create" ? "Crear PIN y entrar" : "Entrar a Invex"}<ArrowRight className="size-4" /></>}
                </button>
              </>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
