import styles from "./station-frame.module.css";

export function PickerTileDetails({ label, bigLabel, size, brand, detail, status, draft, action }: {
  label: string; bigLabel?: string; size?: string; brand?: string; detail?: string; status?: string; draft?: string; action?: string;
}) {
  return <>
    <span className={styles.tileHero}>
      <span className={bigLabel ? styles.tileBigLabel : styles.sheetLabel}>{bigLabel || label}</span>
      {size && <span className={styles.tileSize}>{size}</span>}
    </span>
    {(bigLabel || brand || detail) && <span className={styles.sheetIdentity}>
      {bigLabel && <span className={styles.sheetLabel}>{label}</span>}
      {brand && <span className={styles.tileBrand}>{brand}</span>}
      {detail && <span className={styles.sheetDetail}>{detail}</span>}
    </span>}
    {(status || draft) && <span className={styles.sheetStatus}>
      {status && <span className={styles.sheetDetail}>{status}</span>}
      {draft && <span className={styles.sheetPicked}><span aria-hidden="true">✓ </span>In draft · {draft}</span>}
    </span>}
    {action && <span className={styles.tileAction}>{action} <span aria-hidden="true">→</span></span>}
  </>;
}
