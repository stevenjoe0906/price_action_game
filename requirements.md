# Price Action Training Game

This specification incorporates the decisions agreed on October 20, 2026. The implementation and README document execution details.

## Platform and data

- A browser-based website optimized for desktop, also usable on smaller screens. Use the full page width, a chart-first viewport-height layout, and a focused expand-chart mode.
- Next.js, TypeScript, React, pnpm; Docker is optional.
- All trading and accounting run locally in the browser. No application backend, authentication, or API keys.
- Free Binance USD-M perpetual OHLC data for BTCUSDT, ETHUSDT, XAUUSDT, XAGUSDT, QQQUSDT and SPYUSDT. The metal and ETF-linked series are perpetual prices, not underlying exchange-market prices. TradingView Lightweight Charts renders the chart; it does not supply the market data.
- Prefer an installed static historical-data pack, downloaded from Binance's public monthly archive. Support direct free Binance REST access when no pack exists. Network failures must be visible; never invent substitute candles.
- Historical pack setup is a download script, not a running backend. Serve the generated static website on localhost or the user's server.

## Game and trades

- A game starts with a configurable **10–100,000 USDT integer** balance (default 10,000), carrying across every chart refresh.
- Classic Mode ends after **5–100 fully closed position cycles (default 30)** or immediately on liquidation. Partial closes and additions belong to the same trade; unfilled/canceled orders count as zero. A reversal completes the old trade; the configured final exit cancels remaining orders and prevents a new position, including the excess of a reversal.
- Initially show no chart; provide Start New Game. Each new chart randomly selects among enabled markets with enough data for the configured interval, then chooses a random historical start at or after **2022-01-01 00:00 UTC** or the instrument's listing date, whichever is later, before the latest available fully closed candle. Load 500–1,500 initial candles and normalize their final close to 100. Keep dates and the symbol hidden during active replay; reveal actual values when the chart or game ends.
- **Refresh chart** is unlimited and available only when there is no position or pending order and the game is unfinished. Refreshing preserves balance, fees, trades and accumulated journal images, resets chart drawings and fills displayed on the chart, and does not count as a trade. A failed data load leaves the current chart intact.
- No fixed future-candle limit. Reaching the last available closed candle cancels pending orders and closes the position at the last visible price with normal execution costs. Refresh to continue unless the game has finished.
- Capture the visible chart automatically after every full position exit (manual, stop loss, take profit, reversal, forced exit, liquidation). Pause replay while the exit candle and annotations render. Include the price and time axes, candles, indicators, drawings, text, arrows, visible fill markers, chart header and visible chart toolbar. Do not capture future candles. Exits on the same revealed candle share its chart image. Store PNG blobs in IndexedDB and link to trades; if capture/storage fails, preserve the trade and report image availability.
- Statistics lists completed trades with chart preview and PNG download. Provide **Export journal (ZIP)** with summary.csv, trades.csv, journal.json and available chart PNGs named by trade number and ID. Include per-trade market, interval, normalization factor, opened/closed time, P&L, fees, balance after exit, and screenshot filename; identify missing images. Retain the last ten saved game summaries per mode and support legacy records without screenshots. Unfinished games use the automatic local recovery checkpoint described below.

## Chart controls

- Play/pause, default one candle per second.
- Speeds: **1x, 2x, 5x, 10x, 20x**.
- Next reveals one candle immediately; holding Next or Right Arrow repeats at the selected replay speed, matching Play (1× = one candle per second). Releasing stops it.
- Space toggles playback; controls do not interfere with typing in inputs.
- Show draggable entry, SL, and optional TP lines after Start Trading. Support dragging anywhere along the line or from its right-side control label when draggable, with live line, price-axis label, and input updates. While hovering over a line dragger or its editable label, or actively dragging an order line, hide the horizontal crosshair price guide and its price label; keep the order line and vertical bar guide visible. Restore the price guide after leaving the dragger when no order drag is active. Label dragging must preserve the grab offset, support mouse/touch and keyboard price adjustment, and leave × and add-protection buttons independent. Read-only entry labels remain read-only. Pause replay while dragging, validate protection on release, and let Escape cancel.
- Permit zooming and panning. Future candles must not affect the visible chart or its price scale.

## Chart context menu

- Right-click during an active chart to prepare orders at the clicked chart-price level. Above market: sell limit, buy stop-market, buy stop-limit. Below market: buy limit, sell stop-market, sell stop-limit.
- Selecting an item opens the ticket and sets direction, order type, entry/trigger, and a stop-limit limit when applicable. Leave both SL and TP unset. Do not submit automatically; allow order submission with either or both protection prices unset.
- Stop-limit orders activate on trigger and then fill only at their limit or better. Gap triggers can remain unfilled. Size/reserve margin from the limit, expose the limit field, and show triggered status in pending orders.
- Hide the symbol in the menu, pause replay, dismiss with Escape/outside click, and keep the menu inside chart bounds.

## Drawing toolbar

- Provide a free custom toolbar on the chart: select, trendline, ray, horizontal/vertical lines, rectangle, filled rectangle, Fibonacci retracement, trend-based Fibonacci extension, Gann Box, text annotations, up/down arrow markers, and a percentage/price-change ruler.
- Desktop and pen use click-to-place for every anchor with live cursor preview; mouse/pen release never completes new drawings. Touch supports separate taps, and a deliberate swipe completes a two-anchor drawing on release. A swipe sets A–B for trend-based extension; C remains required. Touch anchor placement can be refined by holding/dragging before release. Preserve dragging for existing drawing movement and endpoint editing, and allow touch to grab an unselected stroke near an endpoint to resize that endpoint.
- During a touch drawing drag, display a 3× magnifier of nearby revealed candles with a reticle at the actual preview anchor (including grab offset, snap and constraints), or the translated grab point for whole-object movement. Position it away from the finger and inside the price pane; dismiss on release, cancellation, lost capture, or blur. Draw the reticle behind the candlesticks to preserve full visible wicks; reserve a separate price footer outside the magnified plot. Respect the chart theme and normalized price display. Suppress native touch callouts and trading context menus on active drawing gestures, including delayed synthetic contextmenu events; preserve the menu on blank chart space and deliberate desktop right-clicks.
- Hold Shift while drawing a trendline or editing its endpoints to constrain it horizontally or vertically relative to the opposite anchor. Choose the closer axis in screen pixels. Support click-to-place anchors and endpoint dragging, preview updates on Shift press/release without pointer movement, and exact final coordinates. Shift always locks ray placement and endpoint editing horizontally. Provide a persistent H toggle beside the trendline/ray tools, initially off, which forces horizontal placement/resizing for either tool on touch or desktop; toggle again for free placement. Preview updates immediately when the toggle changes and remains exact on release. Axis constraints take priority over magnet attraction; whole-object moves preserve geometry and other drawing tools are unaffected.
- Include a separate filled rectangle with a translucent amber default background, no border, and editable colors; retain the outlined rectangle.
- Keep drawings anchored to chart coordinates through pan, zoom, resize, and candle replay. Drawings must not influence orders or expose future candles.
- Support hide/show, delete/clear, undo/redo, cancellation, reset view, and chart expansion. Drawings reset with a new chart.
- This is a custom toolbar on Lightweight Charts; the proprietary TradingView Advanced Charts toolbar is not a dependency.

## Execution markers

- Draw each buy as a green circular B below its execution candle's low and each sell as a red circular S above its execution candle's high. Keep a visible wick gap and place the execution price beneath B / above S. Use the actual fill direction, including exits and partial exits, and the same normalized/revealed price format as the chart. Stack multiple same-side executions of one bar. Anchor markers to the main plot, keep chart gestures unobstructed, and include them in exit screenshots.

## Orders, risk, and position management

- Order tabs: Stop market, Stop limit, Market, Limit. Default new/reset tickets to Stop market; support long and short directions.
- **SL and TP are optional** for all order types. Once filled, position SL and TP can each be canceled, re-added, or modified. Liquidation remains active without SL.
- Calculate quantity automatically with SL: **account balance x risk percentage / absolute entry-to-SL distance**. Without SL: **account balance x editable margin allocation percentage x leverage / sizing entry**. Initialize margin allocation from the configured risk percentage for each ticket, but do not describe it as a loss cap. Do not include fees or slippage in the risk budget; market sizing uses the executable slipped entry.
- Users cannot directly edit quantity. Default risk **1%**, adjustable in settings.
- Cross margin only; leverage choices **2x, 3x, 5x, 10x**.
- Reject and warn when an order exceeds available margin. Reserve margin conservatively for pending orders and recheck at execution.
- Hold only one net directional position. Opposite orders first reduce/close it, then open the excess in the opposite direction.
- Adding in the same direction uses weighted average entry and the latest order's SL, TP, and leverage for the combined position.
- Manual closes: **25%, 50%, 75%, 100%** of the remaining position.
- Modify SL and TP by dragging chart lines or entering prices. Moving SL farther away is permitted.
- Show side, leverage, quantity, unrealized PnL, entry, last, liquidation, SL, and TP.
- Show pending orders with cancellation controls, and executed-fill history.

## Simplified execution

- Fee: **0.05%** per executed fill, maker and taker, deducted from balance immediately.
- Adverse slippage: **0.01%** for market and stop-market execution, including SL and forced/manual exits. No market slippage on limit/TP fills.
- Omit funding payments.
- **SL first** when a candle touches both SL and TP. Newly filled entries use the entire candle range conservatively because the true intrabar path is unknown.
- Opening gaps fill stops at the worse opening price; limits may receive opening-price improvement.
- A documented simplified cross-margin liquidation model is acceptable: fixed **0.5% maintenance margin**, candle price instead of mark price, no exchange margin tiers. Liquidation ends the game.

## Settings and persistence

- Starting balance: shared integer from 10 to 100,000 USDT (default 10,000). Legacy independent balances migrate from the previously selected mode. Changes apply to the next new game or restart; the current game retains its captured starting balance.
- Classic trade count: integer from 5 to 100 (default 30), captured at game creation and saved with the summary.
- Risk default 1%; intervals: **5m, 15m, 30m, 1h, 4h, 1d**, default 5m.
- New interval selection applies to the next chart, without replacing an active chart mid-position.
- Provide a persistent Light/Dark switch affecting the interface, native chart, and drawing colors.
- Provide readable default typography and persistent -50%, -30%, -15%, default, +15%, +30%, and +50% display-size preferences, including chart labels.
- Save settings and at most **10 completed-game summaries** in local browser storage.
- **Automatically save one unfinished game locally** after each committed engine action, revealed candle, or annotation change. Restore it paused after browser reload, including game mode/rules, balance, fees, drawdown, positions, pending orders, fills, trades, screenshot references, current visible chart and annotations with undo/redo history. Do not persist unrevealed candles. Refresh chart preserves the account and resets the chart checkpoint; completion/restart archives with a stable game ID and Give up removes the checkpoint. Ignore an already archived checkpoint, reject damaged/incompatible data, and visibly warn on storage failure. Recovery is browser-local, not multi-tab synchronization.

## Layout and statistics

- Left column: chart above a scrollable orders/activity panel. Right column: order ticket, position management, and game statistics. Both columns fill the remaining browser height; use natural header/statistics heights rather than fixed viewport offsets. Resize automatically, with independent scrolling for overflow and stacked columns on narrow screens.
- One statistics strip contains balance, game realized/unrealized PnL, trade count/progress, win rate, closed trade count, and fees. Do not show a separate progress area.
- Settings and summary/history controls in the header. Remove the page footer; show simulated-execution/slippage/no-funding information read-only inside Settings. Preserve the native TradingView chart logo and include an attribution link in Chart help.
- Summary: final balance, net return, win rate, fees, profit factor, trade-close balance plot and results, and closed-trade review. The Statistics journal and game detail share a near-full-screen floating modal; keep the compact Back button (detail only) and Close in its non-scrolling header. The content scrolls independently; wide screens place the metrics beside the balance plot with a full-width trade table below, while narrow screens stack the overview. Open trade review by default and remove the short inner vertical table limit; allow horizontal scrolling on narrow screens. Other dialogs retain their existing sizes.
- Fully closed position cycles count as trades; partial closes remain in the same trade. Win rate uses net results after fees. Label drawdown as measured at trade close.

- On desktop, both columns must fill the remaining viewport height before and during games. Initial activity height is 400px (reduced only when the viewport is too short); the chart takes the rest. Dragging changes the split without moving either column’s bottom. Contain empty/loading/chart overlays within their pane. A draggable horizontal divider between the chart and Orders & activity lets users adjust their heights, with minimum pane heights, keyboard adjustment, Escape cancellation, and double-click/Enter reset. Keep the split across chart refreshes in the current page session and adapt it to window resizing.

- Order ticket cancel: × on the draft entry/trigger line and ticket header hides all draft lines and resets the ticket, leaving submitted orders and positions intact. Successful submission also resets the ticket.
- Display every pending entry and attached SL/TP on the chart, with order ID, side, type, quantity, and any stop-limit limit price. An entry-line × cancels that pending order and removes its lines. Show one weighted average entry line for the net position.
- Position SL/TP each cover the full remaining position; newest same-direction fill replaces both. Allow independent cancellation from chart/sidebar, re-adding via price fields, and modification through fields or dragging. Users can cancel or add SL after execution independently of entry sizing.

- Missing position exits expose Add SL/Add TP in the padded sidebar and SL/TP buttons beside the average-entry chart label. Leave missing protection prices unset until explicitly chosen, with inline directional validation against the current market and without submitting a new entry. Chart text and action buttons must occupy separate non-overlapping slots outside the price axis.

- Draft TP/SL prices start unset and chart lines hidden. Small TP and SL handles on the entry/trigger line place levels only on a deliberate drag or explicit keyboard edit; a tap leaves an unset level blank. Manual input is supported; cancellation restores the pre-drag value and visibility. Hide each trigger-line handle once its own exit line is revealed with a drawable price, allowing edits directly on that line; clearing the price restores its handle. Keep an active launch handle mounted until drag release or cancellation. Show the live planned gross reward-to-risk multiple (e.g. 2R, 0.5R) on the trigger label and order ticket only once both levels have been explicitly set and are valid; manual ticket edits also reveal that level. Keep net P&L estimates on revealed exit lines. After both explicitly set prices form a valid opposite-side bracket, committing a draft protection edit/drag automatically reverses the draft side without resetting its trigger/SL/TP; choose a valid pending limit or stop-market type for the new direction, retaining market orders. Canceled drags and placed orders/positions never auto-reverse. Position controls are ordered TP, SL, floating P&L, POSITION LONG/SHORT label, close. Missing open-position TP/SL handles also launch deliberate drags with a live P&L preview; commit only a valid release relative to current price. Tapping or canceling keeps protection unset; sidebar Add focuses the input without prefilling a price.

- Position SL/TP action labels must track live drag previews on every pointer move and restore on cancellation, matching the native line and price field. Use a faint neutral current-price guide, distinct from order/protection lines in both themes. Play and held Next/Right Arrow share the selected 1×–20× multiplier, including speed changes during a hold; Next still advances immediately on press.

- Use a linear price scale and uniform native time-tick distribution; retain axis-aligned adaptive grid lines when zooming.
- Add an Indicators control with EMA 20 enabled by default and a show/hide checkbox. Calculate from revealed closes only, update incrementally during replay, and rebuild on chart changes. No TradingView.com indicator catalog or Pine integration is required.
- Add independent MACD (12, 26, 9) and Wilder RSI (14) checkboxes, initially hidden. Use separate resizable panes on the shared time axis; MACD includes signal and histogram, RSI uses 30/50/70 guides and a 0–100 scale. Calculate only from revealed closes.
- Fibonacci retracement uses two anchors, supports both swing directions, and displays 0/50/100/150/200% levels extending right within the price pane. Reuse drawing move/resize/color/hide/delete/undo/redo/cancellation controls. Reveal actual level prices only after the chart or game ends.
- Gann Box uses two opposite anchors and bounded horizontal price levels at 0/25/50/75/100% from the first to the second anchor, with compact percentage labels when space permits. All four corners resize the box; dragging a level moves it. Reuse existing drawing interactions, magnet and history.

## Issue #9 interface refinements

- Keep the Blind mode tooltip above the OHLC row and chart, with keyboard-focus support.
- Put Restart game and New game below the sidebar game statistics on every device.
- Playback toolbar order: Play, Next, Speed, Refresh chart, question-mark Chart help button. Replace the chart-footer row with the help dialog.
- Only on touch-capable devices, initially hide Orders & activity and provide a Chart/Orders & activity switch at the right of the replay toolbar. Keep that toolbar visible in either pane and preserve chart/drawing state. Keep the existing draggable split on mouse-only computers regardless of viewport width.

## Installable web app

- Provide a statically exported web-app manifest with standalone display mode, root scope/start URL, 192px/512px PNG icons, a maskable icon, and Apple home-screen metadata/icon.
- Support installation through compatible Android, iPad, and desktop browsers over HTTPS. Browser support determines whether installation produces a standalone app or a normal shortcut.
- Retain free screen rotation, pinch zoom, and existing touch layout. Installation does not add offline caching or active-game persistence.

## Issue #10 chart and compact controls

- Match Refresh chart to Next's outlined style and the speed dropdown to its border; make Chart help a ghost icon button.
- Use one compact statistics row labeled Progress, Balance, PnL, uPnL, Win rate, Trades, Fees. Remove the progress bar and horizontally scroll the row on narrow screens.
- Allow vertical and horizontal plot dragging from the first drag without manually dragging the price axis. Reset view restores automatic fitting.
- On touch, a plot tap shows persistent price/bar crosshairs and changes dragging to crosshair inspection. A second tap hides the guides and restores ordinary panning. Keep drawing/order editing, mouse crosshairs, and multi-touch gestures separate from tap detection.

## Drawing magnet

Provide Off (desktop default), Weak, and Strong modes in the drawing toolbar. Use an icon-plus-mode button and a themed menu with full mode names, descriptions, and a selected checkmark. The menu must escape the toolbar scroll container, remain inside the viewport, support keyboard navigation and Escape, and dismiss on outside click. Weak snaps within 12 screen pixels for mouse/pen and 22 for touch. Default to Weak upon the first touch drawing interaction unless the user has explicitly chosen a mode (including Off); Strong selects the nearest visible OHLC value of the candle nearest the pointer horizontally. Use only revealed candle data in the price pane. Apply snapping to all drawing tools during creation and anchor editing; translate whole drawings without changing their shape. Show a ring at the snapped anchor. Ctrl/Command temporarily toggles snapping (Strong when Off). Leave empty chart space unsnapped. Indicator snapping is outside this feature's scope.

## Measured-move extension

- Provide Trend-Based Fib Extension with exactly 0 and 1 levels. Click A (start of Leg 1), B (end of Leg 1), C (end of pullback). Preview the dashed A–B–C path and levels while choosing C.
- Level 0 is C. Level 1 is C + (B − A), using signed price distances for bullish and bearish projections. Retracement uses first anchor = 0, second anchor = 1, and its 2 level projects an equal range beyond the second anchor: A + 2 × (B − A).
- Snap every anchor with the drawing magnet. Support independent A/B/C edits, whole-object movement preserving all anchors, colors, visibility, deletion, undo/redo, and cancellation. Commit all three anchors as one undoable drawing only after C is confirmed. Hide real prices until the chart or game ends.


## Floating toolbar and daily annotations

- Use a horizontal floating drawing toolbar with a dedicated mouse/touch drag handle. Save its position in browser storage, constrain it to the price pane, and re-clamp after chart/toolbar resizing. On narrow charts, scroll the tools horizontally with the handle accessible. Support arrow-key repositioning, Home/double-click reset, and Escape/pointer-cancel/blur rollback of a toolbar drag.
- Text: click to anchor, enter multiline text (maximum 500 characters), and save. Edit through double-click, double-tap, or the selected-text toolbar action. Dragging must still move the annotation without opening the editor. Ctrl/Command+Enter saves and Escape cancels. Text defaults to 24px black type on a persistent opaque pink background fitted to its rendered bounds. Text is plain text, never HTML. Cancelled or empty edits must not create history entries.
- Each drawing type independently remembers its explicitly chosen color during the current chart session. Text defaults to black, up/down arrows to green/red, filled rectangles to amber, and all other tools to blue. Changing one type’s color must not change another type’s color. Selecting a drawing shows its color without overwriting the preference; a recolor updates only that drawing and its type’s preference. Canceling a text edit preserves its original color and preference.
- Arrow Up and Arrow Down: one-click placement with the tip at the anchor. Use a single movable anchor and screen-sized solid glyphs, green by default for up arrows and red for down arrows; retain custom recoloring. All new annotations support magnet snapping, move, color, hide/show, delete, undo/redo, and existing chart reset behavior.

## Challenge Mode v1

- Select Classic or Challenge at the new-game action, not in Settings. Both mode-specific settings sections are independently editable within the Mode category; game-specific rules apply only to the next game. Preserve Classic behavior and classify legacy records as Classic.
- Settings contains four independently collapsible categories, all collapsed when the dialog opens: Trade (starting balance, risk per trade, order fill sound), Chart (candle interval, assets), Mode (Challenge and Classic), Appearance (theme, display size). Click the category title to toggle; preserve edits when collapsed and show invalid-category indicators while saving is disabled. Starting balance defaults to 10,000 USDT. Assets are a shared multi-select checkbox preference, defaulting to all six with at least one required. Save locally; apply only when loading the next chart (including refresh, restart and new games), preserving active replay and recorded trades. If no enabled asset has enough history, report an error rather than use a disabled asset. Classic has a trade count setting (5–100, default 30); Challenge has static maximum drawdown 3% and target profit 10% by default. Threshold amounts are derived from the shared starting balance. Max drawdown and target profit have editable percent and USDT fields synchronized both ways; balance edits preserve percentages.
- Failure when equity (balance plus unrealized P&L, including paid fees) reaches or falls below the initial balance minus max drawdown. Evaluate fills and candle extremes conservatively, respecting closer protective exits and gaps.
- Pass when realized balance including trading fees reaches or exceeds starting balance plus target profit. Failure takes precedence if both conditions are met at the same event. No trade count cap, time limit, daily limit or consistency rules.
- On completion stop replay/held stepping, cancel orders, close remaining exposure with normal execution costs, capture exit chart, and save exactly one summary. Liquidation fails; restart archives an abandoned challenge unless settlement triggers an outcome. Refresh chart preserves balance and rules.
- Statistics has separate mode lists, Challenge pass/fail/abandoned counts, pass rate (excluding abandoned), average trades to pass, max sampled equity drawdown and the existing journal/trade screenshots/CSV/card exports. Retain the latest ten per mode. Export configuration and outcome alongside the existing data.
- Clear Statistics requires explicit confirmation and clears all saved statistics, trade records, and historical chart screenshots for both modes. Keep preferences, market archives and current active-game data.
