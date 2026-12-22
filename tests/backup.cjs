const assert = require('node:assert/strict');
const { createFeedback, mergeLessons } = require('../scripts/models.cjs');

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
const load = () => mergeLessons(JSON.stringify(payload), 'binary', adapter, labels);
const merged = load();
assert.deepEqual(merged[0], original[0]);
assert.equal(merged.length, 2);
payload.kind = 'block';
assert.throws(load, /mode/);
payload.kind = 'binary';
payload.entries.push({ label: 'ㅎ', data: 'bad' });
assert.throws(load);
assert.deepEqual(adapter.serialize(), original);
console.log('Backup merge, duplicate, task and invalid input checks passed');
