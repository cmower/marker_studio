import { originMark, originSvg, originPdf } from './page-origin.js';

// All geometry uses millimetres from the sheet's top-left corner.
// The PDF and the on-screen preview consume the same shapes.
export const papers = {
  A0: [1189, 841],
  A1: [841, 594],
  A2: [594, 420],
  A3: [420, 297],
  A4: [297, 210],
  A5: [210, 148],
  A6: [148, 105],
  Letter: [279.4, 215.9],
};
export const paperOptions = Object.keys(papers).map((name) => [
  name,
  (name === 'Letter' ? 'US Letter' : name) + ' · landscape',
]);

const boardMargin = 10;
const boardFooter = 19;
export function maxSquareSize(paper, columns, rows) {
  const [w, h] = papers[paper];
  // Round down to an input step so the full pattern clears the margins and ruler.
  const across = (w - 2 * boardMargin) * 10 / columns;
  const down = (h - boardMargin - boardFooter) * 10 / rows;
  return Math.floor(Math.min(across, down)) / 10;
}

export function checkerSheet(board, paper) {
  const { columns, rows, square } = board;
  const [w, h] = papers[paper];
  const page = {
    w,
    h,
    x: (w - columns * square) / 2,
    y: boardMargin + (h - boardMargin - boardFooter - rows * square) / 2,
    rects: [],
    label: `Checkerboard   /   ${columns - 1} x ${rows - 1} inner corners   /   ${square} mm squares`,
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if ((r + c) % 2 === 0)
        page.rects.push([page.x + c * square, page.y + r * square, square, square]);
    }
  }
  return page;
}

const escapeText = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const rounded = (n) => Number(n.toFixed(5));
export function preview(page) {
  const { w, h } = page;
  const rectangles = page.rects
    .map(
      ([x, y, width, height, white]) =>
        `<rect x="${rounded(x)}" y="${rounded(y)}" width="${rounded(width)}" height="${rounded(height)}" fill="${white ? 'white' : 'black'}"/>`,
    )
    .join('');
  const labels = (page.labels ?? [])
    .map(
      ({ text, x, y, size, width }) =>
        `<text x="${rounded(x)}" y="${rounded(y)}" font-size="${size}" textLength="${rounded(width)}" lengthAdjust="spacingAndGlyphs">${escapeText(text)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Printable ${page.label}">
    <rect width="${w}" height="${h}" fill="white"/><g shape-rendering="crispEdges">${rectangles}</g>
    ${page.showOrigin ? originSvg() : ''}
    <g fill="#111" font-family="Arial,sans-serif" font-size="3">${labels}<text x="10" y="${h - 8}">${page.label}</text>
    <text x="${w - 60}" y="${h - 11}">50 mm scale check</text></g>
    <path d="M${w - 60} ${h - 8}v2m0 -1h50m0 -1v2" fill="none" stroke="black" stroke-width=".35"/></svg>`;
}

// Markers stay vector shapes at every print scale. PDF's standard Helvetica
// handles ASCII; draw other scripts with the same browser font as the preview.
function pageStream(page) {
  const pt = (n) => rounded((n * 72) / 25.4);
  const lines = page.rects.map(
    ([x, y, w, h, white]) =>
      `${white ? 1 : 0} g ${pt(x)} ${pt(page.h - y - h)} ${pt(w)} ${pt(h)} re f`,
  );
  function label(x, y, value, fontSize = 8.5) {
    const ascii = value
      .replace(/–/g, '-')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/[()\\]/g, '\\$&');
    lines.push(`0 g BT /F1 ${fontSize} Tf ${pt(x)} ${pt(y)} Td (${ascii}) Tj ET`);
  }
  for (const item of page.labels ?? []) {
    const { x, y, text, size, width } = item;
    if (/^[ -~]*$/.test(text)) {
      label(x, page.h - y, text, pt(size));
    } else {
      const canvas = document.createElement('canvas');
      const scale = 20;
      canvas.width = Math.ceil(width * scale) + 4;
      canvas.height = Math.ceil(size * 2 * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = `${size * scale}px Arial, sans-serif`;
      ctx.fillStyle = 'black';
      ctx.fillText(text, 2, size * scale * 1.4);
      const gray = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const hex = [];
      for (let i = 0; i < gray.length; i += 4) hex.push(gray[i].toString(16).padStart(2, '0'));
      lines.push(`q ${pt(canvas.width / scale)} 0 0 ${pt(canvas.height / scale)} ${pt(x - 2 / scale)} ${pt(page.h - y + size * 1.4 - canvas.height / scale)} cm BI /W ${canvas.width} /H ${canvas.height} /CS /G /BPC 8 /F /AHx ID
${hex.join('')}>
EI Q`);
    }
  }
  if (page.showOrigin) {
    lines.push(originPdf(page.h, pt));
    for (const { x, y, text } of originMark.labels)
      label(x, page.h - y, text, pt(originMark.fontSize));
  }
  label(10, 8, page.label);
  label(page.w - 60, 11, '50 mm scale check');
  const x1 = pt(page.w - 60),
    x2 = pt(page.w - 10);
  lines.push(
    `0 G 0.8 w ${x1} ${pt(7)} m ${x2} ${pt(7)} l S ${x1} ${pt(6)} m ${x1} ${pt(8)} l S ${x2} ${pt(6)} m ${x2} ${pt(8)} l S`,
  );
  return lines.join('\n');
}

export function pdf(input) {
  const pages = Array.isArray(input) ? input : [input];
  const kids = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [i, page] of pages.entries()) {
    const stream = pageStream(page);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${rounded((page.w * 72) / 25.4)} ${rounded((page.h * 72) / 25.4)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let out = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const start = out.length;
  out +=
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
      .join('');
  return new Blob(
    [out + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`],
    {
      type: 'application/pdf',
    },
  );
}
