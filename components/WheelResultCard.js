"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Disc3, ArrowUpRight } from "lucide-react";
import { IMAGE_ONLY_RESULT_LABEL } from "@lib/wheelResult";

const SAFE_COLOR_PATTERN = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export default function WheelResultCard({
  wheelResult,
  contentRef,
  href = "",
  preview = false,
  showCta = preview || Boolean(href),
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const resultImageUrl = wheelResult?.resultImageUrl || "";
  useEffect(() => {
    setImageFailed(false);
  }, [resultImageUrl]);

  if (!wheelResult?.resultLabel) return null;

  const hasImage = Boolean(resultImageUrl) && !imageFailed;
  const imageOnly = hasImage && wheelResult.resultLabel === IMAGE_ONLY_RESULT_LABEL;
  const wheelTitle =
    wheelResult.wheelTitle || contentRef?.title || "Wheel result";
  const color = SAFE_COLOR_PATTERN.test(wheelResult.sliceColor || "")
    ? wheelResult.sliceColor
    : "#A1A1AA";
  const sliceCount = Number.isInteger(Number(wheelResult.sliceCount))
    ? Number(wheelResult.sliceCount)
    : 0;
  const callToAction = (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-foreground">
      Spin it <ArrowUpRight size={13} />
    </span>
  );

  return (
    <div className={`${preview ? "mx-0" : "mx-4 sm:mx-0"} mb-3 overflow-hidden rounded-xl border border-border/70 bg-muted/20`}>
      <div className={`p-3.5 sm:p-4 ${hasImage && !imageOnly ? "flex items-center gap-3" : ""}`}>
        {hasImage && !imageOnly && (
          <div className="relative h-[84px] w-[84px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#1C1C21]">
            <Image
              src={resultImageUrl}
              alt={wheelResult.resultLabel}
              width={84}
              height={84}
              unoptimized
              onError={() => setImageFailed(true)}
              className="h-full w-full object-cover object-[50%_20%]"
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span>Landed on</span>
          </div>
          {sliceCount > 0 && (
            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
              1 of {sliceCount} {sliceCount === 1 ? "slice" : "slices"}
            </span>
          )}
        </div>

        {hasImage && imageOnly ? (
          <div className="relative mt-3 h-[200px] max-h-[240px] overflow-hidden rounded-xl border border-white/10 bg-[#1C1C21]">
            <Image
              src={resultImageUrl}
              alt=""
              fill
              unoptimized
              aria-hidden="true"
              className="scale-110 object-cover opacity-35 blur-2xl"
            />
            <Image
              src={resultImageUrl}
              alt={wheelResult.resultLabel}
              fill
              unoptimized
              onError={() => setImageFailed(true)}
              className="object-contain p-2"
            />
          </div>
        ) : (
          <p className="mt-2 break-words text-lg font-extrabold leading-tight text-foreground sm:text-xl">
            {wheelResult.resultLabel}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/50 pt-2.5">
          <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
            <Disc3 size={14} className="shrink-0" />
            <span className="truncate">{wheelTitle}</span>
          </div>
          {showCta && (
            href && !preview ? (
              <Link
                href={href}
                onClick={(event) => event.stopPropagation()}
                className="rounded-full border border-border px-2.5 py-1.5 transition hover:bg-muted"
                aria-label={`Spin ${wheelTitle}`}
              >
                {callToAction}
              </Link>
            ) : (
              <span className="rounded-full border border-border px-2.5 py-1.5">
                {callToAction}
              </span>
            )
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
