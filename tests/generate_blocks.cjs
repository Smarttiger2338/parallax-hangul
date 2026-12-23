const fs = require('node:fs');
const { blocks } = require('../scripts/models.cjs');

const file = fs.openSync(process.argv[2], 'w');
const all = Array.from(blocks.labels.keys());
const focus = all.filter(i => ['·', 'ㄹ', 'ㅌ'].includes(blocks.T[i % 28]));
function write(indices, variant) {
  const data = Buffer.alloc(indices.length * 576);
  indices.forEach((id, i) => {
    const x = blocks.image(id, variant);
    for (let j = 0; j < 576; j++) data[i * 576 + j] = Math.round(9 * x[j]);
  });
  fs.writeSync(file, data);
}

for (let v = 0; v < 40; v++) write(all, v);
for (let v = 40; v < 104; v++) write(focus, v);
write(all, 1000);
fs.closeSync(file);
