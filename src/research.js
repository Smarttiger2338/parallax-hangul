// 참조하는 배열은 한 번의 순전파 안에서만 변경한다. 저장된 가중치는 그대로 둔다.
function inspectLayer(task, image, at, layer) {
  return ['a', 'b'].map(key => {
    const run = visit => task.inspect(at, key, image, visit);
    let values;
    const top = topAnswer(
      run((i, x) => {
        if (i === layer) values = x.slice();
      }),
    );
    function silence(unit) {
      const next = run((i, x) => {
        if (i === layer) x[unit] = 0;
      });
      return { label: topAnswer(next).label, score: answerScore(next, top.label) };
    }
    return { values, top, silence };
  });
}

function comparisonData({ kind, letters, seed, legacy = false, fixed = false }) {
  let state = seed;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const jamo = createJamo(rasterInk),
    blocks = createBlocks(jamo, rasterInk);
  const k = letters.length;
  const used = new Set();
  const images = new Set();
  function nextImage(label) {
    for (let tries = 0; tries < 256; tries++) {
      let variant;
      if (kind === 'block') {
        variant = 1 + Math.floor(random() * 1000000);
        if (used.has(variant)) continue;
        used.add(variant);
      }
      const x =
        kind === 'block'
          ? blocks.image(blocks.index(label), variant)
          : jamo.example(jamo.labels.indexOf(label), random);
      // v1 파일은 당시 난수 소비 순서까지 보존한다.
      if (legacy) return x;
      // rasterInk의 픽셀은 각각 3×3 또는 5×5 부표본의 점유율이다.
      const levels = kind === 'block' ? 9 : 25;
      const key = String.fromCharCode(...Uint8Array.from(x, v => Math.round(v * levels)));
      if (images.has(key)) continue;
      images.add(key);
      return x;
    }
    throw Error('서로 다른 그림을 충분히 만들지 못했습니다.');
  }
  function batch(count) {
    return Array.from({ length: count * k }, (_, i) => {
      const target = i % k,
        label = letters[target];
      const x = nextImage(label);
      const points = [];
      x.forEach((v, p) => {
        if (v) points.push(p);
      });
      return { x, points, target };
    });
  }
  if (fixed) {
    // 검증 그림을 먼저 예약해 모든 시드의 학습 자료에서 제외한다.
    state = 0x53455249;
    const test = batch(16);
    state = seed;
    return { train: batch(32), test, random };
  }
  return { train: batch(32), test: batch(16), random };
}

// 두 구조에 매 회차 같은 미니배치를 제공한다.
function trainComparison(input, emit) {
  for (const row of comparisonSteps(input)) if (row) emit(row);
}

// 워커를 사용할 수 없는 환경에서도 한 회차씩 제어권을 돌려줄 수 있다.
function* comparisonSteps(input) {
  if (input.runs > 1) {
    const runs = [];
    for (let i = 0; i < input.runs; i++) {
      const rows = [];
      for (const row of comparisonSteps({ ...input, runs: 1, seed: (input.seed + i) % 1000000 })) {
        rows.push(row);
        yield null;
      }
      runs.push(rows);
    }
    for (let e = 0; e < 36; e++) {
      function summary(key) {
        const values = runs.map(rows => rows[e][key]);
        const mean = fn => values.reduce((sum, r) => sum + fn(r), 0) / values.length;
        const correct = mean(r => r.correct);
        return { correct, loss: mean(r => r.loss), sd: Math.sqrt(mean(r => (r.correct - correct) ** 2)) };
      }
      yield { e, linear: summary('linear'), mlp: summary('mlp') };
    }
    return;
  }
  const { train, test, random } = comparisonData(input);
  const k = input.letters.length,
    n = input.kind === 'block' ? 576 : 400;
  function model(h) {
    const init = (len, scale) => Float64Array.from({ length: len }, () => scale * (random() - 0.5));
    const width = h || k;
    const w = init(n * width, 0.24),
      bias = new Float64Array(width);
    const v = init(h * k, 0.6),
      out = new Float64Array(k);
    const hidden = new Float64Array(h),
      scores = new Float64Array(k);
    const params = [w, bias, v, out];
    const [dw, db, dv, dy] = params.map(a => new Float64Array(a.length));
    function forward({ points, x }) {
      const z = h ? hidden : scores;
      z.set(bias);
      for (const p of points) for (let j = 0; j < width; j++) z[j] += x[p] * w[p * width + j];
      if (h) {
        scores.set(out);
        for (let j = 0; j < h; j++) {
          hidden[j] = Math.max(0, hidden[j]);
          for (let c = 0; c < k; c++) scores[c] += hidden[j] * v[j * k + c];
        }
      }
      const peak = Math.max(...scores);
      let sum = 0;
      for (let c = 0; c < k; c++) sum += scores[c] = Math.exp(scores[c] - peak);
      for (let c = 0; c < k; c++) scores[c] /= sum;
    }
    return rate => {
      train.forEach((row, i) => {
        forward(row);
        scores[row.target]--;
        if (h) {
          for (let c = 0; c < k; c++) dy[c] += scores[c];
          for (let j = 0; j < h; j++) {
            if (!hidden[j]) continue;
            let delta = 0;
            for (let c = 0; c < k; c++) {
              dv[j * k + c] += hidden[j] * scores[c];
              delta += v[j * k + c] * scores[c];
            }
            hidden[j] = delta;
          }
        }
        const gradient = h ? hidden : scores;
        for (let j = 0; j < width; j++) db[j] += gradient[j];
        for (const p of row.points)
          for (let j = 0; j < width; j++) dw[p * width + j] += row.x[p] * gradient[j];
        if (i % 8 === 7) {
          [dw, db, dv, dy].forEach((g, t) => {
            for (let j = 0; j < g.length; j++) params[t][j] -= (rate * g[j]) / 8;
            g.fill(0);
          });
        }
      });
      let correct = 0,
        loss = 0;
      for (const row of test) {
        forward(row);
        if (scores.indexOf(Math.max(...scores)) === row.target) correct++;
        loss -= Math.log(Math.max(1e-15, scores[row.target]));
      }
      return { correct, loss: loss / test.length };
    };
  }
  const linear = model(0),
    mlp = model(24);
  for (let e = 0; e < 36; e++) {
    for (let i = train.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [train[i], train[j]] = [train[j], train[i]];
    }
    const rate = 0.05 * (1 - (0.75 * e) / 35);
    yield { e, linear: linear(rate), mlp: mlp(rate) };
  }
}

function comparisonInput(kind, labels, letters, seed, fixed = false, runs = 1) {
  if (typeof fixed !== 'boolean' || ![1, 3, 5].includes(runs) || (!fixed && runs !== 1))
    throw Error('여러 시드를 비교하려면 검증 그림을 고정하세요.');
  if (
    typeof letters !== 'string' ||
    letters.length < 2 ||
    letters.length > 8 ||
    new Set(letters).size !== letters.length ||
    !Array.from(letters).every(c => labels.includes(c)) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 999999
  )
    throw Error('서로 다른 글자 2~8개와 0~999999 사이의 정수 시드를 입력하세요.');
  return fixed ? { kind, letters, seed, fixed, runs } : { kind, letters, seed };
}

function runPair(task, input) {
  const { kind, label, train, test } = input;
  if (!task.labels.includes(label)) throw Error(task.error);
  const model = createFeedback(kind, task.labels, task.classify);
  const samples = [train, test].map(data => {
    if (typeof data !== 'string' || data.length > 768) throw Error('글씨 데이터를 확인하세요.');
    const image = model.decode(data);
    if (model.encode(image) !== data) throw Error('글씨 데이터를 확인하세요.');
    return image;
  });
  if (train === test) throw Error('두 그림이 같아요. 두 번째 글씨를 조금 다르게 써 보세요.');
  model.teach(samples[0], label);
  const before = task.classify(samples[1]),
    after = model.predict(samples[1]);
  const rows = before.map((frame, j) =>
    [frame.a, frame.b, after[j].a, after[j].b].map(p => ({
      label: topAnswer(p).label,
      score: answerScore(p, label),
    })),
  );
  return { input, rows, samples };
}

// 공유 파일의 결과는 일치 여부만 확인한다. 화면에 표시하는 값은 직접 다시 계산한다.
function experimentScores(type, rows) {
  return rows.map(row =>
    type === 'race'
      ? [
          row.linear.correct,
          row.linear.loss,
          row.mlp.correct,
          row.mlp.loss,
          ...(row.linear.sd == null ? [] : [row.linear.sd, row.mlp.sd]),
        ]
      : row.flatMap(p => [p.label, p.score]),
  );
}

function matchesExperiment(type, rows, expected) {
  return (
    Array.isArray(expected) &&
    expected.length === 36 &&
    experimentScores(type, rows).every(
      (row, i) =>
        Array.isArray(expected[i]) &&
        expected[i].length === row.length &&
        row.every((v, j) => {
          const ref = expected[i][j];
          return typeof v === 'number' ? Number.isFinite(ref) && Math.abs(v - ref) < 1e-6 : v === ref;
        }),
    )
  );
}
