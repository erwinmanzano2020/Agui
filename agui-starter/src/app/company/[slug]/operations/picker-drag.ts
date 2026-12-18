"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

export function movePickerRow<T>(rows: T[], from: number, to: number) {
  if (from < 0 || to < 0 || to >= rows.length || from === to) return rows;
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function usePickerDrag(onMove: (from: string, to: string) => void) {
  const list = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ id: number; from: string; to: string; y: number } | null>(null);
  const frame = useRef<number>(0);
  const [drag, setDrag] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function track() {
    const current = pointer.current;
    const scroller = list.current;
    if (!current || !scroller) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const distance = current.y < top + 28 ? -12 : current.y > bottom - 28 ? 12 : 0;
    if (distance) scroller.scrollTop += distance;
    const rows = Array.from(scroller.querySelectorAll<HTMLElement>("[data-reorder-key]"));
    const y = Math.max(top, Math.min(bottom, current.y));
    const target = rows.find((row) => y < row.getBoundingClientRect().bottom) ?? rows.at(-1);
    const to = target?.dataset.reorderKey;
    if (to && to !== current.to) {
      current.to = to;
      setDrag({ from: current.from, to });
    }
    frame.current = requestAnimationFrame(track);
  }

  function finish(event: PointerEvent<HTMLButtonElement>, save: boolean) {
    const current = pointer.current;
    if (current?.id !== event.pointerId) return;
    pointer.current = null;
    cancelAnimationFrame(frame.current);
    setDrag(null);
    if (save && current.from !== current.to) onMove(current.from, current.to);
  }

  function handle(key: string) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || pointer.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = { id: event.pointerId, from: key, to: key, y: event.clientY };
        setDrag({ from: key, to: key });
        frame.current = requestAnimationFrame(track);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        if (pointer.current?.id === event.pointerId) pointer.current.y = event.clientY;
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) { finish(event, true); },
      onPointerCancel(event: PointerEvent<HTMLButtonElement>) { finish(event, false); },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) { finish(event, false); },
    };
  }

  return { list, drag, handle };
}
