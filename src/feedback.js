// 기본 모델은 고정하고 손글씨마다 출력 보정값만 학습한다.
function createFeedback(kind, labels, classify) {
  const block = kind === 'block',
    levels = block ? 9 : 25,
    dimension = block ? 576 : 400;
  const splits = block ? [0, 19, 40, 68] : [0, labels.length];
  const centers = [];

  function encode(image) {
    if (image.length !== dimension) throw Error('Invalid input size');
    return btoa(String.fromCharCode(...Uint8Array.from(image, v => Math.round(v * levels))));
  }

  function decode(data) {
    const bytes = atob(data);
    if (bytes.length !== dimension) throw Error('Invalid sample size');
    const x = Float64Array.from(bytes, c => c.charCodeAt(0) / levels);
    if (!x.some(v => v > 0) || x.some(v => v > 1)) throw Error('Invalid pixel range');
    return x;
  }

  function similarity(x, y) {
    // 가는 획과 굵은 획의 거리 기준을 맞추기 위해 잉크 양으로 나눈다.
    let distance = 0,
      mass = 0;
    for (let k = 0; k < x.length; k++) {
      distance += (x[k] - y[k]) ** 2;
      mass += x[k] ** 2 + y[k] ** 2;
    }
    return Math.exp((-8 * distance) / Math.max(mass, 1e-8));
  }

  function adjustment(x, scale = 1) {
    const basis = centers.map(c => scale * similarity(x, c.x));
    return slot => logits => {
      for (let i = 0; i < centers.length; i++) {
        const w = centers[i].weights[slot],
          activation = basis[i];
        for (let k = 0; k < w.length; k++) logits[k] += activation * w[k];
      }
    };
  }

  function learn({ data, label }) {
    const id = labels.indexOf(label);
    if (id < 0) throw Error('Invalid target');
    const targets = block ? [(id / 588) | 0, ((id / 28) | 0) % 21, id % 28] : [id];
    const x = decode(data),
      weights = [],
      previous = adjustment(x);
    classify(x, slot => logits => {
      previous(slot)(logits);
      const delta = (weights[slot] = new Float32Array(logits.length));
      for (let h = 0; h < targets.length; h++) {
        const start = splits[h],
          end = splits[h + 1],
          truth = start + targets[h];
        // 새 표본에서 자기 자신의 RBF 값은 1이다. 이전 표본의 가중치는 건드리지 않는다.
        const probs = new Float64Array(end - start);
        for (let step = 0; step < 20; step++) {
          let peak = -Infinity,
            sum = 0;
          for (let k = start; k < end; k++) peak = Math.max(peak, logits[k] + delta[k]);
          for (let k = start; k < end; k++) sum += probs[k - start] = Math.exp(logits[k] + delta[k] - peak);
          for (let k = start; k < end; k++)
            delta[k] += 1.6 * ((k === truth ? 1 : 0) - probs[k - start] / sum);
        }
      }
    });
    centers.push({ data, label, x, weights });
  }

  // 내 학습 기록과 픽셀이 일치하면 공동 학습의 영향은 0이다.
  function predict(x, shared, at) {
    if (!shared || !shared.count) return classify(x, centers.length ? adjustment(x) : undefined, at);
    if (!centers.length) return shared.predict(x, null, at);
    const personal = adjustment(x);
    const mix = 1 - centers.reduce((peak, c) => Math.max(peak, similarity(x, c.x)), 0);
    const common = shared.adjustment(x, mix);
    return classify(
      x,
      slot => logits => {
        common(slot)(logits);
        personal(slot)(logits);
      },
      at,
    );
  }

  // 저장 순서는 1회 A, 1회 B, …, 36회 A, 36회 B다.
  function exportModel() {
    return centers.map(({ data, label, weights }) => {
      const floats = new Float32Array(weights.length * splits.at(-1));
      weights.forEach((w, i) => floats.set(w, i * w.length));
      return { data, label, coeff: btoa(String.fromCharCode(...new Uint8Array(floats.buffer))) };
    });
  }

  function importModel(records) {
    const size = splits.at(-1);
    const next = records.map(({ data, label, coeff }) => {
      if (!labels.includes(label) || typeof coeff !== 'string' || coeff.length > 27000)
        throw Error('Invalid model');
      const bytes = Uint8Array.from(atob(coeff), c => c.charCodeAt(0));
      const f = new Float32Array(bytes.buffer);
      if (f.length !== 72 * size || !f.every(v => Math.abs(v) <= 33)) throw Error('Invalid coefficients');
      const weights = Array.from({ length: 72 }, (_, i) => f.subarray(i * size, (i + 1) * size));
      return { data, label, x: decode(data), weights };
    });
    centers.splice(0, centers.length, ...next);
  }

  function serialize() {
    return centers.map(({ data, label }) => ({ data, label }));
  }

  function restore(records) {
    const saved = centers.splice(0);
    try {
      for (const entry of records) learn(entry);
    } catch (e) {
      centers.splice(0, centers.length, ...saved);
      throw e;
    }
  }

  function teach(image, label) {
    const data = encode(image);
    const existing = centers.findIndex(c => c.data === data);
    if (existing < 0) learn({ data, label });
    else restore([...serialize().filter(r => r.data !== data), { data, label }]);
    return existing >= 0;
  }
  return {
    adjustment,
    exportModel,
    importModel,
    predict,
    teach,
    restore,
    serialize,
    encode,
    decode,
    get count() {
      return centers.length;
    },
  };
}

// 그림이 겹치면 이 브라우저에 저장된 정답을 유지한다.
function mergeLessons(json, kind, adapter, labels) {
  const file = JSON.parse(json);
  if (file?.format !== 'parallax-lessons-v1' || !Array.isArray(file.entries)) throw Error('format');
  if (file.kind !== kind) throw Error('mode');
  const entries = adapter.serialize(),
    known = new Set(entries.map(e => e.data));
  for (const entry of file.entries) {
    if (
      !entry ||
      typeof entry.data !== 'string' ||
      typeof entry.label !== 'string' ||
      !labels.includes(entry.label)
    )
      throw Error('data');
    const { data, label } = entry;
    adapter.decode(data);
    if (known.has(data)) continue;
    known.add(data);
    entries.push({ data, label });
  }
  return entries;
}
