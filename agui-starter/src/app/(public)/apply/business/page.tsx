"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { requestBusinessAccess } from "./actions";

export default function ApplyBusinessPage() {
  const [result, submit, pending] = useActionState(requestBusinessAccess, null);

  return (
    <main className="mx-auto max-w-lg space-y-5 px-5 py-12">
      <Link href="/apply" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
        Back to access options
      </Link>
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">Register a Business</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Request permission to create your own business workspace. If approved, you’ll get an invite by email.
        </p>
        {result?.ok ? (
          <p className="mt-5 rounded-lg border border-border p-4" role="status">
            Request received. We’ll email you if it’s approved.
          </p>
        ) : (
          <form action={submit} className="mt-5 space-y-4" aria-busy={pending}>
            <label className="block space-y-1 text-sm font-medium">
              <span>Business name</span>
              <Input name="business" autoComplete="organization" maxLength={120} required defaultValue={result?.business} />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Email address</span>
              <Input name="email" type="email" autoComplete="email" maxLength={254} required defaultValue={result?.email} />
            </label>
            {result?.message && <p className="text-sm text-destructive" role="alert">{result.message}</p>}
            <Button type="submit" className="min-h-11 w-full" disabled={pending}>
              {pending ? "Sending request…" : "Request access"}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
