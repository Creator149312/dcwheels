"use client";

import { useEffect } from "react";
import { getSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

function safeReturnPath(value) {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/u/me";
}

export default function AuthCompletePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const returnTo = safeReturnPath(
      new URLSearchParams(window.location.search).get("returnTo")
    );

    getSession().then((session) => {
      if (!active) return;
      if (session?.user?.role === "admin") {
        router.replace(`/dashboard/admin/security?returnTo=${encodeURIComponent(returnTo)}`);
      } else {
        router.replace(returnTo);
      }
    });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Completing sign-in…
    </main>
  );
}