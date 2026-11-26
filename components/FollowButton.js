"use client";

import { useEffect, useState } from "react";
import { useSession, signIn } from "next-auth/react";
import toast from "react-hot-toast";

export default function FollowButton({
  entityType,
  entityId,
  initialFollow = false,
  initialCount = 0,
  onToggle,
  openLoginPrompt,
  labelFollow = "Follow",
  labelFollowing = "Following",
  showCount = true,
  fetchInitialStatus = true,
  statusLoading = false,
  className = "",
}) {
  const { data: session } = useSession();
  const [isFollowing, setIsFollowing] = useState(initialFollow);
  const [count, setCount] = useState(initialCount);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!fetchInitialStatus) {
      setIsFollowing(initialFollow);
      setCount(initialCount);
      return;
    }

    let cancelled = false;

    const params = new URLSearchParams({
      entityType: String(entityType || ""),
      entityId: String(entityId || ""),
    });

    fetch(`/api/follow?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (typeof data.isFollowing === "boolean") setIsFollowing(data.isFollowing);
        if (typeof data.followerCount === "number") setCount(data.followerCount);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    entityType,
    entityId,
    fetchInitialStatus,
    initialCount,
    initialFollow,
    session?.user?.email,
  ]);

  const requireLogin = () => {
    if (!session) {
      if (openLoginPrompt) {
        openLoginPrompt();
      } else {
        signIn();
      }
      return false;
    }
    return true;
  };

  const toggleFollow = async () => {
    if (!requireLogin() || loading) return;
    setLoading(true);

    try {
      const res = await fetch("/api/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityType, entityId }),
      });

      const { isFollowing: nextState, followerCount, error } = await res.json();

      if (res.ok) {
        setIsFollowing(nextState);
        setCount(followerCount);
        onToggle?.(nextState, followerCount);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("spinpapa:followChanged", {
              detail: { entityType, entityId, isFollowing: nextState },
            })
          );
        }
      } else {
        toast.error(error || "Unable to update follow status");
      }
    } catch (err) {
      console.error("Follow error:", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={toggleFollow}
      disabled={loading || statusLoading}
      aria-pressed={isFollowing}
      aria-label={`${isFollowing ? labelFollowing : labelFollow} (${count})`}
      className={`
        px-4 py-1.5 rounded-full border text-sm font-medium transition
        ${isFollowing
          ? "bg-blue-600 text-white border-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 dark:border-blue-500"
          : "bg-background text-primary border-primary hover:bg-primary/10"}
        ${loading ? "opacity-50 cursor-not-allowed" : ""}
        ${className}
      `}
    >
      {isFollowing ? labelFollowing : labelFollow}
      {showCount && <span className="ml-1 text-xs opacity-80">({count})</span>}
    </button>
  );
}
