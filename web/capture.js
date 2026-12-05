import {
  dictionaryOptions,
  $,
  button,
  fileInput,
  select,
  icons,
  status,
  note,
  saveJSON,
} from './ui.js';
import { calibrationSlot, maxCalibrationViews, sampleParameters, showCoverage } from './coverage.js';
import { runVision } from './vision-client.js';

const minimumViews = 5;
const redundantView = 'view too similar to improve the retained set';
const vector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
function validCamera(c) {
  return (
    c?.version === 1 &&
    vector(c.image_size, 2) &&
    c.image_size.every((n) => n > 0 && Number.isInteger(n)) &&
    Array.isArray(c.camera_matrix) &&
    c.camera_matrix.length === 3 &&
    c.camera_matrix.every((r) => vector(r, 3)) &&
    c.camera_matrix[0][0] > 0 &&
    c.camera_matrix[1][1] > 0 &&
    c.camera_matrix[2][2] === 1 &&
    [4, 5, 8, 12, 14].includes(c.distortion_coefficients?.length) &&
    c.distortion_coefficients.every(Number.isFinite)
  );
}
function validLayout(c, dictionaries) {
  const d = dictionaries[c?.dictionary];
  return (
    c?.version === 1 &&
    !!d &&
    Number.isFinite(c.marker_size_mm) &&
    c.marker_size_mm > 0 &&
    Array.isArray(c.markers) &&
    c.markers.length > 0 &&
    new Set(c.markers.map((m) => m.id)).size === c.markers.length &&
    c.markers.every(
      (m) =>
        Number.isInteger(m.id) &&
        m.id >= 0 &&
        m.id < d.count &&
        Array.isArray(m.corners_m) &&
        m.corners_m.length === 4 &&
        m.corners_m.every((p) => vector(p, 3)),
    )
  );
}
function sameView(a, b, size) {
  const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const mean = (flip) =>
    a.reduce((sum, p, i) => sum + distance(p, b[flip ? b.length - 1 - i : i]), 0) / a.length;
  return Math.min(mean(false), mean(true)) < Math.min(...size) * 0.012;
}
function drawCheck(ctx, corners, width) {
  const r = Math.max(2, width / 320);
  ctx.fillStyle = '#53bcff';
  ctx.strokeStyle = '#12385b';
  ctx.lineWidth = r / 2;
  for (const [x, y] of corners) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
}
function drawTags(ctx, result) {
  const line = Math.max(2, ctx.canvas.width / 350);
  ctx.lineWidth = line;
  ctx.font = `bold ${line * 6}px system-ui`;
  for (const m of result.markers) {
    ctx.strokeStyle = '#64caff';
    ctx.fillStyle = '#64caff';
    ctx.beginPath();
    m.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    const [x, y] = m.corners[0],
      label = 'ID ' + m.id;
    const top = Math.max(line * 7, y - line);
    ctx.fillRect(x, top - line * 7, ctx.measureText(label).width + line * 3, line * 8);
    ctx.fillStyle = '#123453';
    ctx.fillText(label, x + line, top - line);
  }
  const axes = result.bundle?.axes;
  if (axes)
    axes.slice(1).forEach(([x, y], i) => {
      ctx.strokeStyle = ['#e74b42', '#38ba63', '#407eea'][i];
      ctx.beginPath();
      ctx.moveTo(...axes[0]);
      ctx.lineTo(x, y);
      ctx.stroke();
    });
}
const mm = (m) => Math.round(m * 1000) + ' mm';
export function openCapture(stage, state) {
  const calibrating = stage === 'calibrate';
  const video = $('video'),
    canvas = $('image'),
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stream,
    timer,
    active = true,
    busy = false,
    generation = 0,
    lastDetection,
    photo,
    ready = false;
  let overlayUntil = 0,
    detectionRevision = 0;
  const dicts = dictionaryOptions(state.dictionaries);
  const testSettings =
    select('track-dictionary', 'Dictionary', dicts, state.dictionary) +
    `<label>Marker size (mm)<input id="track-size" type="number" step="any" min=".01" required value="${state.side}"></label>`;
  const common = `<label>Camera<select id="device"><option value="">Default camera</option></select></label>
    <div class="actions">${button('start', 'Start camera', 'camera', true)}
    ${fileInput('photos', calibrating ? 'Select checkerboard photos' : 'Test an image', 'image/*', calibrating)}</div>`;
  const calibrationControls = `<div class="count" id="count"></div><div class="actions">
    ${button('sample', 'Capture checkerboard view', 'focus')}${button('solve', 'Calculate calibration', 'aperture')}
    ${button('export', 'Download camera.json', 'download')}${button('clear', 'Clear captured views')}</div>`;
  const testControls = `<div class="actions">${fileInput('import-camera', 'Load camera.json', '.json,application/json')}
    ${fileInput('import-layout', 'Load marker config', '.json,application/json')}</div><p class="hint" id="loaded"></p>
    <details id="pose-values" hidden><summary>Pose measurements</summary><div id="pose-list"></div></details>
    <details><summary>Measure a mounted bundle</summary><p class="hint">Use equal-size markers on a rigid object. Capture overlapping views from different angles, with at least two markers visible together.</p>
    <div class="actions">${button('bundle-view', 'Capture bundle view', 'focus')}${button('build-bundle', 'Save measured bundle', 'download')}${button('clear-bundle', 'Clear bundle views')}</div><p class="hint" id="bundle-count"></p></details>`;
  $('controls').innerHTML =
    (calibrating ? '' : testSettings) +
    common +
    '<hr class="rule">' +
    (calibrating ? calibrationControls : testControls);
  $('output-icon').dataset.icon = 'camera';
  $('preview-title').textContent = calibrating ? 'Checkerboard capture' : 'Detection preview';
  $('viewport').className = 'capture';
  $('sheet').hidden = true;
  $('empty').innerHTML =
    `<i data-icon="${calibrating ? 'camera' : 'scan'}"></i><h3>Camera is off</h3><p>${calibrating ? 'Start your camera or select checkerboard photos.' : 'Start your camera or select an image to find markers.'}</p>`;
  $('empty').hidden = false;
  canvas.hidden = true;
  $('preview-tag').textContent = 'Camera off';
  $('caption').textContent = calibrating ? 'Waiting for a checkerboard' : 'Waiting for an image';
  $('detail').textContent = '';
  if (calibrating)
    note(
      'board',
      `${state.board.columns - 1} × ${state.board.rows - 1} inner corners · ${state.board.square} mm squares`,
      'Check that these dimensions match your printed board.',
      'checkerboard',
      'Edit checkerboard',
    );
  else
    note(
      'focus',
      'Check the printed size',
      'Pose uses the width of the black marker, your camera calibration and the same capture resolution.',
      'markers',
      'Generate markers',
    );
  function updateCoverage() {
    showCoverage($('coverage'), state, minimumViews);
  }
  if (calibrating) {
    $('minimum-views').textContent = minimumViews;
    $('coverage').hidden = false;
    updateCoverage();
  }
  function update() {
    if (!active) return;
    $('start').textContent = stream ? 'Stop camera' : 'Start camera';
    $('start').disabled = busy && !stream;
    $('device').disabled = !!stream || busy;
    $('photos').disabled = busy;
    if (calibrating) {
      $('count').textContent = `${state.views.length} retained views · minimum ${minimumViews} · limit ${maxCalibrationViews}`;
      $('sample').disabled = !stream || busy;
      $('solve').disabled = state.views.length < minimumViews || busy;
      $('clear').disabled = !state.views.length || busy;
      $('export').disabled = !state.camera || busy;
    } else {
      for (const id of ['track-dictionary', 'track-size', 'import-camera', 'import-layout'])
        $(id).disabled = busy;
      $('loaded').textContent = [
        state.camera ? 'Camera calibration loaded' : 'ID detection available without calibration',
        state.layout ? `${state.layout.markers.length} configured marker(s)` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      $('bundle-count').textContent = `${state.mountedViews.length} captured views · minimum 3`;
      $('bundle-view').disabled =
        busy || (lastDetection?.markers.filter((m) => m.rvec).length || 0) < 2;
      $('build-bundle').disabled = busy || state.mountedViews.length < 3;
      $('clear-bundle').disabled = busy || !state.mountedViews.length;
    }
  }
  async function refreshDevices() {
    try {
      const devices = await navigator.mediaDevices?.enumerateDevices();
      if (!active || !devices) return;
      const list = $('device');
      list.replaceChildren(new Option('Default camera', ''));
      for (const d of devices.filter((d) => d.kind === 'videoinput' && d.deviceId)) {
        list.add(new Option(d.label || `Camera ${list.options.length}`, d.deviceId));
      }
      list.value = state.device;
    } catch {
      /* The default camera still works when enumeration is unavailable. */
    }
  }
  async function engine() {
    if (ready) return;
    status('Loading the vision engine for this device…');
    await runVision('ready');
    ready = true;
  }
  function showFrame(source, w, h) {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(source, 0, 0, w, h);
    canvas.hidden = false;
    $('empty').hidden = true;
  }
  function stopCamera() {
    ++generation;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    lastDetection = null;
  }
  function activeCamera(size) {
    const c = state.camera;
    if (!c || c.image_size.some((n, i) => n !== size[i])) return null;
    if (stream && c.camera_label && c.camera_label !== state.cameraLabel) return null;
    return c;
  }
  async function detect(source, w, h, sequence) {
    showFrame(source, w, h);
    const revision = detectionRevision;
    const camera = activeCamera([w, h]);
    const options = {
      image_size: [w, h],
      dictionary: state.dictionary,
      side: state.side,
      camera,
      layout: state.layout?.markers || [],
    };
    const data = await runVision('detect', options, ctx.getImageData(0, 0, w, h));
    if (!active || sequence !== generation || revision !== detectionRevision) return;
    lastDetection = data;
    drawTags(ctx, data);
    $('caption').textContent = data.markers.length
      ? data.markers
          .map((m) => `ID ${m.id}${m.distance_m ? ' · ' + mm(m.distance_m) : ''}`)
          .join('   /   ')
      : 'No markers found';
    $('detail').textContent = data.bundle
      ? 'Layout origin · ' + mm(data.bundle.distance_m)
      : `${w} × ${h} px`;
    const poses = data.markers.filter((m) => m.rvec).map((m) => [`ID ${m.id}`, m]);
    if (data.bundle) poses.unshift(['Layout', data.bundle]);
    $('pose-values').hidden = !poses.length;
    $('pose-list').replaceChildren(
      ...poses.map(([name, pose]) => {
        const row = document.createElement('p');
        row.className = 'hint';
        row.textContent = `${name} · XYZ (mm) [${pose.tvec_m.map((x) => (1000 * x).toFixed(1)).join(', ')}] · rotation vector (rad) [${pose.rvec.map((x) => x.toFixed(3)).join(', ')}]`;
        return row;
      }),
    );
    if (state.camera && !camera)
      status(
        'Calibration belongs to a different camera or resolution. IDs are available. Use a matching calibration for pose.',
      );
    else if (ready && $('status').textContent.startsWith('Loading')) status();
    update();
  }
  async function loop(sequence) {
    if (!active || !stream || sequence !== generation) return;
    if (!busy && video.readyState >= 2) {
      try {
        if (calibrating) {
          if (performance.now() >= overlayUntil)
            showFrame(video, video.videoWidth, video.videoHeight);
        } else await detect(video, video.videoWidth, video.videoHeight, sequence);
      } catch (error) {
        if (active && sequence === generation) {
          stopCamera();
          status(error.message, true);
          update();
        }
        return;
      }
    }
    if (active && stream && sequence === generation)
      timer = setTimeout(() => loop(sequence), calibrating ? 75 : 45);
  }
  async function action(fn) {
    if (busy) return;
    busy = true;
    update();
    status();
    try {
      await fn();
    } catch (error) {
      if (active) status(error.message, true);
    } finally {
      busy = false;
      update();
    }
  }
  $('start').onclick = () => {
    if (stream) {
      stopCamera();
      $('preview-tag').textContent = 'Camera off';
      status('Camera stopped.');
      update();
      return;
    }
    action(async () => {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error('Camera access needs HTTPS or localhost. You can also select photos.');
      const device = $('device').value;
      state.device = device;
      if (!calibrating) await engine();
      if (!active) return;
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          ...(device ? { deviceId: { exact: device } } : { facingMode: { ideal: 'environment' } }),
        },
      });
      if (!active) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      photo?.close();
      photo = null;
      stream = media;
      state.cameraLabel = media.getVideoTracks()[0].label;
      video.srcObject = media;
      try {
        await video.play();
      } catch (error) {
        stopCamera();
        throw error;
      }
      if (!active || !stream) return;
      media.getVideoTracks()[0].onended = () => {
        if (stream === media) {
          stopCamera();
          $('preview-tag').textContent = 'Camera off';
          status('Camera disconnected.');
          update();
        }
      };
      await refreshDevices();
      if (!active || !stream) return;
      $('preview-tag').textContent = 'Live camera';
      status();
      loop(++generation);
    });
  };
  async function captureView(source, w, h, label) {
    if (state.imageSize && (w !== state.imageSize[0] || h !== state.imageSize[1])) {
      return 'different image resolution';
    }
    if (label && state.viewCamera && label !== state.viewCamera) return 'different camera';
    showFrame(source, w, h);
    const view = await runVision(
      'checker',
      { image_size: [w, h], board: state.board },
      ctx.getImageData(0, 0, w, h),
    );
    if (!active) return '';
    if (!view) return 'whole checkerboard was not found';
    const { corners } = view;
    drawCheck(ctx, corners, w);
    overlayUntil = performance.now() + 1000;
    $('caption').textContent = `${corners.length} corners detected`;
    $('detail').textContent = `${w} × ${h} px`;
    const resolution = [w, h];
    view.coverage = sampleParameters(corners, state.board.columns - 1, resolution);
    const slot = calibrationSlot(state.views, view);
    if (slot < 0) return redundantView;
    const replacing = slot < state.views.length;
    state.views[slot] = view;
    state.imageSize = resolution;
    if (label) state.viewCamera = label;
    updateCoverage();
    return replacing ? 'replaced' : 'added';
  }
  if (calibrating) {
    $('sample').onclick = () =>
      action(async () => {
        await engine();
        if (!active || !stream) return;
        const result = await captureView(
          video,
          video.videoWidth,
          video.videoHeight,
          state.cameraLabel,
        );
        if (!active) return;
        if (result === 'added') status('View captured. Move or tilt the board before the next capture.');
        else if (result === 'replaced') status('View kept. It replaces a less distinct capture.');
        else status('View skipped — ' + result + '.');
      });
    $('clear').onclick = () => {
      state.views = [];
      state.imageSize = null;
      state.viewCamera = '';
      updateCoverage();
      status('Captured views cleared.');
      update();
    };
    $('solve').onclick = () =>
      action(async () => {
        await engine();
        if (!active) return;
        status('Computing camera intrinsics…');
        const camera = await runVision('calibrate', {
          board: state.board,
          image_size: state.imageSize,
          views: state.views.map((view) => view.corners),
        });
        if (!active) return;
        if (state.viewCamera) camera.camera_label = state.viewCamera;
        state.camera = camera;
        state.mountedViews = [];
        status(
          `Calibration complete. RMS reprojection error: ${camera.rms_px.toFixed(3)} pixels across ${camera.views} views.`,
        );
        $('caption').textContent = 'Camera calibration ready';
        $('detail').textContent = `${camera.rms_px.toFixed(3)} px RMS`;
        note(
          'scan',
          'Calibration is ready',
          'Download camera.json to reuse these intrinsics or test a marker now.',
          'test',
          'Test markers',
        );
        icons($('notes'));
      });
    $('export').onclick = () => saveJSON('camera.json', state.camera);
  }
  $('photos').onchange = (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    action(async () => {
      stopCamera();
      await engine();
      if (!active) return;
      let added = 0;
      let replaced = 0;
      const reasons = new Map();
      for (const [index, file] of files.entries()) {
        status(`Processing image ${index + 1} of ${files.length}…`);
        let bitmap;
        try {
          bitmap = await createImageBitmap(file);
          if (!active) return;
          $('preview-tag').textContent = 'Selected image';
          if (calibrating) {
            const result = await captureView(bitmap, bitmap.width, bitmap.height, '');
            if (result === 'added') added++;
            else if (result === 'replaced') replaced++;
            else reasons.set(result, (reasons.get(result) || 0) + 1);
          } else {
            photo?.close();
            photo = bitmap;
            bitmap = null;
            await detect(photo, photo.width, photo.height, generation);
          }
        } catch (error) {
          if (!calibrating) throw error;
          reasons.set(error.message, (reasons.get(error.message) || 0) + 1);
        } finally {
          bitmap?.close();
        }
        if (!active) return;
      }
      if (calibrating) {
        const summary = [`${added} added`];
        if (replaced) summary.push(`${replaced} replacement${replaced === 1 ? '' : 's'}`);
        for (const [why, n] of reasons) summary.push(`${n} skipped (${why})`);
        status(summary.join(' · '), added + replaced === 0 && !reasons.has(redundantView));
      } else if (activeCamera([photo.width, photo.height]) || !state.camera) status();
    });
  };
  function refreshDetection() {
    lastDetection = null;
    update();
    if (photo && !busy) action(() => detect(photo, photo.width, photo.height, ++generation));
  }
  if (!calibrating) {
    function resetTracking() {
      detectionRevision++;
      state.mountedViews = [];
      state.layout = null;
      refreshDetection();
    }
    $('track-dictionary').onchange = (e) => {
      state.dictionary = e.target.value;
      resetTracking();
    };
    $('track-size').onchange = (e) => {
      if (!e.target.validity.valid) {
        e.target.value = state.side;
        status('Enter a positive marker size.', true);
        return;
      }
      state.side = e.target.valueAsNumber;
      resetTracking();
    };
    for (const type of ['camera', 'layout']) {
      $('import-' + type).onchange = (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        action(async () => {
          const value = JSON.parse(await file.text());
          if (!active) return;
          if (type === 'camera') {
            if (!validCamera(value))
              throw new Error('Select a valid camera.json exported by this workbench.');
            state.camera = value;
          } else {
            if (!validLayout(value, state.dictionaries))
              throw new Error('Select a valid marker layout exported by this workbench.');
            state.layout = value;
            state.dictionary = value.dictionary;
            state.side = value.marker_size_mm;
            $('track-dictionary').value = state.dictionary;
            $('track-size').value = state.side;
          }
          detectionRevision++;
          state.mountedViews = [];
          lastDetection = null;
          update();
          if (photo) await detect(photo, photo.width, photo.height, ++generation);
          else status(`${type === 'camera' ? 'Camera calibration' : 'Marker layout'} loaded.`);
        });
      };
    }
    $('bundle-view').onclick = () => {
      const markers = lastDetection.markers.filter((m) => m.rvec);
      const previous = state.mountedViews.at(-1);
      if (
        previous?.length === markers.length &&
        markers.every((m) => {
          const prior = previous.find((p) => p.id === m.id);
          return prior && sameView(prior.corners, m.corners, [canvas.width, canvas.height]);
        })
      ) {
        status('Move the object or camera before capturing another view.', true);
        return;
      }
      state.mountedViews.push(markers);
      update();
      status('Bundle view captured.');
    };
    $('clear-bundle').onclick = () => {
      state.mountedViews = [];
      update();
    };
    $('build-bundle').onclick = () =>
      action(async () => {
        const layout = await runVision('bundle', {
          dictionary: state.dictionary,
          side: state.side,
          views: state.mountedViews,
        });
        if (!active) return;
        state.layout = layout;
        saveJSON('bundle.json', layout);
        status(`Bundle saved. Marker ${layout.reference_id} is the bundle origin.`);
      });
  }
  update();
  refreshDevices();
  function close() {
    active = false;
    stopCamera();
    photo?.close();
    window.removeEventListener('pagehide', close);
  }
  window.addEventListener('pagehide', close);
  return close;
}
