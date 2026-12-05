import {
  $,
  button,
  dictionaryOptions,
  download,
  icons,
  number,
  saveJSON,
  select,
  status,
} from './ui.js';
import { papers, paperOptions, pdf, preview } from './print.js';
import { parseIds, arrange, markerPage, markerConfig } from './marker-layout.js';

const NS = 'http://www.w3.org/2000/svg';
const unitMm = { mm: 1, cm: 10, in: 25.4 };
const corners = [
  ['top-left', 'Top left'],
  ['top-right', 'Top right'],
  ['bottom-left', 'Bottom left'],
  ['bottom-right', 'Bottom right'],
];
const mm = (n) => Number(n.toFixed(3));
const markerTitle = (m) => (m.name ? `${m.name} (ID ${m.id})` : `ID ${m.id}`);

function hitAreas(svg, placed, side, selected) {
  for (const m of placed) {
    const rect = document.createElementNS(NS, 'rect');
    rect.dataset.marker = m.id;
    rect.setAttribute('x', m.x - side / 2 - 1);
    rect.setAttribute('y', m.y - side / 2 - 1);
    rect.setAttribute('width', side + 2);
    rect.setAttribute('height', side + 2);
    rect.setAttribute('class', selected.has(m.id) ? 'marker-hit selected' : 'marker-hit');
    const title = document.createElementNS(NS, 'title');
    title.textContent = markerTitle(m);
    rect.append(title);
    svg.append(rect);
  }
}

function showSpacing(svg, spacing) {
  const notice = $('spacing-warning');
  notice.hidden = !spacing.zones.length;
  if (notice.hidden) return;
  const ids = spacing.zones.map((zone) => zone.id);
  const who =
    ids.length === 1
      ? `ID ${ids[0]}`
      : `IDs ${ids.slice(0, 6).join(', ')}${ids.length > 6 ? ` and ${ids.length - 6} more` : ''}`;
  const causeNames = {
    marker: 'marker ink',
    name: 'a printed name',
    footer: 'the print footer',
    origin: 'the page origin mark',
    'page edge': 'the page edge',
  };
  const causes = [...spacing.causes].map((key) => causeNames[key]).join(', ');
  const message = `Quiet zone warning for ${who}. Keep one cell (${mm(spacing.cell)} mm) clear of ${causes}.`;
  if (notice.textContent !== message) notice.textContent = message;

  // These guides belong to the interactive preview only. Marker hits are drawn on top.
  const boxes = (items, className) =>
    items
      .map(
        (box) =>
          `<rect class="${className}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}"/>`,
      )
      .join('');
  svg.insertAdjacentHTML(
    'beforeend',
    `<g class="spacing-guides" aria-hidden="true">
    <defs><pattern id="quiet-hatch" patternUnits="userSpaceOnUse" width="2" height="2">
      <rect width="2" height="2" fill="#fff0c9" fill-opacity=".7"/><path d="M-1 1l2-2 M0 2l2-2 M1 3l2-2" stroke="#a74408" stroke-width=".45"/>
    </pattern></defs>
    ${boxes(spacing.overlaps, 'quiet-intrusion')}${boxes(spacing.zones, 'quiet-outline')}</g>`,
  );
}

function setOptions(selectEl, items, id) {
  selectEl.replaceChildren(
    ...items.map((m) => new Option(markerTitle(m), String(m.id), false, m.id === id)),
  );
}

function listCoordinates(container, config) {
  const body = document.createElement('tbody');
  for (const marker of config.markers) {
    const row = body.insertRow();
    const [x, y] = marker.center_m;
    row.insertCell().textContent =
      markerTitle(marker) + (marker.id === config.reference_id ? ' · reference' : '');
    row.insertCell().textContent = mm(x * 1000);
    row.insertCell().textContent = mm(y * 1000);
  }
  container.append(body);
}

export function openMarkerEditor(state) {
  const design = (state.printDesign ??= {
    dictionary: state.dictionary,
    side: state.side,
    paper: 'A4',
    mode: 'sheet',
    unit: 'mm',
    corner: 'top-left',
    endpoint: 'edge',
    showOrigin: true,
    ids: '0',
    selected: 0,
    reference: 0,
    settings: new Map(),
    expanded: false,
  });
  $('controls').innerHTML =
    select('dictionary', 'Dictionary', dictionaryOptions(state.dictionaries), design.dictionary) +
    `<div><label for="marker-ids">Marker IDs</label><div class="id-entry"><input type="text" id="marker-ids" autocomplete="off" spellcheck="false" aria-describedby="id-hint">
     ${button('add-marker', 'Add next ID')}</div></div>
     <p class="hint field-hint" id="id-hint">Enter IDs or ranges, for example 0, 7, 12–15.</p>
     <div class="pair">${number('size', 'Marker size (mm)', design.side, 3, Math.min(...papers[design.paper]), 0.1)}${select('paper', 'Paper', paperOptions, design.paper)}</div>
     ${select(
       'print-mode',
       'Print layout',
       [
         ['sheet', 'Together on one sheet'],
         ['separate', 'One marker per page'],
       ],
       design.mode,
     )}
     <label class="origin-toggle"><input id="print-origin" type="checkbox" ${design.showOrigin ? 'checked' : ''}> Print page origin and X/Y axes</label>
     <div class="actions print-actions">${button('pdf', 'Download PDF', 'download', true)}${button('layout', 'Download marker config', 'download')}</div>`;
  $('marker-ids').value = design.ids;
  $('sheet-tools').innerHTML =
    `<label>Active marker<select id="active-marker"></select></label>${button('individual-pdf', 'Download this marker', 'download')}`;
  $('marker-editor').hidden = false;
  $('marker-editor').innerHTML =
    `<details class="editor-card"><summary>Position &amp; names</summary>
    <div class="editor-fields"><label>Marker name<input id="marker-name" type="text" maxlength="100" placeholder="Optional" aria-describedby="name-hint"></label>
    <p class="hint field-hint" id="name-hint">This name prints beneath the marker.</p>
    <fieldset class="edge-position"><legend>Position from paper edges</legend>
    <div class="pair">${select('position-corner', 'Measure from', corners, design.corner)}
    ${select(
      'position-endpoint',
      'Measure to',
      [
        ['edge', 'Black marker edge'],
        ['centre', 'Marker centre'],
      ],
      design.endpoint,
    )}</div>
    <div class="edge-distances"><label><span id="edge-x-label"></span><input id="marker-x" type="number" min="0" step="any" required></label>
    <label><span id="edge-y-label"></span><input id="marker-y" type="number" min="0" step="any" required></label>
    ${select(
      'position-unit',
      'Units',
      [
        ['mm', 'mm'],
        ['cm', 'cm'],
        ['in', 'inches'],
      ],
      design.unit,
    )}</div>
    <p class="hint" id="page-centre"></p></fieldset>
    <div class="sheet-only">
    <label>Reference marker<select id="reference-marker"></select></label>
    <p class="hint">The reference centre is the origin. X points right, Y points up and Z points out of the sheet. Keep the sheet flat to use this layout directly.</p>
    <table class="coordinates"><thead><tr><th>Marker</th><th>X (mm)</th><th>Y (mm)</th></tr></thead></table>
    ${button('auto-arrange', 'Auto-arrange')}</div>
    </div></details>`;
  const editor = $('marker-editor').querySelector('details');
  editor.open = design.expanded;
  editor.ontoggle = () => {
    design.expanded = editor.open;
  };
  $('preview-title').textContent = 'Sheet preview';
  $('output-icon').dataset.icon = 'sheet';
  $('viewport').className = 'marker-canvas';
  $('sheet').hidden = false;
  $('image').hidden = $('empty').hidden = true;
  let markerList = [],
    placed = [],
    printable,
    config,
    placementError,
    spacing,
    bounds,
    drag;
  const selection = new Set();
  function selectOne(id) {
    selection.clear();
    selection.add(id);
    design.selected = id;
  }
  const data = (id) => {
    if (!design.settings.has(id)) design.settings.set(id, { id, name: '', position: null });
    return design.settings.get(id);
  };
  const arrangeMarkers = (markers) =>
    arrange(
      markers,
      design.side,
      state.dictionaries[design.dictionary],
      design.paper,
      design.dictionary,
      design.showOrigin,
    );
  const pageFor = (positions) =>
    markerPage(
      state.dictionaries[design.dictionary],
      design.dictionary,
      design.side,
      design.paper,
      positions,
      design.showOrigin,
    );

  function draw() {
    $('sheet').innerHTML = preview(printable);
    const isSheet = design.mode === 'sheet';
    showSpacing($('sheet').firstElementChild, spacing);
    if (isSheet) hitAreas($('sheet').firstElementChild, placed, design.side, selection);
    const dragHint =
      selection.size > 1
        ? `${selection.size} selected · Drag to move together`
        : markerList.length > 1
          ? 'Shift-click to select multiple'
          : 'Drag to arrange';
    $('caption').textContent = isSheet
      ? `${markerList.length} marker${markerList.length === 1 ? '' : 's'} · ${design.side} mm · ${dragHint}`
      : `Page ${markerList.findIndex((m) => m.id === design.selected) + 1} of ${markerList.length} · ID ${design.selected}`;
  }

  function edgeSettings(axis) {
    const horizontal = axis === 'x';
    const fromFarEdge = horizontal
      ? design.corner.endsWith('right')
      : design.corner.startsWith('bottom');
    const length = papers[design.paper][horizontal ? 0 : 1];
    const edge = horizontal ? (fromFarEdge ? 'right' : 'left') : fromFarEdge ? 'bottom' : 'top';
    return { fromFarEdge, length, edge };
  }

  function showDistances(marker) {
    const scale = unitMm[design.unit];
    // Round only the displayed number; changing units or corners never moves the marker.
    for (const axis of ['x', 'y']) {
      const { fromFarEdge, length, edge } = edgeSettings(axis);
      const distance =
        (fromFarEdge ? length - marker[axis] : marker[axis]) -
        (design.endpoint === 'edge' ? design.side / 2 : 0);
      const input = $('marker-' + axis);
      $('edge-' + axis + '-label').textContent = `From ${edge} (${design.unit})`;
      input.max = length / scale;
      input.value = Number((distance / scale).toFixed(6));
    }
    $('page-centre').textContent =
      `Marker centre from the top-left page origin: X ${mm(marker.x)} mm right, Y ${mm(marker.y)} mm down.`;
  }

  function update(syncSelection = true) {
    const dimensions = papers[design.paper];
    $('preview-tag').textContent = design.paper + '  /  Landscape';
    $('detail').textContent = dimensions.join(' × ') + ' mm';
    $('size').max = Math.min(...dimensions);
    try {
      const ids = parseIds(design.ids, state.dictionaries[design.dictionary].count);
      if (!$('size').validity.valid)
        throw new Error(`Enter a marker size between 3 and ${$('size').max} mm for ${design.paper}.`);
      design.side = $('size').valueAsNumber;
      markerList = ids.map(data);
      for (const id of selection) {
        if (!ids.includes(id)) selection.delete(id);
      }
      if (!ids.includes(design.selected))
        design.selected = selection.values().next().value ?? ids[0];
      if (!ids.includes(design.reference)) design.reference = ids[0];
      const selected = data(design.selected),
        isSheet = design.mode === 'sheet';
      const layout = arrangeMarkers(isSheet ? markerList : [selected]);
      placed = layout.placed;
      bounds = layout.bounds;
      spacing = layout.spacing;
      placementError = layout.error;
      printable = pageFor(placed);
      config = markerConfig(
        design.dictionary,
        design.side,
        placed,
        isSheet ? design.reference : selected.id,
        design.paper,
      );
      if (!placementError) {
        if (state.dictionary !== design.dictionary || state.side !== design.side)
          state.mountedViews = [];
        state.layout = config;
        state.dictionary = design.dictionary;
        state.side = design.side;
      }
      $('sheet-tools').hidden = markerList.length < 2;
      editor.querySelector('.sheet-only').hidden = !isSheet;
      if (syncSelection) {
        setOptions($('active-marker'), markerList, selected.id);
        setOptions($('reference-marker'), markerList, design.reference);
        $('marker-name').value = selected.name;
      }
      const m = placed.find((m) => m.id === selected.id);
      showDistances(m);
      const table = editor.querySelector('table');
      table.tBodies[0]?.remove();
      listCoordinates(table, config);
      $('pdf').disabled = $('layout').disabled = !!placementError;
      $('individual-pdf').disabled = !!arrangeMarkers([
        { ...selected, position: { x: m.x, y: m.y } },
      ]).error;
      $('layout').textContent = isSheet
        ? 'Download marker config'
        : `Download config for ID ${selected.id}`;
      $('individual-pdf').textContent = `Download PDF for ID ${selected.id}`;
      editor.querySelector('.editor-fields').inert = false;
      draw();
      status(placementError, !!placementError);
    } catch (error) {
      placed = [];
      printable = config = null;
      $('sheet').replaceChildren();
      $('spacing-warning').hidden = true;
      $('sheet-tools').hidden = true;
      $('pdf').disabled = $('layout').disabled = $('individual-pdf').disabled = true;
      editor.querySelector('.editor-fields').inert = true;
      $('caption').textContent = 'Adjust print settings';
      status(error.message, true);
    }
  }
  $('add-marker').onclick = () => {
    try {
      const count = state.dictionaries[design.dictionary].count;
      const ids = design.ids.trim() ? parseIds(design.ids, count) : [];
      const used = new Set(ids);
      let next = ((ids.at(-1) ?? -1) + 1) % count;
      if (used.size >= count) throw new Error('All IDs in this dictionary are selected.');
      while (used.has(next)) next = (next + 1) % count;
      design.ids = design.ids.trim() ? design.ids.trim() + ', ' + next : String(next);
      selectOne(next);
      $('marker-ids').value = design.ids;
      update();
    } catch (error) {
      status(error.message, true);
    }
  };
  $('marker-ids').oninput = (e) => {
    design.ids = e.target.value;
    update();
  };
  $('size').oninput = () => update();
  $('paper').onchange = (e) => {
    design.paper = e.target.value;
    update();
  };
  $('dictionary').onchange = (e) => {
    design.dictionary = e.target.value;
    update();
  };
  for (const key of ['unit', 'corner', 'endpoint']) {
    $('position-' + key).onchange = (e) => {
      design[key] = e.target.value;
      update(false);
    };
  }
  $('print-origin').onchange = (e) => {
    design.showOrigin = e.target.checked;
    update(false);
  };
  $('print-mode').onchange = (e) => {
    selection.clear();
    design.mode = e.target.value;
    update();
  };
  $('active-marker').onchange = (e) => {
    selectOne(Number(e.target.value));
    update();
  };
  $('reference-marker').onchange = (e) => {
    design.reference = Number(e.target.value);
    update();
  };
  $('marker-name').oninput = (e) => {
    data(design.selected).name = e.target.value;
    update(false);
    for (const id of ['active-marker', 'reference-marker']) {
      const option = $(id).querySelector(`option[value="${design.selected}"]`);
      if (option) option.textContent = markerTitle(data(design.selected));
    }
  };
  function freezePositions() {
    for (const m of placed) data(m.id).position ??= { x: m.x, y: m.y };
  }
  for (const axis of ['x', 'y']) {
    $('marker-' + axis).onchange = (e) => {
      if (!e.target.validity.valid) {
        const m = placed.find((m) => m.id === design.selected);
        showDistances(m);
        status('Enter a distance from zero to the paper dimension in the selected units.', true);
        return;
      }
      freezePositions();
      data(design.selected).position[axis] = {
        distanceMm: e.target.valueAsNumber * unitMm[design.unit],
        fromFarEdge: edgeSettings(axis).fromFarEdge,
        toEdge: design.endpoint === 'edge',
      };
      update(false);
    };
  }
  $('auto-arrange').onclick = () => {
    markerList.forEach((m) => (m.position = null));
    update();
  };
  $('pdf').onclick = () => {
    if (design.mode === 'sheet') download('markers.pdf', pdf(printable));
    else {
      const pages = [];
      for (const m of markerList) {
        const result = arrangeMarkers([m]);
        if (result.error) {
          design.selected = m.id;
          update();
          return;
        }
        pages.push(pageFor(result.placed));
      }
      download('markers.pdf', pdf(pages));
    }
  };
  $('layout').onclick = () =>
    saveJSON(design.mode === 'sheet' ? 'markers.json' : `marker-${design.selected}.json`, config);
  $('individual-pdf').onclick = () => {
    const active = placed.find((m) => m.id === design.selected);
    download(`marker-${active.id}.pdf`, pdf(pageFor([active])));
  };

  const surface = $('sheet');
  function point(event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(
      surface.firstElementChild.getScreenCTM().inverse(),
    );
  }
  surface.onpointerdown = (e) => {
    if (design.mode !== 'sheet' || e.button !== 0 || !e.isPrimary || drag) return;
    const hit = e.target.closest('[data-marker]');
    if (!hit) {
      if (!e.shiftKey && selection.size) {
        selection.clear();
        update();
      }
      return;
    }
    e.preventDefault();
    const id = Number(hit.dataset.marker);
    const alreadySelected = selection.has(id);
    // A click on a selected marker may turn into a drag of the whole group.
    // Resolve single selection or Shift-toggle on release after a stationary click.
    if (!alreadySelected && !e.shiftKey) selection.clear();
    selection.add(id);
    design.selected = id;
    const members = placed.filter((m) => selection.has(m.id));
    drag = {
      pointer: e.pointerId,
      id,
      start: point(e),
      clientX: e.clientX,
      clientY: e.clientY,
      toggleOff: e.shiftKey && alreadySelected,
      extend: e.shiftKey,
      moved: false,
      members,
      minX: Math.max(...members.map((m) => bounds.left - (m.x - m.width / 2))),
      maxX: Math.min(...members.map((m) => bounds.right - (m.x + m.width / 2))),
      minY: Math.max(...members.map((m) => bounds.top - (m.y - design.side / 2))),
      maxY: Math.min(...members.map((m) => bounds.bottom - (m.y - design.side / 2 + m.height))),
    };
    surface.setPointerCapture(e.pointerId);
    update();
  };
  surface.onpointermove = (e) => {
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) < 3) return;
      freezePositions();
      drag.moved = true;
    }
    const p = point(e);
    const dx = Math.max(drag.minX, Math.min(drag.maxX, mm(p.x - drag.start.x)));
    const dy = Math.max(drag.minY, Math.min(drag.maxY, mm(p.y - drag.start.y)));
    for (const m of drag.members) data(m.id).position = { x: m.x + dx, y: m.y + dy };
    update(false);
  };
  surface.onpointerup = (e) => {
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.moved) {
      if (drag.toggleOff) {
        selection.delete(drag.id);
        design.selected = selection.values().next().value ?? drag.id;
      } else if (!drag.extend) selectOne(drag.id);
      update();
    }
    drag = null;
  };
  surface.onlostpointercapture = () => {
    drag = null;
  };
  update();
  icons(editor);
  return () => {
    surface.onpointerdown =
      surface.onpointermove =
      surface.onpointerup =
      surface.onlostpointercapture =
        null;
    $('marker-editor').replaceChildren();
  };
}
