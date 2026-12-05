import { originMark } from './page-origin.js';
import { papers } from './print.js';

export function parseIds(input, count) {
  const ids = new Set();
  for (const part of input.split(',')) {
    const match = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(part);
    if (!match) throw new Error('Enter marker IDs separated by commas, or a range such as 2–5.');
    const start = Number(match[1]),
      end = Number(match[2] ?? match[1]);
    if (start > end || end >= count)
      throw new Error(`Choose IDs from 0 to ${count - 1}, with ranges in ascending order.`);
    for (let id = start; id <= end; id++) ids.add(id);
  }
  return [...ids];
}

const textContext = document.createElement('canvas').getContext('2d');
export const labelSize = 3.2;
function labelWidth(text, size = labelSize) {
  textContext.font = `${size * 10}px Arial, sans-serif`;
  return textContext.measureText(text).width / 10;
}

function sheetLabel(dictionary, side, markers) {
  const who = markers.length === 1 ? 'ID ' + markers[0].id : markers.length + ' markers';
  return `${dictionary}   /   ${who}   /   ${side} mm`;
}

// Rectangles are in print millimetres. Two markers may share the same white space.
function checkSpacing(placed, side, cell, w, h, footerText, showOrigin) {
  const tolerance = 0.001;
  const boxes = [];
  const zones = [];
  const affected = new Set();
  const causes = new Set();
  const overlaps = [];
  let collision = '';
  for (const m of placed) {
    const left = m.x - side / 2,
      top = m.y - side / 2;
    const zone = {
      id: m.id,
      kind: 'zone',
      x: left - cell,
      y: top - cell,
      w: side + 2 * cell,
      h: side + 2 * cell,
    };
    zones.push(zone);
    boxes.push(zone, { id: m.id, kind: 'marker', x: left, y: top, w: side, h: side });
    if (m.name)
      boxes.push({
        id: m.id,
        kind: 'name',
        x: m.x - m.nameWidth / 2,
        y: top + side + cell,
        w: m.nameWidth,
        h: labelSize * 1.5,
      });
    if (
      zone.x < -tolerance ||
      zone.y < -tolerance ||
      zone.x + zone.w > w + tolerance ||
      zone.y + zone.h > h + tolerance
    ) {
      affected.add(m.id);
      causes.add('page edge');
    }
  }
  // The footer has two lines of text and a 50 mm ruler (see print.js).
  boxes.push(
    { kind: 'footer', x: 10, y: h - 11, w: labelWidth(footerText, 3), h: 4 },
    { kind: 'footer', x: w - 60, y: h - 14, w: labelWidth('50 mm scale check', 3), h: 4 },
    { kind: 'footer', x: w - 60.2, y: h - 8.2, w: 50.4, h: 2.4 },
  );
  if (showOrigin) {
    const pad = originMark.stroke / 2;
    for (const points of originMark.lines) {
      const xs = points.map(([x]) => x),
        ys = points.map(([, y]) => y);
      boxes.push({
        kind: 'origin',
        x: Math.min(...xs) - pad,
        y: Math.min(...ys) - pad,
        w: Math.max(...xs) - Math.min(...xs) + 2 * pad,
        h: Math.max(...ys) - Math.min(...ys) + 2 * pad,
      });
    }
    for (const [x, y, r] of originMark.circles)
      boxes.push({
        kind: 'origin',
        x: x - r - pad,
        y: y - r - pad,
        w: 2 * (r + pad),
        h: 2 * (r + pad),
      });
    for (const { x, y, text } of originMark.labels)
      boxes.push({
        kind: 'origin',
        x,
        y: y - originMark.fontSize,
        w: labelWidth(text, originMark.fontSize),
        h: originMark.fontSize * 1.25,
      });
  }
  boxes.sort((a, b) => a.x - b.x);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (b.x >= a.x + a.w - tolerance) break;
      if (a.id === b.id || (a.kind === 'zone' && b.kind === 'zone')) continue;
      const y = Math.max(a.y, b.y);
      const height = Math.min(a.y + a.h, b.y + b.h) - y;
      const width = Math.min(a.x + a.w, b.x + b.w) - b.x;
      if (height <= tolerance || width <= tolerance) continue;
      const zone = a.kind === 'zone' ? a : b.kind === 'zone' ? b : null;
      if (zone) {
        affected.add(zone.id);
        causes.add((zone === a ? b : a).kind);
        overlaps.push({ x: b.x, y, w: width, h: height });
      } else if (!collision && (a.kind === 'origin' || b.kind === 'origin')) {
        collision = `ID ${a.id ?? b.id} overlaps the page origin mark. Move the marker or turn off the origin mark.`;
      } else if (!collision && (a.kind === 'footer' || b.kind === 'footer')) {
        collision = `ID ${a.id ?? b.id} overlaps the print footer. Move the marker clear of the text and ruler.`;
      } else if (!collision) {
        collision = `Printed content for IDs ${a.id} and ${b.id} overlaps. Move a marker or use Auto-arrange.`;
      }
    }
  }
  return {
    collision,
    cell,
    causes,
    overlaps,
    zones: zones.filter((zone) => affected.has(zone.id)),
  };
}

// Dragged positions store a centre in millimetres. A dimension entered by hand
// retains its chosen paper edge and marker endpoint when paper or tag size changes.
function resolveCentre(position, length, side) {
  if (typeof position !== 'object' || position === null) return position;
  const distance = position.distanceMm + (position.toEdge ? side / 2 : 0);
  return position.fromFarEdge ? length - distance : distance;
}

export function arrange(markers, side, dict, paper, dictionary, showOrigin) {
  const [w, h] = papers[paper],
    quiet = side / (dict.size + 2),
    gap = Math.max(10, 2 * quiet);
  const margin = Math.max(10, quiet),
    bottom = Math.max(19, margin);
  const sizes = markers.map((m) => {
    const nameWidth = labelWidth(m.name);
    return {
      nameWidth,
      width: Math.max(side, nameWidth),
      height: side + (m.name ? quiet + labelSize * 1.5 : 0),
    };
  });
  const cellWidth = Math.max(...sizes.map((s) => s.width)),
    cellHeight = Math.max(...sizes.map((s) => s.height));
  const capacity = Math.floor((w - 2 * margin + gap) / (cellWidth + gap));
  const maxRows = Math.max(1, Math.floor((h - margin - bottom + gap) / (cellHeight + gap)));
  const cols = Math.max(
    1,
    Math.min(
      capacity,
      Math.max(Math.ceil(Math.sqrt(markers.length)), Math.ceil(markers.length / maxRows)),
    ),
  );
  const rows = Math.ceil(markers.length / cols);
  const left = (w - (cols * cellWidth + (cols - 1) * gap)) / 2;
  const top = margin + (h - margin - bottom - (rows * cellHeight + (rows - 1) * gap)) / 2;
  const placed = markers.map((m, i) => ({
    ...m,
    ...sizes[i],
    x:
      resolveCentre(m.position?.x, w, side) ??
      left + cellWidth / 2 + (i % cols) * (cellWidth + gap),
    y:
      resolveCentre(m.position?.y, h, side) ??
      top + side / 2 + Math.floor(i / cols) * (cellHeight + gap),
  }));
  const spacing = checkSpacing(
    placed,
    side,
    quiet,
    w,
    h,
    sheetLabel(dictionary, side, placed),
    showOrigin,
  );
  let error = '';
  for (const m of placed) {
    const l = m.x - m.width / 2,
      r = m.x + m.width / 2,
      t = m.y - side / 2,
      b = t + m.height;
    // Automatic packing reserves printer margins. Explicit measurements use
    // the physical sheet edges; the quiet-zone check handles nearby ink.
    const inset = m.position ? 0 : margin;
    const lowerInset = m.position ? 0 : bottom;
    if (
      l < inset - 0.001 ||
      r > w - inset + 0.001 ||
      t < inset - 0.001 ||
      b > h - lowerInset + 0.001
    ) {
      error = `ID ${m.id} needs more space inside the printable area. Move it, reduce the marker size or choose one marker per page.`;
      break;
    }
  }
  return {
    placed,
    error: error || spacing.collision,
    spacing,
    bounds: { left: margin, right: w - margin, top: margin, bottom: h - bottom },
  };
}

export function markerPage(dict, dictionary, side, paper, placed, showOrigin) {
  const [w, h] = papers[paper];
  const rects = [],
    labels = [];
  const bits = atob(dict.data),
    unit = side / (dict.size + 2);
  for (const m of placed) {
    const x = m.x - side / 2,
      y = m.y - side / 2;
    const offset = m.id * Math.ceil(dict.size ** 2 / 8);
    rects.push([x, y, side, side]);
    for (let r = 0; r < dict.size; r++) {
      for (let c = 0; c < dict.size; c++) {
        const k = r * dict.size + c;
        if (bits.charCodeAt(offset + (k >> 3)) & (128 >> (k & 7)))
          rects.push([x + (c + 1) * unit, y + (r + 1) * unit, unit, unit, true]);
      }
    }
    if (m.name)
      labels.push({
        text: m.name,
        x: m.x - m.nameWidth / 2,
        y: y + side + unit + labelSize,
        size: labelSize,
        width: m.nameWidth,
      });
  }
  return { w, h, rects, labels, showOrigin, label: sheetLabel(dictionary, side, placed) };
}

// All markers are upright. Image/PDF y grows downward, while marker-frame y is up.
export function markerConfig(dictionary, side, placed, referenceId, paper) {
  const ref = placed.find((m) => m.id === referenceId);
  const half = side / 2000;
  const metres = (n) => Number(n.toFixed(9));
  const markers = placed.map((m) => {
    const x = metres((m.x - ref.x) / 1000),
      y = metres((ref.y - m.y) / 1000);
    return {
      id: m.id,
      ...(m.name && { name: m.name }),
      center_m: [x, y, 0],
      page_center_mm: [Number(m.x.toFixed(6)), Number(m.y.toFixed(6))],
      corners_m: [
        [-half, half],
        [half, half],
        [half, -half],
        [-half, -half],
      ].map(([dx, dy]) => [metres(x + dx), metres(y + dy), 0]),
    };
  });
  return {
    version: 1,
    dictionary,
    marker_size_mm: side,
    reference_id: referenceId,
    page: { size_mm: papers[paper], origin: 'top_left', x_axis: 'right', y_axis: 'down' },
    markers,
  };
}
