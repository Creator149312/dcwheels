"use client";
import { useState, useEffect, useRef } from "react";
import { Share2, Send, Mail, X, QrCode, Download, Copy, Check } from "lucide-react";
import { FacebookIcon, TwitterIcon, LinkedInIcon, WhatsAppIcon, TelegramIcon } from "@components/BrandIcons";
import toast from "react-hot-toast";

function formatShareCount(n) {
  if (!n || n <= 0) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

export default function SharePopup({
  platforms = ["facebook", "twitter", "linkedin", "whatsapp", "telegram", "email"],
  variant = "simple",
  tone = "default",
  url: urlProp,
  title: titleProp = "",
  text: textProp = "",
  activityType = null,
  activityId = null,
  initialShareCount = 0,
}) {
  const [showPopup, setShowPopup] = useState(false);
  const [activeTab, setActiveTab] = useState("links"); // "links" | "qr"
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [shareCount, setShareCount] = useState(initialShareCount || 0);
  const hasRecordedShareRef = useRef(false);
  const qrCanvasRef = useRef(null);

  useEffect(() => {
    setShareCount(initialShareCount || 0);
    hasRecordedShareRef.current = false;
  }, [activityId, initialShareCount]);

  const recordShareIntent = () => {
    if (!activityType || !activityId || hasRecordedShareRef.current) return;
    hasRecordedShareRef.current = true;
    setShareCount((prev) => prev + 1);
    fetch(`/api/activity/${activityType}/${encodeURIComponent(activityId)}/share`, {
      method: "POST",
      keepalive: true,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.shareCount === "number") {
          setShareCount(data.shareCount);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (urlProp) {
        // Resolve relative paths like "/post/abc" against the current origin
        setUrl(urlProp.startsWith("http") ? urlProp : `${window.location.origin}${urlProp}`);
      } else {
        setUrl(window.location.href);
      }
    }
  }, [urlProp]);

  // Lazy-load QR generator only when the user actually opens the QR tab
  useEffect(() => {
    if (!showPopup || activeTab !== "qr" || !qrCanvasRef.current || !url) return;
    let cancelled = false;
    import("@utils/qrCode")
      .then(({ renderQRToCanvas }) => {
        if (!cancelled && qrCanvasRef.current) {
          renderQRToCanvas(qrCanvasRef.current, url, {
            size: 200,
            margin: 2,
            darkColor: "#0f172a",
            lightColor: "#ffffff",
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showPopup, activeTab, url]);

  const cleanShareTitle = String(titleProp || "")
    .replace(/\s+/g, " ")
    .trim();
  const cleanShareText = String(textProp || "")
    .replace(/\s+/g, " ")
    .trim();
  const shareHeadline = cleanShareText || cleanShareTitle;
  const whatsappPayload = shareHeadline ? `${shareHeadline}\n${url}` : url;

  const togglePopup = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    // On mobile devices, try native OS Web Share API first
    if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.share) {
      const isMobile = window.innerWidth < 768 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
      if (isMobile) {
        try {
          await navigator.share({
            title: cleanShareTitle || "Check this out on Spinpapa",
            ...(cleanShareText ? { text: cleanShareText } : {}),
            url: url || window.location.href,
          });
          recordShareIntent();
          return;
        } catch (err) {
          // User aborted share sheet or unsupported payload; fallback to popup modal
          if (err.name === "AbortError") return;
        }
      }
    }

    setShowPopup((prev) => {
      if (!prev) setActiveTab("links");
      return !prev;
    });
  };

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(url);
      recordShareIntent();
      setCopied(true);
      toast.success("Link copied!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Unable to copy link.");
    }
  };

  const handleDownloadQR = async () => {
    try {
      const { downloadQRCode } = await import("@utils/qrCode");
      downloadQRCode(url, "spinpapa-qr.png", 500);
      recordShareIntent();
      toast.success("QR Code downloaded!");
    } catch {
      toast.error("Unable to download QR code.");
    }
  };

  const platformLinks = {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    twitter: shareHeadline
      ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareHeadline)}&url=${encodeURIComponent(url)}`
      : `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}`,
    linkedin: `https://www.linkedin.com/shareArticle?mini=true&url=${encodeURIComponent(url)}${cleanShareTitle ? `&title=${encodeURIComponent(cleanShareTitle)}` : ""}`,
    whatsapp: `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappPayload)}`,
    telegram: shareHeadline
      ? `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareHeadline)}`
      : `https://t.me/share/url?url=${encodeURIComponent(url)}`,
    email: `mailto:?subject=${encodeURIComponent(cleanShareTitle || "Check this out on Spinpapa")}&body=${encodeURIComponent(whatsappPayload)}`,
  };

  const platformIcons = {
    facebook: <FacebookIcon className="text-blue-600" size={24} />,
    twitter: <TwitterIcon className="text-blue-400" size={24} />,
    linkedin: <LinkedInIcon className="text-blue-700" size={24} />,
    whatsapp: <WhatsAppIcon className="text-green-500" size={24} />,
    telegram: <TelegramIcon className="text-sky-500" size={24} />,
    email: <Mail className="text-gray-500" size={24} />,
  };

  // ✅ Conditional button styling
  const isFlat = variant === "flat";
  const buttonClass = isFlat
    ? `relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-sm font-medium transition leading-none active:scale-95 touch-manipulation cursor-pointer ${
        tone === "dark"
          ? "text-white/80 hover:text-white hover:bg-white/10"
          : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
      }`
    : variant === "buttoned"
      ? "relative flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-border bg-muted/60 hover:bg-muted text-foreground text-sm font-medium transition leading-none shadow-xs min-h-[34px] sm:min-h-[36px] md:h-9 active:scale-95 touch-manipulation cursor-pointer"
      : "flex items-center gap-2 w-full text-left px-4 py-2 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer";

  return (
    <div className="relative">
      {/* Trigger Button */}
      <button onClick={togglePopup} className={buttonClass} aria-label="Share" title="Share">
        {isFlat ? <Send size={19} strokeWidth={1.8} /> : <Share2 size={15} />}
        {isFlat && shareCount > 0 && (
          <span className="text-[13px] font-semibold tabular-nums">
            {formatShareCount(shareCount)}
          </span>
        )}
      </button>

      {/* Popup */}
      {showPopup && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex justify-center items-center z-50 p-4"
          onClick={togglePopup}
        >
          <div
            className="bg-card text-card-foreground border border-border p-5 rounded-2xl shadow-xl w-full max-w-sm relative animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close */}
            <button
              onClick={togglePopup}
              className="absolute top-3.5 right-3.5 text-muted-foreground hover:text-foreground transition-colors p-1"
            >
              <X size={16} />
            </button>

            {/* Header Tabs: Links vs QR Code */}
            <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-xl mb-4 mr-6">
              <button
                type="button"
                onClick={() => setActiveTab("links")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === "links"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Share2 size={13} />
                <span>Share Link</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("qr")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === "qr"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <QrCode size={13} />
                <span>QR Code</span>
              </button>
            </div>

            {/* TAB 1: Links & Social Icons */}
            {activeTab === "links" ? (
              <div className="space-y-4">
                {/* URL + Copy */}
                <div className="flex items-center border border-border rounded-xl overflow-hidden bg-background">
                  <input
                    type="text"
                    value={url}
                    readOnly
                    className="flex-1 px-3 py-2 text-xs bg-transparent outline-none text-foreground font-mono truncate"
                  />
                  <button
                    onClick={copyToClipboard}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-muted hover:bg-muted-foreground/10 text-foreground text-xs font-semibold transition-colors shrink-0"
                    title="Copy Link"
                  >
                    {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                {/* Social Icons */}
                <div className="flex justify-around items-center pt-1">
                  {platforms.map((p) => (
                    <a
                      key={p}
                      href={platformLinks[p]}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={recordShareIntent}
                      className="hover:scale-110 active:scale-95 transition-transform p-1.5 rounded-full hover:bg-muted"
                      title={`Share on ${p}`}
                    >
                      {platformIcons[p]}
                    </a>
                  ))}
                </div>
              </div>
            ) : (
              /* TAB 2: Zero-Dependency QR Code */
              <div className="flex flex-col items-center gap-3 py-1">
                <div className="p-3 rounded-2xl bg-white border border-border/60 shadow-inner flex items-center justify-center">
                  <canvas ref={qrCanvasRef} className="block rounded-lg" />
                </div>

                <p className="text-[11px] text-muted-foreground text-center font-medium">
                  Scan with any phone camera to open instantly
                </p>

                <div className="flex items-center gap-2 w-full pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadQR}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition-all shadow-2xs active:scale-95"
                  >
                    <Download size={14} />
                    <span>Download QR</span>
                  </button>
                  <button
                    type="button"
                    onClick={copyToClipboard}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-border hover:bg-muted text-foreground text-xs font-bold transition-all active:scale-95"
                  >
                    {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    <span>{copied ? "Copied" : "Copy Link"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

