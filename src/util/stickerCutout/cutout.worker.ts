import * as ort from 'onnxruntime-web/wasm';

const MODEL_URL = '/models/u2netp.onnx';
const MODEL_SIZE = 320;

let sessionPromise: Promise<ort.InferenceSession> | undefined;

type RunRequest = {
  id: number;
  type: 'run';
  data: Float32Array;
};

type WorkerResponse = {
  id: number;
  type: 'result' | 'error';
  mask?: Float32Array;
  message?: string;
};

function loadSession() {
  if (!sessionPromise) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = {
      mjs: `${location.origin}/ort/ort-wasm-simd-threaded.asyncify.mjs`,
      wasm: `${location.origin}/ort/ort-wasm-simd-threaded.asyncify.wasm`,
    };
    sessionPromise = ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ['wasm'],
    }).catch((err: unknown) => {
      sessionPromise = undefined;
      throw err;
    });
  }

  return sessionPromise;
}

self.onmessage = async (event: MessageEvent<RunRequest>) => {
  const { id, data } = event.data;
  try {
    const session = await loadSession();
    const inputName = session.inputNames[0];
    const tensor = new ort.Tensor('float32', data, [1, 3, MODEL_SIZE, MODEL_SIZE]);
    const output = await session.run({ [inputName]: tensor });
    const outputName = session.outputNames[0];
    const values = output[outputName].data as Float32Array;
    const mask = normalizeMask(values);
    const response: WorkerResponse = { id, type: 'result', mask };
    self.postMessage(response, { transfer: [mask.buffer] });
  } catch (err) {
    const response: WorkerResponse = {
      id,
      type: 'error',
      message: err instanceof Error ? err.message : 'Cutout failed',
    };
    self.postMessage(response);
  }
};

function normalizeMask(values: Float32Array) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const span = max - min || 1;
  const mask = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    mask[i] = (values[i] - min) / span;
  }

  return mask;
}
