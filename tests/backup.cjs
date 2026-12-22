const assert = require('node:assert/strict');
const { createFeedback, mergeLessons, planLessonMerge } = require('../scripts/models.cjs');

const labels = ['ㅁ', 'ㅇ'];
const adapter = createFeedback('binary', labels, (x, adjust) => adjust(0)([0, 0]));
const x = new Float64Array(400),
  y = new Float64Array(400);
x[4] = 1;
y[7] = 1;
adapter.teach(x, 'ㅁ');
const original = adapter.serialize();
adapter.teach(y, 'ㅇ');
const payload = { format: 'parallax-lessons-v1', kind: 'binary', entries: adapter.serialize() };
adapter.restore(original);
payload.entries[0].label = 'ㅇ';
const plan = () => mergeLessons(JSON.stringify(payload), 'binary', adapter, labels);
const load = () => plan().resolve(new Map()).entries;
assert.equal(plan().conflicts.length, 1);
const take = plan().resolve(new Map([[original[0].data, 'ㅇ']]));
assert.equal(take.added, 1);
assert.equal(take.changed, 1);
assert.equal(take.entries[0].label, 'ㅇ');
const dropped = planLessonMerge([], original, original);
assert.equal(dropped.resolve(new Map()).entries.length, 0);
const removal = planLessonMerge(original, [], original);
assert.equal(removal.conflicts.length, 1);
assert.equal(removal.resolve(new Map([[original[0].data, undefined]])).removed, 1);
const concurrent = planLessonMerge([original[0], payload.entries[1]], [payload.entries[0]], original);
assert.equal(concurrent.conflicts.length, 1);
assert.deepEqual(concurrent.resolve(new Map([[original[0].data, 'ㅇ']])).entries, payload.entries);
const merged = load();
assert.deepEqual(merged[0], original[0]);
assert.equal(merged.length, 2);
const wrap = data => data.slice(0, 76) + '\r\n' + data.slice(76).replace(/=+$/, '');
payload.entries = payload.entries.map(r => ({ ...r, data: wrap(r.data) }));
assert.deepEqual(load(), merged);
adapter.restore([...original, ...payload.entries]);
assert.deepEqual(adapter.serialize(), merged);
adapter.restore(original);
payload.kind = 'block';
assert.throws(load, /mode/);
payload.kind = 'binary';
payload.entries.push({ label: 'ㅎ', data: 'bad' });
assert.throws(load);
assert.deepEqual(adapter.serialize(), original);
console.log('Backup merge, duplicate, task and invalid input checks passed');

const data = original[0].data;
const empty = createFeedback('binary', labels);
for (const pair of [labels, [...labels].reverse()]) {
  const file = JSON.stringify({
    format: 'parallax-lessons-v1',
    kind: 'binary',
    entries: [
      { data, label: pair[0] },
      { data: wrap(data), label: pair[1] },
      { data, label: pair[0] },
    ],
  });
  const conflict = mergeLessons(file, 'binary', empty, labels);
  assert.equal(conflict.conflicts.length, 1);
  assert.deepEqual(conflict.conflicts[0].options, pair);
  assert.deepEqual(conflict.resolve(new Map([[data, 'ㅇ']])).entries, [{ data, label: 'ㅇ' }]);
}

// 다른 탭에서 첫 글씨를 지운 뒤 이 탭의 정답을 선택하면 학습 순서까지 복원한다.
const { lab, fixture } = require('../scripts/models.cjs');
const frames = [];
lab.run(fixture, {}, frame => frames.push(frame));
const model = createFeedback('binary', labels, (x, adjust) => lab.classify(frames, x, adjust));
const base = [551, 552, 553].map(id => ({ data: model.encode(lab.probe(id)), label: 'ㅇ' }));
const mine = [{ ...base[0], label: 'ㅁ' }, ...base.slice(1)];
const restored = planLessonMerge(base.slice(1), mine, base).resolve(
  new Map([[mine[0].data, mine[0].label]]),
).entries;
assert.deepEqual(restored, mine);
model.restore(mine);
const expected = model.exportModel();
model.restore(restored);
assert.deepEqual(model.exportModel(), expected);
