// 메이플 사냥 알리미 — 메인 스크립트
// 화면 공유로 받은 픽셀을 이 브라우저 안에서만 분석해요. 게임에 입력·클릭은 하지 않아요.
'use strict';
(() => {
  // ───────────────────────── 기본 도구 ─────────────────────────
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad2 = (n) => String(n).padStart(2, '0');
  const hms = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const isPlainObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const fmtNum = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v ?? ''));

  function log(msg, cls) {
    const box = $('log');
    if (!box) return;
    const d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = `${hms()}  ${msg}`;
    box.prepend(d);
    while (box.children.length > 80) box.lastChild.remove();
  }

  const store = {
    get(k, d) {
      try { const s = localStorage.getItem(k); return s == null ? d : JSON.parse(s); } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { log('설정을 저장하지 못했어요 (브라우저 저장 공간 문제)', 'warn'); return false; }
    },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } },
  };

  function deepMerge(base, over) {
    if (!isPlainObj(over)) return base;
    for (const k of Object.keys(over)) {
      if (over[k] === undefined) continue;
      if (isPlainObj(base[k]) && isPlainObj(over[k])) deepMerge(base[k], over[k]);
      else base[k] = over[k];
    }
    return base;
  }
  const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function setPath(o, p, v) {
    const ks = p.split('.');
    let a = o;
    for (let i = 0; i < ks.length - 1; i++) { if (!isPlainObj(a[ks[i]])) a[ks[i]] = {}; a = a[ks[i]]; }
    a[ks[ks.length - 1]] = v;
  }

  // ───────────────────────── 설정 ─────────────────────────
  const DEFAULTS = {
    scanMs: 250,
    minimap: { roi: null, ref: null, auto: true }, // auto: 미니맵 흰 테두리를 찾아 영역을 저절로 맞춤 (12-08)
    rules: {
      // repeatSec: 알림이 울린 룬을 안 먹으면 다시 알림(0=끔), arriveSec: 맵 이동 직후 이 시간 안에 보이는 룬(이미 있던 룬)은 안 울림(0=끔)
      // curse: 화면 위쪽 가운데 '룬 저주' 보라 상자가 뜨면 바로 알림 (12-09)
      // iconGate: 배운 룬 아이콘 그림과 맞춰 보고 걸러내기 (12-09 기본 끔: 반투명 미니맵이라 진짜 룬을 떨어뜨렸어요)
      rune: { enabled: true, color: [212, 109, 240], tol: 18, minArea: 4, maxArea: 120, confirm: 3, clear: 8, verify: 0.55, shape: false, cnn: true, cnnThr: 0.5, match: 'color', repeatSec: 60, arriveSec: 20, curse: true, iconGate: false },
      user: { enabled: false, color: [255, 0, 0], tol: 40, minArea: 2, maxArea: 60, confirm: 2, clear: 12 },
    },
    // click: 클릭형 거탐의 기운 금색 글씨로도 알리기 (12-10). (early '먼저 띵' 은 42차에 없앰)
    lie: { enabled: true, threshold: 0.45, interval: 2, size: 800, threads: 2, confirm: 2, roi: null, ref: null, model: 'lie_all_int8.onnx', extra: true, click: true },
    janus: { enabled: false, roi: null, ref: null, lead: 10 },
    exp: { enabled: false, mode: 'bar', roi: null, ref: null, everySec: 5 },
    alerts: {
      // loud: 효과음을 키운 뒤 압축기로 눌러 찢어지지 않게 더 크게 (사용자 12-09 "알림 소리 크게 좀")
      // pipMini: 노트북 알림 막대를 구석의 작은 네모로 (12-09)
      volume: 1, loud: true, pipMini: true, tts: false, notify: true, loopSec: 3, repeat: 3, cooldownSec: 30, discord: '', tgToken: '', tgChat: '', shot: true,
      soundSet: 'mine', flash: true, flashSec: 3, saveShot: true,
      phone: { lie: true, rune: true, user: true, tpl: true, janus: true, timer: false, system: true },
      // 다른 모니터에 큰 알림 창 (책상 = 메인 컴 서브 모니터용, 사용자 12-01). 노트북 하나로 할 땐 꺼 둬요(게임을 가려요)
      popup: { enabled: false, screen: '' },
    },
    collect: {
      auto: false, everySec: 30, odd: true, // odd: 처음 보는 화면 자동 저장 (사용자 11-29)
      truth: true, // 진실의 방으로 옮겨지면 직전 2분 화면을 놓친 거탐 데이터로 (사용자 12-07)
      // 모으는 곳으로 보내기 (사용자 12-05): 거탐 알림·처음 보는 화면의 창 부분만 클라우드플레어 '받는 곳'으로. 친구 코드가 있어야 받아 줘요
      share: { enabled: false, url: 'https://alert-inbox.escape-notebook.workers.dev/up', code: '' },
    },
    // 방송 부분만 보기 (사용자 12-05, 책상 방식): 웹 디스코드 탭을 볼 때 그 안의 방송 화면만 잘라 보면 노트북과 같은 좌표가 돼요.
    // auto = 탭 공유일 때만, on = 늘, off = 안 함
    stream: { crop: 'auto' },
    timers: [
      { id: 't1', name: '재획비', minutes: 30, repeat: false, warn: true },
      { id: 't2', name: '경험치 쿠폰', minutes: 30, repeat: false, warn: true },
    ],
  };

  let S = deepMerge(clone(DEFAULTS), store.get('ma.settings', {}));
  let templates = store.get('ma.templates', []);
  if (!Array.isArray(templates)) templates = [];
  let runeIcon = store.get('ma.runeIcon', null);
  let ignoreList = store.get('ma.ignore', []);
  if (!Array.isArray(ignoreList)) ignoreList = [];
  let timerRun = store.get('ma.timerRun', {});
  if (!isPlainObj(timerRun)) timerRun = {};
  let glyphs = store.get('ma.glyphs', {});
  if (!isPlainObj(glyphs)) glyphs = {};
  for (const k of ['janus', 'exp']) if (!isPlainObj(glyphs[k])) glyphs[k] = { glyphs: {} };
  const saveGlyphs = () => store.set('ma.glyphs', glyphs);

  const saveSettings = () => store.set('ma.settings', S);
  const saveTemplates = () => store.set('ma.templates', templates);
  const saveIgnore = () => store.set('ma.ignore', ignoreList);
  // 거탐 오알림 자리: [{x,y,w,h}] 화면 크기 대비 0~1 비율 (오알림 버튼을 누를 때 그 박스를 기억해요)
  // PC 기본 설정(presets/pc.json)에는 이게 [{value:[{x,y,w,h}], Count:1}] 로 감싸져 들어가 있었어요(파워셸이 배열을 저장하다 생긴 모양).
  // 그러면 x·y 가 없어서 PC 에선 이 자리 기억이 한 번도 안 맞았어요 (12-09 PC·노트북 차이 점검에서 찾음) → 읽을 때 풀어서 바로잡아요
  const normLieIgnore = (a) => (Array.isArray(a) ? a : [])
    .flatMap((g) => (g && Array.isArray(g.value) ? g.value : [g]))
    .filter((g) => g && [g.x, g.y, g.w, g.h].every(Number.isFinite) && g.w > 0 && g.h > 0);
  const rawLieIgnore = store.get('ma.lieIgnore', []);
  let lieIgnore = normLieIgnore(rawLieIgnore);
  const saveLieIgnore = () => store.set('ma.lieIgnore', lieIgnore);
  if (JSON.stringify(rawLieIgnore) !== JSON.stringify(lieIgnore)) saveLieIgnore();
  const saveTimerRun = () => store.set('ma.timerRun', timerRun);

  // ───────────────────────── 화면 소스 ─────────────────────────
  const src = {
    mode: 'none', // none | share | image
    stream: null, track: null, reader: null, frame: null, video: null,
    seq: 0, drawnSeq: -1, lastFrameAt: 0, w: 0, h: 0, label: '',
  };
  const fc = document.createElement('canvas'); // 원본 크기 프레임
  const fctx = fc.getContext('2d', { willReadFrequently: true });

  // 최신 프레임을 fc에 동기로 그려요. 새 프레임이 없으면 아무것도 안 해요.
  // 방송 부분만 보기(crop.rect)가 정해져 있으면 그 부분만 fc 에 그려서, 뒤의 모든 감지가 '게임 화면'만 보게 해요.
  function grabFrame() {
    if (src.mode === 'share') {
      let img = null, w = 0, h = 0;
      if (src.frame) {
        if (src.seq === src.drawnSeq) return;
        img = src.frame;
        try { w = img.displayWidth; h = img.displayHeight; } catch (e) { return; }
      } else if (src.video && src.video.readyState >= 2) {
        img = src.video; w = img.videoWidth; h = img.videoHeight;
        if (img.currentTime !== src._vt) { src._vt = img.currentTime; src.lastFrameAt = Date.now(); src.seq++; }
      }
      if (!img || !w || !h) return;
      src.fullW = w; src.fullH = h;
      cropSample(img, w, h);
      const r = crop.rect && crop.rect.fw === w && crop.rect.fh === h ? crop.rect : null;
      const cw = r ? r.w : w, ch = r ? r.h : h;
      if (fc.width !== cw || fc.height !== ch) { fc.width = cw; fc.height = ch; }
      try {
        if (r) fctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
        else fctx.drawImage(img, 0, 0, w, h);
      } catch (e) { return; }
      src.w = cw; src.h = ch; src.drawnSeq = src.seq;
    }
  }

  // ───────────── 방송 부분만 보기 (사용자 12-05: "방송 영역 자동 맞추기") ─────────────
  // 메인 컴은 웹 디스코드 탭 전체를 받아요. 그 안에서 방송(게임 화면)은 일부분이고, 디스코드 창 배치(채팅창 열기 등)에 따라
  // 자리·크기가 바뀌어요. 그래서 ① 0.5초마다 탭을 160×90 으로 줄여 '계속 움직이는 곳'(게임은 이펙트·몬스터로 늘 움직이고
  // 디스코드 화면은 거의 그대로)을 세고, ② 8초마다 그 덩어리를 480×270 에서 가장자리까지 넓혀 '한 줄이 고른 색'(검은 테두리·
  // 디스코드 바탕)을 만나면 멈춰 상자를 정하고, ③ 16:9 에 가까우면 16:9 로 맞춰요. 두 번 연속 같은 자리면 적용하고, 자리가 바뀌면
  // 감지기를 새로 시작해요. 이렇게 자른 화면은 노트북 화면과 같은 비율이라, 노트북에서 맞춘 미니맵 영역이 그대로 맞아요.
  // 노트북(전체 화면 공유)에서는 'auto' 면 안 써요 — 탭 공유(displaySurface 'browser')일 때만.
  const CROP = { EVERY: 500, DW: 160, DH: 90, EW: 480, EH: 270, DECIDE: 8000, MOVE: 14, MINFRAC: 0.12, STEP: 4 };
  const crop = { rect: null, cand: null, cnt: null, prev: null, n: 0, lastSample: 0, lastDecide: 0, sv: null, sx: null, ev: null, ex: null, why: '' };
  function cropWanted() {
    const m = (S.stream && S.stream.crop) || 'auto';
    if (m === 'off' || src.kind === 'cam') return false;
    if (m === 'on') return true;
    let surf = '';
    try { surf = (src.track && src.track.getSettings && src.track.getSettings().displaySurface) || ''; } catch (e) { surf = ''; }
    // 탭 공유 + 창 공유(12-07 시험: 평소 크롬 창째로 고른 경우 'window') 둘 다. 게임 창만 고른 경우엔 화면 전체가 움직여서 자를 곳이 없으면 안 잘라요
    return surf === 'browser' || surf === 'window';
  }
  function cropReset() { crop.rect = null; crop.cand = null; crop.cnt = null; crop.prev = null; crop.n = 0; crop.lastSample = 0; crop.lastDecide = 0; crop.why = ''; crop.edge = null; crop.full = false; crop.fullHit = 0; crop.fullMiss = 0; crop.setAt = 0; crop.badRect = null; crop.badUntil = 0; }
  window.__maCrop = () => ({ wanted: cropWanted(), rect: crop.rect, cand: crop.cand, why: crop.why, fit: crop.fit || null, n: crop.n, full: [src.fullW || 0, src.fullH || 0], seen: [src.w, src.h], whole: !!crop.full, bad: crop.badRect });
  // 미니맵 안 내 캐릭터(노란 점) 픽셀 수. view = 원본(탭) 안에서 '게임 화면'으로 볼 부분 — 미니맵 영역(노트북 화면 기준)을 그 크기에 비례해 옮겨서 세요.
  // 방송 자리가 맞는지 확인하는 데 써요 (사용자 12-08: "계속 못 잡으면 다시 잡아 주는 시스템"). 미니맵 영역이 없으면 -1
  const yv = { cv: null, cx: null };
  function yellowIn(img, view) {
    const roi = S.minimap.roi, ref = S.minimap.ref;
    if (!roi || !ref || !ref.w || !ref.h || !view.w || !view.h) return -1;
    const fx = view.w / ref.w, fy = view.h / ref.h;
    const sw = roi.w * fx, sh = roi.h * fy;
    if (sw < 8 || sh < 4) return -1;
    const W = Math.max(8, Math.round(roi.w)), H = Math.max(4, Math.round(roi.h));
    if (!yv.cv) { yv.cv = document.createElement('canvas'); yv.cx = yv.cv.getContext('2d', { willReadFrequently: true }); }
    if (yv.cv.width !== W || yv.cv.height !== H) { yv.cv.width = W; yv.cv.height = H; }
    yv.cx.imageSmoothingEnabled = false; // 줄일 때 노란 점 색이 섞여 흐려지지 않게
    try { yv.cx.drawImage(img, view.x + roi.x * fx, view.y + roi.y * fy, sw, sh, 0, 0, W, H); } catch (e) { return -1; }
    const d = yv.cx.getImageData(0, 0, W, H).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { const R = d[i], G = d[i + 1], B = d[i + 2]; if (R >= 190 && G >= 170 && B <= 110 && R - B >= 90 && G - B >= 70) n++; }
    return n;
  }
  function cropSample(img, w, h) {
    if (!cropWanted()) { if (crop.rect) { crop.rect = null; log('방송 부분만 보기를 껐어요 (탭 전체를 봐요)'); resetDetectors(); } return; }
    const now = Date.now();
    if (now - crop.lastSample < CROP.EVERY) return;
    crop.lastSample = now;
    if (!crop.sv) {
      crop.sv = document.createElement('canvas'); crop.sv.width = CROP.DW; crop.sv.height = CROP.DH;
      crop.sx = crop.sv.getContext('2d', { willReadFrequently: true });
      crop.ev = document.createElement('canvas'); crop.ev.width = CROP.EW; crop.ev.height = CROP.EH;
      crop.ex = crop.ev.getContext('2d', { willReadFrequently: true });
    }
    try { crop.sx.drawImage(img, 0, 0, CROP.DW, CROP.DH); } catch (e) { return; }
    const d = crop.sx.getImageData(0, 0, CROP.DW, CROP.DH).data, n = CROP.DW * CROP.DH;
    const g = new Uint8Array(n);
    for (let i = 0; i < n; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    if (!crop.cnt) crop.cnt = new Uint16Array(n);
    if (crop.prev) for (let i = 0; i < n; i++) if (Math.abs(g[i] - crop.prev[i]) > CROP.MOVE) crop.cnt[i]++;
    crop.prev = g; crop.n++;
    if (now - crop.lastDecide < CROP.DECIDE || crop.n < 10) return;
    crop.lastDecide = now;
    try { crop.ex.drawImage(img, 0, 0, CROP.EW, CROP.EH); } catch (e) { return; }
    // ① 탭 전체를 게임 화면으로 볼 때 미니맵에 내 캐릭터가 보이면(두 번 연속) → 디스코드가 방송을 화면 가득 보여 주는 중이에요.
    //    그때는 자르지 않고 통째로 봐요. 그 상태에서 1분 넘게(8번) 안 보이면 다시 방송 자리를 찾아요.
    const yFull = yellowIn(img, { x: 0, y: 0, w, h });
    if (yFull >= 3) crop.fullHit = (crop.fullHit || 0) + 1; else crop.fullHit = 0;
    if (crop.full) {
      if (yFull >= 3) crop.fullMiss = 0;
      else if (++crop.fullMiss >= 8) { crop.full = false; crop.fullMiss = 0; log('방송이 화면 가득이 아니게 됐어요 — 방송 자리를 다시 찾아요'); resetDetectors(); }
      if (crop.full) { crop.cnt.fill(0); crop.n = 0; crop.why = '화면 가득'; return; }
    } else if (crop.fullHit >= 2 && (!crop.rect || yellowIn(img, crop.rect) < 3)) {
      crop.full = true; crop.fullMiss = 0; crop.rect = null; crop.cand = null; crop.edge = null;
      crop.cnt.fill(0); crop.n = 0; crop.why = '화면 가득';
      log('디스코드가 방송을 화면 가득 보여 주고 있어요 — 자르지 않고 통째로 봐요 (미니맵에서 내 캐릭터 확인)', 'ok');
      resetDetectors();
      return;
    }
    // ② 잘라 낸 자리에서 1분 30초 넘게 내 캐릭터가 한 번도 안 보이면 자리가 틀린 걸로 보고 버린 뒤 다시 찾아요.
    //    같은 자리는 3분 동안 안 쓰고, 3분 뒤 또 나오면 그때는 받아들여요(그래도 안 보이면 미니맵 자리가 틀린 거라 '미니맵 다시 지정' 안내로 넘어가요)
    if (crop.rect && crop.rect.fw === w && crop.rect.fh === h && S.minimap.roi && crop.setAt && now - crop.setAt > 90000 && !(mm.selfSeenAt >= crop.setAt) && !crop.rect.tried) {
      crop.badRect = crop.rect; crop.badUntil = now + 180000;
      log(`방송 자리(${crop.rect.w}×${crop.rect.h})에서 미니맵의 내 캐릭터가 안 보여서 다시 찾아요`, 'warn');
      crop.rect = null; crop.cand = null; crop.edge = null;
      resetDetectors();
    }
    // 이미 자리를 잡았으면, 방송 바깥 테두리(디스코드 화면)가 그대로인 동안은 안 바꿔요.
    // 게임 화면 가장자리가 검게 비는 순간(맵 끝 등)에 자리를 잘못 좁히는 걸 막아요 (12-05 시험에서 1602→1456 으로 좁아진 적 있음)
    // 다만 새로 찾은 자리가 지금 자리와 크게 다르면(겹침 75% 미만, 예: 채팅창이 방송 안쪽으로 열림) 그때도 다시 맞춰요.
    let edgeSame = false;
    if (crop.rect && crop.rect.fw === w && crop.rect.fh === h && crop.edge) {
      const now2 = cropEdgeSig(crop.rect, w, h);
      let diff = 0;
      for (let i = 0; i < now2.length; i++) diff += Math.abs(now2[i] - crop.edge[i]);
      diff /= now2.length;
      crop.why = `바깥 테두리 차이 ${diff.toFixed(1)}`;
      edgeSame = diff < 14;
    }
    const r = cropFind(w, h);
    crop.cnt.fill(0); crop.n = 0;
    if (!r) { crop.why = '움직이는 곳을 못 찾음'; return; }
    if (edgeSame) {
      const a = crop.rect, ix = Math.max(0, Math.min(a.x + a.w, r.x + r.w) - Math.max(a.x, r.x)), iy = Math.max(0, Math.min(a.y + a.h, r.y + r.h) - Math.max(a.y, r.y));
      const iou = (ix * iy) / (a.w * a.h + r.w * r.h - ix * iy);
      if (iou >= 0.75) { crop.cand = null; return; }
    }
    const same = (a, b) => a && b && Math.abs(a.x - b.x) <= w * 0.01 && Math.abs(a.y - b.y) <= h * 0.01 && Math.abs(a.w - b.w) <= w * 0.015 && Math.abs(a.h - b.h) <= h * 0.015;
    if (crop.rect && same(r, crop.rect)) { crop.cand = null; crop.edge = cropEdgeSig(crop.rect, w, h); return; }
    if (same(r, crop.cand)) {
      const wasBad = crop.badRect && same(r, crop.badRect);
      if (wasBad && now < crop.badUntil) { crop.cand = null; crop.why = '방금 버린 자리'; return; }
      const first = !crop.rect;
      crop.rect = { ...r, fw: w, fh: h, tried: !!wasBad }; crop.cand = null; crop.setAt = now;
      if (wasBad) crop.badRect = null;
      crop.edge = cropEdgeSig(crop.rect, w, h);
      log(first ? `방송 화면 자리를 찾았어요: 탭 ${w}×${h} 안의 ${r.w}×${r.h} (그 부분만 봐요)` : `방송 화면 자리가 바뀌어서 다시 맞췄어요: ${r.w}×${r.h}`, 'ok');
      resetDetectors();
    } else crop.cand = r;
  }
  // 방송 상자 바로 바깥(4~8픽셀 떨어진 곳) 네 변을 따라 24점씩 밝기 (480×270 그림 기준). 디스코드 배치가 바뀌면 크게 달라져요
  function cropEdgeSig(r, fw, fh) {
    const EW = CROP.EW, EH = CROP.EH, ed = crop.ex.getImageData(0, 0, EW, EH).data;
    const g = (x, y) => { x = Math.max(0, Math.min(EW - 1, Math.round(x))); y = Math.max(0, Math.min(EH - 1, Math.round(y))); const i = (y * EW + x) * 4; return (ed[i] * 77 + ed[i + 1] * 150 + ed[i + 2] * 29) >> 8; };
    const L = r.x * EW / fw, T = r.y * EH / fh, R = (r.x + r.w) * EW / fw, B = (r.y + r.h) * EH / fh, out = [];
    for (const off of [2, 4]) for (let i = 0; i < 24; i++) {
      const tx = L + (R - L) * (i + 0.5) / 24, ty = T + (B - T) * (i + 0.5) / 24;
      out.push(g(tx, T - off), g(tx, B + off), g(L - off, ty), g(R + off, ty));
    }
    return out;
  }
  // 움직임 덩어리 → 고른 색 줄까지 넓히기 → 16:9 맞추기. 결과는 원본(탭) 픽셀 좌표
  function cropFind(fw, fh) {
    const W = CROP.DW, H = CROP.DH, n = W * H, need = Math.max(2, Math.round(crop.n * 0.15));
    const on = new Uint8Array(n);
    for (let i = 0; i < n; i++) on[i] = crop.cnt[i] >= need ? 1 : 0;
    // 가장 큰 덩어리 (8방향 이웃, 작은 틈은 메우려고 한 칸 넓혀서 셈)
    const dil = new Uint8Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!on[y * W + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) dil[yy * W + xx] = 1; }
    }
    const comp = new Int32Array(n).fill(-1), st = [];
    let best = -1, bestN = 0, bb = null;
    for (let s = 0, c = 0; s < n; s++) {
      if (!dil[s] || comp[s] >= 0) continue;
      let cnt = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
      st.length = 0; st.push(s); comp[s] = c;
      while (st.length) {
        const q = st.pop(), x = q % W, y = (q / W) | 0; cnt += on[q];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const nq of [q - 1, q + 1, q - W, q + W]) {
          if (nq < 0 || nq >= n || comp[nq] >= 0 || !dil[nq]) continue;
          if ((nq === q - 1 && x === 0) || (nq === q + 1 && x === W - 1)) continue;
          comp[nq] = c; st.push(nq);
        }
      }
      if (cnt > bestN) { bestN = cnt; best = c; bb = { x0, y0, x1, y1 }; }
      c++;
    }
    if (!bb || bestN < n * 0.01) return null;
    // 480×270 에서 가장자리 다듬기
    const EW = CROP.EW, EH = CROP.EH, k = EW / W;
    const ed = crop.ex.getImageData(0, 0, EW, EH).data;
    const gray = (x, y) => { const i = (y * EW + x) * 4; return (ed[i] * 77 + ed[i + 1] * 150 + ed[i + 2] * 29) >> 8; };
    const lineFlat = (horiz, at, a, b) => {
      let s = 0, s2 = 0, m = 0;
      for (let t = a; t <= b; t += 2) { const v = horiz ? gray(t, at) : gray(at, t); s += v; s2 += v * v; m++; }
      const mean = s / m, sd = Math.sqrt(Math.max(0, s2 / m - mean * mean));
      return sd < 6;
    };
    let L = Math.max(0, Math.floor(bb.x0 * k)), T = Math.max(0, Math.floor(bb.y0 * k)), R = Math.min(EW - 1, Math.ceil((bb.x1 + 1) * k) - 1), B = Math.min(EH - 1, Math.ceil((bb.y1 + 1) * k) - 1);
    // 좌우: 밖으로 고른 줄(검은 무대)을 만날 때까지 (최대 화면의 20%), 가장자리 줄 자체가 고른 색이면 안으로(4줄까지)
    for (let i = 0; i < EW * 0.2 && L > 0 && !lineFlat(false, L - 1, T, B); i++) L--;
    for (let i = 0; i < EW * 0.2 && R < EW - 1 && !lineFlat(false, R + 1, T, B); i++) R++;
    for (let i = 0; i < 4 && R - L > 20 && lineFlat(false, L, T, B); i++) L++;
    for (let i = 0; i < 4 && R - L > 20 && lineFlat(false, R, T, B); i++) R--;
    // 위아래: 방송 화면 비율(16:9 또는 16:10)로 높이를 정하고, 위·아래 경계선이 가장 뚜렷한 자리를 골라요.
    // 12-07 실제 메인 컴(3840×2160 탭): 방송 바로 밑 3px 아래에 참가자 미리보기 칸(작은 움직이는 방송 화면)이 붙어 있어서
    // 움직임 덩어리가 아래로 길어졌고, 예전 방식(고른 줄까지 넓히기)으로는 자리를 못 정했어요.
    // 방송 화면 가로 폭은 확실하고(미리보기 칸은 방송보다 좁음), 게임 화면 비율은 정해져 있으니 높이는 폭으로 계산해요.
    let fitted = false;
    {
      const wpx = (R - L + 1) * fw / EW;
      const edgeRow = (y, dir) => { // dir -1: y 가 위쪽 경계(바로 위 줄과 비교), +1: 아래쪽 경계(바로 아래 줄과 비교)
        const yy = y + dir;
        if (y < 0 || y >= EH || yy < 0 || yy >= EH) return 0;
        let s = 0, m = 0;
        for (let x = L; x <= R; x += 2) { s += Math.abs(gray(x, y) - gray(x, yy)); m++; }
        return m ? s / m : 0;
      };
      let best = null;
      // 12-08 실제 메인 컴: 디스코드가 방송을 화면 가득 보여 줄 때 게임 화면 안쪽을 16:10(1520×952)으로 잘못 잘랐어요.
      // 미니맵을 맞춘 화면 비율(노트북 1920×1080 → 16:9)이 있으면 그 비율만 써요
      const refA = S.minimap.ref && S.minimap.ref.w && S.minimap.ref.h ? S.minimap.ref.w / S.minimap.ref.h : 0;
      for (const a of refA ? [refA] : [16 / 9, 1.6]) {
        const hRows = Math.round((wpx / a) * EH / fh);
        if (hRows < 20 || hRows > EH) continue;
        const lo = Math.max(0, Math.min(T, B - hRows + 1) - 8), hi = Math.min(EH - hRows, Math.max(T, B - hRows + 1) + 8);
        for (let t = lo; t <= hi; t++) {
          const sc = edgeRow(t, -1) + edgeRow(t + hRows - 1, +1);
          if (!best || sc > best.sc) best = { sc, t, hRows, a };
        }
      }
      if (best && best.sc >= 14) { T = best.t; B = best.t + best.hRows - 1; fitted = true; crop.fit = { a: best.a, sc: +best.sc.toFixed(1) }; }
    }
    if (!fitted) {
      // 예전 방식: 위아래도 고른 줄까지 넓히고, 가장자리가 고른 색이면 걷어내요
      for (let i = 0; i < EH * 0.2 && T > 0 && !lineFlat(true, T - 1, L, R); i++) T--;
      for (let i = 0; i < EH * 0.2 && B < EH - 1 && !lineFlat(true, B + 1, L, R); i++) B++;
      for (let i = 0; i < 4 && B - T > 20 && lineFlat(true, T, L, R); i++) T++;
      for (let i = 0; i < 4 && B - T > 20 && lineFlat(true, B, L, R); i++) B--;
      crop.fit = null;
    }
    let x = L * fw / EW, y = T * fh / EH, w = (R - L + 1) * fw / EW, h = (B - T + 1) * fh / EH;
    if (w * h < fw * fh * CROP.MINFRAC) return null;
    if (w > fw * 0.97 && h > fh * 0.97) return null; // 거의 전부면 자를 필요 없음
    // (경계선으로 못 맞췄을 때만) 화면 비율 맞추기: 16:10 에 아주 가까우면(±3%) 16:10, 아니면 16:9 에 가까울 때(±12%) 16:9 로 — 가운데 기준으로 '넓혀서'
    const ar = w / h;
    const refA2 = S.minimap.ref && S.minimap.ref.w && S.minimap.ref.h ? S.minimap.ref.w / S.minimap.ref.h : 0;
    const want = fitted ? 0 : refA2 ? (Math.abs(ar / refA2 - 1) < 0.12 ? refA2 : 0) : (Math.abs(ar / 1.6 - 1) < 0.03 ? 1.6 : (Math.abs(ar / (16 / 9) - 1) < 0.12 ? 16 / 9 : 0));
    if (want) {
      if (ar < want) { const nw = h * want; x -= (nw - w) / 2; w = nw; } else { const nh = w / want; y -= (nh - h) / 2; h = nh; }
      if (x < 0) x = 0; if (y < 0) y = 0;
      if (x + w > fw) x = Math.max(0, fw - w); if (y + h > fh) y = Math.max(0, fh - h);
    }
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    w = Math.min(fw - x, Math.round(w)); h = Math.min(fh - y, Math.round(h));
    return { x, y, w, h };
  }

  async function readLoop(reader) {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (src.reader !== reader) { value.close(); break; }
        if (src.frame) { try { src.frame.close(); } catch (e) { /* 무시 */ } }
        src.frame = value;
        src.seq++;
        src.lastFrameAt = Date.now();
      }
    } catch (e) { /* 공유가 끝나면 여기로 와요 */ }
  }

  function clearSource() {
    if (src.reader) { try { src.reader.cancel(); } catch (e) { /* 무시 */ } }
    src.reader = null;
    if (src.frame) { try { src.frame.close(); } catch (e) { /* 무시 */ } }
    src.frame = null;
    if (src.video) { try { src.video.pause(); src.video.srcObject = null; src.video.remove(); } catch (e) { /* 무시 */ } }
    src.video = null;
    if (src.stream) src.stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* 무시 */ } });
    src.stream = null; src.track = null;
    src.mode = 'none'; src.w = 0; src.h = 0; src.seq = 0; src.drawnSeq = -1; src.label = '';
    cropReset();
    resetDetectors();
  }

  // 바탕화면 바로가기(…?autostart=1, 크롬 옵션: 전체 화면 자동 선택·소리 자동 허용)로 열면 클릭 없이 공유를 시작하고,
  // 공유가 끊기면(탭 연결로 화면 구성이 바뀔 때 등) 5초 뒤 다시 이어요. 직접 '공유 중지'를 누르면 다시 잇지 않아요.
  const AUTOSTART = /[?&]autostart=1(&|$)/.test(location.search);
  // PC(책상) 바로가기 = preset=pc. PC 는 알림 막대를 저절로 열지 않아요 (사용자 12-08: "pc는 알림 막대 안해도 되지않나")
  // → 소리 + 서브 모니터 큰 알림 창 + 서브 모니터 테두리(pc_border, 늘 맨 위)로 알려요. 필요하면 [알림 막대] 버튼으로 직접 열 수 있어요
  const IS_PC = /[?&]preset=pc(&|$)/.test(location.search);
  let userStopped = false;
  async function startShare() {
    ensureAudio();
    userStopped = false;
    let stream;
    try {
      // 기본은 '전체 화면'(모니터) — 메이플 창을 콕 집어 보지 않게 (사용자 요청 11-28). 고르는 창에서 바꿀 수는 있어요
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 }, displaySurface: 'monitor' },
        audio: false,
        selfBrowserSurface: 'exclude',
      });
    } catch (e) {
      log(e && e.name === 'NotAllowedError' ? '화면 공유를 취소했어요' : `화면 공유를 시작하지 못했어요: ${e && e.message}`, 'warn');
      return;
    }
    attachStream(stream, 'screen');
  }

  // OBS 가상 카메라 (사용자 요청 11-28): 알리미는 메이플이 아니라 OBS 가 내보내는 화면만 봐요.
  // OBS 에서 '디스플레이 캡처'로 화면을 잡고 [가상 카메라 시작]을 누른 뒤 이 버튼을 눌러요.
  async function startCamera() {
    ensureAudio();
    let stream;
    try {
      const md = navigator.mediaDevices;
      const listCams = async () => (await md.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      let cams = await listCams();
      let pick = cams.find((d) => /obs/i.test(d.label));
      if (!pick && !cams.some((d) => d.label)) {
        // 카메라 권한을 처음 받을 때는 장치 이름이 안 보여요: 한 번 열었다 닫고 다시 봐요
        const tmp = await md.getUserMedia({ video: true, audio: false });
        tmp.getTracks().forEach((t) => t.stop());
        cams = await listCams();
        pick = cams.find((d) => /obs/i.test(d.label));
      }
      if (!pick) {
        log(`OBS 가상 카메라를 못 찾았어요. OBS 에서 [가상 카메라 시작]을 눌렀는지 봐 주세요 (보이는 카메라: ${cams.map((d) => d.label || '이름 없음').join(', ') || '없음'})`, 'warn');
        return;
      }
      stream = await md.getUserMedia({
        video: { deviceId: { exact: pick.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 10, max: 30 } },
        audio: false,
      });
    } catch (e) {
      log(e && e.name === 'NotAllowedError' ? '카메라 권한을 허락하지 않았어요' : `OBS 카메라를 열지 못했어요: ${e && e.message}`, 'warn');
      return;
    }
    attachStream(stream, 'cam');
  }

  function attachStream(stream, kind) {
    // 윈도우 알림 권한은 저절로는 딱 한 번만 물어요. 앱 창에선 이 질문이 창 왼쪽 위 말풍선으로 뜨는데,
    // 답 없이 닫으면 켤 때마다 또 떠서 "왼쪽 위에 뭐가 자꾸 뜬다"(사용자 12-08). 다시 묻기는 윈도우 알림 줄의 [권한 요청] 버튼으로
    let asked = '';
    try { asked = localStorage.getItem('ma.notifAsked') || ''; } catch (e) { asked = ''; }
    if (!asked && S.alerts.notify && 'Notification' in window && Notification.permission === 'default') {
      try { localStorage.setItem('ma.notifAsked', '1'); } catch (e) { /* 무시 */ }
      Notification.requestPermission().then(updNotifState).catch(() => {});
    }
    clearSource();
    src.stream = stream;
    src.track = stream.getVideoTracks()[0];
    src.mode = 'share';
    src.kind = kind; // 'screen' 화면 공유 | 'cam' OBS 가상 카메라
    src.label = src.track.label || '';
    src.lastFrameAt = Date.now();
    src.startedAt = Date.now(); // 거탐 알림 잠깐 쉬기(LIE_GRACE_MS)에 써요
    cropReset();
    src.track.addEventListener('ended', () => {
      if (src.mode !== 'share' || !src.stream || src.stream !== stream) return;
      clearSource();
      // 소리 없이 화면에만 (사용자 요청: 메이플이 켜지고 꺼질 때마다 삐삐삐가 울렸음)
      fireAlert('system', 'share-ended', kind === 'cam' ? 'OBS 카메라가 끊겼어요' : '화면 공유가 끊겼어요', { force: true, silent: true });
      updShareUi();
      if (AUTOSTART && kind === 'screen' && !userStopped) {
        log('5초 뒤 화면 공유를 다시 시작해요');
        setTimeout(() => { if (src.mode === 'none' && !userStopped) { if (cur && cur.key === 'share-ended') ackAlert(); startShare(); } }, 5000);
      }
    });
    if ('MediaStreamTrackProcessor' in window) {
      const proc = new MediaStreamTrackProcessor({ track: src.track });
      src.reader = proc.readable.getReader();
      readLoop(src.reader);
    } else {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px;';
      document.body.appendChild(v);
      v.srcObject = stream;
      v.play().catch(() => {});
      src.video = v;
    }
    log(`${kind === 'cam' ? 'OBS 카메라 연결' : '화면 공유 시작'}${src.label ? `: ${src.label}` : ''}`, 'ok');
    updShareUi();
  }

  function stopSource() {
    userStopped = true;
    const was = src.mode;
    clearSource();
    if (was === 'share') log(src.kind === 'cam' ? 'OBS 카메라를 멈췄어요' : '화면 공유를 멈췄어요');
    else if (was === 'image') log('스크린샷 시험을 끝냈어요');
    updShareUi();
  }

  async function loadTestImage(file) {
    if (!file) return;
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { log('이미지를 열지 못했어요', 'warn'); return; }
    clearSource();
    fc.width = bmp.width; fc.height = bmp.height;
    fctx.drawImage(bmp, 0, 0);
    try { bmp.close(); } catch (e) { /* 무시 */ }
    src.mode = 'image'; src.w = fc.width; src.h = fc.height; src.seq = 1; src.drawnSeq = 1; src.lastFrameAt = Date.now();
    src.label = file.name;
    log(`스크린샷 시험: ${file.name} (${src.w}×${src.h})`, 'ok');
    updShareUi();
    if (S.minimap.roi) { mm.lastScan = Date.now(); scanMinimap(); }
  }

  function updShareUi() {
    const st = $('shareState');
    const cam = src.mode === 'share' && src.kind === 'cam';
    if (src.mode === 'share') { st.textContent = cam ? 'OBS 카메라 보는 중' : '화면 공유 중'; st.classList.add('live'); }
    else if (src.mode === 'image') { st.textContent = '스크린샷 시험 중'; st.classList.remove('live'); }
    else { st.textContent = '화면 공유 안 함'; st.classList.remove('live'); }
    $('btnShare').hidden = src.mode === 'share';
    if ($('btnCam')) $('btnCam').hidden = src.mode === 'share';
    $('btnStop').hidden = src.mode === 'none';
    $('btnStop').textContent = src.mode === 'image' ? '시험 끝내기' : cam ? '카메라 중지' : '공유 중지';
    $('previewEmpty').hidden = src.mode !== 'none';
    updRoiTexts();
  }

  // ROI를 현재 프레임 크기에 맞춰요 (지정 당시 크기와 다르면 비율대로).
  const roiWarned = new Set();
  function getRoi(o, label) {
    if (!o || !o.roi || !src.w || !src.h) return null;
    let r = o.roi;
    let scaled = false;
    if (o.ref && o.ref.w && o.ref.h && (o.ref.w !== src.w || o.ref.h !== src.h)) {
      const fx = src.w / o.ref.w, fy = src.h / o.ref.h;
      r = { x: r.x * fx, y: r.y * fy, w: r.w * fx, h: r.h * fy };
      scaled = true;
      const k = `${label}|${src.w}x${src.h}`;
      if (label && !roiWarned.has(k)) {
        roiWarned.add(k);
        log(`${label}: 화면 크기가 지정할 때(${o.ref.w}×${o.ref.h})와 달라서 비율대로 맞췄어요. 다시 지정하면 더 정확해요.`, 'warn');
      }
    }
    const x = clamp(Math.round(r.x), 0, src.w - 1), y = clamp(Math.round(r.y), 0, src.h - 1);
    const w = clamp(Math.round(r.w), 1, src.w - x), h = clamp(Math.round(r.h), 1, src.h - y);
    return { x, y, w, h, scaled };
  }

  // ───────────────────────── 학습 데이터 (IndexedDB) ─────────────────────────
  const LABELS = {
    minimap: ['rune_detected', 'rune_true', 'rune_false', 'rune_missed', 'auto_rune', 'auto_none'],
    frame: ['lie_detected', 'lie_true', 'lie_false', 'lie_missed', 'lie_uncertain', 'odd_screen', 'lie_missed_pre', 'map_after', 'rune_curse'],
  };
  const DB = (() => {
    let dbp = null;
    const rq2p = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    function open() {
      if (dbp) return dbp;
      dbp = new Promise((res, rej) => {
        let rq;
        try { rq = indexedDB.open('maple-alert', 1); } catch (e) { rej(e); return; }
        rq.onupgradeneeded = () => {
          const st = rq.result.createObjectStore('samples', { keyPath: 'id', autoIncrement: true });
          st.createIndex('label', 'label');
        };
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => rej(rq.error);
      });
      dbp.catch(() => { dbp = null; });
      return dbp;
    }
    async function os(mode) { const db = await open(); return db.transaction('samples', mode).objectStore('samples'); }
    return {
      async add(rec) { return rq2p((await os('readwrite')).add(rec)); },
      async relabel(id, label) {
        const st = await os('readwrite');
        const r = await rq2p(st.get(id));
        if (!r) return false;
        r.label = label;
        await rq2p(st.put(r));
        return true;
      },
      async counts() {
        const st = await os('readonly');
        const idx = st.index('label');
        const out = {};
        for (const l of [...LABELS.minimap, ...LABELS.frame]) out[l] = await rq2p(idx.count(l));
        return out;
      },
      async all() { return rq2p((await os('readonly')).getAll()); },
      async get(id) { return rq2p((await os('readonly')).get(id)); },
      async del(id) { return rq2p((await os('readwrite')).delete(id)); },
      async clear() { return rq2p((await os('readwrite')).clear()); },
    };
  })();

  const canvasToBlob = (c, type, q) => new Promise((res) => c.toBlob((b) => res(b), type, q));

  function minimapBlob(img) {
    img = img || mm.last;
    if (!img) return Promise.resolve(null);
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
    return canvasToBlob(c, 'image/png');
  }
  // toBlob은 호출하는 순간의 그림을 복사해요. 그래서 다음 틱에 fc가 바뀌어도 괜찮아요.
  function frameBlob(from) {
    if (src.mode === 'none' || !src.w) return Promise.resolve(null);
    return canvasToBlob(from || fc, 'image/jpeg', 0.92);
  }

  async function saveSample(kind, label, blobP, meta, from) {
    // 모으는 곳으로 보낼 것이면 지금 화면(fc)에서 바로 잘라 둬요 (조금 뒤엔 화면이 바뀌어요)
    const sh = kind === 'frame' && SHARE_LABELS.has(label) && !(meta && meta.burst) && shareOn() ? shareGrab(meta, from) : null;
    try {
      const blob = await blobP;
      if (!blob) return null;
      const id = await DB.add({ ts: Date.now(), kind, label, mime: blob.type, blob, meta: meta || {} });
      refreshCountsSoon();
      if (sh) shareQueue(sh, id, label, meta);
      return id;
    } catch (e) {
      log(`학습 데이터 저장 실패: ${e && e.message}`, 'warn');
      return null;
    }
  }
  async function relabelSample(idP, label) {
    try {
      const id = await idP;
      if (id == null) return;
      await DB.relabel(id, label);
      refreshCountsSoon();
      if (share.sent.has(id)) sharePush({ v: 1, kind: 'feedback', uid: shareUid, sid: id, label, ts: Date.now() });
    } catch (e) { log(`라벨 바꾸기 실패: ${e && e.message}`, 'warn'); }
  }

  // ───────────── 모으는 곳으로 보내기 (사용자 12-05: 친구들 거탐 데이터를 한곳에) ─────────────
  // 거탐 알림·처음 보는 화면이 저장될 때 그 창 부분만 잘라서(전체 화면은 안 보내요) 클라우드플레어 '받는 곳'으로 보내요.
  // 보내는 건 이 크롬 페이지가 인터넷으로 보내는 것뿐이에요 (게임 PC 에 다른 프로그램이 생기지 않아요). 친구 코드가 맞아야 받아 줘요.
  // Claude 가 tools\pull_data.ps1 로 가져가서 아는 화면 등록·모델 학습에 써요. 알림의 맞아요/오알림도 짧게 따라 보내요.
  const SHARE_LABELS = new Set(['lie_detected', 'odd_screen']);
  const SHARE = { GAP: 4000, MAXQ: 16, LONG: 640, Q: 0.85, WARNGAP: 600000 };
  const share = { q: [], busy: false, last: 0, sent: new Map(), warnAt: 0, ok: 0, fail: 0, lastErr: '' };
  const shareUid = (() => {
    let u = store.get('ma.uid', '');
    if (typeof u !== 'string' || !/^[a-z0-9]{8,20}$/.test(u)) { u = (Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)).replace(/[^a-z0-9]/g, '').slice(0, 16); store.set('ma.uid', u); }
    return u;
  })();
  function shareOn() { const c = S.collect && S.collect.share; return !!(c && c.enabled && c.url && c.code); }
  // 자를 자리: 거탐 AI 상자들을 합친 상자(+여유 15%), 없으면 '처음 보는 화면' 서명 상자. 둘 다 없으면 안 보내요
  function shareGrab(meta, from) {
    if (src.mode !== 'share' || !src.w) return null;
    let x0, y0, x1, y1;
    const bx = meta && Array.isArray(meta.boxes) ? meta.boxes.filter((b) => b && b.w > 0 && b.h > 0) : [];
    if (bx.length) {
      x0 = Math.min(...bx.map((b) => b.x)); y0 = Math.min(...bx.map((b) => b.y));
      x1 = Math.max(...bx.map((b) => b.x + b.w)); y1 = Math.max(...bx.map((b) => b.y + b.h));
    } else if (meta && meta.sig && Array.isArray(meta.sig.box)) {
      const b = meta.sig.box;
      x0 = b[0] / ODD.W * src.w; y0 = b[1] / ODD.H * src.h; x1 = (b[2] + 1) / ODD.W * src.w; y1 = (b[3] + 1) / ODD.H * src.h;
    } else return null;
    const mx = (x1 - x0) * 0.15, my = (y1 - y0) * 0.15;
    x0 = Math.max(0, Math.floor(x0 - mx)); y0 = Math.max(0, Math.floor(y0 - my));
    x1 = Math.min(src.w, Math.ceil(x1 + mx)); y1 = Math.min(src.h, Math.ceil(y1 + my));
    const w = x1 - x0, h = y1 - y0;
    if (w < 16 || h < 16) return null;
    const k = Math.min(1, SHARE.LONG / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
    cx.drawImage(from || fc, x0, y0, w, h, 0, 0, c.width, c.height);
    return { canvas: c, crop: { x: x0, y: y0, w, h }, res: [src.w, src.h], surface: crop.rect ? 'tab-crop' : (src.kind || 'screen') };
  }
  async function shareQueue(sh, id, label, meta) {
    try {
      const blob = await canvasToBlob(sh.canvas, 'image/jpeg', SHARE.Q);
      if (!blob) return;
      const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
      const m = meta || {};
      const keep = {};
      for (const k of ['best', 'boxes', 'sig', 'learned', 'j', 'c', 'cluster', 'held', 'big', 'w', 'h']) if (m[k] != null) keep[k] = m[k];
      sharePush({ v: 1, app: 'alert', kind: label === 'odd_screen' ? 'odd' : (m.learned ? 'learned' : 'lie'), label, uid: shareUid, sid: id, ts: Date.now(), res: sh.res, crop: sh.crop, surface: sh.surface, img: b64, meta: keep });
      share.sent.set(id, true);
      if (share.sent.size > 500) share.sent.delete(share.sent.keys().next().value);
    } catch (e) { /* 보내기 실패는 알리미 동작에 영향 없음 */ }
  }
  function sharePush(payload) {
    if (share.q.length >= SHARE.MAXQ) share.q.shift();
    share.q.push(payload);
    sharePump();
  }
  async function sharePump() {
    if (share.busy || !share.q.length) return;
    const wait = SHARE.GAP - (Date.now() - share.last);
    if (wait > 0) { setTimeout(sharePump, wait + 50); return; }
    share.busy = true;
    const p = share.q.shift();
    const res = await shareSend(p);
    share.busy = false; share.last = Date.now();
    if (res.ok) share.ok++;
    else {
      share.fail++; share.lastErr = res.err;
      if (Date.now() - share.warnAt > SHARE.WARNGAP) { share.warnAt = Date.now(); log(`모으는 곳으로 보내지 못했어요 (${res.err}). 알림은 그대로 돼요`, 'warn'); }
    }
    updShareStat();
    if (share.q.length) setTimeout(sharePump, SHARE.GAP);
  }
  async function shareSend(p) {
    const c = S.collect.share;
    if (!c || !c.url || !c.code) return { ok: false, err: '친구 코드 없음' };
    try {
      const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Code': String(c.code).trim() }, body: JSON.stringify(p), cache: 'no-store' });
      if (r.ok) return { ok: true };
      return { ok: false, err: r.status === 403 ? '친구 코드가 맞지 않아요' : r.status === 413 ? '너무 커요' : `받는 곳 응답 ${r.status}` };
    } catch (e) { return { ok: false, err: '인터넷 연결 확인' }; }
  }
  function updShareStat() {
    const el = $('shareStat');
    if (!el) return;
    const c = S.collect.share || {};
    el.textContent = !c.enabled ? '꺼짐' : !c.code ? '친구 코드를 넣어 주세요' : `보낸 것 ${share.ok}개${share.fail ? ` · 실패 ${share.fail}번 (${share.lastErr})` : ''}`;
  }
  async function shareTest() {
    const el = $('shareStat');
    if (el) el.textContent = '보내는 중…';
    const res = await shareSend({ v: 1, app: 'alert', kind: 'test', uid: shareUid, ts: Date.now() });
    if (el) el.textContent = res.ok ? '보내기 성공 ✓ (모으는 곳과 연결됐어요)' : `실패: ${res.err}`;
    log(res.ok ? '모으는 곳 연결 시험: 성공' : `모으는 곳 연결 시험: ${res.err}`, res.ok ? 'ok' : 'warn');
  }

  let countTimer = null;
  function refreshCountsSoon() { clearTimeout(countTimer); countTimer = setTimeout(refreshCounts, 400); }
  async function refreshCounts() {
    const tb = $('countTable');
    try {
      const c = await DB.counts();
      let total = 0;
      tb.innerHTML = '';
      for (const kind of ['minimap', 'frame']) {
        for (const l of LABELS[kind]) {
          total += c[l] || 0;
          const tr = document.createElement('tr');
          tr.innerHTML = `<td>${kind === 'minimap' ? '미니맵' : '화면'}</td><td>${l}</td><td>${c[l] || 0}</td>`;
          tb.appendChild(tr);
        }
      }
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td><b>합계</b></td><td><b>${total}</b></td>`;
      tb.appendChild(tr);
    } catch (e) {
      tb.innerHTML = '<tr><td>저장소를 열지 못했어요</td></tr>';
    }
  }

  // STORE(무압축) ZIP 직접 만들기
  const CRC_T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function dosTime(d) {
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }
  async function buildZip(entries, onProgress) {
    const enc = new TextEncoder();
    const parts = [], cparts = [];
    let offset = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const nameB = enc.encode(e.name);
      const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(await e.data.arrayBuffer());
      const crc = crc32(data);
      const size = data.length;
      const { time, date } = dosTime(e.date || new Date());
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
      parts.push(lh.buffer, nameB, e.data instanceof Uint8Array ? data : e.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, nameB.length, true);
      ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      cparts.push(ch.buffer, nameB);
      offset += 30 + nameB.length + size;
      if (onProgress) onProgress(i + 1, entries.length);
    }
    let cdSize = 0;
    for (const p of cparts) cdSize += p.byteLength;
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
    end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
    return new Blob([...parts, ...cparts, end.buffer], { type: 'application/zip' });
  }

  function stamp(d) {
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // onlyNew: 지난번 내보낸 뒤 새로 모인 것만 (사냥 끝나고 누르는 버튼). 마지막으로 내보낸 번호는 이 크롬에 기억해요.
  const EXPORTED_KEY = 'ma.exportedMaxId';
  async function exportZip(onlyNew) {
    const ds = $('dataState');
    try {
      ds.textContent = '자료를 읽는 중…';
      let recs = await DB.all();
      let since = 0;
      if (onlyNew === true) {
        try { since = Number(localStorage.getItem(EXPORTED_KEY)) || 0; } catch (e) { since = 0; }
        recs = recs.filter((r) => r.id > since);
      }
      if (!recs.length) { ds.textContent = onlyNew === true ? '지난번 내보낸 뒤로 새로 모인 자료가 없어요' : '저장된 자료가 없어요'; return; }
      const csv = ['file,label,ts,mapHash,roi'];
      const jsonl = [];
      const entries = [];
      for (const r of recs) {
        const d = new Date(r.ts);
        const ext = r.mime === 'image/png' ? 'png' : 'jpg';
        const name = `${r.kind}/${r.label}/${stamp(d)}_${r.id}.${ext}`;
        entries.push({ name, data: r.blob, date: d });
        const m = r.meta || {};
        const roi = m.roi ? `${m.roi.x};${m.roi.y};${m.roi.w};${m.roi.h}` : '';
        csv.push(`${name},${r.label},${r.ts},${m.mapHash || ''},${roi}`);
        jsonl.push(JSON.stringify({ file: name, id: r.id, ts: r.ts, kind: r.kind, label: r.label, meta: m }));
      }
      entries.push({ name: 'labels.csv', data: new TextEncoder().encode(csv.join('\n') + '\n'), date: new Date() });
      entries.push({ name: 'meta.jsonl', data: new TextEncoder().encode(jsonl.join('\n') + '\n'), date: new Date() });
      const zip = await buildZip(entries, (i, n) => { if (i % 20 === 0 || i === n) ds.textContent = `묶는 중… ${i}/${n}`; });
      const d = new Date();
      download(zip, `alert-data-${onlyNew === true ? 'new-' : ''}${stamp(d).slice(0, 13)}.zip`);
      const maxId = recs.reduce((m, r) => Math.max(m, r.id), since);
      try { localStorage.setItem(EXPORTED_KEY, String(maxId)); } catch (e) { /* 무시 */ }
      ds.textContent = `${recs.length}개를 ZIP으로 내보냈어요 (${(zip.size / 1048576).toFixed(1)}MB) — 다운로드 폴더에 있어요`;
      log(`학습 데이터 ${recs.length}개 ZIP 내보내기${onlyNew === true ? ' (새로 모인 것만)' : ''}`, 'ok');
    } catch (e) {
      ds.textContent = `내보내기 실패: ${e && e.message}`;
    }
  }

  // ───────────────────────── 미니맵 (룬 · 유저) ─────────────────────────
  const mm = {
    last: null, gray: null, hash: '', roi: null, lastScan: 0,
    // 맵 이동 확인: title=지금 맵 이름 글자 모양, stableSince=그 맵이 된 때, leftAt=자리 잡은 맵에서 다른 맵으로 옮긴 때
    map: { title: null, stableSince: 0, leftAt: 0, pending: 0 },
    rune: { hits: 0, miss: 0, active: false, cands: [], passed: [] },
    user: { hits: 0, miss: 0, active: false, cands: [], passed: [] },
  };
  let pickMode = null; // 'rune' | 'user'
  let runeIconGray = null;

  function grayOf(img) {
    const n = img.width * img.height, d = img.data, g = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }

  // 맵 식별값: 9×8 칸 밝기 평균 → 옆 칸 비교 64비트
  function dHash(gray, w, h) {
    const cells = new Float32Array(72);
    for (let cy = 0; cy < 8; cy++) {
      const y0 = Math.floor((cy * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * h) / 8));
      for (let cx = 0; cx < 9; cx++) {
        const x0 = Math.floor((cx * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * w) / 9));
        let s = 0, n = 0;
        for (let y = y0; y < y1 && y < h; y++) for (let x = x0; x < x1 && x < w; x++) { s += gray[y * w + x]; n++; }
        cells[cy * 9 + cx] = n ? s / n : 0;
      }
    }
    let bits = '';
    for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) bits += cells[cy * 9 + cx] > cells[cy * 9 + cx + 1] ? '1' : '0';
    return bits;
  }
  function hamming(a, b) {
    if (!a || !b || a.length !== b.length) return 64;
    let d = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
    return d;
  }

  // 노트북 원본 미니맵의 룬 아이콘 테두리 검사 (12-10 사용자 노트북 실기: "처음 룬 발견할 땐 안 울리고 알탭하고 다시 보면 울림")
  // 반투명 미니맵 뒤로 데미지 숫자가 비치면 룬 안쪽 보라색이 정한 색 ±18 을 벗어나 '후보 0'이 돼요 (저장 사진 12-10 20:40:58·20:42:59).
  // 그래도 아이콘의 검은 테두리(중심에서 칸 거리 4, 초록 0~2)와 흰 테두리(거리 5, 세 색 모두 174 넘음)는 그대로였어요.
  // → 중심 ±1 칸에서 검은 테두리 16칸 중 14, 흰 테두리 20칸 중 16, 안쪽(거리 2 이내) 13칸 중 11칸이 보라면 룬으로 봐요
  function nbRing(img, b) {
    const { width: w, height: h, data: d } = img;
    let best = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = Math.round(b.cx) + ox, cy = Math.round(b.cy) + oy;
        if (cx < 5 || cy < 5 || cx > w - 6 || cy > h - 6) continue;
        let dark = 0, white = 0, core = 0;
        for (let dy = -5; dy <= 5; dy++) {
          for (let dx = -5; dx <= 5; dx++) {
            const m = Math.abs(dx) + Math.abs(dy);
            if (m === 3 || m > 5) continue;
            const j = ((cy + dy) * w + cx + dx) * 4, R = d[j], G = d[j + 1], B = d[j + 2];
            if (m === 4) { if (G <= 15 && R <= 80 && B <= 80) dark++; }
            else if (m === 5) { if (R >= 150 && G >= 150 && B >= 150) white++; }
            else if (R > G + 25 && B > G + 20 && R > 120) core++;
          }
        }
        const ok = dark >= 14 && white >= 16 && core >= 11;
        const sc = ok ? (dark / 16 + white / 20 + core / 13) / 3 : 0;
        if (sc > best) best = sc;
      }
    }
    return best;
  }
  // 룬 색으로 쓸 만한 보라인지: 빨강·파랑이 둘 다 초록보다 60 넘게 큼 (기본 212,109,240 = 103)
  const runePurple = (c) => Math.min(c[0], c[2]) - c[1] > 60;
  function findBlobs(img, rule) {
    const { width: w, height: h, data } = img;
    const n = w * h;
    const [cr, cg, cb] = rule.color;
    const tol = rule.tol;
    const mask = new Uint8Array(n);
    if (rule.match === 'pink') {
      // 예전 PowerShell 알리미 기준: 분홍~보라 (R>125, B>130, R·B 둘 다 G보다 27 넘게 큼, R·B 차이 95 미만)
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const R = data[j], G = data[j + 1], B = data[j + 2];
        if (R > 125 && B > 130 && Math.min(R, B) > G + 27 && Math.abs(R - B) < 95) mask[i] = 1;
      }
    } else if (rule.match === 'nbloose') {
      // 노트북 원본 미니맵용 느슨한 보라 (후보만 넓게 모으고, 진짜 룬인지는 nbRing 테두리 검사로 정해요)
      // 데미지 숫자가 비친 룬 안쪽 색 174,138,164·183,144,177·193,140,192 (파랑이 빨강보다 작아지기도 해요)
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const R = data[j], G = data[j + 1], B = data[j + 2];
        if (R > 120 && B > 120 && G > 60 && Math.min(R, B) > G + 20 && Math.abs(R - B) < 70) mask[i] = 1;
      }
    } else if (rule.match === 'stream') {
      // PC(디스코드 방송) 전용 (사용자 12-08 "룬 알림 옛날엔 잘 잡았는데"): 720p 방송·압축을 거치면 작은 룬 아이콘 색이
      // 배경과 섞여 어두워져요(합성 시험: 212,109,240 → 가장 진한 점 160,101,188). 정한 색 ±(tol×2) 이거나,
      // 정한 색이 보라 계열이면 '빨강·파랑이 둘 다 초록보다 25 넘게 크고 어느 정도 밝은' 보라 점도 룬 색으로 봐요.
      // 단 파랑이 빨강만큼은 돼야 해요: 미니맵의 분홍 동그라미(다른 유저 점, 빨강 > 파랑)를 룬으로 잘못 보던 것 막기 (시험 15장 중 7장 → 고침)
      const t2 = tol * 2, purple = runePurple(rule.color);
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const R = data[j], G = data[j + 1], B = data[j + 2];
        // 파랑이 빨강보다 8 넘게: 합성 룬 덩어리 평균 150,110,173 (파랑-빨강 23) / 오알림 덩어리 129,97,126·128,93,123 (거의 같음)
        if ((Math.abs(R - cr) <= t2 && Math.abs(G - cg) <= t2 && Math.abs(B - cb) <= t2 && B >= R + 8)
          // 연보라만: 초록이 파랑의 0.35배 넘게 (룬 212,109,240 = 0.45 / 진한 보라 바닥 띠 105,31,138 = 0.22, 시험에서 오알림)
          || (purple && R > 90 && B > 110 && B >= R + 8 && G >= B * 0.35 && Math.min(R, B) > G + 25 && Math.abs(R - B) < 95)) mask[i] = 1;
      }
    } else {
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        if (Math.abs(data[j] - cr) <= tol && Math.abs(data[j + 1] - cg) <= tol && Math.abs(data[j + 2] - cb) <= tol) mask[i] = 1;
      }
    }
    const stack = new Int32Array(n);
    const out = [];
    let count = 0;
    for (let s = 0; s < n; s++) {
      if (mask[s] !== 1) continue;
      if (++count > 300) break;
      let sp = 0;
      stack[sp++] = s;
      mask[s] = 2;
      let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0, sx = 0, sy = 0;
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w, y = (p - x) / w;
        area++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (mask[q] === 1) { mask[q] = 2; stack[sp++] = q; }
          }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (area < rule.minArea || area > rule.maxArea) continue;
      if (Math.max(bw, bh) / Math.min(bw, bh) > 3) continue;
      if (area / (bw * bh) < 0.2) continue;
      out.push({ x0, y0, x1, y1, area, cx: sx / area, cy: sy / area });
    }
    return out;
  }

  // ── PC 방송 룬 모양 검사 (44차, 사용자 12-19 "마을에만 있어도 자꾸 룬 알림", "사냥중에도 계속 울려") ──
  // 색만 보면 마을의 분홍·보라 캡슐 NPC 아이콘, 다른 유저 점이 겹친 보라 테두리, 맵 장식(보라 꽃)까지 룬으로 봐요.
  // 룬은 늘 같은 그림(보라 마름모 + 검은 테두리 + 회색 바깥 띠)이라, 방송 화질로 흐려진 그 그림과 얼마나 같은지(m)를 재요.
  // 그림 4장 = 큰 룬(반지름 7)·작은 룬(반지름 5) × 방송 화질 2가지. 노트북 원본 사진(진짜 룬 140장)을 방송 화질로 바꿔 가운데 값으로 만들었어요.
  // 실측(1080p·900p 방송 4가지): 큰 룬 m 최소 1.06 · 가짜는 m 이나 색·띠 밝기에서 전부 걸러짐 (가짜 후보 2,667개 중 통과 0)
  const RUNE_T = [
    [7, 'fnCEgmyHf2aCfmeChWeNfVuDe1mCfV2FhGWLgl+MhFyNi2CUkWWbi2GVg12NgF+IgmGNgFuOjV+boW+vrXe4oG2sjWCchFuOhGOQgmaTgV6RjF6Yo22xtn3Gu4DLtHzCom6zj1+cglqRgGWPeGuPeV2Pfl6RlW2ms3vEv4LPwYHPvoLNsXrDmWiqgFiQeFyFfm6NeG+Le2iMeV2KfVySlWmrsXnFvYHQvoLSu4DNr3nAmGmqfliQd1uJfmyOdm2HfW6NfmaQfl6Ril2en2u0snnGuoPOsHrEmmqwh1+dfVyRf2eSe26Mg22WgmWXg12VjF+gnWyxp3W7nWuwiF6ef1uVg2iYhHOZg2yZh2eXglyVg1mTh1uYhF6YgmGVgmaWgW+YhnGXgmORelWFdlGEeFyJgWmWgXKXf26LgWyOfmmLgWmPf2uNfXeHf3aMfXCJbnJ3'],
    [7, 'hHiIfWaGYUhre2aGfFyIcUmAfVGJbUd6fV+KgFmOd0OGj1qmrW+8jVifdEWCfV2LgV+Tcj6Bl1Wru2/RxXXXvHPOklSic0WChGKQeWKMb0WBl1emvG3UzHHk0HHny3LhumrNklWmcUaAe2WLdG2BZ0t1hVWSuXLNzHLj027u1W7w0XHryHPfsm/GgVaUZkt0d3GGhpCUeHCBaU98fVORsWzEynLj0nDu0m7uz3HpyHberW3AgFKRY012fHSHiIWRi4mde2mIbkWHilOftmrQy3Lky3PnynPhsWjLh0+ba0h/f22QioSZjIScgGiPckSGilKjtm/MvnfWsGrHhFGdbkaFhW6Yi4KckH+dhGiUckeCglGamWiyfU+UbEmDhGiXlIemkYSjf2mQa0x+bUp8Z0h7fmuRkoajkIObemqJZlF0gHCNjIKch4WViYWViIaXdHmD'],
    [5, 'hoyWk4+iVU9liH+bmpGqWlBne2qPWkxoioKWmIukZ0l6iWqarIO+nH2zYUhzi3ubm46oZkxxjGSdun/LuH3Iun7LpXm3YkRzkoSjhoGNYVVvfl6JqXm9woHXwILVxIPauoXJl2+kWENhi4OanpWtXE9thWCct3/NuYTOvYTUnneuYEFtlIejnIWrblOAj1+krn/CoG+ya0V6k3emn4uwYUd2gGCUYER0lYCmnpGyX1Jyk4Wnk4im'],
    [5, 'a2Z4e2mPeWqKhG+Sf2uSgmqWf2WQf2OOgGqOe2mIgmaVjGucm3elkXKfhGKEf2eGiG2XgmOTi2ygoYC1rYq+roa9k3Sfel+GgmaNemeFf22ReFaGk3OusIvBso7Hr4/CnYKsd2SEcmB/gnuPgG+TeFuEgGqVpIOzso7Ao4q1h3KVc2GBenCHd2+De22NgG+RiHudgXSRdmuFeW2Ec25/cHKAcnGBbW2AcnCBbHKAdXuCcnWHYWd1'],
  ].map(([R, b64]) => {
    const M = [];
    for (let y = -R; y <= R; y++) for (let x = -R + Math.abs(y); x <= R - Math.abs(y); x++) M.push([x, y]);
    const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), t = new Float32Array(M.length * 5);
    for (let i = 0; i < M.length; i++) { const r = u[i * 3], g = u[i * 3 + 1], b = u[i * 3 + 2]; t.set([r, g, b, Math.min(r, b) - g, r * 0.3 + g * 0.59 + b * 0.11], i * 5); }
    return { R, M, t };
  });
  // 룬 앞을 가리는 점(내 노란 점, 다른 유저 빨간 점)은 빼고 비교해요
  const dotPix = (R, G, B) => (R > 130 && G > 120 && B < Math.min(R, G) - 40) || (R > 140 && G < 110 && B < R - 45);
  const shP = new Float32Array(113 * 5), shU = new Uint8Array(113);
  // 회색 바깥 띠 밝기: 네 변 가운데 가장 어두운 변(g0)과 그다음(g1). 보라 꽃·배경은 띠가 없어서 어두워요
  function runeRing(img, cx, cy, R) {
    const { width: w, height: h, data: d } = img, q = [0, 0, 0, 0], c = [0, 0, 0, 0], r0 = R === 7 ? 6 : 5;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const m = Math.abs(x) + Math.abs(y), X = cx + x, Y = cy + y;
      if (m < r0 || m > R || X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = (Y * w + X) * 4;
      if (dotPix(d[j], d[j + 1], d[j + 2])) continue;
      for (const k of [x >= 0 && y < 0 ? 0 : -1, x > 0 && y >= 0 ? 1 : -1, x <= 0 && y > 0 ? 2 : -1, x < 0 && y <= 0 ? 3 : -1]) if (k >= 0) { q[k] += d[j + 1]; c[k]++; }
    }
    const a = q.map((v, i) => [v, c[i]]).filter((v) => v[1] >= (R === 7 ? 5 : 3)).map((v) => v[0] / v[1]).sort((p, r) => p - r);
    return [a[0] || 0, a[1] || 0];
  }
  // 후보 b 둘레 ±4칸에서 룬 그림과 가장 닮은 자리를 찾아요. small = 작은 룬도 볼지 (미니맵이 작은 아이콘일 때만)
  function runeShape(img, b, small) {
    const { width: w, height: h, data: d } = img, cx0 = Math.round((b.x0 + b.x1) / 2), cy0 = Math.round((b.y0 + b.y1) / 2);
    const ncc = (x, y, z) => (x > 1 && y > 1 ? z / Math.sqrt(x * y) : 0);
    const best = { 7: null, 5: null };
    for (const { R, M, t } of RUNE_T) {
      if (R === 5 && !small) continue;
      const N = M.length;
      for (let cy = cy0 - 4; cy <= cy0 + 4; cy++) for (let cx = cx0 - 4; cx <= cx0 + 4; cx++) {
        let n = 0;
        for (let i = 0; i < N; i++) {
          const X = cx + M[i][0], Y = cy + M[i][1];
          shU[i] = 0;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = (Y * w + X) * 4, r = d[j], g = d[j + 1], bb = d[j + 2], p = i * 5;
          if (dotPix(r, g, bb)) continue;
          shU[i] = 1; n++;
          shP[p] = r; shP[p + 1] = g; shP[p + 2] = bb; shP[p + 3] = Math.min(r, bb) - g; shP[p + 4] = r * 0.3 + g * 0.59 + bb * 0.11;
        }
        if (n < N * 0.5) continue;
        const V = [];
        for (let c = 0; c < 5; c++) {
          let a = 0, q = 0, aa = 0, qq = 0, aq = 0;
          for (let i = 0; i < N; i++) if (shU[i]) { const u = shP[i * 5 + c], v = t[i * 5 + c]; a += u; q += v; aa += u * u; qq += v * v; aq += u * v; }
          V.push([aa - a * a / n, qq - q * q / n, aq - a * q / n]);
        }
        // 색 모양 + 밝기 모양의 절반
        const m = ncc(V[0][0] + V[1][0] + V[2][0], V[0][1] + V[1][1] + V[2][1], V[0][2] + V[1][2] + V[2][2]) + 0.5 * ncc(...V[4]);
        if (best[R] && m <= best[R].m) continue;
        let k = 0;
        const c = [0, 0, 0], q = [0, 0, 0];
        for (let i = 0; i < N; i++) if (shU[i] && Math.abs(M[i][0]) + Math.abs(M[i][1]) <= (R === 7 ? 2 : 1)) { k++; for (let e = 0; e < 3; e++) { c[e] += shP[i * 5 + e]; q[e] += t[i * 5 + e]; } }
        best[R] = { m, R, cx, cy, gp: V[3][2] / V[3][1], dc: k ? Math.max(...[0, 1, 2].map((e) => Math.abs(c[e] - q[e]) / k)) : 999 };
      }
    }
    let out = null;
    for (const R of [7, 5]) {
      const s = best[R];
      if (!s) continue;
      [s.g0, s.g1] = runeRing(img, s.cx, s.cy, R);
      s.ok = R === 7 ? s.m >= 0.98 && s.gp >= 0.35 && s.dc <= 42 && s.g0 >= 60 && s.g1 >= 66
        : s.m >= 0.88 && s.gp >= 0.2 && s.dc <= 32 && s.g0 >= 70 && s.g1 >= 78;
      if (!out || (s.ok && !out.ok)) out = s;
    }
    return out || { m: 0, ok: false };
  }
  // 미니맵 아이콘이 큰 모드인지: 내 캐릭터 노란 점 폭이 큰 모드 8~10칸, 작은 모드 4~6칸 (실측). 큰 모드에선 작은 룬 그림을 안 봐요
  // (마을의 보라 역삼각형 NPC 가 작은 룬과 닮았어요)
  function noteDotSize(img, now) {
    const { width: w, height: h, data: d } = img, m = new Uint8Array(w * h), st = [];
    for (let i = 0, j = 0; i < m.length; i++, j += 4) { const R = d[j], G = d[j + 1], B = d[j + 2]; if (R >= 150 && G >= 135 && B <= 120 && R - B >= 70 && G - B >= 55 && Math.abs(R - G) < 60) m[i] = 1; }
    for (let s = 0; s < m.length; s++) {
      if (m[s] !== 1) continue;
      let x0 = w, x1 = 0, y0 = h, y1 = 0, a = 0;
      st.push(s); m[s] = 2;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w;
        a++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x + 1 < w && m[p + 1] === 1) { m[p + 1] = 2; st.push(p + 1); }
        if (x > 0 && m[p - 1] === 1) { m[p - 1] = 2; st.push(p - 1); }
        if (y + 1 < h && m[p + w] === 1) { m[p + w] = 2; st.push(p + w); }
        if (y > 0 && m[p - w] === 1) { m[p - w] = 2; st.push(p - w); }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, big = Math.max(bw, bh);
      if (a >= 8 && bw / bh > 0.7 && bw / bh < 1.43 && a / (bw * bh) > 0.6 && big >= 7 && big <= 11) { mm.bigDotAt = now; return; }
    }
  }

  // 템플릿(T, tw×th)과 이미지(I, iw×ih)의 (x0,y0) 위치 NCC
  function nccAt(I, iw, ih, x0, y0, T, tw, th) {
    const n = tw * th;
    let si = 0, si2 = 0, st = 0, st2 = 0, sit = 0;
    for (let y = 0; y < th; y++) {
      const ro = (y0 + y) * iw + x0, to = y * tw;
      for (let x = 0; x < tw; x++) {
        const a = I[ro + x], b = T[to + x];
        si += a; si2 += a * a; st += b; st2 += b * b; sit += a * b;
      }
    }
    const vi = si2 - (si * si) / n, vt = st2 - (st * st) / n;
    if (vi < 1e-3 || vt < 1e-3) return 0;
    return (sit - (si * st) / n) / Math.sqrt(vi * vt);
  }

  function verifyIcon(blob) {
    if (!runeIcon || !runeIconGray) return 1;
    const iw = mm.last.width, ih = mm.last.height, tw = runeIcon.w, th = runeIcon.h;
    if (tw > iw || th > ih) return 1;
    const ox = Math.round(blob.cx - tw / 2), oy = Math.round(blob.cy - th / 2);
    let best = -1;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x0 = clamp(ox + dx, 0, iw - tw), y0 = clamp(oy + dy, 0, ih - th);
        const s = nccAt(mm.gray, iw, ih, x0, y0, runeIconGray, tw, th);
        if (s > best) best = s;
      }
    }
    return best;
  }

  function isIgnored(blob) {
    for (const ig of ignoreList) {
      if (hamming(ig.hash, mm.hash) > 10 || (ig.sig && mmStream())) continue; // 맵 이름까지 기억한 것은 아래에서 맵 이름으로 봐요
      for (const [x, y] of ig.pts) if (Math.hypot(blob.cx - x, blob.cy - y) <= 4) return true;
    }
    // PC 방송 (44차, 사용자 12-19 "오알림이라고 하면 좀 그건 안되게끔"): 위의 미니맵 그림 값(hash)은 뒤 배경이 비쳐서 같은 맵에서도 크게
    // 바뀌어 눌러도 또 울렸어요 → 맵 이름 글자로 맵을 알아보고, 그 자리는 안 울려요. 움직이는 것도 있으니 같은 맵에서 그만큼 흐릿한 모양도 안 울려요.
    // 누른 것보다 룬 그림과 훨씬 닮았으면(0.15 넘게) 진짜 룬일 수 있어서 울려요
    if (!mmStream() || !mm.roi) return false;
    const [ax, ay] = runePos(blob, mm.roi), m = blob.sh ? blob.sh.m : 0;
    const hit = (ig) => (ig.abs.some(([x, y]) => Math.hypot(ax - x, ay - y) <= 6) ? m < ig.m + 0.15 : m <= Math.min(1.12, ig.m + 0.03));
    return runeMute.some(hit) || ignoreHere().some(hit);
  }
  // 미니맵 속 자리 → 화면 자리 (1080 높이 기준). 미니맵 영역이 다시 맞춰져도 같은 자리로 봐요
  function runePos(b, roi) {
    const k0 = src.h / 1080, k = k0 > 1.15 ? k0 : 1;
    const c = b.sh && b.sh.ok ? b.sh : b; // 일부가 가려져도 안 흔들리게 룬 그림을 맞춘 가운데
    return [roi.x / k + c.cx, roi.y / k + c.cy];
  }
  let runeMute = []; // 이번 맵에 있는 동안 [오알림] 누른 것 (맵 이름 글자가 안 보여도 바로 조용해지게)
  let igCache = { sig: null, n: -1, list: [] };
  // 지금 맵에서 예전에 [오알림] 누른 것들 (맵이 바뀌거나 목록이 바뀔 때만 다시 골라요)
  function ignoreHere() {
    const sig = mapNow.cur;
    if (!sig) return [];
    if (igCache.sig !== sig || igCache.n !== ignoreList.length) {
      igCache = { sig, n: ignoreList.length, list: ignoreList.filter((ig) => ig && ig.sig && Array.isArray(ig.abs) && sigDiff(sigOpen(ig.sig), sig) <= 0.45) };
    }
    return igCache.list;
  }
  // 지금 맵의 이름 글자. trackMap 은 글자가 또렷할 때(속 찬 정도 0.15 이하)만 맵 이동으로 쳐서, 이름이 굵게 보이는 맵으로 옮기면
  // 앞 맵에서 누른 오알림이 그대로 남아 같은 자리의 진짜 룬을 막았어요 (44차 시험에서 찾음) → 1초마다 따로 보고, 새 이름이 3번 이어지면 새 맵
  const mapNow = { cur: null, pend: null, n: 0, at: 0 };
  function noteMapName(now) {
    const t = mm.title;
    if (now - mapNow.at < 1000 || !t || t.n < 30 || t.solid > 0.35) return;
    mapNow.at = now;
    const s = mapSig(t);
    if (!mapNow.cur) { mapNow.cur = s; return; }
    if (sigDiff(s, mapNow.cur) <= 0.45) { mapNow.pend = null; return; }
    if (!mapNow.pend || sigDiff(s, mapNow.pend) > 0.45) { mapNow.pend = s; mapNow.n = 1; mapNow.pendAt = now; return; }
    if (++mapNow.n < 3) return;
    mapNow.cur = s; mapNow.pend = null; runeMute = [];
    // 새 이름을 확인하기 전에 이미 새 맵에서 본 룬은 새 맵 것으로 (안 그러면 같은 룬이 두 번 울려요)
    for (const m of mm.rune.mem || []) if (m.at >= mapNow.pendAt - 3000) m.sig = s;
  }
  // 맵 이름 글자를 2칸 격자로 줄인 모양. 실측(방송 화질 344장): 같은 맵 0~0.30, 다른 맵 0.65 이상 → 0.45
  function mapSig(t) {
    const s = src.h / 1080, gw = Math.floor(t.w / s / 2), gh = Math.floor(t.h / s / 2), g = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let c = 0, n = 0;
      for (let Y = Math.round(y * 2 * s); Y < Math.round((y + 1) * 2 * s) && Y < t.h; Y++) for (let X = Math.round(x * 2 * s); X < Math.round((x + 1) * 2 * s) && X < t.w; X++) { n++; c += t.m[Y * t.w + X]; }
      g[y * gw + x] = n && c / n >= 0.3 ? 1 : 0;
    }
    return { gw, gh, g };
  }
  function sigDiff(a, b) {
    const W = Math.min(a.gw, b.gw), H = Math.min(a.gh, b.gh);
    let best = 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      let x = 0, u = 0;
      for (let y = 1; y < H - 1; y++) for (let q = 1; q < W - 1; q++) { const p = a.g[y * a.gw + q], r = b.g[(y + dy) * b.gw + q + dx]; if (p | r) { u++; if (p !== r) x++; } }
      if (u >= 10) best = Math.min(best, x / u);
    }
    return best;
  }
  const sigPack = (s) => { const u = new Uint8Array(Math.ceil(s.g.length / 8)); s.g.forEach((v, i) => { if (v) u[i >> 3] |= 1 << (i & 7); }); return { gw: s.gw, gh: s.gh, b: btoa(String.fromCharCode(...u)) }; };
  const sigOpen = (p) => { const u = Uint8Array.from(atob(p.b), (c) => c.charCodeAt(0)), g = new Uint8Array(p.gw * p.gh); for (let i = 0; i < g.length; i++) g[i] = (u[i >> 3] >> (i & 7)) & 1; return { gw: p.gw, gh: p.gh, g }; };

  // 마름모 모양 점수 (예전 알리미 기준: 채움률 0.33~0.72, 마름모와 겹침 비율)
  function diamondScore(img, b, rule) {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    if (bw < 5 || bh < 5) return 1; // 너무 작으면 모양을 판단할 수 없어 통과
    const cov = b.area / (bw * bh);
    if (cov < 0.33 || cov > 0.72) return 0;
    const [cr, cg, cb] = rule.color, tol = rule.tol, d = img.data, w = img.width;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    let agree = 0, union = 0;
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const j = (y * w + x) * 4;
        const actual = rule.match === 'pink'
          ? d[j] > 125 && d[j + 2] > 130 && Math.min(d[j], d[j + 2]) > d[j + 1] + 27 && Math.abs(d[j] - d[j + 2]) < 95
          : Math.abs(d[j] - cr) <= tol && Math.abs(d[j + 1] - cg) <= tol && Math.abs(d[j + 2] - cb) <= tol;
        const expected = Math.abs(x - cx) / (bw / 2) + Math.abs(y - cy) / (bh / 2) <= 1.03;
        if (expected && actual) agree++;
        if (expected || actual) union++;
      }
    }
    return agree / Math.max(1, union);
  }

  const mmMeta = () => ({
    mapHash: mm.hash, roi: mm.roi && { x: mm.roi.x, y: mm.roi.y, w: mm.roi.w, h: mm.roi.h },
    blobs: blobMeta(mm.rune.passed || []), cands: blobMeta(mm.rune.cands || []), color: S.rules.rune.color, tol: S.rules.rune.tol, match: S.rules.rune.match,
  });
  const blobMeta = (bs) => bs.map((b) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, area: b.area, cx: Math.round(b.cx * 100) / 100, cy: Math.round(b.cy * 100) / 100, p: b.prob == null ? undefined : Math.round(b.prob * 1000) / 1000, sh: b.sh ? Math.round(b.sh.m * 100) / 100 : undefined }));

  // 맵 이름 글자 (미니맵 바로 위의 흰 글씨 "지역 / 맵 이름") 모양.
  // 예전엔 미니맵 그림의 모양 값으로 맵 이동을 봤는데, 미니맵이 반투명이라 뒤의 게임 화면이 비쳐서
  // 같은 맵에서도 크게 흔들렸어요(실측: 64칸 중 10~27칸 바뀜 → 가만히 있다 움직이기만 해도 '맵 이동'으로 보고
  // 새로 생긴 룬 알림을 막았음). 맵 이름 글자는 같은 맵 0.10~0.16, 다른 맵 0.68~0.74 로 확실히 갈려요.
  // 위치는 1920×1080 기준으로 미니맵 영역 왼쪽 위에서 오른쪽 50, 위로 62 (높이 54).
  function titleMask(r) {
    if (!src.h) return null;
    const s = src.h / 1080;
    const x = Math.max(0, Math.round(r.x + 50 * s)), y = Math.max(0, Math.round(r.y - 62 * s));
    const w = Math.min(src.w - x, Math.round(r.w - 50 * s)), h = Math.min(r.y - y, Math.round(54 * s));
    if (w < 20 || h < 8) return null;
    let img;
    try { img = fctx.getImageData(x, y, w, h); } catch (e) { return null; }
    const d = img.data, m = new Uint8Array(w * h);
    let n = 0;
    for (let i = 0, j = 0; i < m.length; i++, j += 4) {
      const mx = Math.max(d[j], d[j + 1], d[j + 2]), mn = Math.min(d[j], d[j + 1], d[j + 2]);
      if (mn > 185 && mx - mn < 45) { m[i] = 1; n++; }
    }
    // 글자는 획이 가늘어서 위·아래·옆이 다 흰 '속이 찬' 점이 거의 없어요(실측 0%).
    // 창이 가리거나(이벤트 창 48%) 미니맵이 접혀서 하늘 구름이 보이면 뭉텅이라 속이 차요 → 글자 아님.
    let inner = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (m[i] && m[i - 1] && m[i + 1] && m[i - w] && m[i + w]) inner++;
    }
    return { m, n, w, h, solid: n ? inner / n : 0 };
  }
  function maskDiff(a, b) {
    if (!a || !b || a.m.length !== b.m.length) return 1;
    let x = 0, u = 0;
    for (let i = 0; i < a.m.length; i++) if (a.m[i] | b.m[i]) { u++; if (a.m[i] !== b.m[i]) x++; }
    return u ? x / u : 0;
  }

  // 맵 이름 글자가 0.5초 넘게 크게 달라지면 맵이 바뀐 걸로 봐요.
  // 10초 넘게 한 맵에 있다가 바뀐 때만 '맵 이동'으로 기록해요. 글자가 안 보이면(창이 가렸거나
  // 영역 밖) 판단을 안 해서 룬 알림이 막히지 않아요.
  function trackMap(now) {
    const m = mm.map, t = mm.title;
    if (!t || t.n < 30 || t.solid > 0.15) { m.pending = 0; return; } // 글자가 안 보이거나 글자가 아닌 것(창·구름)
    // 미니맵 영역이 바뀌면 맵 이름을 읽는 자리도 바뀌어요 → 맵 이동으로 치지 않고 새 자리를 기준으로만 다시 잡아요
    // (12-09 노트북: 영역이 왔다 갔다 할 때마다 '맵 이동'이 되면 룬 알림이 20초씩 조용해져요. 진짜 맵 이동은 영역보다 맵 이름이 먼저 바뀌어요)
    const rk = mm.roi ? `${mm.roi.x},${mm.roi.y},${mm.roi.w},${mm.roi.h}` : '';
    if (m.title && m.roiKey !== rk) { m.title = t; m.roiKey = rk; m.pending = 0; return; }
    m.roiKey = rk;
    if (!m.title) { m.title = t; m.stableSince = now; m.pending = 0; return; } // 알리미를 켠 순간의 맵은 '방금 들어옴'이 아니에요
    if (maskDiff(t, m.title) <= 0.4) { m.pending = 0; return; }
    if (++m.pending < 2) return;
    if (now - m.stableSince >= 10000) { m.leftAt = now; log('맵이 바뀌었어요 (맵 이름 글자가 달라짐)'); truthMapChanged(now); }
    m.title = t; m.stableSince = now; m.pending = 0;
  }

  // PC 방송에서 이미 알린 룬 기억 (44차, 사용자 12-19 "룬 한번 감지되고 나서 계속 울려"): 캐릭터·데미지 숫자에 가려 2초 넘게 안 보였다가
  // 다시 보이면 예전엔 새 룬으로 보고 또 '룬이 생겼어요'를 울렸어요 → 같은 맵·같은 자리면 이어진 룬으로 보고 '안 먹으면 다시 알림' 간격만 지켜요.
  // 3분 넘게 안 보였으면 새 룬으로 봐요 (먹은 뒤 같은 자리에 새로 생긴 룬은 놓치지 않게)
  const RUNE_SAME_MS = 180000;
  function runeSee(b, roi, now) {
    const rs = mm.rune, [x, y] = runePos(b, roi);
    rs.mem = (rs.mem || []).filter((m) => now - m.last <= RUNE_SAME_MS);
    const sig = mapNow.cur; // 맵 이름도 같아야 같은 룬 (다른 맵의 같은 자리는 새 룬)
    let m = rs.mem.find((q) => Math.abs(q.x - x) < 8 && Math.abs(q.y - y) < 8 && (!q.sig || !sig || q.sig === sig || sigDiff(q.sig, sig) <= 0.45));
    if (!m) { m = { x, y, sig, at: now, last: now, alertAt: 0, quiet: false }; rs.mem.push(m); }
    m.last = now; m.sig = m.sig || sig;
    return m;
  }

  function decideRune(passed, ctx) {
    const rr = S.rules.rune, rs = mm.rune;
    const mems = mmStream() && ctx.roi ? passed.map((b) => runeSee(b, ctx.roi, Date.now())) : [];
    const told = () => { for (const m of mems) { m.alertAt = Date.now(); m.quiet = rs.quiet; } };
    rs.passed = passed;
    if (passed.length) { rs.hits++; rs.miss = 0; } else { rs.miss++; rs.hits = 0; }
    // PC 방송만: 같은 자리에서 최근 10초 안에 confirm 번 보이면 연속이 아니어도 확정해요.
    // 사냥 중 미니맵 뒤로 데미지 숫자가 비치면 방송 화질에선 룬이 탁한 분홍회색(167,138,165)으로 뭉개져 안 잡히고
    // (12-11 시험: 노트북 숫자 배경 룬 사진을 방송 화질로 → 후보 0), 숫자 사이로 잠깐씩만 보여서 연속 3번(0.75초)을 못 채워요
    if (mmStream()) {
      const now = Date.now();
      rs.seen = (rs.seen || []).filter((p) => now - p.t < 10000);
      for (const b of passed) rs.seen.push({ t: now, x: b.cx, y: b.cy });
      if (passed.length && !rs.active) {
        const b = passed[0];
        const n = rs.seen.filter((p) => Math.abs(p.x - b.cx) < 8 && Math.abs(p.y - b.cy) < 8).length;
        if (n > rs.hits) rs.hits = n;
      }
      // 룬이 '있음'인 동안 아직 안 알린 자리에 룬이 보이면(맵을 바로 옮겼거나, 앞의 것이 헛알림) 새 룬으로 알려요. 예전엔 앞 룬이
      // 2초 동안 안 보이기 전까지 새 룬이 조용했어요 (44차 시험: 헛알림 중에 뜬 진짜 룬이 안 울림)
      if (rs.active) {
        const i = mems.findIndex((m) => !m.alertAt);
        if (i >= 0 && rs.seen.filter((p) => Math.abs(p.x - passed[i].cx) < 8 && Math.abs(p.y - passed[i].cy) < 8).length >= rr.confirm) { rs.active = false; rs.hits = Math.max(rs.hits, rr.confirm); }
      }
    }
    const arrive = (Number(rr.arriveSec) || 0) * 1000, arrived = arrive > 0 && mm.map.leftAt && Date.now() - mm.map.leftAt < arrive;
    if (rs.hits >= rr.confirm && !rs.active && mems.length && mems.every((m) => m.alertAt)) {
      rs.active = true; rs.quiet = mems[0].quiet || !!arrived; rs.lastAlert = Math.max(...mems.map((m) => m.alertAt));
      if (!mems[0].back) { mems[0].back = true; log('가려졌던 룬이 다시 보여요 (이미 알린 룬)'); }
    } else if (rs.hits >= rr.confirm && !rs.active) {
      // 맵에 들어온 직후(arriveSec) 보인 룬도 처음 한 번은 꼭 알려요 (사용자 12-11: "처음 한번은 울려야지 처음 들어와서 본 룬인데
      // 이미 있던룬인지 니가 어떻게 아는데?" — 예전엔 조용히 '있음'만 표시해서, 맵 이동을 잘못 본 사냥 중 룬이 빨갛게만 뜨고 안 울렸어요).
      // 그 룬은 예전처럼 60초 다시 알림만 안 해요(quiet)
      rs.active = true;
      rs.quiet = !!arrived;
      const snapBlobs = passed.map((b) => ({ ...b }));
      const snapCands = blobMeta(rs.cands);
      const sample = () => saveSample('minimap', 'rune_detected', minimapBlob(ctx.img), { mapHash: ctx.hash, roi: ctx.roi, blobs: blobMeta(snapBlobs), cands: snapCands, color: rr.color, tol: rr.tol, match: rr.match });
      // 재알림 대기(30초) 때문에 못 울렸으면 '알림'으로 안 쳐서, 대기가 끝나면 울려요 (PC)
      if (fireAlert('rune', 'rune', '룬이 생겼어요', { feedback: 'rune', sample, mmImg: ctx.img, blobs: snapBlobs, hash: ctx.hash, roi: ctx.roi })) told();
      rs.lastAlert = Date.now();
    } else if (rs.active && !rs.quiet && passed.length && rr.repeatSec > 0 && Date.now() - (rs.lastAlert || 0) >= Math.max(10, rr.repeatSec) * 1000) {
      // 예전 알리미처럼: 룬을 안 먹고 있으면 다시 알려요
      rs.lastAlert = Date.now(); told();
      const snapBlobs = passed.map((b) => ({ ...b }));
      fireAlert('rune', 'rune-again', '룬을 아직 안 먹었어요', { force: true, feedback: 'rune', mmImg: ctx.img, blobs: snapBlobs, hash: ctx.hash, roi: ctx.roi });
    }
    if (rs.active && rs.miss >= rr.clear) { rs.active = false; rs.quiet = false; log('룬이 사라졌어요'); }
    const probs = passed.length && passed[0].prob != null ? ` · 모델 ${Math.max(...passed.map((b) => b.prob)).toFixed(2)}` : '';
    const shs = rs.cands.filter((b) => b.sh).map((b) => b.sh.m);
    $('runeStat').textContent = `후보 ${rs.cands.length} · 통과 ${passed.length}${probs}${shs.length ? ` · 모양 ${Math.max(...shs).toFixed(2)}` : ''}`;
  }

  // ── 룬 저주 문구 (사용자 12-09: "룬 저주 뜨는거 ... 그거 뜰땐 무조건 바로 알려주는식으로", 일퀘 쿨타임은 똑같이) ──
  // 룬을 늦게 풀면 화면 위쪽 가운데에 보라 테두리 상자가 떠요:
  //   "룬을 해방하여 엘리트 보스의 저주를 풀어야 합니다!!" / "저주 N단계 : 경험치 획득, 드롭률 ..% 감소 효과 적용 중"
  // 실기 사진 1장(PC 방송 12-08 20:29)에서 잰 모양 (1080 높이 기준): 위·아래 보라 가로줄(가로 약 570, 사이 약 64),
  // 오른쪽 보라 세로줄, 속은 어둡고 글자 2줄, 왼쪽 끝 아이콘의 보라 불꽃이 상자 위로 약 50 솟아 있어요. 자리 y 0.19~0.25, 가운데.
  // 이 다섯 가지가 다 맞아야 저주로 봐요 (보라 데미지 숫자·보라 미션 창·알리미 보라 버튼은 줄 길이·모양이 달라 걸러져요).
  // 미니맵 영역이 없어도 돌아요. 맵 이동 직후(룬 'arriveSec')에 뜬 저주는 룬과 똑같이 조용히 둬요.
  const CURSE = { EVERY: 1000, X0: 0.18, X1: 0.82, Y0: 0.06, Y1: 0.45, MINW: 320, MINH: 46, MAXH: 92, CONFIRM: 2, CLEAR: 5 };
  const curse = { last: 0, hits: 0, miss: 0, active: false, quiet: false, lastAlert: 0, box: null, why: '' };
  const curseC = document.createElement('canvas');
  const isCursePurple = (R, G, B) => B >= 70 && B - G >= 25 && R >= G && B >= R + 10;
  // 화면 위쪽 가운데 띠를 1080 높이 기준 크기로 맞춰 읽어요 (PC 방송처럼 크면 줄이고, 작으면 키워요)
  function curseBand(cv, W, H) {
    const k = H / 1080;
    const sx = Math.round(W * CURSE.X0), sy = Math.round(H * CURSE.Y0);
    const sw = Math.round(W * (CURSE.X1 - CURSE.X0)), sh = Math.round(H * (CURSE.Y1 - CURSE.Y0));
    const w = Math.max(8, Math.round(sw / k)), h = Math.max(8, Math.round(sh / k));
    if (curseC.width !== w || curseC.height !== h) { curseC.width = w; curseC.height = h; }
    const x = curseC.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(cv, sx, sy, sw, sh, 0, 0, w, h);
    return { img: x.getImageData(0, 0, w, h), sx, sy, k };
  }
  function findCurse(img) {
    const w = img.width, h = img.height, d = img.data, n = w * h;
    const P = new Uint8Array(n), Dk = new Uint8Array(n), Br = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const R = d[j], G = d[j + 1], B = d[j + 2];
      if (isCursePurple(R, G, B)) P[i] = 1;
      if (Math.max(R, G, B) < 90) Dk[i] = 1;
      if (R + G + B >= 330) Br[i] = 1;
    }
    // ① 줄마다 가장 긴 보라 가로줄 (4칸까지 끊겨도 이어서 봐요)
    const rows = new Array(h).fill(null);
    for (let y = 0; y < h; y++) {
      let best = null, s = -1, last = -99;
      for (let x = 0, i = y * w; x < w; x++, i++) {
        if (!P[i]) continue;
        if (x - last > 5) s = x;
        last = x;
        if (!best || x - s > best.x1 - best.x0) best = { x0: s, x1: x };
      }
      if (best && best.x1 - best.x0 + 1 >= CURSE.MINW) rows[y] = best;
    }
    // ② 붙어 있는 줄들을 한 가로선으로 묶어요 (가장 긴 줄의 양 끝을 써요). 12줄 넘게 두꺼우면 선이 아니라 보라 덩어리라 빼요
    const lines = [];
    for (let y = 0; y < h; y++) {
      const r = rows[y];
      if (!r) continue;
      const L = lines[lines.length - 1];
      if (L && L.y1 === y - 1 && Math.min(L.x1, r.x1) - Math.max(L.x0, r.x0) > CURSE.MINW * 0.6) {
        L.y1 = y;
        if (r.x1 - r.x0 > L.x1 - L.x0) { L.x0 = r.x0; L.x1 = r.x1; }
      } else lines.push({ y0: y, y1: y, x0: r.x0, x1: r.x1 });
    }
    const thin = lines.filter((L) => L.y1 - L.y0 + 1 <= 12);
    const frac = (M, x0, y0, x1, y1) => {
      x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(w - 1, Math.round(x1)); y1 = Math.min(h - 1, Math.round(y1));
      if (x1 < x0 || y1 < y0) return 0;
      let c = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0, i = y * w + x0; x <= x1; x++, i++) c += M[i];
      return c / ((x1 - x0 + 1) * (y1 - y0 + 1));
    };
    let why = thin.length ? '' : '긴 보라 가로줄 없음';
    for (let a = 0; a < thin.length; a++) {
      for (let b = a + 1; b < thin.length; b++) {
        const A = thin[a], B = thin[b];
        const gap = (B.y0 + B.y1) / 2 - (A.y0 + A.y1) / 2;
        if (gap < CURSE.MINH || gap > CURSE.MAXH) continue;
        const ox0 = Math.max(A.x0, B.x0), ox1 = Math.min(A.x1, B.x1), ol = ox1 - ox0 + 1;
        if (ol < CURSE.MINW || ol < 0.8 * Math.min(A.x1 - A.x0 + 1, B.x1 - B.x0 + 1)) { why = '위·아래 줄 길이가 안 맞음'; continue; }
        // ③ 오른쪽 끝 보라 세로줄
        let rb = 0;
        for (let x = ox1 - 10; x <= ox1 + 10; x++) rb = Math.max(rb, frac(P, x, A.y1 + 2, x, B.y0 - 2));
        if (rb < 0.6) { why = `오른쪽 세로줄 약함 ${rb.toFixed(2)}`; continue; }
        // ④ 속: 어둡고 글자 2줄 (왼쪽 아이콘 부분은 빼고 봐요)
        const ix0 = ox0 + 0.2 * ol, ix1 = ox1 - 0.03 * ol, iy0 = A.y1 + 2, iy1 = B.y0 - 2;
        const dk = frac(Dk, ix0, iy0, ix1, iy1), br = frac(Br, ix0, iy0, ix1, iy1), pu = frac(P, ix0, iy0, ix1, iy1);
        if (dk < 0.3 || br < 0.01 || br > 0.4 || pu > 0.5) { why = `속 모양 다름 (어두움 ${dk.toFixed(2)} 밝음 ${br.toFixed(2)} 보라 ${pu.toFixed(2)})`; continue; }
        const mid = (iy0 + iy1) / 2;
        let up = 0, dn = 0;
        for (let y = Math.round(iy0); y <= Math.round(iy1); y++) if (frac(Br, ix0, y, ix1, y) >= 0.02) { if (y < mid) up++; else dn++; }
        if (up < 3 || dn < 3) { why = `글자 2줄 아님 (${up}/${dn})`; continue; }
        // ⑤ 왼쪽 끝 위로 솟은 보라 불꽃 (저주 아이콘)
        const ic = frac(P, ox0 - 40, A.y0 - 45, ox0 + 140, A.y0 - 3);
        if (ic < 0.08) { why = `왼쪽 위 보라 불꽃 없음 ${ic.toFixed(2)}`; continue; }
        return { x0: ox0, x1: ox1, y0: A.y0, y1: B.y1, rb, dk, br, ic };
      }
    }
    if (!why && thin.length) why = '위·아래 줄 짝 없음';
    return { none: true, why };
  }
  // 지금 화면(또는 시험용 그림)에서 찾기 → 찾으면 화면 좌표 상자, 못 찾으면 null
  function detectCurse(cv, W, H) {
    const band = curseBand(cv, W, H);
    const r = findCurse(band.img);
    curse.why = r.none ? r.why : '';
    if (r.none) return null;
    return { x: band.sx + r.x0 * band.k, y: band.sy + r.y0 * band.k, w: (r.x1 - r.x0 + 1) * band.k, h: (r.y1 - r.y0 + 1) * band.k, m: r };
  }
  window.__maCurse = (el) => { // 시험용: 그림 하나에서 찾기
    const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height;
    c.getContext('2d').drawImage(el, 0, 0);
    const b = detectCurse(c, c.width, c.height);
    return { found: !!b, box: b, why: curse.why };
  };
  window.__maTestMapMoved = () => { mm.map.leftAt = Date.now(); return true; }; // 시험용: '방금 맵 이동'으로 두기
  function checkCurse(now) {
    const rr = S.rules.rune;
    let b = null;
    try { b = detectCurse(fc, src.w, src.h); } catch (e) { return; }
    if (b) { curse.hits++; curse.miss = 0; curse.box = b; } else { curse.miss++; curse.hits = 0; }
    const arrive = (Number(rr.arriveSec) || 0) * 1000;
    if (curse.hits >= CURSE.CONFIRM && !curse.active) {
      curse.active = true;
      curse.lastAlert = now;
      if (arrive > 0 && mm.map.leftAt && now - mm.map.leftAt < arrive) {
        // 일퀘처럼 맵을 옮긴 직후에 뜬 저주: 룬과 똑같이 조용히 두고, 문구가 사라졌다 다시 뜨면 그때 알려요
        curse.quiet = true;
        log('맵에 들어올 때 뜬 룬 저주라 알리지 않았어요');
      } else {
        curse.quiet = false;
        const box = { x: b.x, y: b.y, w: b.w, h: b.h };
        // 다음에 확인할 수 있게 알림 때 화면을 이 컴퓨터(브라우저 저장소)에만 남겨요 (모으는 곳으로 안 보내요)
        const sample = () => saveSample('frame', 'rune_curse', frameBlob(), { box, m: b.m, w: src.w, h: src.h });
        fireAlert('rune', 'rune-curse', '룬 저주가 걸렸어요 — 룬을 풀어 주세요', { force: true, speak: '룬 저주가 걸렸어요', sample, boxes: [box] });
      }
    } else if (curse.active && !curse.quiet && b && rr.repeatSec > 0 && now - curse.lastAlert >= Math.max(10, rr.repeatSec) * 1000) {
      curse.lastAlert = now;
      fireAlert('rune', 'rune-curse-again', '룬 저주가 아직 걸려 있어요', { force: true, speak: '룬 저주가 아직 걸려 있어요' });
    }
    if (curse.active && curse.miss >= CURSE.CLEAR) { curse.active = false; curse.quiet = false; log('룬 저주 문구가 사라졌어요'); }
    const st = $('curseStat');
    if (st) st.textContent = b ? `보임${curse.quiet ? ' (맵 이동 직후라 조용히)' : ''}` : curse.active ? '잠깐 안 보임' : '없음';
  }

  // ── 클릭형 거탐 글씨 (12-10, 사용자 "지금 고쳐") ──
  // 12-07 21:48 노트북에서 실제로 만난 클릭형 거탐("거짓말 탐지기가 발동되었습니다 / 입력을 위해 먼저 2번 클릭하세요")을
  // 거탐 AI 가 0.37(노트북)·0.39(PC)로 봐서 기준 0.45 아래로 놓쳤어요. 이 거탐은 금색 큰 글씨 4줄이 10~30도 기울어 떠요.
  // 그래서 화면을 540 높이로 줄여 금색 글씨 덩어리를 찾고, 글자 줄이 기울어(9~36도) 4줄 이상 또렷이 떨어져 있으면 거탐으로 봐요.
  // 데미지 숫자·퀘스트 글씨는 수평이라 걸러져요. 같은 자리에서 2번 연속(1초 간격) 보여야 알려요 (거탐 글씨는 15초 그대로 있어요).
  // 시험(12-10): 클릭형 거탐 사진 노트북 6/11·PC 방송 화질 5/11 (못 잡은 것 중 3장은 AI 가 잡음),
  // 거탐 없는 실제 화면 130장(노트북 사냥·인벤 오알림·PC 오알림 화면)은 노트북·PC 둘 다 0장.
  const CLICK = { EVERY: 1000, H: 540, CELL: 12, CONFIRM: 2, CLEAR: 3 };
  const clk = { last: 0, hits: 0, miss: 0, box: null, active: false, graceLogged: false };
  const clkC = document.createElement('canvas');
  const isClickGold = (R, G, B) => R >= 170 && G >= 0.45 * R && G <= R + 10 && B <= 0.65 * G && R - B >= 75;
  // 점들(x,y 번갈아)의 글자 줄 모양: 가장 또렷한 기울기 a, 수평 대비 또렷함 r, 줄 봉우리 수 pk, 깊은 골 수 deep, 줄 간격 고름 gcv
  function clickLines(P) {
    const n = P.length / 2;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let k = 0; k < P.length; k += 2) { const x = P[k], y = P[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, R = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2) + 2;
    let best = null, s0 = 0;
    for (let a = -45; a <= 45; a += 3) {
      const r = a * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r);
      const H = new Float32Array(2 * R + 1);
      for (let k = 0; k < P.length; k += 2) H[Math.round(-(P[k] - mx) * sn + (P[k + 1] - my) * cs) + R]++;
      let ss = 0; for (const v of H) ss += v * v;
      const S = ss / n;
      if (a === 0) s0 = S;
      if (!best || S > best.S) best = { a, S, H };
    }
    const H = best.H, L = H.length, sm = new Float32Array(L);
    for (let t = 0; t < L; t++) { let v = 0, c = 0; for (let u = t - 2; u <= t + 2; u++) if (u >= 0 && u < L) { v += H[u]; c++; } sm[t] = v / c; }
    let mxv = 0; for (const v of sm) if (v > mxv) mxv = v;
    const pk = [];
    for (let t = 1; t < L - 1; t++) if (sm[t] >= 0.35 * mxv && sm[t] >= sm[t - 1] && sm[t] > sm[t + 1]) {
      if (pk.length && t - pk[pk.length - 1] < 5) { if (sm[t] > sm[pk[pk.length - 1]]) pk[pk.length - 1] = t; } else pk.push(t);
    }
    let deep = 0;
    for (let i = 1; i < pk.length; i++) { let lo = 1e9; for (let t = pk[i - 1]; t <= pk[i]; t++) lo = Math.min(lo, sm[t]); if (lo <= 0.45 * Math.min(sm[pk[i - 1]], sm[pk[i]])) deep++; }
    const gaps = []; for (let i = 1; i < pk.length; i++) gaps.push(pk[i] - pk[i - 1]);
    const gm = gaps.length ? gaps.reduce((p, v) => p + v, 0) / gaps.length : 0;
    const gcv = gaps.length > 1 ? Math.sqrt(gaps.reduce((p, v) => p + (v - gm) ** 2, 0) / gaps.length) / gm : 9;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n, a: best.a, r: +(best.S / (s0 || 1)).toFixed(2), pk: pk.length, deep, gcv: +gcv.toFixed(2) };
  }
  // 고른 기준 (540 높이): 기운 글자 줄 4줄 이상이 또렷이 떨어져 있고, 덩어리가 네모에 가까움
  function clickOk(g) {
    const ab = Math.abs(g.a), ar = g.w / g.h;
    return ab >= 9 && ab <= 36 && g.r >= 1.55 && g.deep >= 3 && g.pk >= 4 && g.w >= 90 && g.h >= 90 && ar >= 0.55 && ar <= 1.8 && g.n >= 300 && g.gcv <= 0.7;
  }
  function findClickLie(img) {
    const w = img.width, h = img.height, d = img.data, C = CLICK.CELL;
    const gw = Math.ceil(w / C), gh = Math.ceil(h / C), cnt = new Uint16Array(gw * gh), M = new Uint8Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const j = i * 4;
      if (isClickGold(d[j], d[j + 1], d[j + 2])) { M[i] = 1; cnt[((y / C) | 0) * gw + ((x / C) | 0)]++; }
    }
    const seen = new Uint8Array(gw * gh), out = [];
    for (let s = 0; s < cnt.length; s++) {
      if (cnt[s] < 3 || seen[s]) continue;
      const q = [s]; seen[s] = 1; const cells = [];
      while (q.length) {
        const c = q.pop(); cells.push(c);
        const cx = c % gw, cy = (c / gw) | 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const nn = ny * gw + nx;
          if (cnt[nn] >= 3 && !seen[nn]) { seen[nn] = 1; q.push(nn); }
        }
      }
      const P = [];
      for (const c of cells) {
        const cx = (c % gw) * C, cy = ((c / gw) | 0) * C;
        for (let y = cy; y < Math.min(h, cy + C); y++) for (let x = cx; x < Math.min(w, cx + C); x++) if (M[y * w + x]) P.push(x, y);
      }
      if (P.length / 2 < 150) continue;
      const g = clickLines(P);
      if (g.w < 40 || g.h < 30) continue;
      if (clickOk(g)) out.push(g);
      // 다른 금색 것(퀘스트 글씨·노란 숫자)과 붙어 큰 덩어리가 되면, 그 안을 200칸 창으로 나눠 다시 봐요
      if (g.w > 240 || g.h > 240) {
        const WS = 200, ST = 40;
        for (let wy = g.y; wy <= Math.max(g.y, g.y + g.h - WS); wy += ST) for (let wx = g.x; wx <= Math.max(g.x, g.x + g.w - WS); wx += ST) {
          const Q = [];
          for (let k = 0; k < P.length; k += 2) if (P[k] >= wx && P[k] < wx + WS && P[k + 1] >= wy && P[k + 1] < wy + WS) Q.push(P[k], P[k + 1]);
          if (Q.length / 2 < 300) continue;
          const sg = clickLines(Q);
          if (clickOk(sg)) out.push(sg);
        }
      }
    }
    out.sort((p, q) => q.n - p.n);
    return out[0] || null;
  }
  // 지금 화면(또는 시험용 그림)에서 찾기 → 찾으면 화면 좌표 상자, 못 찾으면 null
  function detectClickLie(cv, W, H) {
    const k = H / CLICK.H, w = Math.max(8, Math.round(W / k));
    if (clkC.width !== w || clkC.height !== CLICK.H) { clkC.width = w; clkC.height = CLICK.H; }
    const x = clkC.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(cv, 0, 0, W, H, 0, 0, w, CLICK.H);
    const g = findClickLie(x.getImageData(0, 0, w, CLICK.H));
    return g ? { x: g.x * k, y: g.y * k, w: g.w * k, h: g.h * k, g } : null;
  }
  window.__maClickLie = (el) => { // 시험용: 그림 하나에서 찾기
    const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height;
    c.getContext('2d').drawImage(el, 0, 0);
    const b = detectClickLie(c, c.width, c.height);
    return { found: !!b, box: b };
  };
  function checkClickLie(now) {
    let b = null;
    try { b = detectClickLie(fc, src.w, src.h); } catch (e) { return; }
    // 오알림으로 기록한 자리, 알리미 자기 창 안이면 빼요 (AI 거탐과 같은 규칙)
    if (b && lieIgnore.some((g) => nIou(g, { x: b.x / src.w, y: b.y / src.h, w: b.w / src.w, h: b.h / src.h }) >= 0.5)) b = null;
    const sr = b && selfRectInFrame();
    if (sr) { const cx = b.x + b.w / 2, cy = b.y + b.h / 2; if (cx >= sr.x && cx <= sr.x + sr.w && cy >= sr.y && cy <= sr.y + sr.h) b = null; }
    // 같은 자리(가운데끼리 거리가 상자 크기의 절반 안)에서 이어 보여야 쳐요
    const same = b && clk.box && Math.hypot(b.x + b.w / 2 - clk.box.x - clk.box.w / 2, b.y + b.h / 2 - clk.box.y - clk.box.h / 2) <= 0.5 * Math.max(b.w, b.h);
    if (b) { clk.hits = same ? clk.hits + 1 : 1; clk.miss = 0; clk.box = b; } else { clk.hits = 0; clk.miss++; }
    if (clk.active && clk.miss >= CLICK.CLEAR) { clk.active = false; clk.box = null; log('클릭형 거탐 글씨가 사라졌어요'); }
    if (clk.hits < CLICK.CONFIRM || clk.active || src.mode === 'none') return;
    const inGrace = src.mode === 'share' && src.startedAt && Date.now() - src.startedAt < LIE_GRACE_MS;
    if (inGrace) { if (!clk.graceLogged) { clk.graceLogged = true; log('화면 공유를 막 시작해서 거탐 알림은 잠깐 쉬어요 (클릭형 글씨)'); } return; }
    clk.active = true;
    if (yolo.active) return; // AI 가 이미 알렸어요
    yolo.active = true; yolo.low = 0; // AI 쪽이 같은 거탐을 또 알리지 않게 (AI 점수가 낮게 3번 나오면 AI 쪽은 저절로 풀려요)
    const boxes = [{ x: b.x, y: b.y, w: b.w, h: b.h, score: 0, m: 'click' }];
    const sample = () => saveSample('frame', 'lie_detected', frameBlob(), { best: 0, boxes, w: src.w, h: src.h, click: b.g });
    if (fireAlert('lie', 'lie', '거짓말 탐지기가 떴어요! (클릭형 글씨)', { feedback: 'lie', sample, boxes, fw: src.w, fh: src.h })) saveShotFile('lie', boxes);
  }

  // ── 우리 룬 모델 (작은 CNN, models/rune_cnn.onnx) ──
  const runeCnn = { worker: null, ready: false, busy: false, seq: 0, pending: null, size: 24, info: null };
  async function initRuneCnn() {
    const st = $('runeCnnState');
    if (location.protocol === 'file:') { st.textContent = 'start.bat으로 열어야 써요'; return; }
    let info = null;
    if ((await modelList())['rune_cnn.onnx']) {
      try {
        const r = await fetch('models/rune_cnn.json', { cache: 'no-store' });
        if (r.ok) info = await r.json();
      } catch (e) { info = null; }
    }
    if (!info) { st.textContent = '없음 (학습 데이터를 모아 학습시키면 생겨요)'; return; }
    runeCnn.info = info;
    runeCnn.size = info.size || 24;
    st.textContent = '불러오는 중…';
    try { runeCnn.worker = new Worker('js/rune-worker.js'); } catch (e) { st.textContent = `오류: ${e && e.message}`; return; }
    runeCnn.worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') {
        runeCnn.ready = true;
        st.textContent = `준비됨 (${info.trained || '날짜 모름'} · 샘플 ${info.samples ?? '?'}개)`;
        log('우리 룬 모델 준비', 'ok');
      } else if (m.type === 'error') {
        st.textContent = `오류: ${m.msg}`;
      } else if (m.type === 'result') {
        runeCnn.busy = false;
        const p = runeCnn.pending;
        if (!p || p.seq !== m.seq || src.mode === 'none' || !S.rules.rune.enabled) return;
        if (m.err) { decideRune(p.blobs, p.ctx); return; }
        p.blobs.forEach((b, i) => { b.prob = m.probs[i]; });
        decideRune(p.blobs.filter((b) => b.prob >= S.rules.rune.cnnThr), p.ctx);
      }
    };
    runeCnn.worker.onerror = () => { runeCnn.busy = false; };
    runeCnn.worker.postMessage({ type: 'init', model: '../models/rune_cnn.onnx' });
  }
  // 덩어리 중심을 가운데 둔 size×size 조각 (밖은 0). 학습 도구(tools/train_rune.py)와 똑같이 잘라야 해요.
  function runePatches(img, blobs, size) {
    const half = size >> 1, n = size * size, out = new Float32Array(blobs.length * 3 * n);
    const { width: w, height: h, data: d } = img;
    blobs.forEach((b, k) => {
      const ox = Math.floor(b.cx + 0.5) - half, oy = Math.floor(b.cy + 0.5) - half;
      const base = k * 3 * n;
      for (let y = 0; y < size; y++) {
        const yy = oy + y;
        if (yy < 0 || yy >= h) continue;
        for (let x = 0; x < size; x++) {
          const xx = ox + x;
          if (xx < 0 || xx >= w) continue;
          const j = (yy * w + xx) * 4, i = y * size + x;
          out[base + i] = d[j] / 255; out[base + n + i] = d[j + 1] / 255; out[base + 2 * n + i] = d[j + 2] / 255;
        }
      }
    });
    return out;
  }
  function runRuneCnn(blobs, ctx) {
    const data = runePatches(ctx.img, blobs, runeCnn.size);
    runeCnn.busy = true;
    runeCnn.busyAt = Date.now();
    runeCnn.seq++;
    runeCnn.pending = { seq: runeCnn.seq, blobs, ctx, at: Date.now() };
    runeCnn.worker.postMessage({ type: 'run', seq: runeCnn.seq, n: blobs.length, size: runeCnn.size, data: data.buffer }, [data.buffer]);
  }

  // ── 미니맵 자동 찾기 (사용자 12-08 "미니맵 위치를 자꾸 잘못 잡아") ──
  // 메이플 미니맵은 맵마다 크기가 달라서, 한 맵에서 잡은 영역이 다른 맵에선 어긋나요(그러면 룬을 못 봐요).
  // 미니맵 그림 둘레의 흰 테두리(위·아래 가로줄 + 좌·우 세로줄)를 화면 왼쪽 위에서 찾아요.
  // 실측(탈라하트 1920×1080): 위 96~97줄, 아래 220~221줄, x 12~274, 세 색 모두 170 이상·차이 45 이하
  const MMF = { EVERY: 3000, LO: 170, SPREAD: 45 };
  const mmf = { last: 0, cand: null, found: null };
  // 순수 함수: img = 화면 왼쪽 위 부분 ImageData, fh = 전체 화면 높이. 미니맵 영역(테두리 안쪽) 또는 null
  function findMinimapIn(img, fh) {
    const W = img.width, H = img.height, d = img.data, s = fh / 1080;
    // 2 = 흰색(세 색 170 이상·차이 45 이하), 1 = 흐린 흰색(130 이상·차이 60 이하). 가로줄은 2 로 찾고, 세로줄 확인은 1 까지 봐요
    // (방송·작은 화면에선 화면 끝 세로줄이 압축으로 어두워져요: 800×450 실측 왼쪽 145, 오른쪽 205)
    const white = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < white.length; i++, j += 4) {
      const r = d[j], g = d[j + 1], b = d[j + 2];
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b), mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (mn >= MMF.LO && mx - mn <= MMF.SPREAD) white[i] = 2; else if (mn >= 130 && mx - mn <= 60) white[i] = 1;
    }
    const minLen = Math.max(40, Math.round(60 * s)), rows = [];
    for (let y = 0; y < H; y++) {
      let best = 0, bx = 0, run = 0;
      const o = y * W;
      for (let x = 0; x < W; x++) { if (white[o + x] === 2) { if (++run > best) { best = run; bx = x - run + 1; } } else run = 0; }
      if (best >= minLen) rows.push({ y, x0: bx, x1: bx + best - 1 });
    }
    if (rows.length > 300) return null; // 흰 화면·흰 창이 크게 덮고 있음
    const tol = Math.max(3, Math.round(4 * s));
    const colFrac = (x, y0, y1) => { if (x < 0 || x >= W) return 0; let n = 0; for (let y = y0; y <= y1; y++) if (white[y * W + x]) n++; return n / Math.max(1, y1 - y0 + 1); };
    const colBest = (xc, y0, y1) => { let bf = 0, bxx = xc; for (let x = xc - tol * 2; x <= xc + tol * 2; x++) { const f = colFrac(x, y0, y1); if (f > bf) { bf = f; bxx = x; } } return { f: bf, x: bxx }; };
    let best = null;
    for (let a = 0; a < rows.length; a++) for (let b = a + 1; b < rows.length; b++) {
      const A = rows[a], B = rows[b], hgt = B.y - A.y;
      if (hgt < 30 * s || hgt > 520 * s) continue;
      if (Math.abs(A.x0 - B.x0) > tol || Math.abs(A.x1 - B.x1) > tol) continue;
      // 미니맵은 화면 왼쪽 끝 위쪽에 붙어 있어요 (실측 왼쪽 12px, 위 41~97px). 가운데 창 안의 흰 칸(몬스터 컬렉션)·창 제목줄은 빼요
      if (Math.min(A.x0, B.x0) > 60 * s || A.y > 260 * s) continue;
      const L = colBest(Math.min(A.x0, B.x0), A.y + 2, B.y - 2), R = colBest(Math.max(A.x1, B.x1), A.y + 2, B.y - 2);
      if (L.f < 0.75 || R.f < 0.75 || R.x - L.x < 80 * s) continue;
      const area = (R.x - L.x) * hgt;
      if (best && area <= best.area) continue;
      // 테두리 안이 흰색투성이면(흰 창·문서) 미니맵이 아니에요
      let wn = 0, wt = 0;
      for (let y = A.y + 4; y < B.y - 4; y += 3) for (let x = L.x + 4; x < R.x - 4; x += 3) { wt++; if (white[y * W + x] === 2) wn++; }
      if (wt && wn / wt > 0.3) continue;
      best = { x0: L.x, x1: R.x, y0: A.y, y1: B.y, area };
    }
    if (!best) return null;
    const pad = Math.max(2, Math.round(3 * s));
    return { x: best.x0 + 1, y: best.y0 + pad, w: best.x1 - best.x0 - 1, h: best.y1 - best.y0 - pad * 2 };
  }
  // 미니맵 영역(테두리 안쪽) r 의 흰 테두리 네 변이 지금 화면에 그대로 있는지 (findMinimapIn 과 같은 흰색 기준, 각 변 75% 이상)
  function mmBorderOk(img, r, fh) {
    const W = img.width, H = img.height, d = img.data, s = fh / 1080, pad = Math.max(2, Math.round(3 * s));
    const x0 = r.x - 1, x1 = r.x + r.w, y0 = r.y - pad, y1 = r.y + r.h + pad; // findMinimapIn 끝줄의 거꾸로
    if (x0 < 0 || y0 < 0 || x1 >= W || y1 >= H) return false;
    const wh = (x, y) => {
      const j = (y * W + x) * 4, R = d[j], G = d[j + 1], B = d[j + 2];
      const mn = Math.min(R, G, B), mx = Math.max(R, G, B);
      return mn >= 130 && mx - mn <= 60;
    };
    // 가로줄은 위·아래 ±2줄 중 가장 흰 줄, 세로줄은 좌·우 ±2칸 중 가장 흰 칸 (반올림·둥근 모서리 여유)
    const row = (yc) => { let b = 0; for (let y = yc - 2; y <= yc + 2; y++) { if (y < 0 || y >= H) continue; let n = 0; for (let x = x0 + 6; x <= x1 - 6; x++) if (wh(x, y)) n++; b = Math.max(b, n / Math.max(1, x1 - x0 - 11)); } return b; };
    const col = (xc) => { let b = 0; for (let x = xc - 2; x <= xc + 2; x++) { if (x < 0 || x >= W) continue; let n = 0; for (let y = y0 + 6; y <= y1 - 6; y++) if (wh(x, y)) n++; b = Math.max(b, n / Math.max(1, y1 - y0 - 11)); } return b; };
    return row(y0) >= 0.75 && row(y1) >= 0.75 && col(x0) >= 0.75 && col(x1) >= 0.75;
  }
  window.__maMmBorderOk = (el, r) => { // 시험용
    const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height;
    const x = c.getContext('2d'); x.drawImage(el, 0, 0);
    return mmBorderOk(x.getImageData(0, 0, Math.round(c.width * 0.5), Math.round(c.height * 0.55)), r, c.height);
  };
  window.__maFindMm = (el) => { // 시험용: 그림 하나에서 찾기
    const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height;
    const x = c.getContext('2d'); x.drawImage(el, 0, 0);
    const W = Math.round(c.width * 0.5), H = Math.round(c.height * 0.55);
    return findMinimapIn(x.getImageData(0, 0, W, H), c.height);
  };
  function autoMinimap() {
    if (S.minimap.auto === false || !src.w || !src.h || src.mode === 'none') return;
    const now = Date.now();
    if (now - mmf.last < MMF.EVERY) return;
    mmf.last = now;
    if (cropWanted() && !crop.rect && !crop.full) return; // 방송 자리를 찾는 중엔 기다려요
    let img;
    try { img = fctx.getImageData(0, 0, Math.round(src.w * 0.5), Math.round(src.h * 0.55)); } catch (e) { return; }
    const f = findMinimapIn(img, src.h);
    if (!f) { mmf.cand = null; return; }
    const tol = Math.max(3, Math.round(4 * src.h / 1080));
    const near = (a, b) => a && b && Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
    const cur = getRoi(S.minimap, '');
    // 지금 영역의 흰 테두리가 그대로 보이면 바꾸지 않아요 (사용자 12-09 노트북: 미니맵 뒤로 비친 큰 데미지 숫자의 흰 테두리를
    // 미니맵 테두리로 잘못 봐서 영역이 167×84 ↔ 210×61 로 왔다 갔다 했어요 → 룬이 빠지거나 '맵 이동'으로 착각)
    if (cur && !near(f, cur) && mmBorderOk(img, cur, src.h)) { mmf.cand = null; return; }
    if (!near(f, mmf.cand)) { mmf.cand = f; return; } // 두 번 연속 같은 자리일 때만
    mmf.found = { ...f, fw: src.w, fh: src.h, at: now };
    if (near(f, cur)) return;
    S.minimap.roi = { x: f.x, y: f.y, w: f.w, h: f.h };
    S.minimap.ref = { w: src.w, h: src.h };
    saveSettings();
    log(`미니맵 자리를 맞췄어요 (흰 테두리 찾음): ${f.w}×${f.h} (${f.x}, ${f.y})`, 'ok');
  }

  // 미니맵을 게임 원래 크기(1920×1080 기준)로 줄여서 읽어요 (사용자 12-08 PC: 미니맵에 룬이 보이는데 '없음').
  // 룬 찾기 기준(색 덩어리 크기 4~120칸, 아이콘 모양 비교, 룬 모델 24칸)은 노트북 원본 화면 크기에 맞춰져 있는데,
  // PC 는 디스코드 방송을 4K 탭에 크게 띄워(방송 부분 3072×1728 = 1.6배) 아이콘이 커져서 기준을 벗어났어요.
  // 1.15배보다 크면 원래 크기로 줄이고, 그보다 작거나 같으면 그대로 읽어요 (노트북은 지금과 똑같아요)
  const mmNatC = document.createElement('canvas');
  // 방송 화면인지: 원래보다 1.15배 넘게 크거나(4K 탭에 크게 띄운 방송), 디스코드 탭 안의 방송 자리를 잘라 보는 중이면(작게 띄운 방송)
  const mmStream = () => src.h / 1080 > 1.15 || !!(cropWanted() && (crop.rect || crop.full));
  function mmNative(r) {
    const k = src.h / 1080;
    if (!(k > 1.15)) return fctx.getImageData(r.x, r.y, r.w, r.h);
    const w = Math.max(8, Math.round(r.w / k)), h = Math.max(8, Math.round(r.h / k));
    if (mmNatC.width !== w || mmNatC.height !== h) { mmNatC.width = w; mmNatC.height = h; }
    const x = mmNatC.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(fc, r.x, r.y, r.w, r.h, 0, 0, w, h);
    return x.getImageData(0, 0, w, h);
  }

  function scanMinimap() {
    autoMinimap();
    // PC(디스코드 탭·창 공유)에서 방송 자리를 아직 못 찾았으면 미니맵을 안 봐요. 미니맵 자리는 방송 화면 기준이라 방송이 없으면
    // 디스코드 화면의 엉뚱한 곳을 봐요 (사용자 12-11 PC 시험: 방송을 안 띄운 디스코드 메뉴 아이콘을 '룬 있음'으로 알림).
    // 방송을 찾으면 resetDetectors 뒤 처음부터 다시 봐요. 노트북(전체 화면 공유)은 cropWanted() 가 false 라 안 바뀌어요
    if (cropWanted() && !crop.rect && !crop.full) {
      if (!mm.noStream) { mm.noStream = true; resetMinimap(); mm.rune.seen = []; }
      return;
    }
    mm.noStream = false;
    const r = getRoi(S.minimap, '미니맵 영역');
    mm.roi = r;
    if (!r) return;
    let img;
    try { img = mmNative(r); } catch (e) { return; }
    mm.last = img;
    mm.gray = grayOf(img);
    mm.hash = dHash(mm.gray, img.width, img.height);
    mm.title = titleMask(r);
    trackMap(Date.now());
    // 미니맵이 제자리에 있는지: 내 캐릭터(노란 점)가 보이면 '보임'으로 기록해요 (사용자 12-07: 못 찾으면 직접 지정하라고 알려 주기)
    {
      const d = img.data;
      let yel = 0;
      for (let i = 0; i < d.length; i += 4) { const R = d[i], G = d[i + 1], B = d[i + 2]; if (R >= 190 && G >= 170 && B <= 110 && R - B >= 90 && G - B >= 70) yel++; }
      if (yel >= 3) mm.selfSeenAt = Date.now();
    }

    // 룬
    const rr = S.rules.rune, rs = mm.rune;
    if (rr.enabled) {
      // 41차 (사용자 12-14 "pc로 하니까 룬 오탐 겁나 많이 뜨는데"): PC에 룬 색이 흐린 회보라 RGB 142,111,149 로 저장돼 있었어요
      // (방송 화면에서 '색 찍기'로 찍힌 색). 이 색 ±36 이면 미니맵 분홍 점 테두리·배경까지 룬으로 봐요 → PC 방송에서는 기본 룬 색으로 되돌려요.
      if (mmStream() && rr.match === 'color' && !runePurple(rr.color)) {
        log(`PC 방송 화면에서는 찍힌 룬 색 RGB(${rr.color.join(', ')})이 흐려서 헛알림이 나요 → 기본 룬 색 RGB(${DEFAULTS.rules.rune.color.join(', ')})으로 되돌렸어요`, 'warn');
        rr.color = DEFAULTS.rules.rune.color.slice();
        rs.hits = 0;
        saveSettings();
        updSwatches();
      }
      // PC 방송 화면(원래보다 1.15배 넘게 큰 화면 = 디스코드 방송을 크게 띄운 것)은 방송용 색 기준으로 (findBlobs 'stream')
      // 방송은 아이콘이 번져서 덩어리가 커져요 → 15칸보다 작은 점(방송 잡티)은 빼요 (합성 룬 64칸, 오알림 5·9칸)
      const rx = mmStream() && rr.match === 'color' ? { ...rr, match: 'stream', minArea: Math.max(rr.minArea || 0, 15) } : rr;
      rs.cands = findBlobs(img, rx);
      // 노트북 원본: 정한 색으로 못 잡은 자리에 룬 아이콘 테두리가 있으면 후보에 더해요 (nbRing 설명 참고, 예전에 잡히던 룬은 그대로)
      if (!mmStream() && rr.match === 'color') {
        for (const b of findBlobs(img, { ...rr, match: 'nbloose', minArea: 6, maxArea: 40 })) {
          const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
          if (bw > 9 || bh > 9 || rs.cands.some((c) => Math.abs(c.cx - b.cx) < 5 && Math.abs(c.cy - b.cy) < 5)) continue;
          if ((b.ring = nbRing(img, b)) > 0) rs.cands.push(b);
        }
      }
      // 방송 화면에서는 배운 룬 아이콘 그림(PC 기본 설정에 든 11×10 = 노트북 원본에서 배운 것)과 맞춰 보지 않아요.
      // 사용자 12-08 실기: 미니맵에 룬 후보는 잡히는데 '통과 0' — 방송은 번지고 흐려서 그림과 안 맞았어요.
      // (26차 시험은 그림 없이 해서 이걸 놓쳤어요. 방송 색 기준·15칸·오알림 0장 시험은 그림 없이 한 것이라 그 조건과 같아져요)
      // 노트북도 그림 대조를 기본으로 안 해요 (사용자 12-09 노트북 실기: "룬 알림이 안 왔어"). 미니맵이 반투명이라 뒤의 큰 데미지
      // 숫자가 비쳐서 진짜 룬이 '후보 1 · 통과 0'으로 떨어졌어요(저장 사진 18:21:39·18:22:40). 11-30부터 저장된 미니맵 445장 중
      // 후보가 잡힌 건 그 진짜 룬 2장뿐이라 색·크기·연속 확인만으로 충분해요. 설정의 '아이콘 모양으로도 거르기'(iconGate)로 다시 켤 수 있어요
      const useIcon = runeIcon && rx.match !== 'stream' && rr.iconGate === true;
      if (rx.match === 'stream') {
        const now = Date.now(), dk = `${r.x},${r.y},${r.w},${r.h}`;
        if (mm.dotRoi !== dk) { mm.dotRoi = dk; mm.bigDotAt = 0; } // 미니맵 자리가 바뀌면(맵 이동) 아이콘 크기를 새로 봐요
        noteDotSize(img, now);
        noteMapName(now);
        const small = !(mm.bigDotAt && now - mm.bigDotAt < 60000);
        for (const b of rs.cands) b.sh = runeShape(img, b, small);
      }
      const pre = rs.cands.filter((b) => (!b.sh || b.sh.ok) && !isIgnored(b)
        && (!rr.shape || b.ring || (b.shape = diamondScore(img, b, rr)) >= 0.7)
        // 그림 대조를 안 할 땐 점수는 기록만 하고 거르지 않아요 (예전엔 0 미만이면 떨어졌어요 — 반투명 미니맵에선 음수도 나와요)
        && ((b.ncc = verifyIcon(b)) >= rr.verify || !useIcon));
      const ctx = { img, hash: mm.hash, roi: { x: r.x, y: r.y, w: r.w, h: r.h } };
      if (rr.cnn && runeCnn.ready && pre.length) {
        // 우리 모델로 한 번 더 확인 (워커가 바쁘면 이번 검사는 건너뛰어요)
        if (!runeCnn.busy) runRuneCnn(pre, ctx);
      } else {
        decideRune(pre, ctx);
      }
    } else {
      rs.cands = []; rs.passed = []; rs.hits = 0; rs.miss = 0; rs.active = false;
      $('runeStat').textContent = '';
    }

    // 다른 유저
    const ur = S.rules.user, us = mm.user;
    if (ur.enabled) {
      us.cands = findBlobs(img, ur);
      us.passed = us.cands;
      if (us.passed.length) { us.hits++; us.miss = 0; } else { us.miss++; us.hits = 0; }
      if (us.hits >= ur.confirm && !us.active) {
        us.active = true;
        fireAlert('user', 'user', `다른 유저가 미니맵에 있어요 (${us.passed.length}명)`);
      }
      if (us.active && us.miss >= ur.clear) { us.active = false; log('다른 유저가 나갔어요'); }
      $('userStat').textContent = `${us.passed.length}명`;
    } else {
      us.cands = []; us.passed = []; us.hits = 0; us.miss = 0; us.active = false;
      $('userStat').textContent = '';
    }
    drawMmZoom();
  }

  const mmTmp = document.createElement('canvas');
  function drawMmZoom() {
    const c = $('mmZoom'), ctx = c.getContext('2d');
    if (!mm.last) {
      c.width = 240; c.height = 120;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#9a98b3'; ctx.font = '12px sans-serif';
      ctx.fillText(S.minimap.roi ? '화면을 기다리는 중' : '미니맵 영역을 지정해 주세요', 10, 64);
      return;
    }
    const img = mm.last;
    const z = clamp(Math.floor(360 / img.width), 1, 6);
    if (c.width !== img.width * z || c.height !== img.height * z) { c.width = img.width * z; c.height = img.height * z; }
    mmTmp.width = img.width; mmTmp.height = img.height;
    mmTmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mmTmp, 0, 0, c.width, c.height);
    ctx.lineWidth = 2;
    const box = (b, col) => { ctx.strokeStyle = col; ctx.strokeRect(b.x0 * z - 2, b.y0 * z - 2, (b.x1 - b.x0 + 1) * z + 4, (b.y1 - b.y0 + 1) * z + 4); };
    for (const b of mm.rune.cands) box(b, '#b88cff');
    for (const b of mm.rune.passed) box(b, '#ff3b3b');
    for (const b of mm.user.passed) box(b, '#ff9f1a');
  }

  function updSwatches() {
    const s = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
    $('swRune').style.background = s(S.rules.rune.color);
    $('swRune').title = `RGB ${S.rules.rune.color.join(', ')}`;
    $('swUser').style.background = s(S.rules.user.color);
    $('swUser').title = `RGB ${S.rules.user.color.join(', ')}`;
  }

  function setRuneIcon(icon) {
    runeIcon = icon;
    runeIconGray = null;
    if (icon) {
      store.set('ma.runeIcon', icon);
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = icon.w; c.height = icon.h;
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0);
        runeIconGray = grayOf(x.getImageData(0, 0, icon.w, icon.h));
      };
      im.src = icon.dataUrl;
    } else store.del('ma.runeIcon');
    $('runeIconState').textContent = icon ? `있음 (${icon.w}×${icon.h})` : '없음';
  }

  function learnRuneIcon(img, b) {
    const x0 = Math.max(0, b.x0 - 2), y0 = Math.max(0, b.y0 - 2);
    const x1 = Math.min(img.width - 1, b.x1 + 2), y1 = Math.min(img.height - 1, b.y1 + 2);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(img, 0, 0);
    const o = document.createElement('canvas');
    o.width = w; o.height = h;
    o.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
    setRuneIcon({ dataUrl: o.toDataURL('image/png'), w, h });
    log(`룬 아이콘을 학습했어요 (${w}×${h})`, 'ok');
  }

  function updIgnoreState() {
    $('ignoreState').textContent = `${ignoreList.length}개`;
    const el = $('lieIgnoreState');
    if (el) el.textContent = `${lieIgnore.length}개`;
  }
  // 거탐 오알림 자리 기억: 같은 자리(겹침 50% 이상)에 낮은 점수로 다시 잡히면 빼요.
  // 바로 알림이 가는 높은 점수(기준+0.3, 기본 0.75 이상)는 절대 빼지 않아요. 진짜 거탐은 보통 0.9 넘게 나와요.
  const nIou = (a, b) => {
    const iw = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const ih = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const inter = iw * ih, uni = a.w * a.h + b.w * b.h - inter;
    return uni > 0 ? inter / uni : 0;
  };
  function rememberLieFp(boxes, w, h) {
    if (!boxes || !boxes.length || !w || !h) return 0;
    let n = 0;
    for (const b of boxes) {
      if (!b || !(b.w > 0) || !(b.h > 0)) continue;
      lieIgnore.push({ x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h, at: Date.now() });
      n++;
    }
    while (lieIgnore.length > 50) lieIgnore.shift();
    saveLieIgnore();
    updIgnoreState();
    return n;
  }

  // ───────────────────────── 거짓말 탐지기 (YOLO) ─────────────────────────
  const yolo = {
    worker: null, ready: false, busy: false, error: null, seq: 0, lastRun: 0,
    hits: 0, low: 0, active: false, last: null, lastUncertain: 0, pending: null,
    hitAt: 0, tracks: [], shot: document.createElement('canvas'), // shot = AI 에 보낸 바로 그 화면
    vi: 0, nv: 1, stick: -1, stickMiss: 0, vb: [], // PC 번갈아 보기: 다음 차례, 나눈 수, 이어서 볼 쪽(-1 = 없음), 쪽마다 마지막 결과
    hist: [], stalls: 0, stallLog: 0, // 41차: 최근 2분 반 검사 기록(진실의 방·수동 등록 때 같이 남김), AI 가 15초 넘게 답 없던 횟수
  };
  // 41차 (12-15 20:21 노트북이 '도형 TARGET 예고 창'을 놓쳐 진실의 방): 그때 AI 점수가 0 이었는데, 같은 화면을 시험에 넣으면 0.96 이라 원인을 못 찾았어요.
  // 다음에 또 놓치면 원인을 알 수 있게, 그 전 2분 동안 AI 가 실제로 돌았는지·거르기 전/후 점수·어떤 거르기로 빠졌는지를 같이 남겨요
  const lieDiag = () => {
    const now = Date.now();
    return {
      hist: yolo.hist.filter((h) => now - h[0] <= 120000).map((h) => [h[0] - now, ...h.slice(1)]),
      stalls: yolo.stalls, busy: yolo.busy, busyFor: yolo.busy ? now - (yolo.busyAt || now) : 0,
      ready: yolo.ready, err: yolo.error ? String(yolo.error).slice(0, 80) : null, on: !!S.lie.enabled,
    };
  };
  // 어떤 모델을 쓸지 정해요 (models/models.json 기준).
  // 기본 자리: 고른 모델 → 우리 모델(lie_n_int8) → 원래 기본 모델(lie_int8) → 없으면 새 유형 모델이 기본 자리를 맡아요.
  // 친구용 ZIP 에는 원래 기본 모델(남이 만든 것)을 넣지 않아서, 우리 모델이 업데이트로 오기 전까지는 새 유형 모델만 써요.
  // 합친 모델(lie_all_int8 = 기본 모델 + 새 유형 모델을 파일 하나로, tools/merge_models.py)이 있으면 그걸 먼저 써요.
  const BASE_ORDER = ['lie_all_int8.onnx', 'lie_n_int8.onnx', 'lie_int8.onnx'];
  const COMBINED = { 'lie_all_int8.onnx': true }; // 새 유형까지 들어 있는 모델 → 새 유형 모델을 따로 안 돌려요
  async function lieModelPlan() {
    const list = await modelList();
    const want = S.lie.model;
    let primary = want && list[want] && want !== 'lie_new_int8.onnx' ? want : (BASE_ORDER.find((m) => list[m]) || null);
    let primaryIsNew = false;
    if (!primary && list['lie_new_int8.onnx']) { primary = 'lie_new_int8.onnx'; primaryIsNew = true; }
    const combined = !!COMBINED[primary];
    const extra = !primaryIsNew && !combined && S.lie.extra && list['lie_new_int8.onnx'] ? 'lie_new_int8.onnx' : null;
    return { primary, primaryIsNew, combined, extra, list };
  }

  // 새 거탐 유형 모델 (models/lie_new_int8.onnx) — 기본 모델과 같은 화면을 같이 검사해요
  const yolo2 = { worker: null, ready: false, error: null, names: [], tok: 0 };
  async function initYoloExtra() {
    if (yolo2.worker) { yolo2.worker.terminate(); yolo2.worker = null; }
    yolo2.ready = false; yolo2.error = null;
    const tok = ++yolo2.tok;
    const st = $('lieExtraState');
    if (location.protocol === 'file:') { st.textContent = ''; return; }
    if (!S.lie.extra) { st.textContent = '꺼짐'; return; }
    const plan = await lieModelPlan();
    if (tok !== yolo2.tok) return;
    if (plan.primaryIsNew) { st.textContent = '기본 자리에서 쓰는 중 (기본 모델 없음)'; return; }
    if (plan.combined) { st.textContent = '합친 모델 안에 들어 있어요'; return; }
    if (!plan.extra) { st.textContent = '없음'; return; }
    try {
      const r = await fetch('models/lie_new_int8.json', { cache: 'no-store' });
      if (r.ok) yolo2.names = (await r.json()).names || [];
    } catch (e) { /* 이름 없어도 돌아가요 */ }
    st.textContent = '불러오는 중…';
    let w;
    try { w = new Worker(YOLO_WORKER); } catch (e) { st.textContent = `오류: ${e && e.message}`; return; }
    yolo2.worker = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (w !== yolo2.worker) return;
      if (m.type === 'ready') {
        yolo2.ready = true;
        st.textContent = `준비됨${yolo2.names.length ? ` (${yolo2.names.join(', ')})` : ''}`;
        log('새 거탐 유형 모델 준비', 'ok');
      } else if (m.type === 'error') {
        yolo2.error = m.msg; st.textContent = `오류: ${m.msg}`;
      } else if (m.type === 'result') onLieResult(m, 1);
    };
    w.onerror = (e) => { yolo2.error = e.message || '워커 오류'; yolo2.ready = false; st.textContent = `오류: ${yolo2.error}`; };
    w.postMessage({ type: 'init', model: '../models/lie_new_int8.onnx', threads: 1 });
  }
  const lc = document.createElement('canvas');
  const lctx = lc.getContext('2d', { willReadFrequently: true });
  // 워커를 고치면 ?v= 를 올려요 (깃허브 페이지는 js 를 10분 동안 예전 것으로 줄 수 있어요). v2 = 여러 장(조각) 한 번에 돌리기
  const YOLO_WORKER = 'js/yolo-worker.js?v=2';

  async function initYolo() {
    if (yolo.worker) { yolo.worker.terminate(); yolo.worker = null; }
    yolo.ready = false; yolo.busy = false; yolo.error = null;
    const tok = yolo.tok = (yolo.tok || 0) + 1;
    if (location.protocol === 'file:') {
      $('fileWarn').hidden = false;
      yolo.error = 'file';
      $('modelState').textContent = '파일로 열어서 사용할 수 없어요 (start.bat으로 실행)';
      return;
    }
    $('coiWarn').hidden = !!window.crossOriginIsolated;
    $('modelState').textContent = '불러오는 중…';
    const plan = await lieModelPlan();
    if (tok !== yolo.tok) return;
    yolo.model = plan.primary;
    yolo.combined = plan.combined;
    yolo.baseClasses = 6;
    if (plan.combined) {
      try {
        const j = await (await fetch(`models/${plan.primary.replace(/\.onnx$/, '.json')}`, { cache: 'no-store' })).json();
        if (Number(j.base_classes) > 0) yolo.baseClasses = Number(j.base_classes);
      } catch (e) { /* 기본값 6 */ }
      if (tok !== yolo.tok) return;
    }
    if (!plan.primary) {
      yolo.error = 'nomodel';
      $('modelState').textContent = '거탐 모델 파일이 없어요 (업데이트를 기다리는 중)';
      return;
    }
    let w;
    try { w = new Worker(YOLO_WORKER); } catch (e) {
      yolo.error = String(e && e.message);
      $('modelState').textContent = `오류: ${yolo.error}`;
      return;
    }
    yolo.worker = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (w !== yolo.worker) return;
      if (m.type === 'ready') {
        yolo.ready = true;
        const which = plan.combined ? '합친 모델 (기본 + 새 유형)' : plan.primary === 'lie_n_int8.onnx' ? '우리 모델' : plan.primaryIsNew ? '새 유형 모델 (기본 모델 없음)' : '기본 모델';
        $('modelState').textContent = `준비됨 · ${which} · 스레드 ${m.threads} · ${(m.ms / 1000).toFixed(1)}초`;
        log(`AI 모델 준비: ${which} (스레드 ${m.threads}${m.coi ? '' : ', 느린 모드'})`, 'ok');
      } else if (m.type === 'error') {
        yolo.error = m.msg;
        $('modelState').textContent = `오류: ${m.msg}`;
        log(`AI 모델 오류: ${m.msg}`, 'warn');
      } else if (m.type === 'result') {
        onLieResult(m);
      }
    };
    w.onerror = (e) => {
      yolo.error = e.message || '워커 오류';
      yolo.busy = false;
      $('modelState').textContent = `오류: ${yolo.error}`;
    };
    w.postMessage({ type: 'init', model: `../models/${plan.primary}`, threads: S.lie.threads });
  }

  // 모델 파일이 있는지 보고 선택지를 켜고 꺼요. 고른 모델이 없으면 있는 모델로 대신 돌려요(설정은 그대로 둬요).
  // models/models.json: 어떤 모델 파일이 있는지 (학습 도구·업데이트가 모델을 넣으면 여기도 고쳐요)
  let modelListP = null;
  function modelList() {
    if (!modelListP) {
      modelListP = fetch('models/models.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}))
        .then((j) => (isPlainObj(j) ? j : {}));
    }
    return modelListP;
  }
  async function checkLieModels() {
    const sel = $('selLieModel');
    if (!sel || location.protocol === 'file:') return;
    const plan = await lieModelPlan();
    for (const o of sel.options) {
      const ok = !!plan.list[o.value];
      o.disabled = !ok;
      o.textContent = o.textContent.replace(/ \(없음\)$/, '') + (ok ? '' : ' (없음)');
    }
    if (S.lie.model !== plan.primary && plan.primary) {
      log(`고른 거탐 모델(${S.lie.model})이 없어서 ${plan.primary === 'lie_n_int8.onnx' ? '우리 모델' : plan.primaryIsNew ? '새 유형 모델' : '기본 모델'}로 돌려요`, 'warn');
    }
  }

  // 조각 보기 (사용자 12-08 "보강해 줘"): PC 는 노트북 방송(720p)을 받아서, 화면 전체를 긴 변 800 으로 줄이면
  // 머리 위 클릭형 거탐 원이 작고 흐려 놓쳤어요(click5 PC 조건 0.06, 원본 0.64). 전체 보기는 그대로 하고,
  // 화면을 가로로 겹치게 나눈 조각도 하나씩 더 크게 봐요. 겹침이 커서 거탐 창은 늘 어느 한 조각 안에 통째로 들어가요.
  const LIE_TILES = { n: 2, ov: 0.5 };
  function lieTilesOn(r) {
    return IS_PC && Math.max(r.w, r.h) >= S.lie.size * 1.6;
  }
  function lieViews(r) {
    const v = [r];
    if (!lieTilesOn(r)) return v;
    const n = LIE_TILES.n, ov = LIE_TILES.ov, tw = r.w / (n - (n - 1) * ov);
    for (let i = 0; i < n; i++) {
      const x0 = Math.round(r.x + i * tw * (1 - ov));
      v.push({ x: x0, y: r.y, w: Math.min(Math.round(tw), r.x + r.w - x0), h: r.h });
    }
    return v;
  }
  function runLie() {
    const r = getRoi(S.lie, '거탐 감시 영역') || { x: 0, y: 0, w: src.w, h: src.h };
    const both = S.lie.extra && yolo2.ready;
    // PC(전체 + 조각들)는 한꺼번에 다 보고 답하면 3초 넘게 걸려서, 한 번에 하나씩 번갈아 보고 바로 답해요 (12-14 거탐 더 빨리).
    // 거탐 같은 게 보인 쪽(stick)은 이어서 다시 봐서 확인도 빨라요. 한 바퀴 도는 시간과 CPU 는 예전과 같아요
    const all = lieViews(r), one = all.length > 1 && !both;
    const vi = !one ? 0 : yolo.stick >= 0 && yolo.stick < all.length ? yolo.stick : yolo.vi % all.length;
    if (one) yolo.vi = vi + 1;
    yolo.nv = one ? all.length : 1;
    const views = (one ? [all[vi]] : all).map((vr) => {
      const scale = Math.min(1, S.lie.size / Math.max(vr.w, vr.h));
      const dw = Math.max(1, Math.round(vr.w * scale)), dh = Math.max(1, Math.round(vr.h * scale));
      const W = Math.ceil(dw / 32) * 32, H = Math.ceil(dh / 32) * 32;
      if (lc.width !== W || lc.height !== H) { lc.width = W; lc.height = H; }
      lctx.fillStyle = 'rgb(114,114,114)';
      lctx.fillRect(0, 0, W, H);
      lctx.drawImage(fc, vr.x, vr.y, vr.w, vr.h, 0, 0, dw, dh);
      return { r: vr, scale, W, H, data: lctx.getImageData(0, 0, W, H).data.buffer };
    });
    const v0 = views[0];
    // AI 가 답하는 0.8~3초 사이에 지금 화면(fc)은 바뀌어요. 거르기와 사진은 AI 가 본 바로 그 화면으로 해야 맞아요
    // (12-12 08:53 설정 창을 0.92 로 봤는데, 거를 땐 창이 이미 닫혀서 '가방·스킬 같은 창' 거르기를 빠져나갔어요)
    if (yolo.shot.width !== src.w || yolo.shot.height !== src.h) { yolo.shot.width = src.w; yolo.shot.height = src.h; }
    yolo.shot.getContext('2d', { willReadFrequently: true }).drawImage(fc, 0, 0);
    yolo.busy = true;
    yolo.busyAt = Date.now();
    yolo.seq++;
    yolo.pending = { seq: yolo.seq, nv: all.length, one, vi, r: v0.r, scale: v0.scale, W: v0.W, H: v0.H, views: views.map(({ r: vr, scale, W, H }) => ({ r: vr, scale, W, H })), at: Date.now(), need: both ? 2 : 1, res: [] };
    if (both) {
      const copy = v0.data.slice(0);
      yolo2.worker.postMessage({ type: 'run', seq: yolo.seq, w: v0.W, h: v0.H, data: copy, thr: 0.15 }, [copy]);
    }
    yolo.worker.postMessage({ type: 'run', seq: yolo.seq, views: views.map((v) => ({ w: v.W, h: v.H, data: v.data })), thr: 0.15 }, views.map((v) => v.data));
  }

  const LIE_TALL = 1.25; // 상자 세로가 가로의 이 배수를 넘으면 거탐 창이 아니라고 봐요
  // 새 유형(도형·비올레타)은 더 엄격하게: 진짜 창은 0.73~0.93(도형 0.88, 비올레타 0.92~0.93, 비올레타 단계 0.73)인데
  // 마을 창 오탐은 몬스터 컬렉션 1.22(0.96점!), 가방 1.32~1.98 이었어요.
  // 12-08 PC·노트북 시험: 인벤·스킬 창 오알림 8건이 새 유형으로 1.03~1.10 → 1.0 으로 낮춤 (진짜 새 유형은 0.73~0.93)
  const LIE_TALL_NEW = 1.0;
  // 너무 납작한 상자도 거탐 창이 아니에요: 진짜는 가장 납작한 게 0.73(비올레타 단계)인데,
  // 오탐은 몬스터파크 하늘 0.33, 왼쪽 아래 채팅창 0.43 이었어요.
  const LIE_FLAT = 0.55;
  // 화면 가장자리에 붙은(또는 밖으로 나간) 상자도 빼요. 거탐 창은 늘 화면 안쪽에 떠요
  // (가장 가장자리에 가까웠던 진짜는 비올레타 예고 창, 오른쪽에서 27px). 오탐은 하늘(위에 붙음), 채팅창(왼쪽·아래에 붙음),
  // 오른쪽 끝 퀘스트 도우미 창(오른쪽에서 2~11px).
  const LIE_EDGE = 12; // 1080 기준 픽셀
  const LIE_GRACE_MS = 45000; // 화면 공유 시작 뒤 이 시간 동안은 거탐 알림 안 함 (접속 공지 창 오탐)
  function lieShapeBad(d) {
    if (d.h > d.w * (d.m === 'new' ? LIE_TALL_NEW : LIE_TALL) || d.h < d.w * LIE_FLAT) return true;
    if (!src.w || !src.h) return false;
    const e = LIE_EDGE * src.h / 1080;
    return d.x <= e || d.y <= e || d.x + d.w >= src.w - e || d.y + d.h >= src.h - e;
  }
  // 시험·점검용(읽기만): 마지막 거탐 검사 결과와 거르기 전 상자
  window.__maLie = () => ({ last: yolo.last, raw: yolo.raw, diag: lieDiag() });
  // 전체 화면 공유에서 알리미 창이 화면의 어디에 있는지 (화면 픽셀 → 받은 화면 픽셀). 알리미 창이 포커스일 때만 돌려줘요
  function selfRectInFrame() {
    if (crop.rect || src.kind === 'cam' || !src.w || !src.h || !document.hasFocus()) return null;
    let surf = '';
    try { surf = (src.track && src.track.getSettings && src.track.getSettings().displaySurface) || ''; } catch (e) { surf = ''; }
    if (surf !== 'monitor') return null;
    const dpr = window.devicePixelRatio || 1, sw = screen.width * dpr, sh = screen.height * dpr;
    if (!sw || !sh || Math.abs(src.fullW / src.fullH - sw / sh) > 0.02) return null; // 받은 화면이 이 모니터가 아닌 것 같으면 안 빼요
    const k = src.w / sw, left = screen.availLeft || 0, top = screen.availTop || 0;
    return { x: (window.screenX - left) * dpr * k, y: (window.screenY - top) * dpr * k, w: window.outerWidth * dpr * k, h: window.outerHeight * dpr * k };
  }
  // 흰 바탕 글자 화면(Claude 앱·웹 문서 등)인지: 상자 안이 60% 넘게 흰색이고, 상자를 두 배로 넓힌 둘레까지 60% 넘게 흰색이면
  // (12-08 노트북: 화면에 띄워 둔 Claude 앱 글자를 0.91 로 오알림). 줄일 때 섞이지 않게 점을 찍듯 48×48 로 뽑아 세요
  const docCv = document.createElement('canvas'); docCv.width = 48; docCv.height = 48;
  const docCx = docCv.getContext('2d', { willReadFrequently: true });
  // 상자 안에서 '밝은 무채색'(세 색이 모두 lo 이상이고 서로 spread 이내) 점의 비율
  function grayFrac(x, y, w, h, lo, spread, cv = fc) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(cv.width, Math.round(x + w)), y1 = Math.min(cv.height, Math.round(y + h));
    if (x1 - x0 < 4 || y1 - y0 < 4) return 0;
    docCx.imageSmoothingEnabled = false;
    try { docCx.drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, 48, 48); } catch (e) { return 0; }
    const d = docCx.getImageData(0, 0, 48, 48).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mn >= lo && mx - mn <= spread) n++; }
    return n / 2304;
  }
  const whiteFrac = (x, y, w, h, cv) => grayFrac(x, y, w, h, 225, 25, cv);
  // 게임 UI 창(인벤토리·스킬 등)인지: 상자 안에 밝은 회색·흰 칸이 많으면 (12-08 PC·노트북 시험: 인벤토리·스킬 창을 0.58~0.94 로 13번 오알림).
  // 진짜 거탐 창(LIE DETECTOR)은 짙은 남색·청록 바탕이라 밝은 무채색이 거의 없어요. 사냥 중에도 늘 적용해요
  // 실측(48×48): 오알림 인벤·스킬 창 0.62~0.80(5건)·0.31~0.35(7건), 진짜 거탐 클릭형·비올레타·예전 유형 0~0.09,
  // 진짜 도형 예고 창 0.27~0.28(밝은 창이라 높음!) → 기준 0.5. 0.31~0.35 쪽은 모양(LIE_TALL_NEW 1.0)으로 빼요
  // NEW: 새 유형으로 애매하게(0.75 미만) 잡힌 흰 대화창도 빼요 (12-14 사냥: 'VIP 부스터' 운영자 대화창 0.46~0.54점, 밝은 칸 0.39.
  // 진짜 도형·비올레타 사진은 모두 0.96점 이상, 밝은 칸 0.30 이하였어요). 점수가 높으면 그대로 알려요
  const PANEL = { LO: 200, SPREAD: 22, FRAC: 0.5, NEW: 0.35 };
  const panelFrac = (d, cv) => grayFrac(d.x, d.y, d.w, d.h, PANEL.LO, PANEL.SPREAD, cv);
  window.__maPanel = (b) => panelFrac(b);
  const DOC = { IN: 0.6, RING: 0.6 };
  function docLike(d, cv) {
    const inside = whiteFrac(d.x, d.y, d.w, d.h, cv);
    if (inside < DOC.IN) return null;
    const around = whiteFrac(d.x - d.w / 2, d.y - d.h / 2, d.w * 2, d.h * 2, cv);
    return around >= DOC.RING ? { inside: +inside.toFixed(2), around: +around.toFixed(2) } : null;
  }
  window.__maDoc = (b) => { const r = docLike(b); return { r, inside: whiteFrac(b.x, b.y, b.w, b.h), around: whiteFrac(b.x - b.w / 2, b.y - b.h / 2, b.w * 2, b.h * 2) }; };
  // 알림 전에 '같은 자리에 계속 떠 있는지' 봐요 (사용자 12-13 "거탐 오작동인데 왜 떴는지도 모르겠음").
  // 예전엔 점수가 0.75 를 넘으면 한 번만 보고 바로, 아니면 자리와 상관없이 두 번 연속이면 울려서, 번쩍이는 스킬·데미지 숫자와
  // 닫히는 중인 인벤·설정 창에 울렸어요. 진짜 거탐 창은 15초쯤 계속 떠 있어서 3초쯤 봐도 놓치지 않아요. (12-13 04:05 오알림은 2초 사이 두 번 잡혔고, 그 0.8초쯤 뒤 사진에선 0.01 이었어요 → MS 2800)
  // - 같은 자리(겹침 0.3)에서 need 번, 처음과 끝이 MS 넘게 떨어져야 해요. 잠깐 가려지는 건 한 번까지 봐줘요(LOST).
  // - 거탐이 움직이는 경우 대비: 자리와 상관없이 계속 연속으로 ANY 넘게 잡히면 그것도 알려요.
  // - 42차(사용자 12-17 "울리다 만다", 먼저 '띵' 없앰): 같은 자리에서 점수 HIGH 넘는 게 HIGH_N 번이면 기다리지 않고 바로 큰 알림.
  //   진짜 거탐 예고 창은 늘 0.96 이었고(비올레타·도형, 12-15), 사냥 중 헛것은 대부분 0.78 아래였어요 (예외: 12-12 설정 창 0.92 한 번).
  const STAY = { GAP: 1000, IOU: 0.3, LOW: 0.6, MS: 2800, LOST: 2, ANY: 5000, HIGH: 0.9, HIGH_N: 2 };
  // PC(조각 보기)는 한 번 보는 데 오래 걸려서 조금 짧게: 점수가 높으면 1초, 아니면 2.4초 넘게 같은 자리 (예전: 높으면 한 번만 보고 바로, 아니면 3.7초 사이 두 번)
  const STAY_PC = { NEED: 2, HIGH: 1000, MS: 2400 };
  function lieStay(dets, thr, at, need, ms = STAY.MS) {
    const T = yolo.tracks, hi = Math.max(STAY.HIGH, thr);
    for (const t of T) t.seen = false;
    for (const d of dets.slice().sort((a, b) => b.score - a.score)) {
      if (d.score < thr * STAY.LOW) break;
      const box = { x: d.x, y: d.y, w: d.w, h: d.h };
      const t = T.find((q) => !q.seen && nIou(q.box, box) >= STAY.IOU);
      if (t) { t.seen = true; t.miss = 0; t.box = box; if (d.score >= thr) { t.n++; t.t1 = at; } if (d.score >= hi) t.hn++; }
      else if (d.score >= thr) T.push({ box, n: 1, hn: d.score >= hi ? 1 : 0, t0: at, t1: at, miss: 0, seen: true });
    }
    for (let i = T.length - 1; i >= 0; i--) if (!T[i].seen && ++T[i].miss >= STAY.LOST) T.splice(i, 1);
    return T.some((t) => t.t1 === at && ((t.n >= need && t.t1 - t.t0 >= ms) || t.hn >= STAY.HIGH_N))
      || (yolo.hits >= need + 2 && at - yolo.hitAt >= STAY.ANY);
  }
  // 먼저 '띵'(39차)은 42차에 없앴어요 (사용자 12-17 "울리면 제대로 좀 울리지 울리다 만다고"): 헛것에 한 번만 울리고 끝나서 헷갈렸어요.
  // 대신 위의 HIGH: 점수가 높은 건 1~2초 만에 바로 큰 알림이에요.
  function onLieResult(m, idx = 0) {
    const p = yolo.pending;
    if (!p || p.seq !== m.seq) { if (idx === 0 && (!p || p.need === 1)) yolo.busy = false; return; }
    p.res[idx] = m;
    if (p.res.filter(Boolean).length < p.need) return;
    yolo.busy = false;
    const ok = p.res.filter((x) => x && !x.err);
    if (!ok.length) { $('lieStat').textContent = `오류: ${p.res[0] && p.res[0].err}`; return; }
    const dets = [];
    let best = 0, ms = 0;
    p.res.forEach((x, i) => {
      if (!x || x.err) return;
      best = Math.max(best, x.best); ms = Math.max(ms, x.ms);
      // 주 모델은 전체 보기 + 조각들(parts), 새 유형 따로 모델(i=1)은 전체 보기만
      const parts = i === 0 && x.parts && x.parts.length ? x.parts : [{ dets: x.dets }];
      parts.forEach((pt, k) => {
        const vw = (p.views && p.views[i === 0 ? k : 0]) || p;
        for (const d of pt.dets) {
          dets.push({
            x: vw.r.x + (d.cx - d.w / 2) / vw.scale,
            y: vw.r.y + (d.cy - d.h / 2) / vw.scale,
            w: d.w / vw.scale, h: d.h / vw.scale, score: d.score, cls: d.cls,
            m: i ? 'new' : (yolo.combined && d.cls >= yolo.baseClasses ? 'new' : 'base'),
          });
        }
      });
    });
    // 전체 보기와 조각에서 같은 걸 잡았으면 점수 높은 하나만 남겨요
    if (p.views && p.views.length > 1 && dets.length > 1) {
      dets.sort((a, b) => b.score - a.score);
      for (let i = dets.length - 1; i > 0; i--) if (dets.slice(0, i).some((k) => k.m === dets[i].m && nIou(k, dets[i]) >= 0.5)) dets.splice(i, 1);
    }
    const nView = (p.nv || 1) - 1; // 0 = 전체 보기만(노트북), 2 = 전체 + 조각 2개(PC)
    // 거탐 창 모양이 아닌 상자는 빼요 (lieShapeBad: 세로로 긴 창 = 가방·몬스터 컬렉션, 납작한 것 = 하늘·채팅창,
    // 화면 가장자리에 붙은 것). 실제 거탐 창 상자는 세로/가로 0.73~1.08 이고 늘 화면 안쪽이었어요.
    const rawDets = dets.map((d) => ({ ...d }));
    let tall = 0;
    for (let i = dets.length - 1; i >= 0; i--) if (lieShapeBad(dets[i])) { dets.splice(i, 1); tall++; }
    if (tall) best = dets.reduce((a, d) => Math.max(a, d.score), 0);
    let best2 = p.res[1] && !p.res[1].err ? p.res[1].best : null;
    if (yolo.combined || (tall && best2 != null)) best2 = dets.reduce((a, d) => (d.m === 'new' ? Math.max(a, d.score) : a), 0); // 합친 모델 안의 새 유형 점수
    // 오알림으로 기록한 자리와 같은 곳의 낮은 점수는 빼요
    let skipped = 0;
    if (lieIgnore.length && src.w && src.h) {
      const keepAt = Math.min(0.95, S.lie.threshold + 0.3);
      for (let i = dets.length - 1; i >= 0; i--) {
        const d = dets[i];
        if (d.score >= keepAt) continue;
        const nb = { x: d.x / src.w, y: d.y / src.h, w: d.w / src.w, h: d.h / src.h };
        if (lieIgnore.some((g) => nIou(g, nb) >= 0.5)) { dets.splice(i, 1); skipped++; }
      }
      if (skipped) {
        best = dets.reduce((a, d) => Math.max(a, d.score), 0);
        if (best2 != null) best2 = dets.reduce((a, d) => (d.m === 'new' ? Math.max(a, d.score) : a), 0);
      }
    }
    // 알리미 창이 맨 앞(포커스)일 때만, 화면에 보이는 알리미 자기 창 안의 상자를 빼요 (12-07 노트북 시험: 알리미 창의
    // '준비 상태' 칸을 거탐 창으로 0.78 오알림). 메이플이 앞에 있으면 알리미에 포커스가 없어서 아무것도 안 빼요 → 진짜 거탐은 그대로
    let self = 0;
    const sr = selfRectInFrame();
    if (sr) {
      for (let i = dets.length - 1; i >= 0; i--) {
        const d = dets[i], cx = d.x + d.w / 2, cy = d.y + d.h / 2;
        if (cx >= sr.x && cx <= sr.x + sr.w && cy >= sr.y && cy <= sr.y + sr.h) { dets.splice(i, 1); self++; }
      }
      if (self) {
        best = dets.reduce((a, d) => Math.max(a, d.score), 0);
        if (best2 != null) best2 = dets.reduce((a, d) => (d.m === 'new' ? Math.max(a, d.score) : a), 0);
      }
    }
    // 밝은 회색 칸이 많은 게임 UI 창(인벤토리·스킬)의 상자는 빼요 — 늘
    let panel = 0;
    for (let i = dets.length - 1; i >= 0; i--) { const pf = panelFrac(dets[i], yolo.shot); dets[i].panel = +pf.toFixed(2); if (pf >= PANEL.FRAC || (pf >= PANEL.NEW && dets[i].m === 'new' && dets[i].score < Math.min(0.95, S.lie.threshold + 0.3))) { dets.splice(i, 1); panel++; } }
    if (panel) {
      best = dets.reduce((a, d) => Math.max(a, d.score), 0);
      if (best2 != null) best2 = dets.reduce((a, d) => (d.m === 'new' ? Math.max(a, d.score) : a), 0);
    }
    // 흰 바탕 글자 화면의 상자는 빼요. 지금 게임 화면이 아닐 때만(미니맵에서 내 캐릭터를 1분 넘게 못 봄) — 사냥 중 진짜 거탐은 그대로 알려요
    let doc = 0;
    if (dets.length && !inGameNow(Date.now())) {
      for (let i = dets.length - 1; i >= 0; i--) if (docLike(dets[i], yolo.shot)) { dets.splice(i, 1); doc++; }
      if (doc) {
        best = dets.reduce((a, d) => Math.max(a, d.score), 0);
        if (best2 != null) best2 = dets.reduce((a, d) => (d.m === 'new' ? Math.max(a, d.score) : a), 0);
      }
    }
    // 번갈아 볼 땐 마지막 한 바퀴(8초 안)를 합쳐서 남겨요 — 다른 곳(처음 보는 화면 저장, 화면 표시)이 '거탐 의심' 을 놓치지 않게
    yolo.last = { best, ms, dets, skipped, tall, self, doc, panel, at: Date.now() };
    if (p.one) {
      yolo.vb[p.vi] = { best, dets, at: Date.now() };
      const round = yolo.vb.filter((v) => v && Date.now() - v.at < 8000);
      yolo.last.best = round.reduce((a, v) => Math.max(a, v.best), 0);
      yolo.last.dets = round.flatMap((v) => v.dets);
    }
    yolo.raw = rawDets; // 시험용: 거르기 전 상자 (window.__maLie 로 읽음)
    // 41차 진단 기록: [시각, 거른 뒤, 거르기 전, 걸린 ms, 모양, 오알림 자리, 알리미 창, 밝은 창, 흰 글자] (lieDiag)
    yolo.hist.push([Date.now(), +best.toFixed(2), +rawDets.reduce((a, d) => Math.max(a, d.score), 0).toFixed(2), ms, tall, skipped, self, panel, doc]);
    while (yolo.hist.length && Date.now() - yolo.hist[0][0] > 150000) yolo.hist.shift();
    $('lieStat').textContent = `점수 ${best.toFixed(2)}${best2 != null ? ` (새 유형 ${best2.toFixed(2)})` : ''} · ${ms}ms · 입력 ${p.W}×${p.H}${p.one ? ` · ${p.vi ? `조각 ${p.vi}/${nView}` : '전체'}` : nView ? ` + 조각 ${nView}개` : ''}${skipped ? ` · 오알림 자리 ${skipped}곳 뺌` : ''}${tall ? ` · 거탐 창 모양이 아닌 곳 ${tall}곳 뺌` : ''}${self ? ` · 알리미 창 안 ${self}곳 뺌` : ''}${panel ? ` · 가방·스킬 같은 창 ${panel}곳 뺌` : ''}${doc ? ` · 흰 글자 화면 ${doc}곳 뺌` : ''}`;
    if (src.mode === 'none') return;

    const thr = S.lie.threshold;
    if (best >= thr) { if (!yolo.hits) yolo.hitAt = p.at; yolo.hits++; } else yolo.hits = 0;
    // 번갈아 볼 땐 거탐 같은 게 보인 쪽을 이어서 다시 봐요. 한 번 놓친 것까지는 봐주고, 두 번 놓치면 다시 번갈아 봐요
    if (p.one) { if (best >= thr) { yolo.stick = p.vi; yolo.stickMiss = 0; } else if (yolo.stick >= 0 && ++yolo.stickMiss >= 2) yolo.stick = -1; }
    const stay = !yolo.active && (nView
      ? lieStay(dets, thr, p.at, STAY_PC.NEED, best >= Math.min(0.95, thr + 0.3) ? STAY_PC.HIGH : STAY_PC.MS)
      : lieStay(dets, thr, p.at, 1 + Math.max(1, Number(S.lie.confirm) || 2)));
    // 화면 공유를 막 시작했을 때(게임 접속·캐릭터 들어가기 직후)는 거탐 알림을 잠깐 쉬어요.
    // 접속하면 뜨는 공지·이벤트 안내 창을 새 유형이 0.92 로 잘못 본 적이 있어요(공유 시작 19초 뒤).
    // 거탐은 사냥을 해야 뜨는 거라 접속 직후엔 안 떠요. 그 사이 높은 점수 화면은 lie_uncertain 으로 저장돼요.
    const inGrace = src.mode === 'share' && src.startedAt && Date.now() - src.startedAt < LIE_GRACE_MS;
    if (inGrace && !yolo.active && best >= thr && !yolo.graceLogged) { yolo.graceLogged = true; log('화면 공유를 막 시작해서 거탐 알림은 잠깐 쉬어요 (접속 공지 창 같은 오탐 막기)'); }
    if (!inGrace) yolo.graceLogged = false;
    if (!inGrace && stay) {
      yolo.active = true;
      yolo.tracks = [];
      yolo.low = 0;
      const boxes = dets.filter((d) => d.score >= thr);
      // 알림이 간 뒤에도 거탐 창이 떠 있는 동안 3초마다 최대 5장 더 저장해요 (모양·각도가 프레임마다 달라서 학습에 좋아요).
      // 알림의 맞아요/오알림을 누르면 이 사진들도 같이 정답이 붙어요.
      yolo.burst = { list: [], next: Date.now() + 3000, until: Date.now() + 25000 };
      const sample = () => saveSample('frame', 'lie_detected', frameBlob(yolo.shot), { best, boxes, w: src.w, h: src.h, roi: S.lie.roi ? p.r : null }, yolo.shot);
      if (fireAlert('lie', 'lie', `거짓말 탐지기가 떴어요! (${best.toFixed(2)})`, { feedback: 'lie', sample, boxes, fw: src.w, fh: src.h, burst: yolo.burst, from: yolo.shot })) saveShotFile('lie', boxes);
    } else if (yolo.active) {
      const bu = yolo.burst, nowB = Date.now();
      if (bu && src.mode === 'share' && bu.list.length < 5 && nowB >= bu.next && nowB < bu.until) {
        bu.next = nowB + 3000;
        const bx = dets.slice(0, 3);
        bu.list.push({ p: saveSample('frame', 'lie_detected', frameBlob(yolo.shot), { best, boxes: bx, w: src.w, h: src.h, burst: true }), boxes: bx.length });
      }
      if (best < thr * 0.6) { if (++yolo.low >= (p.one ? 3 * p.nv : 3)) { /* 번갈아 볼 땐 세 바퀴 */ yolo.active = false; yolo.hits = 0; yolo.low = 0; yolo.burst = null; log('거짓말 탐지기 창이 사라졌어요'); } } else yolo.low = 0;
    }
    // 애매한 화면 저장: 점수가 0.15 넘었는데 알림은 안 간 화면. 한 번 높게 튄 화면(기준 이상)은 오알림 학습에 특히 좋아서 20초 간격, 나머지는 2분 간격.
    if (S.collect.auto && src.mode === 'share' && !yolo.active && best >= 0.15) {
      const gap = best >= thr ? 20000 : 120000;
      if (Date.now() - yolo.lastUncertain >= gap) {
        yolo.lastUncertain = Date.now();
        saveSample('frame', 'lie_uncertain', frameBlob(yolo.shot), { best, boxes: dets.slice(0, 3), w: src.w, h: src.h });
      }
    }
  }

  // ───────────────────────── 이미지 감지 (템플릿) ─────────────────────────
  const match = { worker: null, busy: false, seq: 0, idx: 0, cur: null, err: null };
  const tplState = new Map(); // id → {hits, miss, active, armed, score, box, lastRun, ms}
  const tplImgs = new Map(); // id → HTMLImageElement
  const tplCache = new Map(); // id → {key, data, tw, th}
  const rc = document.createElement('canvas');
  const rctx = rc.getContext('2d', { willReadFrequently: true });
  const tc = document.createElement('canvas');
  const tctx = tc.getContext('2d', { willReadFrequently: true });

  function initMatch() {
    try { match.worker = new Worker('js/match-worker.js'); } catch (e) { match.err = '이미지 감지는 start.bat으로 실행해야 동작해요'; return; }
    match.worker.onmessage = (e) => onMatchResult(e.data);
    match.worker.onerror = () => { match.busy = false; };
  }
  function tplSt(id) {
    let s = tplState.get(id);
    if (!s) { s = { hits: 0, miss: 0, active: false, armed: false, score: 0, box: null, lastRun: 0, ms: 0 }; tplState.set(id, s); }
    return s;
  }
  function tplImg(t) {
    let im = tplImgs.get(t.id);
    if (!im) { im = new Image(); im.src = t.dataUrl; tplImgs.set(t.id, im); }
    return im.complete && im.naturalWidth ? im : null;
  }

  function runNextTemplate(now) {
    if (!match.worker || match.busy || !templates.length) return;
    const n = templates.length;
    for (let k = 0; k < n; k++) {
      const t = templates[(match.idx + k) % n];
      if (!t.enabled) continue;
      const st = tplSt(t.id);
      if (now - st.lastRun < (t.interval || 1) * 1000) continue;
      const im = tplImg(t);
      if (!im) continue;
      match.idx = (match.idx + k + 1) % n;
      st.lastRun = now;
      const ref = t.ref || { w: src.w, h: src.h };
      const f = src.w / ref.w;
      const r = getRoi(t, `이미지 감지 "${t.name}" 영역`) || { x: 0, y: 0, w: src.w, h: src.h };
      const s = clamp(Math.sqrt(1200 / (t.w * f * t.h * f)), 0.1, 1);
      const tw = Math.max(2, Math.round(t.w * f * s)), th = Math.max(2, Math.round(t.h * f * s));
      const rw = Math.max(1, Math.round(r.w * s)), rh = Math.max(1, Math.round(r.h * s));
      if (tw > rw || th > rh) { st.score = 0; continue; }
      const key = `${tw}x${th}`;
      let tcache = tplCache.get(t.id);
      if (!tcache || tcache.key !== key) {
        tc.width = tw; tc.height = th;
        tctx.imageSmoothingEnabled = true;
        tctx.clearRect(0, 0, tw, th);
        tctx.drawImage(im, 0, 0, tw, th);
        tcache = { key, data: tctx.getImageData(0, 0, tw, th).data };
        tplCache.set(t.id, tcache);
      }
      if (rc.width !== rw || rc.height !== rh) { rc.width = rw; rc.height = rh; }
      rctx.imageSmoothingEnabled = true;
      rctx.drawImage(fc, r.x, r.y, r.w, r.h, 0, 0, rw, rh);
      const roiBuf = rctx.getImageData(0, 0, rw, rh).data.buffer;
      match.busy = true;
      match.busyAt = Date.now();
      match.seq++;
      match.cur = { id: t.id, seq: match.seq, r, s, tw, th, f };
      match.worker.postMessage({ type: 'match', id: t.id, seq: match.seq, roi: roiBuf, rw, rh, tpl: tcache.data, tw, th }, [roiBuf]);
      return;
    }
  }

  function onMatchResult(m) {
    match.busy = false;
    const c = match.cur;
    if (!c || c.seq !== m.seq) return;
    const t = templates.find((x) => x.id === m.id);
    if (!t || src.mode === 'none') return;
    const st = tplSt(t.id);
    st.score = m.score; st.ms = m.ms;
    st.box = { x: c.r.x + m.x / c.s, y: c.r.y + m.y / c.s, w: t.w * c.f, h: t.h * c.f };
    const seen = m.score >= t.threshold;
    if (t.mode === 'disappear') {
      if (seen) { st.armed = true; st.miss = 0; }
      else if (st.armed) {
        st.miss++;
        if (st.miss >= t.confirm) {
          st.armed = false; st.miss = 0;
          fireAlert('tpl', `tpl:${t.id}`, `${t.name} 사라졌어요`, { speak: `${t.name} 사라졌어요` });
        }
      }
    } else {
      if (seen) { st.hits++; st.miss = 0; } else { st.miss++; st.hits = 0; }
      if (st.hits >= t.confirm && !st.active) {
        st.active = true;
        fireAlert('tpl', `tpl:${t.id}`, `${t.name} 나타났어요`, { speak: t.name, boxes: [st.box] });
      }
      if (st.active && st.miss >= 3) st.active = false;
    }
    const el = document.getElementById(`tplScore-${t.id}`);
    if (el) el.textContent = `${m.score.toFixed(2)} · ${m.ms}ms${t.mode === 'disappear' ? (st.armed ? ' · 준비됨' : ' · 대기') : st.active ? ' · 감지!' : ''}`;
  }

  function addTemplateFromRect(r) {
    const c = document.createElement('canvas');
    c.width = r.w; c.height = r.h;
    c.getContext('2d').drawImage(fc, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const t = {
      id: `p${Date.now()}`, name: `이미지 ${templates.length + 1}`, enabled: true, mode: 'appear',
      threshold: 0.8, interval: 1, confirm: 2, roi: null, ref: { w: src.w, h: src.h },
      dataUrl: c.toDataURL('image/png'), w: r.w, h: r.h,
    };
    templates.push(t);
    saveTemplates();
    renderTemplates();
    const d = document.querySelector('#tplList');
    if (d && d.closest('details')) d.closest('details').open = true;
    log(`이미지 감지 등록: ${t.name} (${r.w}×${r.h})`, 'ok');
  }

  function renderTemplates() {
    const box = $('tplList');
    box.innerHTML = '';
    if (match.err) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = match.err; box.appendChild(h); }
    if (!templates.length) {
      const h = document.createElement('div');
      h.className = 'hint';
      h.textContent = '등록한 이미지가 없어요.';
      box.appendChild(h);
      return;
    }
    for (const t of templates) {
      const card = document.createElement('div');
      card.className = 'card tpl';
      card.innerHTML = `
        <img alt="">
        <div style="display:grid;gap:6px">
          <div class="row"><input type="checkbox" data-k="enabled" title="켜기"><input type="text" data-k="name" class="grow"><button class="small danger" data-act="del">삭제</button></div>
          <div class="row"><select data-k="mode"><option value="appear">나타나면</option><option value="disappear">사라지면</option></select>
            기준 <input type="number" min="0.3" max="0.99" step="0.01" data-k="threshold" style="width:64px"></div>
          <div class="row">간격 <input type="number" min="0.5" max="60" step="0.5" data-k="interval" style="width:56px">초 · 연속 <input type="number" min="1" max="10" step="1" data-k="confirm" style="width:50px">번</div>
          <div class="row"><span class="stat" data-roi></span><button class="small" data-act="roi">영역 지정</button><button class="small" data-act="roiclear">전체 화면</button></div>
          <div class="row"><span class="lbl">현재 점수</span><span class="stat" id="tplScore-${t.id}">-</span></div>
        </div>`;
      card.querySelector('img').src = t.dataUrl;
      card.querySelector('img').title = `${t.w}×${t.h}`;
      for (const inp of card.querySelectorAll('[data-k]')) {
        const k = inp.dataset.k;
        if (inp.type === 'checkbox') inp.checked = !!t[k]; else inp.value = t[k];
        inp.addEventListener('change', () => {
          let v = inp.type === 'checkbox' ? inp.checked : inp.value;
          if (inp.type === 'number') { v = Number(v); if (!Number.isFinite(v)) return; }
          t[k] = v;
          const st = tplSt(t.id);
          st.hits = 0; st.miss = 0; st.active = false; st.armed = false;
          saveTemplates();
        });
      }
      card.querySelector('[data-roi]').textContent = t.roi ? `영역 ${Math.round(t.roi.w)}×${Math.round(t.roi.h)}` : '영역: 전체 화면';
      card.querySelector('[data-act=del]').onclick = () => {
        if (!confirm(`"${t.name}"을(를) 지울까요?`)) return;
        templates = templates.filter((x) => x.id !== t.id);
        tplState.delete(t.id); tplImgs.delete(t.id); tplCache.delete(t.id);
        saveTemplates(); renderTemplates();
      };
      card.querySelector('[data-act=roi]').onclick = () => setMode(`roi-tpl:${t.id}`);
      card.querySelector('[data-act=roiclear]').onclick = () => { t.roi = null; saveTemplates(); renderTemplates(); };
      box.appendChild(card);
    }
  }

  // ───────────────────────── 글자 읽기 공통 ─────────────────────────
  function readRoiImg(o, label) {
    const r = getRoi(o, label);
    if (!r) return null;
    try { return { r, img: fctx.getImageData(r.x, r.y, r.w, r.h) }; } catch (e) { return null; }
  }
  const INK = { janus: 'yellow', exp: 'white' };
  const NEED = { janus: '0123456789', exp: '0123456789.%' };

  // 숫자 모양 학습 카드: 지금 화면을 찍고, 보이는 글자를 입력하면 그 모양을 기억해요.
  const trainers = {};
  function makeTrainer(boxId, key, cfgObj, label, example) {
    const box = $(boxId);
    box.innerHTML = `<div class="card"><h4>숫자 모양 학습</h4>
      <div class="hint">글자가 보일 때 <b>지금 화면 찍기</b> → 찍힌 그림에 보이는 글자를 그대로 입력 → <b>학습</b>. 모든 숫자가 한 번씩 나올 때까지 몇 번 반복해 주세요.</div>
      <canvas data-c style="image-rendering:pixelated;background:#000;max-width:100%;border:1px solid var(--line);border-radius:6px" width="200" height="40"></canvas>
      <div class="row"><button class="small" data-a="snap">지금 화면 찍기</button><input type="text" class="grow" placeholder="예: ${example}"><button class="small primary" data-a="learn">학습</button></div>
      <div class="row"><span class="stat" data-s></span></div>
      <div class="row"><span class="stat" data-k></span><button class="small danger" data-a="clear">학습 초기화</button></div></div>`;
    const t = { snap: null, canvas: box.querySelector('[data-c]'), input: box.querySelector('input'), stat: box.querySelector('[data-s]'), known: box.querySelector('[data-k]') };
    const draw = (img, boxes) => {
      const c = t.canvas, z = clamp(Math.floor(320 / img.width), 1, 10);
      c.width = img.width * z; c.height = img.height * z;
      const tmp = document.createElement('canvas');
      tmp.width = img.width; tmp.height = img.height;
      tmp.getContext('2d').putImageData(img, 0, 0);
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(tmp, 0, 0, c.width, c.height);
      x.strokeStyle = '#22e0e0'; x.lineWidth = 1;
      for (const b of boxes || []) x.strokeRect(b.x0 * z + 0.5, b.y0 * z + 0.5, (b.x1 - b.x0 + 1) * z - 1, (b.y1 - b.y0 + 1) * z - 1);
    };
    const updKnown = () => {
      const k = GlyphOCR.known(glyphs[key]);
      const miss = [...NEED[key]].filter((ch) => !k.includes(ch));
      t.known.textContent = k.length ? `배운 글자: ${k.join(' ')}${miss.length ? ` · 아직 모름: ${miss.join(' ')}` : ' · 다 배웠어요'}` : '아직 배운 글자가 없어요';
    };
    box.querySelector('[data-a=snap]').onclick = () => {
      const g = readRoiImg(cfgObj(), label);
      if (!g) { t.stat.textContent = '먼저 화면을 열고 읽을 영역을 지정해 주세요'; return; }
      t.snap = g.img;
      const a = GlyphOCR.analyze(g.img, INK[key]);
      draw(g.img, a.boxes);
      const r = GlyphOCR.read(glyphs[key], g.img, INK[key]);
      t.stat.textContent = `글자 조각 ${a.boxes.length}개${r.text ? ` · 지금 읽으면 "${r.text}"` : ''}`;
      t.input.focus();
    };
    box.querySelector('[data-a=learn]').onclick = () => {
      if (!t.snap) { t.stat.textContent = '먼저 지금 화면 찍기를 눌러 주세요'; return; }
      const res = GlyphOCR.learn(glyphs[key], t.snap, INK[key], t.input.value);
      t.stat.textContent = res.msg;
      if (res.ok) { saveGlyphs(); t.input.value = ''; log(`${label}: ${res.msg}`, 'ok'); }
      updKnown();
    };
    box.querySelector('[data-a=clear]').onclick = () => {
      if (!confirm('배운 글자 모양을 모두 지울까요?')) return;
      glyphs[key] = { glyphs: {} };
      saveGlyphs(); updKnown();
    };
    t.updKnown = updKnown;
    updKnown();
    trainers[key] = t;
  }

  // ───────────────────────── 솔 야누스 ─────────────────────────
  // 예전 PowerShell 알리미와 같은 방식: 남은 시간을 읽어 끝나는 시각을 추정하고, 새로 설치된 건 두 번 맞아야 인정해요.
  const jn = { last: 0, endAt: null, pending: null, ends: [], alerted: false, text: '', sec: null, unknown: 0 };
  function toSeconds(t) {
    const s = String(t).replace(/\s/g, '').replace(/[;.]/g, ':');
    let m;
    if ((m = s.match(/^(\d{1,2}):(\d{2})$/)) && +m[2] < 60) return +m[1] * 60 + +m[2];
    if ((m = s.match(/^(\d)(\d{2})$/)) && +m[2] < 60) return +m[1] * 60 + +m[2];
    if (/^\d{1,2}$/.test(s)) return +s;
    return null;
  }
  function checkJanus(now) {
    const g = readRoiImg(S.janus, '야누스 영역');
    if (!g) return;
    const res = GlyphOCR.read(glyphs.janus, g.img, 'yellow');
    jn.text = res.text; jn.unknown = res.unknown;
    const sec = res.unknown ? null : toSeconds(res.text);
    jn.sec = sec;
    const t = now / 1000;
    if (sec != null && sec > 0 && sec <= 600) {
      const est = t + sec;
      if (jn.endAt == null || est > jn.endAt + 5) {
        if (jn.pending != null && Math.abs(est - jn.pending) <= 2) {
          jn.ends = [jn.pending, est]; jn.endAt = est; jn.pending = null; jn.alerted = false;
          log(`솔 야누스 확인 (남은 시간 ${fmtRemain(sec * 1000)})`);
        } else jn.pending = est;
      } else if (Math.abs(est - jn.endAt) <= 4) {
        jn.ends.push(est);
        while (jn.ends.length > 15) jn.ends.shift();
        const so = [...jn.ends].sort((a, b) => a - b);
        jn.endAt = so[Math.floor(so.length / 2)];
      }
    }
  }
  function tickJanus(now) {
    if (S.janus.enabled && jn.endAt != null) {
      const left = jn.endAt - now / 1000;
      if (!jn.alerted && left <= S.janus.lead && left > -3) {
        jn.alerted = true;
        fireAlert('janus', 'janus', `솔 야누스가 곧 꺼져요 (${Math.max(0, Math.round(left))}초)`, { force: true });
      }
      if (left <= -10) { jn.endAt = null; jn.ends = []; }
    }
    const el = $('janusStat');
    if (!S.janus.enabled) el.textContent = '꺼짐';
    else if (!S.janus.roi) el.textContent = '영역을 지정해 주세요';
    else if (!GlyphOCR.known(glyphs.janus).length) el.textContent = '숫자 모양을 먼저 학습시켜 주세요';
    else {
      const read = jn.text ? `읽음 "${jn.text}"${jn.unknown ? ` (모르는 글자 ${jn.unknown}개)` : ''}` : '숫자 안 보임';
      el.textContent = jn.endAt != null ? `${read} · 끝까지 ${fmtRemain((jn.endAt - now / 1000) * 1000)}` : read;
    }
  }

  // ───────────────────────── 경험치 기록 ─────────────────────────
  const xp = { last: 0, lastRaw: null, prev: null, level: 0, drop: 0, series: [], fail: 0, text: '', lastLog: 0, pct: null };
  function resetExp() {
    Object.assign(xp, { lastRaw: null, prev: null, level: 0, drop: 0, series: [], fail: 0, text: '', lastLog: 0, pct: null });
    updExp(Date.now());
  }
  // 막대 길이: 세로 가운데 줄들의 열별 중앙값 색을 [채운 부분 | 빈 부분] 두 덩어리로 가장 잘 나누는 위치
  function readExpBar(img) {
    const { width: w, height: h, data: d } = img;
    if (w < 20) return null;
    const y0 = Math.floor(h * 0.2), y1 = Math.max(y0 + 1, Math.ceil(h * 0.8));
    const cols = new Float64Array(w * 3);
    const tmp = [[], [], []];
    for (let x = 0; x < w; x++) {
      tmp[0].length = tmp[1].length = tmp[2].length = 0;
      for (let y = y0; y < y1; y++) { const j = (y * w + x) * 4; tmp[0].push(d[j]); tmp[1].push(d[j + 1]); tmp[2].push(d[j + 2]); }
      for (let c = 0; c < 3; c++) { const a = tmp[c].sort((p, q) => p - q); cols[x * 3 + c] = a[a.length >> 1]; }
    }
    const S1 = new Float64Array((w + 1) * 3), S2 = new Float64Array(w + 1);
    for (let x = 0; x < w; x++) {
      let sq = 0;
      for (let c = 0; c < 3; c++) { const v = cols[x * 3 + c]; S1[(x + 1) * 3 + c] = S1[x * 3 + c] + v; sq += v * v; }
      S2[x + 1] = S2[x] + sq;
    }
    const sse = (a, b) => { // [a, b)
      const n = b - a;
      if (n <= 0) return 0;
      let s = S2[b] - S2[a];
      for (let c = 0; c < 3; c++) { const m = S1[b * 3 + c] - S1[a * 3 + c]; s -= (m * m) / n; }
      return s;
    };
    const all = sse(0, w);
    let best = Infinity, bk = 0;
    for (let k = 1; k < w; k++) { const v = sse(0, k) + sse(k, w); if (v < best) { best = v; bk = k; } }
    const conf = all > 1e-6 ? 1 - best / all : 0;
    if (conf < 0.6) return null;
    return { pct: (bk / w) * 100, conf };
  }
  function parseExpText(t) {
    const m = t.match(/(\d{1,2}\.\d+)%/) || t.match(/(\d{1,2}\.\d+)/) || t.match(/(\d{1,2})%/);
    if (!m) return null;
    const v = parseFloat(m[1]);
    return v >= 0 && v < 100 ? v : null;
  }
  function checkExp(now) {
    const g = readRoiImg(S.exp, '경험치 영역');
    if (!g) return;
    let pct = null;
    if (S.exp.mode === 'text') {
      const r = GlyphOCR.read(glyphs.exp, g.img, 'white');
      xp.text = r.text;
      pct = r.unknown ? null : parseExpText(r.text);
    } else {
      const b = readExpBar(g.img);
      xp.text = b ? `막대 ${b.pct.toFixed(2)}%` : '막대를 못 읽음';
      pct = b && b.pct;
    }
    if (pct == null) { xp.fail++; updExp(now); return; }
    // 두 번 연속 비슷하게 읽혀야 인정 (잘못 읽은 값 걸러내기)
    const ok = xp.lastRaw != null && Math.abs(pct - xp.lastRaw) <= 1.0;
    xp.lastRaw = pct;
    if (!ok) { updExp(now); return; }
    xp.fail = 0;
    if (xp.prev != null) {
      const d = pct - xp.prev;
      if (d < -50) { xp.level += 100; log('레벨 업!', 'ok'); }
      else if (d < -0.3) { if (++xp.drop < 3) { updExp(now); return; } } // 3번 이어지면 인정 (사망 등)
    }
    xp.drop = 0; xp.prev = pct; xp.pct = pct;
    xp.series.push([now, pct + xp.level]);
    while (xp.series.length && now - xp.series[0][0] > 12 * 3600000) xp.series.shift();
    if (xp.series.length > 1 && now - xp.lastLog >= 600000 && now - xp.series[0][0] >= 600000) {
      xp.lastLog = now;
      const st = expStats(now);
      log(`경험치 기록: ${fmtDur(st.elapsed)} 동안 +${st.gained.toFixed(3)}% (시간당 ${st.rate.toFixed(2)}%)`, 'ok');
    }
    updExp(now);
  }
  const fmtDur = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}시간 ${m}분` : `${m}분 ${s % 60}초`;
  };
  function expStats(now) {
    const sr = xp.series;
    if (sr.length < 2) return null;
    const [t0, v0] = sr[0], [t1, v1] = sr[sr.length - 1];
    const elapsed = t1 - t0, gained = v1 - v0;
    const rate = elapsed > 0 ? (gained / elapsed) * 3600000 : 0;
    let recent = null;
    const from = sr.find(([t]) => t >= now - 600000);
    if (from && t1 - from[0] >= 120000) recent = ((v1 - from[1]) / (t1 - from[0])) * 3600000;
    return { elapsed, gained, rate, recent };
  }
  function updExp(now) {
    const tb = $('expTable');
    if (!tb) return;
    const rows = [];
    if (!S.exp.enabled) rows.push(['상태', '꺼짐']);
    else if (!S.exp.roi) rows.push(['상태', '영역을 지정해 주세요']);
    else if (S.exp.mode === 'text' && !GlyphOCR.known(glyphs.exp).length) rows.push(['상태', '숫자 모양을 먼저 학습시켜 주세요']);
    else {
      rows.push(['지금 읽은 값', xp.text || '-']);
      if (xp.fail >= 3) rows.push(['상태', `${xp.fail}번 연속 못 읽음`]);
      if (xp.pct != null) rows.push(['현재', `${xp.pct.toFixed(S.exp.mode === 'text' ? 3 : 2)}%`]);
      const st = expStats(now);
      if (st) {
        rows.push(['기록 시간', fmtDur(st.elapsed)]);
        rows.push(['얻은 경험치', `+${st.gained.toFixed(3)}%`]);
        if (st.elapsed >= 60000) {
          rows.push(['시간당', `${st.rate.toFixed(2)}%`]);
          if (st.recent != null) rows.push(['최근 10분 기준 시간당', `${st.recent.toFixed(2)}%`]);
          const r = st.recent != null && st.recent > 0 ? st.recent : st.rate;
          if (r > 0 && xp.pct != null) rows.push(['레벨 업까지', `약 ${fmtDur(((100 - xp.pct) / r) * 3600000)}`]);
        }
      } else rows.push(['기록', '두 번 이상 읽으면 계산을 시작해요']);
    }
    const esc = (v) => String(v).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    tb.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('');
  }

  // ───────────────────────── 타이머 ─────────────────────────
  const timerWarned = new Set();
  const timerEls = new Map();
  const fmtRemain = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return h ? `${h}:${pad2(m)}:${pad2(ss)}` : `${pad2(m)}:${pad2(ss)}`;
  };
  function startTimer(t) {
    timerRun[t.id] = Date.now() + t.minutes * 60000;
    timerWarned.delete(t.id);
    saveTimerRun();
    log(`타이머 시작: ${t.name} (${t.minutes}분)`);
  }
  function stopTimer(t) { delete timerRun[t.id]; timerWarned.delete(t.id); saveTimerRun(); }

  function tickTimers(now) {
    let changed = false;
    for (const t of S.timers) {
      const end = timerRun[t.id];
      if (!end) continue;
      const remain = end - now;
      if (t.warn && t.minutes > 1 && remain <= 60000 && remain > 0 && !timerWarned.has(t.id)) {
        timerWarned.add(t.id);
        speak(`${t.name} 1분 남았어요`);
        log(`${t.name} 1분 남았어요`);
      }
      if (remain <= 0) {
        fireAlert('timer', `timer:${t.id}`, `${t.name} 끝났어요`, { force: true, speak: `${t.name} 끝났어요` });
        if (t.repeat) { timerRun[t.id] = now + t.minutes * 60000; timerWarned.delete(t.id); } else delete timerRun[t.id];
        changed = true;
      }
    }
    if (changed) saveTimerRun();
    for (const t of S.timers) {
      const el = timerEls.get(t.id);
      if (!el) continue;
      const end = timerRun[t.id];
      el.remain.textContent = end ? fmtRemain(end - now) : fmtRemain(t.minutes * 60000);
      el.remain.style.color = end ? '' : 'var(--muted)';
      el.toggle.textContent = end ? '정지' : '시작';
    }
  }

  function renderTimers() {
    const box = $('timerList');
    box.innerHTML = '';
    timerEls.clear();
    for (const t of S.timers) {
      const card = document.createElement('div');
      card.className = 'card timer';
      card.innerHTML = `
        <div class="row"><input type="text" data-k="name" class="grow"><span class="remain"></span></div>
        <div class="row"><input type="number" min="0.5" max="600" step="0.5" data-k="minutes" style="width:64px">분
          <label><input type="checkbox" data-k="repeat"> 반복</label>
          <label><input type="checkbox" data-k="warn"> 1분 전 알림</label></div>
        <div class="row"><button class="small primary" data-act="toggle">시작</button><button class="small" data-act="reset">초기화</button><button class="small danger" data-act="del">삭제</button></div>`;
      for (const inp of card.querySelectorAll('[data-k]')) {
        const k = inp.dataset.k;
        if (inp.type === 'checkbox') inp.checked = !!t[k]; else inp.value = t[k];
        inp.addEventListener('change', () => {
          let v = inp.type === 'checkbox' ? inp.checked : inp.value;
          if (inp.type === 'number') { v = Number(v); if (!Number.isFinite(v) || v <= 0) return; }
          t[k] = v;
          saveSettings();
        });
      }
      const toggle = card.querySelector('[data-act=toggle]');
      toggle.onclick = () => { ensureAudio(); if (timerRun[t.id]) stopTimer(t); else startTimer(t); tickTimers(Date.now()); };
      card.querySelector('[data-act=reset]').onclick = () => { if (timerRun[t.id]) startTimer(t); tickTimers(Date.now()); };
      card.querySelector('[data-act=del]').onclick = () => {
        if (!confirm(`타이머 "${t.name}"을(를) 지울까요?`)) return;
        S.timers = S.timers.filter((x) => x.id !== t.id);
        stopTimer(t); saveSettings(); renderTimers();
      };
      timerEls.set(t.id, { remain: card.querySelector('.remain'), toggle });
      box.appendChild(card);
    }
    tickTimers(Date.now());
  }

  // ───────────────────────── 알림 ─────────────────────────
  const KINDS = {
    lie: { name: '거짓말 탐지기', sound: 'siren', speak: '거짓말 탐지기가 떴어요', prio: 3, every: 1600 },
    rune: { name: '룬', sound: 'chime', speak: '룬이 생겼어요', prio: 2, every: 2500 },
    user: { name: '다른 유저', sound: 'beep2', speak: '다른 유저가 들어왔어요', prio: 2, every: 2500 },
    tpl: { name: '이미지 감지', sound: 'beep3', speak: null, prio: 2, every: 2500 },
    janus: { name: '솔 야누스', sound: 'bell', speak: '솔 야누스가 곧 꺼져요', prio: 2, every: 2500 },
    timer: { name: '타이머', sound: 'soft', speak: null, prio: 1, every: 0 },
    system: { name: '끊김·멈춤', sound: 'beep3', speak: null, prio: 2, every: 2500 },
    // PC 감시 멈춤 (사용자 12-08): 약하게 한 번만. 거탐·룬 알림 중이면 그걸 덮지 않아요(우선순위 낮음)
    watch: { name: '감시 멈춤', sound: 'soft', speak: '게임 화면이 안 보여요', prio: 1, every: 0 },
  };
  let cur = null;
  const lastFired = new Map();
  const openNotifs = new Set();
  const baseTitle = document.title;

  let actx = null;
  function ensureAudio() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { /* 무시 */ }
  }
  // 알림 소리 크게 (사용자 12-09 "노트북으로만 할 땐 알림 소리 크게 좀 하고 PC도"): 모든 효과음을 한 곳으로 모아
  // LOUD.BOOST 배로 키운 뒤 압축기(리미터처럼)로 눌러요. 소리가 찢어지지 않으면서, 줄어들던 끝부분이 커져 전체가 더 크게 들려요.
  // (윈도우 소리 크기는 이 페이지가 바꿀 수 없어요)
  const LOUD = { BOOST: 2.5 };
  function buildOut(ctx) {
    const g = ctx.createGain(), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8; comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.002; comp.release.value = 0.2;
    g.gain.value = LOUD.BOOST;
    g.connect(comp).connect(ctx.destination);
    return g;
  }
  let outChain = null;
  function outNode() {
    if (!S.alerts.loud) return actx.destination;
    if (!outChain) outChain = buildOut(actx);
    return outChain;
  }
  function tone(type, freq, t0, dur, vol) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.setValueAtTime(vol, Math.max(t0 + 0.011, t0 + dur - 0.03));
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    o.connect(g).connect(outNode());
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  const SOUNDS = {
    siren: (t, v) => { for (let i = 0; i < 6; i++) tone('square', i % 2 ? 660 : 880, t + i * 0.22, 0.2, v * 0.3); },
    chime: (t, v) => { [1046, 1318, 1568].forEach((f, i) => tone('sine', f, t + i * 0.16, 0.3, v * 0.8)); },
    beep2: (t, v) => { tone('triangle', 740, t, 0.15, v); tone('triangle', 740, t + 0.25, 0.15, v); },
    beep3: (t, v) => { for (let i = 0; i < 3; i++) tone('square', 988, t + i * 0.18, 0.1, v * 0.3); },
    bell: (t, v) => { tone('sine', 880, t, 0.18, v * 0.8); tone('sine', 1175, t + 0.2, 0.3, v * 0.8); tone('sine', 880, t + 0.6, 0.18, v * 0.8); tone('sine', 1175, t + 0.8, 0.3, v * 0.8); },
    soft: (t, v) => { tone('sine', 660, t, 0.25, v * 0.8); tone('sine', 880, t + 0.25, 0.35, v * 0.8); },
  };
  // 예전 PowerShell 알리미 효과음 (New-BeepWav 와 같은 공식: 사인파 + 2배음, 종처럼 줄어듦)
  // 음 하나 = [시작Hz, 끝Hz, 길이ms, 뒤쉼ms]. 끝의 쉼까지가 한 번 울리는 길이예요.
  const MINE_NOTES = {
    lieMine: [[1318.5, 1318.5, 170, 60], [1318.5, 1318.5, 170, 60], [1318.5, 1318.5, 170, 60], [1760, 1760, 320, 240]], // 띵띵띵-띵
    runeMine: [[1046.5, 1046.5, 180, 30], [1568, 1568, 320, 470]], // 띵-동
    lieSoon: [[1318.5, 1318.5, 170, 60]], // 띵 (거탐 소리의 첫 음 하나)
  };
  const mineBufs = {};
  function mineBuffer(name) {
    if (mineBufs[name]) return mineBufs[name];
    const rate = actx.sampleRate, notes = MINE_NOTES[name], ramp = (220 * rate) / 44100;
    let total = 0;
    for (const n of notes) total += Math.floor((rate * n[2]) / 1000) + Math.floor((rate * n[3]) / 1000);
    const buf = actx.createBuffer(1, total, rate);
    const d = buf.getChannelData(0);
    let o = 0;
    for (const n of notes) {
      const count = Math.floor((rate * n[2]) / 1000);
      let ph = 0;
      for (let i = 0; i < count; i++) {
        ph += (2 * Math.PI * (n[0] + ((n[1] - n[0]) * i) / count)) / rate;
        const w = Math.sin(ph) * 0.85 + Math.sin(2 * ph) * 0.15;
        const env = Math.min(1, i / ramp) * Math.min(1, (count - i) / ramp) * Math.exp((-2.5 * i) / count);
        d[o++] = 0.9 * w * env;
      }
      o += Math.floor((rate * n[3]) / 1000);
    }
    mineBufs[name] = buf;
    return buf;
  }
  function playBuffer(name, t, v) {
    const src = actx.createBufferSource(), g = actx.createGain();
    src.buffer = mineBuffer(name);
    g.gain.value = v;
    src.connect(g).connect(outNode());
    src.start(t);
  }
  // 시험용: 예전 알리미 소리 하나를 소리 없이 그려서 크기(최고·평균)를 재요. loud=크게 키우기 켬
  window.__maSoundLevel = async (name, loud) => {
    ensureAudio();
    const rate = actx.sampleRate, buf = mineBuffer(name);
    const oc = new OfflineAudioContext(1, buf.length + Math.round(rate * 0.3), rate);
    const s = oc.createBufferSource(), g = oc.createGain();
    s.buffer = buf; g.gain.value = Number(S.alerts.volume) || 0;
    s.connect(g).connect(loud ? buildOut(oc) : oc.destination);
    s.start(0);
    const d = (await oc.startRendering()).getChannelData(0);
    let pk = 0, ss = 0, n = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; if (a > 1e-4) { ss += a * a; n++; } }
    return { peak: Math.round(pk * 1000) / 1000, rms: Math.round(Math.sqrt(ss / Math.max(1, n)) * 1000) / 1000 };
  };
  SOUNDS.lieMine = (t, v) => playBuffer('lieMine', t, v);
  SOUNDS.runeMine = (t, v) => playBuffer('runeMine', t, v);
  SOUNDS.lieSoon = (t, v) => playBuffer('lieSoon', t, v);
  // 내 소리 파일 (거탐·룬). 브라우저에만 저장돼요 (ma.sounds)
  let mySounds = store.get('ma.sounds', {});
  if (!isPlainObj(mySounds)) mySounds = {};
  const myBufs = {};
  async function decodeMySound(kind) {
    const f = mySounds[kind];
    if (!f || !f.dataUrl) { delete myBufs[kind]; return; }
    ensureAudio();
    if (!actx) return;
    try {
      const ab = await (await fetch(f.dataUrl)).arrayBuffer();
      myBufs[kind] = await actx.decodeAudioData(ab);
    } catch (e) { delete myBufs[kind]; log(`소리 파일을 읽지 못했어요: ${f.name}`, 'warn'); }
  }
  function playMine(kind, t, v) {
    const buf = myBufs[kind];
    if (!buf) return;
    const src = actx.createBufferSource(), g = actx.createGain();
    src.buffer = buf; g.gain.value = v;
    src.connect(g).connect(outNode());
    src.start(t);
  }
  SOUNDS.lieFile = (t, v) => playMine('lie', t, v);
  SOUNDS.runeFile = (t, v) => playMine('rune', t, v);
  // 효과음 묶음: mine = 예전 알리미 소리(거탐·룬), new = 새 소리, files = 내 소리 파일, none = 효과음 끄기(음성만)
  const soundOf = (kind) => {
    const set = S.alerts.soundSet;
    if (set === 'none') return null;
    if (kind === 'lie' || kind === 'rune') {
      if (set === 'files' && myBufs[kind]) return `${kind}File`;
      if (set === 'mine' || set === 'files') return `${kind}Mine`;
    }
    return KINDS[kind].sound;
  };
  const everyOf = (kind) => {
    const name = soundOf(kind);
    if (!name) return 0;
    if (name.endsWith('File')) return Math.max(800, Math.round(myBufs[kind].duration * 1000)); // 예전처럼 끊김 없이 반복
    if (name.endsWith('Mine')) return MINE_NOTES[name].reduce((a, n) => a + n[2] + n[3], 0);
    return KINDS[kind].every;
  };
  function updMySoundState() {
    const el = $('mySoundState');
    if (!el) return;
    el.textContent = ['lie', 'rune'].map((k) => `${k === 'lie' ? '거탐' : '룬'}: ${mySounds[k] ? mySounds[k].name : '없음'}`).join(' · ');
  }
  function setMySound(kind, file) {
    if (!file) return;
    if (file.size > 1500000) { log('소리 파일이 너무 커요 (1.5MB 이하로 해 주세요)', 'warn'); return; }
    const rd = new FileReader();
    rd.onload = async () => {
      mySounds[kind] = { name: file.name, dataUrl: rd.result };
      if (!store.set('ma.sounds', mySounds)) { delete mySounds[kind]; return; }
      await decodeMySound(kind);
      updMySoundState();
      if (myBufs[kind]) { log(`${kind === 'lie' ? '거탐' : '룬'} 소리 파일: ${file.name}`, 'ok'); playSound(`${kind}File`); }
    };
    rd.readAsDataURL(file);
  }

  // ── 화면 테두리 깜빡임 (start.bat 이 띄우는 flash.ps1 도우미가 게임 위에 그려요) ──
  let flashOk = false, shotOk = false;
  // PC 의 우리 서버(serve.ps1, localhost)로 열었을 때만 쓰는 기능들: 테두리 깜빡임·사진 파일 저장·단축키·모델 업데이트.
  // 웹사이트(깃허브 페이지)로 열면 PC 에 우리 프로그램이 없으니 아예 묻지 않아요.
  const LOCAL_SERVER = location.protocol !== 'file:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (!LOCAL_SERVER) document.documentElement.classList.add('web'); // 웹사이트에선 안 되는 설정 칸(.localOnly)을 숨겨요 (사용자 12-19)
  async function checkFlash() {
    const el = $('flashState'), el2 = $('shotState');
    if (location.protocol === 'file:') { el.textContent = 'start.bat으로 열어야 돼요'; el2.textContent = 'start.bat으로 열어야 돼요'; return; }
    if (!LOCAL_SERVER) {
      const off = '웹사이트 버전에는 없어요';
      el.textContent = off; el2.textContent = off;
      const hs = $('hotkeyState'); if (hs) hs.textContent = off;
      return;
    }
    try {
      const st = await (await fetch('status', { cache: 'no-store' })).json();
      flashOk = !!st.flash; shotOk = !!st.shots; hotkeyOk = !!st.hotkey;
      const hs = $('hotkeyState');
      if (hs) hs.textContent = hotkeyOk ? '사용 가능 (Ctrl + Alt 1초 꾹)' : '윈도우에서 start.bat으로 열었을 때만 돼요';
      el.textContent = flashOk ? '사용 가능' : '윈도우에서 start.bat으로 열었을 때만 돼요';
      el2.textContent = shotOk ? `저장 위치: ${st.shotDir || '거탐기록'} (최근 ${st.keep || 40}장)` : '사용 불가';
    } catch (e) { flashOk = false; shotOk = false; el.textContent = '확인 못 함'; el2.textContent = '확인 못 함'; }
  }
  // ── 모델 업데이트 (update.ps1): 서버가 켜질 때 확인해요. 새 모델을 받으면 새로고침 없이 바로 바꿔 써요 ──
  const upd = { last: 0, modelsAt: Date.now(), seenAt: 0 };
  const updWhen = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${hms(d).slice(0, 5)}`; };
  function updText(st) {
    if (!st || st.state === 'none') return '아직 확인 안 함';
    if (st.state === 'off') return '꺼짐 (update.json 에 주소 없음)';
    const when = st.at ? updWhen(st.at) : '';
    const got = (st.changed || []).filter((n) => /\.onnx$/.test(n));
    if (st.state === 'ok') return got.length ? `${when} 새 모델 받음: ${got.join(', ')}` : `${when} 확인, 최신이에요`;
    return `${when} 일부 실패: ${st.msg || ''}`;
  }
  async function pollUpdate(now, force) {
    if (!LOCAL_SERVER) { const el = $('updState'); if (el && force) el.textContent = '웹사이트 버전은 늘 최신이에요'; return; }
    if (!force && now - upd.last < 60000) return;
    upd.last = now;
    let st;
    try { st = await (await fetch('update/status', { cache: 'no-store' })).json(); } catch (e) { return; }
    const el = $('updState');
    if (el) el.textContent = updText(st);
    if (!st || !st.at || st.at === upd.seenAt) return;
    upd.seenAt = st.at;
    const got = (st.changed || []).some((n) => /\.(onnx|json)$/.test(n));
    if (got && st.at > upd.modelsAt) {
      upd.modelsAt = Date.now();
      modelListP = null;
      yolo.hits = 0; yolo.active = false;
      initYolo(); initYoloExtra(); checkLieModels();
      log(`새 거탐 모델을 받아서 바로 바꿨어요 (${(st.changed || []).join(', ')})`, 'ok');
    }
  }

  // ── 게임 중 단축키 Ctrl + Alt 1초 꾹 (start.bat 이 띄우는 hotkey.ps1 도우미가 누른 횟수를 세요) ──
  // 누르면 지금 게임 화면을 '놓친 거탐'으로 1.5초 간격 3장 저장하고, 짧은 확인음을 내요.
  let hotkeyOk = false;
  const hk = { seq: null, last: 0, busy: false, saving: false };
  async function pollHotkey(now) {
    if (!hotkeyOk || hk.busy || now - hk.last < 1000) return;
    hk.last = now; hk.busy = true;
    try {
      const n = Number((await (await fetch('hotkey', { cache: 'no-store' })).text()).trim()) || 0;
      if (hk.seq != null && n > hk.seq) onHotkey();
      hk.seq = n;
    } catch (e) { /* 서버가 잠깐 없을 때는 다음에 다시 봐요 */ } finally { hk.busy = false; }
  }
  async function onHotkey() {
    if (hk.saving) return;
    if (src.mode !== 'share') { log('단축키를 눌렀지만 화면 공유 중이 아니에요 (HK)', 'warn'); return; }
    hk.saving = true;
    playSound('soft');
    log('단축키: 놓친 거탐 화면 저장 시작 (HK)', 'ok');
    let saved = 0;
    try {
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise((r) => setTimeout(r, 1500));
        if (src.mode !== 'share') break;
        const id = await saveSample('frame', 'lie_missed', frameBlob(), { best: yolo.last ? yolo.last.best : null, w: src.w, h: src.h, hotkey: true });
        if (id != null) saved++;
        if (i === 0) saveShotFile('missed');
      }
    } finally { hk.saving = false; }
    log(`단축키: 놓친 거탐 화면 ${saved}장 저장 (HK)`, 'ok');
  }

  // 거탐 알림 순간의 화면을 앱 폴더의 거탐기록에 jpg 로 남겨요 (예전 알리미처럼 최근 40장)
  async function saveShotFile(kind, boxes) {
    if (!S.alerts.saveShot || !shotOk || src.mode === 'none' || !src.w) return;
    const c = document.createElement('canvas');
    c.width = src.w; c.height = src.h;
    const x = c.getContext('2d');
    x.drawImage(fc, 0, 0);
    if (boxes && boxes.length) {
      x.strokeStyle = '#ff2020'; x.lineWidth = Math.max(3, Math.round(src.w / 640));
      for (const b of boxes) if (b) x.strokeRect(b.x, b.y, b.w, b.h);
    }
    const blob = await canvasToBlob(c, 'image/jpeg', 0.85);
    if (!blob) return;
    try {
      const r = await fetch(`shot?kind=${encodeURIComponent(kind)}`, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
      if (!r.ok) log(`거탐 화면 저장 실패 (${r.status})`, 'warn');
    } catch (e) { log('거탐 화면 저장 실패', 'warn'); }
  }
  function requestFlash(kind, sec) {
    if (!flashOk) return;
    fetch('flash', { method: 'POST', body: `${kind} ${sec}`, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
  }

  // ───── 다른 모니터에 큰 알림 창 (책상: 메인 컴 서브 모니터, 사용자 12-01) ─────
  // 크롬은 테두리만 투명하게 띄울 수 없어서, 고른 모니터 크기의 창을 띄우고 가장자리를 번쩍이게 하고
  // 가운데에는 알리미가 받고 있는 지금 게임 화면을 그대로 그려요. 클릭·스페이스면 닫히고 알림도 확인돼요.
  // 감지할 때는 사용자가 누른 게 아니라서 팝업이 막히지 않아야 해요(메인 컴 바로가기의 크롬 옵션 --disable-popup-blocking).
  // 다른 모니터에 놓으려면 크롬 '창 관리' 권한이 필요해요('화면 목록' 버튼 한 번). 권한이 없으면 알리미 창이 있는 모니터에 떠요.
  const aw = { win: null, timer: 0 };
  // 크롬 '창 관리' 권한 상태 (granted | prompt | denied | unsupported). 준비 상태에 '허용하기' 버튼을 보여 주려고 기억해요
  const winPerm = { state: '' };
  (async () => {
    try {
      const st = await navigator.permissions.query({ name: 'window-management' });
      winPerm.state = st.state;
      st.onchange = () => { winPerm.state = st.state; if (st.state === 'granted') fillPopupScreens(false); };
    } catch (e) { winPerm.state = 'unsupported'; }
  })();
  const screenKey = (s) => `${s.label || '화면'} ${s.width}×${s.height} (${s.left},${s.top})`;
  async function screenDetailsIfAllowed(ask) {
    if (!('getScreenDetails' in window)) return null;
    try {
      if (!ask) {
        const st = await navigator.permissions.query({ name: 'window-management' });
        if (st.state !== 'granted') return null;
      }
      return await window.getScreenDetails();
    } catch (e) { return null; }
  }
  async function pickAlertScreen() {
    const sd = await screenDetailsIfAllowed(false);
    if (!sd) return window.screen;
    const want = S.alerts.popup && S.alerts.popup.screen;
    return (want && sd.screens.find((x) => screenKey(x) === want)) || sd.screens.find((x) => !x.isPrimary) || sd.currentScreen;
  }
  function buildAlertWin(w) {
    const d = w.document;
    d.open();
    d.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>알림</title><style>
html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:'Malgun Gothic',sans-serif;cursor:pointer}
#cv{position:absolute;left:30px;top:30px;width:calc(100% - 60px);height:calc(100% - 60px);object-fit:contain}
#fr{position:absolute;inset:0;border:30px solid #f22;box-sizing:border-box;animation:fl .5s steps(1) infinite;pointer-events:none}
body.rune #fr{animation-name:fr}
@keyframes fl{0%{border-color:#ff2222}50%{border-color:#ffdd00}}
@keyframes fr{0%{border-color:#aa44ff}50%{border-color:#44ccff}}
#msg{position:absolute;left:50%;top:50px;transform:translateX(-50%);max-width:86%;text-align:center;background:rgba(0,0,0,.72);color:#fff;font-size:clamp(22px,3.4vw,56px);font-weight:700;padding:10px 30px;border-radius:14px}
#hint{position:absolute;left:50%;bottom:50px;transform:translateX(-50%);background:rgba(0,0,0,.6);color:#ddd;font-size:20px;padding:6px 18px;border-radius:10px}
</style></head><body><canvas id="cv"></canvas><div id="fr"></div><div id="msg"></div><div id="hint">클릭하거나 스페이스를 누르면 닫혀요</div></body></html>`);
    d.close();
    const done = () => { if (cur) ackAlert(); else closeAlertWin(); };
    d.addEventListener('click', done);
    d.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(); } });
    w.addEventListener('beforeunload', () => { if (aw.win === w) { clearInterval(aw.timer); aw.win = null; } });
  }
  function drawAlertWin() {
    const w = aw.win;
    if (!w || w.closed) { clearInterval(aw.timer); aw.win = null; return; }
    try {
      if (src.mode === 'none' || !src.w) return;
      const cv = w.document.getElementById('cv');
      if (cv.width !== src.w || cv.height !== src.h) { cv.width = src.w; cv.height = src.h; }
      cv.getContext('2d').drawImage(fc, 0, 0);
    } catch (e) { /* 창이 닫히는 중 */ }
  }
  async function openAlertWin(kind, msg) {
    const s = await pickAlertScreen();
    const L = s.availLeft != null ? s.availLeft : (s.left || 0);
    const T = s.availTop != null ? s.availTop : (s.top || 0);
    const W = s.availWidth || s.width, H = s.availHeight || s.height;
    let w = aw.win && !aw.win.closed ? aw.win : null;
    if (!w) {
      w = window.open('', 'ma-alert-win', `popup=yes,left=${L},top=${T},width=${W},height=${H}`);
      if (!w) { log('큰 알림 창이 막혔어요 (팝업 차단). 메인 컴 바로가기로 열었는지 봐 주세요', 'warn'); return false; }
      buildAlertWin(w);
    }
    // 크롬 옵션이나 이전 크기 때문에 다른 크기로 열릴 수 있어서, 매번 고른 모니터 크기·위치로 다시 맞춰요
    try { w.moveTo(L, T); w.resizeTo(W, H); } catch (e) { /* 무시 */ }
    aw.win = w;
    w.document.body.className = kind === 'rune' ? 'rune' : 'lie';
    w.document.getElementById('msg').textContent = msg;
    w.document.title = msg; // 크롬 창 맨 위 바는 못 없애서(크롬 보안), 바 글자라도 알림 문구로
    try { w.focus(); } catch (e) { /* 무시 */ }
    clearInterval(aw.timer);
    aw.timer = setInterval(drawAlertWin, 200);
    drawAlertWin();
    return true;
  }
  function closeAlertWin() {
    clearInterval(aw.timer);
    if (aw.win && !aw.win.closed) { try { aw.win.close(); } catch (e) { /* 무시 */ } }
    aw.win = null;
  }
  async function fillPopupScreens(ask) {
    const sel = $('popupScreen');
    if (!sel) return;
    const sd = await screenDetailsIfAllowed(ask);
    sel.innerHTML = '';
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
    add('', '자동 (주 모니터가 아닌 화면)');
    if (sd) for (const s of sd.screens) add(screenKey(s), `${screenKey(s)}${s.isPrimary ? ' · 주 모니터' : ''}`);
    else if (ask) log('크롬 창 관리 권한이 없어서 화면 목록을 못 읽었어요. 알리미 창이 있는 모니터에 떠요', 'warn');
    sel.value = (S.alerts.popup && S.alerts.popup.screen) || '';
    if (sel.value !== ((S.alerts.popup && S.alerts.popup.screen) || '')) sel.value = '';
  }

  function playSound(name) {
    if (!name) return;
    ensureAudio();
    if (!actx || !SOUNDS[name]) return;
    const v = Number(S.alerts.volume) || 0;
    if (v <= 0) return;
    try { SOUNDS[name](actx.currentTime + 0.02, v); } catch (e) { /* 무시 */ }
  }

  let koVoice = null;
  function pickVoice() {
    try { koVoice = speechSynthesis.getVoices().find((v) => /ko/i.test(v.lang)) || null; } catch (e) { koVoice = null; }
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speak(text) {
    if (!S.alerts.tts || !text || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      if (koVoice) u.voice = koVoice;
      u.volume = clamp(Number(S.alerts.volume) || 0, 0, 1);
      speechSynthesis.speak(u);
    } catch (e) { /* 무시 */ }
  }

  function showNotification(kind, key, msg) {
    if (!S.alerts.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const n = new Notification('알리미', { body: msg, tag: key, renotify: true, requireInteraction: kind === 'lie' });
      n.onclick = () => { try { window.focus(); } catch (e) { /* 무시 */ } ackAlert(); n.close(); };
      n.onclose = () => openNotifs.delete(n);
      openNotifs.add(n);
    } catch (e) { /* 무시 */ }
  }

  function fireAlert(kind, key, msg, opts = {}) {
    const K = KINDS[kind];
    const t = Date.now();
    const cd = (Number(S.alerts.cooldownSec) || 0) * 1000;
    if (!opts.force && cd > 0 && lastFired.has(key) && t - lastFired.get(key) < cd) return false;
    lastFired.set(key, t);
    log(msg, 'alert');
    // 샘플은 알림이 실제로 나갈 때만 저장해요 (재알림 대기 중이면 저장 안 함)
    if (opts.sample) opts.sampleP = opts.sample();
    const shotP = opts.noShot ? null : makeShot(opts.boxes, opts.from);
    if (S.alerts.flash && (kind === 'lie' || kind === 'rune' || kind === 'janus')) requestFlash(kind, Number(S.alerts.flashSec) || 3);
    if (S.alerts.popup && S.alerts.popup.enabled && (kind === 'lie' || kind === 'rune')) openAlertWin(kind, msg);
    const mute = !!opts.silent; // 소리·말하기·윈도우 알림 없이 화면 막대만
    if (cur && K.prio < cur.prio) {
      if (!mute) { playSound(soundOf(kind)); showNotification(kind, key, msg); }
      if (!opts.noPhone) sendPhone(kind, msg, shotP);
      return true;
    }
    const every = mute ? 0 : everyOf(kind);
    cur = { kind, key, msg, prio: K.prio, at: t, until: t + (Number(S.alerts.loopSec) || 20) * 1000, every, next: every ? t + every : Infinity, opts };
    // 거탐·룬 효과음은 시간이 아니라 횟수로: 정확히 alerts.repeat 번(기본 3번) 울려요 (사용자 요청)
    if ((kind === 'lie' || kind === 'rune') && every) cur.left = Math.max(1, Math.round(Number(S.alerts.repeat) || 3)) - 1;
    // 효과음이 다 울리고 나면 알림 창·막대·윈도우 알림이 저절로 닫혀요 (사용자 12-07 "자동으로 닫혀야지").
    // 소리 없는 알림(끊김 안내·소리 끔)은 8초 뒤에 닫혀요. 확인을 누르면 그 전에 바로 닫혀요.
    if (!every) cur.closeAt = t + (!mute && soundOf(kind) ? 2000 : 8000);
    else if (cur.left != null) cur.closeAt = cur.left > 0 ? Infinity : t + every + 400; // 마지막 소리에서 다시 정해요
    else cur.closeAt = cur.until + every + 400;
    $('alertBar').classList.remove('past');
    $('alertMsg').textContent = msg;
    $('alertTime').textContent = hms(new Date(t));
    renderFeedback(kind, opts);
    $('alertBar').hidden = false;
    if (!mute) {
      playSound(soundOf(kind));
      speak(opts.speak || K.speak || msg);
      showNotification(kind, key, msg);
    }
    if (!opts.noPhone) sendPhone(kind, msg, shotP);
    updPip();
    return true;
  }

  // 효과음이 끝나서 저절로 닫힐 때: 큰 알림 창·알림 막대 번쩍임·윈도우 알림은 닫고, 거탐·룬처럼 '맞아요/오알림'을
  // 물을 게 있으면 알리미 창 안에만 차분한 '지난 알림' 줄로 남겨요 (안 눌러도 돼요. 누르면 배우는 데 써요)
  function autoCloseAlert() {
    const c = cur;
    closeAlertWin();
    if (S.alerts.flash && ['lie', 'rune', 'janus'].includes(c.kind)) requestFlash('stop', 1);
    cur = null;
    document.title = baseTitle;
    for (const n of openNotifs) { try { n.close(); } catch (e) { /* 무시 */ } }
    openNotifs.clear();
    if (c.opts && (c.opts.feedback === 'lie' || c.opts.feedback === 'rune') && $('alertFeedback').children.length) {
      $('alertBar').classList.add('past');
      $('alertMsg').textContent = `지난 알림: ${c.msg} — 맞았는지 눌러 주면 배워요`;
    } else {
      $('alertBar').hidden = true;
      $('alertFeedback').innerHTML = '';
    }
    updPip();
  }

  function ackAlert() {
    closeAlertWin();
    $('alertBar').hidden = true;
    $('alertBar').classList.remove('past');
    $('alertFeedback').innerHTML = '';
    if (!cur) return;
    if (S.alerts.flash && ['lie', 'rune', 'janus'].includes(cur.kind)) requestFlash('stop', 1);
    cur = null;
    document.title = baseTitle;
    try { speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
    for (const n of openNotifs) { try { n.close(); } catch (e) { /* 무시 */ } }
    openNotifs.clear();
    updPip();
  }

  function renderFeedback(kind, opts) {
    const box = $('alertFeedback');
    box.innerHTML = '';
    const btn = (text, fn) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = () => { fn(); ackAlert(); };
      box.appendChild(b);
    };
    if (opts.feedback === 'lie') {
      // 알림 뒤에 더 찍은 사진들: 맞아요면 박스 있는 건 정답, 박스 없는 건 '놓친 거탐'(나중에 박스 그리기) / 오알림이면 전부 오알림
      const more = () => (opts.burst && opts.burst.list) || [];
      btn('맞아요', () => {
        relabelSample(opts.sampleP, 'lie_true');
        for (const b of more()) relabelSample(b.p, b.boxes ? 'lie_true' : 'lie_missed');
        log(`거탐 알림: 맞아요로 기록 (사진 ${1 + more().length}장)`, 'ok');
      });
      btn('오알림', () => {
        relabelSample(opts.sampleP, 'lie_false');
        for (const b of more()) relabelSample(b.p, 'lie_false');
        const n = rememberLieFp(opts.boxes, opts.fw, opts.fh);
        log(`거탐 알림: 오알림으로 기록${n ? ` (이 자리 ${n}곳 기억)` : ''}`, 'ok');
      });
    } else if (opts.feedback === 'rune') {
      btn('맞아요', () => {
        relabelSample(opts.sampleP, 'rune_true');
        if (!runeIcon && opts.blobs && opts.blobs[0] && opts.mmImg) learnRuneIcon(opts.mmImg, opts.blobs[0]);
        log('룬 알림: 맞아요로 기록', 'ok');
      });
      btn('오알림(이 자리 무시)', () => {
        relabelSample(opts.sampleP, 'rune_false');
        const pts = (opts.blobs || []).map((b) => [Math.round(b.cx * 10) / 10, Math.round(b.cy * 10) / 10]);
        if (pts.length) {
          const ig = { hash: opts.hash, pts };
          if (mmStream() && opts.roi) {
            // PC: 맵 이름·화면 자리·모양 점수도 같이 기억하고, 지금 울리던 것은 바로 멈춰요 (isIgnored 설명 참고)
            ig.abs = opts.blobs.map((b) => runePos(b, opts.roi).map((v) => Math.round(v * 10) / 10));
            ig.m = Math.round(Math.max(...opts.blobs.map((b) => (b.sh ? b.sh.m : 0))) * 100) / 100;
            runeMute.push({ abs: ig.abs, m: ig.m });
            if (mapNow.cur) ig.sig = sigPack(mapNow.cur);
            Object.assign(mm.rune, { active: false, hits: 0, seen: [] });
          }
          ignoreList.push(ig);
          while (ignoreList.length > 200) ignoreList.shift();
          saveIgnore();
          updIgnoreState();
        }
        log(`룬 알림: 오알림, 이 맵에서 ${pts.length}곳 무시`, 'ok');
      });
    }
  }

  function tickAlerts(now) {
    if (!cur) return;
    if (cur.left != null) {
      if (cur.left > 0 && now >= cur.next) { playSound(soundOf(cur.kind)); cur.left--; cur.next = now + cur.every; if (cur.left === 0) cur.closeAt = now + cur.every + 400; }
    } else if (cur.every && now >= cur.next && now < cur.until) {
      playSound(soundOf(cur.kind));
      cur.next = now + cur.every;
    }
    if (now >= (cur.closeAt || Infinity)) { autoCloseAlert(); return; }
    const on = Math.floor(now / 1000) % 2 === 0;
    document.title = on ? `🔴 ${cur.msg}` : baseTitle;
  }

  // 휴대폰 전송용 스크린샷 (가로 최대 1280, JPEG 0.8, 박스는 빨강)
  const shotC = document.createElement('canvas');
  function makeShot(boxes, from) {
    if (!S.alerts.shot || src.mode === 'none' || !src.w) return null;
    const sc = Math.min(1, 1280 / src.w);
    shotC.width = Math.round(src.w * sc);
    shotC.height = Math.round(src.h * sc);
    const x = shotC.getContext('2d');
    x.drawImage(from || fc, 0, 0, shotC.width, shotC.height);
    if (boxes && boxes.length) {
      x.strokeStyle = '#ff2020';
      x.lineWidth = 3;
      for (const b of boxes) if (b) x.strokeRect(b.x * sc, b.y * sc, b.w * sc, b.h * sc);
    }
    return canvasToBlob(shotC, 'image/jpeg', 0.8);
  }

  const DISCORD_RE = /^https:\/\/([a-z]+\.)?discord(app)?\.com\/api\/webhooks\//;
  async function postForm(url, fd) {
    try {
      const r = await fetch(url, { method: 'POST', body: fd });
      return r.ok ? 'OK' : `실패 ${r.status}`;
    } catch (e) {
      if (e instanceof TypeError) return '전송함(응답 확인 불가)';
      return `실패 ${e && e.message}`;
    }
  }
  async function sendPhone(kind, msg, shotP, force) {
    if (!force && !(S.alerts.phone && S.alerts.phone[kind])) return null;
    const hasD = !!S.alerts.discord, hasT = !!(S.alerts.tgToken && S.alerts.tgChat);
    if (!hasD && !hasT) return null;
    const text = `[알리미] ${msg} (${hms()})`;
    let shot = null;
    try { shot = shotP ? await shotP : null; } catch (e) { shot = null; }
    const res = [];
    if (hasD) {
      if (!DISCORD_RE.test(S.alerts.discord)) res.push('디스코드: 주소 형식이 달라요');
      else {
        const fd = new FormData();
        fd.append('payload_json', JSON.stringify({ content: text }));
        if (shot) fd.append('files[0]', shot, 'screen.jpg');
        res.push(`디스코드: ${await postForm(S.alerts.discord, fd)}`);
      }
    }
    if (hasT) {
      const base = `https://api.telegram.org/bot${encodeURIComponent(S.alerts.tgToken).replace(/%3A/gi, ':')}`;
      const fd = new FormData();
      fd.append('chat_id', S.alerts.tgChat);
      if (shot) { fd.append('caption', text); fd.append('photo', shot, 'screen.jpg'); }
      else fd.append('text', text);
      res.push(`텔레그램: ${await postForm(`${base}/${shot ? 'sendPhoto' : 'sendMessage'}`, fd)}`);
    }
    const out = res.join(' · ');
    $('phoneState').textContent = `${hms()} ${out}`;
    return out;
  }

  function updNotifState() {
    const el = $('notifState');
    if (!('Notification' in window)) { el.textContent = '이 브라우저는 지원 안 함'; return; }
    const p = Notification.permission;
    el.textContent = p === 'granted' ? '허용됨' : p === 'denied' ? '차단됨 (주소창 왼쪽 아이콘에서 바꿔요)' : '아직 안 물어봄';
  }

  // ───────────────────────── 상태 칩 · PiP ─────────────────────────
  let pipWin = null;
  function chipStates() {
    const hasSrc = src.mode !== 'none';
    const out = {};
    // 거탐
    if (!S.lie.enabled) out.lie = ['idle', '꺼짐'];
    else if (yolo.error) out.lie = ['warn', yolo.error === 'file' ? '사용 불가' : yolo.error === 'nomodel' ? '모델 없음' : '모델 오류'];
    else if (!yolo.ready) out.lie = ['warn', '모델 준비 중'];
    else if (yolo.active) out.lie = ['alert', '떴어요!'];
    else if (!hasSrc) out.lie = ['idle', '대기'];
    else out.lie = ['ok', `감시 중 ${yolo.last ? yolo.last.best.toFixed(2) : '-'}`];
    // 룬 · 유저
    const mmChip = (rule, st, activeText) => {
      if (!rule.enabled) return ['idle', '꺼짐'];
      if (!S.minimap.roi) return ['warn', '미니맵 지정 필요'];
      if (!hasSrc) return ['idle', '대기'];
      if (st.active) return ['alert', activeText];
      return ['ok', '없음'];
    };
    out.rune = mmChip(S.rules.rune, mm.rune, '룬 있음!');
    out.user = mmChip(S.rules.user, mm.user, `${mm.user.passed.length || mm.user.cands.length}명`);
    // 화면
    if (src.mode === 'none') out.screen = ['idle', '없음'];
    else if (src.mode === 'image') out.screen = ['warn', '스크린샷 시험'];
    else if (Date.now() - src.lastFrameAt > 5000) out.screen = ['warn', '변화 없음'];
    else out.screen = ['ok', src.w ? `${src.w}×${src.h}${crop.rect ? ' (방송 부분)' : crop.full ? ' (방송 화면 가득)' : (cropWanted() ? ' (방송 찾는 중)' : '')}` : '받는 중'];
    return out;
  }
  // ───────────── 준비 상태 (사용자 12-07: 처음 쓰는 사람도 한눈에, 부캐 첫 시험용) ─────────────
  // 사냥 전에 확인할 것만 쉬운 말로: 화면 / (PC) 방송 자리 / 거탐 AI / 미니맵 / 알림 막대 / 소리. 고칠 게 있으면 버튼을 같이 보여 줘요.
  // 미니맵은 노트북(전체 화면)에서 지정할 때와 화면 크기가 다르면 다시 지정하라고 해요 — 메이플 미니맵은 화면 크기에 비례하지 않아서요.
  // (PC 의 방송 부분은 노트북 화면을 그대로 줄인 것이라 비율대로 맞추면 돼요)
  const ready = { sig: '', shareSince: 0, pipWarn: '' };
  // 받은 화면이 15초 넘게 거의 까만지 (메이플 '전체 화면'(독점)이면 화면 공유에 까맣게 잡힐 수 있어요 — 실제 메이플로는 아직 확인 안 함)
  const vis = { blackSince: 0, lastChk: 0 };
  window.__maReady = () => ({ pipWarn: ready.pipWarn, gameHidden: !!ready.gameHidden, mmLost: !!ready.mmLost, blackSince: vis.blackSince, selfSeenAt: mm.selfSeenAt || 0 });
  function checkBlack(now) {
    if (src.mode !== 'share' || !src.w) { vis.blackSince = 0; return; }
    if (now - vis.lastChk < 2000) return;
    vis.lastChk = now;
    const g = screenSig();
    let sum = 0, mx = 0;
    for (let i = 0; i < g.length; i += 3) { const L = (g[i] * 77 + g[i + 1] * 150 + g[i + 2] * 29) >> 8; sum += L; if (L > mx) mx = L; }
    const black = sum / (g.length / 3) < 12 && mx < 40;
    if (!black) vis.blackSince = 0; else if (!vis.blackSince) vis.blackSince = now;
  }
  function readyItems() {
    const it = [];
    const live = src.mode === 'share';
    if (live && !ready.shareSince) ready.shareSince = Date.now();
    ready.pipWarn = '';
    const blackLong = live && vis.blackSince && Date.now() - vis.blackSince > 15000;
    if (blackLong) { it.push(['warn', '화면이 까맣게만 보여요 — 메이플 화면 모드를 "창 모드"로 바꿔 주세요']); ready.pipWarn = '화면이 까맣게 보여요 — 메이플을 창 모드로 바꿔 주세요'; }
    if (!live) ready.shareSince = 0;
    it.push(live ? ['ok', '화면 받는 중'] : ['warn', '화면을 아직 안 봐요', '화면 공유 시작', () => startShare()]);
    if (live && cropWanted()) {
      if (crop.rect) it.push(['ok', '방송 화면 찾음']);
      else if (crop.full) it.push(['ok', '방송 화면 찾음 (화면 가득)']);
      else if (Date.now() - ready.shareSince > 30000) it.push(['warn', '방송을 못 찾았어요 — 디스코드에서 방송을 크게 띄워 주세요']);
      else it.push(['warn', '방송 화면 찾는 중…']);
    }
    if (!S.lie.enabled) it.push(['warn', '거탐 감지가 꺼져 있어요']);
    else if (yolo.error) it.push(['warn', '거탐 AI 오류 — 창을 새로고침(F5)']);
    else it.push(yolo.ready ? ['ok', '거탐 AI 준비'] : ['warn', '거탐 AI 준비 중…']);
    const roi = S.minimap.roi, ref = S.minimap.ref;
    ready.mmLost = false; ready.gameHidden = false;
    if (S.rules.rune.enabled) {
      const odd = crop.rect ? Math.abs((crop.rect.w / crop.rect.h) / (16 / 9) - 1) > 0.06 && Math.abs((crop.rect.w / crop.rect.h) / 1.6 - 1) > 0.04 : false;
      // 화면을 1분 넘게 봤는데 미니맵 안에 내 캐릭터(노란 점)가 한 번도 안 보이면 자리가 어긋난 걸로 봐요
      const since = Math.max(ready.shareSince || 0, mm.roiSetAt || 0);
      const lost = live && roi && since && Date.now() - since > 60000 && Date.now() - (mm.selfSeenAt || 0) > 60000 && (!cropWanted() || crop.rect || crop.full);
      // 이번 공유에서 내 캐릭터를 본 적이 있는데 1분 넘게 안 보여요 = 게임 화면을 못 보는 중 (방송 자리를 다시 찾는 중이어도).
      // (예전 판은 방송 자리를 잡은 뒤에만 이 판단을 했어요. 방송이 끊겨 자리를 다시 찾는 동안에도 알 수 있게. 노트북은 전과 같아요)
      const gone = live && roi && since && mm.selfSeenAt && mm.selfSeenAt >= since && Date.now() - mm.selfSeenAt > 60000;
      // PC 는 '게임 화면이 안 보여요' 가 '화면 크기 다름·방송 자리 이상' 안내보다 먼저예요. 12-08 시험: 방송 자리가 빈 채로 끊기면
      // 탭 크기가 달라서 '화면 크기가 달라요' 가 먼저 걸려 감시 멈춤 알림이 안 갔어요 (노트북 순서는 전과 같아요)
      const pcGone = IS_PC && gone;
      if (!roi) it.push(['warn', '미니맵 위치가 필요해요', '미니맵 지정', () => setMode('roi-mini')]);
      // 디스코드가 방송을 화면 가득 보여 줄 때(crop.full)도 방송 자리를 잘라 볼 때처럼 크기가 다른 게 당연해요 — 화면 가득은 미니맵에서
      // 내 캐릭터를 봐야만 정해지니 미니맵도 맞는 거예요 (사용자 12-08 "고쳐 줘": 노란 점이 보이는데 '크기 달라요' 로 준비 끝이 안 떴어요)
      else if (!pcGone && live && src.w && ref && !crop.rect && !crop.full && (Math.abs(src.w - ref.w) > ref.w * 0.02 || Math.abs(src.h - ref.h) > ref.h * 0.02)) it.push(['warn', `화면 크기(${src.w}×${src.h})가 달라요 — 미니맵 다시 지정`, '미니맵 지정', () => setMode('roi-mini')]);
      else if (!pcGone && odd) it.push(['warn', '방송 자리가 이상해요 — 미니맵이 어긋날 수 있어요', '미니맵 지정', () => setMode('roi-mini')]);
      // 이번 공유에서 노란 점을 본 적이 있는데 1분 넘게 안 보이면: 미니맵 자리가 아니라 게임이 가려졌거나 꺼진 거예요
      // (사용자 12-07: "노트북에서 확인하면서 메이플 할 거면 창이 뒤로 가 있어도…" → 전체 화면 공유는 보이는 것만 봐서, 가려지면 바로 알려 줘요)
      else if (gone) { ready.gameHidden = true; it.push(['warn', IS_PC ? '게임 화면이 안 보여요 — 노트북 방송이 끊겼거나 메이플이 가려졌어요 (지금은 거탐을 못 봐요)' : '게임 화면이 안 보여요 — 메이플이 가려졌거나 꺼졌어요. 메이플을 맨 앞에 두세요']); if (!ready.pipWarn) ready.pipWarn = '게임 화면이 안 보여요 — 메이플을 맨 앞에 두세요 (가려지면 거탐을 못 봐요)'; }
      else if (lost) { ready.mmLost = true; it.push(['warn', '미니맵에서 내 캐릭터(노란 점)가 안 보여요 — 미니맵 다시 지정', '미니맵 지정', () => setMode('roi-mini')]); if (!ready.pipWarn) ready.pipWarn = '미니맵을 못 찾겠어요 — 알리미 창에서 [미니맵 지정]'; }
      // 12-08 PC 시험: 방송 자리를 잘못 잡아 미니맵 네모가 엉뚱한 곳인데도 '맞춤'으로 떴어요 → 이번에 내 캐릭터를 실제로 봤을 때만 '맞음'
      else if (live && !(mm.selfSeenAt && mm.selfSeenAt >= since)) it.push(['warn', '미니맵 확인 중… — 게임 화면 미니맵에서 내 캐릭터(노란 점)를 찾고 있어요']);
      else it.push(['ok', live ? '미니맵 맞음 (내 캐릭터 보임)' : '미니맵 지정됨']);
    }
    if (pipWin) it.push(pipBig() ? ['warn', pipMini() ? '알림 네모가 크게 떠 있어요 — 한 번 누르면 작아져요' : '알림 막대가 크게 떠 있어요 — 막대를 한 번 누르면 얇아져요'] : ['ok', pipMini() ? '구석 알림 네모 열림' : '알림 막대 열림']);
    else if (!IS_PC) it.push(['warn', pipMini() ? '알리미 창을 한 번 클릭하면 구석 알림 네모가 열려요' : '알리미 창을 한 번 클릭하면 알림 막대가 열려요', '열기', () => openPip()]);
    // 서브 모니터 큰 알림 창 (PC 기본으로 켜짐, 사용자 12-08 "기본적으로 다 해놔"): 크롬 권한은 사람이 한 번 눌러야만 줄 수 있어요
    if (S.alerts.popup && S.alerts.popup.enabled && winPerm.state && winPerm.state !== 'unsupported') {
      if (winPerm.state === 'granted') it.push(['ok', '큰 알림 창: 서브 모니터']);
      else if (winPerm.state === 'denied') it.push(['warn', '큰 알림 창 권한이 막혀 있어요 — 알리미 창이 있는 모니터에 떠요']);
      else it.push(['warn', '큰 알림 창을 서브 모니터에 띄우려면 크롬 권한이 필요해요', '허용하기', () => fillPopupScreens(true)]);
    }
    if (actx && actx.state !== 'running') it.push(['warn', '소리가 막혀 있어요', '소리 켜기', () => { ensureAudio(); playSound('soft'); }]);
    else it.push(['ok', '소리 켜짐']);
    return it;
  }
  function updReady() {
    const box = $('ready'), list = $('readyList');
    if (!box || !list) return;
    const it = readyItems();
    // PC: 게임 화면을 1분 넘게 못 보면(노트북 방송 끊김·메이플 가려짐·꺼짐) 한 번 알려요 (사용자 12-08 "만들어 줘").
    // 약한 소리 한 번 + 짧은 음성 + 윈도우 알림 + 알림 줄(2초). 휴대폰은 '끊김·멈춤' 설정대로. 큰 알림 창·테두리는 거탐·룬 때만.
    // 다시 보이면(또는 공유를 새로 시작하면) 다음에 또 멈출 때 다시 한 번 알려요
    if (IS_PC) {
      if (ready.gameHidden && !ready.watchFired) {
        ready.watchFired = true;
        const msg = '게임 화면이 1분 넘게 안 보여요 — 노트북 방송이 끊겼거나 메이플이 가려졌어요';
        fireAlert('watch', 'watch-lost', msg, { force: true, noShot: true, noPhone: true });
        sendPhone('system', msg, null);
      } else if (!ready.gameHidden && ready.watchFired) {
        ready.watchFired = false;
        if (src.mode === 'share' && Date.now() - (mm.selfSeenAt || 0) < 5000) log('게임 화면이 다시 보여요 — 감시를 이어 가요', 'ok');
      }
    }
    // 미니맵을 못 찾으면 크게 한 번 물어봐요 (괜찮아요를 누르면 이번에 연 동안은 다시 안 물어요)
    const mp = $('mmPrompt');
    if (mp) {
      const show = ready.mmLost && !ready.mmDismissed;
      if (mp.hidden === show) mp.hidden = !show;
    }
    const allOk = it.every((x) => x[0] === 'ok');
    const sig = (allOk ? 'ALL' : '') + it.map((x) => x[0] + x[1]).join('|');
    if (sig === ready.sig) return;
    ready.sig = sig;
    box.classList.toggle('allok', allOk);
    list.innerHTML = '';
    const show = allOk ? [['ok', '✓ 준비 끝 — 사냥하셔도 돼요']] : it;
    for (const x of show) {
      const b = document.createElement('span');
      b.className = `b ${x[0]}`;
      b.textContent = (x[0] === 'ok' ? '✓ ' : '! ') + x[1];
      if (x[2] && x[3]) { const btn = document.createElement('button'); btn.textContent = x[2]; btn.onclick = (e) => { e.stopPropagation(); x[3](); updReady(); }; b.appendChild(btn); }
      list.appendChild(b);
    }
  }

  const CHIP_IDS = { lie: 'chipLie', rune: 'chipRune', user: 'chipUser', screen: 'chipScreen' };
  const CHIP_NAMES = { lie: '거짓말 탐지기', rune: '룬', user: '다른 유저', screen: '화면' };
  function updChips() {
    updReady();
    const st = chipStates();
    for (const k of Object.keys(CHIP_IDS)) {
      const el = $(CHIP_IDS[k]);
      const cls = `chip ${st[k][0]}`;
      if (el.className !== cls) el.className = cls;
      const v = el.querySelector('.v');
      if (v.textContent !== st[k][1]) v.textContent = st[k][1];
    }
    updPip(st);
  }

  // 알림 막대 (사용자 12-01): 항상 맨 위에 뜨는 크롬 창(Document PiP)을 가로로 길게. 크롬이 허락하는 최대가
  // 화면 폭의 약 80% × 높이 약 100 이라(시험함) 화면 위·아래 가장자리에 한 번 끌어다 두면 크롬이 자리를 기억해요.
  // 평소엔 어두운 얇은 막대에 상태 한 줄, 알림 땐 상태는 숨기고 막대 전체가 번쩍 + 큰 글씨.
  // 크롬이 이 창을 화면 캡처에서 빼서(display affinity 17) 알리미 화면 공유에 안 찍혀요 = 거탐 인식을 방해 안 해요.
  const PIP_CSS = `
    html,body{margin:0;height:100%;overflow:hidden;background:#121218;color:#ecebf5;font:13px/1.3 "Malgun Gothic",system-ui,sans-serif}
    body{display:flex;align-items:center;gap:8px;padding:0 10px;box-sizing:border-box}
    .g{display:flex;flex-wrap:wrap;gap:6px}
    .chip{background:#1b1b24;border:1px solid #33334a;border-radius:8px;padding:3px 9px;display:flex;gap:6px;align-items:baseline}
    .chip .k{font-size:11px;color:#9a98b3}.chip .v{font-size:14px;font-weight:700;white-space:nowrap}
    .chip.ok .v{color:#3ecf8e}.chip.idle .v{color:#9a98b3}.chip.warn .v{color:#ffb454}
    .chip.alert{border-color:#ff4d4f;background:#3a1418}.chip.alert .v{color:#ff8587}
    #a{flex:1;min-width:0;margin:0;padding:6px 12px;border-radius:8px;background:#4a1218;border:2px solid #ff4d4f;font-weight:800;font-size:16px;cursor:pointer;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #a.none{background:transparent;border-color:transparent;color:#6f6d88;font-weight:400;font-size:12px;cursor:default;text-align:right}
    #a.warn{background:#3a2a10;border-color:#ffb454;color:#ffd08a;font-weight:700;font-size:14px;cursor:default}
    body.flash-lie,body.flash-rune{cursor:pointer}
    body.flash-lie{animation:pl .5s steps(1) infinite}
    body.flash-rune{animation:pr .5s steps(1) infinite}
    @keyframes pl{0%{background:#d0101a}50%{background:#e0c000}}
    @keyframes pr{0%{background:#7a22d0}50%{background:#1fa8d8}}
    body.flash-lie .g,body.flash-rune .g{display:none}
    body.flash-lie #a,body.flash-rune #a{font-size:clamp(18px,55vh,46px);background:rgba(0,0,0,.4);border-color:#fff;color:#fff}
    body.mini{padding:0 6px;justify-content:center}
    body.mini .g{display:none}
    body.mini #a,body.mini #a.none,body.mini #a.warn{padding:3px 6px;font-size:clamp(13px,min(26vh,7vw),40px);text-align:center}
    body.mini #a.none{color:#3ecf8e;font-weight:700}
    body.mini.flash-lie #a,body.mini.flash-rune #a{font-size:min(62vh,19vw);padding:0 4px;border:none;background:transparent;text-shadow:0 0 6px #000,0 0 2px #000}
    #m{flex:none;padding:5px 10px;border-radius:7px;border:1px solid #ff5a36;background:#ff5a36;color:#fff;font:700 13px "Malgun Gothic",system-ui,sans-serif;cursor:pointer;white-space:nowrap}
    body.mini #m{padding:3px 6px;font-size:12px}
    body.flash-lie #m,body.flash-rune #m{display:none}`;
  // 크롬(158, 노트북 시험 12-08)은 막대를 요청한 크기 대신 알리미 창 크기·자리로 열고, 여는 클릭을 다 써 버려서
  // 바로 줄이면 "resizeTo() requires user activation" 으로 막혀요 → 다음 클릭(막대나 알리미 창)에서 막대 크기로 줄여요.
  // 사용자가 직접 늘려 둔 막대는 그대로 (막대 높이의 2배를 넘을 때만)
  const PIP_H = 96;
  const pipW = () => Math.min(1900, Math.round((screen.availWidth || 1536) * 0.8));
  // 노트북은 긴 막대 대신 구석의 작은 네모 (사용자 12-09 "알림막대 키고 메플을 어케하니" → "구석에 작게").
  // 크롬은 클릭 없이 이 창 크기를 못 바꿔요(시험 12-09: "resizeTo() requires user activation") → 알림 때 저절로 커지게는 못 해요.
  // 그래서 크롬이 허락하는 가장 작은 크기(시험: 안쪽 242×60, 제목줄 포함 257×102 = 노트북 화면에서 약 320×130 픽셀,
  // 기본 미니맵 264×119 보다 조금 큼)로 두고, 알림 땐 네모 전체가 번쩍이며 큰 글씨("룬!")가 떠요. 끄면 예전 긴 막대
  const pipMini = () => !IS_PC && S.alerts.pipMini !== false;
  const PIP_MINI = { w: 120, h: 40 }; // 이보다 작게 달라고 하면 크롬이 최소 크기로 맞춰요
  const pipTarget = () => (pipMini() ? PIP_MINI : { w: pipW(), h: PIP_H });
  // 지금 크기가 바라는 모양과 크게 다른지 (처음 열 때 크롬이 알리미 창 크기로 열어요).
  // 열고 나서 한 번 맞춘 뒤엔 사용자가 모서리를 끌어 키운 크기를 그대로 둬요 (사용자 12-09 "그렇게 작으면 내가 볼 수가 있니")
  let pipFitted = false;
  const pipBig = () => !pipFitted && !!(pipWin && !pipWin.closed && (pipMini() ? pipWin.innerWidth > 400 || pipWin.innerHeight > 150 : pipWin.innerHeight > PIP_H * 2 || pipWin.innerWidth < pipW() * 0.5));
  function fitPip() {
    if (pipFitted || !pipWin || pipWin.closed) return;
    if (!pipBig()) { pipFitted = true; return; }
    const t = pipTarget();
    try { pipWin.resizeTo(t.w + (pipWin.outerWidth - pipWin.innerWidth), t.h + (pipWin.outerHeight - pipWin.innerHeight)); pipFitted = true; } catch (e) { /* 클릭이 아니면 크롬이 막아요 → 다음 클릭에 다시 */ }
    setTimeout(() => updPip(), 300);
  }
  // 작은 네모에 쓸 짧은 알림 글자
  const pipShort = (c) => (c.kind === 'lie' ? '거탐!' : c.kind === 'rune' ? (/curse/.test(c.key) ? '룬 저주!' : '룬!') : c.msg);
  // 작은 네모엔 긴 경고가 잘려서(가장 작을 때 안쪽 242px) 짧게
  const pipWarnShort = (t) => (/까맣/.test(t) ? '! 화면이 까매요' : /게임 화면/.test(t) ? '! 게임이 안 보여요' : /미니맵/.test(t) ? '! 미니맵 못 찾음' : `! ${t}`);
  async function openPip() {
    if (pipWin && !pipWin.closed) { try { pipWin.focus(); } catch (e) { /* 무시 */ } return; }
    let w = null;
    const bw = pipTarget().w, bh = pipTarget().h;
    try {
      if ('documentPictureInPicture' in window) w = await documentPictureInPicture.requestWindow({ width: bw, height: bh });
      else w = window.open('', 'maPip', `width=${bw},height=${bh}`);
    } catch (e) { w = window.open('', 'maPip', `width=${bw},height=${bh}`); }
    if (!w) { log('알림 막대를 열지 못했어요 (팝업 차단?)', 'warn'); return; }
    pipFitted = false;
    const d = w.document;
    d.addEventListener('pointerdown', fitPip, true);
    d.title = '알리미 상태';
    const style = d.createElement('style');
    style.textContent = PIP_CSS;
    d.head.appendChild(style);
    d.body.innerHTML = `<div class="g">${Object.keys(CHIP_IDS).map((k) => `<div class="chip idle" data-c="${k}"><div class="k">${CHIP_NAMES[k]}</div><div class="v">-</div></div>`).join('')}</div><div id="a" class="none">알림 없음</div><button id="m" title="거탐을 직접 봤는데 안 울렸을 때 (사용자 12-11 막대에도)">거탐 등록</button>`;
    d.getElementById('a').addEventListener('click', () => ackAlert());
    d.getElementById('m').addEventListener('click', (e) => { e.stopPropagation(); manualLie(); });
    d.body.addEventListener('click', () => { if (cur) ackAlert(); });
    w.addEventListener('pagehide', () => { if (pipWin === w) pipWin = null; });
    pipWin = w;
    updPip();
  }
  function updPip(st) {
    if (!pipWin) return;
    if (pipWin.closed) { pipWin = null; return; }
    try {
      const d = pipWin.document;
      st = st || chipStates();
      for (const k of Object.keys(CHIP_IDS)) {
        const el = d.querySelector(`[data-c="${k}"]`);
        if (!el) continue;
        el.className = `chip ${st[k][0]}`;
        el.querySelector('.v').textContent = st[k][1];
      }
      const a = d.getElementById('a');
      // 거탐·룬이면 막대 전체가 번쩍이고 문구만 크게 (누워서 노트북: 메이플 위에 항상 떠 있는 창이라 게임 포커스를 안 뺏어요)
      const fl = cur && (cur.kind === 'lie' || cur.kind === 'rune') ? `flash-${cur.kind}` : '';
      const mini = pipMini();
      if (cur) { a.className = ''; a.textContent = fl ? (mini ? pipShort(cur) : cur.msg) : `${cur.msg} — 눌러서 확인`; }
      else if (ready.pipWarn) { a.className = 'warn'; a.textContent = mini ? pipWarnShort(ready.pipWarn) : ready.pipWarn; } // 화면이 까맣거나 게임이 가려졌을 때 (소리 없이 글만)
      else if (pipBig()) { a.className = 'warn'; a.textContent = mini ? '여기를 한 번 누르면 작아져요 → 구석으로 끌어 두세요' : '여기를 한 번 누르면 얇은 막대로 줄어들어요'; }
      else if (mini) { a.className = 'none'; a.textContent = src.mode === 'share' ? '● 알리미 감시 중' : '○ 화면 공유 안 함'; }
      else { a.className = 'none'; a.textContent = '알림 없음 · 막대를 화면 위·아래 가장자리로 끌어다 두세요'; }
      const bc = [fl, mini ? 'mini' : ''].filter(Boolean).join(' ');
      if (d.body.className !== bc) d.body.className = bc;
    } catch (e) { pipWin = null; }
  }

  // ───────────────────────── 미리보기 · 영역 지정 ─────────────────────────
  const pv = $('preview');
  const pvx = pv.getContext('2d');
  let mode = null; // roi-mini | roi-lie | crop | roi-tpl:<id>
  let drag = null; // {x0,y0,x1,y1} 프레임 좌표
  const MODE_HINT = {
    'roi-mini': '미리보기에서 미니맵을 드래그해서 감싸 주세요 (Esc 취소)',
    'roi-lie': '거탐 창이 뜨는 범위를 드래그해 주세요. 보통은 전체 화면이 좋아요 (Esc 취소)',
    crop: '등록할 그림을 드래그해서 감싸 주세요 (Esc 취소)',
    tpl: '이 이미지를 찾을 범위를 드래그해 주세요 (Esc 취소)',
    'roi-janus': '야누스 아이콘의 남은 시간 숫자만 작게 드래그해 주세요 (Esc 취소)',
    'roi-exp': '경험치 막대(또는 퍼센트 글자)를 드래그해 주세요 (Esc 취소)',
  };
  const MODE_BTNS = { 'roi-mini': ['btnRoiMini'], 'roi-lie': ['btnRoiLie'], crop: ['btnCrop', 'btnCrop2'], 'roi-janus': ['btnRoiJanus'], 'roi-exp': ['btnRoiExp'] };

  function setMode(m) {
    if (m && src.mode === 'none') { log('먼저 화면 공유를 시작하거나 스크린샷을 열어 주세요', 'warn'); return; }
    mode = mode === m ? null : m;
    drag = null;
    for (const [k, ids] of Object.entries(MODE_BTNS)) for (const id of ids) $(id).classList.toggle('on', mode === k);
    $('modeHint').textContent = mode ? MODE_HINT[mode.startsWith('roi-tpl:') ? 'tpl' : mode] : '';
  }

  function evToFrame(e) {
    const r = pv.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - r.left) / r.width) * src.w, 0, src.w),
      y: clamp(((e.clientY - r.top) / r.height) * src.h, 0, src.h),
    };
  }
  pv.addEventListener('pointerdown', (e) => {
    if (!mode || src.mode === 'none') return;
    const p = evToFrame(e);
    drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    pv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  pv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = evToFrame(e);
    drag.x1 = p.x; drag.y1 = p.y;
    drawPreview();
  });
  pv.addEventListener('pointerup', () => {
    if (!drag) return;
    const r = {
      x: Math.round(Math.min(drag.x0, drag.x1)), y: Math.round(Math.min(drag.y0, drag.y1)),
      w: Math.round(Math.abs(drag.x1 - drag.x0)), h: Math.round(Math.abs(drag.y1 - drag.y0)),
    };
    drag = null;
    if (r.w < 4 || r.h < 4) { drawPreview(); return; }
    const m = mode;
    setMode(null);
    applyRect(m, r);
    drawPreview();
  });

  function applyRect(m, r) {
    const ref = { w: src.w, h: src.h };
    if (m === 'roi-mini') {
      S.minimap.roi = r; S.minimap.ref = ref;
      // 직접 지정하면 자동 맞추기는 꺼요 (켜 두면 맵이 바뀔 때 다시 덮어써요). 미니맵 칸 체크로 다시 켤 수 있어요
      if (S.minimap.auto !== false) { S.minimap.auto = false; log('직접 지정해서 미니맵 자동 맞추기를 껐어요 (미니맵 칸에서 다시 켤 수 있어요)'); bindAll(); }
      saveSettings();
      resetMinimap();
      mm.roiSetAt = Date.now(); mm.selfSeenAt = 0; ready.mmDismissed = false; // 새로 지정했으니 '안 보임' 판단을 처음부터
      log(`미니맵 영역 지정: ${r.w}×${r.h}`, 'ok');
      if (src.mode !== 'none') scanMinimap();
    } else if (m === 'roi-lie') {
      S.lie.roi = r; S.lie.ref = ref;
      saveSettings();
      yolo.hits = 0;
      log(`거탐 감시 영역 지정: ${r.w}×${r.h}`, 'ok');
    } else if (m === 'roi-janus') {
      S.janus.roi = r; S.janus.ref = ref;
      saveSettings();
      Object.assign(jn, { pending: null, text: '', unknown: 0 });
      log(`야누스 읽을 영역 지정: ${r.w}×${r.h}`, 'ok');
    } else if (m === 'roi-exp') {
      S.exp.roi = r; S.exp.ref = ref;
      saveSettings();
      resetExp();
      log(`경험치 읽을 영역 지정: ${r.w}×${r.h}`, 'ok');
    } else if (m === 'crop') {
      addTemplateFromRect(r);
    } else if (m && m.startsWith('roi-tpl:')) {
      const t = templates.find((x) => x.id === m.slice(8));
      if (!t) return;
      const tref = t.ref || ref;
      const fx = tref.w / src.w, fy = tref.h / src.h;
      t.roi = { x: r.x * fx, y: r.y * fy, w: r.w * fx, h: r.h * fy };
      t.ref = tref;
      saveTemplates();
      renderTemplates();
      log(`"${t.name}" 찾을 영역 지정`, 'ok');
    }
    updRoiTexts();
  }

  function updRoiTexts() {
    const r = S.minimap.roi;
    if (!r) $('mmState').textContent = '지정 안 함';
    else {
      const g = getRoi(S.minimap);
      $('mmState').textContent = `${Math.round(r.w)}×${Math.round(r.h)} (${Math.round(r.x)}, ${Math.round(r.y)})${g && g.scaled ? ' · 화면 크기가 달라 보정 중' : ''}`;
    }
    const roiTxt = (o) => (o.roi ? `${Math.round(o.roi.w)}×${Math.round(o.roi.h)} (${Math.round(o.roi.x)}, ${Math.round(o.roi.y)})` : '지정 안 함');
    $('janusRoiState').textContent = roiTxt(S.janus);
    $('expRoiState').textContent = roiTxt(S.exp);
    const l = S.lie.roi;
    if (!l) $('lieRoiState').textContent = '전체 화면';
    else {
      const g = getRoi(S.lie);
      $('lieRoiState').textContent = `${Math.round(l.w)}×${Math.round(l.h)} 지정${g && g.scaled ? ' · 보정 중' : ''}`;
    }
  }

  function drawPreview() {
    if (src.mode === 'none' || !src.w) {
      if (pv.width !== 960) { pv.width = 960; pv.height = 540; }
      pvx.fillStyle = '#0b0b10';
      pvx.fillRect(0, 0, pv.width, pv.height);
      return;
    }
    const W = Math.min(1280, src.w), H = Math.round((W * src.h) / src.w);
    if (pv.width !== W || pv.height !== H) { pv.width = W; pv.height = H; }
    const k = W / src.w;
    pvx.drawImage(fc, 0, 0, W, H);
    const rect = (r, col, dash, lw = 2) => {
      pvx.setLineDash(dash || []);
      pvx.strokeStyle = col;
      pvx.lineWidth = lw;
      pvx.strokeRect(r.x * k, r.y * k, r.w * k, r.h * k);
      pvx.setLineDash([]);
    };
    pvx.font = 'bold 13px sans-serif';
    const mr = getRoi(S.minimap);
    if (mr) rect(mr, '#22e0e0');
    const lr = getRoi(S.lie);
    if (lr) rect(lr, '#ffd23f', [8, 6]);
    const jr = S.janus.enabled && getRoi(S.janus);
    if (jr) rect(jr, '#ff9f1a');
    const er = S.exp.enabled && getRoi(S.exp);
    if (er) rect(er, '#7cff6b');
    for (const t of templates) {
      if (!t.enabled) continue;
      const tr = getRoi(t);
      if (tr) rect(tr, '#9a9a9a', [4, 4], 1);
      const st = tplState.get(t.id);
      if (st && st.box && st.score >= t.threshold) {
        rect(st.box, '#3ecf8e');
        pvx.fillStyle = '#3ecf8e';
        pvx.fillText(`${t.name} ${st.score.toFixed(2)}`, st.box.x * k, Math.max(12, st.box.y * k - 4));
      }
    }
    if (yolo.last && Date.now() - yolo.last.at < 5000) {
      for (const d of yolo.last.dets) {
        const strong = d.score >= S.lie.threshold;
        rect(d, strong ? '#ff2a2a' : 'rgba(255,90,90,.55)', strong ? null : [3, 3], strong ? 3 : 1);
        pvx.fillStyle = strong ? '#ff2a2a' : 'rgba(255,120,120,.8)';
        pvx.fillText(d.score.toFixed(2), d.x * k, Math.max(12, d.y * k - 4));
      }
    }
    if (drag) {
      const r = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
      rect(r, '#ffffff', [6, 4]);
    }
  }

  // ───────────────────────── 상태 초기화 ─────────────────────────
  function resetMinimap() {
    mm.last = null; mm.gray = null; mm.hash = ''; mm.roi = null;
    mm.title = null;
    Object.assign(mm.map, { title: null, stableSince: 0, leftAt: 0, pending: 0 });
    for (const k of ['rune', 'user']) Object.assign(mm[k], { hits: 0, miss: 0, active: false, quiet: false, cands: [], passed: [] });
    Object.assign(curse, { hits: 0, miss: 0, active: false, quiet: false, box: null });
    Object.assign(clk, { hits: 0, miss: 0, active: false, box: null, graceLogged: false });
    drawMmZoom();
  }
  function resetDetectors() {
    resetMinimap();
    yolo.hits = 0; yolo.low = 0; yolo.active = false; yolo.last = null; yolo.lastRun = 0; yolo.tracks = []; yolo.stick = -1; yolo.vi = 0; yolo.vb = [];
    tplState.clear();
    jn.pending = null; jn.text = ''; jn.unknown = 0;
    xp.lastRaw = null;
    // 화면이 바뀌기 전에 보낸 검사 결과는 버려요 (다른 화면에 잘못 붙지 않게)
    yolo.pending = null;
    match.cur = null;
    runeCnn.pending = null;
  }

  // ───────────── 처음 보는 화면 자동 저장 (사용자 11-29) ─────────────
  // 사냥 화면은 비슷한 그림이 반복돼요. 2초마다 화면을 32×18 칸 밝기로 줄여서 지금까지 본 그림들과 비교해요.
  // 칸마다 '몇 번 연속 그대로였는지'를 세고, 평소와 크게 다르면서 4초 넘게 그대로인 칸(= 창처럼 고정된 것)이
  // 많으면 후보, 두 번 연속 후보면 한 장 저장해요. 사냥 이펙트처럼 계속 바뀌는 칸은 '그대로'가 아니라서 빠져요.
  // 화면 대부분이 바뀌면 맵 이동으로 보고 새로 익혀요(20초 쉼). 저장한 그림도 기억에 넣어서 같은 장면은 다시 안 찍어요.
  // 사냥이 끝나면 '새로 모인 것 ZIP'으로 내보내 Claude 가 보고 판단해요.
  // 숫자는 실제 사냥 화면 129장 + 창 합성으로 정했어요 (거탐 창 크기 ≈ 화면의 17%, 맵이 바뀌면 큰 칸 56~93%).
  // 기억에는 10초 지난 그림만 넣어요(DELAY): 창이 막 뜬 그림을 바로 기억하면 다음 순간부터 '본 적 있는 그림'이 돼서요.
  const ODD = { W: 32, H: 18, EVERY: 2000, MEM: 600, ADD: 10, DIFF: 30, MIN: 40, MAP: 0.6, KEEP: 12, HOLD: 2, GAP: 30000, MAX: 200, WARM: 30000, MAPWARM: 20000, DELAY: 10000 };
  const odd = { last: 0, mem: [], queue: [], prev: null, stab: null, streak: 0, lastSave: 0, saved: 0, warmUntil: 0, mid: null, midx: null, cv: null, cx: null, startedAt: 0, dbg: [] };
  function oddRemember(fp) { odd.mem.push(fp); if (odd.mem.length > ODD.MEM) odd.mem.shift(); }
  window.__maOdd = () => ({ on: !!(S.collect && S.collect.odd), mem: odd.mem.length, saved: odd.saved, streak: odd.streak, recent: odd.dbg.slice(-12), known: { skip: known.skip.length, lie: known.lie.length, local: known.local.map((c) => ({ id: c.id, saved: c.saved, n: c.n, ex: c.rt.length })), skips: known.skips } });
  function oddFp() {
    if (!odd.cv) {
      odd.mid = document.createElement('canvas'); odd.mid.width = 256; odd.mid.height = 144;
      odd.midx = odd.mid.getContext('2d');
      odd.cv = document.createElement('canvas'); odd.cv.width = ODD.W; odd.cv.height = ODD.H;
      odd.cx = odd.cv.getContext('2d', { willReadFrequently: true });
      odd.midx.imageSmoothingQuality = 'high'; odd.cx.imageSmoothingQuality = 'high';
    }
    odd.midx.drawImage(fc, 0, 0, 256, 144);
    odd.cx.drawImage(odd.mid, 0, 0, ODD.W, ODD.H);
    const d = odd.cx.getImageData(0, 0, ODD.W, ODD.H).data;
    const fp = new Float32Array(ODD.W * ODD.H);
    for (let i = 0; i < fp.length; i++) fp[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return fp;
  }
  // ───────────── 아는 화면 (사용자 12-05: "인벤·경매장·이벤트는 점점 넘어가고, 처음 보는 거탐은 학습") ─────────────
  // '처음 보는 화면' 후보가 나오면 그 창 부분의 생김새를 짧게 적어 둬요(서명): 32×18 칸 중 바뀐 가장 큰 덩어리의 상자 +
  // 그 상자 안을 화면 64×36 칸 평균 색으로. 두 서명은 '상자가 겹치는 정도'(IoU)와, 겹친 칸들 중 색이 거의 같은(RGB 차이 30 미만)
  // 칸의 비율로 비교해요. 창 안 내용(아이템·글자)이 바뀌어도 창 틀·제목줄·바탕이 같으면 닮게 나와요.
  // 기준은 12-05 합성 시험(실제 사냥 배경 6장 × 인벤토리·경매장·이벤트·거탐 2종, 덩어리 일부만 잡힌 경우 포함)으로 정했어요:
  // 같은 종류 0.73~1.00(인벤토리는 아이템을 매번 무작위로 바꾸면 0.2~1.0), 거탐 창 vs 다른 창 0.28 이하.
  // 그래서 넘어가기는 0.5 이상(0.4 로 했더니 처음 본 경매장을 이벤트 창으로 보고 넘어감 0.43 — 처음 보는 화면은 놓치지 않는 게 우선),
  // 학습한 거탐 알림은 0.65 이상 + 상자 겹침 0.6 이상일 때만 (시험: 다른 판의 같은 유형 0.82 로 울림, 거탐 AI 는 0.01).
  // 예시가 쌓일수록(Claude 가 ZIP 볼 때마다) 넘어가는 화면이 늘어나요.
  // ① Claude 가 ZIP 을 보고 "인벤토리·경매장·이벤트…"라고 정해 준 화면은 사이트의 known_screens.json 으로 내려와서
  //    다음부터 저장하지 않고 넘어가요. ② Claude 가 "거탐(새 유형)"이라고 정해 준 화면은 다음부터 거탐 알림을 울려요
  //    (AI 모델이 아직 못 잡는 새 유형도 모델 재학습 없이 잡게). ③ 아직 안 정해진 화면도 비슷한 게 2장 모이면 더는 안 찍어요.
  // 거탐 AI 점수가 조금이라도 높으면(기준의 60% 이상) 아는 화면이어도 넘어가지 않아요. 넘어가기는 자료 모으기에만 쓰고
  // 거탐 AI 알림은 건드리지 않아요.
  const KN = { GW: 64, GH: 36, T: 30, IOU: 0.5, C: 0.5, LIE_IOU: 0.6, LIE_C: 0.65, MINN: 24, KEEP: 2, LOCAL: 120, EX: 3, LOGGAP: 600000, MINCELLS: 6 };
  const KN_NAMES = { inventory: '인벤토리', auction: '경매장', event: '이벤트·공지', menu: '메뉴·설정 창', npc: 'NPC 대화', worldmap: '월드맵', shop: '상점', quest: '퀘스트 창', ui: '게임 창', lie: '거탐(학습한 유형)' };
  const b64e = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
  const b64d = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  // 서명: box = [c0, r0, c1, r1] (32×18 칸 번호, 끝 칸 포함), rgb = 그 상자 안 64×36 칸 색 (행 순서, 칸마다 R,G,B)
  function decEx(x) {
    try {
      const b = x.box;
      if (!Array.isArray(b) || b.length !== 4 || !(b[0] >= 0 && b[1] >= 0 && b[2] >= b[0] && b[3] >= b[1] && b[2] < ODD.W && b[3] < ODD.H)) return null;
      const rgb = b64d(x.rgb);
      const w = (b[2] - b[0] + 1) * 2, h = (b[3] - b[1] + 1) * 2;
      return rgb.length === w * h * 3 ? { box: b.slice(), rgb, w, h } : null;
    } catch (e) { return null; }
  }
  const encEx = (x) => ({ box: x.box.slice(), rgb: b64e(x.rgb) });
  const known = { skip: [], lie: [], local: [], skips: 0, lastLog: new Map(), cv: null, cx: null, loaded: false };
  function loadLocalKnown() {
    const raw = store.get('ma.oddSeen', []);
    known.local = (Array.isArray(raw) ? raw : []).map((c) => ({ ...c, rt: (Array.isArray(c.ex) ? c.ex : []).map(decEx).filter(Boolean) })).filter((c) => c.rt.length);
  }
  function saveLocalKnown() {
    if (known.local.length > KN.LOCAL) { known.local.sort((a, b) => (b.t || 0) - (a.t || 0)); known.local.length = KN.LOCAL; }
    store.set('ma.oddSeen', known.local.map(({ rt, ...c }) => c));
  }
  async function loadKnown() {
    loadLocalKnown();
    if (location.protocol !== 'file:') {
      try {
        const r = await fetch('known_screens.json', { cache: 'no-cache' });
        if (r.ok) {
          const j = await r.json();
          const list = (Array.isArray(j.screens) ? j.screens : []).map((e) => ({ id: String(e.id || ''), label: String(e.label || 'ui'), name: e.name || KN_NAMES[e.label] || String(e.label || '게임 창'), rt: (Array.isArray(e.ex) ? e.ex : []).map(decEx).filter(Boolean) })).filter((e) => e.rt.length);
          known.lie = list.filter((e) => e.label === 'lie');
          known.skip = list.filter((e) => e.label !== 'lie');
          // 진실의 방 같은 '맵 전체 화면' 예시 (서명 = 화면 32×18 칸 색)
          known.truth = (Array.isArray(j.maps) ? j.maps : []).filter((e) => e && e.label === 'truth').map((e) => ({ id: String(e.id || ''), name: e.name || '진실의 방', rt: (Array.isArray(e.ex) ? e.ex : []).map((x) => { try { const u = b64d(x.msig); return u.length === 32 * 18 * 3 ? u : null; } catch (er) { return null; } }).filter(Boolean) })).filter((e) => e.rt.length);
          if (list.length || known.truth.length) log(`아는 화면을 불러왔어요: 넘어갈 화면 ${known.skip.length}종류, 학습한 거탐 유형 ${known.lie.length}종류, 진실의 방 예시 ${known.truth.length}개 (Claude 가 정한 것)`);
        }
      } catch (e) { /* 파일이 없어도 돼요 */ }
    }
    known.loaded = true;
    updKnownState();
  }
  function updKnownState() {
    const el = $('knownState');
    if (el) el.textContent = `아는 화면: 넘어갈 화면 ${known.skip.length}종류 · 학습한 거탐 유형 ${known.lie.length}종류 · 진실의 방 예시 ${(known.truth || []).length}개 (Claude 가 정함) · 이 크롬에서 묶은 비슷한 화면 ${known.local.length}묶음 · 이번에 넘어간 화면 ${known.skips}번`;
  }
  function knownSkipped(key, msg) {
    known.skips++;
    const t = Date.now();
    if (t - (known.lastLog.get(key) || 0) >= KN.LOGGAP) { known.lastLog.set(key, t); log(msg); }
    updKnownState();
  }
  // 지금 '평소와 다르게 그대로인 칸'들 중 가장 큰 덩어리의 서명 (멀리 떨어진 이펙트 칸은 빼요)
  function oddSig(fp, best) {
    const W = ODD.W, H = ODD.H, n = W * H;
    const on = new Uint8Array(n);
    for (let i = 0; i < n; i++) on[i] = odd.stab[i] >= ODD.HOLD && Math.abs(fp[i] - best[i]) > ODD.DIFF ? 1 : 0;
    const comp = new Int16Array(n).fill(-1);
    const stack = [];
    let bestC = -1, bestN = 0;
    for (let s0 = 0, c = 0; s0 < n; s0++) {
      if (!on[s0] || comp[s0] >= 0) continue;
      let cnt = 0;
      stack.length = 0; stack.push(s0); comp[s0] = c;
      while (stack.length) {
        const q = stack.pop(); cnt++;
        const x = q % W, y = (q / W) | 0;
        if (x > 0 && on[q - 1] && comp[q - 1] < 0) { comp[q - 1] = c; stack.push(q - 1); }
        if (x < W - 1 && on[q + 1] && comp[q + 1] < 0) { comp[q + 1] = c; stack.push(q + 1); }
        if (y > 0 && on[q - W] && comp[q - W] < 0) { comp[q - W] = c; stack.push(q - W); }
        if (y < H - 1 && on[q + W] && comp[q + W] < 0) { comp[q + W] = c; stack.push(q + W); }
      }
      if (cnt > bestN) { bestN = cnt; bestC = c; }
      c++;
    }
    if (bestN < KN.MINCELLS) return null;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let i = 0; i < n; i++) {
      if (comp[i] !== bestC) continue;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (!known.cv) {
      known.cv = document.createElement('canvas'); known.cv.width = KN.GW; known.cv.height = KN.GH;
      known.cx = known.cv.getContext('2d', { willReadFrequently: true }); known.cx.imageSmoothingQuality = 'high';
    }
    known.cx.drawImage(odd.mid, 0, 0, KN.GW, KN.GH); // oddFp 가 방금 그린 지금 화면 (256×144) → 64×36 칸 평균 색
    const d = known.cx.getImageData(0, 0, KN.GW, KN.GH).data;
    const gx0 = x0 * 2, gy0 = y0 * 2, w = (x1 - x0 + 1) * 2, h = (y1 - y0 + 1) * 2;
    const rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((gy0 + y) * KN.GW + gx0 + x) * 4, o = (y * w + x) * 3;
      rgb[o] = d[s]; rgb[o + 1] = d[s + 1]; rgb[o + 2] = d[s + 2];
    }
    return { box: [x0, y0, x1, y1], rgb, w, h, cells: bestN };
  }
  function boxIou(a, b) {
    const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + 1), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + 1);
    const i = ix * iy;
    return i / ((a[2] - a[0] + 1) * (a[3] - a[1] + 1) + (b[2] - b[0] + 1) * (b[3] - b[1] + 1) - i);
  }
  // 두 상자가 겹친 칸들 중 색이 거의 같은 칸의 비율 (겹친 칸이 너무 적으면 -1).
  // 상자는 32×18 칸에 맞춰 잡혀서 가장자리에 창 뒤 배경이 조금 섞여요 → 가장자리 한 줄(64×36 칸)은 빼고 비교해요
  // (시험: 배경을 반전시켜도 같은 창끼리 0.73 이상 유지, 다른 창과는 0.28 이하).
  function colorSim(a, b) {
    let X0 = Math.max(a.box[0], b.box[0]) * 2, Y0 = Math.max(a.box[1], b.box[1]) * 2;
    let X1 = (Math.min(a.box[2], b.box[2]) + 1) * 2, Y1 = (Math.min(a.box[3], b.box[3]) + 1) * 2;
    if (X1 - X0 > 3) { X0++; X1--; }
    if (Y1 - Y0 > 3) { Y0++; Y1--; }
    const T2 = KN.T * KN.T;
    let ok = 0, n = 0;
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const ia = ((y - a.box[1] * 2) * a.w + (x - a.box[0] * 2)) * 3, ib = ((y - b.box[1] * 2) * b.w + (x - b.box[0] * 2)) * 3;
      const dr = a.rgb[ia] - b.rgb[ib], dg = a.rgb[ia + 1] - b.rgb[ib + 1], db = a.rgb[ia + 2] - b.rgb[ib + 2];
      n++; if (dr * dr + dg * dg + db * db < T2) ok++;
    }
    return n >= KN.MINN ? ok / n : -1;
  }
  function knownFind(sig, list, iouMin, cMin) {
    let hit = null;
    for (const e of list) for (const x of e.rt) {
      const j = boxIou(sig.box, x.box);
      if (j < iouMin) continue;
      const c = colorSim(sig, x);
      if (c < cMin) continue;
      if (!hit || c + j > hit.c + hit.j) hit = { e, j, c };
    }
    return hit;
  }
  const sigMeta = (sig) => (sig ? { ...encEx(sig), cells: sig.cells } : null);
  // Claude 가 '거탐(새 유형)'이라고 정해 준 화면과 닮았으면 거탐 알림 (AI 모델이 이미 울리고 있으면 안 겹치게)
  function learnedLie(k, sig) {
    if (!S.lie.enabled || yolo.active) return false;
    if (src.startedAt && Date.now() - src.startedAt < LIE_GRACE_MS) return false;
    const sample = () => saveSample('frame', 'lie_detected', frameBlob(), { learned: k.e.id, j: +k.j.toFixed(2), c: +k.c.toFixed(2), sig: sigMeta(sig), w: src.w, h: src.h, best: yolo.last ? yolo.last.best : null });
    const ok = fireAlert('lie', 'lie', `거짓말 탐지기가 떴어요! (학습한 화면: ${k.e.name})`, { feedback: 'lie', sample, boxes: [], fw: src.w, fh: src.h });
    if (ok) saveShotFile('lie', []);
    return ok;
  }

  // 게임 화면일 때만 '처음 보는 화면'을 모아요: 미니맵에서 내 캐릭터(노란 점)를 최근 1분 안에 봤을 때.
  // (12-07 노트북 시험: 게임을 안 켠 동안 바탕화면·알리미 창이 '처음 보는 화면'으로 저장·전송됐음 → 친구 바탕화면이 가면 안 돼요)
  // 학습한 거탐 유형 알림·진실의 방은 이 조건과 상관없이 그대로예요.
  const inGameNow = (now) => !!(S.minimap.roi && mm.selfSeenAt && now - mm.selfSeenAt < 60000);
  function checkOdd(now) {
    // 학습한 거탐 유형이 있으면 '처음 보는 화면' 저장을 꺼 둬도 화면 비교는 계속해요 (알림용)
    if ((!S.collect.odd && !known.lie.length) || src.mode !== 'share' || !src.w) return;
    if (now - odd.last < ODD.EVERY) return;
    odd.last = now;
    if (odd.startedAt !== src.startedAt) { odd.startedAt = src.startedAt; odd.mem = []; odd.queue = []; odd.prev = null; odd.stab = null; odd.streak = 0; odd.warmUntil = now + ODD.WARM; }
    // 10초 지난 그림을 기억으로 옮겨요 (비슷한 그림이 이미 있으면 하나만)
    while (odd.queue.length && now - odd.queue[0].t >= ODD.DELAY) { const q = odd.queue.shift(); if (q.add) oddRemember(q.fp); }
    const fp = oddFp();
    const n = fp.length;
    if (!odd.stab || odd.stab.length !== n) odd.stab = new Uint8Array(n);
    for (let i = 0; i < n; i++) odd.stab[i] = odd.prev && Math.abs(fp[i] - odd.prev[i]) < ODD.KEEP ? Math.min(255, odd.stab[i] + 1) : 0;
    let best = null, bestBig = Infinity;
    for (const m of odd.mem) {
      let big = 0;
      for (let i = 0; i < n && big < bestBig; i++) if (Math.abs(fp[i] - m[i]) > ODD.DIFF) big++;
      if (big < bestBig) { bestBig = big; best = m; }
    }
    let cand = null;
    if (best && now >= odd.warmUntil) {
      if (bestBig >= n * ODD.MAP) {
        odd.mem = []; odd.queue = []; odd.streak = 0; odd.warmUntil = now + ODD.MAPWARM; // 맵 이동·로딩: 새 맵을 처음부터 익혀요 (저장 안 함)
        odd.dbg.push(`map ${bestBig}`);
        truthMapChanged(now);
      } else if (bestBig >= ODD.MIN) {
        let held = 0;
        for (let i = 0; i < n; i++) if (odd.stab[i] >= ODD.HOLD && Math.abs(fp[i] - best[i]) > ODD.DIFF) held++;
        if (held >= ODD.MIN) cand = { big: bestBig, held };
        odd.dbg.push(`${bestBig}/${held}`);
      } else odd.dbg.push(`${bestBig}`);
    } else odd.dbg.push(best ? 'warm' : '-');
    if (odd.dbg.length > 50) odd.dbg.shift();
    odd.prev = fp;
    odd.streak = cand ? odd.streak + 1 : 0;
    if (cand && odd.streak >= 2) {
      const sig = oddSig(fp, best);
      const yb = yolo.last ? yolo.last.best : 0;
      const risky = yb >= S.lie.threshold * 0.6; // 거탐 AI 가 조금이라도 의심하면 넘어가지 않아요
      let lc = null;
      if (sig) {
        // ② 학습한 거탐 유형 → 알림
        const lh = known.lie.length ? knownFind(sig, known.lie, KN.LIE_IOU, KN.LIE_C) : null;
        if (lh) {
          odd.dbg.push(`learned ${lh.e.id} ${lh.j.toFixed(2)}/${lh.c.toFixed(2)}`);
          learnedLie(lh, sig);
          odd.streak = 0; oddRemember(fp);
          return;
        }
        if (!inGameNow(now)) { odd.dbg.push('not-game'); odd.streak = 0; oddRemember(fp); return; }
        if (!S.collect.odd) { odd.queue.push({ t: now, fp, add: !best || bestBig >= ODD.ADD }); return; }
        lc = knownFind(sig, known.local, KN.IOU, KN.C);
        if (!risky) {
          // ① Claude 가 정해 준 아는 화면 → 저장 안 하고 넘어가요
          const sk = known.skip.length ? knownFind(sig, known.skip, KN.IOU, KN.C) : null;
          if (sk) {
            odd.dbg.push(`known ${sk.e.label} ${sk.j.toFixed(2)}/${sk.c.toFixed(2)}`);
            knownSkipped('k:' + sk.e.label, `아는 화면(${sk.e.name})이라 저장하지 않고 넘어갔어요`);
            odd.streak = 0; oddRemember(fp);
            return;
          }
          // ③ 아직 안 정해진 화면: 비슷한 게 이미 2장 모였으면 넘어가요
          if (lc && lc.e.saved >= KN.KEEP) {
            lc.e.n = (lc.e.n || 0) + 1; lc.e.t = Date.now();
            if (lc.e.rt.length < KN.EX && lc.c < 0.85) { lc.e.rt.push({ box: sig.box, rgb: sig.rgb, w: sig.w, h: sig.h }); lc.e.ex.push(encEx(sig)); }
            saveLocalKnown();
            odd.dbg.push(`dup ${lc.e.id} ${lc.j.toFixed(2)}/${lc.c.toFixed(2)}`);
            knownSkipped('dup', `비슷한 화면을 이미 ${lc.e.saved}장 모아서 넘어갔어요 (Claude 가 ZIP 을 보면 정해져요)`);
            odd.streak = 0; oddRemember(fp);
            return;
          }
        }
      } else if (!S.collect.odd) { odd.queue.push({ t: now, fp, add: !best || bestBig >= ODD.ADD }); return; }
      if (!inGameNow(now)) { odd.dbg.push('not-game'); odd.streak = 0; oddRemember(fp); return; }
      if (now - odd.lastSave >= ODD.GAP && odd.saved < ODD.MAX) {
        odd.lastSave = now; odd.saved++; odd.streak = 0;
        let cl = lc ? lc.e : null;
        if (sig) {
          if (!cl) { cl = { id: 'c' + Date.now().toString(36), ex: [], rt: [], saved: 0, n: 0, t: 0 }; known.local.push(cl); }
          if (cl.rt.length < KN.EX && (!lc || lc.c < 0.85)) { cl.rt.push({ box: sig.box, rgb: sig.rgb, w: sig.w, h: sig.h }); cl.ex.push(encEx(sig)); }
          cl.saved++; cl.n = (cl.n || 0) + 1; cl.t = Date.now();
          saveLocalKnown();
        }
        saveSample('frame', 'odd_screen', frameBlob(), { ...cand, w: src.w, h: src.h, best: yb, src: src.kind || 'screen', sig: sigMeta(sig), cluster: cl ? cl.id : null });
        log(`처음 보는 화면을 한 장 저장했어요 (그대로인 다른 칸 ${cand.held}개, 이번에 ${odd.saved}장째${cl && cl.saved > 1 ? `, 비슷한 화면 ${cl.saved}장째` : ''})`);
        oddRemember(fp); // 저장한 장면은 바로 기억 (같은 장면 다시 안 찍게)
        updKnownState();
        return;
      }
    }
    odd.queue.push({ t: now, fp, add: !best || bestBig >= ODD.ADD }); // 비슷한 그림이 이미 있으면 기억에 안 더해요
  }

  // ───────────── 진실의 방 (사용자 12-07: "끌려간 데이터도 모아서, 그 전에 왜 못 잡았는지 데이터 쌓게") ─────────────
  // 거탐을 놓치면 진실의 방(감금 맵)으로 옮겨져요. 그 직전 화면에 알리미가 놓친 거탐 창이 있을 거예요.
  // ① 최근 2분 화면을 5초마다 작게(512×288, 24장 ≈ 0.5MB) 메모리에만 들고 있어요 (저장·전송 없음, 사용자 "3분은 무겁지 않아?").
  // ② 맵이 바뀐 뒤 2분 동안 3초마다 '진실의 방 같은 화면'인지 봐요: 화면 대부분이 어둡고, 위 가운데에 '남은 시간' 칸
  //    (밝은 큰 숫자 + 분홍 글자)이 있는 화면 (사용자가 보내 준 12-07 진실의 방 사진 기준). Claude 가 진실의 방 예시를
  //    known_screens.json 의 maps 에 넣어 두면 그것과 닮았는지도 같이 봐요.
  // ③ 두 번 연속 맞으면 맵이 바뀌기 '직전' 2분 화면만 이 크롬에 lie_missed_pre 로 남기고 모으는 곳으로 보내요
  //    → Claude 가 놓친 거탐 유형을 배워요. 평소 맵 이동 때는 아무것도 저장하거나 보내지 않아요. 게임엔 아무것도 안 해요.
  const TR = { EVERY: 5000, KEEP: 24, W: 512, H: 288, Q: 0.65, WATCH: 120000, CHECK: 3000, COOLDOWN: 1800000, SIM: 0.55, T: 40, CHUNK: 8 };
  const tr = { ring: [], last: 0, lastMapAt: 0, lastCheck: 0, hits: 0, busy: false, cv: null, cx: null, sv: null, sx: null, fv: null, fx: null, firedAt: 0, lastScore: null };
  known.truth = [];
  function truthOn() { return !!(S.collect && S.collect.truth !== false); }
  function truthTick(now) {
    if (!truthOn() || src.mode !== 'share' || !src.w) return;
    if (now - tr.last >= TR.EVERY) {
      tr.last = now;
      if (!tr.cv) { tr.cv = document.createElement('canvas'); tr.cv.width = TR.W; tr.cv.height = TR.H; tr.cx = tr.cv.getContext('2d'); tr.cx.imageSmoothingQuality = 'medium'; }
      try { tr.cx.drawImage(fc, 0, 0, TR.W, TR.H); } catch (e) { return; }
      const t = now;
      canvasToBlob(tr.cv, 'image/jpeg', TR.Q).then((b) => { if (!b) return; tr.ring.push({ t, blob: b }); while (tr.ring.length > TR.KEEP) tr.ring.shift(); });
    }
    if (tr.busy || now - tr.firedAt < TR.COOLDOWN) return;
    if (!tr.lastMapAt || now - tr.lastMapAt > TR.WATCH || now - tr.lastCheck < TR.CHECK) return;
    tr.lastCheck = now;
    const sc = truthScore();
    tr.lastScore = sc;
    tr.hits = sc.yes ? tr.hits + 1 : 0;
    if (tr.hits >= 2) { tr.hits = 0; tr.firedAt = now; truthFire(sc).catch(() => { tr.busy = false; }); }
  }
  function truthMapChanged(now) {
    if (!truthOn() || src.mode !== 'share') return;
    if (now - tr.lastMapAt < 15000) return;
    tr.lastMapAt = now; tr.hits = 0;
    tr.pre = tr.ring.slice(); // 맵이 바뀌기 직전 2분
  }
  // 진실의 방 같은 화면인지 (512×288 로 줄여서), 자리와 상관없이:
  //  ① '남은 시간' 분홍 글자 덩어리를 하나씩 찾고 (글자 폭 = 화면 폭의 3~16%, 납작한 모양, 화면 가로 15~85%·세로 8~50%)
  //  ② 그 바로 아래 (글자 폭의 0.1~0.75배 아래, 좌우 1.4배)에 흰 숫자 줄(00:59:49)이 있는지 — 밝은 세로줄 묶음 4~16개가
  //     칸 폭의 55% 이상 퍼져 있고, 밝은 점 4~30%, 숫자 칸 바탕 60% 이상이 어두움
  //  ③ 그 둘레(좌우 2.5배, 위 1배 ~ 아래 2.5배)가 75% 이상 어두운지
  // 기준 맞춘 결과 (12-07, 메이플 끈 뒤): 사용자 진실의 방 사진 2장 × (원본·16:9 검은 틀·720p 저화질·밝은 바탕화면 위 창 2크기)
  // 10/10 잡음, 사냥·거탐·디스코드 화면 55장 × (원본·30% 어둡게) 110장 중 잘못 잡음 0. 진실의 방 사진이 2장뿐이라 실제 판에서
  // 다른 모습(채팅창이 가까이 있거나 해상도가 아주 다를 때)은 아직 모름 → 모이면 known_screens.json maps 로 더해요.
  const TRS = { W: 512, H: 288, CS: 4, PR: 150, PRG: 70, PB: 70, CELL: 2, PWMIN: 0.03, PWMAX: 0.16, BRIGHT: 170, DARK: 60, RUNMIN: 4, RUNMAX: 16, SPAN: 0.55, BMIN: 0.04, BMAX: 0.3, BDARK: 0.6, CTX: 0.75, XMIN: 0.15, XMAX: 0.85, YMIN: 0.08, YMAX: 0.5, DARKR: 0.55 };
  function truthScore() {
    const W = TRS.W, H = TRS.H, CS = TRS.CS, GW = W / CS, GH = H / CS;
    if (!tr.fv) { tr.fv = document.createElement('canvas'); tr.fv.width = W; tr.fv.height = H; tr.fx = tr.fv.getContext('2d', { willReadFrequently: true }); tr.fx.imageSmoothingQuality = 'high'; }
    tr.fx.drawImage(fc, 0, 0, W, H);
    const d = tr.fx.getImageData(0, 0, W, H).data, lum = new Uint8Array(W * H), cell = new Uint16Array(GW * GH);
    let dark = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2], L = (R * 77 + G * 150 + B * 29) >> 8;
      lum[y * W + x] = L; if (L < TRS.DARK) dark++;
      if (y < H * 0.6 && R > TRS.PR && R - G > TRS.PRG && B > TRS.PB) cell[((y / CS) | 0) * GW + ((x / CS) | 0)]++;
    }
    const darkR = dark / (W * H);
    const on = new Uint8Array(GW * GH); for (let i = 0; i < on.length; i++) on[i] = cell[i] >= TRS.CELL ? 1 : 0;
    const dil = new Uint8Array(GW * GH); // 글자 사이 틈을 메우려고 가로 2칸·세로 1칸 넓혀서 덩어리로 묶어요
    for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) if (on[cy * GW + cx]) for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = cy + dy, xx = cx + dx; if (yy >= 0 && yy < GH && xx >= 0 && xx < GW) dil[yy * GW + xx] = 1; }
    const lab = new Uint8Array(GW * GH), comps = [];
    for (let s = 0; s < GW * GH && comps.length < 60; s++) {
      if (!dil[s] || lab[s]) continue;
      const st = [s]; lab[s] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
      while (st.length) {
        const c = st.pop(), cx = c % GW, cy = (c / GW) | 0;
        if (on[c]) { n += cell[c]; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = cy + dy, xx = cx + dx; if (yy < 0 || yy >= GH || xx < 0 || xx >= GW) continue; const k = yy * GW + xx; if (dil[k] && !lab[k]) { lab[k] = 1; st.push(k); } }
      }
      if (x1 >= 0) comps.push({ x0: x0 * CS, x1: (x1 + 1) * CS, y0: y0 * CS, y1: (y1 + 1) * CS, n });
    }
    let best = null;
    for (const c of comps) {
      const pw = c.x1 - c.x0, ph = c.y1 - c.y0, pcx = (c.x0 + c.x1) / 2, pb = c.y1;
      if (pw < W * TRS.PWMIN || pw > W * TRS.PWMAX || ph > pw * 0.6 || c.n < 8) continue;
      if (pcx < W * TRS.XMIN || pcx > W * TRS.XMAX || pb < H * TRS.YMIN || pb > H * TRS.YMAX) continue;
      const bx0 = Math.max(0, Math.round(pcx - 1.4 * pw)), bx1 = Math.min(W - 1, Math.round(pcx + 1.4 * pw));
      const by0 = Math.min(H - 1, Math.round(pb + 0.1 * pw)), by1 = Math.min(H - 1, Math.round(pb + 0.75 * pw));
      if (by1 - by0 < 4) continue;
      let br = 0, dk = 0, n = 0; const colB = new Uint16Array(bx1 - bx0 + 1);
      for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) { n++; const L = lum[y * W + x]; if (L > TRS.BRIGHT) { br++; colB[x - bx0]++; } else if (L < TRS.DARK) dk++; }
      const minCol = Math.max(1, Math.round((by1 - by0) * 0.12));
      let runs = 0, inRun = false, first = -1, last = -1;
      for (let i = 0; i < colB.length; i++) { const b = colB[i] >= minCol; if (b && !inRun) { runs++; if (first < 0) first = i; } if (b) last = i; inRun = b; }
      const span = first >= 0 ? (last - first + 1) / colB.length : 0;
      const cx0 = Math.max(0, Math.round(pcx - 2.5 * pw)), cx1 = Math.min(W - 1, Math.round(pcx + 2.5 * pw));
      const cy0 = Math.max(0, Math.round(c.y0 - pw)), cy1 = Math.min(H - 1, Math.round(pb + 2.5 * pw));
      let cd = 0, cn = 0;
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { if (y >= c.y0 && y <= by1 && x >= bx0 && x <= bx1) continue; cn++; if (lum[y * W + x] < TRS.DARK) cd++; }
      const r = { pw: +(pw / W).toFixed(3), at: [+(pcx / W).toFixed(2), +(pb / H).toFixed(2)], runs, span: +span.toFixed(2), bright: +(br / n).toFixed(3), bdark: +(dk / n).toFixed(2), ctx: cn ? +(cd / cn).toFixed(2) : 0 };
      const ok = runs >= TRS.RUNMIN && runs <= TRS.RUNMAX && span >= TRS.SPAN && r.bright >= TRS.BMIN && r.bright <= TRS.BMAX && r.bdark >= TRS.BDARK && r.ctx >= TRS.CTX;
      if (ok && (!best || r.ctx > best.ctx)) best = r;
    }
    let sim = null;
    if (known.truth.length) { const m = truthMatch(screenSig()); sim = m ? +m.s.toFixed(2) : 0; }
    const yes = !!best || (sim != null && sim >= TR.SIM && darkR >= TRS.DARKR);
    return { yes, darkR: +darkR.toFixed(2), timer: best, sim };
  }
  window.__maTruth = () => ({ on: truthOn(), ring: tr.ring.length, lastMapAt: tr.lastMapAt, last: tr.lastScore, score: src.w ? truthScore() : null });
  async function truthFire(sc) {
    tr.busy = true;
    try {
      const pre = (tr.pre && tr.pre.length ? tr.pre : tr.ring.slice()).slice();
      const grp = 'g' + Date.now().toString(36);
      const sig = screenSig(), msig = b64e(sig);
      const thumbC = document.createElement('canvas'); thumbC.width = 320; thumbC.height = 180;
      thumbC.getContext('2d').drawImage(fc, 0, 0, 320, 180);
      const thumb = await canvasToBlob(thumbC, 'image/jpeg', 0.7);
      const diag = lieDiag();
      await DB.add({ ts: Date.now(), kind: 'frame', label: 'map_after', mime: 'image/jpeg', blob: thumb, meta: { grp, msig, truth: true, score: sc, lie: diag } });
      for (const f of pre) await DB.add({ ts: f.t, kind: 'frame', label: 'lie_missed_pre', mime: 'image/jpeg', blob: f.blob, meta: { grp, before: tr.lastMapAt - f.t } });
      refreshCountsSoon();
      log(`진실의 방으로 옮겨진 것 같아요. 그 전 ${Math.round(pre.length * TR.EVERY / 1000)}초 화면 ${pre.length}장을 남겼어요 — 놓친 거탐을 배우는 데 써요`, 'warn');
      if (shareOn()) {
        for (let i = 0; i < pre.length; i += TR.CHUNK) {
          const frames = [];
          for (const f of pre.slice(i, i + TR.CHUNK)) frames.push(await blobB64(f.blob));
          sharePush({ v: 1, app: 'alert', kind: 'truth', label: 'lie_missed_pre', uid: shareUid, sid: grp, part: i / TR.CHUNK, ts: Date.now(), res: [src.w, src.h], surface: crop.rect ? 'tab-crop' : (src.kind || 'screen'), frames, meta: { grp, mapAt: tr.lastMapAt, every: TR.EVERY } });
        }
        sharePush({ v: 1, app: 'alert', kind: 'map', label: 'truth_after', uid: shareUid, sid: grp, ts: Date.now(), res: [src.w, src.h], img: await blobB64(thumb), meta: { grp, msig, score: sc, lie: diag } });
      }
    } finally { tr.busy = false; }
  }
  function screenSig() { // 지금 화면 전체를 32×18 칸 평균 색으로
    if (!tr.sv) { tr.sv = document.createElement('canvas'); tr.sv.width = 32; tr.sv.height = 18; tr.sx = tr.sv.getContext('2d', { willReadFrequently: true }); tr.sx.imageSmoothingQuality = 'high'; }
    tr.sx.drawImage(fc, 0, 0, 32, 18);
    const d = tr.sx.getImageData(0, 0, 32, 18).data, out = new Uint8Array(32 * 18 * 3);
    for (let i = 0, o = 0; i < d.length; i += 4) { out[o++] = d[i]; out[o++] = d[i + 1]; out[o++] = d[i + 2]; }
    return out;
  }
  function screenSim(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let ok = 0; const T2 = TR.T * TR.T;
    for (let i = 0; i < a.length; i += 3) { const dr = a[i] - b[i], dg = a[i + 1] - b[i + 1], db = a[i + 2] - b[i + 2]; if (dr * dr + dg * dg + db * db < T2) ok++; }
    return ok / (a.length / 3);
  }
  function truthMatch(sig) {
    let best = null;
    for (const e of known.truth) for (const x of e.rt) { const s = screenSim(sig, x); if (!best || s > best.s) best = { e, s }; }
    return best && best.s >= TR.SIM ? best : null;
  }
  const blobB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });

  // ───────────── 거탐 수동 등록 (사용자 12-11: "거탐 수동으로 내가 발견하고 등록해야 할 때마다 누르기 쉽도록 위에 잘보이게 버튼 하나 … 너가 데이터 쌓는식으로") ─────────────
  // 누를 때쯤엔 거탐 창이 이미 사라졌을 수 있어서, 최근 1분 화면을 3초마다 800폭 jpg 로 메모리에만 들고 있어요 (약 1MB, 저장·전송 없음).
  // 버튼을 누르면 지금 화면(원래 크기)은 이 크롬에 lie_missed 로, 최근 1분은 lie_missed_pre(meta.manual) 로 남기고,
  // 친구 코드가 있으면 모으는 곳으로 보내요 (label lie_manual, 30만 자씩 묶음 → Claude 가 pull_data 로 가져가 거탐 창을 찾아 학습).
  // 게임엔 아무것도 안 해요. 이 크롬 페이지가 이미 공유 중인 화면을 저장·전송하는 것뿐이에요.
  const MR = { EVERY: 3000, KEEP: 20, W: 800, Q: 0.75, PACK: 300000, GAP: 10000 };
  const mr = { ring: [], last: 0, cv: null, cx: null, at: 0, busy: false };
  function manualSmall() {
    const w = MR.W, h = Math.round(MR.W * src.h / src.w);
    if (!mr.cv) { mr.cv = document.createElement('canvas'); mr.cx = mr.cv.getContext('2d'); }
    if (mr.cv.width !== w || mr.cv.height !== h) { mr.cv.width = w; mr.cv.height = h; }
    mr.cx.imageSmoothingQuality = 'high';
    mr.cx.drawImage(fc, 0, 0, w, h);
    return canvasToBlob(mr.cv, 'image/jpeg', MR.Q); // toBlob 은 부르는 순간의 그림을 복사해요
  }
  function manualTick(now) {
    if (src.mode !== 'share' || !src.w || mr.busy || now - mr.last < MR.EVERY) return;
    mr.last = now;
    let p; try { p = manualSmall(); } catch (e) { return; }
    p.then((b) => { if (!b) return; mr.ring.push({ t: now, blob: b }); while (mr.ring.length > MR.KEEP) mr.ring.shift(); });
  }
  function flashBtn(b, txt) {
    if (!b) return;
    if (!b.dataset.t) b.dataset.t = b.textContent;
    b.textContent = txt;
    clearTimeout(b._ft);
    b._ft = setTimeout(() => { b.textContent = b.dataset.t; }, 3000);
  }
  async function manualLie() {
    const now = Date.now();
    const fb = (t) => { // 페이지 버튼과 알림 막대 버튼 둘 다 글자로 알려요
      flashBtn($('btnManualLie'), t);
      try { if (pipWin && !pipWin.closed) flashBtn(pipWin.document.getElementById('m'), t); } catch (e) { /* 막대가 닫혔으면 무시 */ }
    };
    if (src.mode !== 'share' || !src.w) { log('거탐 등록: 화면 공유 중이 아니라 남길 화면이 없어요', 'warn'); fb('공유 먼저'); return; }
    if (mr.busy || now - mr.at < MR.GAP) { log('거탐 등록: 방금 눌렀어요 (한 거탐에 한 번이면 돼요)', 'warn'); fb('✓ 이미 됨'); return; }
    mr.busy = true; mr.at = now;
    playSound('soft');
    fb('등록 중…');
    const grp = 'm' + now.toString(36);
    try {
      const fullP = frameBlob(), curP = manualSmall(); // 지금 화면부터 잡아요
      const pre = mr.ring.filter((f) => now - f.t <= MR.KEEP * MR.EVERY + 1500);
      const full = await fullP, cur = await curP;
      const meta0 = { manual: true, grp, w: src.w, h: src.h, best: yolo.last ? yolo.last.best : null, lie: lieDiag() };
      if (full) await DB.add({ ts: now, kind: 'frame', label: 'lie_missed', mime: full.type, blob: full, meta: { ...meta0, before: 0 } });
      for (const f of pre) await DB.add({ ts: f.t, kind: 'frame', label: 'lie_missed_pre', mime: 'image/jpeg', blob: f.blob, meta: { ...meta0, before: now - f.t } });
      refreshCountsSoon();
      saveShotFile('missed');
      let sent = 0;
      if (shareOn()) {
        const list = [...pre, ...(cur ? [{ t: now, blob: cur }] : [])];
        let frames = [], ts = [], size = 0, part = 0;
        const flush = () => {
          if (!frames.length) return;
          sharePush({ v: 1, app: 'alert', kind: 'manual', label: 'lie_manual', uid: shareUid, sid: grp, part, ts: Date.now(), res: [src.w, src.h], surface: crop.rect ? 'tab-crop' : (src.kind || 'screen'), frames, meta: { grp, press: now, t: ts, every: MR.EVERY, best: meta0.best } });
          part++; frames = []; ts = []; size = 0;
        };
        for (const f of list) {
          const b = await blobB64(f.blob);
          if (size + b.length > MR.PACK) flush();
          frames.push(b); ts.push(f.t - now); size += b.length; sent++;
        }
        flush();
      }
      const secs = pre.length ? Math.round((now - pre[0].t) / 1000) : 0;
      log(`거탐 등록: 지금 화면 + 최근 ${secs}초 화면 ${pre.length}장을 남겼어요${shareOn() ? ` · 모으는 곳으로 ${sent}장 보내는 중` : ' (친구 코드가 없어서 이 크롬에만)'}`, 'ok');
      fb('✓ 등록됨');
    } catch (e) { log(`거탐 등록 실패: ${e && e.message}`, 'warn'); fb('등록 실패'); } finally { mr.busy = false; }
  }
  window.__maManual = () => ({ ring: mr.ring.length, at: mr.at, q: share.q.length, kinds: share.q.map((p) => [p.kind, p.frames ? p.frames.length : 0, JSON.stringify(p).length]) });

  // ───────────────────────── 틱 루프 ─────────────────────────
  const tk = { lastPreview: 0, lastCollect: 0 };
  function onTick() {
    const now = Date.now();
    try {
      grabFrame();
      checkBlack(now);
      if (src.mode !== 'none' && src.w) {
        if (now - mm.lastScan >= (S.scanMs || 250)) { mm.lastScan = now; if (S.minimap.roi) scanMinimap(); else autoMinimap(); }
        if (S.rules.rune.enabled && S.rules.rune.curse && now - curse.last >= CURSE.EVERY) { curse.last = now; checkCurse(now); }
        if (S.lie.enabled && S.lie.click !== false && now - clk.last >= CLICK.EVERY) { clk.last = now; checkClickLie(now); }
        if (S.lie.enabled && yolo.ready && !yolo.busy && now - yolo.lastRun >= (yolo.tracks.length && !yolo.active ? Math.min(STAY.GAP, S.lie.interval * 1000 / yolo.nv) : S.lie.interval * 1000 / yolo.nv)) { yolo.lastRun = now; runLie(); }
        // 워커가 응답 없이 오래 걸리면 풀어 줘요
        if (yolo.busy && now - (yolo.busyAt || 0) > 15000) {
          yolo.busy = false; yolo.stalls++;
          if (now - yolo.stallLog > 60000) { yolo.stallLog = now; log('거탐 AI 가 15초 넘게 답이 없어서 다시 돌려요 (이 동안은 거탐을 못 봐요)', 'warn'); }
        }
        if (match.busy && now - (match.busyAt || 0) > 20000) match.busy = false;
        runNextTemplate(now);
        if (S.janus.enabled && S.janus.roi && now - jn.last >= 1000) { jn.last = now; checkJanus(now); }
        if (S.exp.enabled && S.exp.roi && now - xp.last >= (S.exp.everySec || 5) * 1000) { xp.last = now; checkExp(now); }
        if (runeCnn.busy && now - (runeCnn.busyAt || 0) > 5000) runeCnn.busy = false;
        if (S.collect.auto && src.mode === 'share' && mm.last && now - tk.lastCollect >= S.collect.everySec * 1000) {
          tk.lastCollect = now;
          saveSample('minimap', mm.rune.active ? 'auto_rune' : 'auto_none', minimapBlob(), mmMeta());
        }
        checkOdd(now);
        truthTick(now);
        manualTick(now);
      }
      tickTimers(now);
      tickJanus(now);
      tickAlerts(now);
      pollHotkey(now);
      pollUpdate(now);
      updChips();
      if (!document.hidden && now - tk.lastPreview >= 200) { tk.lastPreview = now; drawPreview(); }
    } catch (e) {
      console.error(e);
    }
  }

  function startTicker() {
    try {
      const w = new Worker('js/tick-worker.js');
      w.onmessage = onTick;
      w.onerror = () => { w.terminate(); setInterval(onTick, 250); };
      w.postMessage({ cmd: 'start', ms: 250 });
    } catch (e) {
      setInterval(onTick, 250);
    }
  }

  // ───────────────────────── data-bind ─────────────────────────
  function updShows() {
    for (const el of document.querySelectorAll('[data-show]')) el.textContent = fmtNum(getPath(S, el.dataset.show));
    updQuick();
  }
  // 빠른 설정 줄 (사용자 12-17 "위에 보기 쉬운 원버튼클릭으로 세팅해놔 예를들어 소리 크게 작게"): 아래 설정과 같은 값을 바꿔요
  const QVOL = { s: [0.35, false], m: [0.7, false], l: [1, false], x: [1, true] };
  function updQuick() {
    const q = $('quick');
    if (!q) return;
    for (const b of q.querySelectorAll('[data-qv]')) { const [v, l] = QVOL[b.dataset.qv]; b.classList.toggle('on', Math.abs(Number(S.alerts.volume) - v) < 0.03 && !!S.alerts.loud === l); }
    for (const b of q.querySelectorAll('[data-qr]')) b.classList.toggle('on', Number(S.alerts.repeat) === Number(b.dataset.qr));
    for (const b of q.querySelectorAll('[data-qt]')) { const on = !!getPath(S, b.dataset.qt); b.classList.toggle('on', on); b.classList.toggle('off', !on); b.textContent = `${b.dataset.name} ${on ? '켜짐' : '꺼짐'}`; }
  }
  function quickSet(p, v) { setPath(S, p, v); saveSettings(); bindAll(); onSettingChanged(p, v); }
  function bindQuick() {
    for (const b of document.querySelectorAll('#quick [data-qv]')) b.onclick = () => { const [v, l] = QVOL[b.dataset.qv]; quickSet('alerts.volume', v); quickSet('alerts.loud', l); playSound(soundOf('lie')); };
    for (const b of document.querySelectorAll('#quick [data-qr]')) b.onclick = () => quickSet('alerts.repeat', Number(b.dataset.qr));
    for (const b of document.querySelectorAll('#quick [data-qt]')) b.onclick = () => {
      const on = !!getPath(S, b.dataset.qt);
      if (on && !confirm(`${b.dataset.name}을 끌까요? 끄면 알림이 안 와요`)) return;
      quickSet(b.dataset.qt, !on);
      log(`${b.dataset.name}을 ${on ? '껐어요' : '켰어요'}`, on ? 'warn' : 'ok');
    };
    $('qTest').onclick = () => $('btnTestSound').click();
    updQuick();
  }
  function bindAll() {
    for (const el of document.querySelectorAll('[data-bind]')) {
      const p = el.dataset.bind;
      const v = getPath(S, p);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v == null ? '' : v;
      if (el._bound) continue;
      el._bound = true;
      const ev = el.type === 'range' ? 'input' : 'change';
      el.addEventListener(ev, () => {
        let nv;
        if (el.type === 'checkbox') nv = el.checked;
        else if (el.type === 'number' || el.type === 'range' || (el.tagName === 'SELECT' && [...el.options].every((o) => o.value !== '' && !isNaN(Number(o.value))))) {
          nv = Number(el.value);
          if (!Number.isFinite(nv)) return;
        } else nv = el.value.trim();
        setPath(S, p, nv);
        saveSettings();
        updShows();
        onSettingChanged(p, nv);
      });
    }
    updShows();
  }
  function onSettingChanged(p, v) {
    if (p === 'lie.threads' || p === 'lie.model') { yolo.hits = 0; yolo.active = false; initYolo(); }
    if (p === 'lie.extra') initYoloExtra();
    if (p === 'lie.enabled' && !v) { yolo.active = false; yolo.hits = 0; }
    if (p.startsWith('rules.rune')) { mm.rune.hits = 0; mm.rune.active = mm.rune.active && S.rules.rune.enabled; }
    if (p.startsWith('rules.user')) { mm.user.hits = 0; mm.user.active = mm.user.active && S.rules.user.enabled; }
    if (p === 'alerts.notify' && v && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(updNotifState).catch(() => {});
    }
    if (p === 'exp.mode') resetExp();
    if (p.startsWith('exp.')) updExp(Date.now());
    if (p === 'janus.enabled' && !v) { jn.endAt = null; jn.ends = []; jn.pending = null; }
    if (p.startsWith('collect.share')) updShareStat();
    if (p === 'stream.crop') { cropReset(); resetDetectors(); }
  }

  // ───────────────────────── 설정 백업 ─────────────────────────
  function exportCfg() {
    const data = { app: 'alert', version: 1, settings: S, templates, runeIcon, ignore: ignoreList, lieIgnore, glyphs };
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `alert-settings-${stamp(new Date()).slice(0, 8)}.json`);
    log('설정 파일을 저장했어요 (웹훅·토큰도 들어 있으니 남에게 주지 마세요)', 'ok');
  }
  async function importCfg(file) {
    if (!file) return;
    try {
      applyCfg(JSON.parse(await file.text()));
      log('설정을 불러왔어요', 'ok');
    } catch (e) {
      log(`설정을 불러오지 못했어요: ${e && e.message}`, 'warn');
    }
  }
  // 바로가기로 처음 열 때 (사용자 12-05: 원클릭 세팅): 주소의 preset=laptop|pc 면 사이트의 기본 설정(presets/…json)을,
  // code=… 면 친구 코드를 넣어요. 기본 설정은 '아직 아무것도 안 맞춘 크롬'(미니맵 영역 없음)에 처음 한 번만 — 직접 바꾼 설정은 안 덮어요.
  async function applyLaunchParams() {
    const q = new URLSearchParams(location.search);
    const preset = (q.get('preset') || '').trim(), code = (q.get('code') || '').trim().toLowerCase();
    if (/^(laptop|pc)$/.test(preset)) {
      let done = '';
      try { done = localStorage.getItem('ma.preset') || ''; } catch (e) { done = ''; }
      if (!done && !S.minimap.roi) {
        try {
          const r = await fetch(`presets/${preset}.json`, { cache: 'no-cache' });
          if (!r.ok) throw new Error(String(r.status));
          applyCfg(await r.json());
          try { localStorage.setItem('ma.preset', preset); } catch (e) { /* 무시 */ }
          log(`기본 설정을 넣었어요 (${preset === 'pc' ? 'PC' : '노트북'}용: 미니맵 영역·룬·거탐 기준·소리${preset === 'pc' ? '·서브 모니터 큰 알림 창' : ''})`, 'ok');
        } catch (e) { log('기본 설정을 받지 못했어요 (인터넷 확인). 다음에 열 때 다시 해요', 'warn'); }
      }
      // PC 는 서브 모니터 큰 알림 창을 기본으로 켜요 (사용자 12-08 "기본적으로 다 해놔"). 이미 쓰던 PC 에도 한 번만 — 그 뒤에 직접 끄면 그대로 둬요
      let popOn = '';
      try { popOn = localStorage.getItem('ma.popupDefault') || ''; } catch (e) { popOn = ''; }
      if (preset === 'pc' && !popOn) {
        if (!S.alerts.popup.enabled) { S.alerts.popup.enabled = true; saveSettings(); bindAll(); log('서브 모니터 큰 알림 창을 켰어요 (PC 기본)', 'ok'); }
        try { localStorage.setItem('ma.popupDefault', '1'); } catch (e) { /* 무시 */ }
      }
      // 노트북 거탐 검사 간격 2초 → 1초 (사용자 12-13 "나오자마자 1초만에"). 이미 쓰던 크롬에도 한 번만, 예전 기본값 2 일 때만 —
      // 게임이 버벅여서 직접 2 로 되돌리면 그대로 둬요
      let fastOn = '';
      try { fastOn = localStorage.getItem('ma.lieFast') || ''; } catch (e) { fastOn = ''; }
      if (preset === 'laptop' && !fastOn) {
        if (Number(S.lie.interval) === 2) { S.lie.interval = 1; saveSettings(); bindAll(); log('거탐 검사를 1초마다로 바꿨어요 (게임이 버벅이면 [거짓말 탐지기]의 검사 간격을 2로)', 'ok'); }
        try { localStorage.setItem('ma.lieFast', '1'); } catch (e) { /* 무시 */ }
      }
    }
    // 알림 소리 크게 (사용자 12-09 "노트북 알림 소리 크게, PC도"): 이미 쓰던 크롬에도 한 번만 소리 크기 1 + '소리 더 크게' 켬.
    // 그 뒤에 직접 줄이면 그대로 둬요. 소리 크기 0(일부러 끈 것)은 안 건드려요
    let loudOn = '';
    try { loudOn = localStorage.getItem('ma.loudDefault') || ''; } catch (e) { loudOn = ''; }
    if (!loudOn) {
      const v = Number(S.alerts.volume);
      if (v > 0 && v < 1) S.alerts.volume = 1;
      S.alerts.loud = true;
      saveSettings(); bindAll();
      log('알림 소리를 크게 했어요 (소리 크기 1 + 소리 더 크게). [알림 방법]에서 줄일 수 있어요', 'ok');
      try { localStorage.setItem('ma.loudDefault', '1'); } catch (e) { /* 무시 */ }
    }
    if (/^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(code) && S.collect.share.code !== code) {
      S.collect.share.code = code; S.collect.share.enabled = true; saveSettings(); bindAll(); updShareStat();
      log('친구 코드를 넣었어요 (모으는 곳으로 보내기 켜짐)', 'ok');
    }
  }
  function applyCfg(data) {
    {
      if (!isPlainObj(data) || !isPlainObj(data.settings)) throw new Error('알리미 설정 파일이 아니에요');
      const oldThreads = S.lie.threads;
      S = deepMerge(clone(DEFAULTS), data.settings);
      saveSettings();
      templates = Array.isArray(data.templates) ? data.templates : [];
      saveTemplates();
      tplState.clear(); tplImgs.clear(); tplCache.clear();
      setRuneIcon(isPlainObj(data.runeIcon) ? data.runeIcon : null);
      ignoreList = Array.isArray(data.ignore) ? data.ignore : [];
      saveIgnore();
      lieIgnore = normLieIgnore(data.lieIgnore);
      saveLieIgnore();
      if (isPlainObj(data.glyphs)) {
        glyphs = data.glyphs;
        for (const k of ['janus', 'exp']) if (!isPlainObj(glyphs[k])) glyphs[k] = { glyphs: {} };
        saveGlyphs();
        for (const t of Object.values(trainers)) t.updKnown();
      }
      bindAll(); updSwatches(); updIgnoreState(); renderTemplates(); renderTimers(); updRoiTexts(); resetMinimap(); updShareStat();
      if (S.lie.threads !== oldThreads) initYolo();
    }
  }
  function resetCfg() {
    if (!confirm('설정, 등록한 이미지, 룬 아이콘, 무시한 자리, 타이머, 배운 숫자 모양을 모두 초기화할까요? (학습 데이터는 남아요)')) return;
    for (const k of ['ma.settings', 'ma.templates', 'ma.runeIcon', 'ma.ignore', 'ma.lieIgnore', 'ma.timerRun', 'ma.glyphs', 'ma.sounds']) store.del(k);
    location.reload();
  }

  // ───────────────────────── 버튼 연결 ─────────────────────────
  function wire() {
    $('btnShare').onclick = startShare;
    if ($('btnPopupScreens')) $('btnPopupScreens').onclick = () => fillPopupScreens(true);
    if ($('popupScreen')) $('popupScreen').onchange = (e) => { S.alerts.popup.screen = e.target.value; saveSettings(); };
    if ($('btnTestPopup')) $('btnTestPopup').onclick = () => { ensureAudio(); fireAlert('lie', 'test-popup', '알림 창 시험이에요 (클릭하면 닫혀요)', { force: true, noShot: true, noPhone: true }); if (!S.alerts.popup.enabled) openAlertWin('lie', '알림 창 시험이에요 (클릭하면 닫혀요)'); };
    if ($('btnCam')) $('btnCam').onclick = startCamera;
    $('btnStop').onclick = stopSource;
    bindQuick();
    $('btnTestImg').onclick = () => { ensureAudio(); $('fileTestImg').value = ''; $('fileTestImg').click(); };
    $('fileTestImg').onchange = (e) => loadTestImage(e.target.files[0]);
    $('btnPip').onclick = openPip;
    $('btnAck').onclick = ackAlert;
    $('btnRoiMini').onclick = () => setMode('roi-mini');
    $('btnRoiLie').onclick = () => setMode('roi-lie');
    $('btnCrop').onclick = () => setMode('crop');
    $('btnCrop2').onclick = () => setMode('crop');
    $('btnRoiJanus').onclick = () => setMode('roi-janus');
    $('btnRoiExp').onclick = () => setMode('roi-exp');
    $('btnExpReset').onclick = () => { resetExp(); log('경험치 기록을 다시 시작해요'); };
    $('btnLieRoiClear').onclick = () => { S.lie.roi = null; S.lie.ref = null; saveSettings(); updRoiTexts(); log('거탐 감시 영역: 전체 화면'); };

    for (const b of document.querySelectorAll('[data-pick]')) {
      b.onclick = () => {
        pickMode = pickMode === b.dataset.pick ? null : b.dataset.pick;
        for (const x of document.querySelectorAll('[data-pick]')) x.classList.toggle('on', x.dataset.pick === pickMode);
        if (pickMode && !mm.last) log('미니맵 영역을 지정하고 화면이 들어온 뒤에 색을 찍어 주세요', 'warn');
      };
    }
    $('mmZoom').addEventListener('click', (e) => {
      if (!pickMode || !mm.last) return;
      const c = $('mmZoom'), r = c.getBoundingClientRect();
      const z = c.width / mm.last.width;
      const px = Math.floor(((e.clientX - r.left) / r.width) * c.width / z);
      const py = Math.floor(((e.clientY - r.top) / r.height) * c.height / z);
      const img = mm.last;
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let y = py - 1; y <= py + 1; y++) for (let x = px - 1; x <= px + 1; x++) {
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        const j = (y * img.width + x) * 4;
        sr += img.data[j]; sg += img.data[j + 1]; sb += img.data[j + 2]; n++;
      }
      if (!n) return;
      const col = [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)];
      if (pickMode === 'rune' && mmStream() && !runePurple(col)) {
        // 41차: 방송 화면은 색이 흐려서 찍힌 색이 보라가 아니면 저장하지 않아요 (흐린 색은 헛알림이 나요)
        log(`찍힌 색 RGB(${col.join(', ')})은 방송 때문에 흐려서 룬 색으로 쓰지 않았어요. 룬 색은 그대로 RGB(${S.rules.rune.color.join(', ')})예요`, 'warn');
        pickMode = null;
        for (const x of document.querySelectorAll('[data-pick]')) x.classList.remove('on');
        return;
      }
      S.rules[pickMode].color = col;
      saveSettings();
      updSwatches();
      mm[pickMode].hits = 0;
      log(`${pickMode === 'rune' ? '룬' : '다른 유저'} 색을 RGB(${col.join(', ')})로 정했어요`, 'ok');
      pickMode = null;
      for (const x of document.querySelectorAll('[data-pick]')) x.classList.remove('on');
      scanMinimap();
    });
    $('btnRuneIconClear').onclick = () => { setRuneIcon(null); log('룬 아이콘 학습을 지웠어요'); };
    $('btnIgnoreClear').onclick = () => { ignoreList = []; saveIgnore(); updIgnoreState(); log('무시한 자리를 모두 지웠어요'); };
    $('btnLieIgnoreClear').onclick = () => { lieIgnore = []; saveLieIgnore(); updIgnoreState(); log('거탐 오알림 자리를 모두 지웠어요'); };
    $('btnUpdNow').onclick = async () => {
      if (!LOCAL_SERVER) { $('updState').textContent = '웹사이트 버전은 늘 최신이에요 (새로고침하면 새 버전)'; return; }
      try { await fetch('update', { method: 'POST', body: 'now', headers: { 'Content-Type': 'text/plain' } }); } catch (e) { log('업데이트 확인을 시작하지 못했어요', 'warn'); return; }
      $('updState').textContent = '확인 중…';
      log('거탐 모델 업데이트를 확인하고 있어요');
      for (const ms of [4000, 12000, 30000, 90000]) setTimeout(() => pollUpdate(Date.now(), true), ms);
    };
    // '거탐/룬을 놓쳤어요' 수동 버튼은 11-29 에 뺐다가(사용자: 불안), 12-11 사용자 요청으로 '거탐 수동 등록'만 맨 위에 다시 넣었어요
    $('btnManualLie').onclick = () => manualLie();

    $('btnAddTimer').onclick = () => {
      S.timers.push({ id: `t${Date.now()}`, name: `타이머 ${S.timers.length + 1}`, minutes: 30, repeat: false, warn: true });
      saveSettings();
      renderTimers();
    };

    $('btnTestSound').onclick = () => { playSound(soundOf('lie')); setTimeout(() => playSound(soundOf('rune')), 1600); };
    $('soundFileLie').onchange = (e) => { setMySound('lie', e.target.files[0]); e.target.value = ''; };
    $('soundFileRune').onchange = (e) => { setMySound('rune', e.target.files[0]); e.target.value = ''; };
    $('btnSoundFileLie').onclick = () => { ensureAudio(); $('soundFileLie').click(); };
    $('btnSoundFileRune').onclick = () => { ensureAudio(); $('soundFileRune').click(); };
    $('btnSoundFileClear').onclick = () => { mySounds = {}; store.del('ma.sounds'); delete myBufs.lie; delete myBufs.rune; updMySoundState(); log('내 소리 파일을 지웠어요'); };
    $('btnTestFlash').onclick = async () => {
      await checkFlash();
      if (!flashOk) { log('화면 테두리 깜빡임은 윈도우에서 start.bat으로 열었을 때만 돼요', 'warn'); return; }
      requestFlash('lie', 2);
      setTimeout(() => requestFlash('rune', 2), 2300);
    };
    $('btnTestAlert').onclick = () => { ensureAudio(); fireAlert('system', 'test', '알림 시험이에요', { force: true }); };
    // 거탐·룬 알림을 실제와 같은 경로로 울려요 (학습 데이터·거탐기록·휴대폰 전송은 안 해요)
    $('btnTestLie').onclick = () => { ensureAudio(); fireAlert('lie', 'test-lie', '거탐 알림 시험이에요', { force: true, noShot: true, noPhone: true }); };
    $('btnTestRune').onclick = () => { ensureAudio(); fireAlert('rune', 'test-rune', '룬 알림 시험이에요', { force: true, noShot: true, noPhone: true }); };
    // 10초 뒤 시험 (사용자 12-07: 창을 최소화해도 소리·화면이 나오는지). 창이 내려가 있으면 크롬이 타이머를 1초 단위로 늦출 수 있어서 1초쯤 늦을 수 있어요
    // (실제 감지는 tick 워커로 돌아서 이 늦춤을 안 받아요)
    const later = (kind, msg) => {
      ensureAudio();
      const at = Date.now() + 10000;
      log(`${kind === 'lie' ? '거탐' : '룬'} 시험이 10초 뒤에 울려요. 지금 창을 내려 두세요`, 'ok');
      const chk = setInterval(() => { if (Date.now() >= at) { clearInterval(chk); fireAlert(kind, `test-${kind}-later`, msg, { force: true, noShot: true, noPhone: true }); } }, 250);
    };
    if ($('btnTestLieLater')) $('btnTestLieLater').onclick = () => later('lie', '거탐 시험 (10초 뒤)이에요');
    if ($('btnTestRuneLater')) $('btnTestRuneLater').onclick = () => later('rune', '룬 시험 (10초 뒤)이에요');
    $('btnNotifPerm').onclick = async () => {
      if (!('Notification' in window)) return updNotifState();
      try { await Notification.requestPermission(); } catch (e) { /* 무시 */ }
      updNotifState();
    };
    $('btnTestPhone').onclick = async () => {
      if (!S.alerts.discord && !(S.alerts.tgToken && S.alerts.tgChat)) { $('phoneState').textContent = '디스코드 웹훅이나 텔레그램 토큰·채팅 ID를 먼저 넣어 주세요'; return; }
      $('phoneState').textContent = '보내는 중…';
      await sendPhone('system', '시험 전송이에요', makeShot(), true);
    };

    if ($('btnShareTest')) $('btnShareTest').onclick = shareTest;
    if ($('btnMmPromptSet')) $('btnMmPromptSet').onclick = () => { setMode('roi-mini'); $('mmPrompt').hidden = true; ready.mmDismissed = true; };
    if ($('btnMmPromptLater')) $('btnMmPromptLater').onclick = () => { $('mmPrompt').hidden = true; ready.mmDismissed = true; };
    $('btnExportZip').onclick = () => exportZip(false);
    if ($('btnExportNew')) $('btnExportNew').onclick = () => exportZip(true);
    $('btnClearData').onclick = async () => {
      if (!confirm('모은 학습 데이터를 모두 지울까요? 되돌릴 수 없어요.')) return;
      try { await DB.clear(); known.local = []; saveLocalKnown(); store.del('ma.mapGroups'); updKnownState(); $('dataState').textContent = '모두 지웠어요 (이 크롬에서 묶은 비슷한 화면 기록도)'; refreshCounts(); } catch (e) { $('dataState').textContent = `지우기 실패: ${e && e.message}`; }
    };
    $('btnExportCfg').onclick = exportCfg;
    $('btnImportCfg').onclick = () => { $('fileCfg').value = ''; $('fileCfg').click(); };
    $('fileCfg').onchange = (e) => importCfg(e.target.files[0]);
    $('btnResetCfg').onclick = resetCfg;

    const isTyping = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    document.addEventListener('keydown', (e) => {
      if (isTyping(e.target)) return;
      if (cur && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); ackAlert(); return; }
      if (e.key === 'Escape' && mode) setMode(null);
      if (e.key === 'Escape' && pickMode) { pickMode = null; for (const x of document.querySelectorAll('[data-pick]')) x.classList.remove('on'); }
    });
    const unlock = () => { ensureAudio(); };
    document.addEventListener('pointerdown', unlock, { once: true, capture: true });
    document.addEventListener('pointerdown', () => { if (pipWin) fitPip(); }, true); // 막대가 크게 열렸으면 알리미 창 클릭으로도 줄이기
    document.addEventListener('keydown', unlock, { once: true, capture: true });
  }

  // ───────────────────────── 시작 ─────────────────────────
  function boot() {
    wire();
    bindAll();
    updSwatches();
    setRuneIcon(runeIcon);
    updIgnoreState();
    updNotifState();
    initMatch();
    renderTemplates();
    renderTimers();
    updShareUi();
    drawMmZoom();
    drawPreview();
    refreshCounts();
    loadKnown();
    updShareStat();
    applyLaunchParams();
    makeTrainer('janusLearn', 'janus', () => S.janus, '야누스 숫자', '1:17');
    makeTrainer('expLearn', 'exp', () => S.exp, '경험치 글자', '12.345%');
    updExp(Date.now());
    initYolo();
    checkLieModels();
    initYoloExtra();
    initRuneCnn();
    checkFlash();
    updMySoundState();
    decodeMySound('lie'); decodeMySound('rune');
    startTicker();
    fillPopupScreens(false);
    if (AUTOSTART) {
      log('바로가기로 열었어요. 화면 공유를 바로 시작해요.');
      // 알리미 창을 처음 클릭하면 알림 막대(항상 맨 위, 알림 때 번쩍)를 열어요. 크롬이 이 창은 클릭 없이 못 열게 해서 하루 한 번 클릭.
      // 누워서 노트북: 메이플 위에 떠요. 책상 메인 컴: 큰 알림 창은 '지금 쓰고 있는 창' 뒤에 깔릴 수 있어서(윈도우 규칙, 시험함)
      // 항상 맨 위인 이 창을 서브 모니터 구석에 같이 두면 어떤 창을 쓰고 있어도 보여요.
      // 12-08 PC 는 막대 대신 서브 모니터 테두리(늘 맨 위)가 그 역할을 해요 → PC 는 막대를 저절로 안 열어요 (IS_PC)
      if (IS_PC) log('PC: 알림은 소리 + 서브 모니터 큰 알림 창 + 서브 모니터 테두리로 와요 (알림 막대는 안 열어요. 필요하면 [알림 막대] 버튼)');
      else {
        log(pipMini()
          ? '알리미 창을 한 번 클릭하면 구석 알림 네모가 열려요 (항상 맨 위, 알림 때 네모 전체가 번쩍). 크게 뜨면 그 창을 한 번 더 누르면 작아져요 → 구석으로 끌어다 두고, 너무 작으면 모서리를 끌어 키우세요 (키운 크기는 그대로 둬요). 미니맵·화면 가운데 위는 피해서 두세요'
          : '알리미 창을 한 번 클릭하면 알림 막대가 열려요 (항상 맨 위). 크게 뜨면 그 창을 한 번 더 누르면 얇은 막대로 줄어요 → 화면 위·아래 가장자리로 끌어다 두세요');
        // 첫 클릭은 알림 막대만 열어요. 같은 클릭으로 '창 관리' 권한까지 물었더니 막대가 클릭을 먼저 써 버려서 권한 창이 안 떴어요
        // (12-08 PC: "창 관리 권한이 없어서 화면 목록을 못 읽었어요"). 권한은 준비 상태 줄의 [허용하기] 버튼으로 따로 물어요
        document.addEventListener('pointerdown', () => { if (!pipWin) openPip(); }, { once: true, capture: true });
      }
      setTimeout(() => { if (src.mode === 'none') startShare(); }, 1500);
    } else log('알리미를 열었어요. 화면 공유를 시작하세요.');
  }
  // 왼쪽 화면 고정 (사용자 12-08): 맨 위 메뉴줄 높이만큼 아래에 붙어요. 메뉴줄이 두 줄이 되면 다시 재요
  {
    const hd = document.querySelector('header');
    const setH = () => document.documentElement.style.setProperty('--hdrH', (hd ? hd.offsetHeight : 64) + 'px');
    setH();
    if (hd && window.ResizeObserver) new ResizeObserver(setH).observe(hd);
  }
  boot();

  // 헤드리스 테스트용으로만 상태를 살짝 보여 줘요.
  window.__ma = { get state() { return { src: { mode: src.mode, w: src.w, h: src.h }, yolo: { ready: yolo.ready, error: yolo.error, last: yolo.last, active: yolo.active, extraReady: yolo2.ready }, alert: cur && { kind: cur.kind, msg: cur.msg }, janus: { text: jn.text, sec: jn.sec, endAt: jn.endAt, alerted: jn.alerted }, exp: { pct: xp.pct, text: xp.text, n: xp.series.length, level: xp.level }, runeCnn: { ready: runeCnn.ready }, rune: { active: mm.rune.active, passed: mm.rune.passed.length, cands: mm.rune.cands.length, ncc: mm.rune.cands.map((b) => (b.ncc == null ? null : Math.round(b.ncc * 100) / 100)), icon: !!runeIcon, cd: mm.rune.cands.map((b) => [b.area, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1, b.ring ? Math.round(b.ring * 100) / 100 : null, Math.round(b.cx), Math.round(b.cy)]) } }; }, expStats: () => expStats(Date.now()), glyphs: () => glyphs };
})();
