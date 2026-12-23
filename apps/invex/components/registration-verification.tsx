"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Clock3, LoaderCircle, MailCheck, ShieldCheck } from "lucide-react";
import { confirmInvexSignupCode, resendInvexSignupCode } from "@/lib/actions";

const RESEND_COOLDOWN_SECONDS = 30;

function readPendingEmail() {
  try {
    return window.sessionStorage.getItem("invex-pending-email") ?? "";
  } catch {
    return "";
  }
}

function clearPendingEmail() {
  try {
    window.sessionStorage.removeItem("invex-pending-email");
  } catch {
    // The verification flow does not depend on browser storage.
  }
}

export function RegistrationVerification({ verificationId }: { verificationId: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const [complete, setComplete] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setEmail(readPendingEmail());
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  function confirmCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== 6 || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await confirmInvexSignupCode(verificationId, code);
        if (!result.success) {
          setError(result.error ?? "El código no se pudo verificar.");
          return;
        }
        clearPendingEmail();
        setComplete(true);
      } catch {
        setError("No pudimos confirmar el código. Intenta de nuevo.");
      }
    });
  }

  function resendCode() {
    if (resendCooldown > 0 || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await resendInvexSignupCode(verificationId);
        if (!result.success) {
          setError(result.error ?? "No pudimos reenviar el código.");
          return;
        }
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      } catch {
        setError("No pudimos reenviar el código. Intenta de nuevo.");
      }
    });
  }

  if (complete) {
    return (
      <div className="space-y-5 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-green/10 text-green"><Check className="size-7" /></span>
        <div>
          <h3 className="text-lg font-semibold">Solicitud enviada</h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">Tu correo quedó confirmado. Un administrador de KR System revisará el acceso de {email ? <span className="font-medium text-ink">{email}</span> : "tu empresa"} y te notificará cuando la solicitud tenga una respuesta.</p>
        </div>
        <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-soft/60 px-4 py-3 text-left">
          <Clock3 className="mt-0.5 size-4 shrink-0 text-amber" />
          <p className="text-xs leading-5 text-ink-muted">El acceso a INVEX estará disponible después de la aprobación. No necesitas crear otra cuenta.</p>
        </div>
        <Link href="/login" onClick={clearPendingEmail} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-deep">
          Ir al inicio de sesión <ArrowLeft className="size-4 rotate-180" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={confirmCode} className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-soft/60 px-4 py-3">
        <MailCheck className="mt-0.5 size-4 shrink-0 text-brand" />
        <p className="text-xs leading-5 text-ink-muted">
          Enviamos un código de 6 dígitos{email ? <> a <span className="font-medium text-ink">{email}</span></> : " al correo que registraste"}. Escríbelo para confirmar tu solicitud.
        </p>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-xs font-medium">Código de verificación</span>
        <input
          name="code"
          type="text"
          required
          autoFocus
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="000000"
          className="h-14 w-full rounded-xl border border-line bg-surface px-4 text-center text-xl font-semibold tracking-[.45em] tabular outline-none transition placeholder:text-ink-muted/35 focus:border-brand focus:ring-4 focus:ring-brand/10"
        />
      </label>

      {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red">{error}</p>}

      <button disabled={pending || code.length !== 6} type="submit" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60">
        {pending ? <><LoaderCircle className="size-4 animate-spin" />Confirmando…</> : <>Confirmar correo <ArrowLeft className="size-4 rotate-180" /></>}
      </button>

      <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
        <button type="button" onClick={resendCode} disabled={pending || resendCooldown > 0} className="font-medium text-brand underline underline-offset-4 disabled:cursor-not-allowed disabled:text-ink-muted disabled:no-underline">
          {resendCooldown > 0 ? `Reenviar código en ${resendCooldown}s` : "Reenviar código"}
        </button>
        <Link href="/registro" className="shrink-0 text-ink-muted underline underline-offset-4 hover:text-ink">Cambiar datos</Link>
      </div>

      <p className="flex items-start gap-2 border-t border-line pt-4 text-[11px] leading-5 text-ink-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        Después de confirmar tu correo, KR System revisará la solicitud antes de habilitar el acceso.
      </p>
      <p className="text-center text-xs text-ink-muted">¿Ya tienes una cuenta? <Link href="/login" className="font-medium text-brand underline underline-offset-4">Inicia sesión</Link></p>
    </form>
  );
}
