import type { SVGProps } from "react";

type InvexMarkProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "children">;

/** Compact IX monogram for navigation, app icons, and login screens. */
export function InvexMark({ className, ...props }: InvexMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 48 48"
      {...props}
    >
      <path
        d="M24 4 41 13.5v21L24 44 7 34.5v-21L24 4Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="3"
      />
      <path
        d="M12 15h11v4h-3.5v10H23v4H12v-4h3.5V19H12v-4Zm15.5 0h5l4.5 6.25L41.5 15h5l-7 9 7 9h-5l-4.5-6.25L32.5 33h-5l7-9-7-9Z"
        fill="currentColor"
      />
    </svg>
  );
}

export type InvexLogoProps = {
  /** Visual scale only. The logo inherits its color from CSS tokens. */
  size?: "compact" | "default" | "large";
  /** Hide the name when the available space only fits the mark. */
  showWordmark?: boolean;
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
};

const sizes = {
  compact: { mark: "size-8", wordmark: "text-sm", gap: "gap-2" },
  default: { mark: "size-10", wordmark: "text-base", gap: "gap-2.5" },
  large: { mark: "size-12", wordmark: "text-xl", gap: "gap-3" },
} as const;

/** Shared Invex identity lockup for app chrome and authentication surfaces. */
export function InvexLogo({
  size = "default",
  showWordmark = true,
  className,
  markClassName,
  wordmarkClassName,
}: InvexLogoProps) {
  const scale = sizes[size];

  return (
    <span
      aria-label="INVEX"
      className={`inline-flex min-w-0 items-center ${scale.gap} text-primary ${className ?? ""}`}
      role="img"
    >
      <InvexMark className={`shrink-0 ${scale.mark} ${markClassName ?? ""}`} />
      {showWordmark && (
        <span
          className={`truncate font-semibold tracking-[0.1em] text-foreground ${scale.wordmark} ${wordmarkClassName ?? ""}`}
        >
          INVEX
        </span>
      )}
    </span>
  );
}
