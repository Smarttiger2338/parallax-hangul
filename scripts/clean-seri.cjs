const { createHash } = require('node:crypto');
const digest = data => createHash('sha256').update(data).digest('hex');
const pixelsOf = x => Buffer.from(Uint8Array.from(x, v => Math.round(v * 255)));

// 뒤늦게 정답 충돌이 발견되면 처음 본 표본까지 제외한다.
function selection(reserved = new Set()) {
  const first = new Map(),
    conflicts = new Map(),
    keep = [];
  let overlap = 0;
  function add(pixels, id) {
    const key = digest(pixels),
      index = keep.length;
    keep.push(false);
    if (reserved.has(key)) {
      overlap++;
      return;
    }
    const previous = first.get(key);
    if (!previous) {
      first.set(key, { index, id });
      keep[index] = true;
      return;
    }
    if (previous.id !== id) {
      keep[previous.index] = false;
      if (!conflicts.has(key)) conflicts.set(key, new Set([previous.id]));
      conflicts.get(key).add(id);
    }
  }
  function report() {
    return {
      raw: keep.length,
      retained: keep.filter(Boolean).length,
      overlap,
      conflicts: Array.from(conflicts.values(), ids =>
        Array.from(ids, id => String.fromCharCode(0xac00 + id)),
      ),
    };
  }
  return { add, keep, keys: () => new Set(first.keys()), report };
}
module.exports = { selection, pixelsOf, digest };
