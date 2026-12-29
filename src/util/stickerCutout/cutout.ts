const MODEL_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

type CutoutResponse = {
  id: number;
  type: 'result' | 'error';
  mask?: Float32Array;
  message?: string;
};

type Pending = {
  resolve: (mask: Float32Array) => void;
  reject: (error: Error) => void;
};

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<CutoutResponse>) => {
      const { id, type, mask, message } = event.data;
      const request = pending.get(id);
      if (!request) return;

      pending.delete(id);
      if (type === 'result' && mask) {
        request.resolve(mask);
      } else {
        request.reject(new Error(message || 'Cutout failed'));
      }
    };
    worker.onerror = (event) => {
      pending.forEach(({ reject }) => reject(new Error(event.message || 'Cutout failed')));
      pending.clear();
    };
  }

  return worker;
}

export async function cutOutImage(source: CanvasImageSource, width: number, height: number) {
  const sample = document.createElement('canvas');
  sample.width = MODEL_SIZE;
  sample.height = MODEL_SIZE;
  const sampleContext = sample.getContext('2d', { willReadFrequently: true });
  if (!sampleContext) {
    throw new Error('Cutout failed');
  }

  sampleContext.drawImage(source, 0, 0, MODEL_SIZE, MODEL_SIZE);
  const pixels = sampleContext.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data;
  const data = new Float32Array(3 * MODEL_SIZE * MODEL_SIZE);
  const plane = MODEL_SIZE * MODEL_SIZE;
  for (let i = 0; i < plane; i++) {
    const offset = i * 4;
    data[i] = ((pixels[offset] / 255) - MEAN[0]) / STD[0];
    data[plane + i] = ((pixels[offset + 1] / 255) - MEAN[1]) / STD[1];
    data[plane * 2 + i] = ((pixels[offset + 2] / 255) - MEAN[2]) / STD[2];
  }

  const mask = await runModel(data);
  return applyMask(source, width, height, mask);
}

function runModel(data: Float32Array) {
  const id = nextId++;
  return new Promise<Float32Array>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type: 'run', data }, [data.buffer]);
  });
}

function applyMask(source: CanvasImageSource, width: number, height: number, mask: Float32Array) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('Cutout failed');
  }

  context.drawImage(source, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  const pixels = imageData.data;
  for (let y = 0; y < height; y++) {
    const maskY = Math.min(MODEL_SIZE - 1, Math.floor((y * MODEL_SIZE) / height));
    for (let x = 0; x < width; x++) {
      const maskX = Math.min(MODEL_SIZE - 1, Math.floor((x * MODEL_SIZE) / width));
      const alpha = mask[maskY * MODEL_SIZE + maskX];
      const index = (y * width + x) * 4 + 3;
      pixels[index] = Math.round(pixels[index] * alpha);
    }
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}
