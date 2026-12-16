"use client";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MagnetMode } from "@/lib/drawing-magnet";

const options: {
  value: MagnetMode;
  label: string;
  short: string;
  description: string;
}[] = [
  {
    value: "off",
    label: "Magnet off",
    short: "Off",
    description: "Place drawings freely",
  },
  {
    value: "weak",
    label: "Weak magnet",
    short: "Weak",
    description: "Snap near candle OHLC prices",
  },
  {
    value: "strong",
    label: "Strong magnet",
    short: "Strong",
    description: "Always snap to candle OHLC prices",
  },
];

export default function DrawingMagnetMenu({
  mode,
  onChange,
}: {
  mode: MagnetMode;
  onChange: (mode: MagnetMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find((option) => option.value === mode)!;
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) button.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const bounds = button.current?.getBoundingClientRect();
      if (!bounds) return;
      const width = menu.current?.offsetWidth || 260;
      const height = menu.current?.offsetHeight || 240;
      const below = bounds.bottom + 6;
      setPosition({
        left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
        top: Math.max(
          8,
          Math.min(
            below + height <= window.innerHeight - 8
              ? below
              : bounds.top - height - 6,
            window.innerHeight - height - 8,
          ),
        ),
      });
    };
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !button.current?.contains(event.target) &&
        !menu.current?.contains(event.target)
      )
        close();
    };
    const blur = () => close();
    place();
    menu.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
      ?.focus();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("blur", blur);
    };
  }, [open]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`drawing-magnet-button${mode !== "off" ? " active" : ""}`}
        aria-label="Drawing magnet mode"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={`Magnet: ${selected.short}. Hold Ctrl/Command to temporarily toggle snapping.`}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }
        }}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 14V9a7 7 0 0 1 14 0v5h-4V9a3 3 0 0 0-6 0v5H5Zm0 0v5h4v-5m6 0v5h4v-5" />
        </svg>
        <span>{selected.short}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="m2 4 3 3 3-3" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label="Magnet snapping"
            className="drawing-magnet-menu"
            style={position}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                event.preventDefault();
                close(true);
              } else if (event.key === "Tab") close(true);
              else if (
                ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const items = Array.from(
                  menu.current?.querySelectorAll<HTMLButtonElement>(
                    '[role="menuitemradio"]',
                  ) ?? [],
                );
                const index = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }
            }}
          >
            <div className="drawing-magnet-menu-title" role="presentation">
              Magnet snapping
            </div>
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-label={option.label}
                aria-checked={mode === option.value}
                onClick={() => {
                  onChange(option.value);
                  close(true);
                }}
              >
                <span className="drawing-magnet-choice">
                  <strong>{option.label}</strong>
                  <small>{option.description}</small>
                </span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                  style={{
                    visibility: mode === option.value ? "visible" : "hidden",
                  }}
                >
                  <path d="m3 8 3 3 7-7" />
                </svg>
              </button>
            ))}
            <div className="drawing-magnet-menu-footer" role="presentation">
              Hold Ctrl / ⌘ to temporarily toggle
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
