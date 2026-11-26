"use client";

import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";
import {
  Home,
  Disc3,
  BookMarked,
  Bookmark,
  Plus,
  MessageCircle,
  List,
  X,
  Users,
} from "lucide-react";

export default function LeftSidebar({ isOpen, onClose }) {
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const openPostComposer = usePostComposer();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [followedCommunities, setFollowedCommunities] = useState([]);
  const createMenuRef = useRef(null);

  const loadFollowedCommunities = useCallback(() => {
    if (sessionStatus !== "authenticated") {
      setFollowedCommunities([]);
      return;
    }
    fetch("/api/communities?followed=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.communities)) {
          setFollowedCommunities(data.communities.slice(0, 8));
        }
      })
      .catch(() => {});
  }, [sessionStatus]);

  useEffect(() => {
    loadFollowedCommunities();
  }, [loadFollowedCommunities]);

  useEffect(() => {
    const handleFollowChange = (e) => {
      if (e.detail?.entityType === "community") {
        loadFollowedCommunities();
      }
    };
    window.addEventListener("spinpapa:followChanged", handleFollowChange);
    return () => window.removeEventListener("spinpapa:followChanged", handleFollowChange);
  }, [loadFollowedCommunities]);

  const username = session?.user?.username || session?.user?.name;
  const savedUrl = username ? `/u/${encodeURIComponent(username.toLowerCase())}/saved` : "/login";

  // Close create menu on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target)) {
        setCreateMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Close create menu on route change
  useEffect(() => {
    setCreateMenuOpen(false);
  }, [pathname]);

  const navSections = useMemo(
    () => [
      {
        label: "DISCOVER",
        items: [
          { href: "/", label: "Home", icon: Home },
          { href: "/lists", label: "Lists", icon: BookMarked },
          { href: savedUrl, label: "Saved", icon: Bookmark },
        ],
      },
      {
        label: "TOOLS",
        items: [
          { href: "/wheels", label: "Wheels", icon: Disc3 },
        ],
      },
    ],
    [savedUrl]
  );

  const isItemActive = (href) => {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  };

  return (
    <>
      {/* 1. Desktop Adaptive Rail / Sidebar (X / Twitter style: 72px on md/lg, 240px on xl+) */}
      <aside className="hidden md:flex flex-col fixed top-[52px] left-0 h-[calc(100vh-52px)] w-[72px] xl:w-60 bg-background border-r border-border z-30 overflow-y-auto px-2 xl:px-3 py-3 justify-between transition-all duration-200">
        <div className="space-y-4">
          {navSections.map((section, si) => (
            <div key={section.label}>
              {/* Section Header: Visible only on expanded sidebar (xl+) */}
              <p className="hidden xl:block px-3 mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground/70">
                {section.label}
              </p>
              
              {/* Thin divider on compact rail (md-lg) */}
              {si > 0 && <div className="xl:hidden mx-2 my-2 border-t border-border/60" />}

              <ul className="space-y-1">
                {section.items.map((item) => {
                  const active = isItemActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={item.label}
                        className={`flex items-center justify-center xl:justify-start gap-3.5 py-2.5 px-2.5 xl:px-3.5 rounded-xl transition-all ${
                          active
                            ? "bg-primary/10 text-primary font-bold shadow-2xs"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground font-semibold"
                        }`}
                      >
                        <item.icon size={20} className="shrink-0" />
                        <span className="hidden xl:inline text-sm leading-none truncate">
                          {item.label}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {/* Threads-style Communities section: Explore link + followed communities */}
          <div className="pt-2 border-t border-border/50">
            <div className="hidden xl:flex items-center justify-between px-3 mb-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground/70">
                Communities
              </span>
              <Link
                href="/communities"
                className="text-[11px] font-semibold text-muted-foreground hover:text-primary transition-colors"
              >
                Explore
              </Link>
            </div>

            {/* Compact rail icon (md–lg) */}
            <Link
              href="/communities"
              title="Communities"
              className={`xl:hidden flex items-center justify-center py-2.5 px-2.5 rounded-xl transition-all ${
                isItemActive("/communities") || pathname.startsWith("/c/")
                  ? "bg-primary/10 text-primary font-bold shadow-2xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground font-semibold"
              }`}
            >
              <Users size={20} className="shrink-0" />
            </Link>

            {followedCommunities.length > 0 ? (
              <ul className="hidden xl:block space-y-0.5">
                {followedCommunities.map((community) => {
                  const href = `/c/${community.slug}`;
                  const active = isItemActive(href);
                  return (
                    <li key={community.id}>
                      <Link
                        href={href}
                        title={community.name}
                        className={`flex items-center gap-3 py-2 px-3.5 rounded-xl transition-all ${
                          active
                            ? "bg-primary/10 text-primary font-bold shadow-2xs"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground font-semibold"
                        }`}
                      >
                        <span className="w-5 h-5 rounded-md bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">
                          {community.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="text-sm leading-none truncate">
                          {community.name}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Link
                href="/communities"
                className={`hidden xl:flex items-center gap-3 py-2 px-3.5 rounded-xl transition-all ${
                  isItemActive("/communities") || pathname.startsWith("/c/")
                    ? "bg-primary/10 text-primary font-bold shadow-2xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground font-semibold"
                }`}
              >
                <Users size={18} className="shrink-0" />
                <span className="text-sm leading-none truncate">Explore communities</span>
              </Link>
            )}
          </div>
        </div>

        {/* Create Action Button & Sleek Flyout Menu */}
        <div className="pt-3 border-t border-border/40 relative" ref={createMenuRef}>
          {createMenuOpen && (
            <div className="absolute bottom-full mb-2 left-0 w-48 xl:w-full bg-card border border-border shadow-xl rounded-2xl p-1.5 z-50 flex flex-col gap-0.5 animate-in fade-in slide-in-from-bottom-2 duration-150">
              <button
                type="button"
                onClick={() => {
                  setCreateMenuOpen(false);
                  if (!session) {
                    openLoginPrompt();
                    return;
                  }
                  openPostComposer();
                }}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-muted text-sm font-semibold text-foreground transition-colors w-full text-left"
              >
                <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                  <MessageCircle size={16} />
                </div>
                <span>Post</span>
              </button>
              <Link
                href="/lists/create"
                onClick={() => setCreateMenuOpen(false)}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-muted text-sm font-semibold text-foreground transition-colors"
              >
                <div className="w-7 h-7 rounded-lg bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0">
                  <List size={16} />
                </div>
                <span>List / Tier List</span>
              </Link>
              <Link
                href="/wheels/create"
                onClick={() => setCreateMenuOpen(false)}
                className="flex items-center gap-3 px-3.5 py-2 rounded-xl hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Disc3 size={15} />
                </div>
                <span>Wheel</span>
              </Link>
            </div>
          )}

          <button
            onClick={() => setCreateMenuOpen((v) => !v)}
            title="Create Post, Wheel or List"
            aria-expanded={createMenuOpen}
            className={`flex items-center justify-center gap-2 w-full py-2.5 rounded-full font-bold text-sm shadow-md transition-all active:scale-98 ${
              createMenuOpen
                ? "bg-primary/90 text-primary-foreground ring-2 ring-primary/30"
                : "bg-primary text-primary-foreground hover:bg-primary/90"
            }`}
          >
            <Plus
              size={18}
              strokeWidth={2.5}
              className={`shrink-0 transition-transform duration-200 ${createMenuOpen ? "rotate-45" : ""}`}
            />
            <span className="hidden xl:inline">Create</span>
          </button>
        </div>
      </aside>

      {/* 2. Backdrop & Slide-over Drawer (Works on both Mobile and Desktop) */}
      <div
        className={`fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 z-50 ${
          isOpen ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
        }`}
        onClick={onClose}
      />

      {/* 3. Slide-over Drawer (Hamburger Triggered) */}
      <aside
        className={`fixed top-0 left-0 h-full w-72 max-w-[85vw] bg-background border-r border-border z-[80] transition-transform duration-300 ease-in-out shadow-2xl flex flex-col ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Drawer header */}
        <div className="h-14 flex items-center justify-between px-5 border-b border-border shrink-0">
          <Link href="/" onClick={onClose} className="flex items-center gap-2">
            <span className="font-black text-foreground text-lg uppercase tracking-tight">
              Spin<span className="text-primary">Papa</span>
            </span>
          </Link>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        {/* Drawer nav with section groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {navSections.map((section) => (
            <div key={section.label}>
              <p className="px-3 mb-1 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                {section.label}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = isItemActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors text-sm ${
                          active
                            ? "bg-primary/10 text-primary font-bold"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <item.icon size={18} />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="pt-2 border-t border-border/50">
            <div className="flex items-center justify-between px-3 mb-1">
              <span className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Communities
              </span>
              <Link
                href="/communities"
                onClick={onClose}
                className="text-xs font-semibold text-muted-foreground hover:text-primary transition-colors"
              >
                Explore
              </Link>
            </div>
            {followedCommunities.length > 0 ? (
              <ul className="space-y-0.5">
                {followedCommunities.map((community) => {
                  const href = `/c/${community.slug}`;
                  const active = isItemActive(href);
                  return (
                    <li key={community.id}>
                      <Link
                        href={href}
                        onClick={onClose}
                        className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-colors text-sm ${
                          active
                            ? "bg-primary/10 text-primary font-bold"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <span className="w-5 h-5 rounded-md bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">
                          {community.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="truncate">{community.name}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Link
                href="/communities"
                onClick={onClose}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-colors text-sm ${
                  isItemActive("/communities") || pathname.startsWith("/c/")
                    ? "bg-primary/10 text-primary font-bold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Users size={18} />
                <span>Explore communities</span>
              </Link>
            )}
          </div>
        </nav>
      </aside>
    </>
  );
}
