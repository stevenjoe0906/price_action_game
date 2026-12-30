import type { Time, UTCTimestamp, SeriesMarker } from "lightweight-charts";
import type { ReviewFill } from "../mcp/review";
import { CHART_THEMES, type Theme } from "./theme";

// Use a synthetic monotonic time scale so the browser never receives market dates.
const OFFSET = 1_000_000_000;
export const toReviewTime = (bar: number) => (OFFSET + bar) as UTCTimestamp;
export const fromReviewTime = (time: Time) => typeof time === "number" ? time - OFFSET : 0;
export function executionMarkers(executions: ReviewFill[], theme: Theme): SeriesMarker<Time>[] {
  const palette = CHART_THEMES[theme];
  return [...executions].sort((a,b)=>a.bar-b.bar).map((f,i)=>({
    id:String(i),time:toReviewTime(f.bar),position:f.side==="long"?"belowBar":"aboveBar",
    shape:f.side==="long"?"arrowUp":"arrowDown",color:f.side==="long"?palette.up:palette.down,
    text:`${f.side==="long"?"B":"S"} ${f.price.toFixed(4)}`,size:1
  }));
}
