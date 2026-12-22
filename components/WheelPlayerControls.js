import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Pencil,
  ListOrdered,
} from "lucide-react";
import { switchWheelToList } from "@/utils/wheelToListBridge";

export default function WheelPlayerControls({
  handleSpinClick,
  mustSpin,
  handleToggleFullScreen,
  isFullScreen,
  segData,
  wheelData,
  saveWheelData,
  router,
  muted,
  setMuted,
  onEditClick,
  wheelTitle,
  wheelDescription,
  wheelId,
  authorHandle,
}) {
  const toggleMute = () => {
    setMuted((prev) => !prev);
  };

  const handleSwitchToList = (e) => {
    e.preventDefault();
    e.stopPropagation();

    // 1. If saveWheelData is available, ensure current wheel edits are flushed
    if (typeof saveWheelData === "function") {
      try {
        saveWheelData(segData, wheelData);
      } catch (err) {
        console.warn("Failed saving wheel before switch:", err);
      }
    }

    // 2. Convert current wheel segments + title/desc into List draft
    const targetUrl = switchWheelToList({
      segData,
      wheelData,
      wheelTitle,
      wheelDescription,
    });

    // 3. Route to list creation page
    if (router && typeof router.push === "function") {
      router.push(targetUrl);
    } else {
      window.location.href = targetUrl;
    }
  };

  return (
    <div className="absolute bottom-0 left-0 z-10 flex w-full items-center justify-between gap-2 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-2.5 pb-2 pt-6 text-white pointer-events-none sm:px-4 sm:pb-2.5 sm:pt-8">
      {/* Left Controls: Play/Pause + Volume */}
      <div className="flex items-center gap-0.5 sm:gap-1.5 pointer-events-auto">
        {/* Play/Pause */}
        <button
          type="button"
          onClick={handleSpinClick}
          className="flex h-9 w-9 items-center justify-center rounded-full text-white/95 transition-colors hover:bg-white/15 hover:text-white active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] touch-manipulation cursor-pointer sm:h-10 sm:w-10"
          aria-label={mustSpin ? "Pause wheel" : "Spin wheel"}
          title={mustSpin ? "Pause wheel" : "Spin wheel"}
        >
          {mustSpin ? (
            <Pause size={19} strokeWidth={2} />
          ) : (
            <Play size={19} strokeWidth={2} />
          )}
        </button>

        {/* Mute/Unmute */}
        <button
          type="button"
          onClick={toggleMute}
          className="flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 hover:text-white active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] touch-manipulation cursor-pointer sm:h-10 sm:w-10"
          title={muted ? "Unmute" : "Mute"}
          aria-label={muted ? "Unmute sounds" : "Mute sounds"}
        >
          {muted ? (
            <VolumeX size={19} strokeWidth={2} />
          ) : (
            <Volume2 size={19} strokeWidth={2} />
          )}
        </button>
      </div>

      {/* Right Controls: Switch to List, Edit, Fullscreen */}
      <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
        {/* Switch to List Button */}
        <button
          type="button"
          onClick={handleSwitchToList}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-black/65 hover:text-white active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-white/80 touch-manipulation cursor-pointer sm:h-8 sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold"
          title="Convert this wheel into a rankable list or tier board"
          aria-label="Switch to List"
        >
          <ListOrdered size={16} strokeWidth={2} />
          <span className="hidden sm:inline">Switch to List</span>
        </button>

        {/* Edit button — opens the in-place Wheel Editor (Bottom Sheet on mobile, right sidebar on desktop) */}
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-black/65 hover:text-white active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-white/80 touch-manipulation cursor-pointer sm:h-8 sm:w-auto sm:gap-1.5 sm:px-3 sm:text-xs sm:font-semibold"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof window !== "undefined" && wheelId) {
              try {
                const raw = window.localStorage.getItem("SpinpapaWheel") || "{}";
                const parsed = JSON.parse(raw);
                parsed.forkedFrom = {
                  wheelId: String(wheelId),
                  authorHandle: authorHandle || null,
                };
                window.localStorage.setItem("SpinpapaWheel", JSON.stringify(parsed));
              } catch {}
            }
            if (typeof onEditClick === "function") {
              onEditClick();
            }
          }}
          aria-label="Edit wheel entries"
          title="Edit wheel entries"
        >
          <Pencil size={15} strokeWidth={2} />
          <span className="hidden sm:inline">Edit</span>
        </button>

        {/* Fullscreen Button */}
        <button
          type="button"
          onClick={handleToggleFullScreen}
          className="flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 hover:text-white active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-white/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] touch-manipulation cursor-pointer sm:h-10 sm:w-10"
          aria-label={isFullScreen ? "Exit full screen" : "Enter full screen"}
          title={isFullScreen ? "Exit full screen" : "Enter full screen"}
        >
          {isFullScreen ? (
            <Minimize size={19} strokeWidth={2} />
          ) : (
            <Maximize size={19} strokeWidth={2} />
          )}
        </button>
      </div>
    </div>
  );
}
