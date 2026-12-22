const assert = require('node:assert/strict');
const { jamo: net, createAtlas } = require('../scripts/models.cjs');

const frames = [],
  same = process.argv[2] === 'same',
  K = net.labels.length;
net.runAtlas({ mode: same ? 'same' : 'base' }, f => frames.push(f));
const atlas = createAtlas(net, frames),
  all = atlas.subset(-1),
  cons = atlas.subset(-2),
  vowels = atlas.subset(-3);
assert.equal(all.indices.length, 2040);
assert.equal(cons.indices.length, 1200);
assert.equal(vowels.indices.length, 840);
assert.equal(frames.length, 36);
assert.deepEqual(
  vowels.letters.map(i => net.labels[i]).sort(),
  Array.from('ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'),
);
assert.equal(new Set([...cons.indices, ...vowels.indices]).size, 2040);
for (let c = 0; c < K; c++) {
  const group = atlas.subset(c);
  assert.equal(group.indices.length, 40);
  const id = group.indices[7],
    r = atlas.record(id);
  assert.equal(id % K, c);
  for (let e = 0; e < 36; e++) {
    const f = group.frames[e];
    assert.equal(f.diff.includes(id), r.scores[e].diff);
    if (same) assert.equal(f.diff.length, 0);
    for (const m of ['a', 'b']) {
      const p = r.scores[e][m];
      assert.equal(net.labels[f[m].winner[id]], p.label);
      assert.equal(f[m].target[id], p.ranked.find(q => q.label === net.labels[c]).score);
      assert.equal(f[m].score[id], p.score);
    }
  }
}
const validation = net.validation();
for (let e = 0; e < 36; e++) {
  const f = all.frames[e],
    u = cons.frames[e],
    v = vowels.frames[e];
  for (const key of ['rightA', 'rightB']) assert.equal(f[key], u[key] + v[key]);
  assert.equal(f.diff.length, u.diff.length + v.diff.length);
  for (const m of ['a', 'b'])
    assert.equal(
      f['right' + m.toUpperCase()],
      validation.reduce((n, x, i) => n + (net.predict(frames[e][m], x).label === net.labels[i % K]), 0),
    );
  assert(f.radius.every(r => r > 0 && r < 1.12));
}
for (const group of [all, cons, vowels]) {
  const f = group.frames[35];
  console.log(
    group.title,
    group.indices.length,
    'right A/B',
    f.rightA,
    f.rightB,
    'different first/final',
    group.frames[0].diff.length,
    f.diff.length,
  );
  console.log(f.diff.map(i => [group.name(i), net.labels[f.a.winner[i]], net.labels[f.b.winner[i]]]));
  assert(f.rightA / group.indices.length > 0.94 && f.rightB / group.indices.length > 0.94);
}
