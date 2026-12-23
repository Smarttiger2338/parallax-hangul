const fs = require('node:fs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { blockAtlas, blocks, ensembleAnswer } = require('../scripts/models.cjs');
const { compareFocus, focusModel, focusAnswer } = Function(
  'ensembleAnswer',
  ['block-atlas', 'focus-weights', 'focus']
    .map(name => fs.readFileSync('src/' + name + '.js', 'utf8'))
    .join('\n') + '\nreturn { compareFocus, focusModel, focusAnswer };',
)(ensembleAnswer);
assert.equal(
  focusModel.base,
  crypto.createHash('sha256').update(fs.readFileSync('src/mixed-weights.js')).digest('hex'),
);
const atlas = blockAtlas('mixed');
const letters = [...focusModel.letters];
const p = [0, ...letters.map(letter => Number(letter === '필'))];
assert.equal(focusAnswer('될', { p, margin: 0 }), '될');
assert.equal(focusAnswer('될', { p, margin: 1 }), '필');
assert.equal(focusAnswer('릴', { p, margin: 0 }), '필');
assert.ok(focusModel.report.seri95['될'][6] >= focusModel.report.seri95['될'][5]);
function verify(key, n, sample) {
  const report = focusModel.report[key];
  const rows = Object.fromEntries(Object.keys(report).map(name => [name, Array(7).fill(0)]));
  for (let i = 0; i < n; i++) {
    const [label, image] = sample(i);
    const output = compareFocus(atlas, image).flat();
    const groups = letters.includes(label) ? ['all', 'focus', label] : ['all', 'other'];
    if (label === '될') groups.push(label);
    for (const name of groups) {
      rows[name][0]++;
      output.forEach((answer, j) => (rows[name][j + 1] += Number(answer === label)));
    }
  }
  assert.deepEqual(rows, report);
  console.log(key, n, '장 보강 전후 정답 수 일치');
}
verify('synthetic', blocks.size, i => [blocks.labels[i], blocks.image(i, 1000)]);
for (const [i, folder] of process.argv.slice(2).entries()) {
  const ids = fs.readFileSync(folder + '/test.ids');
  const data = fs.readFileSync(folder + '/test.bin');
  verify(['pe92', 'seri95'][i], ids.length / 2, row => [
    blocks.labels[ids.readUInt16LE(row * 2)],
    new Float64Array(data.buffer, data.byteOffset + row * 4608, 576),
  ]);
}
