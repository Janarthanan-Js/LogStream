(function (global) {
  "use strict";

  var LEVELS = ["INFO", "WARN", "ERROR", "DEBUG"];
  var LEVEL_WEIGHTS = [0.62, 0.18, 0.08, 0.12];
  var SERVICES = [
    "api-gateway",
    "auth-service",
    "user-service",
    "payment-service",
    "order-service",
    "inventory-service",
    "notification-service",
    "search-service",
    "cache-worker",
    "scheduler"
  ];
  var MESSAGES = [
    "Request completed successfully",
    "Connection established to upstream",
    "Cache miss for key user_profile",
    "Retrying request attempt",
    "Database query executed",
    "Token validation completed",
    "Rate limit threshold approaching",
    "Background job scheduled",
    "Health check passed",
    "Payload validated against schema",
    "Session refreshed for client",
    "Worker picked up task from queue",
    "Response serialized in 4ms",
    "TLS handshake completed",
    "Configuration reloaded from disk",
    "Slow query detected",
    "Deprecated endpoint called",
    "Circuit breaker state changed",
    "Disk usage sampled",
    "Memory pressure within threshold",
    "Upstream timeout, backing off",
    "Failed to parse incoming payload",
    "Authentication failed for request",
    "Permission denied for resource",
    "Unhandled exception in handler",
    "Dead letter queued for inspection",
    "Connection pool exhausted",
    "Integrity check mismatch detected",
    "Latency spike observed on route",
    "Graceful shutdown signal received"
  ];

  var seq = 1;

  function pad(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  function pad3(n) {
    if (n < 10) return "00" + n;
    if (n < 100) return "0" + n;
    return "" + n;
  }

  function formatTimestamp(d) {
    return (
      d.getFullYear() +
      "-" +
      pad(d.getMonth() + 1) +
      "-" +
      pad(d.getDate()) +
      " " +
      pad(d.getHours()) +
      ":" +
      pad(d.getMinutes()) +
      ":" +
      pad(d.getSeconds()) +
      "." +
      pad3(d.getMilliseconds())
    );
  }

  function pickLevel() {
    var r = Math.random();
    var acc = 0;
    for (var i = 0; i < LEVELS.length; i++) {
      acc += LEVEL_WEIGHTS[i];
      if (r < acc) return LEVELS[i];
    }
    return "INFO";
  }

  function pick(arr) {
    return arr[(Math.random() * arr.length) | 0];
  }

  function makeMessage(level) {
    var base = pick(MESSAGES);
    var reqId = ((Math.random() * 900000) | 0) + 100000;
    var latency = (Math.random() * 500) | 0;
    var suffix = " req=" + reqId + " latency=" + latency + "ms";
    if (level === "ERROR") {
      var code = ((Math.random() * 90) | 0) + 10;
      return base + " | " + suffix + " code=E" + code;
    }
    if (level === "WARN") return base + " | " + suffix;
    if (level === "DEBUG") return base + " | trace=" + Math.random().toString(16).slice(2, 10);
    return base + " | " + suffix;
  }

  function createLog(ts) {
    var level = pickLevel();
    var t = ts || new Date();
    var id = seq++;
    return {
      id: id,
      ts: formatTimestamp(t),
      level: level,
      service: pick(SERVICES),
      message: makeMessage(level)
    };
  }

  function generateInitialLogs(count) {
    var out = new Array(count);
    var now = Date.now();
    var start = now - count * 10;
    for (var i = 0; i < count; i++) {
      out[i] = createLog(new Date(start + i * 10));
    }
    return out;
  }

  function startLogStream(onBatch, options) {
    var opts = options || {};
    var logsPerSecond = typeof opts.logsPerSecond === "number" ? opts.logsPerSecond : 25;
    var intervalMs = typeof opts.intervalMs === "number" ? opts.intervalMs : 100;
    var timer = null;
    var running = false;
    var carry = 0;

    function tick() {
      if (!running) return;
      carry += (logsPerSecond * intervalMs) / 1000;
      var count = Math.floor(carry);
      carry -= count;
      if (count <= 0) return;
      var batch = new Array(count);
      var now = new Date();
      for (var i = 0; i < count; i++) {
        batch[i] = createLog(new Date(now.getTime() + i));
      }
      onBatch(batch);
    }

    return {
      start: function () {
        if (running) return;
        running = true;
        timer = setInterval(tick, intervalMs);
      },
      stop: function () {
        running = false;
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      },
      isRunning: function () {
        return running;
      }
    };
  }

  global.LogGenerator = {
    generateInitialLogs: generateInitialLogs,
    startLogStream: startLogStream,
    createLog: createLog
  };
})(window);
