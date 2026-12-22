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
    for (const key of keys) {
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push(i);
    }
    let changes = 0;
    for (let j = 1; j < frames.length; j++) {
      const prev = frames[j - 1],
        next = frames[j];
      if (prev.a.winner[i] !== next.a.winner[i] || prev.b.winner[i] !== next.b.winner[i]) changes++;
    }
    rows.push({ i, changes });
  }
  rows.sort((a, b) => b.changes - a.changes);
  return { ids: rows.map(r => r.i), pairs: [...pairs].sort((a, b) => b[1].length - a[1].length) };
}

function topAnswer(p) {
  return typeof p === 'number' ? { label: binaryLabel(p), score: Math.max(p, 1 - p) } : p;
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

function evaluateHandwriting(models, tests, at) {
  const { personal, shared, classify } = models;
  const trained = trainedImages(models);
  const runs = [
    ['기본', x => classify(x, null, at)],
    ['개인', personal.count && (x => personal.predict(x, null, at))],
    ['공동', shared?.count && (x => shared.predict(x, null, at))],
    ['개인 + 공동', personal.count && shared?.count && (x => personal.predict(x, shared, at))],
  ].map(([name, predict]) => ({ name, predict, a: 0, b: 0 }));
  const seen = new Set();
  for (const { data, label } of tests) {
    if (trained.has(data) || seen.has(data)) continue;
    seen.add(data);
    const x = personal.decode(data);
    for (const run of runs) {
      if (!run.predict) continue;
      const [result] = run.predict(x);
      for (const key of ['a', 'b']) if (topAnswer(result[key]).label === label) run[key]++;
    }
  }
  return { runs, n: seen.size, trained };
}
