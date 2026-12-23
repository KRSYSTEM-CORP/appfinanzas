import Link from "next/link";
import { ArrowLeft, MailQuestion } from "lucide-react";
import { RegistrationShell } from "@/components/registration-shell";
import { RegistrationVerification } from "@/components/registration-verification";

export default async function PendingRegistrationPage({
  searchParams,
}: {
  searchParams: Promise<{ verificationId?: string | string[] }>;
}) {
  const params = await searchParams;
  const verificationId = typeof params.verificationId === "string" ? params.verificationId : "";

  return (
    <RegistrationShell
      eyebrow="Verificación de correo"
      title={verificationId ? "Confirma tu correo" : "Solicitud de acceso"}
      description={verificationId ? "Un último paso para que KR System pueda revisar tu solicitud." : "Necesitas iniciar el registro para verificar tu correo."}
    >
      {verificationId ? (
        <RegistrationVerification verificationId={verificationId} />
      ) : (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-soft/60 px-4 py-3">
            <MailQuestion className="mt-0.5 size-4 shrink-0 text-amber" />
            <p className="text-xs leading-5 text-ink-muted">No encontramos una solicitud pendiente para confirmar. Empieza el registro para recibir un nuevo código.</p>
          </div>
          <Link href="/registro" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-deep">
            <ArrowLeft className="size-4" /> Volver al registro
          </Link>
        </div>
      )}
    </RegistrationShell>
  );
}
