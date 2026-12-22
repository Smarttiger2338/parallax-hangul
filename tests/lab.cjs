// 분석창은 실제 HTML의 버튼과 입력 필드에 연결하고 그림 출력만 생략한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { blockAtlas, blocks, mistakeList, transformInk, occlusion } = require('../scripts/models.cjs');

const html = fs.readFileSync('index.html', 'utf8');
const elements = new Map();
function element() {
  return {
    dataset: {},
    children: [],
    style: { setProperty() {} },
    classList: { remove() {}, toggle() {} },
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    setAttribute() {},
    getContext() {
      return { clearRect() {}, drawImage() {}, fillRect() {} };
    },
  };
}
for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
  assert.ok(!elements.has(id), '중복된 id ' + id);
  elements.set(id, element());
}
const $ = id => {
  assert.ok(elements.has(id), '누락된 id ' + id);
  return elements.get(id);
};
const tabs = new Map();
for (const [, panel] of html.matchAll(/data-panel="(\w+)"/g)) {
  const button = element();
  button.dataset.panel = panel;
  $('analysisTabs').append(button);
  tabs.set(panel, button);
}
const atlas = blockAtlas();
const context = {
  $,
  blocks,
  blockMode: true,
  isMulticlass: true,
  writing: false,
  epoch: 35,
  glyph: blocks.index('결'),
  view: atlas.subset(),
  visibleFrames: () => context.view.frames,
  taskKind: () => 'block',
  mistakeList,
  transformInk,
  occlusion,
  coach: { predictAt: (kind, x, at) => atlas.classify(x, null, at)[0] },
  lessonPreview: x => x,
  quickAnswer: p => p.label,
  lessonCount: String,
  formatCount: String,
  window: { addEventListener() {} },
  document: { createElement: element },
  Option: class {},
  dialog() {},
  clearTimeout() {},
  setTimeout(fn) {
    fn();
  },
};
vm.runInNewContext(fs.readFileSync('src/lab.js', 'utf8') + '\nsetupAnalysis();', context);

for (const button of [tabs.get('heat'), $('openHeat')]) {
  $('openAnalysis').onclick();
  $('mistakeKind').value = '4';
  $('mistakeKind').onchange();
  $('nextMistake').onclick();
  assert.match($('mistakeName').textContent, /정답 출/);
  button.onclick();
  assert.match($('heatNote').textContent, /^출/);
  assert.match($('answerA').textContent, /춭/);
  $('mapA').onkeydown({ key: 'ArrowRight', preventDefault() {} });
  assert.match($('heatReadout').textContent, /행 .*열 가림/);
  $('returnSource').onclick();
  assert.match($('heatNote').textContent, /^결/);
}
console.log('두 히트맵 경로, 선택 칸, 처음 글자로 돌아가기 확인');
