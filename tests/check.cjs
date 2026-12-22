const fs = require('node:fs');
const assert = require('node:assert/strict');
const { fixture, lab, rasterInk: raster } = require('../scripts/models.cjs');

const expected = [
  224, 365, 165, 68, 10, 64, 141, 115, 35, 34, 33, 30, 7, 24, 21, 15, 83, 78, 8, 60, 7, 64, 42, 10, 13, 3, 7,
  2, 14, 3, 9, 25, 17, 3, 1, 20,
];

function test(settings) {
  const counts = [],
    outputs = [];
  lab.run(fixture, settings, ({ e, a, b }) => {
    assert.equal(a.length, 1025);
    assert.equal(e, counts.length);
    assert(a.every(p => p >= 0 && p <= 1) && b.every(p => p >= 0 && p <= 1));
    counts.push(a.reduce((n, p, i) => n + (p >= 0.5 !== b[i] >= 0.5), 0));
    outputs.push(Array.from(a, (p, i) => 2 * (p >= 0.5) + (b[i] >= 0.5)).join(''));
    if (settings.mode === 'same') assert.deepEqual(a, b);
  });
  assert.equal(counts.length, 36);
  if (!settings.mode) {
    assert.deepEqual(counts, expected);
    if (process.argv[2]) assert.deepEqual(outputs, JSON.parse(fs.readFileSync(process.argv[2])));
  }
  return outputs;
}
const base = test({});
test({ mode: 'same' });
const second = test({ mode: 'custom', seed: 7 });
assert.notDeepEqual(base, second);
assert.deepEqual(second, test({ mode: 'custom', seed: 7 }));
console.log('Passed reference, identical order and reproducible reshuffling tests.');

const square = [
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ],
];
const circle = [
  Array.from({ length: 129 }, (_, i) => [
    0.5 + 0.5 * Math.cos((i * Math.PI) / 64),
    0.5 + 0.5 * Math.sin((i * Math.PI) / 64),
  ]),
];
assert.equal(raster([]), null);
assert.equal(raster([[[0.1, 0.2]]]), null);
assert.deepEqual(raster(square), raster(square.map(s => s.map(([x, y]) => [0.25 + x / 2, 0.25 + y / 2]))));
const saved = [];
lab.run(fixture, {}, f => saved.push(f));
for (const [seed, key] of [
  [2, 'a'],
  [5, 'b'],
]) {
  lab.run(fixture, { mode: 'custom', seed }, ({ e, b }) => assert.deepEqual(b, saved[e][key]));
}
console.log('시드 2와 5에서 36회 전체 원본 점수 재현');
for (const index of [0, 123, 556, 1024]) {
  const preds = lab.classify(saved, lab.probe(index));
  preds.forEach(({ a, b }, j) => {
    assert.equal(a, saved[j].a[index]);
    assert.equal(b, saved[j].b[index]);
  });
}
for (const [drawing, round] of [
  [square, false],
  [circle, true],
]) {
  const input = raster(drawing);
  assert(input.every(x => x >= 0 && x <= 1));
  const pred = lab.classify(saved, input);
  console.log(round ? 'circle' : 'square', pred.at(-1));
  assert.equal(pred.at(-1).a >= 0.5, round);
  assert.equal(pred.at(-1).b >= 0.5, round);
}
console.log('Passed saved weight, input normalization and hand-drawn shape tests.');
