import type { ReactNode } from "react";
import { StationTouchFields } from "../station-touch-fields";

export default function StationLayout({children}:{children:ReactNode}) {
  return <><StationTouchFields/>{children}</>;
}
