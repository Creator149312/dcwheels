"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, Archive, Check, ExternalLink, Eye, EyeOff, GitMerge, Link2, Pencil, Plus, RotateCcw, Save, Star, Unlink, Users } from "lucide-react";

const CATEGORIES = [
  { value: "anime", label: "Anime" },
  { value: "movie", label: "Movies" },
  { value: "game", label: "Games" },
  { value: "character", label: "Characters" },
];

const STATUSES = ["all", "draft", "active", "archived", "merged"];

function emptyForm() {
  return {
    name: "",
    slug: "",
    description: "",
    aliases: "",
    categories: ["anime"],
    icon: "users",
    reviewNotes: "",
  };
}

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function CommunitySubjectsPanel({ community, onReadinessChange = () => {} }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [data, setData] = useState({ linkedSubjects: [], results: [] });
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ communityId: community._id, q: query, type });
        const response = await fetch(`/api/admin/communities/subjects?${params}`, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load subjects.");
        setData(result);
      } catch (fetchError) {
        if (fetchError.name !== "AbortError") setError(fetchError.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [community._id, open, query, revision, type]);

  const updateLink = async (action, subjectId) => {
    setBusyId(subjectId);
    setError("");
    try {
      const response = await fetch("/api/admin/communities/subjects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ communityId: community._id, topicPageId: subjectId, action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to update subject link.");
      setRevision((value) => value + 1);
      onReadinessChange();
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-3 border-t border-border/70 pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
      >
        <Link2 size={14} /> {open ? "Hide subjects" : "Manage subjects"}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">Linked subjects</h3>
            {data.linkedSubjects.length === 0 && !loading && (
              <p className="mt-2 text-sm text-muted-foreground">No subjects linked yet.</p>
            )}
            <ul className="mt-2 divide-y divide-border">
              {data.linkedSubjects.map((subject) => (
                <li key={subject.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Link href={subject.path} className="truncate text-sm font-medium hover:text-primary hover:underline">
                      {subject.title}
                    </Link>
                    <span className="shrink-0 text-[10px] uppercase text-muted-foreground">{subject.type}</span>
                    {subject.isPrimary ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <Star size={10} /> Primary
                      </span>
                    ) : (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        Secondary{subject.primaryCommunity ? ` · Primary in ${subject.primaryCommunity.name}` : ""}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!subject.isPrimary && (
                      <button
                        type="button"
                        disabled={busyId === subject.id}
                        onClick={() => updateLink("set-primary", subject.id)}
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                      >
                        <Star size={12} /> Make primary
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === subject.id}
                      onClick={() => updateLink("unlink", subject.id)}
                      aria-label={`Unlink ${subject.title}`}
                      title="Unlink subject"
                      className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <Unlink size={13} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">Find existing subject</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title or slug"
                aria-label="Search existing subject pages"
                className="min-w-52 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
              <select
                value={type}
                onChange={(event) => setType(event.target.value)}
                aria-label="Filter subjects by category"
                className="rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="all">All categories</option>
                {CATEGORIES.filter((category) => community.categories.includes(category.value)).map((category) => (
                  <option key={category.value} value={category.value}>{category.label}</option>
                ))}
              </select>
            </div>
            {query.trim().length < 2 && <p className="mt-2 text-xs text-muted-foreground">Enter at least two characters to search.</p>}
            {loading && <p className="mt-2 text-xs text-muted-foreground">Searching…</p>}
            <ul className="mt-2 divide-y divide-border">
              {data.results.map((subject) => (
                <li key={subject.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Link href={subject.path} className="truncate text-sm hover:text-primary hover:underline">
                      {subject.title}
                    </Link>
                    <span className="shrink-0 text-[10px] uppercase text-muted-foreground">{subject.type}</span>
                    {subject.primaryCommunity && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        Primary in {subject.primaryCommunity.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={subject.path} aria-label={`Open ${subject.title}`} title="Open subject page" className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted">
                      <ExternalLink size={13} />
                    </Link>
                    <button
                      type="button"
                      disabled={busyId === subject.id}
                      onClick={() => updateLink("link", subject.id)}
                      className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                    >
                      <Link2 size={13} /> Link
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {!loading && query.trim().length >= 2 && data.results.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">No unlinked subjects found for this search.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CommunityActivitiesPanel({ community, onReadinessChange = () => {} }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [data, setData] = useState({ linkedActivities: [], results: [] });
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ communityId: community._id, q: query, type });
        const response = await fetch(`/api/admin/communities/activities?${params}`, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load activities.");
        setData(result);
      } catch (fetchError) {
        if (fetchError.name !== "AbortError") setError(fetchError.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [community._id, open, query, revision, type]);

  const updateLink = async (action, activity) => {
    setBusyId(activity.id);
    setError("");
    try {
      const response = await fetch("/api/admin/communities/activities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          communityId: community._id,
          activityId: activity.id,
          activityType: activity.type,
          action,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to update activity link.");
      setRevision((value) => value + 1);
      onReadinessChange();
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setBusyId(null);
    }
  };

  const activityList = (activities, linked) => (
    <ul className="mt-2 divide-y divide-border">
      {activities.map((activity) => (
        <li key={`${activity.type}-${activity.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Link href={activity.path} className="truncate text-sm font-medium hover:text-primary hover:underline">
              {activity.title}
            </Link>
            <span className="shrink-0 text-[10px] uppercase text-muted-foreground">{activity.type}</span>
            {activity.isDeleted && <span className="text-[10px] text-destructive">Deleted</span>}
            {!activity.isPublic && <span className="text-[10px] text-muted-foreground">Private</span>}
          </div>
          <div className="flex items-center gap-2">
            {!linked && (
              <Link href={activity.path} aria-label={`Open ${activity.title}`} title="Open activity" className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted">
                <ExternalLink size={13} />
              </Link>
            )}
            <button
              type="button"
              disabled={busyId === activity.id}
              onClick={() => updateLink(linked ? "unlink" : "link", activity)}
              aria-label={`${linked ? "Unlink" : "Link"} ${activity.title}`}
              className={linked
                ? "rounded border border-border p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-50"
                : "inline-flex items-center gap-1 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"}
            >
              {linked ? <Unlink size={13} /> : <><Link2 size={13} /> Link</>}
            </button>
            <button
              type="button"
              disabled={busyId === activity.id}
              onClick={() => updateLink(activity.isExcluded ? "restore" : "exclude", activity)}
              aria-label={`${activity.isExcluded ? "Restore" : "Hide"} ${activity.title} in this community`}
              title={activity.isExcluded ? "Restore in this community" : "Hide from this community"}
              className="rounded border border-border p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-50"
            >
              {activity.isExcluded ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="mt-3 border-t border-border/70 pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
      >
        <Users size={14} /> {open ? "Hide activities" : "Manage activities"}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">Linked activities</h3>
            {data.linkedActivities.length === 0 && !loading && (
              <p className="mt-2 text-sm text-muted-foreground">No activities linked yet.</p>
            )}
            {activityList(data.linkedActivities, true)}
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">Find existing public activity</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title or content"
                aria-label="Search existing public activities"
                className="min-w-52 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
              <select
                value={type}
                onChange={(event) => setType(event.target.value)}
                aria-label="Filter activities by type"
                className="rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="all">All activity</option>
                <option value="post">Posts</option>
                <option value="wheel">Wheels</option>
                <option value="list">Lists</option>
              </select>
            </div>
            {query.trim().length < 2 && <p className="mt-2 text-xs text-muted-foreground">Enter at least two characters to search.</p>}
            {loading && <p className="mt-2 text-xs text-muted-foreground">Searching…</p>}
            {activityList(data.results, false)}
            {!loading && query.trim().length >= 2 && data.results.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">No available activities found for this search.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CommunityRow({ community, communities, onEdit, onAction, onRefresh = () => {} }) {
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const destinations = communities.filter(
    (candidate) => candidate.status === "active" && candidate._id !== community._id
  );
  const mergedTarget = communities.find((candidate) => candidate._id === community.mergedInto);
  const overlaps = community.readiness?.overlaps || [];

  const act = async (action, values = {}) => {
    setBusy(true);
    try {
      if (await onAction(community._id, action, values)) onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="border-b border-border py-4 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-foreground">{community.name}</h2>
            <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {statusLabel(community.status)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">/{community.slug}</p>
          {community.description && <p className="mt-2 text-sm text-muted-foreground">{community.description}</p>}
          <p className="mt-2 text-xs text-muted-foreground">
            {community.categories?.join(", ") || "No categories"}
            {community.aliases?.length > 0 && ` · Aliases: ${community.aliases.join(", ")}`}
          </p>
          {community.readiness && (
            <p className="mt-2 text-xs text-muted-foreground">
              Readiness: {community.readiness.linkedSubjects} linked subjects
              {typeof community.readiness.primarySubjects === "number" &&
                ` (${community.readiness.primarySubjects} primary)`}{" "}
              · {community.readiness.publicActivities} matching feed activities ({community.readiness.publicPosts} posts,{" "}
              {community.readiness.publicWheels} wheels, {community.readiness.publicLists} lists
              {typeof community.readiness.directActivities === "number" &&
                ` · ${community.readiness.directActivities} direct`})
            </p>
          )}
          {overlaps.length > 0 && community.status !== "merged" && (
            <div className="mt-2 flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                Subject overlap:{" "}
                {overlaps
                  .map(
                    (overlap) =>
                      `shares ${overlap.overlapPercent}% (${overlap.sharedCount}/${overlap.totalSubjects}) with ${overlap.name}`
                  )
                  .join("; ")}{" "}
                — consider merging if these serve the same audience.
              </span>
            </div>
          )}
          {community.status === "merged" && (
            <p className="mt-2 text-xs text-muted-foreground">
              Merged into {mergedTarget?.name || "community not in this result set"}
            </p>
          )}
        </div>

        {community.status !== "merged" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onEdit(community)}
              className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <Pencil size={13} /> Edit
            </button>
            {community.status === "draft" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => act("activate")}
                className="inline-flex items-center gap-1.5 rounded border border-emerald-700/30 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
              >
                <Check size={13} /> Activate
              </button>
            ) : community.status === "active" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const archiveReason = window.prompt("Reason for archiving (optional):", "");
                  if (archiveReason !== null) act("archive", { reason: archiveReason });
                }}
                className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                <Archive size={13} /> Archive
              </button>
            ) : null}
          </div>
        )}
      </div>

      {community.status !== "merged" && destinations.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`merge-${community._id}`}>Merge destination for {community.name}</label>
          <select
            id={`merge-${community._id}`}
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
            className="min-w-48 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
          >
            <option value="">Merge into active community…</option>
            {destinations.map((destination) => (
              <option key={destination._id} value={destination._id}>{destination.name}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!targetId || busy}
            onClick={() => {
              const target = destinations.find((candidate) => candidate._id === targetId);
              if (target && window.confirm(`Mark ${community.name} as merged into ${target.name}?`)) {
                act("merge", { targetId });
              }
            }}
            className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
          >
            <GitMerge size={13} /> Merge
          </button>
        </div>
      )}

      {community.status === "archived" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {community.moderation?.archivedReason || "No archive reason recorded."}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => act("activate")}
            className="inline-flex items-center gap-1.5 rounded border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
          >
            <RotateCcw size={13} /> Restore
          </button>
        </div>
      )}
      {community.status !== "merged" && <CommunitySubjectsPanel community={community} onReadinessChange={onRefresh} />}
      {community.status !== "merged" && <CommunityActivitiesPanel community={community} onReadinessChange={onRefresh} />}
    </article>
  );
}

export default function AdminCommunitiesPage() {
  const { data: session, status } = useSession();
  const isAdmin = status === "authenticated" && session?.user?.role === "admin";
  const [communities, setCommunities] = useState([]);
    const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!isAdmin) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ status: statusFilter, q: query });
        const response = await fetch(`/api/admin/communities?${params}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load communities.");
        setCommunities(data.communities || []);
      } catch (fetchError) {
        if (fetchError.name !== "AbortError") setError(fetchError.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isAdmin, query, refreshKey, statusFilter]);

  const request = async (url, method, body) => {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Community operation failed.");
    return data;
  };

  const seedPilot = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await request("/api/admin/communities", "POST", { action: "seed-pilot" });
      setCommunities(data.communities || []);
      setStatusFilter("all");
      setRefreshKey((value) => value + 1);
      setNotice(`Pilot seed complete: ${data.created} created, ${data.unchanged} left unchanged.`);
    } catch (seedError) {
      setError(seedError.message);
    } finally {
      setSaving(false);
    }
  };

  const saveCommunity = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const payload = {
      ...form,
      aliases: form.aliases.split(/[\n,]/).map((alias) => alias.trim()).filter(Boolean),
    };
    try {
      if (editingId) {
        await request("/api/admin/communities", "PATCH", { ...payload, id: editingId, action: "update" });
        setNotice("Community updated.");
      } else {
        await request("/api/admin/communities", "POST", payload);
        setNotice("Draft community created.");
      }
      setForm(emptyForm());
      setEditingId(null);
      const params = new URLSearchParams({ status: statusFilter, q: query });
      const response = await fetch(`/api/admin/communities?${params}`);
      const data = await response.json();
      if (response.ok) setCommunities(data.communities || []);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const editCommunity = (community) => {
    setEditingId(community._id);
    setForm({
      name: community.name || "",
      slug: community.slug || "",
      description: community.description || "",
      aliases: (community.aliases || []).join(", "),
      categories: community.categories || [],
      icon: community.icon || "users",
      reviewNotes: community.moderation?.reviewNotes || "",
    });
    setNotice("");
    setError("");
  };

  const performAction = async (id, action, values) => {
    setError("");
    setNotice("");
    try {
      const data = await request("/api/admin/communities", "PATCH", { id, action, ...values });
      setCommunities((current) => current.map((community) => (
        community._id === id ? { ...community, ...data.community } : community
      )));
      setNotice(`Community ${action === "merge" ? "merged" : `${action}d`}.`);
      return true;
    } catch (actionError) {
      setError(actionError.message);
      return false;
    }
  };

  if (status === "loading") {
    return <main className="mx-auto max-w-5xl p-6 text-sm text-muted-foreground">Loading session…</main>;
  }
  if (!isAdmin) {
    return <main className="mx-auto max-w-5xl p-6 text-sm text-destructive">Access denied. Admin only.</main>;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-4 sm:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Admin / Communities</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-foreground">
            <Users size={22} /> Community curation
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Communities begin as drafts. Review names, aliases, and categories before activating them.
          </p>
        </div>
        <Link href="/dashboard/admin/audience" className="text-sm font-medium text-primary hover:underline">
          Audience dashboard
        </Link>
      </header>

      {error && <p role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="border-l-2 border-emerald-600 pl-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}

      <section className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
        <div>
          <h2 className="font-semibold">Pilot communities</h2>
          <p className="mt-1 text-sm text-muted-foreground">Seeds Naruto, One Piece, and Pokémon as drafts. Existing records are not overwritten.</p>
        </div>
        <button
          type="button"
          onClick={seedPilot}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"
        >
          <Users size={15} /> Seed pilot drafts
        </button>
      </section>

      <section className="border-b border-border pb-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">{editingId ? "Edit community" : "Create draft community"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">The community slug is its stable identity; changing it should be deliberate.</p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={() => { setEditingId(null); setForm(emptyForm()); }}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              Cancel edit
            </button>
          )}
        </div>

        <form onSubmit={saveCommunity} className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-medium">
            Name
            <input required maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Slug
            <input maxLength={120} value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} placeholder="Generated from name when blank" className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <label className="text-sm font-medium md:col-span-2">
            Description
            <textarea maxLength={500} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Aliases
            <textarea rows={2} value={form.aliases} onChange={(event) => setForm({ ...form, aliases: event.target.value })} placeholder="One per line or comma-separated" className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <label className="text-sm font-medium">
            Icon key
            <input maxLength={64} value={form.icon} onChange={(event) => setForm({ ...form, icon: event.target.value })} placeholder="users" className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <label className="text-sm font-medium md:col-span-2">
            Moderation review notes
            <textarea maxLength={2000} rows={2} value={form.reviewNotes} onChange={(event) => setForm({ ...form, reviewNotes: event.target.value })} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2" />
          </label>
          <fieldset className="md:col-span-2">
            <legend className="text-sm font-medium">Categories</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
              {CATEGORIES.map((category) => (
                <label key={category.value} className="inline-flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={form.categories.includes(category.value)}
                    onChange={(event) => setForm({
                      ...form,
                      categories: event.target.checked
                        ? [...form.categories, category.value]
                        : form.categories.filter((value) => value !== category.value),
                    })}
                    className="accent-primary"
                  />
                  {category.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="md:col-span-2">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {editingId ? <Save size={15} /> : <Plus size={15} />}
              {saving ? "Saving…" : editingId ? "Save changes" : "Create draft"}
            </button>
          </div>
        </form>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 className="font-semibold">Communities</h2>
            <p className="mt-1 text-sm text-muted-foreground">Activation, archive, and merge actions are recorded on the community.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label>
              <span className="sr-only">Search communities</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or alias" className="w-52 rounded-md border border-border bg-background px-3 py-2 text-sm" />
            </label>
            <label>
              <span className="sr-only">Filter communities by status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-md border border-border bg-background px-3 py-2 text-sm">
                {STATUSES.map((value) => <option key={value} value={value}>{value === "all" ? "All statuses" : statusLabel(value)}</option>)}
              </select>
            </label>
          </div>
        </div>

        {loading && <p className="py-4 text-sm text-muted-foreground">Loading communities…</p>}
        {!loading && communities.length === 0 && <p className="py-6 text-sm text-muted-foreground">No communities match this filter.</p>}
        <div>
          {communities.map((community) => (
            <CommunityRow
              key={community._id}
              community={community}
              communities={communities}
              onEdit={editCommunity}
              onAction={performAction}
              onRefresh={() => setRefreshKey((value) => value + 1)}
            />
          ))}
        </div>
      </section>
    </main>
  );
}