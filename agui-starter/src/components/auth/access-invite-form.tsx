"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendAccessInvite } from "@/lib/workspaces/access-invite-actions";

export function AccessInviteForm({ houseId }: { houseId?: string }) {
  const [ready, setReady] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => { setReady(true); }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email") ?? "");
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await sendAccessInvite(houseId ? "workspace_admin" : "business_creator", houseId, email);
        if (result.error) setFeedback({ text: result.error, ok: false });
        else {
          form.reset();
          setFeedback({ text: "Invite sent. It expires in 24 hours.", ok: true });
        }
      } catch {
        setFeedback({ text: "We couldn’t send the invite. Try again.", ok: false });
      }
    });
  }

  return (
    <section className="max-w-xl space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">{houseId ? "Invite a workspace admin" : "Invite someone to create a business"}</h2>
      <p className="text-sm">{houseId
        ? "They’ll get admin access to this workspace when they accept."
        : "They’ll get Create business permission when they accept."}</p>
      <form method="post" onSubmit={submit} className="space-y-3">
        <fieldset disabled={!ready || pending} className="space-y-3">
          <label className="block space-y-1 text-sm">
            Email address
            <Input name="email" type="email" required maxLength={254} autoComplete="off" />
          </label>
          <Button type="submit">{pending ? "Sending…" : "Send invite"}</Button>
        </fieldset>
        {feedback && <p role={feedback.ok ? "status" : "alert"} className="text-sm">{feedback.text}</p>}
      </form>
    </section>
  );
}
