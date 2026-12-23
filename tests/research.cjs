const assert = require('node:assert/strict');
const {
  blocks,
  blockAtlas,
  lab,
  jamo,
  fixture,
  inspectLayer,
  createFeedback,
  runPair,
  experimentScores,
  matchesExperiment,
  trainComparison,
  comparisonData,
  comparisonInput,
} = require('../scripts/models.cjs');
// 시드 22의 ㅣ는 v1에서 학습 11번째와 검증 29번째가 같은 픽셀이었다.
const sample = { kind: 'jamo', letters: 'ㅣㅡ', seed: 22 };
const previous = comparisonData({ ...sample, legacy: true });
assert.deepEqual(previous.train[10].x, previous.test[28].x);
for (const options of [
  sample,
  { kind: 'block', letters: '한글', seed: 42 },
  { kind: 'binary', letters: 'ㅁㅇ', seed: 0 },
]) {
  const { train, test } = comparisonData(options);
  assert.equal(train.length, 64);
  assert.equal(test.length, 32);
  assert.equal(new Set([...train, ...test].map(r => r.x.join(','))).size, 96);
}
const atlas = blockAtlas();
const alphabet = [],
  shapes = [];
jamo.run({}, frame => alphabet.push(frame));
lab.run(fixture, {}, frame => shapes.push(frame));
const tasks = {
  block: {
    labels: blocks.labels,
    classify: atlas.classify,
    inspect: (j, k, x, f) => atlas.predict(atlas.checkpoints[j][k], x, null, f),
  },
  jamo: {
    labels: jamo.labels,
    classify: (...args) => jamo.classify(alphabet, ...args),
    inspect: (j, k, x, f) => jamo.inspect(alphabet[j][k], x, f),
  },
  binary: {
    labels: ['ㅁ', 'ㅇ'],
    classify: (...args) => lab.classify(shapes, ...args),
    inspect: (j, k, x, f) => lab.inspect(shapes[j].weights[k === 'a' ? 0 : 1], x, f),
  },
};
for (const [kind, task] of Object.entries(tasks)) {
  const samples = {
    block: [blocks.image(0), blocks.image(0, 1003)],
    jamo: [jamo.example(0), jamo.example(1)],
    binary: [lab.probe(556), lab.probe(555)],
  }[kind];
  const frames = task.classify(samples[0]);
  const sizes = { block: [192, 160], jamo: [48], binary: [18] }[kind];
  for (const j of [0, 16, 35])
    for (const [index, size] of sizes.entries()) {
      const pair = inspectLayer(task, samples[0], j, index);
      for (const [i, m] of pair.entries()) {
        const p = frames[j][i ? 'b' : 'a'];
        assert.equal(m.top.score, typeof p === 'number' ? Math.max(p, 1 - p) : p.score);
        assert.equal(m.values.length, size);
        assert.ok(m.values.some(x => x !== 0));
        assert.ok(
          m.values.some((x, u) => x !== 0 && m.silence(u).score !== m.top.score) || m.top.score === 1,
        );
      }
    }
  const adapter = createFeedback(kind, task.labels);
  const [train, test] = samples.map(adapter.encode);
  const input = { kind, label: task.labels[0], train, test };
  assert.throws(() => runPair(task, { ...input, test: train }));
  const result = runPair(task, input);
  assert.equal(result.rows.length, 36);
  const scores = experimentScores('pair', result.rows);
  assert.ok(matchesExperiment('pair', runPair(task, input).rows, scores));
  scores[17][0] = '오류';
  assert.ok(!matchesExperiment('pair', result.rows, scores));
  assert.deepEqual(task.classify(samples[0]), frames);
  const letters = task.labels.slice(0, 5).join('');
  const config = comparisonInput(kind, task.labels, letters, 0);
  assert.throws(() => comparisonInput(kind, task.labels, letters + letters, 42));
  assert.throws(() => comparisonInput(kind, task.labels, letters, Infinity));
  const run = options => {
    const rows = [];
    trainComparison(options, r => rows.push(r));
    assert.equal(rows.length, 36);
    for (const r of rows)
      for (const m of [r.linear, r.mlp]) {
        assert.ok(m.correct >= 0 && m.correct <= 16 * letters.length);
        assert.ok(Number.isFinite(m.loss));
      }
    return rows;
  };
  const fixed = comparisonInput(kind, task.labels, letters, 999999, true, 3);
  assert.throws(() => comparisonInput(kind, task.labels, letters, 0, false, 3));
  assert.throws(() => comparisonInput(kind, task.labels, letters, 0, true, 9999));
  const repeated = run(fixed);
  const trials = [999999, 0, 1].map(seed => ({ ...fixed, runs: 1, seed }));
  const single = trials.map(run);
  const validation = comparisonData(fixed).test;
  for (const input of trials) {
    const data = comparisonData(input);
    assert.deepEqual(data.test, validation);
    const training = new Set(data.train.map(r => JSON.stringify(r.x)));
    assert.ok(validation.every(r => !training.has(JSON.stringify(r.x))));
  }
  for (const r of repeated)
    for (const key of ['linear', 'mlp']) {
      const values = single.map(trial => trial[r.e][key].correct);
      const avg = values.reduce((a, b) => a + b) / 3;
      assert.equal(r[key].correct, avg);
      assert.equal(r[key].sd, Math.sqrt(values.reduce((sum, x) => sum + (x - avg) ** 2, 0) / 3));
    }
  const rows = run(config);
  assert.ok(matchesExperiment('race', rows, experimentScores('race', run(config))));
  assert.notDeepEqual(rows, run({ ...config, seed: 1 }));
  console.log(kind, '은닉층, 일시 학습, 두 구조의 36회 재현 확인');
}
