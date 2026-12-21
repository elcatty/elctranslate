// English OCR runs entirely in an extension-owned document. No CDN or site storage.
import Tesseract from './tesseract.esm.min.js';
const asset = f => new URL(f, import.meta.url).href;
let engine, idle, queue = Promise.resolve();

function release() {
  clearTimeout(idle);
  engine?.terminate();
  engine = null;
}
async function run(dataUrl) {
  clearTimeout(idle);
  let timer;
  try {
    const job = (async () => {
      if (!engine) {
        engine = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
          workerBlobURL: false, workerPath: asset('worker.min.js'),
          corePath: asset('tesseract-core-simd-lstm.wasm.js'),
          langPath: asset('.'), cacheMethod: 'none',
          errorHandler: () => {}
        });
        await engine.setParameters({tessedit_pageseg_mode: Tesseract.PSM.AUTO});
      }
      const {data} = await engine.recognize(dataUrl);
      return data.text.trim();
    })();
    return await Promise.race([job,new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('识别超时，请尝试较小的图片。')), 75000);
    })]);
  } catch(e) {
    release(); throw e;
  } finally {
    clearTimeout(timer); idle = setTimeout(release, 45000);
  }
}
export function recognize(dataUrl) {
  if (typeof dataUrl !== 'string' || !/^data:image\/(jpe?g|png|webp|bmp|gif);base64,/i.test(dataUrl)) {
    return Promise.reject(new Error('需要本地位图数据。'));
  }
  const job = queue.then(() => run(dataUrl));
  queue = job.catch(() => {});
  return job;
}
