const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// 실제 단면의 좌표 변환과 클릭 판정을 함께 검사한다.
let frame, saved, selected, resize, volume;
const screen = { innerWidth: 1280 };
const toggle = { setAttribute() {} };
const context = new Proxy(
  {
    createRadialGradient: () => ({ addColorStop() {} }),
  },
  { get: (object, key) => object[key] ?? (() => {}) },
);
const canvas = {
  clientWidth: 950,
  clientHeight: 600,
  getContext: () => context,
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
  classList: { toggle() {} },
  addEventListener() {},
  removeAttribute() {},
  setPointerCapture() {},
};
const create = vm.runInNewContext(fs.readFileSync('src/scene.js', 'utf8') + '\ncreateScene;', {
  devicePixelRatio: 1,
  window: screen,
  document: {
    createElement: () => canvas,
    getElementById: id => (id === 'touchMode' ? toggle : {}),
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 188 }) }),
  },
  ResizeObserver: class {
    constructor(update) {
      this.observe = resize = update;
    }
  },
  requestAnimationFrame: callback => {
    frame = callback;
  },
  renderAtlas(view, { mapBox, hits, zoom, rot }) {
    if (!mapBox) {
      volume = { zoom, rot };
      return;
    }
    for (const [i, percent] of [0.25, 0.75].entries()) {
      const x = mapBox.x + mapBox.w * percent;
      const y = mapBox.y + mapBox.h * percent;
      hits.push({ x, y, i, j: 0, r: 8 });
    }
  },
});
const scene = create(
  canvas,
  (_, i) => {
    selected = i;
  },
  null,
  () => {
    saved = scene.mapState();
  },
);
const view = {};
scene.view(true, view);
scene.select(0, 0);
frame(0);
scene.scaleMap(1.5);
scene.scaleMap(1.5);
assert.equal(saved.scale, 2.25);
const center = { clientX: 217 + (950 - 217) / 2, clientY: 78 + (600 - 78 - 77) / 2 };
function click(point, expected) {
  point = { ...point, pointerId: 1, button: 0 };
  frame(0);
  selected = null;
  canvas.onpointerdown(point);
  canvas.onpointerup(point);
  assert.equal(selected, expected);
}
click(center, 0);
scene.select(0, 1);
click(center, 1);
canvas.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
const shifted = { ...center, clientX: center.clientX + 60 };
click(shifted, 1);
scene.view(false);
scene.view(true, view);
scene.select(0, 1);
scene.restoreMap(saved);
click(shifted, 1);
assert.deepEqual(scene.mapState(), saved);
scene.scaleMap(2.25);
screen.innerWidth = canvas.clientWidth = 390;
canvas.clientHeight = 700;
resize();
assert.equal(saved.scale, 5.0625);
click({ clientX: 12 + (390 - 12) / 2, clientY: 200 + (700 - 200 - 85) / 2 }, 1);
screen.innerWidth = 1280;
canvas.clientWidth = 950;
canvas.clientHeight = 600;
resize();
click(center, 1);
scene.scaleMap(0);
assert.equal(saved.scale, 1);
console.log('확대, 선택 글자 이동, 단면 위치 복원과 클릭 좌표 확인');

const touch = (pointerId, dx) => ({
  ...center,
  clientX: center.clientX + dx,
  button: 0,
  pointerId,
  pointerType: 'touch',
});
canvas.style = {};
selected = null;
canvas.onpointerdown(touch(1, -60));
canvas.onpointerdown(touch(2, 60));
canvas.onpointermove(touch(3, 300));
assert.equal(scene.mapState().scale, 1);
canvas.onpointermove(touch(1, -120));
canvas.onpointermove(touch(2, 120));
assert.equal(scene.mapState().scale, 2);
assert.equal(scene.mapState().x, -0.5);
canvas.onpointerup(touch(2, 120));
canvas.onlostpointercapture(touch(2, 120));
canvas.onpointermove(touch(1, -119));
assert.ok(Math.abs((scene.mapState().x + 0.5) * (950 - 217) - 1) < 1e-6);
canvas.onpointercancel(touch(1, -119));
assert.deepEqual(saved, scene.mapState());
assert.equal(selected, null);
canvas.onpointerdown(touch(4, 0));
canvas.onlostpointercapture(touch(4, 0));
canvas.onpointermove(touch(4, 100));
assert.deepEqual(saved, scene.mapState());
canvas.onpointerdown({ ...touch(5, 0), button: 2 });
canvas.onpointerup(touch(5, 0));
assert.equal(selected, null);
console.log('단면 두 손가락 확대, 한 손가락 이동, 포인터 취소 처리 확인');

scene.view(false, view);
frame(0);
const originalRotation = volume.rot;
canvas.onpointerdown(touch(1, -40));
canvas.onpointerdown(touch(2, 40));
canvas.onpointermove(touch(1, -120));
frame(0);
assert.equal(volume.zoom, 2);
assert.equal(volume.rot, originalRotation);
canvas.onpointerup(touch(1, -120));
canvas.onpointermove(touch(2, 41));
frame(0);
assert.ok(Math.abs(volume.rot - originalRotation - 0.009) < 1e-6);
canvas.onpointerup(touch(2, 41));
assert.equal(selected, null);

screen.innerWidth = 390;
scene.view(true, view);
frame(0);
scene.scaleMap(2.25);
const initialY = scene.mapState().y;
canvas.onpointerdown(touch(1, 0));
canvas.onpointermove({ ...touch(1, 0), clientY: center.clientY + 30 });
canvas.onpointercancel(touch(1, 0));
assert.equal(scene.mapState().y, initialY);
toggle.onclick();
assert.equal(toggle.textContent, '조작 종료');
canvas.onpointerdown(touch(1, 0));
canvas.onpointermove({ ...touch(1, 0), clientY: center.clientY + 30 });
canvas.onpointerup(touch(1, 0));
assert.notEqual(scene.mapState().y, initialY);
toggle.onclick();
assert.equal(toggle.textContent, '화면 조작');

let message;
context.fillText = text => (message = text);
scene.waitForTrace();
assert.equal(canvas.inert, true);
assert.equal(toggle.disabled, true);
assert.equal(message, '학습 기록 복원 중');
scene.waitForTrace(true);
assert.equal(message, '학습 기록 복원 실패');
click(center, null);
scene.view(false, view);
frame(0);
assert.equal(canvas.inert, false);
assert.equal(toggle.disabled, false);
