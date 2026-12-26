// Zero is a sample. Missing values always start a new run, including for the fill.
export function trace(points, key, x, y, baseline) {
  const lines = [], fills = [], dots = [];
  let run = [], start, last;
  function closeRun() {
    if (run.length > 1) {
      const line = 'M' + run.join('L');
      lines.push(line);
      fills.push(line + 'L' + last.x + ',' + baseline + 'H' + start + 'Z');
    } else if (run.length) dots.push(last);
    run = [];
  }
  points.forEach((point, i) => {
    if (!Number.isFinite(point[key])) return closeRun();
    last = {x: x(i), y: y(point[key])};
    if (!run.length) start = last.x;
    run.push(last.x + ',' + last.y);
  });
  closeRun();
  if (last && dots.at(-1) !== last) dots.push(last);
  return {line: lines.join(''), area: fills.join(''), dots};
}

export function ceiling(points, series, max) {
  if (max > 0) return max;
  let peak = 0;
  for (const point of points) {
    for (const {key} of series) {
      if (Number.isFinite(point[key])) peak = Math.max(peak, point[key]);
    }
  }
  if (!peak) return 1;
  // Four equal steps. Round up to a readable tick, never below an observed spike.
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  return [1, 2, 2.5, 5, 10].map(step => step * unit * 4).find(n => n >= peak) ?? peak;
}

export function sampleIndex(fraction, count) {
  return Math.round(Math.max(0, Math.min(1, fraction)) * (count - 1));
}
