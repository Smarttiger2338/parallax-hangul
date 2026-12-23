const assert = require('node:assert/strict');
const { scoreText, inkTrace, renderInkTrace } = require('../scripts/models.cjs');

assert.equal(scoreText(Math.fround(1 - 1e-9)), '>99.9%');
assert.equal(scoreText(0.999), '99.9%');
const paths = [
  [
    [0.2, 0.1],
    [0.2, 0.9],
  ],
  [
    [0.2, 0.5],
    [0.6, 0.5],
  ],
];
const results = Array.from({ length: 36 }, (_, j) => ({
  a: { label: 'ㅏ', score: 0.7 },
  b: { label: j ? 'ㅏ' : 'ㅑ', score: 0.9 },
  diff: !j,
}));
const trace = inkTrace(paths, results, '내 손글씨');
assert.deepEqual(trace.paths[0], [
  [-0.25, 0.5],
  [-0.25, -0.5],
]);
assert.equal(paths[0][0][1], 0.1);
assert.equal(trace.rows.filter(r => r.diff).length, 1);
assert.deepEqual(trace.rows[0].models, [results[0].a, results[0].b]);
assert.deepEqual(inkTrace(paths, [{ a: 0.1, b: 0.5, diff: true }]).rows[0].models, [
  { label: 'ㅁ', score: 0.9 },
  { label: 'ㅇ', score: 0.5 },
]);
const check = (...args) =>
  args.forEach(n => {
    if (typeof n === 'number') assert(Number.isFinite(n));
  });
const ctx = {
  beginPath: check,
  lineTo: check,
  moveTo: check,
  stroke: check,
  fill: check,
  save: check,
  restore: check,
  arc: check,
  drawImage: check,
  roundRect: check,
};
for (const [W, H] of [
  [365, 540],
  [943, 559],
])
  for (const epoch of [0, 16, 35]) {
    const hits = [],
      captions = [];
    renderInkTrace(trace, {
      ctx,
      W,
      H,
      epoch,
      hits,
      tilt: 0.44,
      rot: -1.35,
      zoom: 1,
      stars: [],
      dot: check,
      line: check,
      halos: [],
      text: (str, x, y) => {
        check(x, y);
        captions.push(str);
      },
    });
    assert.equal(hits.length, 72);
    for (let j = 0; j < 36; j++) assert.equal(hits.filter(p => p.j === j).length, 2);
    for (const { x, y } of hits) assert(x > 0 && x < W && y > 0 && y < H);
    assert.equal(captions.length, 2);
    assert(captions[1].includes(epoch ? 'ㅏ' : 'ㅑ'));
  }
console.log('Passed trace geometry, 72 prediction points, labels and binary confidence tests.');

// 예시를 보는 동안 원래 글씨와 새 입력을 구분한다.
{
  const vm = require('node:vm'),
    fs = require('node:fs');
  const nodes = {
    undo: { querySelector: () => ({}) },
    erase: {},
    restoreDraft: {},
    prompt: {},
    openDrafts: {},
    drafts: {},
    newDraft: {},
  };
  const createPad = vm.runInNewContext(fs.readFileSync('src/ink.js', 'utf8') + '\ncreatePad;', {
    document: { getElementById: id => nodes[id] },
    requestAnimationFrame: fn => fn(),
  });
  const canvas = {
    getContext: () => new Proxy({}, { get: () => () => {} }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    focus() {},
    setPointerCapture() {},
  };
  let current;
  const example = createPad(
    canvas,
    (paths, label) => {
      current = { paths, label };
      return !!require('../scripts/models.cjs').rasterInk(paths);
    },
    () => {},
  );
  function draw(x, y) {
    const event = { pointerId: 1, button: 0, clientX: 10, clientY: 10, preventDefault() {} };
    canvas.onpointerdown(event);
    canvas.onpointerup({ ...event, type: 'pointerup', clientX: x, clientY: y });
  }
  draw(90, 10);
  example(paths, 'ㅏ');
  assert.equal(current.label, 'ㅏ');
  draw(10, 90);
  assert.equal(current.paths.length, 1);
  assert.equal(current.paths[0][1][0], 0.1);
  assert.equal(nodes.restoreDraft.hidden, false);
  nodes.restoreDraft.onclick();
  assert.equal(current.paths[0][1][0], 0.9);
  nodes.restoreDraft.onclick();
  assert.equal(current.paths[0][1][0], 0.1);
  nodes.undo.onclick();
  assert.equal(current.paths.length, 0);
  nodes.restoreDraft.onclick();
  assert.equal(current.paths[0][1][0], 0.9);
  example(paths, 'ㅏ');
  nodes.erase.onclick();
  assert.equal(current.paths.length, 0);
  nodes.restoreDraft.onclick();
  assert.equal(current.paths.length, 1);
}
