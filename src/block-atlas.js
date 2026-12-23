function blockLogits(layers, x, inspect) {
  let layer = 0;
  for (const { w, bias, n } of layers) {
    const y = new Float64Array(bias);
    for (let k = 0; k < x.length; k++) {
      const v = x[k];
      if (v > 0) for (let j = 0, u = k * n; j < n; j++) y[j] += v * w[u + j];
    }
    if (inspect && layer < layers.length - 1) {
      for (let k = 0; k < y.length; k++) y[k] = Math.max(0, y[k]);
      inspect(layer++, y);
    }
    x = y;
  }
  return x;
}

// 바이트 순서는 tests/train_blocks.py의 체크포인트 저장 순서와 같아야 한다.
function createBlockAtlas(blocks, weights) {
  const { size, labels, L, V, T, parts } = blocks;

  function unpack(raw) {
    let offset = raw.byteOffset;

    function read(type, n) {
      const a = new type(raw.buffer, offset, n);
      offset += a.byteLength;
      return a;
    }
    const layers = [];
    for (const [m, n] of [
      [576, 192],
      [192, 160],
      [160, 68],
    ]) {
      const scale = read(Float32Array, n),
        bias = read(Float32Array, n),
        q = read(Int8Array, m * n);
      const w = new Float32Array(q.length);
      for (let k = 0; k < q.length; k++) w[k] = q[k] * scale[k % n];
      layers.push({ w, bias, n });
    }
    const winner = read(Uint16Array, size);
    const probs = () => Float32Array.from(read(Uint16Array, size), x => x / 65535);
    const score = probs(),
      target = probs();
    if (offset !== raw.byteOffset + raw.length) throw Error('Invalid checkpoint');
    return { layers, winner, score, target };
  }

  function predict(model, x, adapt, inspect) {
    x = blockLogits(model.layers, x, inspect);
    if (adapt) adapt(x);

    function top(start, end) {
      const p = x.subarray(start, end),
        max = Math.max(...p);
      let sum = 0;
      for (let k = 0; k < p.length; k++) sum += p[k] = Math.exp(p[k] - max);
      for (let k = 0; k < p.length; k++) p[k] /= sum;
      return Array.from(p.keys())
        .sort((a, b) => p[b] - p[a])
        .slice(0, 3);
    }
    // 어느 한 부분이라도 4위 이하면 그 부분만 바꿔 더 높은 조합을 세 개 만들 수 있다.
    const l = top(0, 19),
      v = top(19, 40),
      t = top(40, 68),
      ranked = [];
    for (const a of l)
      for (const b of v)
        for (const c of t)
          ranked.push({ label: labels[588 * a + 28 * b + c], score: x[a] * x[19 + b] * x[40 + c] });
    ranked.sort((a, b) => b.score - a.score);
    return { ...ranked[0], ranked: ranked.slice(0, 3), probabilities: x };
  }
  const ids = Array.from(labels.keys());
  const checkpoints = weights.map(([a, b]) => {
    return validationFrame({ a: unpack(a), b: unpack(b) }, ids, size);
  });

  function classify(image, feedback, at) {
    function classifyFrame(f, j) {
      const a = predict(f.a, image, feedback?.(2 * j)),
        b = predict(f.b, image, feedback?.(2 * j + 1));
      return { a, b, diff: a.label !== b.label };
    }
    return at == null ? checkpoints.map(classifyFrame) : [classifyFrame(checkpoints[at], at)];
  }

  function record(i) {
    const image = blocks.image(i);
    return { image, scores: classify(image) };
  }

  function subset(initial = -1, medial = -1) {
    if (initial < 0) medial = -1;
    const level = initial < 0 ? 0 : medial < 0 ? 1 : 2;
    const stride = [588, 28, 1][level];
    const start = Math.max(0, initial) * 588 + Math.max(0, medial) * 28;
    const count = [size, 588, 28][level];
    const indices = ids.slice(start, start + count);
    const caption = k => [L[k], V[k], labels[start + k]][level];
    const frames = checkpoints.map(frame => summarizeFrame(frame, indices, size));
    return {
      blocks,
      initial,
      medial,
      level,
      stride,
      start,
      indices,
      frames,
      labels,
      caption,
      title: ['완성형 전체', L[initial] + ' 초성', L[initial] + ' + ' + V[medial]][level],
      name: i => labels[i] + ' · ' + parts(i).join(' '),
      K: size,
    };
  }
  return { subset, record, classify, checkpoints, predict };
}
