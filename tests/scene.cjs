const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// 실제 단면의 좌표 변환과 클릭 판정을 함께 검사한다.
let frame, saved, selected, resize;
const screen = { innerWidth: 1280 };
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
    getElementById: () => ({}),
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
  renderAtlas(view, { mapBox, hits }) {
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
