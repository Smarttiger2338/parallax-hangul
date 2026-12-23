const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { blocks, blockAtlas } = require('../scripts/models.cjs');
const data = JSON.parse(
  fs.readFileSync('src/corpus-results.js', 'utf8').match(/const corpusResults = (.+);/)[1],
);
const { counts } = data;
assert.equal(counts.all, 51785);
assert.equal(counts.synthetic, 11172);
assert.equal(counts.seen, 520);
assert.equal(counts.all, counts.open + counts.closed);
assert.equal(counts.synthetic, counts.seen + counts.other);

for (const key of ['block', 'real', 'mixed']) {
  const { rounds, sha256 } = data[key];
  const hash = createHash('sha256')
    .update(fs.readFileSync('src/' + key + '-weights.js'))
    .digest('hex');
  assert.equal(sha256, hash);
  const atlas = blockAtlas(key);
  assert.equal(rounds.length, 36);
  const view = atlas.subset();
  rounds.forEach((r, j) => {
    const f = view.frames[j];
    assert.deepEqual(r.synthetic, [f.rightA, f.rightB, f.diff.length]);
    for (const [group, n] of Object.entries(counts)) {
      assert.equal(r[group].length, 3);
      assert.ok(r[group].every(v => Number.isInteger(v) && v >= 0 && v <= n));
    }
    for (let k = 0; k < 3; k++) {
      assert.equal(r.all[k], r.open[k] + r.closed[k]);
      assert.equal(r.synthetic[k], r.seen[k] + r.other[k]);
    }
    const id = (j * 317) % blocks.size;
    const [answer] = atlas.classify(blocks.image(id), null, j);
    for (const side of ['a', 'b']) assert.equal(answer[side].label, blocks.labels[f[side].winner[id]]);
  });
  const last = rounds.at(-1);
  if (key === 'block') assert.deepEqual(last.all, [1294, 1167, 37664]);
  else
    for (const model of [0, 1]) {
      assert.ok(last.all[model] > counts.all * 0.7);
      if (key === 'mixed') assert.ok(last.synthetic[model] > counts.synthetic * 0.94);
    }
  console.log(key, last.all, last.synthetic);
}
