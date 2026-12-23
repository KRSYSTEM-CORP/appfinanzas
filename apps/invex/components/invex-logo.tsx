type InvexMarkProps = { className?: string };

export function InvexMark({ className }: InvexMarkProps) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 48 48">
      <path d="M24 4 41 13.5v21L24 44 7 34.5v-21L24 4Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="3" />
      <path d="M12 15h11v4h-3.5v10H23v4H12v-4h3.5V19H12v-4Zm15.5 0h5l4.5 6.25L41.5 15h5l-7 9 7 9h-5l-4.5-6.25L32.5 33h-5l7-9-7-9Z" fill="currentColor" />
    </svg>
  );
}

export function InvexLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span aria-label="INVEX" className="inline-flex min-w-0 items-center gap-2.5 text-brand" role="img">
      <InvexMark className={`shrink-0 ${compact ? "size-9" : "size-11"}`} />
      <span className={`truncate font-semibold tracking-[0.1em] text-ink ${compact ? "text-sm" : "text-base"}`}>INVEX</span>
    </span>
  );
}
