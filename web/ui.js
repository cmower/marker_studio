export const $ = (id) => document.getElementById(id);
const paths = {
  github:
    'M9 19c-4 1-4-2-6-2m12 4v-3c0-1 .2-2-.7-2.5 3.2-.3 6.7-1.6 6.7-7A5.4 5.4 0 0 0 19.5 5c.2-1 .1-2.1-.3-3-1.6 0-3.2.9-4 1.5a14 14 0 0 0-6.4 0C7.8 2.8 6.5 2.1 5 2c-.5 1-.6 2.2-.3 3C3.6 6.2 3 7.2 3 8.5c0 5.3 3.5 6.7 6.7 7-.7.6-.9 1.3-.8 2.5v3',
  board: 'M3 3h18v18H3z M9 3v18m6-18v18M3 9h18M3 15h18',
  aperture:
    'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm-3 1 5 8m6-5h-9m11 8-5-8m-2 15 4-8M4 18h9M2 10l5 8',
  marker: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h3v3h-3zm6 0v7h-6v-2',
  scan: 'M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4m4-4h10',
  sliders: 'M4 7h7m4 0h5M4 17h3m4 0h9M11 4v6m-4 4v6',
  sheet: 'M6 3h9l4 4v14H6zM14 3v5h5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  ruler: 'm3 15 12-12 6 6L9 21zm5-5 2 2m1-5 2 2m1-5 2 2',
  device: 'M3 4h18v13H3zm5 16h8m-4-3v3',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  folder: 'M3 6h7l2 2h9v12H3z',
  focus: 'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5m9-7v6m-3-3h6',
};
export function icons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[el.dataset.icon]}"/></svg>`;
  }
}
export function status(message = '', error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
export function button(id, label, icon = '', primary = false) {
  return `<button type="button" id="${id}" class="${primary ? 'primary' : 'secondary'}">${icon ? `<i data-icon="${icon}"></i>` : ''}${label}</button>`;
}
export function fileInput(id, label, type, multiple = false) {
  return `<label class="file"><i data-icon="folder"></i>${label}<input id="${id}" type="file" accept="${type}" ${multiple ? 'multiple' : ''}></label>`;
}
export function select(id, label, entries, value) {
  return `<label>${label}<select id="${id}">${entries.map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
}
export function number(id, label, value, min, max, step = 1) {
  return `<label>${label}<input type="number" id="${id}" value="${value}" min="${min}" max="${max}" step="${step}" required></label>`;
}
export function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function saveJSON(name, value) {
  download(name, new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }));
}
export function note(icon, heading, message, href = '', link = '') {
  $('notes').innerHTML =
    `<i data-icon="${icon}"></i><div><strong>${heading}</strong><p>${message}</p></div>${href ? `<a href="#${href}">${link}</a>` : ''}`;
}

export function dictionaryOptions(dictionaries) {
  return Object.entries(dictionaries).map(([key, { count }]) => {
    let family;
    if (key.startsWith('DICT_APRILTAG_')) family = 'AprilTag ' + key.split('_').at(-1);
    else if (key === 'DICT_ARUCO_ORIGINAL') family = 'ArUco Original';
    else family = 'ArUco ' + key.split('_')[1].replace('X', '×');
    return [key, `${family} · ${count} IDs`];
  });
}
