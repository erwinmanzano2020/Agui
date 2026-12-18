"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { stationSecondary } from "./station-controls";
import styles from "./station-frame.module.css";

export function PickerCategories({ children }: { children: ReactNode }) {
  const shell = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const id = useId();
  const [overflow, setOverflow] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });

  function readEdges(element: HTMLDivElement) {
    setEdges({
      start: element.scrollLeft <= 1,
      end: element.scrollWidth - element.clientWidth - element.scrollLeft <= 1,
    });
  }

  useEffect(() => {
    const frame = shell.current;
    const content = row.current;
    const scroller = viewport.current;
    if (!frame || !content || !scroller) return;
    const observer = new ResizeObserver(() => {
      setOverflow(content.scrollWidth > frame.clientWidth + 1);
      readEdges(scroller);
    });
    observer.observe(frame);
    observer.observe(content);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  function scroll(direction: -1 | 1) {
    const element = viewport.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth * 0.75 });
  }

  return <div className={styles.categoryScroller} ref={shell}>
    {overflow && <button type="button" className={stationSecondary + " " + styles.categoryArrow}
      aria-label="Previous categories" aria-controls={id} disabled={edges.start} onClick={() => scroll(-1)}>‹</button>}
    <div id={id} className={styles.categoryViewport} ref={viewport} onScroll={(event) => readEdges(event.currentTarget)}>
      <div className={styles.categoryRow} ref={row} role="group" aria-label="Categories">{children}</div>
    </div>
    {overflow && <button type="button" className={stationSecondary + " " + styles.categoryArrow}
      aria-label="More categories" aria-controls={id} disabled={edges.end} onClick={() => scroll(1)}>›</button>}
  </div>;
}
