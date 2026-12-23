function createJamo(raster) {
  const consonants = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㄲㄸㅃㅆㅉㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ';
  const vowels = 'ㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣㅐㅒㅔㅖㅘㅙㅚㅝㅞㅟㅢ';
  const labels = Array.from(consonants + vowels);
  const groups = [
    ['기본 자음', 0, 14],
    ['쌍자음', 14, 19],
    ['겹받침', 19, 30],
    ['기본 모음', 30, 40],
    ['복합 모음', 40, 51],
  ];
  const pairs = [
    'ㄱㄱ',
    'ㄷㄷ',
    'ㅂㅂ',
    'ㅅㅅ',
    'ㅈㅈ',
    'ㄱㅅ',
    'ㄴㅈ',
    'ㄴㅎ',
    'ㄹㄱ',
    'ㄹㅁ',
    'ㄹㅂ',
    'ㄹㅅ',
    'ㄹㅌ',
    'ㄹㅍ',
    'ㄹㅎ',
    'ㅂㅅ',
  ];
  const K = labels.length,
    H = 48,
    N = 400,
    COUNT = 96;

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shape(c, r) {
    const jitter = () => (r ? 2 * r() - 1 : 0);
    const variant = () => (r ? r() : 0.5);
    const paths = [];

    function line(...coords) {
      const stroke = [];
      for (let i = 0; i < coords.length; i += 2) stroke.push([coords[i], coords[i + 1]]);
      paths.push(stroke);
    }
    const mid = 5 + jitter() * 0.85;

    function oval(top) {
      const start = variant() * Math.PI * 2,
        skew = jitter() * 0.8;
      paths.push(
        Array.from({ length: 23 }, (_, i) => {
          const t = start + (i * Math.PI * 2) / 22;
          return [5 + 5 * Math.cos(t) + skew * Math.sin(t), (top + 10) / 2 + ((10 - top) / 2) * Math.sin(t)];
        }),
      );
    }

    function hat() {
      if (variant() < 0.45) line(2, 0, 8, 0);
      else line(5 + jitter() * 1.5, 0, 5, 1.7);
    }

    function fork(y) {
      const style = variant();
      if (style < 0.42) {
        line(9.6, y, 6, y + (10 - y) * 0.5, 0, 10);
        line(5.5, y + (10 - y) * 0.55, 10, 10);
      } else {
        line(0, 10, mid, y, 10, 10);
      }
    }
    switch (c) {
      case 'ㄱ':
        line(0, 0, 10, 0, 10 + jitter() * 1.7, 10);
        break;
      case 'ㄴ':
        line(0, 0, 0, 10, 10, 10);
        break;
      case 'ㄷ':
        line(10, 0, 0, 0, 0, 10, 10, 10);
        break;
      case 'ㄹ':
        line(0, 0, 10, 0, 10, mid, 0, mid, 0, 10, 10, 10);
        break;
      case 'ㅁ':
        line(0, 0, 10, 0, 10, 10, 0, 10, 0, 0);
        break;
      case 'ㅂ':
        line(0, 0, 0, 10, 10, 10, 10, 0);
        line(0, mid, 10, mid);
        break;
      case 'ㅅ':
        if (variant() < 0.52) {
          line(mid + 1, 0, mid - 1, 5, 0, 10);
          line(mid, 4, 10, 10);
        } else line(0, 10, mid, 0, 10, 10);
        break;
      case 'ㅇ':
        oval(0);
        break;
      case 'ㅈ':
        line(0, 0, 10, 0);
        fork(0);
        break;
      case 'ㅊ':
        hat();
        line(0, 2.65, 10, 2.65);
        fork(2.65);
        break;
      case 'ㅋ':
        line(0, 0, 10, 0, 10, 10);
        line(0, mid, 10, mid);
        break;
      case 'ㅌ':
        if (variant() < 0.28) {
          line(0, 0, 10, 0);
          line(10, 3.3, 0, 3.3, 0, 10, 10, 10);
        } else {
          line(10, 0, 0, 0, 0, 10, 10, 10);
          line(0, mid, 9.5, mid);
        }
        break;
      case 'ㅍ':
        line(0, 0, 10, 0);
        line(2.3, 0, 2.3, 10);
        line(7.7, 0, 7.7, 10);
        line(0, 10, 10, 10);
        break;
      case 'ㅎ':
        hat();
        line(0, 2.3, 10, 2.3);
        oval(4);
        break;
    }
    return paths.map(path => {
      const smooth = path.length > 10;
      const points = path.map(([x, y]) => [
        x + jitter() * (smooth ? 0.18 : 0.55),
        y + jitter() * (smooth ? 0.18 : 0.51),
      ]);
      const out = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
          [u, v] = points[i];
        if (!smooth) out.push([(x + u) / 2 + jitter() * 0.48, (y + v) / 2 + jitter() * 0.48]);
        out.push([u, v]);
      }
      return out;
    });
  }

  function vowel(c, r) {
    const j = () => (r ? 2 * r() - 1 : 0);
    const strokes = [];

    function line(x, y, u, v) {
      const p = [x + 0.19 * j(), y + 0.19 * j()],
        q = [u + 0.19 * j(), v + 0.19 * j()];
      strokes.push([p, [(p[0] + q[0]) / 2 + 0.18 * j(), (p[1] + q[1]) / 2 + 0.18 * j()], q]);
    }
    const mid = 5 + 0.75 * j(),
      pair = 1.6 + 0.45 * j();
    if (c === 'ㅣ') line(5, 0, 5, 10);
    else if (c === 'ㅡ') line(0, 5, 10, 5);
    else if ('ㅏㅑㅓㅕㅐㅒㅔㅖ'.includes(c)) {
      const right = 'ㅏㅑㅐㅒ'.includes(c),
        two = 'ㅑㅕㅒㅖ'.includes(c),
        extra = 'ㅐㅒㅔㅖ'.includes(c);
      const arm = 3.6 + 1.35 * j(),
        gap = 3.5 + 1.05 * j();
      const x = right ? 0 : arm;
      line(x, 0, x, 10);
      if (extra) line(x + gap, 0, x + gap, 10);
      for (const y of two ? [mid - pair, mid + pair] : [mid]) {
        line(x, y, right ? (extra ? gap : arm) : 0, y + 0.28 * j());
      }
    } else if ('ㅗㅛㅜㅠ'.includes(c)) {
      const up = 'ㅗㅛ'.includes(c),
        two = 'ㅛㅠ'.includes(c);
      const height = 3.9 + 1.6 * j();
      line(0, 5, 10, 5);
      for (const x of two ? [mid - pair, mid + pair] : [mid])
        line(x, 5, x + 0.25 * j(), 5 + (up ? -height : height));
    } else {
      const up = 'ㅘㅙㅚ'.includes(c),
        extra = 'ㅙㅞ'.includes(c);
      const upright = (extra ? 6.85 : c === 'ㅘ' ? 7.4 : 9.4) + 0.45 * j();
      const barY = (up || c === 'ㅢ' ? 7.8 : 4.65) + 0.75 * j();
      const length = upright - (c === 'ㅝ' || c === 'ㅞ' ? 1.85 : 0.73) + 0.42 * j();
      line(0, barY, length, barY);
      if (c !== 'ㅢ') {
        const x = length * (0.47 + 0.095 * j());
        line(x, barY, x + 0.22 * j(), barY + (up ? -1 : 1) * (4.1 + 1.05 * j()));
      }
      line(upright, 0, upright, 10);
      if (extra) line(10, 0, 10, 10);
      if (c === 'ㅘ' || c === 'ㅙ') line(upright, mid, 10, mid);
      if (c === 'ㅝ' || c === 'ㅞ') {
        const y = barY + 1.85 + 0.45 * j();
        line(upright - 2.65 - 0.55 * j(), y, upright, y);
      }
    }
    const aspect = 1 + 0.22 * j(),
      slant = 0.12 * j(),
      shear = 0.12 * j();
    return strokes.map(path => path.map(([x, y]) => [(x * aspect + y * shear) / 10, (y + x * slant) / 10]));
  }

  function outline(id, r) {
    if (id >= consonants.length) return vowel(labels[id], r);
    const jitter = () => (r ? 2 * r() - 1 : 0);
    const pair = pairs[id - 14];
    const aspect = pair ? 1.28 + jitter() * 0.46 : 1 + jitter() * 0.32;
    const shear = jitter() * 0.155,
      slant = jitter() * 0.125,
      split = 0.5 + jitter() * 0.06,
      gap = 0.105 + jitter() * 0.048;
    const paths = [];
    [...(pair || labels[id])].forEach((c, k) => {
      const left = k ? split + gap / 2 : 0,
        right = k || !pair ? 1 : split - gap / 2;
      const offset = pair ? jitter() * 0.067 : 0,
        height = pair ? 1 + jitter() * 0.09 : 1;
      for (const stroke of shape(c, r)) {
        paths.push(
          stroke.map(([x, y]) => {
            const a = (left + (x / 10) * (right - left)) * aspect,
              b = (y / 10) * height + offset;
            return [a + shear * b, b + slant * a];
          }),
        );
      }
    });
    return paths;
  }

  function example(id, r) {
    return raster(outline(id, r), r ? 0.56 + r() * 0.44 : 0.79);
  }

  function pack(pixels) {
    const pos = [],
      val = [];
    pixels.forEach((x, i) => {
      if (x) {
        pos.push(i * H);
        val.push(x);
      }
    });
    return { pos: new Uint16Array(pos), val: new Float32Array(val) };
  }

  function* examples(perClass, seed) {
    const random = rng(seed);
    for (let j = 0; j < perClass; j++) for (let c = 0; c < K; c++) yield pack(example(c, random));
  }

  function samples(perClass, seed) {
    return Array.from(examples(perClass, seed));
  }

  function* sampleSteps(perClass, seed) {
    const out = [];
    for (const x of examples(perClass, seed)) {
      out.push(x);
      if (out.length % 16 === 0) yield null;
    }
    return out;
  }

  // 검증 표본 번호 = 필체 번호 × 자모 수 + 자모 번호
  const validationSeed = 839134,
    validationCount = 40;
  function validation(perClass = validationCount) {
    return samples(perClass, validationSeed);
  }

  function pixels(x) {
    const a = new Float64Array(N);
    for (let j = 0; j < x.pos.length; j++) a[x.pos[j] / H] = x.val[j];
    return a;
  }

  function* evaluate(model, inputs) {
    const h = new Float32Array(H),
      y = new Float32Array(K),
      size = inputs.length;
    const winner = new Uint8Array(size),
      score = new Float32Array(size),
      target = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      forward(model, inputs[i], h, y);
      let top = 0;
      for (let c = 1; c < K; c++) if (y[c] > y[top]) top = c;
      winner[i] = top;
      score[i] = y[top];
      target[i] = y[i % K];
      if ((i + 1) % 64 === 0) yield null;
    }
    return { winner, score, target };
  }

  function* atlasSteps(config) {
    const inputs = yield* sampleSteps(validationCount, validationSeed);
    for (const frame of trainingSteps(config)) {
      if (frame) {
        const a = yield* evaluate(frame.a, inputs);
        const b = yield* evaluate(frame.b, inputs);
        frame.test = { a, b };
      }
      yield frame;
    }
  }

  function runAtlas(config, emit) {
    for (const frame of atlasSteps(config)) if (frame) emit(frame);
  }

  function initial() {
    const r = rng(305);
    const init = (n, scale) => Float32Array.from({ length: n }, () => scale * (r() - 0.5));
    return {
      w: init(N * H, 0.24),
      v: init(H * K, 0.55),
      bias: new Float32Array(H),
      out: new Float32Array(K),
    };
  }

  function forward({ w, v, bias, out }, { pos, val }, h, y, adapt, inspect) {
    h.set(bias);
    for (let i = 0; i < pos.length; i++) {
      const o = pos[i],
        a = val[i];
      for (let j = 0; j < H; j++) h[j] += w[o + j] * a;
    }
    if (inspect) {
      for (let j = 0; j < H; j++) h[j] = Math.max(0, h[j]);
      inspect(0, h);
    }
    y.set(out);
    for (let j = 0; j < H; j++) {
      h[j] = Math.max(0, h[j]);
      if (!h[j]) continue;
      for (let k = 0; k < K; k++) y[k] += v[j * K + k] * h[j];
    }
    if (adapt) adapt(y);
    let max = -Infinity,
      sum = 0;
    for (let k = 0; k < K; k++) max = Math.max(max, y[k]);
    for (let k = 0; k < K; k++) sum += y[k] = Math.exp(y[k] - max);
    for (let k = 0; k < K; k++) y[k] /= sum;
  }

  function learner(seed) {
    const m = initial(),
      h = new Float32Array(H),
      y = new Float32Array(K),
      r = rng(seed);
    const velocity = Object.values(m).map(p => new Float32Array(p.length));
    const [dw, dv, db, dy] = velocity,
      params = Object.values(m);
    const batch = 32;

    function* train(xs, rate) {
      const ids = Array.from({ length: xs.length }, (_, i) => i);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = (r() * (i + 1)) | 0;
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      for (let start = 0; start < ids.length; start += batch) {
        for (let i = start; i < start + batch; i++) {
          const id = ids[i],
            x = xs[id];
          forward(m, x, h, y);
          y[id % K]--;
          for (let k = 0; k < K; k++) dy[k] += y[k];
          for (let j = 0; j < H; j++) {
            if (!h[j]) continue;
            let d = 0;
            for (let k = 0; k < K; k++) {
              dv[j * K + k] += h[j] * y[k];
              d += m.v[j * K + k] * y[k];
            }
            db[j] += d;
            h[j] = d;
          }
          for (let t = 0; t < x.pos.length; t++) {
            const o = x.pos[t],
              a = x.val[t];
            for (let j = 0; j < H; j++) dw[o + j] += a * h[j];
          }
        }
        for (let a = 0; a < params.length; a++) {
          const p = params[a],
            g = velocity[a];
          for (let j = 0; j < p.length; j++) {
            p[j] -= (g[j] * rate) / batch;
            g[j] *= 0.65;
          }
        }
        yield null;
      }
      return { w: m.w.slice(), v: m.v.slice(), bias: m.bias.slice(), out: m.out.slice() };
    }
    return train;
  }

  function* trainingSteps({ mode = 'base', rate = 0.075, seed = 42 }) {
    const xs = yield* sampleSteps(COUNT, 1392);
    const A = learner(2),
      B = learner(mode === 'same' ? 2 : mode === 'custom' ? seed : 5);
    for (let e = 0; e < 36; e++) {
      const lr = rate * (1 - (0.75 * e) / 35);
      const a = yield* A(xs, lr);
      const b = yield* B(xs, lr);
      yield { e, a, b };
    }
  }

  function run(config, emit) {
    for (const frame of trainingSteps(config)) if (frame) emit(frame);
  }

  function predict(m, x, adapt, inspect) {
    const y = new Float32Array(K);
    forward(m, x, new Float32Array(H), y, adapt, inspect);
    const ranked = Array.from(y, (score, i) => ({ label: labels[i], score })).sort(
      (a, b) => b.score - a.score,
    );
    return { ...ranked[0], ranked };
  }

  function inspect(model, image, visit) {
    return predict(model, pack(image), null, visit);
  }

  function classify(frames, pixels, feedback, at) {
    const x = pack(pixels);
    function classifyFrame(f, j) {
      const a = predict(f.a, x, feedback?.(2 * j)),
        b = predict(f.b, x, feedback?.(2 * j + 1));
      return { a, b, diff: a.label !== b.label };
    }
    return at == null ? frames.map(classifyFrame) : [classifyFrame(frames[at], at)];
  }
  return {
    labels,
    groups,
    consonantCount: consonants.length,
    run,
    classify,
    example,
    outline,
    samples,
    predict,
    inspect,
    validation,
    pixels,
    runAtlas,
    atlasSteps,
  };
}
