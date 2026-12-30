"use client";
import { useState } from "react";
import { timeAgo } from "./helpers";
import CommentForm from "./CommentForm";
import RepliesList from "./RepliesList";
import ReportButton from "@components/ReportButton";
import ReactionButton from "@components/ReactionButton";
import { prependReplyMention } from "@lib/commentText";
import { MoreHorizontal, Flag, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function CommentItem({
  comment,
  currentUser,
  isLoggedIn,
  openLoginPrompt,
  onReply,
  onEdit,
  onDelete,
  fetchReplies,
}) {
  const isDeleted = comment.isDeleted === true;
  const usernameRaw = isDeleted ? "Deleted" : comment.userId?.name || "User";
  const username = usernameRaw.includes("@") ? usernameRaw.split("@")[0] : usernameRaw;
  const initials = username.charAt(0).toUpperCase();

  // NextAuth stores user ID as `session.user.id`, whereas DB queries often return populated object with `_id` 
  const currentUserId = currentUser?.id || currentUser?._id;
  const commentUserId = comment.userId?.id || comment.userId?._id || comment.userId;
  
  const isAuthor = currentUserId && commentUserId && String(currentUserId) === String(commentUserId);

  const [isReplying, setIsReplying] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const replyCount = comment.replyCount ?? comment.replies?.length ?? 0;
  const showReplyThreadLine = comment.parentCommentId == null && replyCount > 0;

  const handleToggleReplies = async () => {
    if (!expanded && !comment.repliesLoaded && replyCount > 0) {
      await fetchReplies(comment._id);
    }
    setExpanded((v) => !v);
  };

  return (
    <div className="group animate-in fade-in slide-in-from-bottom-1 duration-300 py-2.5 first:pt-0 last:border-0 border-b border-border/10">
      <div className="grid grid-cols-[36px_minmax(0,1fr)] items-stretch gap-x-2.5">
        <div className="flex flex-col items-center">
          <div className="h-9 w-9 flex-shrink-0 rounded-full bg-muted border border-border/40 flex items-center justify-center text-xs font-black text-foreground/80 overflow-hidden">
            {comment.userId?.image || comment.userId?.avatar ? (
              <img
                src={comment.userId.image || comment.userId.avatar}
                alt={username}
                className="w-full h-full object-cover"
              />
            ) : (
              initials
            )}
          </div>
          {showReplyThreadLine && (
            <span aria-hidden="true" className="mt-1 w-px flex-1 bg-border/50" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2 min-h-5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="truncate text-[16px] md:text-[15px] font-semibold leading-[1.33] text-foreground">
                {username}
              </span>
              {!isDeleted && comment.contextBadge && (
                <span
                  title={comment.contextBadge}
                  className="inline-flex max-w-[180px] shrink-0 items-center truncate rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-[11px] font-medium leading-none text-muted-foreground"
                >
                  {comment.contextBadge}
                </span>
              )}
              <span className="shrink-0 text-[13px] md:text-xs text-muted-foreground/60">
                {timeAgo(comment.createdAt)}
              </span>
            </div>

            {/* Actions Dropdown */}
            {!isDeleted && (isAuthor || !isAuthor) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="p-1 rounded-full hover:bg-muted text-muted-foreground/60 hover:text-foreground transition-colors">
                    <MoreHorizontal size={16} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-32">
                  {isAuthor ? (
                    <>
                      <DropdownMenuItem onClick={() => setIsEditing(true)}>
                        <Pencil size={14} className="mr-2" />
                        <span>Edit</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => {
                          if (window.confirm("Delete this comment?")) {
                            onDelete(comment._id);
                          }
                        }}
                      >
                        <Trash2 size={14} className="mr-2" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <DropdownMenuItem asChild>
                      <div className="w-full">
                        <ReportButton
                          targetType="comment"
                          targetId={String(comment._id)}
                          isLoggedIn={isLoggedIn}
                          variant="ghost"
                          className="w-full justify-start px-2 h-8 font-normal text-sm"
                        />
                      </div>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>

          {isEditing ? (
            <div className="mt-2">
              <CommentForm
                isLoggedIn={isLoggedIn}
                currentUser={currentUser}
                openLoginPrompt={openLoginPrompt}
                initialValue={comment.text}
                submitLabel="Save"
                onSubmit={(text, reset) => {
                  onEdit(comment._id, text);
                  setIsEditing(false);
                  reset();
                }}
              />
            </div>
          ) : (
            <div className={`mt-0.5 break-words text-[16px] md:text-[15px] font-normal leading-[1.45] ${isDeleted ? "italic text-muted-foreground" : "text-foreground"}`}>
              {isDeleted ? "[Deleted]" : comment.text}
            </div>
          )}

          <div className="mt-1 -ml-2 flex min-h-10 items-center gap-1">
            {!isDeleted && (
              <ReactionButton
                entityType="comment"
                entityId={comment._id}
                initialCount={comment.likesCount || 0}
                reactedByCurrentUser={comment.likedByCurrentUser}
                isLoggedIn={isLoggedIn}
                openLoginPrompt={openLoginPrompt}
                variant="flat"
              />
            )}
            {!isDeleted && (
              <button
                className="inline-flex min-h-10 items-center px-2 text-[14px] md:text-[13px] font-bold text-muted-foreground/80 hover:text-primary transition-colors"
                onClick={() => setIsReplying(!isReplying)}
              >
                Reply
              </button>
            )}
          </div>

          {isReplying && (
            <div className="mt-2 pl-4 border-l-2 border-border/20">
              <CommentForm
                isLoggedIn={isLoggedIn}
                currentUser={currentUser}
                openLoginPrompt={openLoginPrompt}
                placeholder="Write a reply..."
                submitLabel="Reply"
                initialValue={prependReplyMention("", username)}
                autoFocus={true}
                onSubmit={(text, reset) => {
                  onReply(comment._id, text);
                  setIsReplying(false);
                  reset();
                }}
              />
            </div>
          )}

          {replyCount > 0 && comment.parentCommentId == null && (
            <button
              onClick={handleToggleReplies}
              className="mt-2.5 flex min-h-10 items-center gap-1.5 text-[13px] font-bold text-primary hover:bg-primary/5 px-2 -ml-1 rounded-full transition-colors w-fit"
            >
              <ChevronIcon open={expanded} />
              {replyCount} {replyCount === 1 ? "Reply" : "Replies"}
            </button>
          )}

          {expanded && comment.replies?.length > 0 && (
            <div className="mt-2">
              <RepliesList
                replies={comment.replies}
                currentUser={currentUser}
                isLoggedIn={isLoggedIn}
                onReply={onReply}
                onEdit={onEdit}
                onDelete={onDelete}
                disableReply
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ChevronIcon({ open }) {
  return (
    <svg 
      className={`w-3 h-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      fill="none" 
      viewBox="0 0 24 24" 
      stroke="currentColor"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M19 9l-7 7-7-7" />
    </svg>
  );
}
