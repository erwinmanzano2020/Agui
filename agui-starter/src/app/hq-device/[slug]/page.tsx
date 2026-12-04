import { loadPairedDevice } from "./actions";
import { DeviceStation } from "./station";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function HQDevicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]+$/.test(slug)) notFound();
  const device = await loadPairedDevice(slug);
  return <DeviceStation slug={slug} device={device} />;
}
