const fs = require('node:fs');
const { blocks } = require('../scripts/models.cjs');

const file = fs.openSync(process.argv[2], 'w');
for (const v of [...Array(16).keys(), 1000]) {
  const data = Buffer.alloc(blocks.size * 576);
  for (let i = 0; i < blocks.size; i++) {
    const x = blocks.image(i, v);
    for (let j = 0; j < 576; j++) data[i * 576 + j] = Math.round(9 * x[j]);
  }
  fs.writeSync(file, data);
  console.log('variant', v);
}
fs.closeSync(file);
