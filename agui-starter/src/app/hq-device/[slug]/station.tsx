"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { DispatchForm } from "@/app/company/[slug]/operations/hq-station/send/dispatch-form";
import ReceiveStockForm from "@/app/company/[slug]/operations/staff-station/receive-stock-form";
import { ProcessingStation } from "@/app/company/[slug]/operations/hq-station/processing/processing-station";
import { ReprintDispatch } from "@/app/company/[slug]/operations/reprint-dispatch";
import { StationTouchFields } from "@/app/company/[slug]/operations/station-touch-fields";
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

  if (!device) return <div data-movement-station className="agui-hq min-h-dvh"><StationTouchFields/><main className="mx-auto max-w-md space-y-4 p-5 sm:py-20">
    <h1 className="text-3xl font-semibold">Pair Inventory Control Center</h1>
    <form action={pairAction} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <label className="block space-y-2">Pairing code
        <input name="code" className={stationControl} autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={32} />
      </label>
      {pair.error && <p role="alert">{pair.error}</p>}
      <button className={stationPrimary} disabled={pairing}>{pairing ? "Pairing…" : "Pair device"}</button>
    </form>
  </main></div>;

  const branchName = device.branches[0]?.name;

  return <div className="agui-hq min-h-dvh" data-hq-shell data-movement-station>
    <StationTouchFields/>
    <div data-workspace-shell className="workspace-theme" data-brand-theme={resolveBrandTheme(device.branding?.theme)}>
    <div className={`${styles.page} ${styles.deviceIntro}`}>
    {stage === "home" && <main className={styles.stationHome}>
      <header className={styles.stationHomeHeader}>
        <div className="flex min-w-0 items-center gap-3">
          {device.branding && <BusinessMark name={device.branding.name} url={device.branding.logoUrl} />}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Inventory Control Center</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {device.branding && <span className="wrap-anywhere">{device.branding.name}</span>}
              {branchName && <strong className={styles.stationHomeBranch + " wrap-anywhere"}>{branchName}</strong>}
            </p>
          </div>
        </div>
        <ThemeToggle className="size-11 shrink-0 p-0" />
      </header>
      <div className={styles.stationHomeTasks}>
        <div className="grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3" role="group" aria-label="Station tasks">
          <StationTask launcher task="receive" onClick={() => setStage("receive")} />
          <StationTask launcher task="send" onClick={() => setStage("send")} />
          <StationTask launcher task="processing" onClick={() => setStage("processing")} />
          {device.returns && <>
            <StationTask launcher task="return" onClick={() => setStage("return")} />
            <StationTask launcher task="checking" pendingCount={device.returns.checkers.length ? device.returns.queue.length : undefined}
              onClick={() => setStage("checking")} />
          </>}
          <StationTask launcher task="stock" onClick={() => setStage("stock")} />
        </div>
        <div className={styles.stationHomeUtilities}><ReprintDispatch slug={slug} /></div>
      </div>
    </main>}
    {stage === "send" && (device.dispatchers.length ? <DispatchForm slug={slug} data={device} startInHistory={false} layout={device.layout}
      device={{ home, dispatchers: device.dispatchers, onHome: returnHome }} /> : unavailable("Send Stock"))}
    {stage === "receive" && (device.tasks?.receiving ? <ReceiveStockForm slug={slug}
      branches={device.tasks.receiving.branches} products={device.tasks.receiving.products} canManage={false} layout={device.layout}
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
