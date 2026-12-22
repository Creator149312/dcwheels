"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { 
  X, 
  Loader2, 
  ImageIcon, 
  BarChart2, 
  Plus, 
  Layers,
  Disc3,
  Globe,
  Lock,
  ArrowLeftRight,
} from "lucide-react";
import toast from "react-hot-toast";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { compressImage } from "@utils/imageCompression";
import { MAX_POST_IMAGES } from "@lib/postValidation";
import AboutTopicPicker from "@components/AboutTopicPicker";
import CharProgressRing from "@components/CharProgressRing";
import WheelResultCard from "@components/WheelResultCard";

export default function InlineQuickComposer({
  mode = "inline", // "inline" | "modal"
  defaultTag = "",
  contentRef = null,
  initialEntities = [],
  wheelResult: initialWheelResult = null,
  communityId = undefined,
  communityName = "",
  communitySlug = "",
  postId = null,
  quotedPost = null,
  quotedContent = null,
  initialMode = "text", // "text" | "photo" | "poll"
  initialText = "",
  initialImageDataUrl = "",
  initialPollOptions = null,
  matchupPromptChips = null,
  lockPoll = false,
  onClose,
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const [loadedContentRef, setLoadedContentRef] = useState(null);
  const resolvedContentRef = postId ? loadedContentRef || contentRef : contentRef;

  const draftKey = useMemo(
    () =>
      `spinpapa:quick-draft:${
        communityId || contentRef?.externalId || defaultTag || "feed"
      }`,
    [communityId, contentRef?.externalId, defaultTag]
  );

  const [text, setText] = useState(() => {
    if (postId) return "";
    if (initialText) return initialText;
    if (Array.isArray(initialPollOptions) && initialPollOptions.length >= 2) return "";
    if (typeof window === "undefined") return "";
    return sessionStorage.getItem(
      `spinpapa:quick-draft:${
        communityId || contentRef?.externalId || defaultTag || "feed"
      }`
    ) || "";
  });
  const [error, setError] = useState("");
  const isSourceAttachmentRef =
    resolvedContentRef?.type === "list" || resolvedContentRef?.type === "wheel";

  const [selectedCommunityId, setSelectedCommunityId] = useState(
    communityId || undefined
  );
  const [selectedEntities, setSelectedEntities] = useState(() =>
    initialEntities.length
      ? initialEntities
      : contentRef && !isSourceAttachmentRef
        ? [contentRef]
        : []
  );
  const [wheelResult, setWheelResult] = useState(initialWheelResult);
  const [isPublic, setIsPublic] = useState(true);
  const [wasOriginallyPublic, setWasOriginallyPublic] = useState(false);
  const [isLoadingEdit, setIsLoadingEdit] = useState(Boolean(postId));
  const [editLoadError, setEditLoadError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Post images upload eagerly while the user finishes composing.
  const [postImages, setPostImages] = useState(() =>
    initialImageDataUrl
      ? [{
          id: "initial-image",
          image: initialImageDataUrl,
          preview: initialImageDataUrl,
          imageVariants: null,
          uploading: true,
        }]
      : []
  );
  const [imagePreparing, setImagePreparing] = useState(false);
  const postImageUploadPromisesRef = useRef({});
  const isImageBusy = imagePreparing || postImages.some((image) => image.uploading);
  const fileInputRef = useRef(null);

  // Poll state (defaults to 2-way VS comparison)
  const [hasPoll, setHasPoll] = useState(
    initialMode === "poll" || (Array.isArray(initialPollOptions) && initialPollOptions.length >= 2)
  );
  const [pollOptions, setPollOptions] = useState(() => {
    if (Array.isArray(initialPollOptions) && initialPollOptions.length >= 2) {
      return initialPollOptions.map((opt) => ({
        text: String(opt?.text || "").slice(0, 65),
        image: opt?.image || "",
        ...(opt?.topicPageId ? { topicPageId: String(opt.topicPageId) } : {}),
      }));
    }
    return [
      { text: "", image: "" },
      { text: "", image: "" },
    ];
  });
  const [pollImagePreviews, setPollImagePreviews] = useState({});
  const pollUploadPromisesRef = useRef({});
  const isEditing = Boolean(postId);
  const hasExistingPollVotes = isEditing && pollOptions.some(
    (option) => Number(option.voteCount) > 0
  );

  const textareaRef = useRef(null);

  const uploadImageDataUrl = useCallback(async (dataUrl, uploadMode) => {
    const res = await fetch("/api/post/upload-image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl, mode: uploadMode }),
    });
    if (!res.ok) return null;
    return res.json();
  }, []);

  const startPostImageUpload = useCallback((image, shouldUpdate = () => true) => {
    const uploadPromise = uploadImageDataUrl(image.image, "post")
      .then((data) => {
        if (!data?.url) throw new Error("Image upload failed.");
        if (shouldUpdate()) {
          setPostImages((prev) =>
            prev.map((current) =>
              current.id === image.id
                ? {
                    ...current,
                    image: data.url,
                    imageVariants: data.variants || null,
                    uploading: false,
                  }
                : current
            )
          );
        }
        return data;
      })
      .catch((uploadError) => {
        if (shouldUpdate()) {
          setPostImages((prev) =>
            prev.map((current) =>
              current.id === image.id ? { ...current, uploading: false } : current
            )
          );
          setError(`Image upload failed: ${uploadError.message}`);
        }
        return null;
      });
    postImageUploadPromisesRef.current[image.id] = uploadPromise;
    return uploadPromise;
  }, [uploadImageDataUrl]);

  // Auto-focus textarea, handle Escape, & handle modal body scroll-locking
  useEffect(() => {
    if (mode === "modal") {
      document.body.style.overflow = "hidden";
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape" && mode === "modal" && onClose && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    const timer = setTimeout(() => {
      textareaRef.current?.focus();
      if (initialMode === "photo") {
        fileInputRef.current?.click();
      }
    }, 50);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (mode === "modal") {
        document.body.style.overflow = "";
      }
      clearTimeout(timer);
    };
  }, [mode, initialMode, onClose, isSubmitting]);

  // Eagerly upload any pre-attached image (e.g., Tier List snapshot or Spin Trophy Card)
  useEffect(() => {
    if (!initialImageDataUrl) return;
    let cancelled = false;
    const image = {
      id: "initial-image",
      image: initialImageDataUrl,
      preview: initialImageDataUrl,
      imageVariants: null,
      uploading: true,
    };
    setPostImages([image]);
    startPostImageUpload(image, () => !cancelled);

    return () => {
      cancelled = true;
    };
  }, [initialImageDataUrl, startPostImageUpload]);

  useEffect(() => {
    if (!postId) {
      setIsLoadingEdit(false);
      return;
    }

    let cancelled = false;
    const loadPost = async () => {
      try {
        setIsLoadingEdit(true);
        const response = await fetch(`/api/post/${encodeURIComponent(postId)}`);
        const post = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(post.message || "Could not load post to edit.");
        }
        if (cancelled) return;

        setText(post.content || "");
        setLoadedContentRef(post.contentRef || null);
        setWheelResult(post.wheelResult || null);
        setSelectedCommunityId(
          post.topicPageId ? undefined : post.communityId ? String(post.communityId) : undefined
        );
        setSelectedEntities(
          Array.isArray(post.entities) && post.entities.length > 0
            ? post.entities.map((entity, index) => ({
                ...entity,
                ...(index === 0 && post.topicPageId
                  ? { topicPageId: String(post.topicPageId) }
                  : {}),
              }))
            : post.contentRef
              ? [{
                  ...post.contentRef,
                  ...(post.topicPageId ? { topicPageId: String(post.topicPageId) } : {}),
                }]
              : []
        );
        const savedImages = Array.isArray(post.images) && post.images.length > 0
          ? post.images
          : post.image
            ? [{ image: post.image, imageVariants: post.imageVariants }]
            : [];
        setPostImages(
          savedImages
            .filter((image) => image?.image)
            .map((image, index) => ({
              id: `existing-image-${index}`,
              image: image.image,
              preview: image.image,
              imageVariants: image.imageVariants || null,
              uploading: false,
            }))
        );
        setHasPoll(Boolean(post.hasPoll));
        setPollOptions(
          post.hasPoll && Array.isArray(post.pollOptions)
            ? post.pollOptions.map((option) => ({
                _id: String(option._id),
                text: option.text || "",
                image: option.image || "",
                imageVariants: option.imageVariants || null,
                voteCount: Number(option.voteCount) || 0,
              }))
            : [{ text: "", image: "" }, { text: "", image: "" }]
        );
        setIsPublic(post.isPublic !== false);
        setWasOriginallyPublic(post.isPublic !== false);
      } catch (loadError) {
        if (!cancelled) {
          setEditLoadError(loadError.message || "Could not load post to edit.");
        }
      } finally {
        if (!cancelled) setIsLoadingEdit(false);
      }
    };

    loadPost();
    return () => {
      cancelled = true;
    };
  }, [postId]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    const maxHeight = mode === "modal" ? 220 : 180;
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, maxHeight)}px`;
  }, [mode, text]);

  // Adjust textarea height automatically & persist draft
  const handleTextChange = (e) => {
    const val = e.target.value;
    setText(val);
    if (!isEditing && typeof window !== "undefined") {
      if (val.trim()) {
        sessionStorage.setItem(draftKey, val);
      } else {
        sessionStorage.removeItem(draftKey);
      }
    }
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      const maxHeight = mode === "modal" ? 220 : 180;
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, maxHeight)}px`;
    }
  };

  // Image handling for the post (eager background uploads)
  const handleMainImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError("");

    if (hasPoll) {
      setError("Posts can include an image or a poll, but not both.");
      e.target.value = "";
      return;
    }

    const availableSlots = MAX_POST_IMAGES - postImages.length;
    if (availableSlots <= 0) {
      setError(`Posts can have at most ${MAX_POST_IMAGES} images.`);
      e.target.value = "";
      return;
    }

    let failureMessage = files.length > availableSlots
      ? `You can add up to ${MAX_POST_IMAGES} images. Only the first ${availableSlots} selected image${availableSlots === 1 ? "" : "s"} will be added.`
      : "";
    const preparedImages = [];
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    const acceptedFiles = files.slice(0, availableSlots);

    try {
      setImagePreparing(true);
      for (const file of acceptedFiles) {
        if (!allowedTypes.includes(file.type)) {
          failureMessage ||= "Only JPG, PNG, and WEBP images are allowed.";
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          failureMessage ||= "Each image must be less than 5MB.";
          continue;
        }

        try {
          const compressed = await compressImage(file, {
            maxSizeMB: 0.8,
            maxWidthOrHeight: 1200,
            useWebWorker: true,
          });
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(compressed);
          });
          preparedImages.push({
            id: `post-image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            image: dataUrl,
            preview: dataUrl,
            imageVariants: null,
            uploading: true,
          });
        } catch (preparationError) {
          failureMessage ||= `Image preparation failed: ${preparationError.message}`;
        }
      }

      setPostImages((prev) => [...prev, ...preparedImages].slice(0, MAX_POST_IMAGES));
      preparedImages.forEach((image) => startPostImageUpload(image));
      setError(failureMessage);
    } catch (err) {
      setError(`Image preparation failed: ${err.message}`);
    } finally {
      setImagePreparing(false);
      e.target.value = "";
    }
  };

  // Poll option image select (eager background upload)
  const handlePollOptionImageSelect = async (index, file) => {
    if (!file) return;
    setError("");

    try {
      const compressed = await compressImage(file, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 800,
        useWebWorker: true,
      });

      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        setPollOptions((prev) => {
          const next = [...prev];
          next[index] = { ...next[index], image: dataUrl };
          return next;
        });
        setPollImagePreviews((prev) => ({ ...prev, [index]: dataUrl }));

        pollUploadPromisesRef.current[index] = uploadImageDataUrl(dataUrl, "poll")
          .then((pData) => {
            if (pData?.url) {
              setPollOptions((prev) => {
                const next = [...prev];
                if (next[index]) {
                  next[index] = {
                    ...next[index],
                    image: pData.url,
                    imageVariants: pData.variants || null,
                  };
                }
                return next;
              });
            }
            return pData;
          })
          .catch(() => null);
      };
      reader.readAsDataURL(compressed);
    } catch (err) {
      setError("Option photo failed: " + err.message);
    }
  };

  const handlePollOptionChange = (index, val) => {
    setPollOptions((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], text: val };
      return next;
    });
  };

  const handleToggleAddOptions = () => {
    if (pollOptions.length === 2) {
      setPollOptions((prev) => [
        ...prev,
        { text: "", image: "" },
        { text: "", image: "" },
      ]);
    } else if (!hasExistingPollVotes) {
      setPollOptions((prev) => prev.slice(0, 2));
      setPollImagePreviews((prev) => {
        const next = { ...prev };
        delete next[2];
        delete next[3];
        return next;
      });
    }
  };

  const handleSwapPollOptions = () => {
    if (pollOptions.length !== 2 || hasExistingPollVotes) return;
    setPollOptions((prev) => [prev[1], prev[0]]);
    setPollImagePreviews((prev) => {
      const next = { ...prev };
      const first = prev[0];
      const second = prev[1];
      if (second !== undefined) next[0] = second;
      else delete next[0];
      if (first !== undefined) next[1] = first;
      else delete next[1];
      return next;
    });
  };

  // Submit post optimistically: close modal immediately and confirm in background
  const handleSubmit = async (e) => {
    e?.preventDefault();
    setError("");
    if (isLoadingEdit || editLoadError || isSubmitting) return;

    if (!session?.user) {
      openLoginPrompt?.("Log in to publish your post");
      return;
    }

    const trimmed = text.trim();
    const hasWheelResult = Boolean(wheelResult?.resultLabel);
    if (!trimmed && !hasWheelResult) {
      setError("Write something to post.");
      return;
    }

    if (trimmed.length > 600) {
      setError("Post exceeds the 600 character limit.");
      return;
    }

    if (isImageBusy) {
      setError("Wait for image uploads to finish before posting.");
      return;
    }

    if (hasPoll) {
      const filled = pollOptions.filter((o) => o.text?.trim());
      if (filled.length < 2) {
        setError("Both options must have text.");
        return;
      }
      for (const opt of filled) {
        if (opt.text.trim().length > 65) {
          setError("Option titles must be 65 characters or less.");
          return;
        }
      }
      if (
        hasExistingPollVotes &&
        pollOptions.some((option) => Number(option.voteCount) > 0 && !option.text?.trim())
      ) {
        setError("Poll options with votes cannot be removed.");
        return;
      }
    }

    // Snapshot current state before closing the modal
    const tempId = isEditing
      ? null
      : `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const snapshotPostImages = postImages.map((image) => ({ ...image }));
    const snapshotPostImagePromises = { ...postImageUploadPromisesRef.current };
    const snapshotPollOptions = hasPoll
      ? pollOptions.filter((o) => o.text?.trim()).map((o) => ({ ...o }))
      : [];
    const snapshotWheelResult = wheelResult;
    const snapshotPollPromises = { ...pollUploadPromisesRef.current };
    const snapshotEntities = [...selectedEntities];
    const snapshotCommunityId = selectedCommunityId;
    const activeRef = isSourceAttachmentRef
      ? resolvedContentRef
      : snapshotEntities[0] || resolvedContentRef || null;
    const quotedPostId = quotedPost
      ? String(quotedPost._id || quotedPost.id || quotedPost.postId)
      : undefined;
    const quotedContentInput = quotedContent
      ? {
          type: quotedContent.type,
          id: String(quotedContent.id || quotedContent.contentId || ""),
        }
      : undefined;

    setIsSubmitting(true);

    // New posts are optimistic; edits stay open until the PATCH succeeds.
    if (!isEditing && typeof window !== "undefined") {
      sessionStorage.removeItem(draftKey);
      window.dispatchEvent(
        new CustomEvent("spinpapa:postCreated", {
          detail: {
            _id: tempId,
            id: tempId,
            isOptimistic: true,
            content: trimmed,
            wheelResult: snapshotWheelResult,
            images: snapshotPostImages.map(({ image, imageVariants }) => ({
              image,
              imageVariants: imageVariants || null,
            })),
            image: snapshotPostImages[0]?.image || null,
            imageVariants: snapshotPostImages[0]?.imageVariants || null,
            hasPoll,
            pollOptions: hasPoll
              ? snapshotPollOptions.map((o, idx) => ({
                  ...o,
                  _id: `temp-opt-${idx}`,
                  voteCount: 0,
                }))
              : [],
            authorName: session?.user?.name || "You",
            authorHandle: session?.user?.username || null,
            authorImage: session?.user?.image || null,
            userId: session?.user?.id || null,
            contentRef: activeRef || null,
            entities: snapshotEntities,
            topicPageId: snapshotCommunityId
              ? null
              : snapshotEntities.find((entity) => entity?.topicPageId)?.topicPageId ||
                activeRef?.topicPageId ||
                null,
            communityId: snapshotCommunityId || null,
            quotedPost: quotedPost || null,
            quotedContent: quotedContent || null,
            isPublic,
          },
        })
      );
    }

    if (!isEditing && onClose) onClose();

    try {
      // 2. Resolve post images (already uploaded eagerly, or await in-flight uploads)
      const finalPostImages = await Promise.all(
        snapshotPostImages.map(async (postImage) => {
          if (!postImage.image.startsWith("data:")) {
            return {
              image: postImage.image,
              imageVariants: postImage.imageVariants || null,
            };
          }

          const pendingUpload = snapshotPostImagePromises[postImage.id];
          const uploadData = pendingUpload
            ? (await pendingUpload) || await uploadImageDataUrl(postImage.image, "post")
            : await uploadImageDataUrl(postImage.image, "post");
          if (!uploadData?.url) {
            throw new Error("One or more post images could not be uploaded.");
          }
          return {
            image: uploadData.url,
            imageVariants: uploadData.variants || null,
          };
        })
      );
      const primaryImage = finalPostImages[0] || null;

      // 3. Resolve poll option images in parallel
      let finalPollOptions = snapshotPollOptions;
      if (hasPoll) {
        finalPollOptions = await Promise.all(
          snapshotPollOptions.map(async (opt, i) => {
            if (opt.image && opt.image.startsWith("data:")) {
              const pData = snapshotPollPromises[i]
                ? await snapshotPollPromises[i]
                : await uploadImageDataUrl(opt.image, "poll");
              if (pData?.url) {
                return {
                  ...opt,
                  image: pData.url,
                  imageVariants: pData.variants || null,
                };
              }
            }
            return opt;
          })
        );
      }

      const payload = {
        content: trimmed,
        wheelResult: snapshotWheelResult,
        images: finalPostImages,
        image: primaryImage?.image || null,
        imageVariants: primaryImage?.imageVariants || null,
        hasPoll,
        pollOptions: hasPoll ? finalPollOptions : [],
        contentRef: activeRef,
        entities: snapshotEntities,
        topicPageId: snapshotCommunityId
          ? null
          : snapshotEntities.find((entity) => entity?.topicPageId)?.topicPageId ||
            activeRef?.topicPageId ||
            null,
        communityId: snapshotCommunityId,
        ...(isEditing ? {} : {
          ...(quotedPostId ? { quotedPostId } : {}),
          ...(quotedContentInput ? { quotedContent: quotedContentInput } : {}),
        }),
        isPublic,
      };
      const res = await fetch(
        isEditing ? `/api/post/${encodeURIComponent(postId)}` : "/api/post/create",
        {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        }
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Failed to ${isEditing ? "update" : "publish"} post`);
      }

      const result = await res.json();
      if (isEditing) {
        const updatedPost = {
          _id: String(postId),
          id: String(postId),
          content: trimmed,
          wheelResult: snapshotWheelResult,
          images: finalPostImages,
          image: primaryImage?.image || null,
          imageVariants: primaryImage?.imageVariants || null,
          hasPoll,
          pollOptions: hasPoll ? finalPollOptions : [],
          contentRef: activeRef,
          entities: snapshotEntities,
          communityId: result.communityId ?? snapshotCommunityId ?? null,
          isPublic,
        };
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("spinpapa:postUpdated", {
              detail: { postId: String(postId), updatedPost },
            })
          );
        }
        router.refresh();
        toast.success("Post updated");
        onClose?.();
        return;
      }

      const { id, communityId: createdCommunityId } = result;

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("spinpapa:postConfirmed", {
            detail: {
              tempId,
              realPost: {
                _id: id,
                id: id,
                content: trimmed,
                wheelResult: snapshotWheelResult,
                images: finalPostImages,
                image: primaryImage?.image || null,
                imageVariants: primaryImage?.imageVariants || null,
                pollOptions: hasPoll
                  ? result.pollOptions || finalPollOptions.map((o) => ({ ...o, voteCount: 0 }))
                  : [],
                quotedPost: result.quotedPost || null,
                communityId:
                  createdCommunityId !== undefined
                    ? createdCommunityId
                    : snapshotCommunityId || null,
              },
            },
          })
        );
      }

      toast.success("Published!");
    } catch (err) {
      if (!isEditing && typeof window !== "undefined") {
        sessionStorage.setItem(draftKey, trimmed);
        window.dispatchEvent(
          new CustomEvent("spinpapa:postFailed", {
            detail: { tempId },
          })
        );
      }
      if (isEditing) {
        setError(err.message || "Failed to update post.");
        toast.error(err.message || "Failed to update post.");
      } else {
        toast.error(err.message || "Failed to publish post. Draft restored.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const avatarInitial = session?.user?.name
    ? session.user.name.charAt(0).toUpperCase()
    : "?";

  // Inner Form Content rendered in both inline and modal containers
  const formContent = (
    <div className="flex flex-col h-full">
      {/* Threads-style Modal Top Bar */}
      {mode === "modal" && (
        <div className="grid grid-cols-3 items-center pb-3 mb-3 border-b border-border/40">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="justify-self-start text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>
          <span className="justify-self-center text-sm font-bold text-foreground">
            {isEditing ? "Edit post" : "New post"}
          </span>
          <div />
        </div>
      )}

      {/* Main 2-Column Threads Rail (Avatar + Vertical Line | Content) */}
      <div className={`flex gap-3 ${mode === "modal" ? "flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pr-0.5" : ""}`}>
        {/* Left Avatar Rail */}
        <div className="flex flex-col items-center shrink-0 pt-0.5">
          {session?.user?.image ? (
            <img
              src={session.user.image}
              alt={session.user.name || "User"}
              className="w-9 h-9 rounded-full object-cover border border-border"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/30 flex items-center justify-center text-xs font-black text-primary">
              {avatarInitial}
            </div>
          )}
          <div className="w-0.5 flex-1 min-h-[24px] bg-border/60 rounded-full mt-2" />
        </div>

        {/* Right Composer Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Single-line Username + Inline Topic Picker */}
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="text-sm font-bold text-foreground truncate shrink-0 max-w-[140px] sm:max-w-[180px]">
                {session?.user?.name || "New Post"}
              </span>

              <div className="min-w-0 flex-1">
                <AboutTopicPicker
                  compact
                  threadsInline
                  entities={selectedEntities}
                  onEntitiesChange={setSelectedEntities}
                  communityId={selectedCommunityId}
                  onCommunityChange={setSelectedCommunityId}
                  locked={Boolean(resolvedContentRef?.externalId) && !isSourceAttachmentRef}
                  disabled={false}
                />
              </div>
            </div>

            {mode !== "modal" && onClose && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
                  title="Close"
                  aria-label="Close"
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {/* 1-tap Prompt Chips for VS Matchups */}
            {Array.isArray(matchupPromptChips) && matchupPromptChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {matchupPromptChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setText(chip);
                      setError("");
                      textareaRef.current?.focus();
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      text.trim() === chip
                        ? "border-foreground/40 bg-foreground/10 text-foreground"
                        : "border-border bg-muted/40 text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              value={text}
              onChange={handleTextChange}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                    if (!isImageBusy && (text.trim() || wheelResult?.resultLabel)) {
                    handleSubmit();
                  }
                }
              }}
              placeholder={
                hasPoll
                  ? "What's the matchup or question?"
                  : wheelResult
                    ? "W or L spin? Add your take..."
                    : "What's new? Ask a question or start a VS..."
              }
              rows={mode === "modal" ? 3 : 2}
              maxLength={600}
              className="w-full bg-transparent resize-none border-none outline-none text-sm sm:text-[15px] font-normal text-foreground placeholder:text-muted-foreground/60 leading-relaxed"
            />
        {postImages.length > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] text-muted-foreground">
                {postImages.length}/{MAX_POST_IMAGES} images
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {postImages.map((postImage, index) => (
                <div
                  key={postImage.id}
                  className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-lg overflow-hidden border border-border bg-muted/40"
                >
                  <img
                    src={postImage.preview}
                    alt={`Post image ${index + 1}`}
                    className="w-full h-full object-cover"
                  />
                  {postImage.uploading && (
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                      <Loader2 className="animate-spin text-white" size={20} />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setPostImages((prev) => prev.filter((image) => image.id !== postImage.id))
                    }
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 hover:bg-destructive text-white flex items-center justify-center transition"
                    aria-label={`Remove image ${index + 1}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Subtle Source Attribution for List / Wheel attachments (mirrors PostCard) */}
        {isSourceAttachmentRef && resolvedContentRef?.title && !wheelResult && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground pt-0.5 max-w-full">
            {resolvedContentRef.type === "list" ? (
              <Layers size={13} className="shrink-0 text-primary/80" />
            ) : (
              <Disc3 size={13} className="shrink-0 text-primary/80" />
            )}
            <span className="truncate">
              From {resolvedContentRef.type}: <span className="text-foreground/90">{resolvedContentRef.title}</span>
            </span>
          </div>
        )}

        {wheelResult && (
          <WheelResultCard
            wheelResult={wheelResult}
            contentRef={resolvedContentRef}
            preview
          />
        )}

        {/* 2-Card VS Poll / 4-Card Quadrant Mode */}
        {hasPoll && (
          <div className="mt-3 p-3 rounded-xl border border-border/70 bg-muted/20">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-border/30">
              <span className="text-xs font-bold text-primary uppercase tracking-wider">
                {pollOptions.length === 2 ? "Head-to-Head (VS Battle)" : "4-Way Comparison Grid"}
              </span>
              <div className="flex items-center gap-2.5">
                {pollOptions.length === 2 && !hasExistingPollVotes && (
                  <button
                    type="button"
                    onClick={handleSwapPollOptions}
                    title="Swap left and right"
                    aria-label="Swap options"
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground transition"
                  >
                    <ArrowLeftRight size={11} />
                    <span>Swap</span>
                  </button>
                )}
                {!lockPoll && (
                  <button
                    type="button"
                    onClick={() => setHasPoll(false)}
                    disabled={hasExistingPollVotes}
                    title={hasExistingPollVotes ? "A poll with votes cannot be removed" : "Remove poll"}
                    className="text-xs text-muted-foreground hover:text-destructive transition disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Cancel Poll
                  </button>
                )}
              </div>
            </div>

            <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {pollOptions.length === 2 && (
                <div className="hidden sm:flex absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-card border-2 border-primary/40 shadow-xs items-center justify-center text-[10px] font-black text-primary pointer-events-none ring-2 ring-background">
                  VS
                </div>
              )}

              {pollOptions.map((opt, idx) => {
                const hasImg = !!(pollImagePreviews[idx] || opt.image);
                return (
                  <div
                    key={idx}
                    className="rounded-lg border border-border bg-card p-1.5 flex flex-col gap-1.5"
                  >
                    {hasImg && (
                      <div className="relative w-full aspect-16/9 max-h-24 rounded overflow-hidden border border-border">
                        <img
                          src={pollImagePreviews[idx] || opt.image}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          disabled={lockPoll}
                          onClick={() => {
                            setPollOptions((prev) => {
                              const next = [...prev];
                              next[idx] = { ...next[idx], image: "" };
                              return next;
                            });
                            setPollImagePreviews((prev) => {
                              const next = { ...prev };
                              delete next[idx];
                              return next;
                            });
                          }}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center disabled:hidden"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => handlePollOptionChange(idx, e.target.value)}
                        readOnly={lockPoll}
                        placeholder={`Choice ${idx + 1}`}
                        maxLength={65}
                        className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-border/70 bg-background text-xs font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary ${
                          lockPoll ? "cursor-default" : ""
                        }`}
                      />
                      {!lockPoll && (
                        <>
                          <label
                            htmlFor={`inline-poll-opt-${idx}`}
                            className="cursor-pointer p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-muted transition shrink-0"
                            title={hasImg ? "Change Photo" : "Add Photo"}
                            aria-label={hasImg ? "Change Photo" : "Add Photo"}
                          >
                            <ImageIcon size={15} />
                          </label>
                          <input
                            type="file"
                            id={`inline-poll-opt-${idx}`}
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handlePollOptionImageSelect(idx, file);
                              e.target.value = "";
                            }}
                          />
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {!lockPoll && (
              <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-border/30">
                <span className="text-[10px] text-muted-foreground">
                  Add photos to create a visual comparison card
                </span>
                <button
                  type="button"
                  onClick={handleToggleAddOptions}
                  disabled={pollOptions.length > 2 && hasExistingPollVotes}
                  className="text-xs font-bold text-primary hover:underline flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
                >
                  {pollOptions.length === 2 ? (
                    <>
                      <Plus size={12} /> Add 2 More Options (4-Way)
                    </>
                  ) : (
                    <>Back to 2 Options (VS)</>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quoted Post Preview (Threads-style in-place quote) */}
        {quotedPost && (
          <div className="mt-2 rounded-xl border border-border/70 bg-muted/30 p-3 flex items-start gap-2.5">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <span className="truncate">{quotedPost.authorName || "User"}</span>
                {quotedPost.authorHandle && (
                  <span className="text-muted-foreground font-normal truncate">
                    @{quotedPost.authorHandle}
                  </span>
                )}
              </div>
              {quotedPost.content && (
                <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                  {quotedPost.content}
                </p>
              )}
            </div>
            {quotedPost.image && (
              <img
                src={quotedPost.image}
                alt="Quoted post"
                className="w-12 h-12 rounded-lg object-cover shrink-0 border border-border/50"
              />
            )}
          </div>
        )}
        {quotedContent && (
          <div className="mt-2 rounded-xl border border-border/70 bg-muted/30 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Quoting {quotedContent.type === "wheel" ? "Wheel" : "List"}
            </p>
            <p className="mt-1 truncate text-xs font-bold text-foreground">
              {quotedContent.title || "Untitled"}
            </p>
            {quotedContent.description && (
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                {quotedContent.description}
              </p>
            )}
          </div>
        )}

        {/* Error message */}
        {error && (
          <p className="mt-2 text-xs font-semibold text-destructive">{error}</p>
        )}
          </div>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className={`flex items-center justify-between pt-2.5 border-t border-border/40 ${mode === "modal" ? "mt-auto px-1 bg-background/95 backdrop-blur-md" : "mt-3"}`}>
        {/* Attachment Buttons */}
        <div className="flex items-center gap-1 text-muted-foreground">
          {/* Main Photo Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={handleMainImageSelect}
          />
          <button
            type="button"
            disabled={hasPoll || postImages.length >= MAX_POST_IMAGES || imagePreparing}
            onClick={() => fileInputRef.current?.click()}
            className={`p-2 rounded-full min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-muted active:scale-95 transition ${
              hasPoll || postImages.length >= MAX_POST_IMAGES || imagePreparing
                ? "opacity-30 cursor-not-allowed"
                : "text-emerald-500 hover:text-emerald-600"
            }`}
            title={postImages.length >= MAX_POST_IMAGES ? `Maximum ${MAX_POST_IMAGES} images` : "Attach photos"}
            aria-label="Attach photos"
          >
            <ImageIcon size={18} />
          </button>

          <button
            type="button"
            disabled={postImages.length > 0}
            onClick={() => setHasPoll(!hasPoll)}
            className={`p-2 rounded-full min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-muted active:scale-95 transition ${
              postImages.length > 0 ? "opacity-30 cursor-not-allowed" : "text-pink-500 hover:text-pink-600"
            } ${hasPoll ? "bg-pink-500/15" : ""}`}
            title="Add Compare / VS Poll"
            aria-label="Add Compare / VS Poll"
          >
            <BarChart2 size={18} />
          </button>
        </div>

        {/* Char progress ring + Submit button */}
        <div className="flex items-center gap-2.5">
          {isEditing && (
            <button
              type="button"
              onClick={() => setIsPublic((current) => !current)}
              disabled={wasOriginallyPublic}
              title={
                wasOriginallyPublic
                  ? "Public posts cannot be made private"
                  : isPublic
                    ? "This post is public. Click to save it as a private draft."
                    : "This post is a private draft. Click to publish it."
              }
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isPublic ? <Globe size={13} /> : <Lock size={13} />}
              <span>{isPublic ? "Public" : "Private"}</span>
            </button>
          )}
          <CharProgressRing length={text.length} max={600} />

          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              isImageBusy ||
              (!text.trim() && !wheelResult?.resultLabel) ||
              isSubmitting ||
              isLoadingEdit ||
              Boolean(editLoadError)
            }
            className="px-4 py-1.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 shadow-xs active:scale-95"
          >
            {isSubmitting && <Loader2 size={13} className="animate-spin" />}
            {isEditing ? "Save changes" : "Post"}
          </button>
        </div>
      </div>
    </div>
  );

  // If modal mode (used on mobile bottom sheets or modals), wrap with backdrop and bottom-sheet container
  if (mode === "modal") {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col justify-end md:justify-center items-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
        {/* Backdrop tap to dismiss */}
        <div className="absolute inset-0"         onClick={isSubmitting ? undefined : onClose} />

        {/* Sheet Container */}
        <div
          className="relative z-10 w-full md:max-w-xl bg-card border-t md:border border-border md:rounded-3xl rounded-t-3xl shadow-2xl flex flex-col max-h-[92vh] md:max-h-[85vh] overflow-hidden p-3.5 sm:p-5"
          style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile Drag Indicator */}
          <div className="w-12 h-1.5 bg-muted-foreground/30 rounded-full mx-auto mb-2 md:hidden" />
          {isEditing && isLoadingEdit ? (
            <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 size={18} className="animate-spin" />
              Loading post…
            </div>
          ) : isEditing && editLoadError ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
              <p role="alert" className="text-sm text-destructive">{editLoadError}</p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-muted px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted/80"
              >
                Close
              </button>
            </div>
          ) : formContent}
        </div>
      </div>
    );
  }

  // Inline mode: standard card container in feed
  return (
    <div className="bg-card rounded-2xl border border-primary/30 p-3 sm:p-4 shadow-md transition-all animate-in fade-in-50 duration-200">
      {formContent}
    </div>
  );
}
