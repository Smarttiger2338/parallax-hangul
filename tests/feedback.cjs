const assert = require('node:assert/strict');
const {
  blocks,
  blockAtlas,
  createFeedback,
  jamo,
  lab,
  fixture,
  rasterInk,
} = require('../scripts/models.cjs');
const atlas = blockAtlas();

const name = p => (typeof p === 'number' ? (p >= 0.5 ? 'ㅇ' : 'ㅁ') : p.label);

function test(kind, labels, fn, x, near, other, target) {
  const adapter = createFeedback(kind, labels, fn);
  const before = fn(x),
    control = fn(other);
  assert.deepEqual(adapter.predict(x), before);
  assert.equal(adapter.teach(x, target), false);
  const after = adapter.predict(x),
    similar = adapter.predict(near),
    otherAfter = adapter.predict(other);
  for (const m of ['a', 'b']) {
    console.log(
      kind,
      m,
      name(before[35][m]),
      '->',
      name(after[35][m]),
      'near',
      name(similar[35][m]),
      'control',
      name(control[35][m]),
      name(otherAfter[35][m]),
    );
    assert.notEqual(name(before[35][m]), target);
    assert.equal(name(after[35][m]), target);
    assert.equal(name(similar[35][m]), target);
    assert.equal(name(otherAfter[35][m]), name(control[35][m]));
    assert(after.every(r => name(r[m]) === target));
  }
  assert.deepEqual(fn(x), before);
  const saved = JSON.parse(JSON.stringify(adapter.serialize()));
  const replay = createFeedback(kind, labels, fn);
  replay.restore(saved);
  assert.deepEqual(replay.predict(x), after);
  assert.equal(replay.teach(x, name(before[35].a)), true);
  assert.equal(replay.count, 1);
  assert.equal(name(replay.predict(x)[35].a), name(before[35].a));
  assert.throws(() => replay.teach(x, 'wrong'));
  const next = name(control[35].a);
  replay.teach(other, next);
  const order = replay.serialize().map(r => r.data);
  const model = replay.exportModel();
  assert.equal(replay.teach(x, name(before[35].a)), null);
  assert.deepEqual(replay.exportModel(), model);
  assert.equal(replay.teach(x, target), true);
  assert.deepEqual(
    replay.serialize().map(r => r.data),
    order,
  );
  assert.equal(replay.serialize()[0].label, target);
  replay.restore([]);
  assert.deepEqual(replay.predict(x), before);
}

function nearby(img) {
  return Float64Array.from(img, (v, i) => 0.9 * v + 0.1 * (img[i - 1] || 0));
}
const ga = blocks.image(0, 0);
test('block', blocks.labels, atlas.classify, ga, nearby(ga), blocks.image(blocks.index('힣'), 0), '갸');
const binary = [];
lab.run(fixture, {}, f => binary.push(f));
const square = rasterInk([
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ],
]);
test(
  'binary',
  ['ㅁ', 'ㅇ'],
  (x, a) => lab.classify(binary, x, a),
  square,
  nearby(square),
  lab.probe(40),
  'ㅇ',
);
const frames = [];
jamo.run({}, f => frames.push(f));
const vowel = jamo.example(jamo.labels.indexOf('ㅏ'));
test('jamo', jamo.labels, (x, a) => jamo.classify(frames, x, a), vowel, nearby(vowel), jamo.example(7), 'ㅑ');
