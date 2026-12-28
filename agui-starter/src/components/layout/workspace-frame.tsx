"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./workspace-frame.module.css";

type Destination = { label: string; href: string; active: boolean; badge?: number };
const Slot = createContext<HTMLElement | null>(null);

// The page owns its filters, even when they appear beside the content.
export function WorkspacePanel({ children }: { children: ReactNode }) {
  const target = useContext(Slot);
  return target ? createPortal(children, target) : null;
}

export function WorkspaceFrame({ home, title, icon, links, tools, shortcuts, children }: {
  home: string; title: string; icon: ReactNode; links: Destination[];
  tools: ReactNode; shortcuts: ReactNode; children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [folded, setFolded] = useState(false);
  const [mobile, setMobile] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const query = matchMedia("(max-width: 900px)");
    const dialog = menu.current!;
    const update = () => { setMobile(query.matches); dialog.close(); };
    // Portal clicks follow the page's React tree. Listen on the actual drawer as well.
    const dismiss = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a,button")) dialog.close();
    };
    dialog.addEventListener("click", dismiss);
    update();
    query.addEventListener("change", update);
    return () => {
      query.removeEventListener("change", update);
      dialog.removeEventListener("click", dismiss);
    };
  }, []);
  const navigation = <nav aria-label={title + " sections"}>{links.map(link =>
    <Link key={link.label} href={link.href} aria-current={link.active ? "page" : undefined}>
      {link.label}{!!link.badge && <span>{link.badge}</span>}
    </Link>)}</nav>;
  const panel = <div className={styles.panel}>
    <div ref={setTarget} className={styles.slot} />
    {shortcuts}
  </div>;
  return <Slot.Provider value={target}>
    <div className={styles.frame} data-folded={folded}>
      <header className={styles.bar}>
        <Link aria-label="Business Workspace" title="Business Workspace" className={styles.switcher} href={home}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
            {Array.from({ length: 9 }, (_, i) => <rect key={i} x={i % 3 * 7} y={Math.floor(i / 3) * 7} rx="1" width="4" height="4" />)}
          </svg>
        </Link>
        <Link className={styles.brand} href={links[0].href}>{icon}{title}</Link>
        {navigation}
        <div className={styles.tools}>{tools}</div>
        <button className={styles.toggle} aria-label={mobile ? "Open navigation" : "Toggle side panel"}
          aria-expanded={mobile ? undefined : !folded} title="Navigation and filters"
          onClick={() => mobile ? menu.current?.showModal() : setFolded(!folded)}>
          <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden>
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M10 4v16" />
          </svg>
        </button>
      </header>
      {!mobile && <aside className={styles.side} aria-label={title + " shortcuts"}>{panel}</aside>}
      <dialog className={styles.mobile} ref={menu} aria-label="Navigation and filters">
        <button aria-label="Close navigation">×</button>
        {mobile && <>{navigation}{panel}</>}
      </dialog>
      <div className={styles.body} role="region" aria-label={title + " content"} tabIndex={0}>{children}</div>
    </div>
  </Slot.Provider>;
}
