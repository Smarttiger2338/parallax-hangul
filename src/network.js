function createLab() {
  const H = 18,
    N = 400,
    SIZE = 1025,
    EPOCHS = 36,
    BATCH = 16;

  function glyph(t, w, h = 6.6, thickness = 1.15, dx = 0, dy = 0) {
    const p = 2 * 7 ** (1 - t),
      pixels = new Float64Array(N);
    const xs = [],
      ys = [];
    for (let i = 0; i < 20; i++) {
      xs[i] = Math.abs((i - 9.5 - dx) / w) ** p;
      ys[i] = Math.abs((i - 9.5 - dy) / h) ** p;
    }
    for (let i = 0; i < N; i++) {
      const radius = (xs[i % 20] + ys[(i / 20) | 0]) ** (1 / p);
      pixels[i] = Math.min(1, Math.max(0, thickness + 0.5 - Math.abs(radius - 1) * Math.min(w, h)));
    }
    return pixels;
  }

  function probe(i) {
    return glyph((i % 41) / 40, 4.4 + (3.4 * Math.floor(i / 41)) / 24);
  }

  function compact(x) {
    const offsets = [],
      values = [];
    for (let i = 0; i < N; i++)
      if (x[i]) {
        offsets.push(i * H);
        values.push(x[i]);
      }
    return { offsets: new Uint16Array(offsets), values: new Float64Array(values) };
  }

  function order(seed) {
    let s = seed | 0;

    function rand() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return Array.from({ length: EPOCHS }, () => {
      const ix = Array.from({ length: 256 }, (_, i) => i);
      for (let i = 255; i > 0; i--) {
        const j = (rand() * (i + 1)) | 0;
        [ix[i], ix[j]] = [ix[j], ix[i]];
      }
      return ix;
    });
  }

  function infer({ w, v }, { offsets, values }, hidden, adapt, inspect) {
    hidden.fill(0);
    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i],
        val = values[i];
      for (let j = 0; j < H; j++) hidden[j] += val * w[o + j];
    }
    let sum = 0;
    for (let j = 0; j < H; j++) {
      hidden[j] = Math.tanh(hidden[j]);
      sum += v[j] * hidden[j];
    }
    if (inspect) {
      inspect(0, hidden);
      sum = 0;
      for (let j = 0; j < H; j++) sum += v[j] * hidden[j];
    }
    if (adapt) {
      const logits = [0, sum];
      adapt(logits);
      sum = logits[1] - logits[0];
    }
    return 1 / (1 + Math.exp(-sum));
  }

  function classify(frames, pixels, feedback, at) {
    const x = compact(pixels),
      scratch = new Float64Array(H);
    function classifyFrame({ weights }, j) {
      const a = infer(weights[0], x, scratch, feedback?.(2 * j)),
        b = infer(weights[1], x, scratch, feedback?.(2 * j + 1));
      const circleA = a >= 0.5;
      const circleB = b >= 0.5;
      return { a, b, diff: circleA !== circleB };
    }
    return at == null ? frames.map(classifyFrame) : [classifyFrame(frames[at], at)];
  }

  function model(data) {
    const w = new Float64Array(data.w),
      v = new Float64Array(data.v);
    const hidden = new Float64Array(H),
      dw = new Float64Array(N * H),
      dv = new Float64Array(H);
    const weights = { w, v };

    function predict(x) {
      return infer(weights, x, hidden);
    }

    // 다음 미니배치가 같은 배열을 덮어쓰므로 회차별로 복사해 둔다.
    function snapshot() {
      return { w: w.slice(), v: v.slice() };
    }

    function train(xs, indices, rate) {
      for (let start = 0; start < indices.length; start += BATCH) {
        dw.fill(0);
        dv.fill(0);
        for (let b = 0; b < BATCH; b++) {
          const id = indices[start + b],
            x = xs[id];
          const err = ((predict(x) - (id % 2)) * rate) / BATCH;
          for (let j = 0; j < H; j++) {
            dv[j] += hidden[j] * err;
            hidden[j] = err * v[j] * (1 - hidden[j] ** 2);
          }
          for (let i = 0; i < x.offsets.length; i++) {
            const o = x.offsets[i],
              val = x.values[i];
            for (let j = 0; j < H; j++) dw[o + j] += hidden[j] * val;
          }
        }
        for (let j = 0; j < H; j++) v[j] -= dv[j];
        for (let i = 0; i < w.length; i++) w[i] -= dw[i];
      }
    }
    return { train, predict, snapshot };
  }

  function* trainingSteps(data, { mode = 'base', seed = 42, rate = 0.075 }) {
    const samples = data.params.map(([r, ...rest], i) => compact(glyph(0.7 * (i % 2) + r, ...rest)));
    const probes = [];
    for (let i = 0; i < SIZE; i++) {
      probes.push(compact(probe(i)));
      if (probes.length % 64 === 0) yield null;
    }
    const A = model(data),
      B = model(data),
      first = data.orders[0];
    // 원본 두 시드는 학습 자료를 만들 때 저장한 순열을 그대로 사용한다.
    const second =
      mode === 'same' || (mode === 'custom' && seed === 2)
        ? first
        : mode === 'custom' && seed !== 5
          ? order(seed)
          : data.orders[1];
    for (let e = 0; e < EPOCHS; e++) {
      A.train(samples, first[e], rate);
      B.train(samples, second[e], rate);
      const a = new Float64Array(SIZE),
        b = new Float64Array(SIZE);
      for (let i = 0; i < SIZE; i++) {
        a[i] = A.predict(probes[i]);
        b[i] = B.predict(probes[i]);
        if ((i + 1) % 128 === 0) yield null;
      }
      yield { e, a, b, weights: [A.snapshot(), B.snapshot()] };
    }
  }
  function run(data, config, emit) {
    for (const frame of trainingSteps(data, config)) if (frame) emit(frame);
  }
  function inspect(model, image, visit) {
    return infer(model, compact(image), new Float64Array(H), null, visit);
  }
  return { probe, run, trainingSteps, classify, inspect };
}
