"use client";

export default function CharProgressRing({ length = 0, max = 600 }) {
  if (length <= 0) return null;

  const remaining = max - length;
  const ratio = Math.min(length / max, 1);

  return (
    <div className="flex items-center gap-1.5" title={`${length}/${max} characters`}>
      {remaining <= 60 && (
        <span
          className={`text-[10px] font-bold tabular-nums ${
            remaining <= 20 ? "text-destructive" : "text-amber-500"
          }`}
        >
          {remaining}
        </span>
      )}
      <svg className="w-4.5 h-4.5 -rotate-90" viewBox="0 0 20 20">
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-border"
        />
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={50.26}
          strokeDashoffset={50.26 * (1 - ratio)}
          strokeLinecap="round"
          className={
            remaining <= 20
              ? "text-destructive"
              : remaining <= 60
              ? "text-amber-500"
              : "text-primary"
          }
        />
      </svg>
    </div>
  );
}
