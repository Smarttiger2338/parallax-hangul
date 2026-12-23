// 모델별 합계만 맞고 글자별 수치가 바뀐 경우도 검사한다.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { gunzipSync } = require('node:zlib');
const report = require('../docs/augmentation.json');
const { blocks } = require('./models.cjs');
const { seriLetters, attachSeriDetails, letterChanges } = Function(
  fs.readFileSync('src/seri-analysis.js', 'utf8') + ';return {seriLetters,attachSeriDetails,letterChanges}',
)();
const file = 'src/letter-results.js';
function readResults(text) {
  return JSON.parse(text.match(/const letterResults = (.+);/)[1]);
}
const { rows, sha256 } = readResults(fs.readFileSync(file, 'utf8'));
assert.deepEqual(sha256, report.sha256);
assert.equal(rows.length, 520);
const models = ['previous', 'control', 'mixed'];
const metrics = ['A', 'B', 'ensemble'];
const reference = fs.readFileSync('docs/letter-reference.tsv', 'utf8').replaceAll('\r\n', '\n');
assert.equal(createHash('sha256').update(reference).digest('hex'), report.referenceSha256);
const [header, ...records] = reference.trimEnd().split('\n');
const columns = [
  'letter',
  'samples',
  ...models.flatMap(model => metrics.map(metric => model + '_' + metric)),
];
assert.deepEqual(header.split('\t'), columns);
assert.equal(records.length, rows.length);
for (const [i, line] of records.entries()) {
  const fields = line.split('\t');
  assert.equal(fields.length, columns.length);
  for (const [j, value] of fields.entries()) {
    assert.equal(String(rows[i][j]), value, fields[0] + ' · ' + columns[j] + ' 집계 불일치');
  }
}
const matrix = JSON.parse(
  fs.readFileSync('src/seri-matrices.js', 'utf8').match(/var seriMatrices = (.+);/)[1],
);
const last = series => gunzipSync(Buffer.from(series.at(-1), 'base64'));
const letters = attachSeriDetails(
  seriLetters(last(matrix.rounds), blocks.labels),
  JSON.parse(last(matrix.details)),
  blocks.labels,
);
assert.equal(matrix.sha256, sha256.mixed);
for (const [i, r] of rows.entries()) {
  const { truth, n, a, b, ensemble } = letters[i];
  assert.equal(r.length, 11);
  assert.deepEqual(r.slice(0, 2), [truth, n]);
  assert.ok(r.slice(2).every(v => Number.isInteger(v) && v >= 0 && v <= n));
  assert.deepEqual(r.slice(8), [a, b, ensemble], truth);
}
const sum = i => rows.reduce((s, r) => s + r[i], 0);
assert.equal(sum(1), report.real.n);
for (const [i, key] of models.entries()) {
  assert.deepEqual(
    [2, 3, 4].map(k => sum(i * 3 + k)),
    report.real[key],
  );
}
const lines = [
  '## 36회차 실제 손글씨 · 글자별 정답 수 변화',
  '',
  '| 비교 기준 | 판정 | 증가 | 동일 | 감소 | 가장 많이 감소한 글자(장) |',
  '|---|---|---:|---:|---:|---|',
];
function summarize(title, data, base) {
  for (const [i, metric] of ['A', 'B', '앙상블'].entries()) {
    const changes = letterChanges(data, base, i);
    const down = changes.filter(r => r.delta < 0).sort((a, b) => a.delta - b.delta);
    const up = changes.filter(r => r.delta > 0).length;
    const worst = down
      .slice(0, 5)
      .map(r => r.letter + ' ' + r.delta)
      .join(', ');
    lines.push(
      ['', title, metric, up, changes.length - up - down.length, down.length, worst || '없음', ''].join('|'),
    );
  }
}
summarize('이전 혼합', rows, 2);
summarize('정제만 적용', rows, 5);
// 배포 전에는 직전 커밋의 모델과도 비교한다. 과거 파일은 데이터로만 읽는다.
const prior = spawnSync('git', ['show', 'HEAD^:' + file], { encoding: 'utf8' });
if (prior.status === 0) {
  const parent = readResults(prior.stdout);
  if (parent.sha256.mixed !== sha256.mixed) {
    const before = new Map(parent.rows.map(r => [r[0], r]));
    const matched = rows.map(([letter, n, ...values]) => {
      const old = before.get(letter);
      assert.equal(old?.[1], n, '검증 표본 수 변경 · ' + letter);
      return [letter, n, ...old.slice(8), ...values.slice(3)];
    });
    summarize('직전 커밋', matched, 2);
  }
}
const text = lines.join('\n') + '\n';
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
