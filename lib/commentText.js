export const MAX_COMMENT_LENGTH = 400;

export function validateCommentText(value) {
  if (typeof value !== "string" || !value.trim()) {
    return { text: "", error: "Text is required" };
  }

  const text = value.trim();
  if (text.length > MAX_COMMENT_LENGTH) {
    return {
      text,
      error: `Comments cannot exceed ${MAX_COMMENT_LENGTH} characters`,
    };
  }

  return { text, error: null };
}

export function prependReplyMention(text, username) {
  const mention = username?.trim() ? `@${username.trim()}` : "";
  if (!mention || text.startsWith(mention)) return text;
  return `${mention} ${text}`;
}

export function getTopLevelCommentId(comment) {
  return comment?.parentCommentId || comment?._id || null;
}
