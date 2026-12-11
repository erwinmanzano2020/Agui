"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";

import { manageStaffEnrollmentLink } from "./actions";

export function EnrollmentLink({ slug, expiresAt }: { slug: string; expiresAt: string | null }) {
  const [state, act, pending] = useActionState(manageStaffEnrollmentLink.bind(null, slug), {});
  const [copied, setCopied] = useState("");
  const { path } = state;

  async function copyLink(path: string) {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setCopied("Link copied.");
    } catch {
      setCopied("Open the form and copy the address from your browser.");
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">Enrollment link</h2>
      <p className="text-sm text-muted-foreground">
        Share the link with your staff. It expires after 7 days. Creating a new link turns off the previous one.
      </p>
      <form action={act} className="flex flex-wrap gap-2" onSubmit={() => setCopied("")}>
        <Button type="submit" name="intent" value="create" disabled={pending}>
          {pending ? "Saving…" : expiresAt ? "Create new link" : "Create link"}
        </Button>
        {expiresAt && <Button type="submit" variant="outline" name="intent" value="revoke" disabled={pending}>Turn off link</Button>}
      </form>
      {path && (
        <div className="space-y-2">
          <p className="text-sm">Copy the link before leaving this page.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => void copyLink(path)}>Copy link</Button>
            <a className="text-sm font-medium underline underline-offset-4" href={path} target="_blank" rel="noreferrer">Open form</a>
          </div>
        </div>
      )}
      {(copied || state.message) && <p className="text-sm" role="status">{copied || state.message}</p>}
      {state.error && <p className="text-sm text-destructive" role="alert">{state.error}</p>}
    </section>
  );
}
