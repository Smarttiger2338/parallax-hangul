const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { draft, parse } = require('../src/contribution');
const { build, labels, blocks, jamo, createFeedback, classifier } = require('../scripts/community.cjs');
const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-'));

const validStats = Function(fs.readFileSync('src/study.js', 'utf8') + '\nreturn validPublicStats')();
const publicSample = (count, authors, row) => ({ count, authors, rounds: Array(36).fill(row) });
assert.ok(!validStats(publicSample(33, 1, { a: 0, b: 0, diff: 0 }), 'block'));
const disagree = publicSample(1, 1, { a: 0, b: 0, diff: 1 });
assert.ok(!validStats(disagree, 'binary'));
assert.ok(validStats(disagree, 'jamo'));
assert.ok(validStats(publicSample(1, 1, { a: 0, b: 0, diff: 1, ensemble: 1 }), 'block'));
assert.ok(!validStats(publicSample(1, 1, { a: 1, b: 1, diff: 0, ensemble: 0 }), 'block'));
const stats = { count: 3, authors: 2, rounds: Array.from({ length: 36 }, () => ({ a: 2, b: 3, diff: 1 })) };
assert.ok(validStats(stats));
for (const update of [{ count: -1 }, { authors: 4 }, { authors: 0 }, { rounds: stats.rounds.slice(1) }])
  assert.ok(!validStats({ ...stats, ...update }));
for (const row of [
  null,
  {},
  { a: 4, b: 0, diff: 3 },
  { a: 2, b: 3, diff: 0 },
  { a: 2, b: 3, diff: 2 },
  { a: 1, b: 1, diff: 0.5 },
])
  assert.ok(!validStats({ ...stats, rounds: stats.rounds.with(12, row) }));

function issue(kind, x, label, number) {
  const data = Buffer.alloc(x.length);
  for (let i = 0; i < x.length; i++) data[i] = Math.round(x[i] * (kind === 'block' ? 9 : 25));
  const { title, body, url } = draft(kind, { label, data: data.toString('base64') });
  assert.equal(new URL(url).searchParams.get('body'), body);
  assert(url.length < 2000);
  return { title, body, number, user: { id: 10, type: 'User' }, state: 'open' };
}
const samples = [
  ['block', blocks.image(0, 0), '갸', '가'],
  ['jamo', jamo.example(jamo.labels.indexOf('ㅏ')), 'ㅑ', 'ㅏ'],
  ['binary', jamo.example(jamo.labels.indexOf('ㅁ')), 'ㅇ', 'ㅁ'],
];
const issues = samples.map(([kind, x, label], i) => issue(kind, x, label, i + 1));
const first = issues[0];
assert(!parse({ ...first, body: first.body + ' extra' }));
assert(!parse({ ...first, locked: true }));
assert(!parse({ ...first, state: 'closed' }));
const manifest = build([...issues, first, issue('block', Array(576).fill(1), '힣', 42)], dir);
for (const [kind, x, label, local] of samples) {
  const { count, revision } = manifest.modes[kind];
  assert.equal(count, 1, kind);
  const records = JSON.parse(fs.readFileSync(path.join(dir, kind + '-' + revision + '.json')));
  const classify = classifier(kind);
  const shared = createFeedback(kind, labels[kind], classify);
  const personal = createFeedback(kind, labels[kind], classify);
  shared.importModel(records);
  if (kind === 'block') {
    assert.equal(manifest.modes.block.model, 'block-v3');
    assert.match(revision, /^block-v3-[a-f0-9]{20}$/);
    const { blockAtlas } = require('../scripts/models.cjs');
    const legacy = createFeedback(kind, labels[kind], blockAtlas('block').classify);
    legacy.teach(x, label);
    const saved = legacy.serialize();
    const mixedAtlas = blockAtlas('mixed');
    const mixed = createFeedback(kind, labels[kind], mixedAtlas.classify);
    mixed.restore(saved);
    assert.deepEqual(mixed.serialize(), saved);
    assert.notEqual(mixed.exportModel()[0].coeff, legacy.exportModel()[0].coeff);
    assert.equal(shared.exportModel()[0].coeff, mixed.exportModel()[0].coeff);
    assert.deepEqual(classify(x), mixedAtlas.classify(x));
  }
  const original = classify(x);
  const answer = p => (typeof p === 'number' ? (p >= 0.5 ? 'ㅇ' : 'ㅁ') : p.label);
  const remote = personal.predict(x, shared);
  assert.notDeepEqual(remote, original);
  for (const m of ['a', 'b']) assert(remote.every(row => answer(row[m]) === label));
  assert.deepEqual(personal.serialize(), []);
  assert.deepEqual(personal.predict(x), original);
  personal.teach(x, local);
  assert.deepEqual(personal.predict(x, shared), personal.predict(x));
  assert.throws(() => shared.importModel([{ ...records[0], coeff: 'A' }]));
  assert.deepEqual(shared.predict(x), remote);
  console.log(kind, 'shared weights restored, both models × 36 checkpoints, personal priority OK');
}
const conflict = issue('block', samples[0][1], '가', 54);
const empty = build(
  [first, conflict, { ...issues[1], state: 'closed' }, { ...issues[2], locked: true }],
  path.join(dir, 'empty'),
);
for (const r of Object.values(empty.modes)) assert.equal(r.count, 0);
console.log('Exclusion, conflict and withdrawal OK');

// 같은 평가 그림은 스위치를 언제 껐든 동일하게 제외한다.
async function checkEvaluationOrder() {
  const { createEvaluation } = require('../scripts/models.cjs');
  const { revision } = manifest.modes.binary;
  const [entry] = JSON.parse(fs.readFileSync(path.join(dir, 'binary-' + revision + '.json')));
  for (const early of [true, false]) {
    const nodes = {},
      events = {};
    let offline = true;
    const get = id => (nodes[id] ??= {});
    const context = {
      location: { protocol: 'https:' },
      document: { getElementById: get, addEventListener() {} },
      window: {
        dispatchEvent() {},
        addEventListener(name, fn) {
          events[name] = fn;
        },
      },
      createFeedback,
      AbortSignal,
      AbortController,
      Event,
      setInterval() {},
      lessonCount: String,
      fetch: async url => ({
        ok: !offline,
        json: async () => (url.includes('index.json') ? manifest : [entry]),
      }),
    };
    const create = require('node:vm').runInNewContext(
      fs.readFileSync('src/community.js', 'utf8') + '\ncreateCommunity;',
      context,
    );
    const community = create({
      tasks: { binary: { labels: labels.binary } },
      custom: () => false,
      changed() {},
    });
    const off = () => get('applyCommunity').onchange({ target: { checked: false } });
    if (early) off();
    community.select('binary');
    await new Promise(setImmediate);
    if (!early) off();
    community.snapshot('binary', true);
    await new Promise(setImmediate);
    assert.equal(community.snapshot('binary').error, true);
    assert.equal(community.snapshot('binary').status, 'off');
    assert.equal(community.snapshot('binary').connection, 'offline');
    assert.match(get('communityStatus').textContent, /꺼짐.*미적용.*연결 실패/);
    offline = false;
    events.online();
    await new Promise(setImmediate);
    assert.equal(community.snapshot('binary').error, false);
    const { shared, enabled } = community.snapshot('binary');
    assert.equal(enabled, false);
    assert.equal(community.select('binary'), null);
    assert.equal(shared.count, 1);
    const personal = createFeedback('binary', labels.binary);
    assert.equal(createEvaluation({ personal, shared }, [entry]).n, 0);
    let finish, signal;
    context.restoreFeedback = async (kind, task, records, progress, controllerSignal) => {
      assert.equal(kind, 'binary');
      assert.deepEqual(records, [entry]);
      signal = controllerSignal;
      progress(1);
      await new Promise(resolve => {
        finish = resolve;
      });
      return shared;
    };
    const custom = create({ tasks: { binary: { labels: labels.binary } }, custom: () => true, changed() {} });
    custom.select('binary');
    await new Promise(setImmediate);
    assert.equal(custom.snapshot('binary').communityProgress, '1 / 1');
    assert.equal(custom.snapshot('binary').shared, null);
    if (early) custom.invalidate();
    assert.equal(signal.aborted, early);
    finish();
    await new Promise(setImmediate);
    assert.equal(custom.snapshot('binary').shared, early ? null : shared);
    assert.equal(custom.snapshot('binary').busy, false);
  }
  console.log('공동 학습 스위치 순서와 무관하게 평가 표본 제외');
}
checkEvaluationOrder().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

{
  const { select } = require('../scripts/community.cjs');
  const rows = labels.jamo
    .slice(0, 33)
    .map((label, i) => parse(issue('jamo', jamo.example(i), label, 50 - i)));
  const duplicate = { ...rows.at(-1), author: 11, number: 2 };
  assert.equal(select('jamo', rows).length, 32);
  const chosen = select('jamo', [...rows, duplicate, { ...duplicate, number: 1 }]);
  assert.equal(chosen.length, 33);
  assert.equal(chosen[0].number, 2);
  assert.equal(select('jamo', [...rows, duplicate, { ...duplicate, number: 1, label: 'ㄱ' }]).length, 32);
  assert.equal(
    rows.some(row => row.conflict),
    false,
  );
  console.log('계정 한도를 넘긴 중복 제출의 대체 후보와 정답 충돌 제외 확인');
}

async function checkLocal() {
  const elements = {},
    events = {};
  const get = id => (elements[id] ??= {});
  let attempts = 0,
    available = false,
    missingJamo = false,
    refresh;
  const create = require('node:vm').runInNewContext(
    fs.readFileSync('src/community.js', 'utf8') + '\ncreateCommunity;',
    {
      location: new URL('http://127.0.0.1:8796/'),
      document: { getElementById: get, addEventListener() {} },
      window: {
        navigator: { onLine: true },
        dispatchEvent() {},
        addEventListener(k, f) {
          events[k] = f;
        },
      },
      createFeedback,
      AbortSignal,
      Event,
      setInterval(fn) {
        refresh = fn;
      },
      setTimeout() {
        assert.fail('로컬 파일이 없을 때 재시도 예약');
      },
      lessonCount: String,
      async fetch(url) {
        attempts++;
        if (missingJamo)
          return url.includes('index.json')
            ? { ok: true, json: () => ({ version: 1, modes: { ...empty.modes, jamo: manifest.modes.jamo } }) }
            : { ok: false, status: 404 };
        return available ? { ok: true, json: () => empty } : { ok: false, status: 404 };
      },
    },
  );
  const api = create({ tasks: { binary: { labels: labels.binary }, jamo: { labels: labels.jamo } } });
  api.select('binary');
  await new Promise(setImmediate);
  assert.equal(api.snapshot('binary').error, false);
  assert.match(get('communityButton').textContent, /로컬/);
  api.select('jamo');
  api.snapshot('jamo', true);
  refresh();
  events.online();
  assert.equal(attempts, 1);
  available = true;
  await get('syncCommunity').onclick();
  assert.equal(attempts, 2);
  assert.equal(api.snapshot('jamo').local, false);
  assert.equal(api.snapshot('jamo').revision, empty.modes.jamo.revision);
  available = false;
  await get('syncCommunity').onclick();
  assert.equal(api.snapshot('jamo').local, true);
  assert.equal(api.snapshot('jamo').error, false);
  assert.match(get('communityStatus').textContent, /이전 자료/);
  events.online();
  refresh();
  api.select('binary');
  assert.equal(attempts, 3);
  available = true;
  await get('syncCommunity').onclick();
  assert.equal(api.snapshot('binary').local, false);
  assert.equal(attempts, 4);
  missingJamo = true;
  api.select('jamo');
  await new Promise(setImmediate);
  assert.equal(api.snapshot('jamo').local, true);
  assert.equal(api.snapshot('jamo').revision, empty.modes.jamo.revision);
  assert.equal(api.snapshot('binary').local, false);
  const before = attempts;
  events.online();
  refresh();
  assert.equal(attempts, before);
  api.select('binary');
  events.online();
  await new Promise(setImmediate);
  assert.equal(attempts, before + 1);
  assert.equal(api.snapshot('binary').local, false);
  assert.equal(api.snapshot('jamo').local, true);
  missingJamo = false;
  await api.retry('jamo');
  assert.equal(api.snapshot('jamo').local, false);
  assert.equal(attempts, before + 2);
  console.log('자모 파일이 없어도 다른 모드의 공동 학습 갱신 유지');
}
checkLocal().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkBackoff() {
  const nodes = {},
    hits = [],
    delays = [];
  let time = 0;
  const create = require('node:vm').runInNewContext(
    fs.readFileSync('src/community.js', 'utf8') + '\ncreateCommunity;',
    {
      location: new URL('https://example.org'),
      window: { navigator: { onLine: true }, addEventListener() {}, dispatchEvent() {} },
      document: { getElementById: id => (nodes[id] ??= {}), addEventListener() {} },
      createFeedback,
      AbortSignal,
      Event,
      lessonCount: String,
      setInterval() {},
      clearTimeout() {},
      setTimeout: (_, delay) => delays.push(delay),
      Date: { now: () => time },
      async fetch() {
        hits.push(time);
        return { ok: false, status: 503 };
      },
    },
  );
  const api = create({ tasks: { binary: { labels: labels.binary } } });
  for (; time <= 136000; time += 1000) {
    api.select('binary');
    api.snapshot('binary', true);
    await new Promise(setImmediate);
  }
  assert.deepEqual(hits, [0, 5000, 15000, 35000, 75000, 135000]);
  assert.deepEqual(delays, [5000, 10000, 20000, 40000, 60000, 60000]);
  await api.retry('binary');
  assert.equal(hits.at(-1), time);
}
checkBackoff().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

// 평가 제출은 학습 가중치에 영향을 주지 않고 중복, 철회, 다른 정답을 구별한다.
const xTest = samples[2][1];
const dataTest = createFeedback('binary', labels.binary).encode(xTest);
const evaluationIssue = { ...issues[2], ...draft('binary', { data: dataTest, label: 'ㅁ' }, true) };
assert.equal(parse(evaluationIssue).evaluation, true);
const testPool = rows => build(rows, path.join(dir, 'benchmark')).modes.binary;
const result = testPool([evaluationIssue, { ...evaluationIssue, number: 44 }]);
assert.equal(result.count, 0);
assert.equal(result.evaluation.count, 1);
assert.equal(result.evaluation.authors, 1);
assert.equal(result.evaluation.rounds.length, 36);
assert.equal(result.evaluation.rounds[35].a, 1);
assert.ok(result.evaluation.rounds.every(r => Number.isInteger(r.ensemble)));
assert.ok(!JSON.stringify(result).includes(dataTest));
assert.equal(testPool([evaluationIssue, issues[2]]).evaluation.count, 0);
assert.equal(testPool([{ ...evaluationIssue, state: 'closed' }]).evaluation.count, 0);
assert.equal(
  testPool([
    evaluationIssue,
    { ...evaluationIssue, ...draft('binary', { data: dataTest, label: 'ㅇ' }, true) },
  ]).evaluation.count,
  0,
);
