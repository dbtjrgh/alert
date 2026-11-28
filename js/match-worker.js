// 이미지(템플릿) 찾기 워커: 정규화 상호상관(NCC)으로 화면에서 등록한 그림을 찾아요.
'use strict';

function toGray(rgba, n) {
  const g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

// I: 찾을 영역(gray, iw x ih), T: 템플릿(gray, tw x th)
function ncc(I, iw, ih, T, tw, th) {
  const n = tw * th;
  if (tw > iw || th > ih || n === 0) return { score: 0, x: 0, y: 0 };
  let tm = 0;
  for (let i = 0; i < n; i++) tm += T[i];
  tm /= n;
  const Tz = new Float32Array(n);
  let tss = 0;
  for (let i = 0; i < n; i++) { const v = T[i] - tm; Tz[i] = v; tss += v * v; }
  if (tss < 1e-3) tss = 1e-3;

  const W1 = iw + 1;
  const S = new Float64Array(W1 * (ih + 1));
  const S2 = new Float64Array(W1 * (ih + 1));
  for (let y = 0; y < ih; y++) {
    let rs = 0, rs2 = 0;
    for (let x = 0; x < iw; x++) {
      const v = I[y * iw + x];
      rs += v; rs2 += v * v;
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + rs;
      S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + rs2;
    }
  }

  let best = -2, bx = 0, by = 0;
  for (let y = 0; y <= ih - th; y++) {
    for (let x = 0; x <= iw - tw; x++) {
      const a = y * W1 + x, b = y * W1 + x + tw, c = (y + th) * W1 + x, d = (y + th) * W1 + x + tw;
      const sum = S[d] - S[b] - S[c] + S[a];
      const sum2 = S2[d] - S2[b] - S2[c] + S2[a];
      const varI = sum2 - (sum * sum) / n;
      if (varI < 1e-3) continue;
      let cross = 0;
      for (let j = 0; j < th; j++) {
        const row = (y + j) * iw + x;
        const tr = j * tw;
        for (let i = 0; i < tw; i++) cross += I[row + i] * Tz[tr + i];
      }
      const score = cross / Math.sqrt(varI * tss);
      if (score > best) { best = score; bx = x; by = y; }
    }
  }
  return { score: Math.max(0, best), x: bx, y: by };
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type !== 'match') return;
  const t0 = performance.now();
  const I = toGray(new Uint8ClampedArray(m.roi), m.rw * m.rh);
  const T = toGray(new Uint8ClampedArray(m.tpl), m.tw * m.th);
  const r = ncc(I, m.rw, m.rh, T, m.tw, m.th);
  self.postMessage({ type: 'match', id: m.id, seq: m.seq, score: r.score, x: r.x, y: r.y, ms: Math.round(performance.now() - t0) });
};
