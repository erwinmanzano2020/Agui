"use client";

import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { acceptAccessInvite } from "@/lib/workspaces/access-invite-actions";

export function AcceptAccessInviteForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [pending, startTransition] = useTransition();
  useEffect(() => { setReady(true); }, []);

  function accept() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await acceptAccessInvite(token);
        if (result.nextPath) window.location.replace(result.nextPath);
        else setError(result.error ?? "We couldn’t accept the invite. Try again.");
      } catch {
        setError("We couldn’t accept the invite. Try again.");
      }
    });
  }

  return (
    <div className="space-y-3">
      <Button onClick={accept} disabled={!ready || pending}>{pending ? "Accepting…" : "Accept invite"}</Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
