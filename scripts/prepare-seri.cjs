// 검증 그림과 같은 입력은 정답이 달라도 학습에서 제외한다.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { normalize } = require('./seri95.cjs');
const { spawn } = require('node:child_process');
const [train, test, out] = process.argv.slice(2);
const heldOut = new Set();

async function prepare(zip, split) {
  const training = split === 'train';
  const processData = spawn(
    'python3',
    [path.join(__dirname, 'seri95.py'), zip, ...(training ? ['--train'] : [])],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const status = new Promise((resolve, reject) => {
    processData.on('error', reject);
    processData.on('close', resolve);
  });
  const file = fs.openSync(path.join(out, split + '.bin'), 'w');
  let buf = Buffer.alloc(0),
    excluded = 0;
  const ids = [],
    labels = new Set();
  try {
    for await (const chunk of processData.stdout) {
      buf = Buffer.concat([buf, chunk]);
      let i = 0;
      while (i + 4 <= buf.length) {
        const id = buf.readUInt16LE(i) - 0xac00,
          w = buf[i + 2],
          h = buf[i + 3],
          end = i + 4 + w * h;
        if (end > buf.length) break;
        if (id < 0 || id >= 11172 || !w || !h) throw Error('잘못된 학습 표본');
        const x = normalize(buf.subarray(i + 4, end), w, h);
        i = end;
        const pixels = Buffer.from(Uint8Array.from(x, v => Math.round(v * 255)));
        const key = createHash('sha256').update(pixels).digest('hex');
        if (training && heldOut.has(key)) {
          excluded++;
          continue;
        }
        if (!training) heldOut.add(key);
        fs.writeSync(file, training ? pixels : Buffer.from(x.buffer));
        labels.add(id);
        ids.push(id);
      }
      buf = buf.subarray(i);
    }
  } finally {
    fs.closeSync(file);
  }
  if ((await status) !== 0 || buf.length || labels.size !== 520 || (!training && ids.length !== 51785))
    throw Error('자료 변환 오류');
  fs.writeFileSync(path.join(out, split + '.ids'), Buffer.from(Uint16Array.from(ids).buffer));
  console.log(split, ids.length, labels.size, '검증 중복 제외', excluded);
}
prepare(test, 'test').then(() => prepare(train, 'train'));
