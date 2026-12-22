// 범례 순서대로 둘 다 정답, A만 정답, B만 정답, 서로 다른 오답, 같은 오답.
function atlasOutcome({ a, b }, i, classCount) {
  const left = a.winner[i],
    right = b.winner[i],
    truth = i % classCount;
  if (left === right) return left === truth ? 0 : 4;
  if (left === truth) return 1;
  if (right === truth) return 2;
  return 3;
}

function validationFrame(test, ids, classCount) {
  const kinds = Uint8Array.from(ids, i => atlasOutcome(test, i, classCount));
  const radius = Float32Array.from(ids, i => {
    const mean = (test.a.target[i] + test.b.target[i]) / 2;
    // 점수가 1에 가까운 표본도 구분되도록 바깥쪽 간격을 넓힌다.
    return 0.24 + 0.87 * (1 - Math.pow(1 - mean, 0.28));
  });
  return { ...test, kinds, radius };
}

function summarizeFrame(frame, indices, classCount) {
  const diff = [],
    misses = [];
  let rightA = 0,
    rightB = 0;
  for (const i of indices) {
    const a = frame.a.winner[i],
      b = frame.b.winner[i],
      truth = i % classCount;
    if (a !== b) diff.push(i);
    if (frame.kinds[i] !== 0) misses.push(i);
    if (a === truth) rightA++;
    if (b === truth) rightB++;
  }
  return { ...frame, diff, misses, rightA, rightB };
}

function createAtlas(jamo, checkpoints) {
  const inputs = jamo.validation(),
    labels = jamo.labels,
    K = labels.length;
  const images = inputs.map(jamo.pixels);
  const ids = inputs.map((_, i) => i),
    classes = labels.map((_, i) => i);
  const categories = {
    '-1': { name: '자모 전체', letters: classes },
    '-2': { name: '자음 전체', letters: classes.slice(0, jamo.consonantCount) },
    '-3': { name: '모음 전체', letters: classes.slice(jamo.consonantCount) },
  };
  const name = i => labels[i % K] + ' · ' + String(1 + Math.floor(i / K)).padStart(2, '0');
  const frames = checkpoints.map(({ test }) => validationFrame(test, ids, K));

  // 자모 필터는 집계 범위만 바꾼다. 예측 후보는 항상 51개다.
  function subset(c) {
    if (!Number.isInteger(c) || c < -3 || c >= K) throw new RangeError('Unknown jamo filter');
    const { letters, name: title } = c < 0 ? categories[c] : { letters: [c], name: labels[c] };
    const slot = classes.map(k => letters.indexOf(k));
    const indices = ids.filter(i => slot[i % K] >= 0);
    const moments = frames.map(frame => summarizeFrame(frame, indices, K));
    return {
      c,
      indices,
      frames: moments,
      labels,
      name,
      images,
      letters,
      slot,
      title,
      K,
      split: jamo.consonantCount,
    };
  }

  function record(i) {
    const image = images[i];
    return { image, scores: jamo.classify(checkpoints, image) };
  }
  return { subset, record };
}
