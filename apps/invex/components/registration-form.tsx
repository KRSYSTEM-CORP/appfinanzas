"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, Phone, UserRound } from "lucide-react";
import { requestInvexSignupCode } from "@/lib/actions";
import { RegistrationTurnstile } from "@/components/registration-turnstile";
import { COMPANY_CONTACT_FIELDS } from "@/lib/company-contact";

export function RegistrationForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (password !== passwordConfirmation) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    if (!acceptedTerms) {
      setError("Acepta las condiciones para continuar con la solicitud.");
      return;
    }
    if (process.env.NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY && !turnstileToken) {
      setError("Completa la verificación de seguridad para continuar.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    formData.set("turnstileToken", turnstileToken);
    formData.delete("passwordConfirmation");
    for (const name of ["companyName", "fullName", "email", "phone"]) {
      formData.set(name, String(formData.get(name) ?? "").trim());
    }

    startTransition(async () => {
      try {
        const result = await requestInvexSignupCode(formData);
        if (!result.success) {
          setError(result.error);
          setTurnstileToken("");
          setTurnstileKey((current) => current + 1);
          return;
        }
        const query = new URLSearchParams({ verificationId: result.verificationId });
        router.push(`/registro/pendiente?${query.toString()}`);
      } catch {
        setError("No pudimos enviar el código. Intenta de nuevo en unos minutos.");
        setTurnstileToken("");
        setTurnstileKey((current) => current + 1);
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Nombre de la empresa</span>
        <span className="relative block">
          <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input name="companyName" type="text" required autoComplete="organization" maxLength={120} placeholder="Nombre de tu empresa" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
        </span>
      </label>

      <details className="rounded-xl border border-line bg-surface px-3 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-brand">Datos adicionales de la empresa · opcional</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {COMPANY_CONTACT_FIELDS.map((field) => <label key={field.key} className="block">
            <span className="mb-1.5 block text-xs font-medium">{field.label}</span>
            <input name={field.key} maxLength={field.max} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" />
          </label>)}
        </div>
      </details>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Nombre completo</span>
          <span className="relative block">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input name="fullName" type="text" required autoComplete="name" maxLength={120} placeholder="Tu nombre y apellido" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
          </span>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Teléfono</span>
          <span className="relative block">
            <Phone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input name="phone" type="tel" required autoComplete="tel" inputMode="tel" maxLength={40} placeholder="0412 123 4567" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
          </span>
        </label>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Correo electrónico</span>
        <span className="relative block">
          <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <input name="email" type="email" required autoComplete="email" maxLength={254} placeholder="nombre@empresa.com" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
        </span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Contraseña</span>
          <span className="relative block">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input name="password" type={showPassword ? "text" : "password"} required autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 8 caracteres" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-11 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
            <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-ink-muted hover:bg-surface-soft" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </span>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium">Confirma la contraseña</span>
          <span className="relative block">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <input name="passwordConfirmation" type={showConfirmation ? "text" : "password"} required autoComplete="new-password" minLength={8} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} placeholder="Repite tu contraseña" className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-11 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" />
            <button type="button" onClick={() => setShowConfirmation((visible) => !visible)} className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-ink-muted hover:bg-surface-soft" aria-label={showConfirmation ? "Ocultar confirmación" : "Mostrar confirmación"}>
              {showConfirmation ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </span>
        </label>
      </div>

      <RegistrationTurnstile key={turnstileKey} onVerify={setTurnstileToken} />

      <label className="flex items-start gap-2.5 pt-0.5 text-xs leading-5 text-ink-muted">
        <input name="acceptedTerms" type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand" />
        <span>Acepto las condiciones de uso y autorizo a KR System a revisar esta solicitud y contactar a mi empresa.</span>
      </label>

      {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red">{error}</p>}

      <button disabled={pending || !acceptedTerms} type="submit" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60">
        {pending ? <><LoaderCircle className="size-4 animate-spin" />Enviando código…</> : <>Solicitar acceso <ArrowRight className="size-4" /></>}
      </button>

      <p className="pt-1 text-center text-xs leading-5 text-ink-muted">
        ¿Ya tienes una cuenta? <Link href="/login" className="font-medium text-brand underline underline-offset-4">Inicia sesión</Link>
      </p>
      <p className="text-center text-[10px] leading-4 text-ink-muted">Al registrarte, tu acceso queda pendiente de aprobación por un administrador de KR System.</p>
      <p className="text-center text-[10px] leading-4 text-ink-muted">Si tu empresa ya usaba Invex, regístrate con el mismo correo para reclamar tu acceso.</p>
    </form>
  );
}
