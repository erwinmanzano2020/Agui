"use client";

import { useEffect, useState } from "react";
import { StationKeyboard, useStationScreen } from "./station-input";

type Field = HTMLInputElement | HTMLTextAreaElement;

// Keep the original form control as the single source for native validation,
// controlled React fields, and form actions. Dedicated quantity and PIN pads opt out.
export function StationTouchFields({ count = false }: { count?: boolean }) {
  const desktop = useStationScreen();
  const [field,setField] = useState<Field>();
  const [draft,setDraft] = useState("");
  useEffect(()=>{
    function open(e: MouseEvent) {
      const el=e.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ||
        !el.closest(count ? "[data-count-entry]" : "[data-movement-station]") ||
        el.disabled || el.readOnly || el.inputMode==="none" || e.defaultPrevented ||
        !["text","search","number","textarea","tel"].includes(el.type)) return;
      if (!desktop && !window.matchMedia("(pointer: coarse)").matches) return;
      setDraft(el.value);
      setField(el);
    }
    document.addEventListener("click",open);
    return ()=>document.removeEventListener("click",open);
  },[desktop,count]);
  if(!field) return null;
  const numeric=field.type==="number" || ["numeric","decimal"].includes(field.inputMode);
  const label=field.getAttribute("aria-label") || field.labels?.[0]?.textContent?.trim().slice(0,65) || field.placeholder || "Enter details";
  const close=()=>setField(undefined);
  function apply(value:string) {
    if (field?.isConnected) {
      const proto=field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,"value")?.set?.call(field,value);
      field.dispatchEvent(new Event("input",{bubbles:true}));
      field.dispatchEvent(new Event("change",{bubbles:true}));
    }
    close();
  }
  return <StationKeyboard query={draft} setQuery={setDraft} onDismiss={close}
    entry={{label,inputLabel:label,actionLabel:"Done",onSave:apply,allowClear:true,
      limit:field.maxLength>0?field.maxLength:500,numeric,
      whole:field.inputMode==="numeric" || (field instanceof HTMLInputElement && field.step==="1")}}/>;
}
