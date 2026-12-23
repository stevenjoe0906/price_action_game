"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { readTradeScreenshot } from "@/lib/trade-screenshots";
import { screenshotFilename } from "@/lib/game-export";

export default function TradeScreenshot({
  id,
  number,
  tradeId,
}: {
  id?: string;
  number: number;
  tradeId: number;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!open || !id) return;
    let live = true;
    let objectUrl: string | null = null;
    setMissing(false);
    setUrl(null);
    void readTradeScreenshot(id).then((blob) => {
      if (!live) return;
      if (!blob) {
        setMissing(true);
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, id]);
  if (!id) return <span className="muted">—</span>;
  return (
    <>
      <button className="text-button" onClick={() => setOpen(true)}>
        View chart
      </button>
      {open &&
        createPortal(
          <div className="trade-chart-preview" onClick={() => setOpen(false)}>
            <section
              role="dialog"
              aria-modal="true"
              aria-label={`Trade ${number} chart`}
              onClick={(e) => e.stopPropagation()}
            >
              <header>
                <strong>Trade {number} · exit chart</strong>
                <div>
                  {url && (
                    <a
                      className="secondary-button"
                      href={url}
                      download={screenshotFilename(number - 1, tradeId)
                        .split("/")
                        .at(-1)}
                    >
                      Download PNG
                    </a>
                  )}
                  <button
                    autoFocus
                    className="secondary-button"
                    onClick={() => setOpen(false)}
                  >
                    Close
                  </button>
                </div>
              </header>
              {url ? (
                <img src={url} alt={`Chart at the exit of trade ${number}`} />
              ) : (
                <p>
                  {missing
                    ? "Screenshot unavailable for this trade."
                    : "Loading chart…"}
                </p>
              )}
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
