const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { blocks, blockAtlas } = require('../scripts/models.cjs');
const data = JSON.parse(
  fs.readFileSync('src/corpus-results.js', 'utf8').match(/const corpusResults = (.+);/)[1],
);
const { counts } = data;
assert.equal(counts.all, 51783);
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
    assert.deepEqual(r.synthetic.slice(0, 3), [f.rightA, f.rightB, f.diff.length]);
    for (const [group, n] of Object.entries(counts)) {
      assert.equal(r[group].length, 4);
      assert.ok(r[group].every(v => Number.isInteger(v) && v >= 0 && v <= n));
    }
    for (let k = 0; k < 4; k++) {
      assert.equal(r.all[k], r.open[k] + r.closed[k]);
      assert.equal(r.synthetic[k], r.seen[k] + r.other[k]);
    }
    const id = (j * 317) % blocks.size;
    const [answer] = atlas.classify(blocks.image(id), null, j);
    for (const side of ['a', 'b']) assert.equal(answer[side].label, blocks.labels[f[side].winner[id]]);
  });
  const last = rounds.at(-1);
  if (key === 'block') assert.deepEqual(last.all.slice(0, 3), [1294, 1167, 37662]);
  else
    for (const model of [0, 1]) {
      assert.ok(last.all[model] > counts.all * 0.7);
      if (key === 'mixed') assert.ok(last.synthetic[model] > counts.synthetic * 0.94);
    }
  console.log(key, last.all, last.synthetic);
}

// 공개하는 집계만으로 매 회차의 실제 정답 수와 불일치 수를 독립적으로 복원한다.
const { gunzipSync } = require('node:zlib');
const { attachSeriDetails, seriLetters, seriConfusions, seriOutcomes } = Function(
  fs.readFileSync('src/seri-analysis.js', 'utf8') +
    '\nreturn {attachSeriDetails,seriLetters,seriConfusions,seriOutcomes}',
)();
const matrices = JSON.parse(
  fs.readFileSync('src/seri-matrices.js', 'utf8').match(/var seriMatrices = (.+);/)[1],
);
assert.equal(matrices.sha256, data.mixed.sha256);
assert.equal(matrices.rounds.length, 36);
for (const [at, raw] of matrices.rounds.entries()) {
  const letters = seriLetters(gunzipSync(Buffer.from(raw, 'base64')), blocks.labels);
  assert.equal(letters.length, 520);
  attachSeriDetails(
    letters,
    JSON.parse(gunzipSync(Buffer.from(matrices.details[at], 'base64'))),
    blocks.labels,
  );
  if (at === 35)
    assert.deepEqual(
      ['ensemble', 'gains', 'losses'].map(k => letters.reduce((s, r) => s + r[k], 0)),
      [41439, 368, 2900],
    );
  for (const row of letters) {
    assert.equal(
      row.n,
      row.pairs.reduce((total, r) => total + r.b, 0),
    );
    assert.ok(row.n > 0);
    const outcomes = seriOutcomes(row);
    for (const [key, n] of [
      ['gainExample', row.gains],
      ['lossExample', row.losses],
    ]) {
      assert.equal(!!row[key], n > 0);
      if (n) {
        const [a, b, e] = row[key].map(i => blocks.labels[i]);
        assert.ok(a && b && e);
        assert.equal(e === row.truth, key === 'gainExample');
        assert.equal(a === row.truth || b === row.truth, key === 'lossExample');
      }
    }
    assert.ok(outcomes.every(x => Number.isInteger(x) && x >= 0));
    assert.equal(
      outcomes.reduce((a, b) => a + b),
      row.n,
    );
    assert.equal(outcomes[0] + outcomes[1], row.a);
    assert.equal(outcomes[0] + outcomes[2], row.b);
  }
  for (const key of ['all', 'open', 'closed']) {
    const scope = letters.filter(
      r => key === 'all' || (blocks.index(r.truth) % 28 === 0) === (key === 'open'),
    );
    const n = scope.reduce((s, r) => s + r.n, 0);
    const [a, b, diff, ensemble] = data.mixed.rounds[at][key];
    assert.equal(
      ensemble,
      scope.reduce((s, r) => s + r.ensemble, 0),
    );
    assert.equal(n, counts[key]);
    const outcomes = [0, 0, 0, 0, 0];
    for (const item of scope) seriOutcomes(item).forEach((v, i) => (outcomes[i] += v));
    assert.equal(outcomes[1] + outcomes[2] + outcomes[4], diff);
    if (at === 35 && key === 'all') assert.deepEqual(outcomes, [34385, 4742, 4844, 3351, 4461]);
    const groups = seriConfusions(scope, blocks);
    for (const group of groups) {
      assert.ok(group.same <= group.partSame && group.partSame <= Math.min(group.a, group.b));
      for (const p of group.pairs.values())
        assert.ok(p.same <= p.partSame && p.partSame <= Math.min(p.a, p.b));
    }
    assert.deepEqual(
      [groups[0].a, groups[0].b, groups[0].same],
      [
        n - a,
        n - b,
        n - diff - scope.reduce((s, r) => s + (r.pairs.find(p => p.guess === r.truth)?.same || 0), 0),
      ],
    );
    for (const g of groups.slice(1)) for (const k of ['a', 'b', 'same']) assert.ok(g[k] <= groups[0][k]);
    if (key === 'all' && at === 35) {
      assert.deepEqual(
        groups.map(g => g.partSame),
        [3351, 2221, 2262, 1234],
      );
      assert.equal(groups[0].same, 3351);
      assert.equal(groups[0].pairs.get('무우').same, 12);
      assert.equal(letters.filter(r => Math.max(r.a, r.b) < r.n * 0.6).length, 6);
      console.log(
        '실제 손글씨 오답',
        groups.map(({ name, a, b, same }) => [name, a, b, same]),
      );
    }
  }
}
const evaluation = require('../docs/augmentation.json');
assert.equal(
  evaluation.sha256.previous,
  createHash('sha256').update(fs.readFileSync('src/previous-weights.js')).digest('hex'),
);
assert.equal(evaluation.sha256.mixed, data.mixed.sha256);
assert.equal(evaluation.real.n, counts.all);
assert.deepEqual(
  evaluation.real.mixed,
  [0, 1, 3].map(j => data.mixed.rounds.at(-1).all[j]),
);
assert.equal(evaluation.variants.n, 5 * counts.synthetic);
for (const key of ['previous', 'control', 'mixed']) {
  for (const k of [0, 1, 2])
    assert.equal(
      evaluation.weak[key][k],
      Object.values(evaluation.letters).reduce((s, item) => s + item[key][k], 0),
    );
}
