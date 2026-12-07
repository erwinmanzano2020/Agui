"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { updatePlanLimits } from "./plan-actions";

const sections = [
  { scope: "defaults", title: "Plan defaults", button: "Save defaults" },
  { scope: "branch", title: "Branch limit for a business", button: "Save branch limit", target: "Workspace slug" },
  { scope: "business", title: "Business limit for an account", button: "Save business limit", target: "Account email" },
  { scope: "attribute", title: "Assign an existing business to an account", button: "Assign account", target: "Workspace slug" },
] as const;

export default function PlanLimitsForm({ defaults }: { defaults: { branches: number; businesses: number } }) {
  const [pending, startTransition] = useTransition();
  const [ready, setReady] = useState(false);
  const [feedback, setFeedback] = useState<{ scope: string; message: string; ok: boolean } | null>(null);

  useEffect(() => {
    setReady(true);
  }, []);

  function save(event: FormEvent<HTMLFormElement>, scope: string) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await updatePlanLimits(scope, form);
        const usage = result.ok && result.data.usage;
        setFeedback({
          scope, ok: result.ok,
          message: result.ok ? usage ? `Saved. ${usage.used} of ${usage.limit} slots used.` : "Plan defaults saved." : result.message,
        });
      } catch {
        setFeedback({ scope, ok: false, message: "We couldn’t save the plan settings. Try again." });
      }
    });
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {sections.map((section) => (
        <section key={section.scope} className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold">{section.title}</h2>
          <form method="post" className="space-y-3" onSubmit={(event) => save(event, section.scope)}>
            <fieldset disabled={!ready || pending} className="space-y-3">
              {"target" in section && (
                <label className="block space-y-1 text-sm">
                  {section.target}
                  <Input name="target" type={section.scope === "business" ? "email" : "text"} required />
                </label>
              )}
              {section.scope === "attribute" ? (
                <label className="block space-y-1 text-sm">Account email<Input name="accountEmail" type="email" required /></label>
              ) : (
                <label className="block space-y-1 text-sm">
                  {section.scope === "defaults" ? "Branches per business" : "Limit (blank uses default)"}
                  <Input name="limit" type="number" step={1} min={section.scope === "business" ? 0 : 1}
                    required={section.scope === "defaults"} defaultValue={section.scope === "defaults" ? defaults.branches : undefined} />
                </label>
              )}
              {section.scope === "defaults" && (
                <label className="block space-y-1 text-sm">
                  Businesses per account
                  <Input name="businesses" type="number" min={0} step={1} required defaultValue={defaults.businesses} />
                </label>
              )}
              <Button type="submit">{section.button}</Button>
            </fieldset>
            {feedback?.scope === section.scope && <p role={feedback.ok ? "status" : "alert"} className="text-sm">{feedback.message}</p>}
          </form>
        </section>
      ))}
    </div>
  );
}
