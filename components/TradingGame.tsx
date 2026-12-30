"use client";
import dynamic from "next/dynamic";
import {
  averageRatio,
  formatRatio,
  formatRiskMultiple,
} from "@/lib/trade-ratio";
import SummaryExport from "./SummaryExport";
import TradeScreenshot from "./TradeScreenshot";
import {
  DEFAULT_CHALLENGE,
  challengeStats,
  drawdownFloor,
  profitTarget,
  percentToMoney,
  moneyToPercent,
  modeOf,
  validChallenge,
  type GameMode,
} from "@/lib/challenge";
import { attachChallengeSeed, decodeChallengeSeed, verifySeedCandles, MAX_SEED_LENGTH, type ChallengeSeed } from "@/lib/challenge-seed";
import { tradeBalances } from "@/lib/game-export";
import {
  screenshotId,
  saveTradeScreenshot,
  removeTradeScreenshots,
  clearHistoricalTradeScreenshots,
} from "@/lib/trade-screenshots";
import { chartPrice } from "@/lib/chart-display";
import {
  activeGameId,
  clearActiveGame,
  loadActiveGame,
  saveActiveGame,
} from "@/lib/active-game";
import { emptyDrawings, type DrawingHistory } from "@/lib/drawings";
import ResizableChartPanels from "./ResizableChartPanels";
import { useTouchLayout } from "@/lib/use-touch-layout";
import PositionProtection from "./PositionProtection";
import { createFillSound, hasNewFills } from "@/lib/fill-sound";
import { createReplayTimer } from "@/lib/replay-timer";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  advance,
  cancelOrder,
  closePosition,
  createGame,
  equity,
  finishChart,
  finishGame,
  canRefreshChart,
  refreshChart,
  MIN_TRADE_LIMIT,
  MAX_TRADE_LIMIT,
  validTradeLimit,
  tradeLimitOf,
  INITIAL_BALANCE,
  MIN_STARTING_BALANCE,
  MAX_STARTING_BALANCE,
  validStartingBalance,
  startingBalanceOf,
  liquidationPrice,
  margin,
  modifyProtection,
  marginOrderNotional,
  orderQuantity,
  FEE,
  slip,
  submitOrder,
  unrealized,
  type Candle,
  type Game,
  type OrderType,
  type Side,
} from "@/lib/engine";
import {
  futureCandles,
  INTERVALS,
  MARKET_SYMBOLS,
  validMarketSelection,
  randomSession,
  restoreSeedSession,
  pinChartEnd,
  seconds,
  type Interval,
  type MarketSession,
} from "@/lib/market";
import {
  defaults,
  challengeConfigOf,
  DISPLAY_SIZES,
  type DisplaySize,
  loadSettings,
  loadSummaries,
  saveSettings,
  saveSummary,
  clearSummaries,
  retainSummaries,
  summarize,
  type Settings,
  type Summary,
} from "@/lib/storage";
import {
  estimateOrderCosts,
  canSubmitDraftProtection,
  hasValidDraftStopLoss,
  orderDraft,
  orderTypeLabel,
  reverseDraftOrder,
  ORDER_TYPES,
  DEFAULT_ORDER_TYPE,
  type ChartOrderType,
} from "@/lib/order-ticket";
import { CHART_THEMES, type Theme } from "@/lib/theme";
import {
  draftChartLines,
  hiddenDraftProtection,
  workingChartLines,
  type ChartLine,
  type DraftProtectionKind,
} from "@/lib/chart-lines";
const PriceChart = dynamic(() => import("./PriceChart"), {
  ssr: false,
  loading: () => <div className="chart-loading">Preparing chart…</div>,
});
const money = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const modeName = (mode: GameMode) =>
  mode === "challenge" ? "Challenge" : "Classic";
const outcomeName = (outcome: string | undefined) =>
  outcome ? outcome[0].toUpperCase() + outcome.slice(1) : "In progress";
const inputNumber = (n: number) =>
  Number.isFinite(n) ? String(+n.toPrecision(14)) : "";
const price = (n: number) => n.toFixed(4);
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n))}`;
const tone = (n: number) => (n >= 0 ? "positive" : "negative");
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
      </>
    ),
    moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
    play: <path d="m8 5 11 7-11 7Z" />,
    pause: (
      <>
        <path d="M8 5v14M16 5v14" />
      </>
    ),
    next: (
      <>
        <path d="m5 5 10 7-10 7ZM19 5v14" />
      </>
    ),
    settings: (
      <>
        <path d="m10 3-.7 3-2 .9L4.7 6 3 9l2.2 2v2L3 15l1.7 3 2.6-.9 2 .9.7 3h4l.7-3 2-.9 2.6.9 1.7-3-2.2-2v-2L21 9l-1.7-3-2.6.9-2-.9L14 3Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    chart: (
      <>
        <path d="M4 4v16h16M8 14l4-5 4 3 4-7" />
      </>
    ),
    history: (
      <>
        <path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2" />
      </>
    ),
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3" />
      </>
    ),
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    back: <path d="M19 12H5m5-5-5 5 5 5" />,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    shield: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    book: (
      <>
        <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1v15" />
      </>
    ),
    flag: (
      <>
        <path d="M5 21V3m0 1c5-3 9 4 15 0v10c-6 4-10-3-15 0" />
      </>
    ),
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7h.01" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.chart}
    </svg>
  );
}
function SettingsCategory({
  title,
  invalid = false,
  children,
}: {
  title: "Trade" | "Chart" | "Mode" | "Appearance";
  invalid?: boolean;
  children: ReactNode;
}) {
  // Native details supplies the disclosure keyboard behavior; unmounting the
  // Settings dialog resets every section to collapsed without changing drafts.
  return (
    <details className="settings-category" data-category={title.toLowerCase()}>
      <summary>
        <span>{title}</span>
        {invalid && (
          <span className="settings-category-error">Check settings</span>
        )}
      </summary>
      <div className="settings-category-content">{children}</div>
    </details>
  );
}

function Modal({
  title,
  subtitle,
  children,
  close,
  wide = false,
  fullscreen = false,
  back,
  viewKey,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  fullscreen?: boolean;
  back?: () => void;
  viewKey?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const list = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]',
          ) ?? [],
        ).filter((element) => {
          // A closed details exposes its summary, not the controls inside it.
          for (
            let parent = element.parentElement;
            parent && parent !== ref.current;
            parent = parent.parentElement
          ) {
            if (
              parent.hidden ||
              (parent.tagName === "DETAILS" &&
                !parent.hasAttribute("open") &&
                element !== parent.firstElementChild)
            )
              return false;
          }
          return !element.hidden && element.getAttribute("tabindex") !== "-1";
        });
        if (!list.length) return;
        const first = list[0],
          last = list[list.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    if (!fullscreen) return;
    // The journal list and game summary share a window. Start each view at
    // the top, and restore focus inside the modal when Back disappears.
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    ref.current?.focus();
  }, [fullscreen, viewKey]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={`modal${wide ? " wide" : ""}${fullscreen ? " statistics-modal" : ""}`}
      >
        <div className="modal-heading">
          {back && (
            <button className="secondary-button statistics-back" onClick={back}>
              <Icon name="back" size={16} /> Back
            </button>
          )}
          <div className={fullscreen ? "statistics-heading-text" : undefined}>
            <h2 id="modal-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </div>
        {fullscreen ? (
          <div
            className="statistics-scroll"
            ref={scrollRef}
            tabIndex={0}
            role="region"
            aria-label="Statistics content"
          >
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
export default function TradingGame() {
  const [game, setGame] = useState<Game | null>(null);
  const gameRef = useRef<Game | null>(null);
  const [settings, setSettings] = useState<Settings>(defaults);
  const settingsRef = useRef(settings);
  const fillSound = useRef<ReturnType<typeof createFillSound> | null>(null);
  settingsRef.current = settings;
  const [candles, setCandles] = useState<Candle[]>([]);
  const candlesRef = useRef<Candle[]>([]);
  const activeId = useRef<string | null>(null);
  const drawingsRef = useRef<DrawingHistory>(emptyDrawings);
  const [restored, setRestored] = useState(false);
  const [saveWarning, setSaveWarning] = useState("");
  const [session, setSession] = useState<MarketSession | null>(null);
  const sessionRef = useRef<MarketSession | null>(null);
  const buffer = useRef<Candle[]>([]);
  const chartFillStart = useRef(0);
  const chartTradeStart = useRef(0);
  const [chartRevision, setChartRevision] = useState(0);
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const registerCapture = useCallback((fn: (() => Promise<Blob>) | null) => {
    capture.current = fn;
  }, []);
  const capturing = useRef(false);
  const [captureJob, setCaptureJob] = useState<{
    ids: string[];
    resolve: () => void;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadMessage, setLoadMessage] = useState("Finding your first chart…");
  const locked = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [chartExpanded, setChartExpanded] = useState(false);
  const touchLayout = useTouchLayout();
  const [activityVisible, setActivityVisible] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [ticket, setTicket] = useState(false);
  const [draftVisible, setDraftVisible] = useState(hiddenDraftProtection);
  const [side, setSide] = useState<Side>("long");
  const [orderType, setOrderType] = useState<OrderType>(DEFAULT_ORDER_TYPE);
  const [entry, setEntry] = useState("100");
  const [limitPrice, setLimitPrice] = useState("100.0001");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [leverage, setLeverage] = useState(10);
  const [marginPercent, setMarginPercent] = useState(String(settings.risk));
  const [positionSL, setPositionSL] = useState("");
  const [positionTP, setPositionTP] = useState("");
  const [seedInput, setSeedInput] = useState("");
  const [pendingSeed, setPendingSeed] = useState<{ value: string; decoded: ChallengeSeed } | null>(null);
  const [modal, setModal] = useState<
    | "settings"
    | "history"
    | "rules"
    | "chart-help"
    | "restart"
    | "seed-confirm"
    | "give-up"
    | "clear-history"
    | null
  >(null);
  const [saved, setSaved] = useState<Summary[]>([]);
  const [historyMode, setHistoryMode] = useState<GameMode>("classic");
  const [clearing, setClearing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [selected, setSelected] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState<Settings>(defaults);
  const [draftStartingBalance, setDraftStartingBalance] = useState(
    String(INITIAL_BALANCE),
  );
  const [draftTradeLimit, setDraftTradeLimit] = useState(
    String(defaults.tradeLimit),
  );
  const [draftDD, setDraftDD] = useState(
    String(DEFAULT_CHALLENGE.maxDrawdownPercent),
  );
  const [draftTarget, setDraftTarget] = useState(
    String(DEFAULT_CHALLENGE.targetProfitPercent),
  );
  const challengeDraft = {
    startingBalance: Number(draftStartingBalance),
    maxDrawdownPercent: Number(draftDD),
    targetProfitPercent: Number(draftTarget),
  };
  const draftChallengeValid = validChallenge(challengeDraft);
  const draftBalanceValid = validStartingBalance(
    challengeDraft.startingBalance,
  );
  const draftTradeLimitValid = validTradeLimit(Number(draftTradeLimit));
  const draftAssetsValid = validMarketSelection(draft.enabledMarkets);
  const draftRiskValid =
    Number.isFinite(draft.risk) && draft.risk > 0 && draft.risk <= 100;
  const draftSettingsValid =
    draftBalanceValid &&
    draftTradeLimitValid &&
    draftChallengeValid &&
    draftAssetsValid &&
    draftRiskValid;
  const summarySaved = useRef(false);
  const hold = useRef<ReturnType<typeof createReplayTimer> | null>(null);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const checkpoint = useCallback(() => {
    const g = gameRef.current;
    const s = sessionRef.current;
    if (!activeId.current || !g || !s || summarySaved.current) return;
    try {
      const { candles: initial, ...source } = s;
      saveActiveGame({
        id: activeId.current,
        game: g,
        session: source,
        anchor: initial.length,
        candles: candlesRef.current,
        chartFillStart: chartFillStart.current,
        chartTradeStart: chartTradeStart.current,
        drawings: drawingsRef.current,
      });
      setSaveWarning("");
    } catch {
      setSaveWarning(
        "Auto-save could not update. Reloading may recover an older game. Free browser storage to continue saving.",
      );
    }
  }, []);
  const updateDrawings = useCallback(
    (history: DrawingHistory) => {
      if (history === drawingsRef.current) return;
      drawingsRef.current = history;
      checkpoint();
    },
    [checkpoint],
  );
  const saveJournalSummary = (summary: Summary) => {
    const previous = loadSummaries();
    const all = saveSummary(summary);
    const retained = new Set(all.map((s) => s.id));
    void removeTradeScreenshots(
      previous
        .filter((s) => !retained.has(s.id))
        .flatMap((s) =>
          s.trades.flatMap((t) => (t.screenshotId ? [t.screenshotId] : [])),
        ),
    );
    return all;
  };
  const withScreenshotIds = (g: Game, previousCount: number): Game => ({
    ...g,
    trades: g.trades.map((t, i) =>
      i >= previousCount && !t.screenshotId
        ? { ...t, screenshotId: screenshotId() }
        : t,
    ),
  });
  const commit = useCallback(
    (g: Game): Promise<void> => {
      const previousCount = gameRef.current?.trades.length ?? 0;
      if (g.trades.length > previousCount)
        g = withScreenshotIds(g, previousCount);
      const ids = g.trades
        .slice(previousCount)
        .flatMap((t) => (t.screenshotId ? [t.screenshotId] : []));
      const filled = hasNewFills(gameRef.current, g);
      gameRef.current = g;
      // Persist the engine and the matching revealed chart synchronously, before
      // the UI permits another action or a page refresh can interrupt capture.
      checkpoint();
      setGame(g);
      if (filled && settingsRef.current.fillSound) fillSound.current?.play();
      if (g.notice) setToast(g.notice);
      if (g.status !== "active") {
        setPlaying(false);
        hold.current?.stop();
        hold.current = null;
        setTicket(false);
      }
      if (!ids.length) return Promise.resolve();
      // Freeze the replay at the exit candle until the complete chart image is read.
      capturing.current = true;
      setPlaying(false);
      hold.current?.stop();
      hold.current = null;
      setActivityVisible(false);
      setTicket(false);
      return new Promise<void>((resolve) => setCaptureJob({ ids, resolve }));
    },
    [checkpoint],
  );
  useEffect(() => {
    if (!captureJob) return;
    let live = true;
    const frame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const task = async () => {
      try {
        if (!capture.current || typeof requestAnimationFrame === "undefined")
          throw new Error("Chart unavailable");
        // Chart data effects and overlay position updates must settle first.
        await frame();
        await frame();
        if (!live) return;
        if (!capture.current) throw new Error("Chart unavailable");
        const image = await capture.current();
        const persisted = await Promise.all(
          captureJob.ids.map((id) => saveTradeScreenshot(id, image)),
        );
        if (live && persisted.some((ok) => !ok))
          setToast(
            "Chart captured in memory only. Export the journal before reloading.",
          );
      } catch {
        if (live)
          setToast(
            "Could not capture this exit chart. The trade record is saved without an image.",
          );
      } finally {
        if (live) {
          capturing.current = false;
          setCaptureJob(null);
          captureJob.resolve();
        }
      }
    };
    void task();
    return () => {
      live = false;
    };
  }, [captureJob]);
  useEffect(() => {
    setSettings(loadSettings());
    const summaries = loadSummaries();
    setSaved(summaries);
    try {
      const recovery = loadActiveGame();
      if (!recovery) return;
      // A completed or restarted game may have been archived immediately
      // before a reload. Its stable ID prevents recovering it as a new game.
      if (summaries.some((summary) => summary.id === recovery.id)) {
        clearActiveGame();
        return;
      }
      const recoveredSession: MarketSession = {
        ...recovery.session,
        candles: recovery.candles.slice(0, recovery.anchor),
      };
      const restoredGame = recovery.game.challenge && !recovery.game.seed
        ? attachChallengeSeed(recovery.game, pinChartEnd(recoveredSession))
        : recovery.game;
      if (restoredGame.seed && recoveredSession.endTime === undefined)
        recoveredSession.endTime = pinChartEnd(recoveredSession).endTime;
      activeId.current = recovery.id;
      gameRef.current = restoredGame;
      sessionRef.current = recoveredSession;
      candlesRef.current = recovery.candles;
      drawingsRef.current = recovery.drawings;
      chartFillStart.current = recovery.chartFillStart;
      chartTradeStart.current = recovery.chartTradeStart;
      buffer.current = [];
      summarySaved.current = false;
      setGame(restoredGame);
      setSession(recoveredSession);
      setCandles(recovery.candles);
      setPlaying(false);
      setTicket(false);
      setToast(
        recovery.game.status === "finished"
          ? "Recovering completed game record."
          : "Unfinished game restored. Replay is paused.",
      );
    } catch {
      setSaveWarning(
        "Could not recover the saved game. Starting a new game will replace the recovery copy if storage is available.",
      );
    } finally {
      setRestored(true);
    }
  }, []);
  useEffect(() => {
    if (!settings.fillSound) return;
    const player = createFillSound();
    fillSound.current = player;
    const unlock = () => player.unlock();
    const events = ["pointerdown", "pointerup", "click", "keydown"] as const;
    for (const event of events) window.addEventListener(event, unlock, true);
    return () => {
      for (const event of events)
        window.removeEventListener(event, unlock, true);
      fillSound.current = null;
      player.dispose();
    };
  }, [settings.fillSound]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${16 * DISPLAY_SIZES[settings.displaySize]}px`;
  }, [settings.displaySize]);
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", CHART_THEMES[settings.theme].background);
  }, [settings.theme]);
  useEffect(() => {
    if (!chartExpanded) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented)
        setChartExpanded(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [chartExpanded]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    setPositionSL(
      game?.position?.sl != null ? String(+game.position.sl.toFixed(6)) : "",
    );
  }, [game?.position?.sl]);
  useEffect(() => {
    setPositionTP(
      game?.position?.tp ? String(+game.position.tp.toFixed(6)) : "",
    );
  }, [game?.position?.tp]);
  useEffect(() => {
    if (game?.status === "finished" && !summarySaved.current && !captureJob) {
      summarySaved.current = true;
      const summary = summarize(game, activeId.current ?? undefined);
      setSelected(summary);
      setHistoryMode(modeOf(summary));
      setModal("history");
      try {
        setSaved(saveJournalSummary(summary));
        // Archive first; only then remove the temporary checkpoint. A stale
        // copy left by a failed removal is ignored by its archived ID.
        try {
          clearActiveGame();
          setSaveWarning("");
        } catch {
          setSaveWarning(
            "Game archived, but the temporary recovery copy could not be removed.",
          );
        }
      } catch {
        setToast(
          "Game completed, but the journal could not be saved. If auto-save succeeded, reload to recover the completed record.",
        );
        setSaved((previous) => retainSummaries([summary, ...previous]));
      }
    }
  }, [game, captureJob]);
  useEffect(() => {
    if (modal) {
      setPlaying(false);
      hold.current?.stop();
      hold.current = null;
    }
  }, [modal]);
  const loadChart = async (mode: "new" | "refresh" | "restart", shared?: { value: string; decoded: ChallengeSeed }) => {
    if (!restored || locked.current || capturing.current) return;
    if (mode === "refresh" && !canRefreshChart(gameRef.current)) return;
    locked.current = true;
    setLoading(true);
    setPlaying(false);
    hold.current?.stop();
    hold.current = null;
    setError("");
    try {
      const currentSettings = settingsRef.current;
      const isChallenge = mode === "refresh" ? !!gameRef.current?.challenge : modeOf(currentSettings) === "challenge";
      let s = shared
        ? await restoreSeedSession(shared.decoded, setLoadMessage)
        : await randomSession(
            currentSettings.interval,
            setLoadMessage,
            undefined,
            currentSettings.enabledMarkets,
          );
      if (shared) verifySeedCandles(shared.decoded, s);
      if (isChallenge) s = pinChartEnd(s);
      const last = s.candles[s.candles.length - 1];
      const source = {
        factor: s.factor,
        interval: s.interval,
        symbol: s.symbol ?? "BTCUSDT",
      };
      let g: Game;
      if (mode === "refresh" && gameRef.current) {
        g = refreshChart(gameRef.current, last.close, last.time, source);
      } else {
        if (mode === "restart" && gameRef.current && !summarySaved.current) {
          const ended = withScreenshotIds(
            finishGame(gameRef.current),
            gameRef.current.trades.length,
          );
          const archive = {
            ...summarize(ended, activeId.current ?? undefined),
            restarted: true,
          };
          let all: Summary[];
          try {
            all = saveJournalSummary(archive);
          } catch {
            throw new Error(
              "Could not save the trade record. Restart canceled; free browser storage and try again.",
            );
          }
          summarySaved.current = true;
          setSaved(all);
          // Finish and capture on the old chart before replacing it.
          await commit(ended);
        }
        g = createGame(
          last.close,
          last.time,
          shared?.decoded.challenge.startingBalance ?? currentSettings.startingBalance,
          source,
          shared?.decoded.challenge ?? (modeOf(currentSettings) === "challenge"
            ? challengeConfigOf(currentSettings)
            : undefined),
          currentSettings.tradeLimit,
        );
        activeId.current = activeGameId();
        summarySaved.current = false;
      }
      g = attachChallengeSeed(g, s, shared?.value);
      if (mode !== "refresh") setSeedInput("");
      sessionRef.current = s;
      candlesRef.current = s.candles;
      drawingsRef.current = emptyDrawings;
      setSession(s);
      buffer.current = [];
      chartFillStart.current = g.fills.length;
      chartTradeStart.current = g.trades.length;
      setChartRevision((v) => v + 1);
      setCandles(s.candles);
      void commit(g);
      setTicket(false);
      setOrderType(DEFAULT_ORDER_TYPE);
      setEntry("100");
      setSl("");
      setTp("");
      setSide("long");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load market data.");
    } finally {
      locked.current = false;
      setLoading(false);
    }
  };
  const startNewGame = () => {
    if (modeOf(settingsRef.current) !== "challenge" || !seedInput.trim()) {
      void loadChart("new");
      return;
    }
    try {
      const value = seedInput.trim();
      const decoded = decodeChallengeSeed(value);
      setError("");
      setPendingSeed({ value, decoded });
      setModal("seed-confirm");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid Challenge seed.");
    }
  };
  const seedField = (disabled: boolean, describedBy?: string) => (
    <input className="challenge-seed-input" aria-label="Challenge seed"
      aria-describedby={describedBy} placeholder="Seed (optional)" value={seedInput} maxLength={MAX_SEED_LENGTH}
      autoComplete="off" spellCheck={false} disabled={disabled}
      onInput={(e) => setSeedInput(e.currentTarget.value)} />
  );
  const step = useCallback(async () => {
    if (
      locked.current ||
      capturing.current ||
      gameRef.current?.status !== "active" ||
      !sessionRef.current
    )
      return;
    locked.current = true;
    try {
      if (!buffer.current.length) {
        setLoading(true);
        setLoadMessage("Loading next candles…");
        buffer.current = await futureCandles(
          sessionRef.current,
          gameRef.current.time,
        );
        if (!buffer.current.length) {
          const next = finishChart(gameRef.current);
          commit(next);
          setPlaying(false);
          setTicket(false);
          if (next.status !== "finished")
            setToast(
              sessionRef.current.source === "local"
                ? "End of downloaded history reached. Refresh the chart to continue."
                : "Latest closed candle reached. Refresh the chart to continue.",
            );
          return;
        }
      }
      const candle = buffer.current.shift()!;
      let next = advance(gameRef.current!, candle);
      const duration = seconds(sessionRef.current.interval);
      const end =
        sessionRef.current.endTime ??
        Math.floor(Date.now() / (duration * 1000)) * duration - duration;
      if (next.status === "active" && candle.time >= end) {
        next = finishChart(next);
        setToast(
          sessionRef.current.source === "local"
            ? "End of downloaded history reached. Refresh the chart to continue."
            : "Latest closed candle reached. Refresh the chart to continue.",
        );
      }
      // Commit the candle before the matching engine snapshot, without saving
      // any buffered, unrevealed market data.
      candlesRef.current = [...candlesRef.current, candle];
      setCandles(candlesRef.current);
      commit(next);
      if (next.status !== "active") {
        setPlaying(false);
        setTicket(false);
      }
    } catch (e) {
      setPlaying(false);
      setError(e instanceof Error ? e.message : "Could not advance replay.");
    } finally {
      locked.current = false;
      setLoading(false);
    }
  }, [commit]);
  const stepRef = useRef(step);
  stepRef.current = step;
  const stopHold = useCallback(() => {
    hold.current?.stop();
    hold.current = null;
  }, []);
  const beginHold = useCallback(() => {
    if (hold.current?.running) return;
    setPlaying(false);
    hold.current = createReplayTimer(
      () => void stepRef.current(),
      speedRef.current,
    );
    hold.current.start(true);
  }, []);
  useEffect(() => {
    if (!playing || game?.status !== "active") return;
    const timer = createReplayTimer(() => void stepRef.current(), speed);
    timer.start();
    return timer.stop;
  }, [playing, speed, game?.status]);
  useEffect(() => {
    hold.current?.setSpeed(speed);
  }, [speed]);
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (
        modal ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(
            e.target.tagName,
          ) ||
            e.target.isContentEditable))
      )
        return;
      if (capturing.current || gameRef.current?.status !== "active") return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          stopHold();
          setPlaying((p) => !p);
        }
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (!e.repeat) beginHold();
      }
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") stopHold();
    };
    const blur = () => {
      stopHold();
      setPlaying(false);
    };
    const visibility = () => {
      if (document.hidden) blur();
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("pointerup", stopHold);
    window.addEventListener("pointercancel", stopHold);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopHold();
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("pointerup", stopHold);
      window.removeEventListener("pointercancel", stopHold);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [beginHold, stopHold, modal]);
  const safe = (action: (g: Game) => Game) => {
    if (locked.current || capturing.current) return;
    try {
      if (gameRef.current) {
        commit(action(gameRef.current));
        setError("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed.");
    }
  };
  const changeSide = (s: Side) => {
    setDraftVisible(hiddenDraftProtection);
    setSide(s);
    if (orderType === "stop-limit")
      setLimitPrice((+entry + (s === "long" ? 0.0001 : -0.0001)).toFixed(6));
    setSl("");
    setTp("");
  };
  const cancelTicket = () => {
    setDraftVisible(hiddenDraftProtection);
    setTicket(false);
    setSide("long");
    setOrderType(DEFAULT_ORDER_TYPE);
    setLeverage(10);
    const current = gameRef.current?.last ?? 100;
    setEntry(String(current));
    setLimitPrice((current + 0.0001).toFixed(6));
    setSl("");
    setTp("");
    setError("");
  };
  const onCancelLine = (id: string) => {
    if (
      locked.current ||
      capturing.current ||
      gameRef.current?.status !== "active"
    )
      return;
    if (id === "draft-entry") {
      cancelTicket();
      return;
    }
    if (id === "position-entry") {
      safe((g) => closePosition(g));
    } else if (id.startsWith("order-")) {
      const orderId = Number(id.split("-")[1]);
      safe((g) => cancelOrder(g, orderId));
    } else if (id === "position-sl" || id === "position-tp") {
      safe((g) =>
        modifyProtection(
          g,
          id === "position-sl" ? null : g.position!.sl,
          id === "position-tp" ? null : g.position!.tp,
        ),
      );
    }
  };
  const addPositionProtection = (kind: "sl" | "tp") => {
    if (
      locked.current ||
      capturing.current ||
      gameRef.current?.status !== "active"
    )
      return;
    document
      .querySelector<HTMLInputElement>(
        `.position-protection input[aria-label="Position ${kind.toUpperCase()}"]`,
      )
      ?.focus();
  };
  const beginPositionProtection = (kind: DraftProtectionKind) => {
    const current = gameRef.current;
    if (
      locked.current ||
      capturing.current ||
      current?.status !== "active" ||
      !current.position ||
      current.position[kind] !== null
    )
      return null;
    const original = kind === "sl" ? positionSL : positionTP;
    const setPrice = kind === "sl" ? setPositionSL : setPositionTP;
    return () => setPrice(original);
  };
  const startTicket = () => {
    setMarginPercent(String(settings.risk));
    setTicket(true);
    changeType(orderType);
  };
  const prepareChartOrder = (
    direction: Side,
    type: ChartOrderType,
    clicked: number,
  ) => {
    if (
      locked.current ||
      capturing.current ||
      gameRef.current?.status !== "active"
    )
      return;
    const draft = orderDraft(direction, type, clicked);
    setMarginPercent(String(settings.risk));
    setDraftVisible(hiddenDraftProtection);
    setPlaying(false);
    stopHold();
    setError("");
    setTicket(true);
    setSide(direction);
    setOrderType(type);
    setEntry(String(draft.entry));
    setSl("");
    setTp("");
    if (draft.limit !== undefined) setLimitPrice(String(draft.limit));
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>(".order-panel input:not(:disabled)")
        ?.focus(),
    );
  };
  const updateEntry = (value: string) => {
    if (orderType === "stop-limit" && +value > 0 && +entry > 0)
      setLimitPrice((current) =>
        String(+(+current + +value - +entry).toFixed(6)),
      );
    setEntry(value);
  };
  const changeType = (type: OrderType) => {
    setDraftVisible(hiddenDraftProtection);
    setOrderType(type);
    const p = gameRef.current?.last ?? 100;
    const e =
      p *
      (type === "market"
        ? 1
        : type === "limit"
          ? side === "long"
            ? 0.999
            : 1.001
          : side === "long"
            ? 1.001
            : 0.999);
    setEntry(e.toFixed(4));
    setLimitPrice((e + (side === "long" ? 0.0001 : -0.0001)).toFixed(6));
    setSl("");
    setTp("");
  };
  const placeOrder = () => {
    if (
      locked.current ||
      capturing.current ||
      !ticket ||
      gameRef.current?.status !== "active"
    )
      return;
    try {
      if (!gameRef.current) return;
      const next = submitOrder(gameRef.current, {
        side,
        type: orderType,
        entry: +entry,
        limit: orderType === "stop-limit" ? +limitPrice : undefined,
        sl: sl.trim() ? +sl : null,
        tp: tp.trim() ? +tp : null,
        marginPercent: +marginPercent,
        leverage,
        risk: settings.risk,
      });
      commit(next);
      cancelTicket();
      setError("");
      setToast(
        orderType === "market"
          ? "Market order filled."
          : `${orderTypeLabel(orderType)} order placed.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Order rejected.");
    }
  };
  const commitDraftProtection = (kind: DraftProtectionKind, value: string) => {
    (kind === "sl" ? setSl : setTp)(value);
    const visible = { ...draftVisible, [kind]: true };
    setDraftVisible(visible);
    const current = gameRef.current;
    if (!ticket || !current || current.status !== "active") return;
    const next = reverseDraftOrder({
      side,
      type: orderType,
      entry: orderType === "market" ? current.last : +entry,
      last: current.last,
      sl: +(kind === "sl" ? value : sl),
      tp: (kind === "tp" ? value : tp).trim()
        ? +(kind === "tp" ? value : tp)
        : null,
      visible,
    });
    if (next) {
      // Do not call changeSide/changeType: they reset all the user's prices.
      setSide(next.side);
      setOrderType(next.type);
      setError("");
    }
  };
  const revealDraftProtection = (kind: DraftProtectionKind) => {
    if (
      !ticket ||
      gameRef.current?.status !== "active" ||
      locked.current ||
      capturing.current
    )
      return null;
    const original = kind === "sl" ? sl : tp;
    const wasVisible = draftVisible[kind];
    const setPrice = kind === "sl" ? setSl : setTp;
    setDraftVisible((current) => ({ ...current, [kind]: true }));
    // Escape/pointer cancellation restores both the exact original input and
    // whether the line was visible before launching it from the trigger.
    return () => {
      setPrice(original);
      setDraftVisible((current) => ({ ...current, [kind]: wasVisible }));
    };
  };
  const onLinePreview = (id: string, p: number) => {
    if (id === "draft-entry") updateEntry(String(p));
    else if (id === "draft-sl") setSl(String(p));
    else if (id === "draft-tp") setTp(String(p));
    else if (id === "position-sl") setPositionSL(String(p));
    else if (id === "position-tp") setPositionTP(String(p));
  };
  const onLine = (id: string, p: number) => {
    if (capturing.current || locked.current) return;
    if (id.startsWith("draft-")) {
      if (id === "draft-sl" || id === "draft-tp")
        commitDraftProtection(id === "draft-sl" ? "sl" : "tp", String(p));
      else onLinePreview(id, p);
      return;
    }
    const current = gameRef.current;
    if (!current?.position) return;
    try {
      commit(
        modifyProtection(
          current,
          id === "position-sl" ? p : current.position.sl,
          id === "position-tp" ? p : current.position.tp,
        ),
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update protection.");
    } finally {
      // Invalid drops restore both the line and its input; previews never mutate the engine.
      const position = gameRef.current?.position;
      setPositionSL(
        position?.sl != null ? String(+position.sl.toFixed(6)) : "",
      );
      setPositionTP(position?.tp ? String(+position.tp.toFixed(6)) : "");
    }
  };
  const startingBalance = game
    ? startingBalanceOf(game)
    : settings.startingBalance;
  const balance = game?.balance ?? startingBalance;
  const plannedEntry =
    orderType === "market"
      ? slip(game?.last ?? 100, side)
      : orderType === "stop-limit"
        ? +limitPrice
        : +entry;
  const stopLoss = sl.trim() ? +sl : null;
  const riskAmount = (balance * settings.risk) / 100;
  const marginNotional = marginOrderNotional(balance, +marginPercent, leverage);
  const qty =
    stopLoss === null || hasValidDraftStopLoss(side, plannedEntry, stopLoss)
      ? orderQuantity(plannedEntry, stopLoss, riskAmount, marginNotional)
      : 0;
  const validDraftProtection =
    qty > 0 &&
    canSubmitDraftProtection(
      side,
      plannedEntry,
      stopLoss,
      tp.trim() ? +tp : null,
    );
  const orderCosts = estimateOrderCosts(
    side,
    orderType,
    plannedEntry,
    +sl,
    qty,
  );
  const lines = useMemo<ChartLine[]>(() => {
    const palette = CHART_THEMES[settings.theme];
    const result = workingChartLines(game, palette);
    if (ticket && game?.status === "active") {
      result.push(
        ...draftChartLines(
          {
            side,
            type: orderType,
            entry: orderType === "market" ? game.last : +entry,
            plannedEntry,
            stopLoss,
            takeProfit: tp.trim() ? +tp : null,
            riskAmount,
            marginNotional,
            visible: draftVisible,
          },
          palette,
        ),
      );
    }
    return result;
  }, [
    settings.theme,
    game,
    game?.last,
    game?.status,
    ticket,
    side,
    orderType,
    entry,
    sl,
    tp,
    plannedEntry,
    riskAmount,
    marginNotional,
    stopLoss,
    draftVisible,
  ]);
  const draftRatio = lines.find(
    (line) => line.id === "draft-entry",
  )?.plannedRatio;
  const upnl = game ? unrealized(game) : 0;
  const closed = game?.trades ?? [];
  const wins = closed.filter((t) => t.net > 0).length;
  const last = candles[candles.length - 1];
  const active = game?.status === "active";
  const gameActionsDisabled = !game || loading || !!captureJob || discarding;
  const refreshEnabled = canRefreshChart(game) && !loading && !captureJob;
  const revealSymbol = !!game && game.status !== "active";
  const marketSymbol = session?.symbol ?? "BTCUSDT";
  const openSettings = () => {
    setDraft(settings);
    setDraftStartingBalance(String(settings.startingBalance));
    const challenge = settings.challenge;
    setDraftTradeLimit(String(settings.tradeLimit));
    setDraftDD(String(challenge.maxDrawdownPercent));
    setDraftTarget(String(challenge.targetProfitPercent));
    setModal("settings");
  };
  const selectNextMode = (mode: GameMode) => {
    if (mode !== "challenge") setSeedInput("");
    const updated = { ...settings, mode };
    setSettings(updated);
    try {
      saveSettings(updated);
    } catch {
      setToast("Mode changed for this session only.");
    }
  };
  const historyRecords = saved.filter((s) => modeOf(s) === historyMode);
  const stats = challengeStats(historyRecords);
  const giveUpGame = async () => {
    const current = gameRef.current;
    if (
      !current ||
      current.status === "finished" ||
      locked.current ||
      capturing.current
    )
      return;
    locked.current = true;
    setDiscarding(true);
    setPlaying(false);
    stopHold();
    try {
      // Remove the recovery copy before any asynchronous image deletion so
      // a reload cannot resurrect a game the user explicitly discarded.
      try {
        clearActiveGame();
        activeId.current = null;
        setSaveWarning("");
      } catch {
        const warning =
          "Could not remove the recovery copy. Free browser storage, then try Give up again.";
        setSaveWarning(warning);
        setToast(warning);
        setModal(null);
        return;
      }
      // Only delete screenshots belonging to this unarchived game.
      const removed = await removeTradeScreenshots(
        current.trades.flatMap((t) => (t.screenshotId ? [t.screenshotId] : [])),
      );
      // Do not finish or summarize: abandoning is not a recorded game outcome.
      gameRef.current = null;
      sessionRef.current = null;
      candlesRef.current = [];
      activeId.current = null;
      drawingsRef.current = emptyDrawings;
      buffer.current = [];
      chartFillStart.current = 0;
      chartTradeStart.current = 0;
      summarySaved.current = false;
      setGame(null);
      setSeedInput("");
      setSession(null);
      setCandles([]);
      setTicket(false);
      setActivityVisible(false);
      setChartExpanded(false);
      setSelected(null);
      setError("");
      setModal(null);
      setToast(
        removed
          ? "Game discarded."
          : "Game discarded, but browser storage could not remove some screenshots.",
      );
    } finally {
      locked.current = false;
      setDiscarding(false);
    }
  };
  const clearHistory = async () => {
    if (locked.current || capturing.current || clearing) return;
    locked.current = true;
    setClearing(true);
    try {
      clearSummaries();
      setSaved([]);
      setSelected(null);
      const current = gameRef.current;
      const keep =
        current && current.status !== "finished"
          ? current.trades.flatMap((t) =>
              t.screenshotId ? [t.screenshotId] : [],
            )
          : [];
      const removed = await clearHistoricalTradeScreenshots(keep);
      setToast(
        removed
          ? "All statistics cleared."
          : "Statistics cleared, but screenshot storage could not be cleared. Try Clear Statistics again.",
      );
      setModal("history");
    } catch {
      setToast(
        "Could not clear statistics. Check browser storage and try again.",
      );
    } finally {
      locked.current = false;
      setClearing(false);
    }
  };
  return (
    <main className={`app-shell ${game ? "has-session" : ""}`}>
      <header className="topbar">
        <a href="/" className="brand" aria-label="Price Action home">
          <span className="brand-symbol">
            <Icon name="chart" size={22} />
          </span>
          <span>
            price<span className="brand-light">action</span>
          </span>
        </a>
        <div className="header-actions">
          <a className="text-button" href="/ai.html" aria-label="AI Games">AI Games</a>
          <button className="text-button" onClick={() => setModal("rules")}>
            <Icon name="book" />
            <span>How to play</span>
          </button>
          <button
            className="history-button"
            disabled={!!captureJob || loading}
            onClick={() => {
              setSelected(null);
              setHistoryMode(game ? modeOf(game) : modeOf(settings));
              setModal("history");
            }}
          >
            <Icon name="history" />
            <span>Statistics</span>
            {saved.length > 0 && <b>{saved.length}</b>}
          </button>
          <button
            className="icon-button"
            onClick={openSettings}
            aria-label="Settings"
          >
            <Icon name="settings" />
          </button>
          <button
            className="theme-switch icon-button"
            aria-label={`Switch to ${settings.theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${settings.theme === "dark" ? "light" : "dark"} mode`}
            onClick={() => {
              const updated = {
                ...settings,
                theme: (settings.theme === "dark" ? "light" : "dark") as Theme,
              };
              setSettings(updated);
              try {
                saveSettings(updated);
              } catch {
                setToast("Theme changed, but browser storage is unavailable.");
              }
            }}
          >
            <Icon name={settings.theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>
      </header>
      {saveWarning && (
        <div className="error-banner autosave-warning" role="alert">
          <Icon name="info" />
          <span>{saveWarning}</span>
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert">
          <Icon name="info" />
          <span>{error}</span>
          <button
            className="icon-button"
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      <div className={`workspace ${chartExpanded ? "is-wide" : ""}`}>
        <ResizableChartPanels
          expanded={false}
          touchLayout={touchLayout}
          activityVisible={activityVisible}
        >
          <section
            className={`chart-panel panel${captureJob ? " capturing-chart" : ""}`}
          >
            <div className="chart-heading">
              <div className="instrument">
                <span
                  className={`bitcoin ${!revealSymbol ? "hidden-symbol" : ""}`}
                >
                  {!revealSymbol ? (
                    <Icon name="shield" size={20} />
                  ) : marketSymbol === "ETHUSDT" ? (
                    "Ξ"
                  ) : marketSymbol === "BTCUSDT" ? (
                    "₿"
                  ) : (
                    <Icon name="chart" size={20} />
                  )}
                </span>
                <div>
                  <strong>
                    {!revealSymbol ? (
                      <>Hidden market</>
                    ) : (
                      <>
                        {marketSymbol.replace(/USDT$/, "")} <span>/ USDT</span>
                      </>
                    )}
                  </strong>
                  <small>PERPETUAL · HISTORICAL REPLAY</small>
                </div>
                <button
                  className="blind-badge icon-button"
                  aria-label="About blind mode"
                  onClick={(event) => event.currentTarget.focus()}
                  aria-describedby="blind-mode-help"
                >
                  <Icon name="help" size={18} />
                  <span className="tooltip" id="blind-mode-help" role="tooltip">
                    {revealSymbol
                      ? "Chart complete. Real prices and UTC dates are now visible."
                      : "Prices are normalized to 100 and dates are hidden during play. Real prices and UTC dates are revealed when replay ends."}
                  </span>
                </button>
                <span className="interval-badge">
                  {session?.interval ?? settings.interval}
                </span>
              </div>
              <div className="chart-heading-actions">
                <button
                  className="chart-width-button"
                  aria-label={
                    chartExpanded ? "Restore layout" : "Expand chart width"
                  }
                  title={
                    chartExpanded ? "Restore layout" : "Expand chart width"
                  }
                  aria-pressed={chartExpanded}
                  onClick={() => setChartExpanded((v) => !v)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    <path
                      d={
                        chartExpanded
                          ? "M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6"
                          : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"
                      }
                    />
                  </svg>
                </button>
              </div>
            </div>
            <div className="ohlc-bar">
              {last ? (
                <>
                  <span>
                    O{" "}
                    <b>
                      {chartPrice(
                        last.open,
                        revealSymbol ? session?.factor : null,
                      )}
                    </b>
                  </span>
                  <span>
                    H{" "}
                    <b>
                      {chartPrice(
                        last.high,
                        revealSymbol ? session?.factor : null,
                      )}
                    </b>
                  </span>
                  <span>
                    L{" "}
                    <b>
                      {chartPrice(
                        last.low,
                        revealSymbol ? session?.factor : null,
                      )}
                    </b>
                  </span>
                  <span>
                    C{" "}
                    <b className={tone(last.close - last.open)}>
                      {chartPrice(
                        last.close,
                        revealSymbol ? session?.factor : null,
                      )}
                    </b>
                  </span>
                  <span className="bar-count">
                    {game?.bars ?? 0} candles revealed
                  </span>
                </>
              ) : (
                <>
                  <span>Awaiting chart</span>
                  <span>Free historical market data</span>
                  <span className="bar-count">No future data shown</span>
                </>
              )}
            </div>
            {candles.length ? (
              <PriceChart
                key={chartRevision}
                candles={candles}
                onCaptureReady={registerCapture}
                initialDrawings={drawingsRef.current}
                onDrawingsChange={updateDrawings}
                revealFactor={revealSymbol ? session?.factor : null}
                lines={lines}
                fills={
                  game?.fills
                    .slice(chartFillStart.current)
                    .filter(
                      (f) =>
                        f.time >= candles[0].time &&
                        f.time <= (last?.time ?? 0),
                    ) ?? []
                }
                anchor={session?.candles.length ?? 0}
                onAddProtection={addPositionProtection}
                onBeginPositionProtection={beginPositionProtection}
                onRevealDraftProtection={revealDraftProtection}
                onCancelLine={onCancelLine}
                onPlaceOrder={placeOrder}
                onLine={onLine}
                onLinePreview={onLinePreview}
                onDragStart={() => {
                  setPlaying(false);
                  stopHold();
                }}
                textScale={DISPLAY_SIZES[settings.displaySize]}
                theme={settings.theme}
                canTrade={active && !gameActionsDisabled}
                onPrepareOrder={prepareChartOrder}
              />
            ) : (
              <div className="empty-chart">
                <StartModePicker
                  settings={settings}
                  onChange={selectNextMode}
                  disabled={loading || !restored}
                />
                <div className={modeOf(settings) === "challenge" ? "seed-start-row" : "seed-controls-none"}>
                {modeOf(settings) === "challenge" && seedField(loading || !restored, "prepare-seed-tip")}
                <button
                  className="primary-button large"
                  disabled={loading || !restored}
                  onClick={startNewGame}
                >
                  {loading ? (
                    <span className="spinner" />
                  ) : (
                    <Icon name="play" />
                  )}{" "}
                  {loading
                    ? loadMessage
                    : !restored
                      ? "Checking for saved game…"
                      : "Start a new game"}
                  {!loading && <Icon name="arrow" />}
                </button>
                </div>
                {modeOf(settings) === "challenge" && (
                  <p className="prepare-seed-tip" id="prepare-seed-tip">
                    Paste a shared seed to play the same chart with the same challenge rules, or leave it empty for a random chart.
                  </p>
                )}
              </div>
            )}
            {loading && candles.length > 0 && (
              <div className="loading-overlay">
                <span className="spinner" /> {loadMessage}
              </div>
            )}
            <div className="replay-toolbar">
              <div className="playback-buttons">
                <button
                  className={`play-button ${playing ? "is-playing" : ""}`}
                  disabled={!active || loading || !!captureJob}
                  onClick={() => {
                    stopHold();
                    setPlaying((p) => !p);
                  }}
                  aria-label={playing ? "Pause replay" : "Play replay"}
                >
                  <Icon name={playing ? "pause" : "play"} />
                  {playing ? "Pause" : "Play"}
                </button>
                <button
                  className="next-button"
                  disabled={!active || loading || !!captureJob}
                  onPointerDown={(e) => {
                    if (e.button === 0) beginHold();
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) void step();
                  }}
                  onPointerLeave={stopHold}
                >
                  <Icon name="next" />
                  <span>Next</span>
                  <kbd>→</kbd>
                </button>
                <select
                  aria-label="Replay speed"
                  value={speed}
                  onChange={(e) => setSpeed(+e.target.value)}
                >
                  {[1, 2, 5, 10, 20].map((s) => (
                    <option key={s} value={s}>
                      {s}× speed
                    </option>
                  ))}
                </select>

                <button
                  className="next-button repick"
                  disabled={!refreshEnabled}
                  title={
                    game?.seeded
                      ? "Refresh is disabled for seeded challenges."
                      : !canRefreshChart(game)
                        ? "Close positions and cancel pending orders to refresh the chart."
                        : "Find another chart without resetting your game"
                  }
                  onClick={() => void loadChart("refresh")}
                >
                  <Icon name="refresh" size={15} />
                  Refresh chart
                </button>
                <button
                  className="icon-button chart-help-button"
                  aria-label="Chart help"
                  title="Chart help"
                  onClick={() => setModal("chart-help")}
                >
                  <Icon name="help" />
                </button>
              </div>
              {captureJob && (
                <span role="status" className="muted">
                  Saving exit chart…
                </span>
              )}
              {touchLayout && (
                <button
                  className="pane-switch"
                  disabled={!!captureJob}
                  aria-label={
                    activityVisible ? "Show chart" : "Show orders and activity"
                  }
                  aria-pressed={activityVisible}
                  onClick={() => {
                    stopHold();
                    setPlaying(false);
                    setChartExpanded(false);
                    setActivityVisible((visible) => !visible);
                  }}
                >
                  <Icon name={activityVisible ? "chart" : "history"} />
                  {activityVisible ? "Chart" : "Orders & activity"}
                </button>
              )}
            </div>
          </section>
          <section className="panel activity-panel">
            <div className="activity-heading">
              <div>
                <h2>Orders & activity</h2>
                <span className="small-badge">
                  {game?.orders.length ?? 0} PENDING
                </span>
              </div>
              <span className="muted">
                {game?.seeded
                  ? "Shared chart · Refresh disabled"
                  : !canRefreshChart(game) && game?.status === "active"
                    ? "Refresh locked while orders or positions are open"
                    : "Your decisions, recorded."}
              </span>
            </div>
            <div className="activity-content">
              {game?.orders.map((o) => (
                <div className="pending-row" key={o.id}>
                  <span className={`position-badge ${o.side}`}>
                    {o.side.toUpperCase()}
                  </span>
                  <strong>
                    {orderTypeLabel(o.type)}
                    {o.type === "stop-limit" && o.triggered
                      ? " · Triggered"
                      : ""}
                  </strong>
                  <span>
                    {o.type === "stop-limit" ? "Trigger" : "Entry"}{" "}
                    <b>{price(o.entry)}</b>
                  </span>
                  {o.type === "stop-limit" && (
                    <span>
                      Limit <b>{price(o.limit!)}</b>
                    </span>
                  )}
                  <span>
                    SL <b>{o.sl === null ? "—" : price(o.sl)}</b>
                  </span>
                  <span>
                    TP <b>{o.tp ? price(o.tp) : "—"}</b>
                  </span>
                  <span>{o.qty.toFixed(3)} units</span>
                  <button
                    className="text-button negative"
                    disabled={loading}
                    onClick={() => safe((g) => cancelOrder(g, o.id))}
                  >
                    Cancel
                  </button>
                </div>
              ))}
              {game?.fills.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Side</th>
                        <th>Price</th>
                        <th>Size (units)</th>
                        <th>Fee (USDT)</th>
                        <th>Sequence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {game.fills
                        .slice(-50)
                        .reverse()
                        .map((f, i) => (
                          <tr key={`${f.time}-${i}`}>
                            <td>{f.action}</td>
                            <td
                              className={
                                f.side === "long" ? "positive" : "negative"
                              }
                            >
                              {f.side === "long" ? "Buy" : "Sell"}
                            </td>
                            <td>{price(f.price)}</td>
                            <td>{f.qty.toFixed(3)}</td>
                            <td className="negative">{money(f.fee)}</td>
                            <td className="muted">#{game.fills.length - i}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                !game?.orders.length && (
                  <div className="activity-empty">
                    <Icon name="history" size={20} />
                    <span>Your orders and fills will appear here.</span>
                  </div>
                )
              )}
            </div>
          </section>
        </ResizableChartPanels>
        <aside className="trading-sidebar" aria-label="Order manager">
          <section className="panel order-panel">
            <div className="panel-title">
              <h2>Order ticket</h2>
              <div className="ticket-title-actions">
                <span className="small-badge">CROSS</span>
                {ticket && active && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Cancel order ticket"
                    title="Cancel order ticket"
                    onClick={cancelTicket}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
            {!ticket || !active ? (
              <div className="ticket-empty">
                <div className="ticket-icon">
                  <Icon name="chart" size={27} />
                </div>
                <h3>
                  {game?.status === "chart-ended"
                    ? "A moment to reflect."
                    : game?.status === "finished"
                      ? "Practice becomes progress."
                      : "Wait for your setup."}
                </h3>
                <p>
                  {game?.status === "chart-ended"
                    ? "This chart has ended. Refresh the chart when you’re ready."
                    : game?.status === "finished"
                      ? "Review your game, then come back with a fresh perspective."
                      : "Read the context, find your entry, and define your risk."}
                  {(!game || active) && (
                    <>
                      {" "}
                      <button
                        className="text-button inline-settings"
                        onClick={openSettings}
                      >
                        Settings
                      </button>
                    </>
                  )}
                </p>
                <button
                  className="finish-button sidebar-action"
                  disabled={!active || gameActionsDisabled}
                  onClick={startTicket}
                >
                  <Icon name="arrow" size={15} /> Start trading
                </button>
              </div>
            ) : (
              <>
                <div
                  className="order-tabs"
                  role="tablist"
                  aria-label="Order type"
                >
                  {ORDER_TYPES.map((t) => (
                    <button
                      key={t}
                      role="tab"
                      aria-selected={orderType === t}
                      className={orderType === t ? "active" : ""}
                      onClick={() => changeType(t)}
                    >
                      {orderTypeLabel(t)}
                    </button>
                  ))}
                </div>
                <div className="side-toggle">
                  <button
                    className={side === "long" ? "selected long" : ""}
                    onClick={() => changeSide("long")}
                  >
                    ↗ Buy / Long
                  </button>
                  <button
                    className={side === "short" ? "selected short" : ""}
                    onClick={() => changeSide("short")}
                  >
                    ↘ Sell / Short
                  </button>
                </div>
                <div className="leverage-row">
                  <span>Leverage</span>
                  <div>
                    {[2, 3, 5, 10].map((n) => (
                      <button
                        key={n}
                        className={leverage === n ? "active" : ""}
                        onClick={() => setLeverage(n)}
                      >
                        {n}×
                      </button>
                    ))}
                  </div>
                </div>
                <PriceInput
                  label={
                    orderType === "stop" || orderType === "stop-limit"
                      ? "Trigger price"
                      : "Entry price"
                  }
                  value={orderType === "market" ? price(game!.last) : entry}
                  set={updateEntry}
                  disabled={orderType === "market"}
                  hint={orderType === "market" ? "Market" : "Normalized"}
                />
                {orderType === "stop-limit" && (
                  <PriceInput
                    label="Limit price"
                    value={limitPrice}
                    set={setLimitPrice}
                    hint="After trigger"
                  />
                )}
                <div className="protection-inputs">
                  <PriceInput
                    label="Stop loss"
                    value={sl}
                    set={(value) => commitDraftProtection("sl", value)}
                    hint="Optional"
                    accent="red"
                  />
                  <PriceInput
                    label="Take profit"
                    value={tp}
                    set={(value) => commitDraftProtection("tp", value)}
                    hint="Optional"
                    accent="green"
                  />
                </div>
                {stopLoss === null && (
                  <PriceInput
                    label="Margin allocation"
                    value={marginPercent}
                    set={setMarginPercent}
                    hint="% of balance"
                  />
                )}
                <div className="risk-box">
                  {stopLoss !== null && (
                    <div>
                      <span>Risk per trade</span>
                      <strong className="negative">
                        {settings.risk}%{" "}
                        <small className="negative">
                          / ${money(riskAmount)}
                        </small>
                      </strong>
                    </div>
                  )}
                  <div>
                    <span>Position size</span>
                    <strong>
                      {qty > 0 && qty < 1e12 ? qty.toFixed(3) : "—"}{" "}
                      <small>units</small>
                    </strong>
                  </div>
                  <div>
                    <span>Est. margin</span>
                    <strong>
                      {qty > 0
                        ? `$${money((qty * plannedEntry) / leverage)}`
                        : "—"}
                    </strong>
                  </div>
                  <div
                    title={
                      stopLoss === null
                        ? "Estimated entry fee only; exit fee depends on the eventual exit price."
                        : "Estimated entry and stop-loss exit fees for this order, assuming no price gap"
                    }
                  >
                    <span>
                      {stopLoss === null ? "Est. entry fee" : "Est. fee"}
                    </span>
                    <strong className="negative">
                      {stopLoss === null && qty > 0
                        ? `$${money(qty * (orderType === "stop" ? slip(plannedEntry, side) : plannedEntry) * FEE)}`
                        : orderCosts
                          ? `$${money(orderCosts.fee)}`
                          : "—"}
                    </strong>
                  </div>
                  <div title="Estimated total loss at the stop, including both fees and modeled slippage; actual fills can differ">
                    <span>Est. loss at SL</span>
                    <strong className="negative">
                      {orderCosts ? `−$${money(orderCosts.loss)}` : "—"}
                    </strong>
                  </div>
                  {draftRatio != null && (
                    <div title="Planned gross reward relative to risk, before fees and exit slippage">
                      <span>Est. TP/SL ratio</span>
                      <strong>{formatRiskMultiple(draftRatio)}</strong>
                    </div>
                  )}
                </div>
                <button
                  className={`finish-button submit-order ${side}`}
                  disabled={
                    !active || gameActionsDisabled || !validDraftProtection
                  }
                  onClick={placeOrder}
                >
                  <Icon name="arrow" size={15} />
                  {orderType === "market" ? "Open" : "Place"} {side}{" "}
                  {orderType !== "market" ? "order" : "position"}
                </button>
                <p className="ticket-footnote">
                  {stopLoss === null
                    ? "No stop loss. Size is based on margin allocation and leverage; loss at SL and R are undefined."
                    : "Size is based on the stop distance and your risk setting. TP and SL are optional."}
                </p>
              </>
            )}
          </section>
          <section className="panel position-panel">
            <div className="panel-title">
              <h2>Open position</h2>
              {game?.position ? (
                <span className={`position-badge ${game.position.side}`}>
                  {game.position.side.toUpperCase()} {game.position.leverage}×
                </span>
              ) : (
                <span className="muted">—</span>
              )}
            </div>
            {game?.position ? (
              <>
                <div className={`position-pnl ${tone(upnl)}`}>
                  {signed(upnl)}
                  <small>Unrealized P&L · USDT</small>
                </div>
                <div className="position-grid">
                  <Detail
                    label="Average entry"
                    value={price(game.position.entry)}
                  />
                  <Detail label="Last price" value={price(game.last)} />
                  <Detail
                    label="Size"
                    value={`${game.position.qty.toFixed(3)} units`}
                  />
                  <Detail
                    label="Liquidation"
                    value={price(liquidationPrice(game) ?? 0)}
                  />
                  <Detail
                    label="Used margin"
                    value={`$${money(margin(game))}`}
                  />
                  <Detail label="Equity" value={`$${money(equity(game))}`} />
                </div>
                <div className="close-fractions">
                  <span>Close</span>
                  {[0.25, 0.5, 0.75, 1].map((f) => (
                    <button
                      key={f}
                      disabled={!active || loading || !!captureJob}
                      onClick={() => safe((g) => closePosition(g, f))}
                    >
                      {f * 100}%
                    </button>
                  ))}
                </div>
                <PositionProtection
                  position={game.position}
                  last={game.last}
                  sl={positionSL}
                  tp={positionTP}
                  disabled={!active || loading || !!captureJob}
                  onSL={setPositionSL}
                  onTP={setPositionTP}
                  onAdd={addPositionProtection}
                  onCancel={(kind) => onCancelLine(`position-${kind}`)}
                  onApply={(nextSL, nextTP) =>
                    safe((g) => modifyProtection(g, nextSL, nextTP))
                  }
                />
              </>
            ) : (
              <div className="no-position">
                <span className="empty-dash">—</span>
                <p>No open position</p>
                <small>Your next opportunity is on the chart.</small>
              </div>
            )}
          </section>
          <section className="panel game-status" aria-label="Game statistics">
            <div className="panel-title">
              <h2>{game ? modeName(modeOf(game)) + " game" : "This game"}</h2>
              <GameProgress game={game} settings={settings} />
            </div>
            <Detail
              label="Status"
              value={
                game?.outcome
                  ? outcomeName(game.outcome)
                  : !game
                    ? "Not started"
                    : game.status === "active"
                      ? "In progress"
                      : game.status === "chart-ended"
                        ? "Chart complete"
                        : "Complete"
              }
            />
            <Detail label="Balance" value={`$${money(balance)}`} />
            {game?.challenge && (
              <div className="challenge-progress">
                <Detail label="Equity" value={`$${money(equity(game))}`} />
                <Detail
                  label="Drawdown floor"
                  value={`$${money(drawdownFloor(game.challenge))}`}
                />
                <Detail
                  label="Loss allowance left"
                  value={`$${money(Math.max(0, equity(game) - drawdownFloor(game.challenge)))}`}
                />
                <Detail
                  label="Target balance"
                  value={`$${money(profitTarget(game.challenge))}`}
                />
                <Detail
                  label="Profit target progress"
                  value={`${(((game.balance - startingBalance) / (profitTarget(game.challenge) - startingBalance)) * 100).toFixed(1)}%`}
                />
                <progress
                  aria-label="Profit target progress"
                  max={100}
                  value={Math.max(
                    0,
                    Math.min(
                      100,
                      ((game.balance - startingBalance) /
                        (profitTarget(game.challenge) - startingBalance)) *
                        100,
                    ),
                  )}
                />
              </div>
            )}
            <Detail
              label="PnL"
              value={signed(balance - startingBalance)}
              className={tone(balance - startingBalance)}
            />
            <Detail label="uPnL" value={signed(upnl)} className={tone(upnl)} />
            <Detail
              label="Win rate"
              value={
                closed.length
                  ? `${((wins / closed.length) * 100).toFixed(1)}%`
                  : "—"
              }
            />
            <Detail label="Trades" value={String(closed.length)} />
            <Detail
              label="Fees"
              value={`$${money(game?.fees ?? 0)}`}
              className="negative"
            />
            <Detail
              label="Avg. TP/SL ratio"
              value={formatRatio(
                averageRatio([
                  ...closed,
                  ...(game?.position ? [game.position] : []),
                ]),
              )}
            />
            {game?.seed && (
              <section className="challenge-seed-section" aria-labelledby="challenge-seed-heading">
                <h3 id="challenge-seed-heading">Challenge seed</h3>
                <p className="challenge-seed-tip">
                  Copy and share this seed with friends or AI players. They can enter it when starting a Challenge to get the same chart and rules.
                </p>
                <SeedCopies seeds={[game.seed]} notify={setToast} />
              </section>
            )}
            {game?.seeded && game.challenge && session && (
              <div className="temporary-challenge-parameters">
                <h3>Shared challenge parameters</h3>
                <ChallengeParameters challenge={game.challenge} interval={session.interval} />
              </div>
            )}
            <div className="game-actions">
              {game?.status === "finished" ? (
                <>
                  <div className="next-game-mode">
                    <ModePicker
                      value={modeOf(settings)}
                      onChange={selectNextMode}
                      disabled={loading || !!captureJob}
                      ariaLabel="Next game mode"
                    />
                  </div>
                  <div className={modeOf(settings) === "challenge" ? "seed-start-row sidebar-seed-row" : "seed-controls-none"}>
                    {modeOf(settings) === "challenge" && seedField(loading || !!captureJob)}
                    <button
                      className="finish-button sidebar-action"
                      disabled={loading || !!captureJob}
                      onClick={startNewGame}
                    >
                      <Icon name="refresh" size={16} /> New game
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button
                    className="finish-button sidebar-action restart-game"
                    disabled={gameActionsDisabled}
                    onClick={() => setModal("restart")}
                  >
                    <Icon name="refresh" size={16} /> Restart game
                  </button>
                  <button
                    className="finish-button sidebar-action give-up-game"
                    disabled={gameActionsDisabled}
                    onClick={() => setModal("give-up")}
                  >
                    <Icon name="close" size={16} /> Give up
                  </button>
                </>
              )}
            </div>
          </section>
        </aside>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Icon name="info" size={17} />
          <span>{toast}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {modal === "seed-confirm" && pendingSeed && (
        <Modal title="Seeded Challenge" close={() => { setModal(null); setPendingSeed(null); }}>
          <p>This seed restores a shared historical chart and Challenge rules, so you can trade under the same conditions as other players.</p>
          <div className="seed-confirm-parameters">
            <ChallengeParameters challenge={pendingSeed.decoded.challenge} interval={pendingSeed.decoded.interval} />
          </div>
          <p className="modal-note">These parameters apply only to this game. Your saved settings and personal risk management are unchanged. Chart refresh is disabled.</p>
          <div className="restart-actions">
            <button className="secondary-button" onClick={() => { setModal(null); setPendingSeed(null); }}>Cancel</button>
            <button className="primary-button" onClick={() => {
              const shared = pendingSeed;
              setModal(null);
              setPendingSeed(null);
              void loadChart("new", shared);
            }}>Start game</button>
          </div>
        </Modal>
      )}
      {modal === "restart" && (
        <Modal title="Restart game?" close={() => setModal(null)}>
          <p>
            Your open position will close at the last visible price and pending
            orders will be canceled. This game’s trades will be saved in
            Statistics. A new {modeName(modeOf(settings))} game starts at $
            {money(settings.startingBalance)}.
          </p>
          <div className="restart-actions">
            <button className="secondary-button" onClick={() => setModal(null)}>
              Keep playing
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setModal(null);
                stopHold();
                void loadChart("restart");
              }}
            >
              Save record & restart
            </button>
          </div>
        </Modal>
      )}
      {modal === "give-up" && (
        <Modal
          title="Give up this game?"
          close={() => {
            if (!discarding) setModal(null);
          }}
        >
          <p>
            This game’s trades, orders and screenshots will be discarded, and
            you’ll return to the start screen. Nothing from this game will be
            saved to Statistics. Previously saved games will be preserved. This
            cannot be undone.
          </p>
          <div className="restart-actions">
            <button
              className="secondary-button"
              disabled={discarding}
              onClick={() => setModal(null)}
            >
              Keep playing
            </button>
            <button
              className="danger-button"
              disabled={discarding}
              onClick={() => void giveUpGame()}
            >
              {discarding ? "Discarding…" : "Discard game"}
            </button>
          </div>
        </Modal>
      )}
      {modal === "chart-help" && (
        <Modal title="Chart help" close={() => setModal(null)}>
          <div className="chart-help-content">
            <p>
              On touch screens, tap the chart to inspect a price and bar. Drag
              to move the crosshair without panning; tap again to resume chart
              panning. On a computer, the crosshair follows the mouse.
            </p>
            <p>
              Pinch or spread two fingers on the price plot to zoom time and
              price together. Slide both fingers to pan in any direction. A
              two-finger gesture exits crosshair inspection.
            </p>
            <p>
              {game?.status === "chart-ended"
                ? "Chart complete · no more candles revealed"
                : game?.status === "finished"
                  ? "Game complete"
                  : session?.source === "local"
                    ? "Local history · Binance Futures"
                    : "Historical data · Binance Futures"}
            </p>
            <p>
              <kbd>Space</kbd> plays or pauses replay. Hold <kbd>→</kbd> or Next
              to advance at the selected speed.
            </p>
            <p>
              Refresh chart chooses another historical chart and preserves your
              game. It is available when you have no open position or pending
              orders.
            </p>
            <p>
              At the end of history, pending orders cancel and positions close
              at the last displayed candle. Refresh to continue until your game
              ends.
            </p>
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noreferrer"
            >
              Charts by TradingView ↗
            </a>
          </div>
        </Modal>
      )}
      {modal === "settings" && (
        <Modal
          title="Settings"
          subtitle={
            "Unfinished games are saved automatically on this browser and resume paused after reload.\n0.01% market slippage. No funding"
          }
          close={() => setModal(null)}
        >
          <SettingsCategory
            title="Trade"
            invalid={!draftBalanceValid || !draftRiskValid}
          >
            <label className="field-label" htmlFor="starting-balance">
              Starting balance <span>USDT · Next game</span>
              <input
                id="starting-balance"
                type="number"
                inputMode="numeric"
                min={MIN_STARTING_BALANCE}
                max={MAX_STARTING_BALANCE}
                step="1"
                value={draftStartingBalance}
                onInput={(event) =>
                  setDraftStartingBalance(event.currentTarget.value)
                }
                aria-invalid={!draftBalanceValid}
                aria-describedby="starting-balance-help"
              />
            </label>
            <p id="starting-balance-help" className="input-help">
              {draftBalanceValid
                ? "Whole numbers from 10 to 100,000 USDT. Changes apply to your next game, including a restart; your current game keeps its original balance."
                : "Enter a whole number from 10 to 100,000 USDT."}
            </p>
            <label className="field-label">
              Risk per trade <span>% of account balance</span>
              <input
                type="number"
                min="0.01"
                max="100"
                step="0.1"
                value={draft.risk}
                aria-invalid={!draftRiskValid}
                aria-describedby="risk-per-trade-help"
                onChange={(e) =>
                  setDraft((d) => ({ ...d, risk: +e.target.value }))
                }
              />
            </label>
            <p id="risk-per-trade-help" className="input-help">
              {draftRiskValid
                ? "Position size = balance × risk % ÷ stop distance. Fees and slippage are additional."
                : "Enter a risk percentage greater than 0 and no more than 100%."}
            </p>
            <label className="field-label">
              Order fill sound <span>Entry and exit executions</span>
              <select
                value={draft.fillSound ? "on" : "off"}
                onChange={(event) =>
                  setDraft((d) => ({
                    ...d,
                    fillSound: event.target.value === "on",
                  }))
                }
              >
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </label>
          </SettingsCategory>
          <SettingsCategory title="Chart" invalid={!draftAssetsValid}>
            <label className="field-label">
              Candle interval <span>Applies on the next chart</span>
              <select
                value={draft.interval}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    interval: e.target.value as Interval,
                  }))
                }
              >
                {INTERVALS.map((i) => (
                  <option key={i} value={i}>
                    {
                      {
                        "5m": "5 minutes",
                        "15m": "15 minutes",
                        "30m": "30 minutes",
                        "1h": "1 hour",
                        "4h": "4 hours",
                        "1d": "1 day",
                      }[i]
                    }
                  </option>
                ))}
              </select>
            </label>
            <fieldset
              className="asset-settings"
              aria-invalid={!draftAssetsValid}
              aria-describedby="asset-settings-help"
            >
              <legend className="field-label">
                Assets <span>Applies on the next chart</span>
              </legend>
              <div className="asset-options">
                {MARKET_SYMBOLS.map((symbol) => (
                  <label key={symbol} className="asset-option">
                    <input
                      type="checkbox"
                      name="enabled-markets"
                      value={symbol}
                      checked={draft.enabledMarkets.includes(symbol)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setDraft((current) => ({
                          ...current,
                          enabledMarkets: MARKET_SYMBOLS.filter((market) =>
                            market === symbol
                              ? checked
                              : current.enabledMarkets.includes(market),
                          ),
                        }));
                      }}
                    />
                    {symbol}
                  </label>
                ))}
              </div>
              <p id="asset-settings-help" className="input-help" role="status">
                {draftAssetsValid
                  ? "New charts are randomly selected from enabled assets with sufficient history."
                  : "Select at least one asset."}
              </p>
            </fieldset>
          </SettingsCategory>
          <SettingsCategory
            title="Mode"
            invalid={
              !draftTradeLimitValid ||
              (draftBalanceValid && !draftChallengeValid)
            }
          >
            <section
              className="mode-settings"
              aria-labelledby="challenge-settings-title"
            >
              <h3 id="challenge-settings-title">Challenge</h3>
              <ChallengeAmountField
                label="Max drawdown"
                balance={challengeDraft.startingBalance}
                percent={draftDD}
                setPercent={setDraftDD}
                thresholdLabel="Failure equity"
                thresholdValue={
                  validChallenge({
                    ...challengeDraft,
                    targetProfitPercent: defaults.challenge.targetProfitPercent,
                  })
                    ? `$${money(drawdownFloor(challengeDraft))}`
                    : "—"
                }
                thresholdClassName="negative"
              />
              <ChallengeAmountField
                label="Target profit"
                balance={challengeDraft.startingBalance}
                percent={draftTarget}
                setPercent={setDraftTarget}
                thresholdLabel="Target balance"
                thresholdValue={
                  validChallenge({
                    ...challengeDraft,
                    maxDrawdownPercent: defaults.challenge.maxDrawdownPercent,
                  })
                    ? `$${money(profitTarget(challengeDraft))}`
                    : "—"
                }
                thresholdClassName="positive"
              />
              {!draftChallengeValid && (
                <p className="input-help" role="status">
                  Drawdown must be greater than 0 and at most 100%; profit
                  target must be greater than 0.
                </p>
              )}
              <p className="input-help">
                Static drawdown uses live replay equity. Profit target uses
                realized balance after fees. Balance changes preserve
                percentages.
              </p>
            </section>
            <section
              className="mode-settings"
              aria-labelledby="classic-settings-title"
            >
              <h3 id="classic-settings-title">Classic</h3>
              <label className="field-label" htmlFor="trade-count">
                Trade count <span>Completed trades · Next game</span>
                <input
                  id="trade-count"
                  type="number"
                  inputMode="numeric"
                  min={MIN_TRADE_LIMIT}
                  max={MAX_TRADE_LIMIT}
                  step="1"
                  value={draftTradeLimit}
                  onInput={(event) =>
                    setDraftTradeLimit(event.currentTarget.value)
                  }
                  aria-invalid={!draftTradeLimitValid}
                  aria-describedby="trade-count-help"
                />
              </label>
              <p id="trade-count-help" className="input-help">
                {draftTradeLimitValid
                  ? "5–100 completed position cycles. Default: 30."
                  : "Enter a whole number from 5 to 100."}
              </p>
            </section>
          </SettingsCategory>
          <SettingsCategory title="Appearance">
            <label className="field-label">
              Theme <span>Chart and interface</span>
              <select
                value={draft.theme}
                onChange={(event) =>
                  setDraft((d) => ({
                    ...d,
                    theme: event.target.value as Theme,
                  }))
                }
              >
                <option value="dark">Dark mode</option>
                <option value="light">Light mode</option>
              </select>
            </label>
            <label className="field-label">
              Display size <span>Text, controls, and chart labels</span>
              <select
                value={draft.displaySize}
                onChange={(event) =>
                  setDraft((d) => ({
                    ...d,
                    displaySize: event.target.value as DisplaySize,
                  }))
                }
              >
                <option value="half">Half size (-50%)</option>
                <option value="small">Small (-30%)</option>
                <option value="compact">Compact (-15%)</option>
                <option value="comfortable">Comfortable (default)</option>
                <option value="large">Large (+15%)</option>
                <option value="extra-large">Extra large (+30%)</option>
                <option value="huge">Huge (+50%)</option>
              </select>
            </label>
          </SettingsCategory>
          <button
            className="primary-button full"
            disabled={!draftSettingsValid}
            onClick={() => {
              if (!draftSettingsValid) return;
              const updated: Settings = {
                ...draft,
                mode: settingsRef.current.mode,
                startingBalance: Number(draftStartingBalance),
                tradeLimit: Number(draftTradeLimit),
                challenge: {
                  maxDrawdownPercent: challengeDraft.maxDrawdownPercent,
                  targetProfitPercent: challengeDraft.targetProfitPercent,
                },
              };
              setSettings(updated);
              try {
                saveSettings(updated);
              } catch {
                setToast(
                  "Settings updated for this session, but browser storage is unavailable.",
                );
              }
              setModal(null);
            }}
          >
            Save settings <Icon name="check" size={17} />
          </button>
        </Modal>
      )}
      {modal === "clear-history" && (
        <Modal
          title="Clear all statistics?"
          close={() => {
            if (!clearing) setModal("history");
          }}
        >
          <p>
            All saved Classic and Challenge game records, trade history and
            screenshots will be permanently deleted. Your settings and any
            active game will be preserved. This cannot be undone.
          </p>
          <div className="restart-actions">
            <button
              className="secondary-button"
              disabled={clearing}
              onClick={() => setModal("history")}
            >
              Cancel
            </button>
            <button
              className="danger-button"
              disabled={clearing}
              onClick={() => void clearHistory()}
            >
              {clearing ? "Clearing…" : "Clear All"}
            </button>
          </div>
        </Modal>
      )}
      {modal === "history" && (
        <Modal
          title={
            selected
              ? selected.id === "current"
                ? "Your game, so far."
                : selected.liquidated
                  ? "A lesson to take forward."
                  : "Every session tells a story."
              : "Your practice journal."
          }
          subtitle={
            selected
              ? "Game summary · net results include all trading fees"
              : "Your last 10 completed or restarted games per mode, saved on this browser."
          }
          close={() => setModal(null)}
          fullscreen
          viewKey={selected?.id ?? "journal"}
          back={selected ? () => setSelected(null) : undefined}
        >
          {!selected && (
            <>
              <div className="history-mode-bar">
                <ModePicker value={historyMode} onChange={setHistoryMode} />
                <button
                  className="secondary-button clear-statistics"
                  disabled={loading || !!captureJob}
                  onClick={() => setModal("clear-history")}
                >
                  Clear Statistics
                </button>
              </div>
              {historyMode === "challenge" && (
                <div className="summary-metrics challenge-history">
                  <Detail
                    label="Saved challenges"
                    value={String(stats.total)}
                  />
                  <Detail
                    label="Passed"
                    value={String(stats.passed)}
                    className="positive"
                  />
                  <Detail
                    label="Failed"
                    value={String(stats.failed)}
                    className="negative"
                  />
                  <Detail label="Abandoned" value={String(stats.abandoned)} />
                  <Detail
                    label="Pass rate"
                    value={
                      stats.passRate === null
                        ? "—"
                        : stats.passRate.toFixed(1) + "%"
                    }
                  />
                  <Detail
                    label="Avg. trades to pass"
                    value={stats.averageTradesToPass?.toFixed(1) ?? "—"}
                  />
                  <Detail
                    label="Avg. max equity drawdown"
                    value={
                      stats.averageMaxDrawdown === null
                        ? "—"
                        : stats.averageMaxDrawdown.toFixed(2) + "%"
                    }
                  />
                </div>
              )}
            </>
          )}
          {!selected &&
            game &&
            modeOf(game) === historyMode &&
            game.status !== "finished" && (
              <button
                className="secondary-button full current-summary"
                onClick={() =>
                  setSelected({
                    ...summarize(game),
                    id: "current",
                    trades: game.trades.map((t, i) =>
                      game.status === "active" && i >= chartTradeStart.current
                        ? { ...t, source: undefined }
                        : t,
                    ),
                  })
                }
              >
                View current game{" "}
                <span>
                  {game.trades.length}
                  {game.challenge ? "" : ` / ${tradeLimitOf(game)}`} trades{" "}
                  <Icon name="arrow" size={15} />
                </span>
              </button>
            )}
          {selected ? (
            <SummaryView summary={selected} />
          ) : historyRecords.length ? (
            <div className="history-list">
              {historyRecords.map((s) => (
                <button key={s.id} onClick={() => setSelected(s)}>
                  <span>
                    <strong>
                      {new Date(s.date).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </strong>
                    <small>
                      {s.trades.length} trades
                      {s.outcome
                        ? " · " + outcomeName(s.outcome)
                        : s.liquidated
                          ? " · Liquidated"
                          : s.restarted
                            ? " · Restarted"
                            : ""}
                    </small>
                  </span>
                  <strong className={tone(s.net)}>
                    {signed(s.net)} <Icon name="arrow" size={16} />
                  </strong>
                </button>
              ))}
            </div>
          ) : (
            <div className="history-empty">
              <Icon name="history" size={38} />
              <h3>Your story starts with one game.</h3>
              <p>
                {historyMode === "challenge"
                  ? "Finish or restart a challenge to save your first summary."
                  : "Complete a Classic game or restart to save your first summary."}
              </p>
            </div>
          )}
        </Modal>
      )}
      {modal === "rules" && (
        <Modal
          title="Train the decision. Not the hindsight."
          subtitle="Classic and Challenge modes."
          close={() => setModal(null)}
          wide
        >
          <div className="rules-grid">
            <article>
              <span>01</span>
              <h3>Read the context</h3>
              <p>
                Start with 500–1,500 real{" "}
                {revealSymbol
                  ? `${session?.symbol ?? "BTCUSDT"} perpetual`
                  : "market"}{" "}
                candles. Prices are scaled so the initial close is 100. Dates
                stay hidden.
              </p>
            </article>
            <article>
              <span>02</span>
              <h3>Define your risk</h3>
              <p>
                Choose a market, limit, stop-market, or stop-limit entry. A stop
                loss is required for entry sizing; take profit is optional. Size
                is calculated automatically from your balance and risk. Once
                filled, position SL and TP can be canceled, re-added, or edited.
              </p>
            </article>
            <article>
              <span>03</span>
              <h3>Let it unfold</h3>
              <p>
                Play or hold Next / the right arrow at the selected 1×–20×
                speed. Each new candle executes orders before the next one is
                shown.
              </p>
            </article>
            <article>
              <span>04</span>
              <h3>Reflect, then repeat</h3>
              <p>
                Classic ends after the configured trade count (5–100 completed
                position cycles); Challenge ends when equity reaches its static
                drawdown floor or realized balance reaches its profit target.
                Refresh the chart whenever you have no open position or pending
                orders. Liquidation ends the game early.
              </p>
            </article>
          </div>
          <div className="execution-rules">
            <h3>Execution rules</h3>
            <p>
              SL is evaluated before TP when both are touched. Gaps fill stops
              at the worse opening price; limits can receive a better opening
              price. A newly filled entry uses the full candle’s range for
              conservative protection checks. Opposite orders reduce or reverse
              your position. Adding to a position applies the newest SL, TP, and
              leverage to the combined position.
            </p>
            <p>
              Market and stop fills have 0.01% adverse slippage. Every fill pays
              0.05%. Pending orders reserve margin. Cross-margin liquidation
              uses a fixed 0.5% maintenance rate and candle prices, without
              funding or mark-price feeds. Quantities are normalized units, not
              literal units of the underlying asset. Trade statistics count
              fully closed position cycles; partial closes belong to the same
              trade.
            </p>
            <p>
              Refresh chart is unlimited while flat with no pending orders.
              Reaching the last historical candle closes positions and cancels
              pending orders. The game continues on another chart. Settings,
              completed games and trade screenshots are local; reloading the
              page restores the unfinished game and pauses replay. Direct market
              data needs an internet connection. Installed historical archives
              can be replayed offline.
            </p>
          </div>
          <button
            className="primary-button full"
            onClick={() => setModal(null)}
          >
            Back to the chart <Icon name="arrow" size={17} />
          </button>
        </Modal>
      )}
    </main>
  );
}
function ChallengeParameters({ challenge, interval }: {
  challenge: import("@/lib/challenge").ChallengeConfig; interval: Interval;
}) {
  return <>
    <Detail label="Interval" value={interval} />
    <Detail label="Starting balance" value={`$${money(challenge.startingBalance)}`} />
    <Detail label="Max drawdown" value={`${challenge.maxDrawdownPercent}% ($${money(challenge.startingBalance - drawdownFloor(challenge))})`} />
    <Detail label="Target profit" value={`${challenge.targetProfitPercent}% ($${money(profitTarget(challenge) - challenge.startingBalance)})`} />
  </>;
}

function SeedCopies({ seeds, notify }: { seeds: string[]; notify?: (message: string) => void }) {
  const [message, setMessage] = useState("");
  return <div className="challenge-seed-copies">
    {seeds.map((seed, i) => <div className="challenge-seed-copy" key={i}>
      <input readOnly value={seed} aria-label={seeds.length > 1 ? `Chart ${i + 1} seed` : "Current chart seed"} onFocus={(event) => event.currentTarget.select()} />
      <button className="secondary-button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(seed);
          (notify ?? setMessage)("Seed copied.");
        } catch { (notify ?? setMessage)("Select and copy the seed manually."); }
      }}>Copy seed</button>
    </div>)}
    {message && <small role="status">{message}</small>}
  </div>;
}

function Detail({
  label,
  value,
  className = "",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="detail">
      <span>{label}</span>
      <strong className={className}>{value}</strong>
    </div>
  );
}
function PriceInput({
  label,
  hint,
  value,
  set,
  disabled = false,
  accent = "",
}: {
  label: string;
  hint?: string;
  value: string;
  set: (value: string) => void;
  disabled?: boolean;
  accent?: string;
}) {
  return (
    <label className={`price-input ${accent}`}>
      <span>
        {label}
        <small>{hint}</small>
      </span>
      <div>
        <input
          aria-label={label}
          type="number"
          min="0.000001"
          step="any"
          placeholder="—"
          value={value}
          disabled={disabled}
          onInput={(e) => set(e.currentTarget.value)}
        />
        <span>{disabled ? "≈" : ""}</span>
      </div>
    </label>
  );
}
function SummaryView({ summary: s }: { summary: Summary }) {
  const wins = s.trades.filter((t) => t.net > 0).length;
  const profits = s.trades.reduce((a, t) => a + Math.max(t.net, 0), 0),
    losses = s.trades.reduce((a, t) => a + Math.max(-t.net, 0), 0);
  const initial = startingBalanceOf(s);
  const values = tradeBalances(s);
  const low = Math.min(...values),
    high = Math.max(...values);
  const span = high - low || 1;
  let peak = initial,
    drawdown = 0;
  for (const value of values) {
    peak = Math.max(peak, value);
    drawdown = Math.max(drawdown, ((peak - value) / peak) * 100);
  }
  const path = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${20 + (i / Math.max(1, values.length - 1)) * 640},${140 - ((v - low) / span) * 115}`,
    )
    .join(" ");
  return (
    <>
      <SummaryExport summary={s} />
      {s.seed && <SeedCopies seeds={s.chartSeeds?.length ? s.chartSeeds : [s.seed]} />}
      <div className="summary-overview">
        <div className="summary-account">
          <div className="summary-mode">
            <strong>{modeName(modeOf(s))} Mode</strong>
            {s.challenge && (
              <span
                className={
                  s.outcome === "passed"
                    ? "positive"
                    : s.outcome === "failed"
                      ? "negative"
                      : ""
                }
              >
                {outcomeName(s.outcome)}
              </span>
            )}
          </div>
          <div className="summary-top">
            <div>
              <span>
                {s.id === "current" ? "CURRENT BALANCE" : "FINAL BALANCE"}
              </span>
              <h3>${money(s.balance)}</h3>
            </div>
            <div className={tone(s.net)}>
              <strong>{signed(s.net)}</strong>
              <span>{signed((s.net / initial) * 100)}% return</span>
            </div>
          </div>
          {s.id === "current" && (
            <p className="input-help">
              Realized results so far. Open-position P&L is shown on the
              dashboard; the balance plot includes completed trades.
            </p>
          )}
          {s.challenge && (
            <div className="summary-metrics challenge-history">
              <Detail label="Starting balance" value={`$${money(initial)}`} />
              <Detail
                label="Max drawdown limit"
                value={`${s.challenge.maxDrawdownPercent}% ($${money(initial - drawdownFloor(s.challenge))})`}
              />
              <Detail
                label="Target profit"
                value={`${s.challenge.targetProfitPercent}% ($${money(profitTarget(s.challenge) - initial)})`}
              />
              <Detail
                label="Max equity drawdown"
                value={`${(s.maxEquityDrawdown ?? 0).toFixed(2)}%`}
              />
            </div>
          )}
          <div className="summary-metrics">
            <Detail
              label="Win rate"
              value={
                s.trades.length
                  ? `${((wins / s.trades.length) * 100).toFixed(1)}%`
                  : "—"
              }
            />
            <Detail label="Closed trades" value={String(s.trades.length)} />
            <Detail
              label="Profit factor"
              value={
                losses ? (profits / losses).toFixed(2) : profits ? "∞" : "—"
              }
            />
            <Detail
              label="Avg. TP/SL ratio"
              value={formatRatio(averageRatio(s.trades))}
            />
            <Detail
              label="Total fees"
              value={`$${money(s.fees)}`}
              className="negative"
            />
            <Detail
              label="Trade-close drawdown"
              value={`${drawdown.toFixed(2)}%`}
            />
            <Detail
              label="Progress"
              value={
                s.challenge
                  ? `${(((s.balance - initial) / (profitTarget(s.challenge) - initial)) * 100).toFixed(1)}% of target`
                  : `${s.trades.length} / ${tradeLimitOf(s)}`
              }
            />
          </div>
        </div>
        <div className="equity-chart">
          <span>BALANCE BY COMPLETED TRADE</span>
          <svg
            viewBox="0 0 680 165"
            role="img"
            aria-label="Account balance at each completed trade"
          >
            <path
              d="M20 25h640M20 82h640M20 140h640"
              stroke="var(--border)"
              strokeDasharray="3 5"
            />
            <path
              d={`${path} L660 155 L20 155 Z`}
              fill={s.net >= 0 ? "var(--green)" : "var(--red)"}
              fillOpacity=".08"
            />
            <path
              d={path}
              fill="none"
              stroke={s.net >= 0 ? "var(--green)" : "var(--red)"}
              strokeWidth="2.5"
            />
          </svg>
          <div>
            <span>START · ${money(initial)}</span>
            <span>
              TRADE {s.trades.length} · ${money(values[values.length - 1])}
            </span>
          </div>
        </div>
      </div>
      {s.trades.length > 0 && (
        <details className="summary-trades" open>
          <summary>Review {s.trades.length} closed trades</summary>
          <div className="table-scroll summary-table">
            <table>
              <thead>
                <tr>
                  <th>Trade</th>
                  <th>Market</th>
                  <th>Side</th>
                  <th>Entry</th>
                  <th>Final exit</th>
                  <th>Planned TP/SL</th>
                  <th title="Actual fees for all entry and exit fills">Fees</th>
                  <th>Net P&L</th>
                  <th>Exit reason</th>
                  <th>Chart</th>
                </tr>
              </thead>
              <tbody>
                {s.trades.map((t, index) => (
                  <tr key={t.id}>
                    <td>{index + 1}</td>
                    <td>{t.source?.symbol ?? "Hidden"}</td>
                    <td>{t.side}</td>
                    <td>{price(t.entry)}</td>
                    <td>{price(t.exit)}</td>
                    <td>{formatRatio(t.plannedRatio)}</td>
                    <td className="negative">
                      {Number.isFinite(t.fees) ? `$${money(t.fees)}` : "—"}
                    </td>
                    <td className={tone(t.net)}>{signed(t.net)}</td>
                    <td>{t.reason}</td>
                    <td>
                      <TradeScreenshot id={t.screenshotId} number={index + 1} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

function GameProgress({
  game,
  settings,
}: {
  game: Game | null;
  settings: Settings;
}) {
  const challenge = game
    ? modeOf(game) === "challenge"
    : modeOf(settings) === "challenge";
  const limit = game ? tradeLimitOf(game) : settings.tradeLimit;
  return (
    <div className="game-progress" aria-label="Completed trades">
      <strong>
        {game ? String(game.trades.length).padStart(2, "0") : "—"}{" "}
        <span>{challenge ? " trades" : `/ ${limit}`}</span>
      </strong>
    </div>
  );
}

function StartModePicker({
  settings,
  onChange,
  disabled,
}: {
  settings: Settings;
  onChange: (mode: GameMode) => void;
  disabled: boolean;
}) {
  const descriptions: Record<GameMode, string> = {
    classic: `Complete ${settings.tradeLimit} trades and review your results.`,
    challenge: `Reach the ${settings.challenge.targetProfitPercent}% profit target before hitting the ${settings.challenge.maxDrawdownPercent}% drawdown limit.`,
  };
  return (
    <div
      className="start-mode-options"
      role="radiogroup"
      aria-label="Game mode"
    >
      {(["classic", "challenge"] as const).map((mode) => (
        <label className="start-mode-option" key={mode}>
          <input
            type="radio"
            name="start-mode"
            value={mode}
            checked={modeOf(settings) === mode}
            disabled={disabled}
            onChange={() => onChange(mode)}
            aria-labelledby={`start-mode-${mode}-name`}
            aria-describedby={`start-mode-${mode}-description`}
          />
          <span>
            <span id={`start-mode-${mode}-name`}>{modeName(mode)}</span>
            <span
              className="start-mode-description"
              id={`start-mode-${mode}-description`}
            >
              {" — "}
              {descriptions[mode]}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

function ModePicker({
  value,
  onChange,
  disabled = false,
  ariaLabel = "Game mode",
}: {
  value: GameMode;
  onChange: (mode: GameMode) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div className="mode-picker" role="group" aria-label={ariaLabel}>
      {(["classic", "challenge"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          className="secondary-button"
          disabled={disabled}
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
        >
          {modeName(mode)}
        </button>
      ))}
    </div>
  );
}

function ChallengeAmountField({
  label,
  balance,
  percent,
  setPercent,
  thresholdLabel,
  thresholdValue,
  thresholdClassName,
}: {
  label: string;
  balance: number;
  percent: string;
  setPercent: (value: string) => void;
  thresholdLabel: string;
  thresholdValue: string;
  thresholdClassName: string;
}) {
  const amount =
    percent.trim() !== "" && balance > 0
      ? inputNumber(percentToMoney(balance, Number(percent)))
      : "";
  return (
    <fieldset className="challenge-amount-field">
      <legend>
        <span className="challenge-field-heading">
          <span>{label}</span>
          <span className="challenge-field-threshold">
            {thresholdLabel}{" "}
            <strong
              className={
                thresholdValue === "—" ? undefined : thresholdClassName
              }
            >
              {thresholdValue}
            </strong>
          </span>
        </span>
      </legend>
      <div>
        <label>
          %
          <input
            aria-label={label + " (%)"}
            type="number"
            step="any"
            min="0"
            value={percent}
            onInput={(e) => setPercent(e.currentTarget.value)}
          />
        </label>
        <label>
          USDT
          <input
            aria-label={label + " (USDT)"}
            type="number"
            step="any"
            min="0"
            value={amount}
            disabled={!(balance > 0)}
            onInput={(e) =>
              setPercent(
                e.currentTarget.value === ""
                  ? ""
                  : inputNumber(
                      moneyToPercent(balance, Number(e.currentTarget.value)),
                    ),
              )
            }
          />
        </label>
      </div>
    </fieldset>
  );
}
