"use client";

import { useEffect, useState } from "react";

export default function CommunitySelector({ value, onChange, disabled = false, id = "activity-community" }) {
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/communities", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load communities.");
        setCommunities(result.communities || []);
      })
      .catch((fetchError) => {
        if (fetchError.name !== "AbortError") setError(fetchError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  const selectedIsUnavailable = value && !communities.some((community) => community.id === String(value));

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        Community <span className="font-normal text-muted-foreground">(optional)</span>
      </label>
      <select
        id={id}
        value={value || ""}
        onChange={(event) => onChange(event.target.value || null)}
        disabled={disabled || loading}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60"
      >
        <option value="">No community</option>
        {selectedIsUnavailable && <option value={value}>Current community is no longer active</option>}
        {communities.map((community) => (
          <option key={community.id} value={community.id}>{community.name}</option>
        ))}
      </select>
      {loading && <p className="text-xs text-muted-foreground">Loading communities…</p>}
      {error && <p className="text-xs text-muted-foreground">Community choices unavailable.</p>}
    </div>
  );
}