const assert = require('node:assert/strict');
const {
  blockAtlas,
  blocks,
  lab,
  fixture,
  jamo,
  createAtlas,
  createFeedback,
  trainingKey,
  trainedFrames,
  validTraining,
  syllableAccuracy,
  mistakeList,
  ensembleAnswer,
  answerScore,
  occlusion,
  transformInk,
  createEvaluation,
} = require('../scripts/models.cjs');

async function checkCache(binary) {
  const base = { mode: 'base', rate: 0.075, seed: 42 };
  const custom = { ...base, mode: 'custom' };
  assert.equal(trainingKey(base), trainingKey({ ...base, seed: 1 }));
  assert.notEqual(trainingKey(custom), trainingKey({ ...custom, seed: 1 }));
  assert.notEqual(trainingKey(base), trainingKey({ ...base, rate: 0.15 }));
  assert.ok(validTraining('binary', binary));
  assert.ok(!validTraining('jamo', binary));
  assert.ok(!validTraining('binary', binary.slice(1)));
  const invalid = structuredClone(binary);
  invalid[16].a[556] = 1;
  assert.ok(!validTraining('binary', invalid));
  invalid[16].a[556] = binary[16].a[556];
  invalid[0].weights[0].w[0] = NaN;
  assert.ok(!validTraining('binary', invalid));
  invalid[0].weights[0].w[0] = 0;
  invalid[35].b[1024] = 1.001;
  assert.ok(!validTraining('binary', invalid));
  assert.notEqual(trainingKey({ ...custom, seed: 5 }, 'binary'), trainingKey({ ...custom, seed: 5 }, 'jamo'));
  let count = 0;
  const compute = () => {
    count++;
    return binary;
  };
  for (const config of [base, base, custom, custom]) await trainedFrames('binary', config, compute);
  assert.equal(count, 2);
  const value = binary[5].a[0];
  binary[5].a[0] = Infinity;
  await trainedFrames('binary', custom, () => {
    binary[5].a[0] = value;
    return compute();
  });
  assert.equal(count, 3);
  // 재계산 대상이 아닌 표본의 정상 범위 안 변경도 체크섬으로 찾는다.
  const score = binary[9].b[341];
  binary[9].b[341] = 1 - score;
  await trainedFrames('binary', custom, () => {
    binary[9].b[341] = score;
    return compute();
  });
  assert.equal(count, 4);
}

function checkPredictions(kind, labels, classify, image, other, test) {
  const at = 16;
  const predict = x => classify(x, null, at)[0];
  const baseline = predict(image);
  assert.deepEqual(baseline, classify(image)[at]);
  const copy = image.slice();
  const cells = occlusion(image, predict, baseline);
  assert.equal(cells.length, image.length / 16);
  assert.ok(cells.every(c => Math.abs(c.a) <= 1 && Math.abs(c.b) <= 1));
  assert.ok(cells.some(c => Math.abs(c.a) > 0.001));
  assert.deepEqual(image, copy);
  const shape = { width: 0, slant: 0, dx: 0, dy: 0 };
  assert.deepEqual(transformInk(image, shape), Float64Array.from(copy));
  for (const change of [{ width: -0.6 }, { width: 1 }, { slant: 17 }, { dx: -3.5 }, { dy: 2 }]) {
    const altered = transformInk(image, { ...shape, ...change });
    assert.ok(altered.every(v => v >= 0 && v <= 1));
    assert.notDeepEqual(altered, copy);
  }
  assert.deepEqual(image, copy);

  const personal = createFeedback(kind, labels, classify);
  const shared = createFeedback(kind, labels, classify);
  const models = { personal, shared, classify };
  const tests = [image, other, test, test].map(x => ({ data: personal.encode(x), label: labels[0] }));
  assert.equal(createEvaluation(models, tests).n, 3);
  personal.teach(image, labels[0]);
  shared.teach(other, labels[1]);
  const wrapped = personal
    .serialize()
    .map(r => ({ ...r, data: r.data.slice(0, 76) + '\n' + r.data.slice(76) }));
  personal.restore(wrapped);
  const evaluation = createEvaluation(models, tests);
  assert.equal(evaluation.n, 1);
  const job = evaluation.score(at);
  assert.equal(job.next().done, false);
  const { value: runs, done } = job.next();
  assert.ok(done);
  assert.equal(evaluation.score(at).next().value, runs);
  assert.equal(evaluation.score(at + 1).next().done, false);
  const x = personal.decode(tests[2].data);
  const answers = [classify(x), personal.predict(x), shared.predict(x), personal.predict(x, shared)];
  for (const [i, run] of runs.entries()) {
    assert.ok(run.enabled);
    assert.equal(run.ensemble, Number(ensembleAnswer(answers[i][at]).label === labels[0]));
    assert.deepEqual(classify(x, personal.conditions(x, shared)[i], at), [answers[i][at]]);
    for (const key of ['a', 'b']) {
      const p = answers[i][at][key];
      const expected = kind === 'binary' ? p < 0.5 : p.label === labels[0];
      assert.equal(run[key], Number(expected));
    }
  }
}

async function main() {
  const binary = [];
  lab.run(fixture, {}, f => binary.push(f));
  await checkCache(binary);
  checkPredictions(
    'binary',
    ['ㅁ', 'ㅇ'],
    (x, adjust, at) => lab.classify(binary, x, adjust, at),
    lab.probe(556),
    lab.probe(25),
    lab.probe(18),
  );
  const image = new Float64Array(400);
  image[0] = 1;
  const flip = x => ({ a: x[0] ? 0.9 : 0.1, b: x[0] ? 0.1 : 0.9 });
  const [cell, empty] = occlusion(image, flip, flip(image));
  assert.equal(cell.a, 0.8);
  assert.equal(cell.b, 0.8);
  assert.equal(empty.a, 0);

  const atlas = blockAtlas(),
    view = atlas.subset();
  for (const [key, count] of [
    ['all', 426],
    ['4', 55],
    ['lost', 31],
    ['3', 17],
    ['1', 178],
    ['2', 176],
  ]) {
    assert.equal(mistakeList(view, 35, key).ids.length, count);
  }
  assert.equal(mistakeList(view, 0, 'lost').ids.length, 0);
  const same = mistakeList(view, 35, '4');
  assert.equal(same.ids[0], blocks.index('먪'));
  const parts = syllableAccuracy(view, 35);
  assert.deepEqual(
    parts.map(r => [r.n, r.a, r.b]),
    [
      [11172, 11070, 11074],
      [11172, 11119, 11118],
      [11172, 11074, 11069],
      [399, 385, 385],
      [10773, 10539, 10537],
    ],
  );
  const subset = atlas.subset(0, 0);
  for (const at of [0, 17, 35]) {
    const counts = syllableAccuracy(subset, at);
    assert.deepEqual(
      counts.map(r => r.n),
      [28, 28, 28, 1, 27],
    );
    for (const k of ['a', 'b']) {
      assert.equal(counts[3][k] + counts[4][k], subset.frames[at]['right' + k.toUpperCase()]);
      for (let part = 0; part < 3; part++) {
        const right = subset.indices.filter(
          i => blocks.parts(i)[part] === blocks.parts(subset.frames[at][k].winner[i])[part],
        );
        assert.equal(counts[part][k], right.length);
      }
    }
  }
  assert.equal(same.pairs[0][0], '받침 ㅌ → ㄹ');
  assert.equal(same.pairs[0][1].length, 7);
  assert.deepEqual(
    same.pairs[0][1].slice(0, 2).map(i => blocks.labels[i]),
    ['듙', '쌭'],
  );
  for (const [, ids] of same.pairs) {
    const members = new Set(ids);
    assert.deepEqual(
      ids,
      same.ids.filter(i => members.has(i)),
    );
  }
  const x = blocks.image(same.ids[0]);
  const { a } = atlas.classify(x, null, 35)[0];
  assert.equal(answerScore(a, '먤'), a.score);
  assert.ok(Number.isFinite(answerScore(a, '힣')));
  checkPredictions('block', blocks.labels, atlas.classify, x, blocks.image(28), blocks.image(1763));

  const rows = [];
  jamo.runAtlas({}, f => rows.push(f));
  assert.ok(validTraining('jamo', rows));
  const original = rows[0].test.b.winner[0];
  rows[0].test.b.winner[0] = (original + 1) % 51;
  assert.ok(!validTraining('jamo', rows));
  rows[0].test.b.winner[0] = original;
  const winner = rows[4].test.b.winner;
  const first = winner[0];
  winner[0] = 51;
  assert.ok(!validTraining('jamo', rows));
  winner[0] = first;
  const output = rows[2].a.out;
  const prev = output[0];
  output[0] = Infinity;
  assert.ok(!validTraining('jamo', rows));
  output[0] = prev;
  const letters = createAtlas(jamo, rows).subset(-1);
  assert.equal(mistakeList(letters, 35, 'all').ids.length, 23);
  checkPredictions(
    'jamo',
    jamo.labels,
    (x, adjust, at) => jamo.classify(rows, x, adjust, at),
    ...letters.images.slice(0, 3),
  );
  console.log('모드별 캐시, 오답 집계, 가림 실험, 글자 변형, 평가 표본 분리 확인');
}
main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
