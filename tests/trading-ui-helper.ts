import { act } from "react";
import type { Side } from "../lib/engine";

/** Test fixtures explicitly choose their protection; production never prefills it. */
export async function setTestProtection(
  doc: Document,
  side: Side = "long",
  withTP = true,
) {
  const entry = Number(
    doc.querySelector<HTMLInputElement>(
      'input[aria-label="Entry price"], input[aria-label="Trigger price"]',
    )!.value,
  );
  const win = doc.defaultView!;
  const set = (label: string, value: string) => {
    const field = doc.querySelector<HTMLInputElement>(
      `input[aria-label="${label}"]`,
    )!;
    Object.getOwnPropertyDescriptor(
      win.HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new win.Event("input", { bubbles: true }));
  };
  await act(async () => {
    set("Stop loss", (entry * (side === "long" ? 0.995 : 1.005)).toFixed(4));
  });
  if (withTP)
    await act(async () => {
      set("Take profit", (entry * (side === "long" ? 1.01 : 0.99)).toFixed(4));
    });
}
