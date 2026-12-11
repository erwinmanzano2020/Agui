"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { submitStaffEnrollment } from "./actions";

export function EnrollmentForm({ token }: { token: string }) {
  const [state, submit, pending] = useActionState(submitStaffEnrollment.bind(null, token), {});

  if (state.ok) {
    return <p className="mt-5 rounded-lg border border-border p-4" role="status">
      Details submitted. Your employer will review them.
    </p>;
  }

  return (
    <form action={submit} className="mt-5 space-y-4" aria-busy={pending}>
      <label className="block space-y-1 text-sm font-medium">
        <span>Full name</span>
        <Input name="fullName" autoComplete="name" required maxLength={200} defaultValue={state.fullName} />
      </label>
      <p className="text-sm text-muted-foreground">Enter one contact method or both.</p>
      <label className="block space-y-1 text-sm font-medium">
        <span>Mobile number</span>
        <Input name="phone" type="tel" autoComplete="tel" placeholder="0917 123 4567" maxLength={35} defaultValue={state.phone} />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>Email address</span>
        <Input name="email" type="email" autoComplete="email" maxLength={254} defaultValue={state.email} />
      </label>
      {state.message && <p className="text-sm text-destructive" role="alert">{state.message}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={pending}>
        {pending ? "Submitting…" : "Submit details"}
      </Button>
    </form>
  );
}
