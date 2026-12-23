// 한 그림에서 A와 B가 같은 오답을 내면 혼동 쌍도 한 건으로 센다.
function mistakeList(view, at, filter) {
  const { frames, labels, K } = view;
  const f = frames[at],
    pairs = new Map(),
    rows = [];
  for (const i of f.misses) {
    const kind = f.kinds[i];
    if (filter === 'lost') {
      if (kind !== 4 || !frames.some((r, j) => j < at && r.kinds[i] === 0)) continue;
    } else if (filter !== 'all' && kind !== Number(filter)) continue;
    const truth = i % K;
    const a = f.a.winner[i],
      b = f.b.winner[i];
    const keys = new Set();
    for (const answer of new Set([a, b])) {
      if (answer === truth) continue;
      if (view.blocks) {
        const original = view.blocks.parts(truth);
        view.blocks.parts(answer).forEach((part, k) => {
          if (part !== original[k]) keys.add(['초성', '중성', '받침'][k] + ' ' + original[k] + ' → ' + part);
        });
      } else keys.add(labels[truth] + ' → ' + labels[answer]);
    }
    let changes = 0;
    for (let j = 1; j < frames.length; j++) {
      const prev = frames[j - 1],
        next = frames[j];
      if (prev.a.winner[i] !== next.a.winner[i] || prev.b.winner[i] !== next.b.winner[i]) changes++;
    }
    rows.push({ i, changes, keys });
  }
  rows.sort((a, b) => b.changes - a.changes);
  for (const { i, keys } of rows) {
    for (const key of keys) {
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push(i);
    }
  }
  return { ids: rows.map(r => r.i), pairs: [...pairs].sort((a, b) => b[1].length - a[1].length) };
}

// 정답의 받침 유무로 집단을 나누고 같은 검증 그림에서 두 모델을 비교한다.
function syllableAccuracy(view, at) {
  const frame = view.frames[at];
  const rows = ['초성', '중성', '받침', '받침 없는 글자', '받침 있는 글자'].map(name => ({
    name,
    n: 0,
    a: 0,
    b: 0,
  }));
  for (const i of view.indices) {
    const group = rows[i % 28 === 0 ? 3 : 4];
    group.n++;
    for (const key of ['a', 'b']) {
      const answer = frame[key].winner[i];
      if (Math.floor(answer / 588) === Math.floor(i / 588)) rows[0][key]++;
      if (Math.floor(answer / 28) % 21 === Math.floor(i / 28) % 21) rows[1][key]++;
      if (answer % 28 === i % 28) rows[2][key]++;
      if (answer === i) group[key]++;
    }
  }
  for (const row of rows.slice(0, 3)) row.n = view.indices.length;
  return rows;
}

function topAnswer(p) {
  return typeof p === 'number' ? { label: binaryLabel(p), score: Math.max(p, 1 - p) } : p;
}

// 완성형은 세 분포를 따로 평균한다. 두 모델의 상위 세 글자 밖에서도 답이 나올 수 있다.
function ensembleAnswer({ a, b }) {
  if (typeof a === 'number') return topAnswer((a + b) / 2);
  if (a.probabilities) {
    let id = 0,
      score = 1;
    for (const [start, end] of [
      [0, 19],
      [19, 40],
      [40, 68],
    ]) {
      let best = -1,
        index = 0;
      for (let i = start; i < end; i++) {
        const p = (a.probabilities[i] + b.probabilities[i]) / 2;
        if (p > best) {
          best = p;
          index = i - start;
        }
      }
      id = id * (end - start) + index;
      score *= best;
    }
    return { label: String.fromCharCode(0xac00 + id), score };
  }
  const other = new Map(b.ranked.map(r => [r.label, r.score]));
  let winner;
  for (const { label, score } of a.ranked) {
    const average = (score + other.get(label)) / 2;
    if (!winner || average > winner.score) winner = { label, score: average };
  }
  return winner;
}

// 일부를 가려 순위가 바뀌어도 처음 선택한 글자의 점수를 추적한다.
function answerScore(p, label) {
  if (typeof p === 'number') return label === 'ㅇ' ? p : 1 - p;
  if (!p.probabilities) return p.ranked.find(r => r.label === label).score;
  const i = label.charCodeAt(0) - 0xac00;
  const y = p.probabilities;
  return y[Math.floor(i / 588)] * y[19 + (Math.floor(i / 28) % 21)] * y[40 + (i % 28)];
}

function occlusion(image, predict, baseline) {
  const n = Math.sqrt(image.length),
    cells = [];
  const a = topAnswer(baseline.a),
    b = topAnswer(baseline.b);
  for (let y = 0; y < n; y += 4) {
    for (let x = 0; x < n; x += 4) {
      const masked = image.slice();
      let hasInk = false;
      for (let row = y; row < y + 4; row++) {
        const start = row * n + x;
        for (let i = start; i < start + 4; i++) if (image[i]) hasInk = true;
        masked.fill(0, start, start + 4);
      }
      const result = hasInk ? predict(masked) : baseline;
      cells.push({
        x,
        y,
        a: a.score - answerScore(result.a, a.label),
        b: b.score - answerScore(result.b, b.label),
      });
    }
  }
  return cells;
}

// 정규화된 입력에만 변형을 적용한다. 화면 밖의 픽셀은 빈칸으로 취급한다.
function transformInk(image, { width, slant, dx, dy }) {
  const n = Math.sqrt(image.length);
  const get = (a, x, y) => (x < 0 || x >= n || y < 0 || y >= n ? 0 : a[y * n + x]);
  const combine = width > 0 ? Math.max : Math.min;
  const pixels = Float64Array.from(image, (v, i) => {
    const x = i % n,
      y = Math.floor(i / n);
    const edge = combine(
      v,
      get(image, x - 1, y),
      get(image, x + 1, y),
      get(image, x, y - 1),
      get(image, x, y + 1),
    );
    return v + (edge - v) * Math.abs(width);
  });
  const skew = Math.tan((slant * Math.PI) / 180);
  return Float64Array.from(pixels, (_, i) => {
    const y = Math.floor(i / n) - dy,
      x = (i % n) - dx + (y - (n - 1) / 2) * skew;
    const l = Math.floor(x),
      t = Math.floor(y),
      u = x - l,
      v = y - t;
    const line = row => get(pixels, l, row) * (1 - u) + get(pixels, l + 1, row) * u;
    return line(t) * (1 - v) + line(t + 1) * v;
  });
}

function trainedImages({ personal, shared }) {
  return new Set([...personal.serialize(), ...(shared?.serialize() ?? [])].map(r => r.data));
}

// 평가 자료나 학습 모델이 바뀌면 새 평가를 시작한다. 회차 이동 중에는 거리와 집계를 재사용한다.
function createEvaluation(models, tests) {
  const { personal, shared, classify } = models;
  const trained = trainedImages(models),
    answers = new Map(),
    seen = new Set(),
    samples = [],
    cache = new Map();
  const records = tests.map(({ data, label }) => {
    const x = personal.decode(data);
    const key = personal.encode(x);
    if (!answers.has(key)) answers.set(key, new Set());
    answers.get(key).add(label);
    return { data: key, label, x };
  });
  // 뒤에 다른 정답이 나올 수 있으므로 모든 표본을 확인한 뒤 집계한다.
  const conflicts = [...answers.values()].filter(labels => labels.size > 1).length;
  for (const record of records) {
    const key = record.data;
    record.conflict = answers.get(key).size > 1;
    record.excluded = record.conflict || trained.has(key) || seen.has(key);
    if (!record.excluded) samples.push(record);
    seen.add(key);
  }
  const enabled = [true, !!personal.count, !!shared?.count, !!(personal.count && shared?.count)];
  function* score(at) {
    if (cache.has(at)) return cache.get(at);
    const runs = ['기본', '개인', '공동', '개인 + 공동'].map((name, i) => ({
      name,
      enabled: enabled[i],
      ensemble: 0,
      a: 0,
      b: 0,
    }));
    for (const sample of samples) {
      const { x, label } = sample;
      sample.conditions ??= personal.conditions(x, shared);
      for (const [i, run] of runs.entries()) {
        if (!run.enabled) continue;
        const [result] = classify(x, sample.conditions[i], at);
        if (ensembleAnswer(result).label === label) run.ensemble++;
        for (const key of ['a', 'b']) if (topAnswer(result[key]).label === label) run[key]++;
      }
      yield;
    }
    cache.set(at, runs);
    return runs;
  }
  return { records, answers, conflicts, n: samples.length, score };
}
