import type { IChartApi } from "lightweight-charts";

type Paint = (ctx: CanvasRenderingContext2D) => void | Promise<void>;
type Box = { left: number; top: number; width: number; height: number };
const svgStyles = [
  "color",
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "visibility",
  "display",
];
function serializedSvg(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const originals = [svg, ...svg.querySelectorAll("*")];
  const copies = [clone, ...clone.querySelectorAll("*")];
  originals.forEach((element, index) => {
    const style = getComputedStyle(element);
    const target = copies[index] as SVGElement;
    for (const name of svgStyles) {
      const value = style.getPropertyValue(name);
      if (value) target.style.setProperty(name, value);
    }
  });
  return new XMLSerializer().serializeToString(clone);
}
async function drawSvg(
  ctx: CanvasRenderingContext2D,
  source: string,
  box: Box,
) {
  const url = URL.createObjectURL(
    new Blob([source], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not render chart drawing"));
      image.src = url;
    });
    ctx.drawImage(image, box.left, box.top, box.width, box.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** Capture the actual chart canvas and its visible HTML/SVG overlays. No screen-sharing permission or foreignObject rasterization is required. */
export async function captureChartPanel(
  chart: IChartApi,
  native: HTMLElement,
  panel: HTMLElement,
): Promise<Blob> {
  const bounds = panel.getBoundingClientRect();
  const nativeBounds = native.getBoundingClientRect();
  const rootHeight = nativeBounds.bottom - bounds.top;
  if (
    bounds.width <= 0 ||
    rootHeight <= 0 ||
    nativeBounds.width <= 0 ||
    nativeBounds.height <= 0
  )
    throw new Error("Chart is not visible");
  const nativeImage = chart.takeScreenshot(true, false);
  const scale = Math.min(
    2,
    Math.max(1, nativeImage.width / nativeBounds.width),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(bounds.width * scale);
  canvas.height = Math.ceil(rootHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Chart image unavailable");
  ctx.scale(scale, scale);
  const relative = (rect: DOMRect | DOMRectReadOnly): Box => ({
    left: rect.left - bounds.left,
    top: rect.top - bounds.top,
    width: rect.width,
    height: rect.height,
  });
  const ops: Paint[] = [];
  const fill = (box: Box, color: string) => {
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)")
      return;
    ops.push((c) => {
      c.fillStyle = color;
      c.fillRect(box.left, box.top, box.width, box.height);
    });
  };
  const visit = (element: Element) => {
    if (
      element.matches(
        ".replay-toolbar, .loading-overlay, .tooltip, .chart-order-menu, .drawing-text-editor",
      )
    )
      return;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const box = relative(rect);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0 ||
      !box.width ||
      !box.height ||
      box.top >= rootHeight
    )
      return;
    if (element === native) {
      ops.push((c) =>
        c.drawImage(nativeImage, box.left, box.top, box.width, box.height),
      );
      // Lightweight Charts attribution is a separate HTML/SVG element.
      for (const logo of native.querySelectorAll('a[href*="tradingview"]'))
        visit(logo);
      return;
    }
    if (element instanceof SVGSVGElement) {
      const source = serializedSvg(element);
      ops.push((c) => drawSvg(c, source, box));
      return;
    }
    const opacity = Number(style.opacity) || 1;
    ops.push((c) => {
      c.save();
      c.globalAlpha *= opacity;
    });
    fill(box, style.backgroundColor);
    const sides = ["Top", "Right", "Bottom", "Left"] as const;
    sides.forEach((side, i) => {
      const width = parseFloat(style[`border${side}Width`]) || 0;
      if (!width || style[`border${side}Style`] === "none") return;
      const edge = [
        { ...box, height: width },
        { ...box, left: box.left + box.width - width, width },
        { ...box, top: box.top + box.height - width, height: width },
        { ...box, width },
      ][i];
      fill(edge, style[`border${side}Color`]);
    });
    if (/hidden|clip|auto|scroll/.test(`${style.overflowX} ${style.overflowY}`))
      ops.push((c) => {
        c.beginPath();
        c.rect(box.left, box.top, box.width, box.height);
        c.clip();
      });
    // Preserve DOM stacking for the chart overlays and toolbar.
    const nodes = [...element.childNodes].sort((a, b) => {
      const z = (node: Node) =>
        node instanceof Element
          ? Number(getComputedStyle(node).zIndex) || 0
          : 0;
      return z(a) - z(b);
    });
    for (const node of nodes) {
      if (node instanceof Element) visit(node);
      else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const textBox = relative(range.getBoundingClientRect());
        const text = node.textContent.replace(/\s+/g, " ").trim();
        const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const color = style.color;
        ops.push((c) => {
          c.font = font;
          c.fillStyle = color;
          c.textBaseline = "middle";
          c.fillText(text, textBox.left, textBox.top + textBox.height / 2);
        });
      }
    }
    ops.push((c) => c.restore());
  };
  visit(panel);
  for (const paint of ops) await paint(ctx);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG export failed"))),
      "image/png",
    ),
  );
}
