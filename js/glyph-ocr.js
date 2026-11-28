// 글자 모양 학습형 숫자 읽기 (야누스 남은 시간, 경험치 퍼센트용)
// 게임 글꼴은 늘 같아서, 화면에 보이는 글자를 사용자가 한 번 입력해 주면 그 모양을 기억했다가 비교해서 읽어요.
'use strict';
(function () {
  const NW = 10, NH = 14;

  // 글자 픽셀(잉크) 고르기
  function inkMask(img, mode) {
    const { width: w, height: h, data: d } = img;
    const n = w * h;
    const m = new Uint8Array(n);
    if (mode === 'yellow') {
      // 버프 남은 시간 숫자 (예전 PowerShell 알리미에서 이 PC 화면으로 확인한 기준)
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const R = d[j], G = d[j + 1], B = d[j + 2];
        if (R > 170 && G > 140 && B < 110 && R - B > 90) m[i] = 1;
      }
    } else if (mode === 'white') {
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const R = d[j], G = d[j + 1], B = d[j + 2];
        const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
        if (mx >= 175 && mx - mn < 70) m[i] = 1;
      }
    } else {
      // 'bright': Otsu로 밝은 쪽을 글자로
      const lum = new Uint8Array(n);
      const hist = new Uint32Array(256);
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const v = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) | 0;
        lum[i] = v; hist[v]++;
      }
      let sum = 0;
      for (let t = 0; t < 256; t++) sum += t * hist[t];
      let sumB = 0, wB = 0, best = 0, thr = 128;
      for (let t = 0; t < 256; t++) {
        wB += hist[t];
        if (!wB) continue;
        const wF = n - wB;
        if (!wF) break;
        sumB += t * hist[t];
        const mB = sumB / wB, mF = (sum - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) { best = between; thr = t; }
      }
      thr = Math.max(thr, 110);
      for (let i = 0; i < n; i++) if (lum[i] > thr) m[i] = 1;
    }
    return m;
  }

  // 세로 빈 줄로 글자 나누기
  function segment(mask, w, h) {
    const col = new Int32Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) col[x]++;
    const boxes = [];
    let x = 0;
    while (x < w) {
      if (!col[x]) { x++; continue; }
      const x0 = x;
      while (x < w && col[x]) x++;
      const x1 = x - 1;
      let y0 = h, y1 = -1, area = 0;
      for (let yy = 0; yy < h; yy++) for (let xx = x0; xx <= x1; xx++) if (mask[yy * w + xx]) { area++; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
      if (area >= 2) boxes.push({ x0, x1, y0, y1, area });
    }
    return boxes;
  }

  function features(mask, w, b, top, lineH) {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    const v = new Array(NW * NH);
    for (let gy = 0; gy < NH; gy++) {
      for (let gx = 0; gx < NW; gx++) {
        // 칸 하나를 3×3 점으로 찍어 평균
        let s = 0;
        for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
          const px = b.x0 + Math.min(bw - 1, Math.floor(((gx + (sx + 0.5) / 3) * bw) / NW));
          const py = b.y0 + Math.min(bh - 1, Math.floor(((gy + (sy + 0.5) / 3) * bh) / NH));
          s += mask[py * w + px];
        }
        v[gy * NW + gx] = Math.round((s / 9) * 100) / 100;
      }
    }
    return {
      v,
      ar: Math.round((bw / bh) * 100) / 100,
      rh: Math.round((bh / lineH) * 100) / 100,
      ry: Math.round((((b.y0 + b.y1) / 2 - top) / lineH) * 100) / 100,
    };
  }

  function dist(a, b) {
    let s = 0;
    for (let i = 0; i < a.v.length; i++) s += Math.abs(a.v[i] - b.v[i]);
    s /= a.v.length;
    return s + 0.6 * Math.abs(a.rh - b.rh) + 0.6 * Math.abs(a.ry - b.ry) + 0.25 * Math.abs(Math.log(a.ar / b.ar));
  }

  function analyze(img, mode) {
    const mask = inkMask(img, mode);
    const boxes = segment(mask, img.width, img.height);
    if (!boxes.length) return { mask, boxes, feats: [] };
    let top = Infinity, bot = -1;
    for (const b of boxes) { if (b.y0 < top) top = b.y0; if (b.y1 > bot) bot = b.y1; }
    const lineH = Math.max(1, bot - top + 1);
    return { mask, boxes, feats: boxes.map((b) => features(mask, img.width, b, top, lineH)) };
  }

  // store = { glyphs: { '0': [feat, ...], ... } }
  function learn(store, img, mode, text) {
    const chars = [...String(text).replace(/\s+/g, '')];
    if (!chars.length) return { ok: false, msg: '화면에 보이는 글자를 입력해 주세요' };
    const a = analyze(img, mode);
    if (a.boxes.length !== chars.length) {
      return { ok: false, msg: `글자 조각 ${a.boxes.length}개를 찾았는데 입력은 ${chars.length}자예요. 영역을 글자에 딱 맞게 다시 지정해 보세요`, boxes: a.boxes };
    }
    store.glyphs = store.glyphs || {};
    chars.forEach((ch, i) => {
      const list = store.glyphs[ch] || (store.glyphs[ch] = []);
      list.push(a.feats[i]);
      while (list.length > 6) list.shift();
    });
    return { ok: true, msg: `${chars.length}글자를 배웠어요`, boxes: a.boxes };
  }

  function read(store, img, mode, maxDist = 0.3) {
    const a = analyze(img, mode);
    if (!store || !store.glyphs || !a.boxes.length) return { text: '', conf: 0, boxes: a.boxes, unknown: a.boxes.length };
    let text = '', worst = 0, unknown = 0;
    for (const f of a.feats) {
      let bestCh = '?', best = Infinity;
      for (const [ch, list] of Object.entries(store.glyphs)) {
        for (const t of list) {
          const d = dist(f, t);
          if (d < best) { best = d; bestCh = ch; }
        }
      }
      if (best > maxDist) { bestCh = '?'; unknown++; }
      if (best > worst) worst = best;
      text += bestCh;
    }
    return { text, conf: Math.max(0, 1 - worst / maxDist), boxes: a.boxes, unknown };
  }

  function known(store) { return store && store.glyphs ? Object.keys(store.glyphs).sort() : []; }

  window.GlyphOCR = { inkMask, segment, analyze, learn, read, known };
})();
