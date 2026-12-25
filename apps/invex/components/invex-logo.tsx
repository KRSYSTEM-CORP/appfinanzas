import Image from "next/image";

export function InvexLogo({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  return (
    <span aria-label="INVEX" className={`invex-logo inline-flex min-w-0 items-center${onDark ? " invex-logo-on-dark" : ""}`} role="img">
      <Image alt="" src="/brand/invex-logotipo.svg" width={compact ? 92 : 118} height={compact ? 31 : 40} className="block h-auto" unoptimized />
    </span>
  );
}
