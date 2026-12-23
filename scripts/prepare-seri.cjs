// 검증 그림과 같은 입력은 정답이 달라도 학습에서 제외한다.
const fs = require('node:fs');
const path = require('node:path');
const { selection, pixelsOf, digest } = require('./clean-seri.cjs');
const { normalize } = require('./seri95.cjs');
const { spawn } = require('node:child_process');
const [train, test, out, flag] = process.argv.slice(2);
const pe92 = flag === '--pe92';
const classes = pe92 ? 2350 : 520;
let heldOut;
fs.mkdirSync(out, { recursive: true });

async function prepare(zip, split) {
  const training = split === 'train';
  const processData = spawn(
    'python3',
    [path.join(__dirname, 'seri95.py'), zip, ...(training ? ['--train'] : []), ...(pe92 ? ['--pe92'] : [])],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const status = new Promise((resolve, reject) => {
    processData.on('error', reject);
    processData.on('close', resolve);
  });
  const file = fs.openSync(path.join(out, split + '.tmp'), 'w');
  let buf = Buffer.alloc(0);
  const rows = selection(heldOut);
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
        const pixels = pixelsOf(x);
        rows.add(pixels, id);
        fs.writeSync(file, training ? pixels : Buffer.from(x.buffer));
        labels.add(id);
        ids.push(id);
      }
      buf = buf.subarray(i);
    }
  } finally {
    fs.closeSync(file);
  }
  if ((await status) !== 0 || buf.length || labels.size !== classes) throw Error('자료 변환 오류');
  if (!training) heldOut = rows.keys();
  const tmp = path.join(out, split + '.tmp'),
    bytes = fs.readFileSync(tmp),
    stride = training ? 576 : 4608;
  let n = 0;
  for (let i = 0; i < ids.length; i++)
    if (rows.keep[i]) {
      if (n !== i) bytes.copy(bytes, n * stride, i * stride, (i + 1) * stride);
      ids[n++] = ids[i];
    }
  const clean = bytes.subarray(0, n * stride),
    labelsBin = Buffer.from(Uint16Array.from(ids.slice(0, n)).buffer);
  const report = { ...rows.report(), images: digest(clean), labels: digest(labelsBin) };
  console.log(split, report);
  const quality = pe92 ? require('../docs/pe92-quality.json') : require('../docs/seri-quality.json');
  require('node:assert/strict').deepEqual(report, quality[split]);
  if (new Set(ids.slice(0, n)).size !== classes) throw Error('정제 후 글자 수 확인 필요');
  fs.writeFileSync(path.join(out, split + '.ids'), labelsBin);
  fs.writeFileSync(path.join(out, split + '.bin'), clean);
  fs.unlinkSync(tmp);
  return report;
}
(async () => {
  const validation = await prepare(test, 'test'),
    training = await prepare(train, 'train');
  fs.writeFileSync(
    path.join(out, 'quality.json'),
    JSON.stringify({ test: validation, train: training }, null, 2) + '\n',
  );
})();
