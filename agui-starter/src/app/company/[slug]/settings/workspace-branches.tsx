"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BranchListItem } from "@/lib/hr/employees-server";

import { addWorkspaceBranch, renameWorkspaceBranch } from "./branch-actions";

type Feedback = { text: string; kind: "success" | "name" | "error" };

type Usage = { used: number; limit: number };

export default function WorkspaceBranches({ slug, branches, loadFailed, usage }: {
  slug: string;
  branches: BranchListItem[];
  loadFailed: boolean;
  usage: { branches: Usage | null; businesses: Usage; legacyBusiness: boolean } | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<BranchListItem | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [ready, setReady] = useState(false);
  const [pending, startTransition] = useTransition();
  const invalid = feedback?.kind === "name";

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (invalid && !pending) input.current?.focus();
  }, [invalid, pending]);

  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setFeedback({ kind: "name", text: "Enter a branch name." });
      input.current?.focus();
      return;
    }

    setFeedback(null);
    startTransition(async () => {
      try {
        const result = editing
          ? await renameWorkspaceBranch(slug, editing.id, name)
          : await addWorkspaceBranch(slug, name);
        if (!result.ok) {
          setFeedback({ kind: result.field ?? "error", text: result.message });
          return;
        }
        setFeedback({ kind: "success", text: editing ? "Branch renamed." : "Branch added." });
        setEditing(null);
        setName("");
      } catch {
        setFeedback({ kind: "error", text: "We couldn’t save the branch. Try again." });
      }
    });
  }

  return (
    <section aria-labelledby="workspace-branches-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 font-sans text-foreground">
      <h2 id="workspace-branches-heading" className="text-xl font-semibold">Branches</h2>
      {usage?.branches && (
        <p>{usage.branches.used} of {usage.branches.limit} branch slots used by this business.</p>
      )}
      {loadFailed ? (
        <p className="text-sm">We couldn’t load the branches. Refresh this page to try again.</p>
      ) : branches.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {branches.map((branch) => (
            <li key={branch.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 break-words">{branch.name}</span>
              <Button
                type="button"
                variant="outline"
                disabled={!ready || pending}
                aria-label={`Rename ${branch.name}`}
                onClick={() => { setEditing(branch); setName(branch.name); setFeedback(null); }}
              >
                Rename
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">This workspace has no branches yet.</p>
      )}

      <form method="post" onSubmit={submit} noValidate className="max-w-lg space-y-1.5">
        <label htmlFor="workspace-branch-name" className="block text-sm font-semibold">
          {editing ? `Rename ${editing.name}` : "Branch name"}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            ref={input}
            id="workspace-branch-name"
            name="name"
            className="h-11 min-w-0 text-base aria-[invalid=true]:!border-red-600"
            placeholder="e.g. North Branch"
            required
            maxLength={80}
            readOnly={!ready || pending}
            value={name}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "workspace-branch-feedback" : undefined}
            onChange={(event) => { setName(event.target.value); setFeedback(null); }}
          />
          <Button size="lg" className="shrink-0" type="submit" disabled={!ready || pending}>
            {pending ? "Saving…" : editing ? "Save name" : "Add branch"}
          </Button>
          {editing && (
            <Button type="button" variant="outline" disabled={pending}
              onClick={() => { setEditing(null); setName(""); setFeedback(null); }}>
              Cancel
            </Button>
          )}
        </div>
        {feedback && (
          <p id="workspace-branch-feedback" role={feedback.kind === "success" ? "status" : "alert"}
            className={feedback.kind === "success" ? "text-sm font-medium" : "text-sm font-medium text-red-800 dark:text-red-300"}>
            {feedback.text}
          </p>
        )}
      </form>
      {usage ? (
        <div className="space-y-1 border-t border-border pt-4 text-sm">
          <h3 className="font-semibold">Your account</h3>
          <p>{usage.businesses.used} of {usage.businesses.limit} business slots used.</p>
          {usage.legacyBusiness && <p>An Agui admin still needs to assign this workspace to a quota account.</p>}
        </div>
      ) : <p className="text-sm">Plan usage is temporarily unavailable.</p>}
    </section>
  );
}
