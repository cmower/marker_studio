// Millimetres in the page frame: the physical top-left corner is (0, 0).
// The inset axis key points back to it so it survives typical printer margins.
export const originMark = {
  circles: [
    [0, 0, 1.3],
    [8, 8, 0.85],
  ],
  lines: [
    [
      [0, 0],
      [7.4, 7.4],
    ],
    [
      [8.85, 8],
      [16, 8],
    ],
    [
      [14.5, 7.3],
      [16, 8],
      [14.5, 8.7],
    ],
    [
      [8, 8.85],
      [8, 16],
    ],
    [
      [7.3, 14.5],
      [8, 16],
      [8.7, 14.5],
    ],
  ],
  labels: [
    { x: 17, y: 8.9, text: 'X' },
    { x: 7.1, y: 19.2, text: 'Y' },
    { x: 11, y: 13, text: '0,0 at corner' },
  ],
  fontSize: 2.7,
  stroke: 0.35,
};

export function originSvg() {
  const { circles, lines, labels, fontSize, stroke } = originMark;
  return `<g class="page-origin" aria-label="Page origin at the top-left paper corner, X right and Y down">
    <g fill="none" stroke="#111" stroke-width="${stroke}">
    ${circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}
    ${lines.map((points) => `<polyline points="${points.map((p) => p.join(',')).join(' ')}"/>`).join('')}</g>
    <g font-size="${fontSize}" font-family="Arial,sans-serif">${labels.map((l) => `<text x="${l.x}" y="${l.y}">${l.text}</text>`).join('')}</g></g>`;
}

// PDF paths use the same millimetre coordinates, with a local transform for
// the page's downward Y axis. Text uses the PDF renderer's upright font.
export function originPdf(pageHeight, pt) {
  const { circles, lines, stroke } = originMark;
  const paths = [`q ${pt(1)} 0 0 -${pt(1)} 0 ${pt(pageHeight)} cm 0 G ${stroke} w`];
  for (const points of lines) {
    paths.push(points.map(([x, y], i) => `${x} ${y} ${i === 0 ? 'm' : 'l'}`).join(' ') + ' S');
  }
  // Four cubic Bezier arcs approximate a circle to within 0.03% of its radius.
  for (const [x, y, r] of circles) {
    const k = r * 0.55228475;
    paths.push(`${x + r} ${y} m
      ${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r} c
      ${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y} c
      ${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r} c
      ${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y} c S`);
  }
  paths.push('Q');
  return paths.join('\n');
}
