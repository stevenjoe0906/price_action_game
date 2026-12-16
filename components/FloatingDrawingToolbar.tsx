"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

type Position = { x: number; y: number };
const initial: Position = { x: 8, y: 48 };
const storageKey = "pa-drawing-toolbar";

export default function FloatingDrawingToolbar({
  children,
  width,
  height,
  onInteract,
}: {
  children: ReactNode;
  width: number;
  height: number;
  onInteract: () => void;
}) {
  const [position, setPosition] = useState(initial);
  const toolbar = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    start: Position;
  } | null>(null);
  const current = useRef(position);
  const clamp = (p: Position): Position =>
    width <= 0 || height <= 0
      ? p
      : {
          x: Math.max(
            0,
            Math.min(
              Math.max(0, width - (toolbar.current?.offsetWidth ?? 0)),
              p.x,
            ),
          ),
          y: Math.max(
            0,
            Math.min(
              Math.max(0, height - (toolbar.current?.offsetHeight ?? 0)),
              p.y,
            ),
          ),
        };
  const place = (p: Position, save = false) => {
    const next = clamp(p);
    current.current = next;
    setPosition(next);
    if (save) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* Optional preference. */
      }
    }
  };
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y))
        place(saved);
    } catch {
      /* Storage may be disabled. */
    }
  }, []);
  useEffect(() => {
    // Toolbar contents and available chart space can change independently.
    const fit = () => {
      if (width > 0 && height > 0) place(current.current);
    };
    fit();
    if (typeof ResizeObserver === "undefined" || !toolbar.current) return;
    const observer = new ResizeObserver(fit);
    observer.observe(toolbar.current);
    return () => observer.disconnect();
  }, [width, height]);
  const finish = (cancel = false) => {
    if (!drag.current) return;
    const start = drag.current.start;
    drag.current = null;
    place(cancel ? start : current.current, !cancel);
  };
  const cancelDrag = useRef(() => {});
  cancelDrag.current = () => finish(true);
  useEffect(() => {
    const blur = () => cancelDrag.current();
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, []);
  return (
    <div
      ref={toolbar}
      className="drawing-toolbar"
      role="toolbar"
      aria-label="Chart drawing tools"
      style={{
        left: position.x,
        top: position.y,
        maxWidth: width > 0 ? width : undefined,
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="drawing-toolbar-handle"
        aria-label="Move drawing toolbar"
        title="Drag to move. Arrow keys move; double-click or Home resets. Escape cancels a move."
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            pointer: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            start: current.current,
          };
          onInteract();
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d || d.pointer !== event.pointerId) return;
          event.preventDefault();
          event.stopPropagation();
          place({
            x: d.start.x + event.clientX - d.x,
            y: d.start.y + event.clientY - d.y,
          });
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointer === event.pointerId) finish();
        }}
        onPointerCancel={(event) => {
          if (drag.current?.pointer === event.pointerId) finish(true);
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.pointer === event.pointerId) finish(true);
        }}
        onDoubleClick={() => place(initial, true)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current) {
            event.preventDefault();
            event.stopPropagation();
            finish(true);
          } else if (event.key === "Home" || event.key.startsWith("Arrow")) {
            event.preventDefault();
            event.stopPropagation();
            const step = event.shiftKey ? 20 : 5;
            place(
              event.key === "Home"
                ? initial
                : {
                    x:
                      current.current.x +
                      (event.key === "ArrowLeft"
                        ? -step
                        : event.key === "ArrowRight"
                          ? step
                          : 0),
                    y:
                      current.current.y +
                      (event.key === "ArrowUp"
                        ? -step
                        : event.key === "ArrowDown"
                          ? step
                          : 0),
                  },
              true,
            );
          }
        }}
      >
        <svg
          width="12"
          height="24"
          viewBox="0 0 12 24"
          fill="currentColor"
          aria-hidden="true"
        >
          {[7, 12, 17].map((y) => (
            <g key={y}>
              <circle cx="4" cy={y} r="1" />
              <circle cx="8" cy={y} r="1" />
            </g>
          ))}
        </svg>
      </button>
      <div className="drawing-toolbar-tools">{children}</div>
    </div>
  );
}
