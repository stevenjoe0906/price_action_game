export type LinePreview = { id: string; price: number };
type DragCallbacks = {
  toPrice: (y: number) => number | null;
  preview: (line: LinePreview) => void;
  commit: (line: LinePreview) => void;
  start: () => void;
  finish: () => void;
};

/** Pointer coordinates stay in chart pixels; grabbing near a line must not jump it. */
export function createLineDrag(callbacks: DragCallbacks) {
  let drag:
    | (LinePreview & {
        original: number;
        offset: number;
        startY: number;
        activationDistance: number;
        activated: boolean;
        deferInitialPreview: boolean;
        hasPreview: boolean;
      })
    | null = null;
  return {
    get active() {
      return drag;
    },
    begin(
      id: string,
      price: number,
      pointerY: number,
      lineY: number,
      activationDistance = 0,
      deferInitialPreview = false,
    ) {
      if (drag) return;
      drag = {
        id,
        price,
        original: price,
        offset: pointerY - lineY,
        startY: pointerY,
        activationDistance,
        activated: activationDistance === 0,
        deferInitialPreview,
        hasPreview: !deferInitialPreview,
      };
      callbacks.start();
      if (!deferInitialPreview) callbacks.preview({ id, price });
    },
    move(pointerY: number) {
      if (!drag) return;
      if (!drag.activated) {
        if (Math.abs(pointerY - drag.startY) < drag.activationDistance) return;
        drag.activated = true;
      }
      const price = callbacks.toPrice(pointerY - drag.offset);
      if (price === null || !Number.isFinite(price) || price <= 0) return;
      const roundedPrice = +price.toFixed(6);
      if (roundedPrice <= 0) return;
      drag.price = roundedPrice;
      drag.hasPreview = true;
      callbacks.preview({ id: drag.id, price: drag.price });
    },
    end(cancel = false) {
      if (!drag) return;
      const completed = drag;
      drag = null;
      try {
        if (cancel) {
          if (!completed.deferInitialPreview)
            callbacks.preview({ id: completed.id, price: completed.original });
        } else if (completed.hasPreview)
          callbacks.commit({ id: completed.id, price: completed.price });
      } finally {
        callbacks.finish();
      }
    },
  };
}
