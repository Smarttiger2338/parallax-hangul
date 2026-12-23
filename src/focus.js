// 학습 때와 같은 순서로 마지막 은닉층 160개와 2×2 평균 픽셀 144개를 연결한다.
function focusScores(image, hidden, [w, bias, v, output], guard) {
  const x = new Float64Array(304);
  for (let i = 0; i < hidden.length; i++) x[i] = hidden[i] / 4;
  for (let y = 0; y < 24; y += 2)
    for (let j = 0; j < 24; j += 2) {
      const k = 24 * y + j;
      x[160 + 6 * y + j / 2] = (image[k] + image[k + 1] + image[k + 24] + image[k + 25]) * 0.75;
    }
  const logits = blockLogits(
    [
      { w, bias, n: 48 },
      { w: v, bias: output, n: 6 },
    ],
    x,
  );
  const max = Math.max(...logits);
  const p = logits.map(z => Math.exp(z - max));
  const sum = p.reduce((a, b) => a + b);
  const margin = x.reduce((s, value, i) => s + value * guard[i], guard[x.length]);
  return { p: p.map(z => z / sum), margin };
}

function focusAnswer(label, { p, margin }) {
  const best = Math.max(...p);
  const index = p.indexOf(best);
  if (!index || best < focusModel.threshold) return label;
  const candidate = focusModel.letters[index - 1];
  if (label === '될' && candidate === '필' && margin < focusModel.switchMargin) return label;
  return candidate;
}

function compareFocus(atlas, image) {
  const scores = [];
  const [a, b] = ['a', 'b'].map((key, i) =>
    atlas.predict(atlas.checkpoints[35][key], image, null, (layer, hidden) => {
      if (layer === 1) scores.push(focusScores(image, hidden, focusModel.heads[i], focusModel.guards[i]));
    }),
  );
  scores.push({
    p: scores[0].p.map((v, i) => (v + scores[1].p[i]) / 2),
    margin: (scores[0].margin + scores[1].margin) / 2,
  });
  return [a, b, ensembleAnswer({ a, b })].map(({ label }, i) => [label, focusAnswer(label, scores[i])]);
}

function showFocus(atlas, image) {
  const get = id => document.getElementById(id);
  const input = get('focusInput');
  if (image) {
    const result = compareFocus(atlas, image);
    input.textContent = '내 글씨 · 기본 → 보강';
    result.forEach(([before, after], i) => {
      const row = document.createElement('div');
      row.textContent = ['A', 'B', '앙상블'][i] + '　' + before + ' → ' + after;
      input.append(row);
    });
  } else input.textContent = '입력판에 한 글자를 직접 쓴 뒤 다시 열면 내 글씨의 판정도 비교할 수 있어요.';

  const select = get('focusSet');
  function report() {
    const data = focusModel.report[select.value];
    const [n, a, a2, b, b2, e, e2] = data.focus;
    const [total, , , , , before, after] = data['될'];
    get('focusPair').textContent =
      '‘될’을 ‘필’로 바꾸기 전에 두 글자를 다시 구분합니다. ‘될’ ' +
      total +
      '장 중 앙상블 정답은 ' +
      before +
      ' → ' +
      after +
      '장입니다.';
    get('focusSummary').textContent =
      '다섯 글자 ' +
      n +
      '장 중　A ' +
      a +
      ' → ' +
      a2 +
      '　B ' +
      b +
      ' → ' +
      b2 +
      '　앙상블 ' +
      e +
      ' → ' +
      e2;
    const names = { focus: '다섯 글자', other: '나머지', all: '전체' };
    get('focusRows').replaceChildren(
      ...[...focusModel.letters, 'focus', 'other', 'all'].map(key => {
        const tr = document.createElement('tr');
        const [count, , , , , before, after] = data[key];
        for (const value of [names[key] || key, count, before, after]) {
          const cell = document.createElement(typeof value === 'string' ? 'th' : 'td');
          cell.textContent = value.toLocaleString('ko-KR');
          tr.append(cell);
        }
        return tr;
      }),
    );
  }
  select.onchange = report;
  report();
}
