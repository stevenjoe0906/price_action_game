# Price Action — Trading Lab

A self-hosted Binance perpetual trading practice game with BTCUSDT, ETHUSDT, XAUUSDT, XAGUSDT, QQQUSDT and SPYUSDT. Built with Next.js, React, TypeScript, and TradingView Lightweight Charts. All trades are simulated in the browser. No accounts, API keys, database, or paid services.

## Run locally

Requires Node.js 24+ and pnpm 11.

```sh
git clone https://github.com/stevenjoe0906/price_action_game.git
cd price_action_game
pnpm install
pnpm data:download
pnpm dev
```

Open **http://localhost:3000**. Downloading history is a one-time setup; rerunning it reuses validated existing archives. By default, it downloads 5-minute USD-M perpetual archives for all six markets, from January 2022 (or the contract's listing month, if later) through the previous month. The browser derives the other timeframes from complete 5-minute groups.

A smaller/custom date range is supported:

```sh
pnpm data:download --from=2023-01 --to=2025-12
```

Use at least two years of contiguous history if you want daily candles with a minimum of 500 initial bars. Missing months are never silently skipped during replay. A short data pack can be used with shorter intervals.

### Why a data download?

The application prefers local archives when `public/data/index.json` exists. Without a data pack, it attempts Binance's free futures REST API directly from the browser. Binance availability and CORS depend on the visitor's location/network; HTTP 451 restrictions are common in some locations. The downloadable archives avoid that dependency and allow offline replay once the website is available locally. Archives are public data from `https://data.binance.vision/data/futures/um/monthly/klines/BTCUSDT/5m/`.

The downloader is a setup utility, not a backend. It validates ZIP/CSV content, downloads four months concurrently, retries transient failures, skips unpublished months, and maintains a manifest. Generated archives and the manifest are intentionally excluded from Git. If downloads fail, rerun the same command. No third-party CORS proxy is used.

## Production / your own server

```sh
pnpm install --frozen-lockfile
pnpm data:download
pnpm build
pnpm start
```

`pnpm start` serves the static export at http://127.0.0.1:3000. Set `HOST=0.0.0.0 PORT=3000 pnpm start` to bind to all interfaces. Alternatively, serve the generated **out/** directory using Nginx, Caddy, or another static file server; Node.js is not needed at runtime.

Download or update the data **before** building: Next.js copies `public/data` into `out/data` during the build. Rebuild after adding new months. No environment variables or secrets are required.

An example Nginx configuration is in `deploy/nginx.conf`. Set its `root` to your deployed `out/` directory. Configure your domain/TLS separately for public hosting.

### Docker Compose (recommended for your server)

Requires Docker Engine and the Docker Compose plugin. Node.js and pnpm are installed inside the build image; neither is required on the host.

Until PR #1 is merged, clone the implementation branch:

```sh
git clone --branch feat/trading-training-game https://github.com/stevenjoe0906/price_action_game.git
cd price_action_game
cp .env.example .env
docker compose up -d --build
```

The container is published at **http://127.0.0.1:3002** on the server for a host Nginx reverse proxy. The first build installs dependencies, downloads free history for all six Binance perpetuals, and exports the website. The running container serves only static files with Nginx, includes an HTTP health check, and uses `restart: unless-stopped`. No database, API key, application backend, or data volume is needed. Settings and completed-game history remain in each browser.

The defaults in `compose.yaml` and `.env.example` are `BIND_ADDRESS=127.0.0.1` and `PORT=3002`, mapping host port 3002 to container port 80. If you already have a `.env` file, update these two values explicitly: pulling repository changes does not overwrite your existing configuration. Run `docker compose up -d --build` after changes. To publish directly without a host proxy, change `BIND_ADDRESS` to `0.0.0.0` and permit the selected port in your firewall.

#### Host Nginx and Cloudflare

`deploy/host-nginx.conf` is the host reverse-proxy configuration. It listens on port 80 over both IPv4 and IPv6 and forwards requests to `127.0.0.1:3002`. Docker only needs the IPv4 loopback binding; host Nginx handles both public address families. `deploy/nginx.conf` is the separate static-file configuration already baked into the container.

1. Set `BIND_ADDRESS=127.0.0.1` and `PORT=3002` in `.env`, then start the container as above.
2. Copy the host configuration and replace `trading.example.com` with your domain:

   ```sh
   sudo cp deploy/host-nginx.conf /etc/nginx/conf.d/price-action.conf
   sudo nano /etc/nginx/conf.d/price-action.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

   The host Nginx installation must include `/etc/nginx/conf.d/*.conf` inside its `http {}` context. Permit inbound TCP port 80 over IPv4 and IPv6. The server needs working IPv6 networking for direct IPv6 origin connections.

3. In Cloudflare DNS, create a proxied (orange cloud) **A** record for your server's public IPv4 address. Add a proxied **AAAA** record if the server also has a working public IPv6 address.
4. Set **SSL/TLS → Overview → Flexible** for this certificate-free HTTP origin. Cloudflare serves HTTPS to visitors, while Cloudflare-to-origin traffic remains unencrypted HTTP. Proxied DNS alone does not eliminate origin TLS requirements under Full or Full (strict). See [Cloudflare Flexible mode](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/flexible/).
5. If desired, enable **Always Use HTTPS** at Cloudflare. Do not add an HTTP-to-HTTPS redirect at the origin with Flexible mode; that causes a redirect loop.

Visit **https://YOUR_DOMAIN** through Cloudflare. No origin certificate or host port 443 listener is configured by this example.

Check status/logs or stop the service:

```sh
docker compose ps
docker compose logs --tail=100 -f web
docker compose down
```

Update the application:

```sh
git pull --ff-only
docker compose up -d --build
```

The dependency and historical-data stages are cached separately, so UI code changes can reuse both. `DATA_FROM` defaults to `2022-01`; an empty `DATA_TO` downloads through the previous UTC calendar month. Keep at least two years for daily-chart sessions. To include newly published monthly archives, change `DATA_REFRESH` in `.env` (for example, to the current month) before rebuilding, or run:

```sh
DATA_REFRESH=$(date -u +%Y-%m) docker compose up -d --build
```

Changing the refresh value invalidates the history-download stage. The refreshed archives are baked into the new static export; restarting an existing image alone does not update data.

Without Compose:

```sh
docker build -t price-action-game .
docker run -d --name price-action-game --restart unless-stopped -p 127.0.0.1:3002:80 price-action-game
```

Local archives, Git metadata, environment files, and build outputs are excluded from the Docker context. The final image contains Nginx and the static export, not the Node.js build toolchain.

## Install on a tablet or desktop

The website includes a web-app manifest, 192px/512px app icons, a maskable icon, and an Apple touch icon. Its launch mode is **standalone**, so supporting browsers can open it from the home screen in a separate app window without the normal browser address bar. Installation does not lock screen orientation or disable pinch zoom.

- **Android:** open your deployed **HTTPS** URL in Chrome, open the browser menu, and select **Install app** or **Add to Home screen** (the wording varies). Launch the installed app from its home-screen icon. If DuckDuckGo creates only a shortcut that opens a browser tab, install through Chrome instead; website configuration cannot force a browser to support standalone installation.
- **iPad:** open the HTTPS website in Safari, then use **Share → Add to Home Screen**. Enable **Open as Web App** if offered. Launch the new home-screen icon.
- **Desktop:** in a supported browser such as Chrome or Edge, use the browser's installation option.

Installation requires HTTPS, except for localhost development. Your Cloudflare-proxied HTTPS domain works with the existing HTTP origin configuration; visiting a plain HTTP server IP from a tablet does not meet the installation requirement. See [MDN installation requirements](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

This change provides installation support, not a full offline mode. No service worker preloads the historical-data archives or caches application versions. A network connection is still needed to load the app/data, but the active game is restored locally on reload. Existing browser-local settings/history may not carry over when installing through a different browser. After deployment, reload the HTTPS page before installing. The static server and container Nginx serve the manifest with the correct MIME type and revalidation headers.

### Address bars and tablet overscroll

The app requests standalone display, but a home-screen icon is not proof that the browser installed a standalone PWA. If Android still shows an address bar, check that you installed from the final HTTPS hostname and launch the installed app rather than a bookmark/shortcut. Redirecting to a different hostname or origin can cause a standalone app to show browser controls. Some browser/device combinations only create shortcuts; Chrome on devices without Google Mobile Services may do this too. A screenshot of the bar, the final URL, and device/browser versions are needed to distinguish these cases. Setting the manifest to fullscreen cannot force a normal browser shortcut to become a standalone app.

The page and scroll-panel boundaries suppress overscroll bounce/pull-to-refresh with CSS while retaining scrolling within content and pinch zoom. This relies on browser support: older iPadOS Safari versions may still bounce, including a non-scrollable-page bug fixed in Safari 16.4. See [Apple's Safari 16.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes).

## Game rules

- Choose **Classic** (5–100 completed trades, default 30) or **Challenge** (static equity drawdown and realized profit targets). Balance carries across unlimited chart refreshes. Liquidation ends either game immediately. Both modes share a starting balance (10–100,000 whole USDT, default 10,000). There is no manual End Game button.
- Each chart randomly selects an eligible market from the installed data pack with equal probability, then a historical start at or after January 1, 2022 or its listing date, whichever is later. Markets without sufficient history for the selected interval are excluded; incomplete data packs are repicked when necessary. It shows **500–1,500 initial candles**, repicking when history is insufficient. The initial final close is normalized to **100** using one fixed OHLC multiplier throughout the chart. Calendar dates are hidden during play. When the chart or game ends, chart axes, crosshair and OHLC values reveal real prices for the selected market and UTC dates using the original normalization factor; the visible candle history stays unchanged. The market symbol and asset icon are hidden before a game starts and during active replay, and revealed only after a chart or game ends. The separate introductory slogan area is removed.
- Replay has **no fixed candle limit**. Play at 1×, 2×, 5×, 10×, or 20×; one candle per second at 1×. **Space** toggles playback; **Right Arrow** or **Next** advances immediately when pressed, then repeats at the same selected 1×–20× rate as Play (one candle per second at 1×). Speed changes also update a running hold. Playback pauses in a hidden tab.
- At the last available historical candle, pending orders cancel and positions close at the last visible price using normal costs. Refresh the chart to continue. Data gaps and connection errors pause replay without inventing prices.
- **Refresh chart** is available whenever the unfinished game has no open position or pending order. Canceling an unfilled order unlocks chart refresh without consuming a trade. Balance, fees, trade history and captured images carry forward; drawings reset to the new chart. The final trade closes the game automatically and cancels all other pending entries, including any reversal remainder.
- Order tabs are **Stop market → Stop limit → Market → Limit**, with **Stop market** selected for new/reset tickets. Market, limit, stop-market, and stop-limit entries support long and short directions; leverage is 2×, 3×, 5×, or 10×. **SL and TP are optional.** With SL, size uses the existing risk-based formula. Without SL, the editable Margin allocation percentage (initially the configured risk percentage) determines position notional after leverage; this is margin, not a maximum-loss estimate. Once a position is open, its SL and TP may each be canceled, re-added, or modified. SL can be moved farther away; liquidation remains active without an SL.
- Cancel an unsubmitted ticket with **×** beside its entry/trigger line or in the order-ticket header. This hides draft entry/SL/TP lines and resets the ticket without canceling placed orders or closing positions. Successful submission also returns the ticket to its initial state. Every pending order remains on the chart with its entry, SL, optional TP, and stop-limit limit price, labeled by order ID, side, type, and quantity. Its entry-line **×** cancels that pending order and removes its lines.
- The open position has one **AVG** entry line at the weighted average price. Position SL/TP labels show the entire remaining position size; same-direction additions replace both protections for the combined position, and partial closes reduce their size. Use their chart **×** controls or **Cancel SL / Cancel TP** in the sidebar to remove protection. Drag missing **SL / TP** handles from the average-entry chart label to choose a protection price; an actual valid drag release commits that level. A tap or canceled drag leaves the exit unset. Use **Add SL / Add TP** to focus the sidebar input and enter a price, then select **Update protection**. Existing lines remain draggable; all chosen prices must be on the appropriate side of the current market. Blank position fields remove the corresponding protection when updated. Fields show which side of the current price is valid for the position direction, with inline errors for invalid values. Chart action labels use a separate flex row so cancel buttons cannot cover their text or the price axis.
- Quantity is **balance × risk percentage ÷ entry-to-SL distance**. Market entries use the slipped entry; pending quantities are fixed at submission. Fees and slippage are additional to the risk budget. Insufficient-margin orders are rejected, including at fill time. Pending orders conservatively reserve margin.
- There is one net position. Opposite fills reduce it; excess quantity reverses it. Same-direction fills use a weighted average entry and apply the latest order's SL, TP, and leverage to the entire combined position. Position size is not manually editable.
- Close 25%, 50%, 75%, or 100% of the **remaining** position. Grab anywhere along an entry/SL/TP line to drag it, or drag its right-side control label (such as ENTRY or TRIGGER) when the price is editable. The label supports mouse/touch dragging and Up/Down price adjustments; its × and TP/SL action buttons stay independent. The line, axis price, form field, and chart action label update live, including position SL/TP; Escape restores all previews. The current-price guide uses a faint neutral dotted line in both themes to distinguish it from order levels. Dragging pauses playback; position protection is validated and committed on release. Escape cancels a drag. Focus a line and use Up/Down (Shift for larger steps) for keyboard adjustments. Chart lines and price fields allow protection updates.
- Every executed fill pays **0.05%**. Market orders, stop entries, SL exits, and manual/end-of-chart closes have **0.01% adverse slippage**. Limit and TP fills do not have market slippage. Funding is omitted.

### Deliberate simulation simplifications

OHLC data cannot establish the intrabar price path. Protection on an existing position is evaluated first, followed by pending orders in submission order. **SL is evaluated before TP** when both are touched. Newly filled entries also check the full entry candle's range, conservatively applying SL first even when the true path is unknowable. Gapped stop fills use the worse open; limit fills can improve to the open.

Cross margin uses total account equity with a fixed **0.5% maintenance rate**, candle prices rather than mark prices, and no tiered margin schedules. If liquidation and SL are both reachable, the closer adverse threshold wins; opening gaps beyond liquidation liquidate immediately. Negative post-liquidation account balances are floored at zero. These rules model practice, not a specific exchange's liquidation system.

Prices and quantities are normalized: displayed **units are not literal underlying asset quantities**. Scaling quantity inversely with normalized price preserves the simulated USDT P&L, percentage risk, fees, and margin relationships. New orders, liquidation calculations, and positions all use the same price scale.

Trade count and win rate use **fully closed position cycles**, net of entry/exit fees. Partial closes accumulate within that cycle. Reversing closes one cycle and starts another. Summary drawdown measures **trade-close balances**, not intrabar equity drawdown.

## Display and readability

The terminal uses the full browser width with no maximum page-width cap. The compact statistics strip reads Progress, Balance, PnL, uPnL, Win rate, Trades, and Fees in one row, without a separate progress bar. Narrow screens can scroll that row horizontally instead of wrapping it. The left column contains the chart and a bounded, scrollable orders/activity panel; the right column contains the order manager and fills the same remaining browser height. Activity starts at 400px and the chart takes the remaining left-column height; both columns stay within the desktop viewport before and during games. Header/statistics/error rows take their natural height, and the workspace flexes to the bottom without a hard-coded header offset. Drag the horizontal divider between the chart and Orders & activity to resize both panes. Focus the divider and use Up/Down (Shift for larger steps), Home/End for the minimum/maximum chart height, or Enter/double-click to restore the default split. Escape cancels an active drag. The split stays in place across chart refreshes and adapts to window resizing during the current page session. Both panes retain a usable minimum height; exceptionally short viewports reduce the initial activity height to leave chart space. Chart placeholders and overlays stay contained inside their pane, while replay controls remain above chart layers. The activity list and trading sidebar scroll independently, so pending orders, fills, and position controls remain accessible after resizing or changing font size. Narrow windows stack the columns and scroll the page. On short desktop windows, the panes scroll internally while their bottoms remain anchored to the viewport. The borderless chart-header icon hides the right pane and widens the left workspace while preserving the chart/activity split. Smaller screens keep a stacked layout.

Use the header’s **Light / Dark** switch or **Settings → Appearance → Theme** to change the interface, chart background, grids, candles, price labels, and annotations. Your appearance preference is saved locally and changing it does not reset the game. The page footer is removed; the read-only simulated-execution/slippage/funding note is in Settings. TradingView’s native chart logo remains visible; the Chart help dialog also links to TradingView.

The default UI uses larger text, wider trading panels, and 14-pixel chart labels. In **Settings → Appearance → Display size**, choose Half size (-50%), Small (-30%), Compact (-15%), Comfortable (default), Large (+15%), Extra large (+30%), or Huge (+50%). This scales UI typography, panel widths, and chart labels together without requiring browser zoom. Existing saved risk/interval settings are retained when upgrading.

The playback toolbar is ordered **Play → Next → Speed → Refresh chart → ?**. Refresh chart uses the same outlined style as Next, the speed selector shares its border style, and the question-mark button uses a ghost style without a border or background. The question-mark button opens Chart help with keyboard shortcuts, data-source/status information, and chart refresh behavior. The old chart-footer row is removed. **Restart game** and **New game** appear below game statistics in the right sidebar. The Blind mode tooltip opens above the OHLC row, including when focused from the keyboard.

On touch-capable devices (including iPad and Android tablets), Orders & activity is hidden initially. A switch at the right of the playback toolbar toggles the left pane between Chart and Orders & activity; the toolbar stays available in either view. Switching pauses replay and keeps both panes mounted to retain drawings, zoom, and activity state. Rotation and screen size do not determine whether this mode is enabled. Mouse-only computers retain the draggable chart/activity split, even in a narrow window. Touch-capable hybrid computers also use the touch layout. This view choice lasts for the page session.

## Right-click order preparation

During an active chart, right-click a chart price level to open three actions. Above the current price: Sell Limit, Buy Stop Market, Buy Stop Limit. Below it: Buy Limit, Sell Stop Market, Sell Stop Limit. At the current price, only the limit action is available. The menu uses the pointer’s actual chart-price coordinate, hides the asset symbol, pauses replay, and cancels unfinished drawing gestures. It stays within the chart bounds and supports arrow-key navigation, Escape, and outside-click dismissal.

Choosing an action **only opens/prefills the ticket**; it never submits an order or locks Refresh chart. Entry/trigger is the clicked level. SL and TP start unset; set either protection only if desired; without SL, the ticket uses margin allocation for sizing. Stop-limit orders include an editable limit field, defaulting one normalized tick (0.0001) beyond the trigger in the order direction; moving the trigger preserves that spread. Review the ticket and explicitly place it.

Stop-limit orders first activate at the stop trigger, then behave as limit orders. A continuous intrabar trigger fills at the trigger price under the candle model. A gap beyond the limit activates the order but cannot fill it at a worse price; it stays pending until the limit is reached or improved. Limit fills do not receive market slippage. Sizing and margin reservation use the limit price. Pending triggered orders are labeled in activity and cancel normally, including at the end of history.

## Chart grid and indicators

The chart uses a linear price scale and the library's uniform time-tick distribution to avoid partially drawn time marks of the same priority. Native grid lines remain tied to the price/time axes and adapt to zoom; this is not a fixed-pixel decorative grid.

Open **Indicators → EMA 20** to show/hide the 20-period exponential moving average of closes, enabled by default for each chart. It is calculated from revealed candles only, seeded from the first available close, and updated incrementally during replay. Refreshing or starting another chart rebuilds it from that chart's history. Changing theme or display size keeps the indicator aligned. Its latest value has a faint dotted horizontal guide in the EMA color and a numeric price-axis label; both hide with the indicator. Lightweight Charts supports custom indicator series; it does not bundle the TradingView.com indicator catalog or Pine Script picker.

Executed buys and sells are shown as green **B** and red **S** circles below the low or above the high of their execution candle, with a gap from the wick. The exact execution price appears beneath B or above S; labels follow the chart's normalized/revealed price format. Same-side executions on a single candle stack away from the wick. These badges also appear in newly captured journal images.

## Chart drawing toolbar

The free chart includes a custom drawing toolbar built on Lightweight Charts. It is not the proprietary TradingView Advanced Charts toolbar and needs no external library license or API key.

- **Cursor/select**, **trendline**, **ray**, **horizontal line**, **vertical line**, **rectangle**, **filled rectangle**, **Fibonacci retracement**, **Trend-Based Fib Extension**, **Gann Box**, **Text**, **Arrow Up**, **Arrow Down**, and **price-range ruler**.
- Click the first anchor, move the cursor to preview, then click the endpoint. Releasing the mouse does not finish a new drawing. Horizontal/vertical lines and arrow annotations use one click; trend-based extensions use three clicks. On touch devices, use separate taps or swipe from the first to the second point and release to complete a two-anchor drawing. For the trend-based extension, swiping sets A–B; tap or drag to C and release to finish. Hold and refine any touch anchor before releasing. The ruler displays signed price change, percentage change, and bar distance in real time.
- **Filled rectangle** highlights a price/time range with a translucent amber background and no outline by default; change its color with the palette. The original outlined rectangle is unchanged.
- Select a drawing to drag it; drag its endpoint handles to resize. Annotations store logical chart positions and prices so they remain aligned during pan, zoom, resizing, and replay. Drawing interactions pause playback.
- On touch screens, dragging a drawing or its anchor opens a **3× magnifier** of nearby revealed candles with a crosshair at the actual placement point and its price, including magnet snapping. It follows the active drag, stays away from your finger where space permits, and disappears when you release or cancel. The reticle is painted behind the candles so it cannot hide wick highs/lows, and the price is in a separate footer. Mouse and pen interactions are unchanged. Long presses on drawings do not trigger the trading context menu; long presses on blank chart space still work.
- Hold **Shift** while placing a trendline endpoint or resizing either endpoint to constrain it horizontally or vertically, choosing the closer direction in screen pixels. Works with click-to-place anchors and existing endpoint dragging. Pressing or releasing Shift updates the preview immediately; release it for free placement. The axis constraint takes priority over magnet snapping. Hold **Shift** when drawing or resizing a **ray** to lock its price horizontally. The toolbar’s **H** lock next to Ray is available on touch and desktop: enable it for horizontal trendlines or rays, then tap/swipe to place or drag an endpoint. It stays enabled until you tap H again, and does not change whole-object moves or other tools.
- The horizontal toolbar floats inside the price pane. Drag its dotted handle to reposition it; its position is saved in browser storage and clamped when the chart resizes. Focus the handle and use arrow keys to move it (Shift for larger steps), Home or double-click to reset, and Escape to cancel an active move. Tools scroll horizontally on narrow screens while the handle remains visible.
- Select **Text**, click the chart, enter a label (up to 500 characters, including multiple lines), and save it. Text defaults to black 24px type on an opaque pink rectangle sized to the rendered text. Double-click or double-tap existing text, or select it and press **Edit text**, to revise it. Dragging still moves the annotation. Ctrl/Command+Enter saves; Escape cancels. Select **Arrow Up** or **Arrow Down** and click once to place a solid marker with its tip at the chosen price. Up arrows default to green; down arrows default to red. You can recolor individual annotations. Text and arrows stay anchored to bars/prices, support magnet snapping, movement, colors, visibility, deletion, and undo/redo.
- Each drawing tool has its own color preference for the current chart session: text starts black, up/down arrows green/red, filled rectangles amber, and all other tools blue. Choose a tool or select a drawing to change its color; the choice is remembered only for that drawing type. Selecting an existing drawing shows its color without changing the tool preference. Hide/show annotations, undo/redo, delete a selected annotation, or clear all drawings. Clearing can be undone. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes; Delete/Backspace removes the selected drawing. Escape cancels unfinished drawing/editing or clears selection.
- Reset View restores automatic price scaling and the latest 110 candles. The chart-header width icon toggles the right pane.

On touch screens, tap a blank chart point to enter crosshair inspection. Dragging then moves the price/bar guides without panning or scaling the chart; lift your finger to keep the guides visible, and tap again to hide them and restore chart dragging. Escape, cancellation, or starting a drawing/order-line edit also exits inspection. Ordinary drags do not toggle inspection. Pinch or spread two fingers on the price plot to zoom both time and price by the same factor around their midpoint; slide both fingers together to pan horizontally and vertically. The gestures can be combined continuously, exit crosshair inspection, and do not edit drawings or orders. Lift both fingers before starting another gesture. Touch panning has no inertia to prevent unintended movement after a pinch. Indicator panes share the time scale; their own value scales remain independent. Chart help explains these interactions.

Chart dragging supports horizontal and vertical movement from the first drag: pressing the plot switches the price scale to manual mode before panning. Reset chart view restores automatic price fitting; the next drag can again move freely. Drawing, order, and inspection locks are combined so ending one gesture cannot unlock another.

On computers, the dotted price and bar-count crosshair guides remain visible while hovering over the plot with any drawing tool selected, during placement, and while editing drawings. Hovering over an order line or its drag label hides the horizontal crosshair guide and its price label so only the order's price line remains; the vertical bar guide stays visible. The price guide also stays hidden during an order drag and returns when the pointer leaves the dragger after the drag ends. Guides track chart coordinates through zoom, pan, resizing, theme, and display-size changes. Bar labels in blank space use logical bar positions without loading future candles. Guides clear when leaving the plot or hovering over chart menus.

Selected drawing endpoints have invisible grab targets at least 44px wide around the small visible dots. Grab an endpoint to resize while keeping the opposite endpoint fixed; grabbing off-center preserves the grab offset. The selected drawing stays above order-line drag targets. During placement or editing, touch gestures on the chart do not scroll the page, and active drags capture the pointer. For existing drawings, release commits the edited location. For new drawings, mouse/pen still require another click, while touch swipes commit a two-point segment on release. Touching a stroke close to an endpoint can resize it before selection. Escape, pointer cancellation, or lost capture cancels the draft or edit and unlocks scrolling.

Annotations belong to the current chart and reset when you refresh the chart or start a new game. They do not affect orders or fills. Browser reload restores committed annotations and their undo/redo history; Refresh chart deliberately resets them. Measurements use normalized prices; percentage changes are identical to those of the underlying prices. They cannot reveal future candles.

## Persistence

Settings (including display size and appearance) and the most recent **10 completed game summaries** are stored in browser localStorage. Summaries include closed trades and per-trade chart-image references. One unfinished game is **automatically checkpointed** in localStorage after each revealed candle, committed trading action or drawing edit. Reloading or reopening the same browser and site restores the current chart, blind-mode replay cursor, balance, challenge rules and drawdown, open position, pending orders, closed trades and committed drawings. Replay resumes paused and future candles are fetched only on demand. Completion/restart archives the game as usual; Give up removes the checkpoint without archiving. This is local recovery, not cross-device or multi-tab synchronization. Unsubmitted orders, drawing drafts, zoom and playback speed are not restored. Screenshots already saved in IndexedDB remain available; an interrupted screenshot capture may leave a missing image. Starting-balance changes apply only to the next new game or restart, not later charts in the current game. Browser-storage failures are reported; if quota is exceeded the last successful checkpoint may be older than the current game. Clearing browser data removes recovery.

## Verification

```sh
pnpm test
pnpm typecheck
pnpm build
```

Tests cover fills, fees, risk sizing, SL-first ambiguity, gaps, partial closes, reversal accounting, atomic rejection, margin, liquidation, game lifecycle, candle parsing/aggregation, drawing history, and settings migrations. DOM interaction tests exercise drawing creation, live previews, editing, measurements, hiding, cancellation, and undo/redo with a simulated chart-coordinate adapter. Layout/Settings regressions check the two-column DOM hierarchy, trade-progress placement, retained chart attribution, removed page footer, and read-only execution note. An integration test uses the downloaded real archives across all six intervals (skipped when no local data pack exists).

## Source layout

- `lib/engine.ts` — pure, immutable simulation transitions and accounting
- `lib/market.ts` — public REST / local archive loading, aggregation, normalization, replay
- `lib/storage.ts` — settings and bounded completed-game history
- `components/PriceChart.tsx` — themed chart, draggable order lines, fill markers
- `components/ChartDrawings.tsx` — drawing toolbar, annotations, measurements, and editing
- `lib/drawings.ts` — drawing history and coordinate/measurement helpers
- `lib/theme.ts` — native chart theme palettes
- `components/TradingGame.tsx` — game controls, trading UI, settings, summaries
- `scripts/download-data.mjs` — optional public historical archive setup

## Attribution

Charts use [TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/) under Apache 2.0. The TradingView logo remains enabled, with an additional visible attribution link. Historical market data is provided by [Binance Public Data](https://github.com/binance/binance-public-data); dataset use is subject to the provider's terms. This project is not affiliated with Binance or TradingView.

### Summary exports

The game summary (including saved games and the current realized summary) provides **Share card** and **Export CSVs**. Share card opens a modal image preview with separate Share and Download buttons; generating the PNG is deferred until the preview opens. The PNG card contains aggregate metrics and the trade-close equity curve, without individual trades. The preview’s Share button uses the native file-sharing sheet when supported; Download saves a PNG file. iOS may open a file preview rather than saving to Photos: use Share → Save Image when offered, or touch and hold the card for image options. Websites cannot force saving directly into the photo album. Attach the PNG to X, Discord or Telegram yourself.

CSV export requests two UTF-8 files: one game summary row and the full closed-trade list. Separate download links remain available if the browser blocks multiple downloads. Trade exports include UTC timestamps, normalized entry/final exit and quantity, gross/net P&L, fees, reason, trade number, balance after exit, and screenshot filename. The closed-trade review table displays actual trading fees in red for each trade (all entry, addition and exit fills combined). Newly completed trades also record source factor and interval so CSVs can include real USDT prices and asset quantity. Those columns are blank for older summaries without that metadata. Final exit is the final closing fill, rather than a weighted exit across partial closes; gross and net results include all closes. Trade-close drawdown measures completed-trade balances, rather than intratrade equity.

**Export journal (ZIP)** packages `summary.csv`, `trades.csv`, `journal.json` and one PNG per available exit in `charts/`. Each PNG captures only the chart rectangle at the exit candle, including the native price/indicator panes, axes, visible drawings, annotations, fill markers and chart labels. The surrounding game UI, header, OHLC row, drawing toolbar, indicator menu and transient crosshair/magnifier are excluded from the PNG without changing the live chart. Replay pauses on full exits to capture the image before another bar can appear. After the native chart flushes pending candle and scale updates, the live overlay projections are synchronously refreshed before capture, so the final execution badge, previous fills and annotations align with the same candles. Multiple exits on the same candle share that candle's snapshot. View or download an individual PNG from the closed-trade table. Older records or unavailable captures are identified as missing in the journal. PNGs are kept in IndexedDB, separately from summary metadata; if persistent image storage is unavailable, export before reloading. All image and archive generation is local, with no server requests or server files.

The borderless expand icon in the chart header hides the right pane and lets the left workspace fill the available width. The chart/activity split remains adjustable. Click again or press Escape to restore the default layout.

The header actions are How to play, Statistics, Settings, and Theme; the first two show icons/text and the last two are icons only, all without borders. Blind-mode help is a question-mark icon beside the instrument, and the chart-width icon stays at the far right.

Historical loading shares parsed raw archives across timeframes and deduplicates concurrent requests. Raw history is bounded to eight months in memory, with 64 aggregated interval/month entries. Long-interval history loads consecutive archives in batches of up to four, preserving month gaps and the 500–1,500 initial-candle rule. Short intervals request only the history they need. Loading messages show progress; actual startup time still depends on archive availability, server/network speed and the chosen interval.

## Planned TP/SL ratios and restarting

Once both protection levels have been set, the order ticket shows estimated gross reward relative to risk in R notation (for example, `5R`). Market entries use the estimated slipped fill; stop-limit entries use the limit price. Missing, unrevealed or invalid protection levels hide the draft ratio. The gross ratio excludes fees and exit slippage. The order ticket also shows estimated entry + stop-loss exit fees and the total estimated loss at the stop (including fees and modeled slippage), assuming no price gap and standalone order execution. These are informational; quantity sizing and order/challenge rules are unchanged.

On the draft entry/trigger line, **Buy** or **Sell** confirms the current ticket without returning to the sidebar. The controls read from left to right: R multiple (when available), TP, SL, Buy/Sell, entry or trigger label, and cancel. The dragger stays beside the right-side cancel button. Draft TP and SL prices start blank, with no default levels. Drag the small **TP** or **SL** handle from the entry/trigger to set that exit, or type the desired price in the ticket. A tap without dragging leaves the price unset. Keyboard arrows adjust from the entry, and Enter focuses the corresponding input. Without SL, size from the editable margin allocation instead. Either exit may be omitted; entered exits must be valid. A canceled handle drag restores the previous price and visibility. After successfully revealing an exit, its trigger-line handle disappears; adjust that exit by dragging its own line or label. Clearing its ticket price makes the handle available again. Handle drags remain mounted until released or canceled to preserve pointer capture. The trigger label and order ticket show the live gross reward-to-risk multiple (e.g. `1R`, `2R`, `0.5R`) only after both protection levels are explicitly revealed or edited, and only while both prices are valid. Manually editing an exit price in the ticket also reveals its chart line. When both explicitly set levels form a valid bracket for the opposite side, finishing a protection drag (or editing the ticket price) reverses the draft without moving the trigger, SL or TP. The Buy/Sell button, risk estimates and ticket update together; pending orders automatically choose the valid limit or stop-market type for the new direction, while market orders remain market orders. Escape during a drag restores its price rather than reversing the ticket. No order is placed until confirmed. The revealed draft TP and SL labels show the standalone order’s estimated net P&L instead of duplicate price text. These estimates include both fees and modeled slippage, use the same sizing as the ticket, and update when entry, protection, direction, or sizing changes. It uses the same validation, risk settings and order submission as the sidebar. The POSITION LONG/POSITION SHORT controls read TP, SL (when missing), live gross unrealized P&L in USDT, position label, and × to close 100% of the position. The position TP/SL labels display the estimated net result of the entire trade cycle if its remaining size exits at that price, including prior partial closes, paid and estimated exit fees, and stop-market slippage (assuming no gap). The estimates update while dragging; the price-axis label and existing cancel/drag controls remain available.

An open position displays a read-only gray BREAKEVEN price line. It marks the estimated market/stop trigger level where closing the remaining position would make the entire trade net zero, accounting for fees already paid, realized P&L from partial closes, the final exit fee, and market-exit slippage. It updates as the position changes and disappears when it closes. Gaps can produce worse fills; the line does not submit or move a stop.

Each trade retains its entry-plan ratio for Statistics and CSV exports. Additions use a quantity-weighted average of entry plans across that trade; changing or removing position protection does not rewrite the original plan. A combined trade has no defined ratio if an entry lacks a TP. This game shows the arithmetic mean of defined trade ratios, including the open position and excluding pending orders. Older records without this metadata show `—` and are excluded from averages.

Account statistics now appear in **This game**, without a separate turn panel. **Restart game** opens a confirmation dialog. Confirming cancels pending orders, closes any open position at the last visible price using normal execution costs, and saves the record in Statistics before resetting to zero trades with the configured starting balance. Restarted games are labeled in history and exports and share a ten-game browser history limit per mode. If data loading or saving fails, the current game remains available. An already completed, saved game is not archived again.

## Supported perpetual markets

| Symbol | Underlying reference | History begins |
| --- | --- | --- |
| BTCUSDT | Bitcoin | Jan 2022 (game history floor) |
| ETHUSDT | Ethereum | Jan 2022 (game history floor) |
| XAUUSDT | Gold | Jan 2026 |
| XAGUSDT | Silver | Jan 2026 |
| QQQUSDT | Nasdaq-100 ETF | Apr 2026 |
| SPYUSDT | S&P 500 ETF | Apr 2026 |

The metal and ETF-linked instruments use Binance perpetual prices, not spot-metal, ETF share, or CME futures prices. They trade around the clock, so the existing replay/accounting model is unchanged. The listing dates are maintained in `lib/markets.json` and shared by the browser and downloader.

`pnpm data:download` downloads all six markets by default and preserves previous manifests and validated archives. To add just the four new markets to an existing installation:

```sh
pnpm data:download --symbols=XAUUSDT,XAGUSDT,QQQUSDT,SPYUSDT
pnpm build
```

For Docker deployments, rebuild after pulling the updated project. The Docker data stage includes the shared market catalog. Older BTC-only or BTC/ETH data packs remain usable without redownloading or migrating existing files.

**Settings → Chart → Assets** lets you enable any combination of the six markets (all enabled by default; at least one required). New games, restarts and chart refreshes randomly select only enabled markets that can provide at least 500 historical candles plus a future candle at the chosen interval. Changes apply on the next chart and do not alter the current chart or saved trades. If none of the enabled markets has sufficient history, the game reports the issue instead of selecting a disabled market. For example, the new instruments do not yet qualify for the daily timeframe as of December 2026. They will automatically become eligible as more history is downloaded. Archive caches, API fallback, future replay, and source conversion metadata follow the selected symbol. Trade review and exports identify each trade's market, and the active chart stays blind. CSV exports report the asset quantity in `initial_quantity_asset`; the legacy `initial_quantity_btc` field is populated only for BTCUSDT.

After the game ends, **New game** appears in the game statistics panel, replacing **Restart game**. Revealed time-axis ticks use compact UTC times (`13:30`), day numbers, month names, or years according to zoom and date boundaries. The crosshair still shows the full UTC date and time, and active charts retain relative bar numbering.

Settings has four independently collapsible categories, all collapsed when opened: Trade (Starting balance, Risk per trade, Order fill sound), Chart (Candle interval, Assets), Mode (Challenge and Classic), and Appearance (Theme, Display size). Click a category title to expand or collapse it without discarding unsaved changes.

Starting balance is configurable in Settings → Trade as an integer from 10 to 100,000 USDT. Each new game captures that setting and carries its balance across all chart refreshes, even if Settings changes midgame. Refresh chart preserves the current game’s balance. Statistics, drawdown, return percentages, balance plots, PNG cards, and CSV exports use the captured starting balance. Both modes now share this setting. Older settings with separate balances migrate using the previously selected mode’s balance; existing saved games retain their original capital. Classic also captures its configured trade count (5–100, default 30); historical records without a target retain 30.

## Oscillators and measured-move tools

The Indicators menu toggles EMA 20, MACD (12, 26, 9), and RSI (14) independently. EMA remains on by default; MACD and RSI start hidden and appear in separate panes below price when enabled, sharing the chart’s time axis. Native pane separators can resize the panes. MACD includes an EMA signal line, a positive/negative histogram, and a zero guide. RSI uses Wilder smoothing, waits for 14 close changes, and shows 30/50/70 guides on a 0–100 scale; a completely flat input returns neutral RSI 50. Calculations use revealed closes only and update incrementally during replay. MACD values follow price normalization/reveal; RSI remains unchanged by price normalization.

Select **Fibonacci retracement** in the drawing toolbar, then click each of the two swing points. Levels are 0, 0.5, 1, 1.5, and 2 (0%, 50%, 100%, 150%, and 200%), extending right across the price pane. The first anchor is 0% and the second is 100%; 150% and 200% project beyond the second anchor in the direction you draw. Both upward and downward swings work. Retracements support moving the whole drawing, endpoint resizing, colors, hide/show, deletion, undo/redo, and cancellation using the existing drawing controls. Level prices stay normalized during play and show actual prices after the chart or game ends.

Select **Gann Box** and click two opposite corners of a price/time range. The five horizontal levels mark 0%, 25%, 50%, 75%, and 100% of the signed price swing (first anchor = 0%, second = 100%) and stop at the box’s time boundaries. Percentage labels appear when the box is large enough to keep them readable. Drag any of the four corner handles to resize, or drag a level to move the whole box. The existing drawing color, magnet, visibility, delete, undo/redo, and cancellation controls apply.

Select **Trend-Based Fib Extension** to project a second leg. Click A at the start of Leg 1, B at its end, then C at the end of the pullback. The dashed A–B–C path previews your anchors. Only levels 0 and 1 appear: **0 = C**, **1 = C + (B − A)**. The signed price distance handles both bullish and bearish moves. All three anchors support magnet snapping and independent edits; moving the whole drawing preserves its legs. Both measured-move tools support colors, hide/show, delete, undo/redo, and cancellation. Escape, switching tools, or opening the chart context menu discards an unfinished extension. Projections use price distance rather than horizontal time distance.

The magnet button displays **Off**, **Weak**, or **Strong** beside its icon. Its themed menu explains each mode, marks the selected mode, stays within the viewport, and supports arrow keys, Home/End, Escape, and outside-click dismissal. Drawing tools include a magnet selector: **Off** (desktop default), **Weak** (snap within 12 screen pixels with mouse/pen or 22 with touch), and **Strong** (snap to the nearest visible OHLC price on the candle nearest the pointer's horizontal position). The first touch drawing gesture selects Weak unless a mode was explicitly chosen; choosing Off always disables snapping. Snapping applies to placement, endpoint edits, and moves; moving a whole drawing preserves its shape. A ring marks the snapped anchor. Hold Ctrl/Command to temporarily enable strong snapping when off, or disable snapping when enabled. Only revealed candles in the price pane are eligible; empty future space and indicator panes are excluded. Indicator values are not snap targets.

## Challenge Mode

Select Classic or Challenge when starting a game, including after a completed game. The last selected mode is remembered. Settings shows the shared preferences (including starting balance and order-fill sound) and separate Challenge and Classic rule sections at the same level; both rule sections are always editable. Challenge defaults to:

- Static max drawdown: **3%**
- Realized profit target: **10%**

USDT thresholds are derived from the shared starting balance.

Both limits can be entered in percent or USDT. Changing either unit updates the other; changing the starting balance preserves percentages. Settings apply to the next game only. Challenge has no fixed trade count, time limit, daily limit or minimum trading days.

The drawdown floor is fixed to the initial balance, not a trailing high-water mark. Equity includes open-position P&L and paid fees. Every replay candle and fill checks the floor; every realized balance change (including partial closes) checks the net profit target. With OHLC candles, adverse movement is evaluated conservatively before favorable movement; a closer stop closes exposure before a deeper adverse wick, while gaps use the opening price. The floor is inclusive and takes precedence over a simultaneous profit target. Final settlement pays normal slippage and fees, so losses may exceed the configured limit. A passed/failed challenge automatically pauses playback, cancels pending orders, settles remaining exposure, captures the exit chart and saves the journal. Liquidation counts as failed; a restart before either limit is reached archives an abandoned challenge. End of downloadable history preserves the game when the chart is refreshed.

Statistics opens in a near-full-screen floating window with Back and Close controls kept visible in its header. The journal and individual game summaries use the same window; Back returns to the game list without closing it. On wide screens the game metrics and balance plot sit side by side, with the full-width closed-trade table below. Trade review opens expanded by default and scrolls with the window rather than inside a short vertical panel. Narrow screens stack the summary and keep the trade table horizontally scrollable. Statistics separates Classic and Challenge, retaining the ten newest saved games in each mode. Challenge records include configuration, outcome, peak-to-trough sampled equity drawdown, and the same trades, screenshots and export options as Classic. Pass rate excludes abandoned challenges; aggregated statistics describe the retained history. Older records are Classic. **Clear Statistics** requires confirmation and removes both modes' saved records and historical screenshots, while leaving settings, market data and any current active game intact.

## AI player (MCP)

The original browser trading game and AI sessions use the same `lib/engine.ts`, market replay and indicators. AI sessions have separate persistent server-side storage, and the MCP interface does not expose future candles, dates, source instruments or normalization factors. All trades are simulated.

### Self-hosted Docker

The existing web service remains unchanged when the optional MCP profile is disabled. To enable it, copy `.env.example` to `.env` if needed and set a random `MCP_TOKEN` of at least 32 characters (for example generate one with `openssl rand -hex 32`). Never commit the token.

```bash
docker compose --profile mcp up -d --build
```

The browser still uses port 3002. The Node MCP container binds port 3004 on localhost and stores independent sessions in the `mcp-data` volume (SQLite). It reads the web container's downloaded historical archives; if unavailable it requests public Binance archives. Use the example `deploy/host-nginx.conf` to proxy `/mcp` and `/api/ai/`. Use HTTPS end-to-end before exposing bearer credentials; do not send a bearer token over plaintext or a Cloudflare Flexible origin connection. MCP accepts `Authorization: Bearer <MCP_TOKEN>` and stateless JSON-RPC over HTTP, supporting both discovery and initialization. An MCP client must support bearer authentication; ChatGPT connection options depend on account/client support. Use `/healthz` on the container to check its status.

The **AI Games** link opens a read-only monitor of sessions. On self-hosted deployments the monitor prompts for the MCP token, held only in memory.
The monitor uses Lightweight Charts with EMA 20, relative bar numbers, live Buy/Sell fills (including additions and partial exits), and active entry/SL/TP lines. Its trade history opens the complete revealed replay chart and centers the selected trade's entry and exit, with all recorded executions and candles before and after the selected trade. Review never reveals unplayed candles or combines separate replay charts. The full-width monitor has an in-browser fullscreen chart mode and an auto-scale control; live charts restore automatic price scaling when a newly revealed candle would be clipped. The server appends normalized, revealed chart events transactionally with each session update, so the review is retained across chart refreshes, restarts and completed games. The archive is independent of the live 2,000-bar rolling window; historical charts can contain more bars. A chart can include multiple fills on the same revealed exit bar. No future candles, source instruments, dates, or normalization factors are exposed. AI sessions are paginated in the monitor.

Existing Docker databases are upgraded on startup; Sites applies the new D1 migration automatically. Older trades can be recovered only when the original unrefreshed chart still includes their entry and exit candles. Other older records remain visible but have no review chart. Review charts are reconstructed from OHLC and fills, not stored as image files.


### ChatGPT Sites

The same Next.js static export is embedded in a Worker alongside the same MCP protocol and engine. The Sites deployment uses independent D1 storage, platform-authenticated caller identity, and public historical archives fetched by the Worker. It has no connection to the Docker server. The Site's plugin is provisioned when publishing with the MCP capability.

```bash
pnpm install --frozen-lockfile
pnpm build:sites
```

Deploy `dist/server/index.js` using the Sites workflow and `.openai/hosting.json` (D1 binding `DB`, migrations in `drizzle/`). Private Sites provide signed-in user IDs for authorization. Do not copy the Site's project ID when creating a different Site.

### MCP tools

`start_game`, `list_games`, `get_game_state`, `resume_game`, `get_chart`, `next_bar`, `advance_until`, `place_order`, `modify_protection`, `cancel_order`, `close_position`, `refresh_chart`, `get_trade_history`, `get_statistics`, `finish_game`.

`advance_until` advances at most 20 candles, stopping on an execution, order trigger, specified price touch or terminal state. Optional `revision` rejects stale decisions and compare-and-swap prevents concurrent double advancement. State returns normalized prices, relative bar numbers, and already revealed candles only. The chart PNG is derived only from revealed candles. A new random chart can be loaded once flat with no pending orders. Game settings and execution behavior are shared with the existing engine.

`place_order` requires a non-empty `comment` (up to 1,000 characters): a brief decision summary, including the price-action setup and order/stop placement. `modify_protection` and `close_position` accept the same optional field for adjustments and full/partial exits. Comments are recorded when the action is submitted, not retrospectively; pending orders retain their rationale and placement bar when filled. The AI monitor's **AI comments** column and `get_trade_history` show the recorded decision history for each completed position cycle. System-triggered exits retain their original exit reason and older trades without comments display a dash. Existing clients must refresh their MCP tool schemas to include the new required argument.

### Share a Challenge chart with a seed

Every new random Challenge chart has a copyable seed in the right panel. Refreshing
a random Challenge creates a new seed without resetting the account. To replay a
shared chart, select Challenge on the prepare screen (or the next-game controls
after completing a game), paste the seed beside the start button, and confirm the
temporary balance, max drawdown and profit target. The same historical candle
range and normalization factor are restored; personal preferences and order risk
are unchanged. Seeded Challenges cannot refresh the chart. If the historical range
is exhausted without passing or failing, the seeded Challenge is archived as
abandoned. The seed and chart history are retained in the game record.

AI players can use the same seed via MCP:

```json
{"seed":"<copied seed>"}
```

Pass this object to `start_game` in Challenge mode. The seed overrides any
supplied chart, balance, drawdown and target values; `place_order` risk and
leverage remain caller-controlled. `get_statistics` and game state include the
current seed and chart seed history; `refresh_chart` rejects seeded Challenges.

New seeds are compact Base64URL binary configurations (typically 46 characters),
with an internal version and no visible prefix. Older PA1- seeds are still accepted.
The asset remains hidden in the confirmation and active challenge parameters.
Seeds are portable configurations, not security tokens. They encode
historical market identifiers and an initial candle fingerprint to detect data
changes. Both runtimes need the corresponding Binance historical data. If it is
missing or the initial candles differ, the game rejects the seed instead of
substituting a random chart. Future historical provider revisions may still
affect replay. Friendly competitions rely on players not decoding the seed to
look ahead.
