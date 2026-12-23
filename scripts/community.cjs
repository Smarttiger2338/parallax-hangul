// 이슈 본문은 입력 데이터로만 쓰고, 검사를 통과한 필드만 배포한다.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { parse, validShape, modes } = require('../src/contribution.js');
const {
  ensembleAnswer,
  createFeedback,
  jamo,
  blocks,
  lab,
  fixture,
  blockAtlas,
  blockModelId,
} = require('./models.cjs');
const labels = { block: blocks.labels, jamo: jamo.labels, binary: ['ㅁ', 'ㅇ'] };

function classifier(kind) {
  if (kind === 'block') return blockAtlas().classify;
  const frames = [];
  if (kind === 'binary') lab.run(fixture, {}, f => frames.push(f));
  else jamo.run({}, f => frames.push(f));
  return (x, adjust) => (kind === 'binary' ? lab : jamo).classify(frames, x, adjust);
}

function select(kind, items) {
  const adapter = createFeedback(kind, labels[kind]);
  const candidates = [],
    answers = new Map();
  for (const row of items) {
    if (row.kind !== kind || !labels[kind].includes(row.label)) continue;
    let x;
    try {
      x = adapter.decode(row.data);
    } catch {
      continue;
    }
    if (btoa(atob(row.data)) !== row.data || !validShape(kind, x)) continue;
    candidates.push(row);
    if (!answers.has(row.data)) answers.set(row.data, row.label);
    else if (answers.get(row.data) !== row.label) answers.set(row.data, null);
  }
  const perUser = new Map(),
    perLabel = new Map(),
    chosen = [];
  // 최신 제출자가 한도에 걸리면 같은 그림을 낸 다음 계정도 확인한다.
  for (const row of candidates) {
    if (answers.get(row.data) !== row.label) continue;
    const n = perUser.get(row.author) || 0,
      m = perLabel.get(row.label) || 0;
    if (n >= 32 || m >= (kind === 'binary' ? 128 : 16)) continue;
    answers.delete(row.data);
    chosen.push(row);
    perUser.set(row.author, n + 1);
    perLabel.set(row.label, m + 1);
    if (chosen.length === 256) break;
  }
  return chosen.reverse();
}

// 평가 이슈는 기본 모델로만 판정한다. 배포 파일에는 글씨와 계정 대신 집계만 남긴다.
function benchmark(kind, rows, classify) {
  const adapter = createFeedback(kind, labels[kind]);
  const rounds = Array.from({ length: 36 }, () => ({ a: 0, b: 0, diff: 0, ensemble: 0 }));
  const answer = p => (typeof p === 'number' ? (p >= 0.5 ? 'ㅇ' : 'ㅁ') : p.label);
  for (const { data, label } of rows) {
    classify(adapter.decode(data)).forEach(({ a, b }, j) => {
      const result = rounds[j];
      if (answer(a) === label) result.a++;
      if (answer(b) === label) result.b++;
      if (answer(a) !== answer(b)) result.diff++;
      if (ensembleAnswer({ a, b }).label === label) result.ensemble++;
    });
  }
  return { count: rows.length, authors: new Set(rows.map(r => r.author)).size, rounds };
}

function build(issues, dir) {
  const items = issues
    .map(parse)
    .filter(Boolean)
    .sort((a, b) => b.number - a.number);
  const index = { version: 1, modes: {} };
  fs.mkdirSync(dir, { recursive: true });
  for (const kind of Object.keys(modes)) {
    const lessons = items.filter(row => row.kind === kind && !row.evaluation);
    const trained = new Set(lessons.map(row => row.data));
    const chosen = select(kind, lessons);
    const heldOut = select(
      kind,
      items.filter(row => row.evaluation && !trained.has(row.data)),
    );
    const classify = chosen.length || heldOut.length ? classifier(kind) : null;
    const adapter = createFeedback(kind, labels[kind], classify);
    adapter.restore(chosen);
    const records = adapter.exportModel().map((r, i) => ({ ...r, number: chosen[i].number }));
    const data = JSON.stringify(records);
    const model = kind === 'block' ? blockModelId : undefined;
    // 이전 탭이 다른 모델로 만든 보정값을 그대로 적용하지 않도록 파일 버전을 구분한다.
    const hash = crypto.createHash('sha256').update(data).digest('hex').slice(0, 20);
    const revision = model ? model + '-' + hash : hash;
    if (records.length) fs.writeFileSync(path.join(dir, kind + '-' + revision + '.json'), data);
    index.modes[kind] = {
      model,
      revision,
      count: records.length,
      evaluation: benchmark(kind, heldOut, classify),
    };
  }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
  return index;
}

async function collect() {
  const rows = [];
  for (let page = 1; page <= 20; page++) {
    const url =
      'https://api.github.com/repos/' +
      process.env.GITHUB_REPOSITORY +
      '/issues?state=open&sort=created&direction=desc&per_page=100&page=' +
      page;
    const res = await fetch(url, {
      headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw Error('GitHub returned ' + res.status);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  return rows;
}
module.exports = { build, select, createFeedback, labels, classifier, blocks, jamo };
if (require.main === module) collect().then(issues => console.log(build(issues, '_site/community')));
