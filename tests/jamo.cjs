const assert = require('node:assert/strict');
const { jamo: net } = require('../scripts/models.cjs');

assert.equal(new Set(net.labels).size, 51);
assert.deepEqual(
  [...net.labels].sort(),
  Array.from({ length: 51 }, (_, i) => String.fromCodePoint(0x3131 + i)),
);
assert.equal(net.consonantCount, 30);
const frames = [],
  config = { rate: Number(process.argv[2] || 0.075), mode: process.argv[3] || 'base' };
console.time('jamo training');
net.run(config, f => frames.push(f));
console.timeEnd('jamo training');
const xs = net.samples(40, 839134);
assert.equal(frames.length, 36);
for (const e of [0, 16, 35]) {
  const f = frames[e];
  for (const key of ['a', 'b']) {
    const errors = new Map();
    for (const [i, x] of xs.entries()) {
      const trueLabel = net.labels[i % net.labels.length],
        pred = net.predict(f[key], x);
      assert(Math.abs(pred.ranked.reduce((s, c) => s + c.score, 0) - 1) < 1e-5);
      if (pred.label !== trueLabel) {
        const pair = trueLabel + '→' + pred.label;
        errors.set(pair, (errors.get(pair) || 0) + 1);
      }
    }
    const misses = [...errors.values()].reduce((a, b) => a + b, 0);
    console.log(
      e + 1,
      key,
      xs.length - misses,
      '/',
      xs.length,
      [...errors].sort((a, b) => b[1] - a[1]).slice(0, 6),
    );
    if (e === 35) assert(misses < xs.length * 0.12);
  }
}
for (const [i, c] of net.labels.entries()) {
  const pred = net.classify(frames, net.example(i));
  for (const { a, b } of pred) {
    if (config.mode === 'same') assert.deepEqual(a, b);
    assert(Number.isFinite(a.score + b.score));
  }
  const { a, b } = pred.at(-1);
  assert.equal(a.label, c);
  assert.equal(b.label, c);
}
console.log('Both models recognized all 51 reference glyphs.');
