import { $, icons, status, button, number, select, note, download } from './ui.js';
import { papers, paperOptions, maxSquareSize, checkerSheet, preview, pdf } from './print.js';
import { openMarkerEditor } from './marker-editor.js';
import { openCapture } from './capture.js';

const state = {
  board: { columns: 9, rows: 7, square: 25 },
  paper: 'A4',
  dictionary: 'DICT_4X4_50',
  side: 50,
  views: [],
  imageSize: null,
  camera: null,
  device: '',
  cameraLabel: '',
  viewCamera: '',
  layout: null,
  mountedViews: [],
  dictionaries: {},
};
const stages = {
  checkerboard: [
    'Checkerboard generator',
    'Create a true-to-scale calibration target for your camera.',
    'Print settings',
  ],
  calibrate: [
    'Calibrate your camera',
    'Use the same camera, resolution, focus and zoom you’ll use for tracking.',
    'Calibration setup',
  ],
  markers: [
    'Marker generator',
    'Print markers, individually or together on a sheet.',
    'Marker settings',
  ],
  test: [
    'Live marker test',
    'Identify markers and use your calibration to measure their pose.',
    'Tracking setup',
  ],
};
let closeCapture, page, routeId;
function readNumber(id) {
  const el = $(id);
  if (!el.validity.valid)
    throw new Error(
      `Enter a valid ${el.parentElement.firstChild.textContent.toLowerCase()} (${el.min}–${el.max}).`,
    );
  return el.valueAsNumber;
}
function checkerboardView() {
  const paper = select('paper', 'Paper format', paperOptions, state.paper);
  const squareLimit = maxSquareSize(state.paper, state.board.columns, state.board.rows);
  $('controls').innerHTML =
    `${paper}<div class="pair">${number('cols', 'Columns (squares)', state.board.columns, 4, 30)}${number('rows', 'Rows (squares)', state.board.rows, 4, 30)}</div>
     ${number('size', 'Square size (mm)', state.board.square, 1, squareLimit, 0.1)}<p class="hint" id="geometry"></p>
     ${button('fit-board', 'Fit square size to paper')}
     <div class="actions print-actions">${button('pdf', 'Download PDF', 'download', true)}</div>`;
  $('preview-title').textContent = 'Sheet preview';
  $('output-icon').dataset.icon = 'sheet';
  $('viewport').className = '';
  $('sheet').hidden = false;
  $('empty').hidden = $('image').hidden = true;
  function update() {
    const paper = $('paper').value;
    state.paper = paper;
    $('preview-tag').textContent = paper + '  /  Landscape';
    $('detail').textContent = papers[paper].join(' × ') + ' mm';
    $('fit-board').hidden = true;
    try {
      const columns = readNumber('cols');
      const rows = readNumber('rows');
      const limit = maxSquareSize(paper, columns, rows);
      $('size').max = limit;
      if ($('size').validity.rangeOverflow) {
        $('fit-board').textContent = `Use ${limit} mm squares`;
        $('fit-board').hidden = false;
        throw new Error(
          `A ${columns} × ${rows} checkerboard on ${paper} fits squares up to ${limit} mm. Choose a smaller square, fewer squares or larger paper.`,
        );
      }
      const board = { columns, rows, square: readNumber('size') };
      page = checkerSheet(board, paper);
      if (JSON.stringify(board) !== JSON.stringify(state.board)) {
        state.views = [];
        state.imageSize = null;
        state.viewCamera = '';
      }
      state.board = board;
      $('geometry').textContent = `${columns - 1} × ${rows - 1} inner corners for calibration.`;
      $('caption').textContent = `${columns} × ${rows} squares`;
      $('sheet').innerHTML = preview(page);
      $('pdf').disabled = false;
      status();
    } catch (error) {
      page = null;
      $('sheet').replaceChildren();
      $('caption').textContent = 'Adjust print settings';
      $('geometry').textContent = '';
      $('pdf').disabled = true;
      status(error.message, true);
    }
  }
  $('controls').oninput = update;
  $('fit-board').onclick = () => {
    $('size').value = $('size').max;
    update();
  };
  $('pdf').onclick = () => download('checkerboard.pdf', pdf(page));
  update();
}
function route() {
  const path = location.hash.slice(1);
  const stage = Object.hasOwn(stages, path) ? path : 'checkerboard';
  if (routeId === stage) return;
  closeCapture?.();
  closeCapture = null;
  routeId = stage;
  $('controls').oninput = null;
  status();
  const [title, description, settings] = stages[stage];
  $('title').textContent = title;
  document.title = title + ' · MarkerStudio';
  $('description').textContent = description;
  $('calibration-steps').hidden = stage !== 'calibrate';
  $('settings-title').textContent = settings;
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === '#' + stage) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  for (const id of ['marker-editor', 'sheet-tools', 'spacing-warning', 'coverage'])
    $(id).hidden = true;
  if (stage === 'checkerboard' || stage === 'markers') {
    note(
      'ruler',
      'Print at actual size',
      'Use 100% scale and check the 50 mm line with a ruler after printing.',
      stage === 'checkerboard' ? 'calibrate' : 'test',
      stage === 'checkerboard' ? 'Calibrate camera' : 'Test markers',
    );
    if (stage === 'markers') closeCapture = openMarkerEditor(state);
    else checkerboardView();
  } else closeCapture = openCapture(stage, state);
  icons();
}
try {
  const response = await fetch('./dictionaries.json');
  if (!response.ok) throw new Error('Could not load marker dictionaries. Reload to retry.');
  state.dictionaries = await response.json();
  route();
  window.addEventListener('hashchange', route);
} catch (error) {
  status(error.message, true);
}
