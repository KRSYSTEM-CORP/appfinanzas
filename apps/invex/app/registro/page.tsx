import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RegistrationForm } from "@/components/registration-form";
import { RegistrationShell } from "@/components/registration-shell";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RegistrationPage() {
  if (await getSession()) redirect("/");
  return (
    <RegistrationShell
      eyebrow="Acceso a INVEX"
      title="Crea tu cuenta"
      description="Cuéntanos sobre tu empresa. Confirmaremos tu correo antes de enviar la solicitud a revisión."
    >
      <RegistrationForm />
      <Link href="/login" className="mt-4 inline-flex items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink lg:hidden">
        <ArrowLeft className="size-3.5" /> Volver al inicio de sesión
      </Link>
    </RegistrationShell>
  );
}
