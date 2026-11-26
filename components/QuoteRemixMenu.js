"use client";

import { MessageCircle, Repeat2 } from "lucide-react";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function formatCompactCount(count) {
  if (!count || count <= 0) return "";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(count);
}

export default function QuoteRemixMenu({ content, quoteCount = 0, onRemix }) {
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const openPostComposer = usePostComposer();
  const contentLabel = content.type === "wheel" ? "wheel" : "list";

  const handleQuote = () => {
    if (!session) {
      openLoginPrompt?.("Sign in to quote this content");
      return;
    }

    openPostComposer({ quotedContent: content });
  };

  const handleRemix = () => {
    if (!session) {
      openLoginPrompt?.("Sign in to remix this content");
      return;
    }

    onRemix();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Quote or remix ${contentLabel}`}
          title={`Quote or remix this ${contentLabel}`}
          className="relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-medium leading-none text-muted-foreground transition hover:bg-muted/60 hover:text-foreground active:scale-95 touch-manipulation"
        >
          <Repeat2 size={21} strokeWidth={1.8} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-36">
        <DropdownMenuItem onSelect={handleQuote}>
          <MessageCircle size={15} className="mr-2" />
          <span>Quote</span>
          {quoteCount > 0 && (
            <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">
              {formatCompactCount(quoteCount)}
            </span>
          )}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleRemix}>
          <Repeat2 size={15} className="mr-2" />
          <span>Remix</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
