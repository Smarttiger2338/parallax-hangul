const fs = require('node:fs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { blockAtlas, blocks, ensembleAnswer } = require('../scripts/models.cjs');
const { compareFocus, focusModel } = Function(
  'ensembleAnswer',
  ['block-atlas', 'focus-weights', 'focus']
    .map(name => fs.readFileSync('src/' + name + '.js', 'utf8'))
    .join('\n') + '\nreturn { compareFocus, focusModel };',
)(ensembleAnswer);
assert.equal(
  focusModel.base,
  crypto.createHash('sha256').update(fs.readFileSync('src/mixed-weights.js')).digest('hex'),
);
const atlas = blockAtlas('mixed');
const letters = [...focusModel.letters];
function verify(key, n, sample) {
  const report = focusModel.report[key];
  const rows = Object.fromEntries(Object.keys(report).map(name => [name, Array(7).fill(0)]));
  for (let i = 0; i < n; i++) {
    const [label, image] = sample(i);
    const output = compareFocus(atlas, image).flat();
    for (const name of letters.includes(label) ? ['all', 'focus', label] : ['all', 'other']) {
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
