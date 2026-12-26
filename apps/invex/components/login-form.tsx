"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from "lucide-react";
import { login, requestInvexAccessAppeal } from "@/lib/actions";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [appealAvailable, setAppealAvailable] = useState(false);
  const [appealing, setAppealing] = useState(false);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  function submitLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice(""); setAppealAvailable(false); setAppealing(false);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("email", email.trim());
      formData.set("password", password);
      const result = await login(formData);
      if (!result.success) {
        setError(result.error);
        setAppealAvailable(Boolean(result.appealAvailable));
        return;
      }
      router.replace(result.destination);
      router.refresh();
    });
  }

  function submitAppeal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice("");
    const data = new FormData();
    data.set("email", email.trim()); data.set("password", password); data.set("reason", reason);
    startTransition(async () => {
      try {
        const result = await requestInvexAccessAppeal(data);
        if (!result.success) { setError(result.error ?? "No pudimos enviar la apelación."); return; }
        setNotice("Apelación enviada. KR System revisará tu solicitud y te avisará por correo.");
        setAppealing(false); setAppealAvailable(false); setReason(""); setPassword("");
      } catch {
        setError("No pudimos enviar la apelación. Intenta de nuevo.");
      }
    });
  }

  return (
    <div className="space-y-5">
      <form onSubmit={submitLogin} className="space-y-4">
          <div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">Inicia sesión</h2>
            <p className="mt-1.5 text-sm leading-6 text-ink-muted">Cuenta de empresa o administrador de KR System.</p>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Correo electrónico</span>
            <span className="relative block">
              <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input type="email" required autoComplete="username" value={email} onChange={(event) => { setEmail(event.target.value); setAppealAvailable(false); setAppealing(false); }} placeholder="nombre@empresa.com" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Contraseña</span>
            <span className="relative block">
              <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => { setPassword(event.target.value); setAppealAvailable(false); setAppealing(false); }} placeholder="Tu contraseña" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-12 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
              <button type="button" onClick={() => setShowPassword((show) => !show)} className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-ink-muted hover:bg-surface-soft" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </span>
          </label>
          {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red">{error}</p>}
        <button disabled={pending} type="submit" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60">
          {pending ? <><LoaderCircle className="size-4 animate-spin" />Validando acceso…</> : <>Continuar <ArrowRight className="size-4" /></>}
        </button>
      </form>
      {notice && <p role="status" className="rounded-xl bg-green/10 p-3 text-sm text-green">{notice}</p>}
      {appealAvailable && !appealing && <button type="button" onClick={() => { setAppealing(true); setError(""); }}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-brand/30 px-4 text-sm font-semibold text-brand">
        Apelar con KR System <ArrowRight className="size-4" />
      </button>}
      {appealing && <form onSubmit={submitAppeal} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <h3 className="font-semibold">Solicitar revisión</h3>
        <p className="text-xs leading-5 text-ink-muted">Explica a KR System por qué solicitas recuperar el acceso. Tu cuenta seguirá limitada hasta que se apruebe.</p>
        <label className="block text-xs font-medium">Motivo de la apelación
          <textarea required minLength={10} maxLength={1000} rows={4} value={reason} onChange={(event) => setReason(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-canvas p-3 text-sm" placeholder="Describe tu situación…" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button disabled={pending} type="submit" className="min-h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-60">Enviar apelación</button>
          <button type="button" onClick={() => setAppealing(false)} className="min-h-10 rounded-xl border border-line px-4 text-sm">Cancelar</button>
        </div>
      </form>}
    </div>
  );
}
