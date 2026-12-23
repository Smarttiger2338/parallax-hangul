const assert = require('node:assert/strict');
const { blocks, blockAtlas, answerScore } = require('../scripts/models.cjs');
const atlas = blockAtlas();

const all = atlas.subset(),
  last = all.frames[35];
assert.equal(all.indices.length, 11172);
assert.equal(all.frames.length, 36);
for (let i = 0; i < 11172; i++) {
  assert.equal(blocks.index(blocks.labels[i].normalize('NFD')), i);
  const [l, v, t] = blocks.parts(i);
  assert.equal(blocks.L.indexOf(l) * 588 + blocks.V.indexOf(v) * 28 + blocks.T.indexOf(t), i);
}
assert.equal(blocks.index('ㄱ'), -1);
assert.equal(blocks.index('한글'), -1);
let groups = [];
for (let l = 0; l < 19; l++) {
  assert.equal(atlas.subset(l).indices.length, 588);
  for (let v = 0; v < 21; v++) {
    const group = atlas.subset(l, v);
    assert.equal(group.indices.length, 28);
    groups.push(...group.indices);
  }
}
assert.deepEqual(groups, all.indices);
for (const f of all.frames)
  for (let i = 0; i < 11172; i++) {
    for (const m of [f.a, f.b]) {
      assert(m.winner[i] < 11172);
      assert(m.score[i] >= m.target[i]);
    }
  }
console.log(
  'epoch 1 diff',
  all.frames[0].diff.length,
  'epoch 36',
  last.rightA,
  last.rightB,
  last.diff.length,
);
// 범위 CSV는 학습 시 저장한 16비트 점수, 상세 CSV는 브라우저 계산값을 쓴다.
let checked = 0,
  maxError = 0;
for (const i of all.indices) {
  const label = blocks.labels[i];
  for (const [j, row] of atlas.record(i).scores.entries()) {
    for (const k of ['a', 'b']) {
      const pred = row[k],
        record = all.frames[j][k];
      const where = label + ' ' + (j + 1) + '회차 ' + k;
      assert.equal(pred.label, blocks.labels[record.winner[i]], where);
      assert.equal(pred.ranked.length, 3, where);
      const error = Math.max(
        Math.abs(pred.score - record.score[i]),
        Math.abs(answerScore(pred, label) - record.target[i]),
      );
      assert(error <= 1 / 65535, where + ' 점수 차이 ' + error);
      maxError = Math.max(maxError, error);
      checked++;
    }
  }
}
assert.equal(checked, 11172 * 36 * 2);
console.log('완성형 전체 판정', checked, '건 일치, 최대 점수 차이', maxError);
assert(last.rightA > 10500 && last.rightB > 10500);
