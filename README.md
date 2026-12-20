# LogStream 50K — Zero-Jank Virtualized Terminal

A vanilla HTML/CSS/JS log inspector that renders **50,000 initial logs** and streams **~25 new logs/second** while keeping the DOM capped at **<= 60** `.log-row` elements.

## Features

- **Virtualized list (windowed rendering):** Only the visible row slice is in the DOM. A spacer element preserves real scroll height.
- **Hard DOM cap:** `MAX_DOM_ROWS = 60` is enforced in range math and by a final DOM trim guard. The stats bar reports the actual rendered `.log-row` count.
- **Live stream:** 50,000 historical logs generated on load, then ~25 logs/sec appended in small batches.
- **Pause/Resume:** Toggles the generator stream without creating duplicate timers.
- **Live stats bar:** Total Logs, Filtered Count, Active DOM Nodes, and stream state.
- **Level filtering:** ALL / INFO / WARN / ERROR / DEBUG (applies to historical and incoming logs).
- **Keyword search:** Case-insensitive match highlighting, match count (`current / total`), Next/Previous navigation.
- **Jump-to-match:** Next/Prev selects a match relative to the current viewport (or wraps), then scrolls the virtual viewport directly to the target row.
- **Sticky auto-scroll:** When pinned to bottom, new logs keep the view pinned. Scrolling up unpins and shows a "Jump to Latest" button.
- **Safe rendering:** Log text is rendered with `textContent` / DOM nodes (no `innerHTML` for log data).
- **No dependencies:** Pure Vanilla HTML, CSS, and JavaScript.

## Run locally

This is a static app. Open `index.html` in a browser, or serve the folder:

```bash
# Python
python -m http.server 8000

# Node (if available)
npx serve .
```

Then visit `http://localhost:8000`.

## Project structure

```
.
├── index.html      # Semantic dashboard layout
├── styles.css      # Terminal UI, fixed 28px row height, responsive layout
├── generator.js    # Log data generator + streaming API
├── app.js          # Virtualization, filtering, search, auto-scroll
└── README.md
```

## Virtual scrolling architecture

- **Fixed row height:** `ROW_HEIGHT = 28` (constant). This makes scroll math O(1) and keeps row positions deterministic.
- **Spacer:** `#spacer` height is set to `viewLogs.length * ROW_HEIGHT`, so the native scrollbar represents the full filtered dataset.
- **Visible range:** `getVisibleRange()` computes `start/end` from `viewport.scrollTop`, adds overscan, then clamps the count to `MAX_DOM_ROWS` (60). It also clamps the start when near the end of the list.
- **Positioning:** The row container (`#rows`) is translated with `transform: translateY(offsetY)` where `offsetY = start * ROW_HEIGHT`.
- **Render scheduling:** Scroll/input/stream updates call `scheduleRender()`, which batches work with `requestAnimationFrame` (`render()`).

## Reusable row pool and 60-node DOM cap

- `rowPool` stores reusable row elements created by `createRowElement()`.
- `ensurePoolSize(n)` grows the pool only when needed. It also removes extra attached children from `#rows` when the visible count shrinks.
- `render()` updates existing pooled nodes in place (`updateRow()`), reusing DOM nodes instead of recreating rows on every scroll.
- `updateRow()` updates text/classes only when values change and only re-renders message highlight nodes when the `(log.id, searchTerm)` key changes.
- **Hard cap guarantee:**
  1. `getVisibleRange()` clamps `visibleCount` to `MAX_DOM_ROWS` regardless of viewport size/zoom.
  2. `render()` clamps `count` again and trims extra attached `.log-row` nodes (`while (rowsEl.children.length > MAX_DOM_ROWS) ...`).
  3. The "Active DOM Nodes" stat is taken from `rowsEl.children.length` (the real rendered row count).

## Programmatic vs. user scrolling

- `programmaticScroll` is a counter (not a boolean) to handle overlapping programmatic scroll actions safely.
- `beginProgrammaticScroll()` increments the counter before setting `viewport.scrollTop`; `endProgrammaticScroll()` decrements it on the next animation frame.
- `onScroll()` ignores pin/unpin decisions while `programmaticScroll > 0` (it still schedules a render). This prevents auto-scroll/jump scroll from being misinterpreted as user scrolling.
- For real user scrolls, `onScroll()` compares `getMaxScrollTop() - viewport.scrollTop` to a small threshold (`ROW_HEIGHT * 2`). If the user scrolls above that threshold, auto-scroll is unpinned and "Jump to Latest" appears. Scrolling back near the bottom re-pins.
- Incoming batches (`handleIncomingBatch()`) append data to `allLogs` and to `viewLogs` only when the active level filter matches. If pinned, the spacer height is updated and the viewport is scrolled to bottom; if unpinned, only a render is scheduled so the user's position is not moved.

## Filtering, search, and match navigation

- **Filtering:** `rebuildView()` rebuilds `viewLogs` from `allLogs` based on the active level. Incoming logs are appended incrementally with the same filter rule.
- **Filter anchor preservation:** When changing level while unpinned, the code captures the current top visible log ID and pixel offset, rebuilds the filtered view, then restores to the same log (by ID) if it still exists. This avoids jumping to an unrelated row when numeric indices shift.
- **Search:** `rebuildMatches()` scans `viewLogs` and stores matching *filtered-view indices* in `matchIndices`. Search is case-insensitive and checks timestamp, level, service, and message.
- **Next/Previous Match:** `jumpToMatch(direction)` uses `matchIndices` (indices into `viewLogs`, not `allLogs`). If no active match is selected, it picks the next/previous match relative to the current viewport start. It wraps around at both ends.
- **Exact scroll position:** `scrollToIndex(index)` computes  
  `targetTop = index * ROW_HEIGHT - (viewportHeight / 2) + (ROW_HEIGHT / 2)`  
  then clamps it to `[0, getMaxScrollTop()]` and sets `viewport.scrollTop`. Because row height, spacer height, and row offsets all use the same fixed `ROW_HEIGHT`, the target log aligns correctly in the virtualized view.

## Generator notes

- `generateInitialLogs(count)` creates 50,000 logs with sequential IDs and deterministic 10ms spacing.
- `startLogStream(onBatch, options)` emits batches on an interval (default config yields ~25 logs/sec). It guards against duplicate timers when started multiple times and supports `stop()`/`start()` for pause/resume.
- Log messages include request/latency fields and error codes for ERROR logs; values are generated with explicit numeric ranges.

## Manual verification checklist

- [x] 50,000 logs load on startup (implemented)
- [x] ~25 logs/sec stream appended (implemented)
- [x] Pause/Resume toggles stream (implemented)
- [x] DOM row cap <= 60 enforced in code (not browser-verified in this environment)
- [x] Virtual scroll uses spacer + translated slice (implemented)
- [x] Sticky auto-scroll when pinned (implemented)
- [x] Scroll-up pauses auto-scroll and shows Jump to Latest (implemented)
- [x] Level filter applies to historical + incoming logs (implemented)
- [x] Keyword search highlights + match count + next/prev jump (implemented)
- [x] No `innerHTML` for log data (implemented)

## Notes / screenshot

Add a screenshot or short screen recording here (e.g. `./screenshot.png`) showing:
- the stats bar (Total / Filtered / Active DOM Nodes)
- the virtualized log viewport
- a search match + Jump to Latest button state

Example:

```md
![LogStream 50K screenshot](./screenshot.png)
```
