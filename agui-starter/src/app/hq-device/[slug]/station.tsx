"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { DispatchForm } from "@/app/company/[slug]/operations/hq-station/send/dispatch-form";
import ReceiveStockForm from "@/app/company/[slug]/operations/staff-station/receive-stock-form";
import { ProcessingStation } from "@/app/company/[slug]/operations/hq-station/processing/processing-station";
import { ReprintDispatch } from "@/app/company/[slug]/operations/reprint-dispatch";
import { StationTask } from "@/app/company/[slug]/operations/station-task";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BusinessMark } from "@/components/ui/business-mark";
import { resolveBrandTheme } from "@/lib/settings/brand-theme";
import { stationControl, stationPrimary, stationSecondary } from "@/app/company/[slug]/operations/station-controls";
import styles from "@/app/company/[slug]/operations/station-frame.module.css";
import { DeviceStock } from "./stock";
import { DeviceReturns } from "./returns";
import { pairHqDevice, type loadPairedDevice } from "./actions";

type Device = Awaited<ReturnType<typeof loadPairedDevice>>;

export function DeviceStation({ slug, device }: { slug: string; device: Device }) {
  const [pair, pairAction, pairing] = useActionState(pairHqDevice.bind(null, slug), {});
  const [stage, setStage] = useState<"home" | "send" | "receive" | "processing" | "return" | "checking" | "stock">("home");
  const router = useRouter();
  const home = `/hq-device/${slug}`;
  const returnHome = () => { setStage("home"); router.refresh(); };

  if (!device) return <div data-movement-station className="agui-hq min-h-dvh"><main className="mx-auto max-w-md space-y-4 p-5 sm:py-20">
    <h1 className="text-3xl font-semibold">Pair Inventory Control Center</h1>
    <form action={pairAction} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <label className="block space-y-2">Pairing code
        <input name="code" className={stationControl} autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={32} />
      </label>
      {pair.error && <p role="alert">{pair.error}</p>}
      <button className={stationPrimary} disabled={pairing}>{pairing ? "Pairing…" : "Pair device"}</button>
    </form>
  </main></div>;

  return <div className="agui-hq min-h-dvh" data-hq-shell data-movement-station>
    <div data-workspace-shell className="workspace-theme" data-brand-theme={resolveBrandTheme(device.branding?.theme)}>
    <div className={`${styles.page} ${styles.deviceIntro}`}>
    {stage === "home" && <main className="hq-station-home mx-auto max-w-5xl space-y-6 px-4 py-8 sm:space-y-8 sm:px-6 sm:py-10">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {device.branding && <BusinessMark name={device.branding.name} url={device.branding.logoUrl} />}
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight">Inventory Control Center</h1>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
              {device.branding && <span className="wrap-anywhere text-muted-foreground">{device.branding.name}</span>}
              {device.branches[0] && <span className="hq-station-branch wrap-anywhere">{device.branches[0].name}</span>}
            </p>
          </div>
        </div>
        <ThemeToggle className="size-11 shrink-0 p-0" />
      </header>
      <div className="grid auto-rows-fr gap-3 md:grid-cols-3 md:gap-4">
        <StationTask task="receive" onClick={() => setStage("receive")} />
        <StationTask task="send" onClick={() => setStage("send")} />
        <StationTask task="processing" onClick={() => setStage("processing")} />
        {device.returns && <>
          <StationTask task="return" onClick={() => setStage("return")} />
          <StationTask task="checking" caption={device.returns.checkers.length ? `${device.returns.queue.length} pending` : undefined}
            onClick={() => setStage("checking")} />
        </>}
        <StationTask task="stock" onClick={() => setStage("stock")} />
      </div>
      <ReprintDispatch slug={slug} />
    </main>}
    {stage === "send" && (device.dispatchers.length ? <DispatchForm slug={slug} data={device} startInHistory={false}
      device={{ home, dispatchers: device.dispatchers, onHome: returnHome }} /> : unavailable("Send Stock"))}
    {stage === "receive" && (device.tasks?.receiving ? <ReceiveStockForm slug={slug}
      branches={device.tasks.receiving.branches} products={device.tasks.receiving.products} canManage={false}
      suppliers={[]} device={{ home, people: device.tasks.receivers, onHome: returnHome }} /> : unavailable("Receive Stock"))}
    {stage === "processing" && (device.tasks?.processing ? <ProcessingStation slug={slug} data={device.tasks.processing}
      initialView="new" device={{ home, people: device.tasks.processors, onHome: returnHome }} /> : unavailable("Processing"))}
    {stage === "stock" && <DeviceStock slug={slug} onHome={returnHome} />}
    {(stage === "return" || stage === "checking") && device.returns && (
      (stage === "return" ? device.returns.receivers : device.returns.checkers).length
        ? <DeviceReturns key={stage} kind={stage} slug={slug} data={device.returns} onHome={returnHome} />
        : unavailable(stage === "return" ? "Return Stock" : "For Checking")
    )}
    </div>
  </div></div>;
  function unavailable(task: string) {
    return <section className="mx-auto max-w-lg space-y-4 p-5">
      <h1 className="text-2xl font-semibold">{task}</h1>
      <p>No staff at this branch are enabled for this task. Ask the workspace owner to grant access in Device setup.</p>
      <button className={stationSecondary} onClick={returnHome}>Back to Inventory Control Center</button>
    </section>;
  }
}
