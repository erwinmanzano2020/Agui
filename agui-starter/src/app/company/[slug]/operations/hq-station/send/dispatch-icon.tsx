import styles from "../../station-frame.module.css";

const paths = {
  destination: "M20 10c0 5-8 10-8 10S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  prepare: "m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9M8 5.25l8 4.5",
  release: "M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Zm-3-10 2 2 4-4",
  route: "M4 17h5a3 3 0 0 0 0-6H7a3 3 0 0 1 0-6h12m-3-3 3 3-3 3",
  delivery: "M2 5h12v12H2Zm12 5h4l4 4v3h-8M7 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm13 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  pickup: "M8 12V3h8v9M12 3v4M2 18h4l3 2h6l6-5a2 2 0 0 0-3-2l-3 2h-3m3 0a2 2 0 0 0-2-2H9l-3-1H2",
  person: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2",
  expand: "m6 9 6 6 6-6",
};

export type DispatchIconName = keyof typeof paths;

export function DispatchIcon({ name }: { name: DispatchIconName }) {
  return <svg className={styles.dispatchIcon} width="22" height="22" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false"><path d={paths[name]} /></svg>;
}

export function DispatchFieldLegend({ name, label }: { name: DispatchIconName; label: string }) {
  return <legend className="font-semibold">
    <span className={styles.dispatchLegend}><DispatchIcon name={name} />{label}</span>
  </legend>;
}
