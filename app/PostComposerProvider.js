"use client";

import { createContext, useContext, useState, useCallback } from "react";
import dynamic from "next/dynamic";

const InlineQuickComposer = dynamic(
  () => import("@components/InlineQuickComposer"),
  { ssr: false }
);

const PostComposerContext = createContext(() => {});

export function PostComposerProvider({ children }) {
  const [composerProps, setComposerProps] = useState(null);

  const openPostComposer = useCallback((options = {}) => {
    setComposerProps({ ...options });
  }, []);

  const closePostComposer = useCallback(() => {
    setComposerProps(null);
  }, []);

  return (
    <PostComposerContext.Provider value={openPostComposer}>
      {children}
      {composerProps && (
        <InlineQuickComposer
          mode="modal"
          defaultTag={composerProps.defaultTag || ""}
          contentRef={composerProps.contentRef || null}
          communityId={composerProps.communityId}
          communityName={composerProps.communityName || ""}
          communitySlug={composerProps.communitySlug || ""}
          initialEntities={composerProps.initialEntities || []}
          wheelResult={composerProps.wheelResult || null}
          postId={composerProps.postId || null}
          quotedPost={composerProps.quotedPost || null}
          quotedContent={composerProps.quotedContent || null}
          initialMode={composerProps.initialMode || "text"}
          initialText={composerProps.initialText || ""}
          initialImageDataUrl={composerProps.initialImageDataUrl || ""}
          initialPollOptions={composerProps.initialPollOptions || null}
          matchupPromptChips={composerProps.matchupPromptChips || null}
          lockPoll={Boolean(composerProps.lockPoll)}
          onClose={closePostComposer}
        />
      )}
    </PostComposerContext.Provider>
  );
}

export function usePostComposer() {
  return useContext(PostComposerContext);
}
