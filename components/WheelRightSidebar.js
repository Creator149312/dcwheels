import Link from "next/link";
import { ChevronRight, Compass, Disc3 } from "lucide-react";

function formatCompactCount(count) {
  const num = Number(count) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(num);
}

export default function WheelRightSidebar({ hub = null, wheels = [] }) {
  if (!hub && (!wheels || wheels.length === 0)) return null;

  return (
    <div className="flex flex-col h-full">
      {hub && (
        <div className="pb-2.5 mb-2.5 border-b border-border/60">
          <Link
            href={hub.href}
            className="group flex items-center gap-3 p-2 rounded-xl bg-muted/40 hover:bg-muted/70 border border-border/60 transition-colors"
          >
            <div className="w-10 h-10 rounded-lg overflow-hidden bg-muted flex-shrink-0 border border-border/50 flex items-center justify-center">
              {hub.image ? (
                <img
                  src={hub.image}
                  alt={hub.title}
                  width="40"
                  height="40"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Compass className="w-4 h-4 text-muted-foreground" />
              )}
            </div>

            <div className="flex flex-col flex-1 min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {hub.label}
              </span>
              <span className="text-sm font-semibold text-foreground truncate group-hover:underline">
                {hub.title}
              </span>
            </div>

            <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all flex-shrink-0" />
          </Link>
        </div>
      )}

      {wheels.length > 0 && (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="px-1.5 pb-2 flex items-center justify-between">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Spin Next
            </h2>
          </div>

          <div className="space-y-1">
            {wheels.map((wheel) => {
              const subtitle =
                wheel.spinCount > 0
                  ? `${formatCompactCount(wheel.spinCount)} ${wheel.spinCount === 1 ? "spin" : "spins"}`
                  : wheel.optionCount > 0
                    ? `${wheel.optionCount} ${wheel.optionCount === 1 ? "option" : "options"}`
                    : "Spin wheel";

              return (
                <Link
                  key={wheel.id}
                  href={wheel.href}
                  className="group flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-muted/60 transition-colors"
                >
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-muted/60 flex-shrink-0 border border-border/50 flex items-center justify-center">
                    {wheel.preview ? (
                      <img
                        src={wheel.preview}
                        alt={wheel.title}
                        width="44"
                        height="44"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <Disc3 className="w-5 h-5 text-muted-foreground/60" />
                    )}
                  </div>

                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-[13px] font-semibold text-foreground leading-snug line-clamp-2 group-hover:underline">
                      {wheel.title}
                    </span>
                    <span className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {subtitle}
                    </span>
                  </div>

                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
