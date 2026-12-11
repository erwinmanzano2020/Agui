"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { approveBusinessAccessRequest } from "@/lib/workspaces/access-invite-actions";

type Request = { id: string; business_name: string; email: string; sending: boolean };

function ApproveRequest({ request }: { request: Request }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  function approve() {
    if (busy.current) return;
    busy.current = true;
    setNotice("");
    startTransition(async () => {
      try {
        const result = await approveBusinessAccessRequest(request.id);
        if (result.error) setNotice(result.error);
        router.refresh();
      } catch {
        setNotice("We couldn’t finish sending the invite. Refresh to check the request.");
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <li className="space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 break-words">
          <p className="font-medium">{request.business_name}</p>
          <p className="text-sm text-muted-foreground">{request.email}</p>
        </div>
        <Button type="button" disabled={pending || request.sending} onClick={approve}>
          {pending || request.sending ? "Sending invite…" : "Approve and send invite"}
        </Button>
      </div>
      {notice && <p className="text-sm text-destructive" role="alert">{notice}</p>}
    </li>
  );
}

export function BusinessAccessRequests({ requests }: { requests: Request[] }) {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="business-access-title">
      <h2 id="business-access-title" className="text-lg font-semibold">Business access requests</h2>
      {requests.length
        ? <ul className="space-y-3">{requests.map((request) => <ApproveRequest key={request.id} request={request} />)}</ul>
        : <p className="text-sm text-muted-foreground">No pending requests.</p>}
    </section>
  );
}
