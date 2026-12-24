"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from "lucide-react";
import { login } from "@/lib/actions";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submitLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const formData = new FormData();
      formData.set("email", email.trim());
      formData.set("password", password);
      const result = await login(formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.replace(result.destination);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <form onSubmit={submitLogin} className="space-y-4">
          <div>
            <p className="text-xs font-medium text-ink-muted">ACCESO DE INVEX</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">Inicia sesión</h2>
            <p className="mt-1.5 text-sm leading-6 text-ink-muted">Entra con tu cuenta de empresa o tu cuenta administradora de KR System.</p>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Correo electrónico</span>
            <span className="relative block">
              <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nombre@empresa.com" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Contraseña</span>
            <span className="relative block">
              <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <input type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tu contraseña" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-12 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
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
    </div>
  );
}
