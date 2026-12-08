// 거짓말 탐지기 AI 모델(YOLOv8) 실행 워커
// 메인 화면이 멈추지 않도록 모델 추론은 여기서만 해요.
'use strict';

let session = null;
let inputName = 'images';
let outputName = 'output0';

function iou(a, b) {
  const ax1 = a.cx - a.w / 2, ay1 = a.cy - a.h / 2, ax2 = a.cx + a.w / 2, ay2 = a.cy + a.h / 2;
  const bx1 = b.cx - b.w / 2, by1 = b.cy - b.h / 2, bx2 = b.cx + b.w / 2, by2 = b.cy + b.h / 2;
  const iw = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
  const ih = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
  const inter = iw * ih;
  const uni = a.w * a.h + b.w * b.h - inter;
  return uni > 0 ? inter / uni : 0;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const base = new URL('../vendor/ort/', self.location.href).href;
      importScripts(base + 'ort.wasm.min.js');
      ort.env.wasm.wasmPaths = base;
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, m.threads | 0) : 1;
      ort.env.wasm.proxy = false;
      const t0 = performance.now();
      const modelUrl = new URL(m.model, self.location.href).href;
      session = await ort.InferenceSession.create(modelUrl, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      inputName = session.inputNames[0];
      outputName = session.outputNames[0];
      self.postMessage({
        type: 'ready',
        ms: Math.round(performance.now() - t0),
        threads: ort.env.wasm.numThreads,
        coi: self.crossOriginIsolated,
      });
    } catch (err) {
      self.postMessage({ type: 'error', msg: String((err && err.message) || err) });
    }
    return;
  }

  if (m.type === 'run') {
    if (!session) {
      self.postMessage({ type: 'result', seq: m.seq, dets: [], parts: [], best: 0, ms: 0, err: 'not-ready' });
      return;
    }
    // 한 번에 여러 장(views: 전체 화면 + 조각들)을 차례로 돌려요. 예전처럼 한 장(w,h,data)만 와도 돼요
    const views = m.views || [{ w: m.w, h: m.h, data: m.data }];
    try {
      const t0 = performance.now();
      const parts = [];
      for (const v of views) parts.push(await runView(v.w, v.h, v.data, m.thr));
      self.postMessage({
        type: 'result', seq: m.seq, parts, dets: parts[0].dets,
        best: parts.reduce((a, p) => Math.max(a, p.best), 0), ms: Math.round(performance.now() - t0),
      });
    } catch (err) {
      self.postMessage({ type: 'result', seq: m.seq, dets: [], parts: [], best: 0, ms: 0, err: String((err && err.message) || err) });
    }
  }
};

async function runView(w, h, data, thr) {
  const px = new Uint8ClampedArray(data);
  const n = w * h;
  const f = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    f[i] = px[j] / 255;
    f[n + i] = px[j + 1] / 255;
    f[2 * n + i] = px[j + 2] / 255;
  }
  const out = await session.run({ [inputName]: new ort.Tensor('float32', f, [1, 3, h, w]) });
  const o = out[outputName];
  const C = o.dims[1];
  const A = o.dims[2];
  const d = o.data;
  const cands = [];
  let best = 0;
  for (let a = 0; a < A; a++) {
    let ms = 0, mc = -1;
    for (let c = 4; c < C; c++) {
      const v = d[c * A + a];
      if (v > ms) { ms = v; mc = c - 4; }
    }
    if (ms > best) best = ms;
    if (ms >= thr) cands.push({ cx: d[a], cy: d[A + a], w: d[2 * A + a], h: d[3 * A + a], score: ms, cls: mc });
  }
  cands.sort((p, q) => q.score - p.score);
  const kept = [];
  for (const c of cands) {
    if (kept.length >= 5) break;
    if (kept.every((k) => iou(k, c) < 0.5)) kept.push(c);
  }
  return { dets: kept, best };
}
