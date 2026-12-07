"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { DispatchForm } from "@/app/company/[slug]/operations/hq-station/send/dispatch-form";
import { StationTask } from "@/app/company/[slug]/operations/station-task";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BusinessMark } from "@/components/ui/business-mark";
import { resolveBrandTheme } from "@/lib/settings/brand-theme";
import { stationControl, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-controls";
import type { Database } from "@/lib/db.types";
import styles from "@/app/company/[slug]/operations/station-frame.module.css";
import { pairHqDevice } from "./actions";

type Device = Database["public"]["Functions"]["operations_get_hq_device"]["Returns"];

export function DeviceStation({ slug, device }: { slug: string; device: Device }) {
  const [pair, pairAction, pairing] = useActionState(pairHqDevice.bind(null, slug), {});
  const [stage, setStage] = useState<"home" | "operator" | "dispatch">("home");
  const [dispatcher, setDispatcher] = useState("");
  const router = useRouter();
  const person = device?.dispatchers.find((item) => item.id === dispatcher);
  const home = `/hq-device/${slug}`;
  const returnHome = () => { setDispatcher(""); setStage("home"); router.refresh(); };

  if (!device) return <div className="agui-hq min-h-dvh"><main className="mx-auto max-w-md space-y-4 p-5 sm:py-20">
    <h1 className="text-3xl font-semibold">Pair HQ Station</h1>
    <form action={pairAction} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <label className="block space-y-2">Pairing code
        <input name="code" className={stationControl} autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={32} />
      </label>
      {pair.error && <p role="alert">{pair.error}</p>}
      <button className={stationPrimary} disabled={pairing}>{pairing ? "Pairing…" : "Pair device"}</button>
    </form>
  </main></div>;

  return <div className="agui-hq min-h-dvh" data-hq-shell>
    <div data-workspace-shell className="workspace-theme" data-brand-theme={resolveBrandTheme(device.branding?.theme)}>
    <main className={styles.page}>
    {stage !== "dispatch" && <section className="mx-auto max-w-4xl space-y-5 px-4 py-8">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {device.branding && <BusinessMark name={device.branding.name} url={device.branding.logoUrl} />}
          <div className="min-w-0">
            {device.branding && <p className="break-words font-semibold">{device.branding.name}</p>}
            <p className="break-words text-sm text-muted-foreground">{device.label} · {device.branches[0]?.name}</p>
            <h1 className="text-3xl font-semibold tracking-tight">{stage === "home" ? "HQ Station" : "Who is releasing the stock?"}</h1>
          </div>
        </div>
        <ThemeToggle className="size-11 shrink-0 p-0" />
      </header>
      {stage === "home" ? <div className="grid gap-3 md:grid-cols-3"><StationTask task="send" onClick={() => setStage("operator")} /></div> :
        <div className="space-y-4">
          {device.dispatchers.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {device.dispatchers.map((item) => <button key={item.id} type="button" className={`${stationSecondary} min-h-16 bg-card text-lg`}
              onClick={() => { setDispatcher(item.id); setStage("dispatch"); }}>{item.name}</button>)}
          </div> : <p>No staff can release stock yet. Ask your workspace owner for access.</p>}
          <button type="button" className={stationSecondary} onClick={returnHome}>Back to Home</button>
        </div>}
    </section>}
    {stage === "dispatch" && (person ? <DispatchForm key={person.id} slug={slug} data={device} startInHistory={false}
      device={{ home, dispatcher: person, onHome: returnHome }} /> :
      <section className="mx-auto max-w-lg space-y-4 p-5">
        <p role="alert">This staff member does not have permission to release stock.</p>
        <button className={stationPrimary} onClick={returnHome}>Back to Home</button>
      </section>)}
    </main>
  </div></div>;
}
