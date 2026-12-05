// Coverage targets and board-size normalization follow ROS camera_calibration:
// https://github.com/ros-perception/image_pipeline/blob/rolling/camera_calibration/src/camera_calibration/calibrator.py
const clamp = (n) => Math.max(0, Math.min(1, n));
const guides = ['X position', 'Y position', 'Board size', 'Skew (tilt)'];
const targets = [0.7, 0.7, 0.4, 0.5];
export const maxCalibrationViews = 30;

export function sampleParameters(points, columns, [width, height]) {
  const tl = points[0],
    tr = points[columns - 1],
    br = points.at(-1),
    bl = points.at(-columns);
  const area = Math.abs((br[0] - tl[0]) * (bl[1] - tr[1]) - (br[1] - tl[1]) * (bl[0] - tr[0])) / 2;
  const span = Math.sqrt(area);
  const center = [0, 1].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
  const position = (axis, dimension) =>
    dimension > span ? clamp((center[axis] - span / 2) / (dimension - span)) : 0.5;
  const a = [tl[0] - tr[0], tl[1] - tr[1]],
    b = [br[0] - tr[0], br[1] - tr[1]];
  const cosine = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b));
  const skew = 2 * Math.abs(Math.asin(Math.max(-1, Math.min(1, cosine))));
  return [position(0, width), position(1, height), span / Math.sqrt(width * height), clamp(skew)];
}

// A distance of one is a change of 9% in normalized position, 15% in
// apparent linear size, or about 12 degrees in the estimated board normal.
const scaleStep = Math.log(1.15);
const tiltStep = 2 * Math.sin(6 * Math.PI / 180);
function viewDistance(a, b) {
  const [ax, ay, sizeA] = a.coverage;
  const [bx, by, sizeB] = b.coverage;
  const tilt = Math.hypot(
    a.normal[0] - b.normal[0],
    a.normal[1] - b.normal[1],
    a.normal[2] - b.normal[2],
  );
  return Math.max(
    Math.abs(ax - bx) / 0.09,
    Math.abs(ay - by) / 0.09,
    Math.abs(Math.log(sizeA / sizeB)) / scaleStep,
    tilt / tiltStep,
  );
}

// Return the slot to append or replace, or -1 to skip the observation.
export function calibrationSlot(views, candidate) {
  const novelty = Math.min(...views.map((v) => viewDistance(v, candidate)));
  if (novelty < 1) return -1;
  if (views.length < maxCalibrationViews) return views.length;

  // Keep representatives at the extremes of the four displayed coverage guides.
  const samples = [...views, candidate];
  const extremes = new Set();
  for (let axis = 0; axis < guides.length; axis++) {
    let lo = 0;
    let hi = 0;
    for (let i = 1; i < samples.length; i++) {
      const value = samples[i].coverage[axis];
      if (value < samples[lo].coverage[axis]) lo = i;
      if (value > samples[hi].coverage[axis]) hi = i;
    }
    extremes.add(lo);
    extremes.add(hi);
  }
  // Outside the existing ranges, make room. Within them, replace a sample
  // only if another retained view represents it better than this new pose.
  let closest = extremes.has(views.length) ? Infinity : novelty;
  let slot = -1;
  for (const [i, view] of views.entries()) {
    if (extremes.has(i)) continue;
    const nearest = Math.min(...views.map((v, j) => i === j ? Infinity : viewDistance(v, view)));
    if (nearest < closest) {
      closest = nearest;
      slot = i;
    }
  }
  return slot;
}

export function showCoverage(element, state, minimumViews) {
  const low = [1, 1, 0, 0],
    high = [0, 0, 0, 0];
  for (const view of state.views) {
    view.coverage.forEach((n, i) => {
      low[i] = Math.min(low[i], n);
      high[i] = Math.max(high[i], n);
    });
  }
  const progress = targets.map((target, i) => clamp((high[i] - low[i]) / target));
  const complete = progress.every((p) => p >= 1) && state.views.length >= minimumViews;
  const tips = [
    `Move the board toward the ${low[0] > 1 - high[0] ? 'left' : 'right'} edge.`,
    `Move the board toward the ${low[1] > 1 - high[1] ? 'top' : 'bottom'} of the frame.`,
    'Move closer so the board fills more of the image. Keep every corner visible.',
    'Tilt one side of the board toward the camera. Keep all four corners visible.',
  ];
  let tip = 'Start with the board facing the camera in the centre of the frame.';
  if (complete) tip = 'Recommended coverage reached. You can calculate calibration now.';
  else if (state.views.length && progress.every((p) => p >= 1))
    tip = `Capture at least ${minimumViews} distinct views to calculate calibration.`;
  else if (state.views.length) tip = tips[progress.indexOf(Math.min(...progress))];
  element.innerHTML = `<h3>Capture coverage</h3><div class="coverage-meters">${guides
    .map((name, i) => {
      const percent = Math.floor(progress[i] * 100);
      return `<label><span>${name}<small>${percent}%</small></span><progress max="100" value="${percent}" aria-label="${name}"></progress></label>`;
    })
    .join('')}</div><p class="hint" role="status">${tip}</p>`;
}
