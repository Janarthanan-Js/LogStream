
(function () {
  "use strict";

  // --------------------------------------------------
  // Configuration
  // --------------------------------------------------

  var ROW_HEIGHT = 28;
  var OVERSCAN = 4;
  var MAX_DOM_ROWS = 60;
  var INITIAL_COUNT = 50000;
  var BATCH_PER_SECOND = 25;
  var SPARKLINE_SECONDS = 30;

  // --------------------------------------------------
  // Application state
  // --------------------------------------------------

  var allLogs = [];
  var viewLogs = [];
  var matchIndices = [];
  var currentMatchPos = -1;

  var activeLevel = "ALL";
  var searchTerm = "";
  var searchLower = "";
  var regexMode = false;
  var searchRegex = null;
  var searchErrorMessage = "";

  var pinnedToBottom = true;
  var programmaticScroll = 0;
  var rafPending = false;

  var stream = null;
  var paused = false;
  var rowPool = [];

  // --------------------------------------------------
  // Sparkline state
  // --------------------------------------------------

  var errorSparkline = document.getElementById("errorSparkline");
  var errorSamples = [];
  var currentSecond = Math.floor(Date.now() / 1000);
  var currentSecondErrors = 0;
  var sparklineTimer = null;

  // --------------------------------------------------
  // DOM elements
  // --------------------------------------------------

  var viewport = document.getElementById("viewport");
  var spacer = document.getElementById("spacer");
  var rowsEl = document.getElementById("rows");

  var jumpBtn = document.getElementById("jumpBtn");

  var pauseBtn = document.getElementById("pauseBtn");
  var pauseBtnLabel = document.getElementById("pauseBtnLabel");
  var liveDot = document.getElementById("liveDot");

  var statTotal = document.getElementById("statTotal");
  var statFiltered = document.getElementById("statFiltered");
  var statDom = document.getElementById("statDom");
  var statStream = document.getElementById("statStream");

  var matchCountEl = document.getElementById("matchCount");
  var searchInput = document.getElementById("searchInput");
  var regexBtn = document.getElementById("regexBtn");
  var searchErrorEl = document.getElementById("searchError");

  var prevMatchBtn = document.getElementById("prevMatchBtn");
  var nextMatchBtn = document.getElementById("nextMatchBtn");

  var viewportMeta = document.getElementById("viewportMeta");
  var footerHint = document.getElementById("footerHint");

  // --------------------------------------------------
  // Utilities
  // --------------------------------------------------

  function formatNumber(n) {
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // --------------------------------------------------
  // Search pattern handling
  // --------------------------------------------------

  function updateSearchPattern() {
    searchRegex = null;
    searchErrorMessage = "";

    if (!searchTerm) {
      showSearchError("");
      return true;
    }

    if (regexMode) {
      try {
        searchRegex = new RegExp(searchTerm, "i");
      } catch (error) {
        searchErrorMessage = "Invalid regex: " + error.message;
        showSearchError(searchErrorMessage);
        return false;
      }
    }

    showSearchError("");
    return true;
  }

  function showSearchError(message) {
    if (searchErrorEl) {
      searchErrorEl.textContent = message;
    }

    if (searchInput) {
      searchInput.setAttribute(
        "aria-invalid",
        message ? "true" : "false"
      );
    }
  }

  // --------------------------------------------------
  // Filtering and searching
  // --------------------------------------------------

  function matchesFilter(log) {
    return activeLevel === "ALL" || log.level === activeLevel;
  }

  function matchesSearch(log) {
    if (!searchTerm || searchErrorMessage) {
      return false;
    }

    var fields = [
      log.message,
      log.service,
      log.level,
      log.ts
    ];

    if (regexMode) {
      if (!searchRegex) return false;

      for (var i = 0; i < fields.length; i++) {
        searchRegex.lastIndex = 0;

        if (searchRegex.test(String(fields[i]))) {
          return true;
        }
      }

      return false;
    }

    for (var j = 0; j < fields.length; j++) {
      if (
        String(fields[j])
          .toLowerCase()
          .indexOf(searchLower) !== -1
      ) {
        return true;
      }
    }

    return false;
  }

  function rebuildView() {
    if (activeLevel === "ALL") {
      viewLogs = allLogs.slice();
    } else {
      viewLogs = [];

      for (var i = 0; i < allLogs.length; i++) {
        if (allLogs[i].level === activeLevel) {
          viewLogs.push(allLogs[i]);
        }
      }
    }

    rebuildMatches();
  }

  function rebuildMatches() {
    matchIndices = [];
    currentMatchPos = -1;

    if (!searchTerm || searchErrorMessage) {
      updateMatchCount();
      return;
    }

    for (var i = 0; i < viewLogs.length; i++) {
      if (matchesSearch(viewLogs[i])) {
        matchIndices.push(i);
      }
    }

    updateMatchCount();
  }

  function appendToView(logs) {
    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];

      if (!matchesFilter(log)) continue;

      viewLogs.push(log);

      if (searchTerm && matchesSearch(log)) {
        matchIndices.push(viewLogs.length - 1);
      }
    }
  }

  function updateMatchCount() {
    var total = matchIndices.length;

    var current =
      currentMatchPos >= 0 && currentMatchPos < total
        ? currentMatchPos + 1
        : 0;

    matchCountEl.textContent = current + " / " + total;
  }

  // --------------------------------------------------
  // Statistics
  // --------------------------------------------------

  function updateStats(renderedCount) {
    statTotal.textContent = formatNumber(allLogs.length);
    statFiltered.textContent = formatNumber(viewLogs.length);
    statDom.textContent = String(renderedCount);
  }

  // --------------------------------------------------
  // Auto-scroll management
  // --------------------------------------------------

  function setPinned(pinned) {
    pinnedToBottom = pinned;

    if (pinned && document.activeElement === jumpBtn) {
      viewport.focus({ preventScroll: true });
    }

    jumpBtn.classList.toggle("visible", !pinned);
    jumpBtn.setAttribute("aria-hidden", String(pinned));
    jumpBtn.tabIndex = pinned ? -1 : 0;

    if (footerHint) {
      footerHint.textContent = pinned
        ? "Pinned to bottom • auto-scroll on"
        : "Manual scroll • auto-scroll off";
    }
  }

  function getMaxScrollTop() {
    return Math.max(
      0,
      viewLogs.length * ROW_HEIGHT - viewport.clientHeight
    );
  }

  function beginProgrammaticScroll() {
    programmaticScroll++;
  }

  function endProgrammaticScroll() {
    requestAnimationFrame(function () {
      programmaticScroll = Math.max(
        0,
        programmaticScroll - 1
      );
    });
  }

  function scrollToBottom() {
    var maxScroll = getMaxScrollTop();

    if (viewport.scrollTop !== maxScroll) {
      beginProgrammaticScroll();
      viewport.scrollTop = maxScroll;
      endProgrammaticScroll();
    }
  }

  // --------------------------------------------------
  // Virtual scrolling
  // --------------------------------------------------

  function getVisibleRange() {
    var scrollTop = viewport.scrollTop;
    var viewportHeight = viewport.clientHeight;
    var total = viewLogs.length;

    var start = Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN;
    start = Math.max(0, start);

    var visibleCount =
      Math.ceil(viewportHeight / ROW_HEIGHT) +
      OVERSCAN * 2;

    visibleCount = Math.min(
      MAX_DOM_ROWS,
      Math.max(1, visibleCount)
    );

    var end = start + visibleCount;

    if (end > total) {
      end = total;
      start = Math.max(0, end - visibleCount);
    }

    return {
      start: start,
      end: end,
      offsetY: start * ROW_HEIGHT
    };
  }

  // --------------------------------------------------
  // DOM row creation and reuse
  // --------------------------------------------------

  function createRowElement() {
    var row = document.createElement("div");
    row.className = "log-row";
    row.style.height = ROW_HEIGHT + "px";

    var time = document.createElement("span");
    time.className = "cell cell-time";

    var level = document.createElement("span");
    level.className = "cell cell-level";

    var badge = document.createElement("span");
    badge.className = "level-badge";
    level.appendChild(badge);

    var service = document.createElement("span");
    service.className = "cell cell-service";

    var message = document.createElement("span");
    message.className = "cell cell-msg";

    row.appendChild(time);
    row.appendChild(level);
    row.appendChild(service);
    row.appendChild(message);

    row._time = time;
    row._badge = badge;
    row._service = service;
    row._msg = message;
    row._msgKey = "";

    return row;
  }

  function ensurePoolSize(count) {
    while (rowPool.length < count) {
      rowPool.push(createRowElement());
    }
  }

  function setText(element, value) {
    if (element.textContent !== value) {
      element.textContent = value;
    }
  }

  // --------------------------------------------------
  // Search highlighting
  // --------------------------------------------------

  function renderMessage(element, message) {
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }

    if (!searchTerm || searchErrorMessage) {
      element.appendChild(document.createTextNode(message));
      return;
    }

    var pattern = regexMode
      ? searchTerm
      : escapeRegExp(searchTerm);

    var regex;

    try {
      regex = new RegExp(pattern, "gi");
    } catch (error) {
      element.appendChild(document.createTextNode(message));
      return;
    }

    var position = 0;
    var match;
    var found = false;

    while ((match = regex.exec(message)) !== null) {
      // Avoid zero-length matches causing an infinite loop.
      if (match[0].length === 0) {
        regex.lastIndex++;

        if (regex.lastIndex > message.length) {
          break;
        }

        continue;
      }

      found = true;

      if (match.index > position) {
        element.appendChild(
          document.createTextNode(
            message.slice(position, match.index)
          )
        );
      }

      var mark = document.createElement("mark");
      mark.className = "hl";
      mark.textContent = match[0];

      element.appendChild(mark);

      position = match.index + match[0].length;
    }

    if (!found) {
      element.appendChild(document.createTextNode(message));
      return;
    }

    if (position < message.length) {
      element.appendChild(
        document.createTextNode(message.slice(position))
      );
    }
  }

  // --------------------------------------------------
  // Update an existing virtual row
  // --------------------------------------------------

  function updateRow(row, log, index) {
    row.dataset.index = String(index);
    row.dataset.level = log.level;

    setText(row._time, log.ts);
    setText(row._badge, log.level);

    var badgeClass =
      "level-badge level-" + log.level.toLowerCase();

    if (row._badge.className !== badgeClass) {
      row._badge.className = badgeClass;
    }

    setText(row._service, log.service);

    var messageKey =
      log.id + "|" + searchTerm + "|" + regexMode;

    if (row._msgKey !== messageKey) {
      renderMessage(row._msg, log.message);
      row._msgKey = messageKey;
    }

    var isActiveMatch =
      currentMatchPos >= 0 &&
      matchIndices[currentMatchPos] === index;

    row.classList.toggle("active-match", isActiveMatch);
  }

  // --------------------------------------------------
  // Main virtual renderer
  // --------------------------------------------------

  function render() {
    rafPending = false;

    var total = viewLogs.length;

    spacer.style.height = total * ROW_HEIGHT + "px";

    var range = getVisibleRange();
    var count = range.end - range.start;

    count = Math.min(count, MAX_DOM_ROWS);

    ensurePoolSize(count);

    rowsEl.style.transform =
      "translateY(" + range.offsetY + "px)";

    while (rowsEl.children.length < count) {
      rowsEl.appendChild(rowPool[rowsEl.children.length]);
    }

    while (rowsEl.children.length > count) {
      rowsEl.removeChild(rowsEl.lastChild);
    }

    for (var i = 0; i < count; i++) {
      var row = rowPool[i];

      if (rowsEl.children[i] !== row) {
        rowsEl.insertBefore(
          row,
          rowsEl.children[i] || null
        );
      }

      var logIndex = range.start + i;
      var log = viewLogs[logIndex];

      if (log) {
        updateRow(row, log, logIndex);
      }
    }

    // Final hard limit.
    while (rowsEl.children.length > MAX_DOM_ROWS) {
      rowsEl.removeChild(rowsEl.lastChild);
    }

    updateStats(rowsEl.children.length);

    if (total === 0) {
      viewportMeta.textContent = "rows 0–0 of 0";
    } else {
      viewportMeta.textContent =
        "rows " +
        formatNumber(range.start + 1) +
        "–" +
        formatNumber(range.end) +
        " of " +
        formatNumber(total);
    }
  }

  function scheduleRender() {
    if (rafPending) return;

    rafPending = true;
    requestAnimationFrame(render);
  }

  // --------------------------------------------------
  // Scroll events
  // --------------------------------------------------

  function onScroll() {
    if (programmaticScroll > 0) {
      scheduleRender();
      return;
    }

    var distanceFromBottom =
      getMaxScrollTop() - viewport.scrollTop;

    if (distanceFromBottom > ROW_HEIGHT * 2) {
      if (pinnedToBottom) {
        setPinned(false);
      }
    } else if (!pinnedToBottom) {
      setPinned(true);
    }

    scheduleRender();
  }

  function scrollToIndex(index) {
    if (viewLogs.length === 0) return;

    var target = clamp(index, 0, viewLogs.length - 1);

    var viewportHeight = viewport.clientHeight;

    var targetTop =
      target * ROW_HEIGHT -
      viewportHeight / 2 +
      ROW_HEIGHT / 2;

    targetTop = clamp(targetTop, 0, getMaxScrollTop());

    if (pinnedToBottom) {
      setPinned(false);
    }

    beginProgrammaticScroll();
    viewport.scrollTop = targetTop;
    endProgrammaticScroll();

    scheduleRender();
  }

  // --------------------------------------------------
  // Search navigation
  // --------------------------------------------------

  function jumpToMatch(direction) {
    if (matchIndices.length === 0) return;

    var total = matchIndices.length;

    if (currentMatchPos === -1) {
      var currentIndex = Math.floor(
        viewport.scrollTop / ROW_HEIGHT
      );

      if (direction >= 0) {
        currentMatchPos = total - 1;

        for (var i = 0; i < total; i++) {
          if (matchIndices[i] >= currentIndex) {
            currentMatchPos = i;
            break;
          }
        }
      } else {
        currentMatchPos = 0;

        for (var j = total - 1; j >= 0; j--) {
          if (matchIndices[j] <= currentIndex) {
            currentMatchPos = j;
            break;
          }
        }
      }
    } else {
      currentMatchPos =
        (currentMatchPos + direction + total) % total;
    }

    updateMatchCount();

    scrollToIndex(matchIndices[currentMatchPos]);
    scheduleRender();
  }

  // --------------------------------------------------
  // Search input and regex toggle
  // --------------------------------------------------

  function refreshSearch() {
    searchTerm = searchInput.value.trim();
    searchLower = searchTerm.toLowerCase();

    updateSearchPattern();
    rebuildMatches();

    for (var i = 0; i < rowPool.length; i++) {
      rowPool[i]._msgKey = "";
    }

    scheduleRender();
  }

  function onSearchInput() {
    refreshSearch();
  }

  function onRegexToggle() {
    regexMode = !regexMode;

    regexBtn.classList.toggle("active", regexMode);
    regexBtn.setAttribute("aria-pressed", String(regexMode));

    regexBtn.title = regexMode
      ? "Regex search enabled"
      : "Regex search disabled";

    refreshSearch();
  }

  // --------------------------------------------------
  // Preserve scroll anchor during filtering
  // --------------------------------------------------

  function findAnchorIndexById(id) {
    if (!id) return -1;

    for (var i = 0; i < viewLogs.length; i++) {
      if (viewLogs[i].id === id) {
        return i;
      }
    }

    return -1;
  }

  // --------------------------------------------------
  // Level filtering
  // --------------------------------------------------

  function onLevelClick(event) {
    var btn = event.target.closest(".seg-btn");

    if (!btn) return;

    var level = btn.getAttribute("data-level");

    if (!level || level === activeLevel) return;

    var wasPinned = pinnedToBottom;
    var anchorId = null;
    var anchorOffset = 0;

    if (!wasPinned) {
      var range = getVisibleRange();

      if (viewLogs.length > 0 && range.start < viewLogs.length) {
        anchorId = viewLogs[range.start].id;

        anchorOffset =
          viewport.scrollTop - range.start * ROW_HEIGHT;
      } else {
        anchorOffset = viewport.scrollTop;
      }
    }

    activeLevel = level;

    var buttons = document.querySelectorAll(".seg-btn");

    for (var i = 0; i < buttons.length; i++) {
      var isActive =
        buttons[i].getAttribute("data-level") === activeLevel;

      buttons[i].classList.toggle("active", isActive);

      buttons[i].setAttribute(
        "aria-pressed",
        isActive ? "true" : "false"
      );
    }

    rebuildView();

    for (var k = 0; k < rowPool.length; k++) {
      rowPool[k]._msgKey = "";
    }

    if (wasPinned) {
      scheduleRender();
      scrollToBottom();
    } else {
      var newIndex = findAnchorIndexById(anchorId);

      var newTop =
        newIndex >= 0
          ? newIndex * ROW_HEIGHT + anchorOffset
          : anchorOffset;

      newTop = clamp(newTop, 0, getMaxScrollTop());

      beginProgrammaticScroll();
      viewport.scrollTop = newTop;
      endProgrammaticScroll();

      scheduleRender();
    }
  }

  // --------------------------------------------------
  // Pause and resume stream
  // --------------------------------------------------

  function onPauseToggle() {
    if (!stream) return;

    paused = !paused;

    if (paused) {
      stream.stop();

      pauseBtnLabel.textContent = "Resume Stream";
      pauseBtn.classList.add("paused");
      pauseBtn.setAttribute("aria-pressed", "true");
      pauseBtn.setAttribute("aria-label", "Resume log stream");

      liveDot.classList.add("paused");

      statStream.textContent = "PAUSED";
      statStream.classList.remove("stat-live");
      statStream.classList.add("stat-paused");
    } else {
      stream.start();

      pauseBtnLabel.textContent = "Pause Stream";
      pauseBtn.classList.remove("paused");
      pauseBtn.setAttribute("aria-pressed", "false");
      pauseBtn.setAttribute("aria-label", "Pause log stream");

      liveDot.classList.remove("paused");

      statStream.textContent = "LIVE";
      statStream.classList.add("stat-live");
      statStream.classList.remove("stat-paused");
    }
  }

  // --------------------------------------------------
  // Canvas error-rate sparkline
  // --------------------------------------------------

  function recordErrorLogs(batch) {
    for (var i = 0; i < batch.length; i++) {
      if (batch[i].level === "ERROR") {
        currentSecondErrors++;
      }
    }
  }

  function drawSparkline() {
    if (!errorSparkline) return;

    var ctx = errorSparkline.getContext("2d");
    if (!ctx) return;

    var rect = errorSparkline.getBoundingClientRect();
    var width = rect.width;
    var height = rect.height;

    if (!width || !height) return;

    var dpr = window.devicePixelRatio || 1;
    var pixelWidth = Math.round(width * dpr);
    var pixelHeight = Math.round(height * dpr);

    if (
      errorSparkline.width !== pixelWidth ||
      errorSparkline.height !== pixelHeight
    ) {
      errorSparkline.width = pixelWidth;
      errorSparkline.height = pixelHeight;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (errorSamples.length === 0) return;

    var maxValue = Math.max(1, ...errorSamples);

    var padding = 3;
    var graphWidth = Math.max(1, width - padding * 2);
    var graphHeight = Math.max(1, height - padding * 2);

    // Baseline.
    ctx.beginPath();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 1;
    ctx.moveTo(padding, height - padding);
    ctx.lineTo(width - padding, height - padding);
    ctx.stroke();

    // Error-rate line.
    ctx.beginPath();

    for (var i = 0; i < errorSamples.length; i++) {
      var x = padding;

      if (errorSamples.length > 1) {
        x += (i / (errorSamples.length - 1)) * graphWidth;
      }

      var y =
        height - padding -
        (errorSamples[i] / maxValue) * graphHeight;

      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }

    ctx.strokeStyle = "#f87171";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // Draw a visible point when only one sample exists.
    if (errorSamples.length === 1) {
      var pointY =
        height - padding -
        (errorSamples[0] / maxValue) * graphHeight;

      ctx.beginPath();
      ctx.arc(padding, pointY, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#f87171";
      ctx.fill();
    }
  }

  function updateSparkline() {
    var now = Math.floor(Date.now() / 1000);

    if (now > currentSecond) {
      errorSamples.push(currentSecondErrors);

      var elapsed = now - currentSecond;

      for (var i = 1; i < elapsed; i++) {
        errorSamples.push(0);
      }

      currentSecond = now;
      currentSecondErrors = 0;

      if (errorSamples.length > SPARKLINE_SECONDS) {
        errorSamples.splice(
          0,
          errorSamples.length - SPARKLINE_SECONDS
        );
      }
    }

    drawSparkline();
  }

  function startSparkline() {
    if (sparklineTimer !== null) {
      clearInterval(sparklineTimer);
    }

    sparklineTimer = setInterval(updateSparkline, 1000);
    drawSparkline();
  }

  // --------------------------------------------------
  // Incoming live log batches
  // --------------------------------------------------

  function handleIncomingBatch(batch) {
    recordErrorLogs(batch);

    for (var i = 0; i < batch.length; i++) {
      allLogs.push(batch[i]);
    }

    appendToView(batch);
    updateMatchCount();

    if (pinnedToBottom) {
      spacer.style.height =
        viewLogs.length * ROW_HEIGHT + "px";

      scrollToBottom();
    }

    scheduleRender();
  }

  // --------------------------------------------------
  // Event listeners
  // --------------------------------------------------

  function wireEvents() {
    viewport.addEventListener(
      "scroll",
      onScroll,
      { passive: true }
    );

    jumpBtn.addEventListener("click", function () {
      setPinned(true);
      scrollToBottom();
      scheduleRender();
    });

    pauseBtn.addEventListener("click", onPauseToggle);

    document
      .getElementById("levelFilter")
      .addEventListener("click", onLevelClick);

    var searchTimer = null;

    searchInput.addEventListener("input", function () {
      clearTimeout(searchTimer);

      searchTimer = setTimeout(onSearchInput, 120);
    });

    regexBtn.addEventListener("click", onRegexToggle);

    searchInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();

        if (searchInput.value.trim() !== searchTerm) {
          clearTimeout(searchTimer);
          onSearchInput();
        }

        jumpToMatch(event.shiftKey ? -1 : 1);
      }

      if (event.key === "Escape") {
        searchInput.value = "";

        clearTimeout(searchTimer);
        onSearchInput();
      }
    });

    nextMatchBtn.addEventListener("click", function () {
      jumpToMatch(1);
    });

    prevMatchBtn.addEventListener("click", function () {
      jumpToMatch(-1);
    });

    window.addEventListener("resize", function () {
      scheduleRender();

      if (pinnedToBottom) {
        scrollToBottom();
      }

      drawSparkline();
    });

    // Spacebar keyboard shortcut.
    document.addEventListener("keydown", function (event) {
      var tag = (event.target.tagName || "").toLowerCase();

      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "button" ||
        tag === "select" ||
        event.target.isContentEditable
      ) {
        return;
      }

      if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        onPauseToggle();
      }
    });
  }

  // --------------------------------------------------
  // Initialization
  // --------------------------------------------------

  function init() {
    allLogs = LogGenerator.generateInitialLogs(INITIAL_COUNT);

    rebuildView();
    updateStats(0);
    setPinned(true);

    render();
    scrollToBottom();

    stream = LogGenerator.startLogStream(
      handleIncomingBatch,
      {
        logsPerSecond: BATCH_PER_SECOND,
        intervalMs: 100
      }
    );

    stream.start();

    startSparkline();
    wireEvents();

    // Debugging and verification API.
    window.__logStream = {
      getAllCount: function () {
        return allLogs.length;
      },

      getViewCount: function () {
        return viewLogs.length;
      },

      getDomCount: function () {
        return document.querySelectorAll(".log-row").length;
      },

      isPinned: function () {
        return pinnedToBottom;
      },

      isPaused: function () {
        return paused;
      },

      getErrorSamples: function () {
        return errorSamples.slice();
      },

      isRegexMode: function () {
        return regexMode;
      },

      getSearchError: function () {
        return searchErrorMessage;
      }
    };
  }

  // --------------------------------------------------
  // Start application
  // --------------------------------------------------

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
