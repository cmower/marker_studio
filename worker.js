let runtime;

async function boot() {
  const indexURL = new URL('./runtime/', self.location.href).href;
  importScripts(indexURL + 'pyodide.js');
  const py = await loadPyodide({ indexURL });
  await py.loadPackage('opencv-python');
  const response = await fetch('./vision.py');
  if (!response.ok) throw new Error('Could not load the vision functions.');
  py.runPython(await response.text());
  return py.globals.get('process');
}

self.onmessage = async ({ data }) => {
  const { id, operation, options, pixels } = data;
  try {
    runtime ??= boot();
    const process = await runtime;
    const value =
      operation === 'ready'
        ? null
        : JSON.parse(process(operation, JSON.stringify(options), pixels));
    self.postMessage({ id, value });
  } catch (error) {
    const lastLine = String(error.message).trim().split('\n').pop();
    self.postMessage({ id, error: lastLine.replace(/^(ValueError|Error): /, '') });
  }
};
