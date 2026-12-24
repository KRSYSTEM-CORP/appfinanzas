export function InvexLogo({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  return (
    <span aria-label="INVEX" className={`inline-flex min-w-0 items-center font-sans leading-none tracking-[-0.075em] ${compact ? "text-[1.2rem]" : "text-[1.55rem]"}`} role="img">
      <span aria-hidden="true" className={`font-bold ${inverse ? "text-surface" : "text-ink"}`}>INV</span>
      <span aria-hidden="true" className={`font-extrabold ${inverse ? "text-surface" : "text-brand"}`}>EX</span>
    </span>
  );
}
