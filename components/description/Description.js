"use client";
import { useState } from "react";
import RelatedTopicLinks from "@components/RelatedTopicLinks";

/**
 * Resolves image src and label from a wheel segment item.
 * Handles three historical formats:
 *  1. Old:    item.text = '<img src="data:image/png;base64,...">Mario'  (HTML in text)
 *  2. Mid:    item.image = { uri: "https://..." }                       (image object)
 *  3. New:    item.image = "https://blob.vercel-storage.com/..."        (blob URL string)
 */
function parseSegmentItem(item) {
  const rawText = item?.text ?? "";

  // Format 2 & 3 — separate image field
  const imgFromField =
    typeof item?.image === "string"
      ? item.image
      : item?.image?.uri ?? null;

  if (imgFromField) {
    return { label: rawText, imgSrc: imgFromField };
  }

  // Format 1 — HTML embedded in text string
  if (typeof rawText === "string" && rawText.includes("<img")) {
    const srcMatch = rawText.match(/src=["']([^"']+)["']/i);
    const imgSrc = srcMatch ? srcMatch[1] : null;
    const label = rawText.replace(/<[^>]+>/g, "").trim();
    return { label, imgSrc };
  }

  return { label: rawText, imgSrc: null };
}

export default function Description({ 
  pageData, 
  wordsList, 
  tags = [], 
  relatedTopics = [], 
}) {
  // Description & list items stay server-rendered in the DOM for SEO,
  // but collapse to a sleek 1-line YouTube-style trigger by default.
  const [expanded, setExpanded] = useState(false);

  const optionCount = Array.isArray(wordsList?.data) ? wordsList.data.length : 0;
  const firstParagraph = Array.isArray(pageData?.content)
    ? pageData.content.find((item) => item?.type === "paragraph" && item?.text)?.text || ""
    : "";
  const rawPreview = (firstParagraph || wordsList?.description || "").replace(/\s+/g, " ").trim();
  const hasContent =
    Boolean(rawPreview) ||
    (Array.isArray(pageData?.content) && pageData.content.length > 0) ||
    optionCount > 0 ||
    tags.length > 0 ||
    relatedTopics.length > 0;

  if (!hasContent) return null;

  return (
    <div className="mb-1 sm:mb-2">
      <div
        className={`rounded-xl border border-border/40 transition-colors ${
          expanded ? "bg-muted/40 p-3" : "bg-muted/35 hover:bg-muted/60"
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={`w-full flex items-center justify-between gap-2 text-left ${
            expanded ? "pb-2 border-b border-border/40" : "px-3 py-1.5"
          }`}
        >
          <div className="min-w-0 flex-1 flex items-center gap-1.5 text-xs sm:text-[13px] text-muted-foreground">
            {optionCount > 0 && (
              <span className="font-semibold text-foreground/90 shrink-0">
                {optionCount} {optionCount === 1 ? "option" : "options"}
              </span>
            )}
            {optionCount > 0 && (rawPreview || tags.length > 0) && (
              <span aria-hidden="true" className="opacity-45 shrink-0">·</span>
            )}
            {rawPreview ? (
              <span className="truncate">{rawPreview}</span>
            ) : tags.length > 0 ? (
              <span className="truncate">
                {tags.slice(0, 3).map((t) => `#${t}`).join(" ")}
              </span>
            ) : (
              <span className="truncate">View details &amp; items</span>
            )}
          </div>
          <span className="shrink-0 text-xs font-semibold text-foreground/80">
            {expanded ? "Show less" : "...more"}
          </span>
        </button>

        {/* Server-rendered collapsible body (stays in DOM for SEO crawlers) */}
        <div
          className={`overflow-hidden transition-[max-height,opacity] duration-300 ease-in-out ${
            expanded ? "max-h-[3000px] opacity-100 pt-2.5" : "max-h-0 opacity-0"
          }`}
        >
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {tags.map((tag) => (
                <a
                  key={tag}
                  href={`/search?q=${encodeURIComponent(tag)}`}
                  className="text-xs font-semibold text-foreground/80 hover:text-foreground hover:underline transition-colors px-2.5 py-0.5 bg-foreground/[0.06] border border-border/60 rounded-full"
                >
                  #{tag}
                </a>
              ))}
            </div>
          )}

          {relatedTopics.length > 0 && (
            <div className="mb-2.5">
              <RelatedTopicLinks topics={relatedTopics} />
            </div>
          )}

          <div className="text-sm sm:text-[15px] text-foreground/90 leading-relaxed whitespace-pre-wrap">
            {!pageData ? (
              wordsList?.description ? (
                <p className="mb-1">{wordsList.description}</p>
              ) : null
            ) : (
              pageData.content.map((item, i) => {
                if (item.type === "paragraph")
                  return (
                    <p key={i} className="mb-3 text-sm sm:text-[15px] text-foreground/90">
                      {item.text}
                    </p>
                  );
                if (item.type === "image") {
                  // Normalise field names: old data may use `url` or `href` instead of `src`
                  const imgSrc = item.src || item.url || item.href || null;
                  if (!imgSrc) return null;
                  return (
                    <figure key={i} className="mb-3">
                      <img
                        src={imgSrc}
                        alt={item.alt || item.caption || ""}
                        loading="lazy"
                        className="rounded-lg max-w-full h-auto block"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      {item.caption && (
                        <figcaption className="mt-1 text-xs text-center text-muted-foreground">
                          {item.caption}
                        </figcaption>
                      )}
                    </figure>
                  );
                }
                if (item.type === "link")
                  return (
                    <a
                      key={i}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline inline-block mb-3 text-sm sm:text-[15px]"
                    >
                      {item.text}
                    </a>
                  );
                if (item.type === "heading") {
                  const H = `h${item.level}`;
                  const sizes = ["text-xl", "text-lg", "text-base", "text-sm"];
                  return (
                    <H key={i} className={`${sizes[item.level - 1] || "text-sm"} font-bold mb-2 text-foreground`}>
                      {item.text}
                    </H>
                  );
                }
                return null;
              })
            )}
          </div>

          {wordsList?.data && wordsList.data.length > 0 && (
            <div className="mt-2 pt-2.5 border-t border-border/40">
              <h4 className="text-[11px] font-bold text-muted-foreground mb-2 uppercase tracking-wider">
                List Items ({optionCount})
              </h4>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                {wordsList.data.map((item, index) => {
                  const { label, imgSrc } = parseSegmentItem(item);
                  return (
                    <li key={index} className="flex items-center gap-2 text-sm text-muted-foreground font-medium leading-tight">
                      {imgSrc && (
                        <img
                          src={imgSrc}
                          alt={label || ""}
                          width={24}
                          height={24}
                          loading="lazy"
                          className="rounded object-cover flex-shrink-0"
                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                        />
                      )}
                      {!imgSrc && <span className="text-muted-foreground/50">•</span>}
                      {label && <span>{label}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="mt-3 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            Show less
          </button>
        </div>
      </div>
    </div>
  );
}
