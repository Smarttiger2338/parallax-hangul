const assert = require('node:assert/strict');
const { selection, pixelsOf } = require('../scripts/clean-seri.cjs');
const x = pixelsOf([0, 0.5, 1]),
  y = Buffer.from([4]),
  z = Buffer.from([6]);
assert.deepEqual([...x], [0, 128, 255]);
const test = selection();
test.add(x, 0);
test.add(y, 1);
test.add(Buffer.from(x), 0);
test.add(x, 2);
test.add(y, 1);
assert.deepEqual(test.keep, [false, true, false, false, false]);
assert.deepEqual(test.report().conflicts, [['가', '갂']]);
const train = selection(test.keys());
train.add(x, 0);
train.add(y, 1);
train.add(z, 3);
assert.deepEqual(train.keep, [false, false, true]);
assert.equal(train.report().overlap, 2);
const quality = require('../docs/seri-quality.json');
for (const [key, n] of [
  ['train', 5],
  ['test', 1],
]) {
  const report = quality[key];
  assert.equal(report.overlap, 0);
  assert.equal(report.raw - report.retained, n * 2);
  assert.equal(report.conflicts.length, n);
  for (const pair of report.conflicts) assert.equal(new Set(pair).size, 2);
}
const { matchesRank, ensembleMargin } = Function(
  require('node:fs').readFileSync('src/seri-analysis.js', 'utf8') + ';return {matchesRank,ensembleMargin}',
)();
for (const [ensemble, best, both, weak] of [
  [5, true, true, true],
  [6, true, false, false],
  [7, false, false, false],
  [8, false, false, false],
]) {
  const row = { n: 10, a: 7, b: 6, ensemble };
  assert.equal(matchesRank(row, 'belowBest'), best);
  assert.equal(matchesRank(row, 'belowBoth'), both);
  assert.equal(matchesRank(row, 'weakEnsemble'), weak);
  assert.equal(ensembleMargin(row), ensemble - 7);
}
