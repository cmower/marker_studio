let worker,
  nextId = 0;
const pending = new Map();
function reset(message) {
  worker?.terminate();
  worker = null;
  for (const job of pending.values()) job.reject(new Error(message));
  pending.clear();
}
export function runVision(operation, options = {}, image) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url));
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      if (data.error) {
        job.reject(new Error(data.error));
        if (job.operation === 'ready')
          reset('Vision engine failed to load. Retry after checking the connection.');
      } else job.resolve(data.value);
    };
    worker.onerror = () =>
      reset('Vision engine could not start. Check the runtime files and retry.');
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, operation });
    worker.postMessage(
      { id, operation, options, pixels: image?.data },
      image ? [image.data.buffer] : [],
    );
  });
}
