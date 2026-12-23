// 현재 모델과 이전 가중치를 같은 필체로 비교한다. 1000번은 사이트 검증용으로 남긴다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { blocks, blockAtlas, createBlockAtlas, decodeCheckpoints } = require('../scripts/models.cjs');

function fromFile(file) {
  const source = fs.readFileSync(file, 'utf8');
  const encoded = /var packedBlocks="([A-Za-z0-9+/=]+)";/.exec(source)[1];
  return createBlockAtlas(
    blocks,
    decodeCheckpoints(new Uint8Array(gunzipSync(Buffer.from(encoded, 'base64')))),
  );
}

function evaluate(atlas, start) {
  const stats = {
    noFinal: { n: 0, a: 0, b: 0 },
    final: { n: 0, a: 0, b: 0 },
    sameWrong: 0,
    confused: 0,
  };
  for (let v = start; v < start + 5; v++) {
    for (let i = 0; i < blocks.size; i++) {
      const { a, b, diff } = atlas.classify(blocks.image(i, v), null, 35)[0];
      const truth = blocks.labels[i],
        end = blocks.T[i % 28];
      const row = end === '·' ? stats.noFinal : stats.final;
      row.n++;
      if (a.label !== truth) row.a++;
      if (b.label !== truth) row.b++;
      if (!diff && a.label !== truth) {
        stats.sameWrong++;
        const pair = end + blocks.T[blocks.index(a.label) % 28];
        if (pair === 'ㄹㅌ' || pair === 'ㅌㄹ') stats.confused++;
      }
    }
  }
  console.log(start, '각 모델의 오답 수와 공통 오답 중 ㄹ·ㅌ 혼동', stats);
  return stats;
}
const baseline = process.argv[2] && fromFile(process.argv[2]);
const synthetic = blockAtlas('block');
const mixed = blockAtlas();
const mixedErrors = {
  1001: [100, 81, 1132, 1164, 27],
  1101: [91, 93, 1133, 1146, 29],
};
for (const start of [1001, 1101]) {
  if (baseline) evaluate(baseline, start);
  console.log('혼합 학습');
  const result = evaluate(mixed, start);
  assert.deepEqual(
    [result.noFinal.a, result.noFinal.b, result.final.a, result.final.b, result.confused],
    mixedErrors[start],
  );
  console.log('합성 학습');
  const { noFinal, final, confused } = evaluate(synthetic, start);
  assert.equal(noFinal.n, 1995);
  assert.equal(final.n, 53865);
  for (const model of ['a', 'b']) {
    assert(noFinal[model] / noFinal.n < 0.03);
    assert(final[model] / final.n < 0.015);
  }
  assert(confused < 35);
}
