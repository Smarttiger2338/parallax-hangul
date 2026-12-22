const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { draft, parse } = require('../src/contribution');
const { build, labels, blocks, jamo, createFeedback, classifier } = require('../scripts/community.cjs');
const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-'));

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
