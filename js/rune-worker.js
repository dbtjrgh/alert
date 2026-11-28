// 우리 룬 모델(작은 CNN) 실행 워커. 미니맵 후보 조각마다 "룬일 확률"을 돌려줘요.
'use strict';

let session = null;
let inputName = 'patch';
let outputName = 'prob';

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const base = new URL('../vendor/ort/', self.location.href).href;
      importScripts(base + 'ort.wasm.min.js');
      ort.env.wasm.wasmPaths = base;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      session = await ort.InferenceSession.create(new URL(m.model, self.location.href).href, { executionProviders: ['wasm'] });
      inputName = session.inputNames[0];
      outputName = session.outputNames[0];
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', msg: String((err && err.message) || err) });
    }
    return;
  }
  if (m.type === 'run') {
    if (!session) { self.postMessage({ type: 'result', seq: m.seq, probs: [], err: 'not-ready' }); return; }
    try {
      const t = new ort.Tensor('float32', new Float32Array(m.data), [m.n, 3, m.size, m.size]);
      const out = await session.run({ [inputName]: t });
      const probs = Array.from(out[outputName].data).slice(0, m.n);
      self.postMessage({ type: 'result', seq: m.seq, probs });
    } catch (err) {
      self.postMessage({ type: 'result', seq: m.seq, probs: [], err: String((err && err.message) || err) });
    }
  }
};
