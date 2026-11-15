"use client";

import Link from "next/link";
import { Repeat2 } from "lucide-react";

const VARIANT_CLASSES = {
  feed:
    "inline-flex min-h-[34px] sm:min-h-[36px] md:h-9 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 hover:bg-primary/20 px-3 py-1.5 text-xs sm:text-sm font-bold leading-none text-primary transition active:scale-95 shrink-0",
  detail:
    "inline-flex items-center gap-1.5 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl border border-primary/25 bg-primary/10 hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed text-primary text-xs sm:text-sm font-bold transition-all active:scale-95 shrink-0",
};

export default function RemixButton({
  href = null,
  onClick = null,
  label = "Remix",
  count = 0,
  disabled = false,
  title = "Remix and customize your own version",
  variant = "feed",
  className = "",
}) {
  const cls = `${VARIANT_CLASSES[variant] || VARIANT_CLASSES.feed} ${className}`.trim();

  const content = (
    <>
      <Repeat2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
      <span>{label}</span>
      {count > 0 && (
        <span className="opacity-80 font-semibold tabular-nums">{count}</span>
      )}
    </>
  );

  if (href && !disabled) {
    return (
      <Link href={href} className={cls} title={title} aria-label={label}>
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick || undefined}
      disabled={disabled}
      className={cls}
      title={title}
      aria-label={label}
    >
      {content}
    </button>
  );
}
