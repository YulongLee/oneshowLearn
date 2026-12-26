// One minute of completion counts and bounded latency histograms. Neither the
// storage nor the cost of a snapshot grows with traffic or URL cardinality.
const seconds = 60;
const limits = [];
for (let ms = 1; ms < 86_400_000; ms = Math.ceil(ms * 1.02)) limits.push(ms);
limits.push(86_400_000);

function latencyBin(ms) {
  let low = 0, high = limits.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (ms <= limits[mid]) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function createTrafficMeter(clock = () => performance.now()) {
  const slots = Array(seconds);
  function record(status, elapsed, now) {
    const second = Math.floor(now / 1000);
    const i = second % seconds;
    if (slots[i]?.second !== second) {
      slots[i] = {second, count:0, timed:0, errors:0, bins:new Uint32Array(limits.length)};
    }
    const slot = slots[i];
    slot.count++;
    if (status >= 500 && status < 600) slot.errors++;
    if (elapsed !== null) {
      slot.timed++;
      slot.bins[latencyBin(elapsed)]++;
    }
  }

  // Mounted on /api before any body parser, so rejected and slow requests count
  // too. Only completed HTTP responses have a meaningful status and duration.
  function middleware(req, res, next) {
    if (req.method !== 'OPTIONS' && !/^\/(?:health|ready|admin\/monitoring)\/?$/i.test(req.path)) {
      // Connection speed and playback time are not API processing latency.
      const transfer = /^\/materials\/[^/]+\/?$/i.test(req.path)
        || /^\/admin\/uploads\/[^/]+\/(?:chunks\/\d+|complete)\/?$/i.test(req.path)
        || req.is?.('multipart/form-data');
      const start = clock();
      res.once('finish', () => {
        const end = clock();
        record(res.statusCode, transfer ? null : end - start, end);
      });
    }
    next();
  }

  function snapshot() {
    const now = Math.floor(clock() / 1000);
    const bins = new Float64Array(limits.length);
    let rpm = 0, timed = 0, errors5xx = 0;
    for (const slot of slots) {
      if (!slot || slot.second <= now - seconds || slot.second > now) continue;
      rpm += slot.count;
      timed += slot.timed;
      errors5xx += slot.errors;
      for (let i = 0; i < bins.length; i++) bins[i] += slot.bins[i];
    }
    let p95Ms = null;
    if (timed) {
      let rank = Math.ceil(timed * 0.95);
      for (let i = 0; i < bins.length; i++) {
        rank -= bins[i];
        if (rank <= 0) { p95Ms = limits[i]; break; }
      }
    }
    return {rpm, errors5xx, p95Ms, errorPct:rpm ? 100 * errors5xx / rpm : null};
  }
  return {middleware, snapshot};
}
