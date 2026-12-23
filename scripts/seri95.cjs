// 20칸 영역에 가운데 정렬하고 원본 픽셀이 각 칸에 걸치는 면적만큼 잉크를 나눈다.
const { blockAtlas } = require('./models.cjs');
const fs = require('node:fs');
function normalize(pixels, w, h) {
  const span = Math.max(w, h);
  const sx = 20 / Math.max(w, span * 0.65),
    sy = 20 / Math.max(h, span * 0.65);
  const image = new Float64Array(576);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ink = 1 - pixels[y * w + x] / 255;
      if (!ink) continue;
      const left = 12 + (x - w / 2) * sx,
        top = 12 + (y - h / 2) * sy;
      for (let j = Math.floor(top); j < top + sy; j++)
        for (let i = Math.floor(left); i < left + sx; i++) {
          const dx = Math.min(i + 1, left + sx) - Math.max(i, left);
          const dy = Math.min(j + 1, top + sy) - Math.max(j, top);
          image[j * 24 + i] += ink * dx * dy;
        }
    }
  return image;
}
module.exports = { normalize };
if (require.main === module) {
  const { selection, pixelsOf } = require('./clean-seri.cjs');
  const selected = selection(),
    rows = [];
  const input = fs.readFileSync(0);
  const atlas = blockAtlas(process.argv[2]),
    labels = new Set();
  function group() {
    return { n: 0, a: 0, b: 0, diff: 0 };
  }
  const all = group(),
    open = group(),
    closed = group();
  for (let i = 0; i < input.length; ) {
    const id = input.readUInt16LE(i),
      w = input[i + 2],
      h = input[i + 3];
    labels.add(id);
    i += 4;
    const x = normalize(input.subarray(i, i + w * h), w, h);
    i += w * h;
    selected.add(pixelsOf(x), id - 0xac00);
    rows.push({ id, x });
  }
  for (const [index, { id, x }] of rows.entries()) {
    if (!selected.keep[index]) continue;
    const [{ a, b, diff }] = atlas.classify(x, null, 35);
    for (const r of [all, (id - 0xac00) % 28 ? closed : open]) {
      r.n++;
      if (a.label.charCodeAt(0) === id) r.a++;
      if (b.label.charCodeAt(0) === id) r.b++;
      if (diff) r.diff++;
    }
  }
  if (rows.length !== 51785 || all.n !== 51783 || labels.size !== 520)
    throw Error('SERI95 검증 표본 수 오류');
  console.log(JSON.stringify({ all, open, closed }));
}
