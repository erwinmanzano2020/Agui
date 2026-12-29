"use client";

import { useState } from "react";
import { correctOutput } from "./actions";
import { round, short } from "./trace";
import styles from "./trace.module.css";

export function Correct({slug,branch,work,product,unit,balance,output}: {
  slug:string;branch:string;work:string;product:string;unit:string;balance:number;output:number;
}) {
  const [value,setValue] = useState("");
  const [reason,setReason] = useState("");
  const [error,setError] = useState("");
  const [pending,setPending] = useState(false);
  const [request,setRequest] = useState("");
  const [posted,setPosted] = useState("");
  const target=Number(value), change=round(target-output), next=round(balance+change);
  const valid=/^\d{1,9}(\.\d{1,3})?$/.test(value) && change!==0 && next>=0;
  if (posted) return <p role="status">Correction {short(posted)} posted.</p>;
  return <details className={styles.fix}>
    <summary>Correct finished total</summary>
    <form onSubmit={async e=>{
      e.preventDefault();
      if (!valid || !reason.trim() || pending) return;
      const id=request || crypto.randomUUID();
      setPending(true); setRequest(id); setError("");
      try {
        const message=await correctOutput(slug,{branch,work,product,request:id,output,balance,target,reason});
        if (message) setError(message); else setPosted(id);
      } catch { setError("Save unconfirmed. Check the stock card before editing. Retrying this form uses the same reference."); }
      finally {setPending(false);}
    }}>
      <label>Correct batch total ({unit})<input required inputMode="decimal" disabled={pending} value={value}
        onChange={e=>{setValue(e.target.value);setRequest("");}}/></label>
      <label>Reason for correction<input required maxLength={175} disabled={pending} value={reason}
        onChange={e=>{setReason(e.target.value);setRequest("");}}/></label>
      <p aria-live="polite">{valid ? "Output "+output+" → "+target+". Stock "+balance+" → "+next+" "+unit+" ("+(change>0?"+":"")+change+")."
        : next<0 && value ? "This would make stock negative." : "Enter the full corrected total, including previously posted output."}</p>
      <label><input type="checkbox" key={value+reason+balance+output} required/> I checked the tally and existing count corrections.</label>
      <button disabled={!valid || !reason.trim() || pending}>{pending?"Posting…":"Post adjustment"}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
