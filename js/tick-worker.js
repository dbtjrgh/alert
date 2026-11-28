// 크롬은 뒤에 있는 탭의 타이머를 느리게 돌려요. 워커 안의 타이머는 덜 느려져서 여기서 박자를 보내요.
'use strict';
let id = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.cmd === 'start') {
    if (id) clearInterval(id);
    id = setInterval(() => self.postMessage('tick'), m.ms);
  } else if (m.cmd === 'stop') {
    if (id) clearInterval(id);
    id = null;
  }
};
