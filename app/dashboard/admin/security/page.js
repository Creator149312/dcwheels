"use client";

import { useEffect, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@components/ui/button";

function safeReturnPath(value) {
  return value?.startsWith("/") && !value.startsWith("//")
    ? value
    : "/dashboard/admin/audience";
}

function currentReturnPath() {
  if (typeof window === "undefined") return "/dashboard/admin/audience";
  return safeReturnPath(new URLSearchParams(window.location.search).get("returnTo"));
}

export default function AdminSecurityPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [security, setSecurity] = useState(null);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (status !== "authenticated" || session?.user?.role !== "admin") return;
    let active = true;

    fetch("/api/admin/security", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to read security status");
        if (!active) return;
        setSecurity(result);
        if (result.verified) router.replace(currentReturnPath());
      })
      .catch((fetchError) => {
        if (active) setError(fetchError.message);
      });

    return () => {
      active = false;
    };
  }, [router, session?.user?.role, status]);

  async function postAction(action) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, code }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Security update failed");

      if (action === "setup") {
        setSecret(result.secret);
      } else if (action === "verify") {
        setSecurity({ enabled: true, verified: true });
        router.replace(currentReturnPath());
      } else if (action === "revoke-sessions") {
        await signOut({ callbackUrl: "/" });
      }
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading" || (status === "authenticated" && session?.user?.role === "admin" && !security && !error)) {
    return (
      <main className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center p-6 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking admin security…
      </main>
    );
  }

  if (status !== "authenticated" || session?.user?.role !== "admin") {
    return <main className="mx-auto max-w-xl p-6 text-sm text-destructive">Admin access required.</main>;
  }

  const needsSetup = security && !security.enabled;

  return (
    <main className="mx-auto max-w-xl space-y-6 p-5 sm:p-8">
      <header className="border-b border-border pb-5">
        <p className="text-xs font-semibold uppercase text-primary">Admin security</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground">Authenticator verification</h1>
      </header>

      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {needsSetup ? (
        <section className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Set up an authenticator app before using admin tools.
          </p>
          {!secret ? (
            <Button onClick={() => postAction("setup")} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
              Set up authenticator
            </Button>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <code className="min-w-0 flex-1 break-all rounded border border-border bg-muted p-3 text-sm">
                  {secret}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Copy authenticator secret"
                  title="Copy authenticator secret"
                  onClick={async () => {
                    await navigator.clipboard.writeText(secret);
                    setCopied(true);
                  }}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Add this key to your authenticator app, then enter its six-digit code.
              </p>
              <CodeForm code={code} setCode={setCode} busy={busy} onSubmit={() => postAction("verify")} />
            </div>
          )}
        </section>
      ) : security?.enabled && !security.verified ? (
        <section className="space-y-4">
          <p className="text-sm text-muted-foreground">Enter the current code from your authenticator app.</p>
          <CodeForm code={code} setCode={setCode} busy={busy} onSubmit={() => postAction("verify")} />
        </section>
      ) : security?.verified ? (
        <section className="space-y-4">
          <p className="flex items-center gap-2 text-sm text-foreground">
            <ShieldCheck className="h-5 w-5 text-emerald-600" /> Admin verification is active for this session.
          </p>
          <Button variant="outline" onClick={() => postAction("revoke-sessions")} disabled={busy}>
            Revoke all admin sessions
          </Button>
        </section>
      ) : null}
    </main>
  );
}

function CodeForm({ code, setCode, busy, onSubmit }) {
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="min-w-40 flex-1 text-sm font-medium text-foreground">
        Six-digit code
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          className="mt-1.5 block h-10 w-full rounded-md border border-border bg-background px-3 font-mono tracking-[0.2em]"
          required
        />
      </label>
      <Button type="submit" disabled={busy || code.length !== 6}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Verify
      </Button>
    </form>
  );
}