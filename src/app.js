'use strict';
const $ = id => document.getElementById(id);
const formatCount = new Intl.NumberFormat('ko-KR').format;
const lessonCount = count => formatCount(count) + '개';

const lab = createLab();
const jamo = createJamo(rasterInk);
const blocks = createBlocks(jamo, rasterInk);
const scene = createScene($('space'), select, filterLetter, () => syncAddress(false, true));
const K = jamo.labels.length;

function route(hash, view) {
  const all = hash !== '#binary';
  const syllables = all && !['#vol', '#map', '#vowels', '#consonants', '#draw'].includes(hash);
  const write = view === 'draw' || hash === '#draw' || hash === '#write-block';
  const mode = write ? 'write' : view === 'map' || hash === '#map' ? 'map' : 'vol';
  const group = hash === '#vowels' ? -3 : hash === '#consonants' ? -2 : -1;
  return { all, syllables, mode, group };
}

function readAddress({ hash, search }) {
  const params = new URLSearchParams(search);
  function param(key, min, max, fallback) {
    if (!params.get(key)?.trim()) return fallback;
    const x = Number(params.get(key));
    return params.has(key) && Number.isInteger(x) && x >= min && x <= max ? x : fallback;
  }
  const target = route(hash, params.get('view'));
  const letters = target.all && !target.syllables;
  const max = letters ? K * 40 : target.syllables ? blocks.size : 1025;
  target.id = param('id', 0, max - 1, null);
  target.group = letters ? param('group', -3, K - 1, target.group) : -1;
  target.level = target.syllables ? param('level', 0, 2, 0) : 0;
  target.epoch = param('epoch', 1, 36, target.all ? 36 : 17) - 1;
  const order = params.get('order');
  const rate = Number(params.get('rate'));
  target.config = {
    mode: ['custom', 'same'].includes(order) ? order : 'base',
    rate: [0.025, 0.075, 0.15, 0.3].includes(rate) ? rate : 0.075,
    seed: param('seed', 0, 999999, 42),
  };
  return target;
}

const initial = readAddress(location);
let blockMode = initial.syllables;
let isMulticlass = initial.all;
const inAtlas = () => isMulticlass && !writing;
const visibleFrames = () => (isMulticlass ? view.frames : frames);

let epoch = initial.epoch;
let glyph = 0;
let view = null;
let record = null;
let frames = [];
let letterFrames = [];
let atlas = null;
let blockAtlas = null;
let blockView = null;
let positions = {};
let failedBlock = null;

// 모드를 오가도 마지막으로 보던 회차와 글자를 유지한다.
let binaryEpoch = isMulticlass ? 16 : epoch;
let letterEpoch = isMulticlass && !blockMode ? epoch : 35;
let blockEpoch = 35;
let binaryGlyph = initial.all ? 556 : (initial.id ?? 556);
const initialLetterId = initial.all && !initial.syllables ? (initial.id ?? -1) : -1;
let letterGlyph = null;
let blockGlyph = null;

let playing = null;
let speed = 1;
let flat = false;
let rotating = false;
let writing = false;
let tracking = false;
let paths = [];
let sampleName = '';
let ink = null;
let results = null;
let experimentTime;

let config = blockMode ? { mode: 'base', rate: 0.075, seed: 42 } : initial.config;
const groupNames = { '-1': 'all', '-2': 'consonants', '-3': 'vowels' };
let filterIndex = initial.group;

for (const [id, set] of [
  ['initial', blocks.L],
  ['medial', blocks.V],
]) {
  Array.from(set).forEach((c, k) => $(id).append(new Option(c, k)));
}

function setLookup(value) {
  $('lookup').setCustomValidity('');
  $('lookup').value = value;
}
function changeBlocks(l, v = -1, i = null) {
  stop();
  $('initial').value = l;
  $('medial').value = v;
  $('medial').disabled = l < 0;
  setLookup(i === null ? '' : blocks.labels[i]);
  view = blockView = blockAtlas.subset(l, v);
  const f = view.frames[epoch];
  glyph = blockGlyph = i ?? f.diff[0] ?? f.misses[0] ?? view.indices[0];
  scene.view(flat, view, null, flat);
  updateBars();
  draw();
  syncAddress(true);
}
$('initial').onchange = () => changeBlocks(+$('initial').value);
$('medial').onchange = () => changeBlocks(+$('initial').value, +$('medial').value);
$('clearBlock').onclick = () => changeBlocks(-1);

function blockInput(form, id, action) {
  const box = $(id);
  box.oninput = () => box.setCustomValidity('');
  $(form).onsubmit = ev => {
    ev.preventDefault();
    const i = blocks.index(box.value);
    if (i < 0) {
      box.setCustomValidity('가부터 힣까지 완성형 한 글자를 입력하세요.');
      box.reportValidity();
      return;
    }
    action(i);
  };
}
blockInput('findBlock', 'lookup', i => changeBlocks((i / 588) | 0, ((i / 28) | 0) % 21, i));

function exampleBlock(i) {
  $('blockExamples').close();
  showSample(blocks.outline(i), blocks.labels[i]);
}
blockInput('exampleForm', 'exampleText', exampleBlock);
for (const c of '가한글꽃달별봄닭값읽꿈왜쌀힣') {
  const b = document.createElement('button');
  b.className = 'border';
  b.textContent = c;
  b.onclick = () => exampleBlock(blocks.index(c));
  $('blockChoices').append(b);
}
for (const [title, first, last] of jamo.groups) {
  const group = document.createElement('optgroup');
  group.label = title;
  for (let n = first; n < last; n++) group.append(new Option(jamo.labels[n], n));
  $('letterFilter').append(group);
}
$('letterFilter').value = String(filterIndex);
$('letterFilter').onchange = () => filterLetter(+$('letterFilter').value);

function filterLetter(c) {
  if (blockMode) return view.level === 0 ? changeBlocks(c) : changeBlocks(view.initial, c);
  if (!atlas || !inAtlas() || c < -3 || c >= K) return;
  stop();
  filterIndex = c;
  $('letterFilter').value = String(c);
  view = atlas.subset(c);
  const f = view.frames[epoch];
  glyph = view.indices.includes(glyph) ? glyph : (f.diff[0] ?? f.misses[0] ?? view.indices[0]);
  letterGlyph = glyph;
  scene.view(flat, view, null, flat);
  updateBars();
  draw();
  syncAddress(true);
}

function updateBars() {
  if (!view || writing) return;
  const rows = visibleFrames(),
    max = Math.max(1, ...rows.map(f => f.diff.length));
  rows.forEach((f, j) => {
    const b = bars[j];
    b.style.setProperty('--height', (f.diff.length ? Math.max(4, (100 * f.diff.length) / max) : 1) + '%');
    b.title = j + 1 + '회 · 불일치 ' + formatCount(f.diff.length) + '개';
    b.setAttribute('aria-label', b.title);
  });
}

function choices() {
  const f = visibleFrames()[epoch];
  if (inAtlas() && f.diff.length < 2) return view.indices;
  // 유일한 불일치 글자로 한 번 이동한 뒤에는 더 갈 곳이 없다.
  if (!isMulticlass && f.diff.length === 1 && f.diff[0] === glyph) return [];
  return f.diff;
}

const different = (frame, i) => binaryLabel(frame.a[i]) !== binaryLabel(frame.b[i]);
const historyButtons = [],
  bars = [];
for (let j = 0; j < 36; j++) {
  for (const [id, items] of [
    ['history', historyButtons],
    ['bars', bars],
  ]) {
    const button = document.createElement('button');
    button.onclick = () => select(j, glyph);
    $(id).append(button);
    items.push(button);
  }
}
const answers = ['A', 'B'].map(createAnswerPanel);

function createAnswerPanel(name) {
  const box = document.createElement('div');
  box.className = 'model';
  box.innerHTML =
    '<div class="row"><b>모델 ' +
    name +
    '</b><strong></strong><em></em></div><div class="track"><div></div></div>';
  const runners = document.createElement('div');
  runners.className = 'runners';
  box.append(runners);
  $('models').append(box);
  const confidence = box.querySelector('strong');
  const prediction = box.querySelector('em');
  const bar = box.querySelector('.track div');
  return score => {
    runners.hidden = !isMulticlass || !score;
    if (isMulticlass && score) {
      confidence.textContent = scoreText(score.score);
      prediction.textContent = score.label;
      bar.style.width = pct(score.score);
      box.title = score.ranked
        .slice(0, 3)
        .map(r => r.label + ' ' + scoreText(r.score))
        .join(' · ');
      runners.replaceChildren(
        ...score.ranked.slice(1, 3).map((r, i) => {
          const row = document.createElement('span'),
            letter = document.createElement('i');
          letter.textContent = r.label;
          row.append(i + 2 + '위 ', letter, scoreText(r.score));
          return row;
        }),
      );
      return;
    }
    if (score == null) {
      confidence.textContent = '—';
      prediction.textContent = '';
      bar.style.width = '0';
      box.removeAttribute('title');
      return;
    }
    const round = score >= 0.5,
      certainty = round ? score : 1 - score;
    confidence.textContent = scoreText(certainty);
    prediction.textContent = round ? 'ㅇ' : 'ㅁ';
    bar.style.width = pct(certainty);
    box.title = 'ㅇ 점수 ' + (score * 100).toFixed(4) + '%';
  };
}

function inkTitle() {
  return sampleName ? '예시 글자 ‘' + sampleName + '’' : '내 손글씨';
}

function showGlyph(i) {
  const ctx = $('glyph').getContext('2d'),
    pixels = writing ? ink : inAtlas() ? record.image : lab.probe(i);
  ctx.clearRect(0, 0, 400, 400);
  ctx.fillStyle = '#edf6ff';
  const side = blockMode ? 24 : 20;
  $('glyph').setAttribute('aria-label', side + '×' + side + ' 입력 글자');
  const edge = v => Math.round((v * 400) / side);
  if (pixels)
    for (let k = 0; k < pixels.length; k++) {
      const x = k % side,
        y = (k / side) | 0;
      ctx.globalAlpha = pixels[k];
      ctx.fillRect(edge(x), edge(y), edge(x + 1) - edge(x), edge(y + 1) - edge(y));
    }
  ctx.globalAlpha = 1;
  if (writing) {
    $('sampleTitle').textContent = inkTitle();
    $('id').textContent = side + ' × ' + side + ' px';
    let detail = '';
    if (ink)
      detail = coach.count ? '내 학습 기록 ' + lessonCount(coach.count) + ' 적용' : '크기·위치 자동 보정';
    $('roundness').textContent = detail;
    $('width').textContent = epoch + 1 + '회차';
    return;
  }
  if (inAtlas()) {
    const f = view.frames[epoch],
      k = f.kinds[i];
    $('sampleTitle').textContent = blockMode
      ? '기준 글자  ' + blocks.labels[i]
      : (i % K >= jamo.consonantCount ? '기준 모음  ' : '기준 자음  ') + jamo.labels[i % K];
    $('id').textContent = blockMode
      ? blocks
          .parts(i)
          .filter(c => c !== '·')
          .join(' + ')
      : '표본 ' + (1 + Math.floor(i / K)) + ' / 40';
    $('roundness').textContent = ['둘 다 정답', 'A만 정답', 'B만 정답', '서로 다른 오답', '같은 오답'][k];
    $('width').textContent = epoch + 1 + '회차';
    return;
  }
  $('id').textContent = '#' + String(i + 1).padStart(4, '0');
  $('roundness').textContent = '둥글기 ' + Number(((i % 41) * 2.5).toFixed(1)) + '%';
  $('width').textContent = '폭 ' + (8.8 + (6.8 * Math.floor(i / 41)) / 24).toFixed(1) + ' px';
}

function updateCurves() {
  for (const key of ['a', 'b']) {
    const path =
      results
        ?.map(
          (r, j) =>
            (j ? 'L' : 'M') + (1000 * j) / 35 + ',' + (100 - 100 * (isMulticlass ? r[key].score : r[key])),
        )
        .join(' ') || '';
    $('curve' + key.toUpperCase()).setAttribute('d', path);
  }
}
const tasks = {
  block: {
    name: '완성형',
    model: blockModelId,
    pixels: blocks.pixels,
    example: '예) 한',
    error: '가부터 힣까지 한 글자를 입력하세요.',
    labels: blocks.labels,
    inspect: (at, key, x, visit) => blockAtlas.predict(blockAtlas.checkpoints[at][key], x, null, visit),
    weights: () => blockAtlas.checkpoints.map(({ a, b }) => [a.layers, b.layers]),
    classify: (x, adjust, at) => blockAtlas.classify(x, adjust, at),
  },
  jamo: {
    name: '자모',
    pixels: strokes => rasterInk(strokes, 0.79),
    example: '예) ㅏ',
    error: '자음이나 모음 한 글자를 입력하세요.',
    labels: jamo.labels,
    inspect: (at, key, x, visit) => jamo.inspect(letterFrames[at][key], x, visit),
    weights: () => letterFrames.map(({ a, b }) => ({ a, b })),
    classify: (x, adjust, at) => jamo.classify(letterFrames, x, adjust, at),
  },
  binary: {
    name: 'ㅁ · ㅇ 실험',
    pixels: strokes => rasterInk(strokes),
    example: 'ㅁ / ㅇ',
    error: 'ㅁ 또는 ㅇ을 입력하세요.',
    labels: ['ㅁ', 'ㅇ'],
    inspect: (at, key, x, visit) => lab.inspect(frames[at].weights[key === 'a' ? 0 : 1], x, visit),
    weights: () => frames.map(({ weights }) => ({ weights })),
    classify: (x, adjust, at) => lab.classify(frames, x, adjust, at),
  },
};
const coach = createCoach({
  tasks,
  custom: () => config.mode !== 'base' || config.rate !== 0.075,
  redraw: () => setView(tracking ? 'trace' : 'write'),
  format: scoreText,
});

function taskKind() {
  if (blockMode) return 'block';
  return isMulticlass ? 'jamo' : 'binary';
}

function rasterize() {
  ink = tasks[taskKind()].pixels(paths);
}

function refreshInk() {
  experimentTime = new Date().toISOString();
  coach.visible(writing);
  results = writing && view ? coach.classify(taskKind(), ink, sampleName, paths) : null;
  $('shortStroke').hidden = !paths.length || !!ink;
  $('traceOpen').disabled = !results;
  $('trace').disabled = coach.restoring || coach.restoreFailed;
  $('trace').textContent = sampleName ? '예시 3D' : '손글씨 3D';
  $('trace').hidden = !ink || (writing && !tracking);
  $('vol').textContent = $('trace').hidden ? '3D 궤적' : '검증 3D';
  $('vol').title = writing && !tracking && results ? '이 글자의 3D 궤적 보기' : '검증 글자의 3D 궤적 보기';
  updateCurves();
}
const showSample = createPad(
  $('ink'),
  (strokes, name, restoring) => {
    const changedExample = sampleName !== (name || '');
    coach.clearReport();
    paths = strokes;
    sampleName = name || '';
    if (restoring) return;
    rasterize();
    refreshInk();
    if (writing && changedExample) syncAddress(false, true);
    if (writing) draw();
    return !!ink;
  },
  stop,
  strokes => coach.draftAnswer(strokes, taskKind()),
);
for (const [name, first, last] of jamo.groups) {
  const title = document.createElement('h3'),
    items = document.createElement('div');
  title.textContent = name + ' · ' + (last - first) + '종';
  items.className = 'letters';
  for (let i = first; i < last; i++) {
    const b = document.createElement('button');
    b.textContent = jamo.labels[i];
    b.className = 'border';
    b.onclick = () => {
      $('examples').close();
      showSample(jamo.outline(i), jamo.labels[i]);
    };
    items.append(b);
  }
  $('groups').append(title, items);
}
$('pick').onclick = () => {
  if (!blockMode) return dialog('examples');
  $('exampleText').value = blocks.labels[blockGlyph];
  $('exampleText').setCustomValidity('');
  dialog('blockExamples');
  $('exampleText').select();
};
$('scores').onclick = ev => {
  const rect = $('scores').getBoundingClientRect();
  select(Math.max(0, Math.min(35, Math.round((35 * (ev.clientX - rect.left)) / rect.width))), glyph);
};

function selectedScores() {
  if (writing) return results;
  if (inAtlas()) return record.scores;
  return frames.map(r => ({ a: r.a[glyph], b: r.b[glyph], diff: different(r, glyph) }));
}

function predictionStatus(row) {
  if (!row) return '입력 대기';
  return row.diff ? '불일치' : '일치';
}

function quickAnswer(p) {
  if (p == null) return '—';
  if (isMulticlass) return p.label + '  ' + scoreText(p.score);
  return binaryLabel(p) + '  ' + scoreText(Math.max(p, 1 - p));
}

function historyColor(row) {
  if (!row?.diff) return '#354153';
  if (isMulticlass) return '#da9cef';
  return row.a < 0.5 ? 'var(--a)' : 'var(--b)';
}

function updatePredictionNote() {
  const note = writing && coach.predictionNote;
  $('predictionNote').hidden = !note;
  $('predictionNote').textContent = note || '';
}
window.addEventListener('communitysync', updatePredictionNote);

function updateChoiceSelection() {
  const value = $('truth').value.trim().normalize('NFC');
  for (const button of $('answerChoices').children)
    button.setAttribute('aria-pressed', String(button.textContent === value));
}

function showSuggestions(current, combined) {
  const panel = $('suggestions');
  panel.hidden = !writing || !!sampleName || !current || $('truth').disabled;
  if (panel.hidden) return;
  const hint = $('answerHint');
  hint.dataset.diff = String(current.diff);
  hint.textContent = current.diff ? 'A와 B가 달라요. 정답을 확인하세요.' : '후보를 눌러 정답 입력';
  const labels = new Set([combined.label]);
  if (isMulticlass) {
    for (let rank = 0; rank < 3; rank++) {
      for (const score of [current.a, current.b]) {
        if (score.ranked[rank]) labels.add(score.ranked[rank].label);
      }
    }
  } else {
    for (const label of tasks.binary.labels) labels.add(label);
  }
  const choices = $('answerChoices');
  const key = [...labels].join('');
  if (choices.dataset.labels !== key) {
    choices.dataset.labels = key;
    choices.replaceChildren(
      ...Array.from(labels, label => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-label', label + ' 정답 입력');
        // 회차가 바뀌면 후보 버튼이 교체되므로 클릭이 끝나기 전에 재생을 멈춘다.
        button.onpointerdown = button.onfocus = stop;
        button.onclick = () => {
          if ($('truth').disabled || panel.hidden) return;
          stop();
          $('truth').value = label;
          $('truth').dispatchEvent(new Event('input', { bubbles: true }));
        };
        return button;
      }),
    );
  }
  updateChoiceSelection();
}
document.addEventListener('input', event => {
  if (event.target === $('truth') && !$('suggestions').hidden) updateChoiceSelection();
});

function draw() {
  if (!view) return;
  const rows = visibleFrames(),
    f = rows[epoch],
    n = inAtlas() ? view.indices.length : 1025,
    total = formatCount(n);
  if (inAtlas()) {
    if (!record || record.index !== glyph)
      record = { index: glyph, ...(blockMode ? blockAtlas : atlas).record(glyph) };
    for (const key of ['A', 'B']) {
      const correct = formatCount(f['right' + key]);
      $('count' + key).textContent = key + ' 정답  ' + correct + ' / ' + total;
    }
  }
  $('percent').textContent = ((100 * f.diff.length) / n).toFixed(1);
  $('amount').textContent = total + '개 중 ' + formatCount(f.diff.length) + '개';
  if (tracking) $('traceEpoch').textContent = epoch + 1 + '회차 / 36회';
  $('current').textContent = epoch + 1;
  $('scrub').value = epoch + 1;
  const hasInput = !writing || !!results;
  const scores = selectedScores();
  const current = scores?.[epoch];
  if (writing) {
    coach.report(epoch);
    for (const key of ['A', 'B']) {
      const p = current?.[key.toLowerCase()];
      $('quick' + key).textContent = key + '  ' + quickAnswer(p);
    }
  }
  updatePredictionNote();
  $('status').dataset.diff = !!current?.diff;
  $('status').textContent = coach.restoreFailed
    ? '복원 실패'
    : coach.restoring
      ? '기록 복원 중'
      : predictionStatus(current);
  $('historyCount').textContent = (scores ? scores.filter(x => x.diff).length : '—') + ' / 36회';
  const list = choices();
  for (const [id, dir] of [
    ['forward', '다음'],
    ['back', '이전'],
  ]) {
    const b = $(id);
    b.disabled = !list.length;
    b.title = dir + (inAtlas() && list === view.indices ? ' 검증 글자' : ' 불일치 글자');
    b.setAttribute('aria-label', b.title);
  }
  const combined = current && ensembleAnswer(current);
  showSuggestions(current, combined);
  $('openFocus').hidden = !writing || !blockMode;
  const prediction = combined ? combined.label + '  ' + scoreText(combined.score) : '—';
  $('ensembleAnswer').textContent = '앙상블　' + prediction;
  $('quickEnsemble').textContent = '합산 ' + prediction;
  answers[0](current?.a);
  answers[1](current?.b);
  rows.forEach((frame, j) => {
    const b = historyButtons[j],
      r = scores?.[j];
    b.disabled = !hasInput;
    b.style.setProperty('--color', historyColor(r));
    b.title = j + 1 + '회 · ' + predictionStatus(r);
    if (r && isMulticlass) b.title += ' · A ' + r.a.label + ' / B ' + r.b.label;
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('active', epoch === j);
    bars[j].classList.toggle('active', epoch === j);
  });
  $('cursor').setAttribute('d', 'M' + (1000 * epoch) / 35 + ' 0v100');
  if (writing) $('peak').textContent = isMulticlass ? 'A 실선 · B 점선' : 'A 실선 · B 점선 · 기준 50%';
  else $('peak').textContent = '최대 ' + formatCount(Math.max(...rows.map(r => r.diff.length))) + '개';
  $('export').disabled = !hasInput || coach.restoreFailed;
  $('export').title = coach.restoreFailed ? '내 학습 기록에서 복원 후 저장하세요.' : '내보내기';
  if ($('save').open) updateSaveButtons();
  $('openAnalysis').disabled = coach.restoring;
  $('share').disabled = false;
  showGlyph(glyph);
  if (!writing || tracking) scene.select(epoch, glyph);
}

function select(j, i) {
  stop();
  epoch = j;
  glyph = i;
  if (blockMode) {
    blockGlyph = i;
    if (view.level === 2) setLookup(blocks.labels[i]);
  } else if (inAtlas()) letterGlyph = i;
  else if (!isMulticlass) binaryGlyph = i;
  draw();
  syncAddress();
}

function changeGlyph(dir) {
  const list = choices();
  if (!list.length) return;
  const i =
    dir > 0
      ? (list.find(v => v > glyph) ?? list[0])
      : ([...list].reverse().find(v => v < glyph) ?? list.at(-1));
  select(epoch, i);
}
$('back').onclick = () => changeGlyph(-1);
$('forward').onclick = () => changeGlyph(1);

function stop() {
  clearInterval(playing);
  playing = null;
  $('play').querySelector('use').setAttribute('href', '#playIcon');
  $('play').setAttribute('aria-label', '학습 회차 재생');
}

function play() {
  if (!view) return;
  if (epoch === 35) {
    epoch = 0;
    draw();
    syncAddress();
  }
  $('play').querySelector('use').setAttribute('href', '#pauseIcon');
  $('play').setAttribute('aria-label', '일시 정지');
  playing = setInterval(() => {
    epoch++;
    draw();
    syncAddress();
    if (epoch === 35) stop();
  }, 700 / speed);
}
$('play').onclick = () => (playing ? stop() : play());
$('speed').onclick = () => {
  const speeds = [1, 2, 4, 0.5];
  speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
  $('speed').textContent = speed + '×';
  if (playing) {
    stop();
    play();
  }
};
$('scrub').oninput = () => select(+$('scrub').value - 1, glyph);

function currentView() {
  if (tracking) return 'trace';
  if (writing) return 'write';
  return flat ? 'map' : 'vol';
}

function updateSceneLabels(title) {
  const space = $('space');
  const hint = $('hint');
  if (tracking && !results) {
    space.setAttribute('aria-label', coach.restoreFailed ? '학습 기록 복원 실패' : '학습 기록 복원 중');
    hint.textContent = coach.restoreFailed
      ? '내 학습 기록에서 다시 시도하세요.'
      : '복원이 끝나면 3D 궤적을 다시 그립니다.';
  } else if (tracking) {
    space.setAttribute('aria-label', title + ' 입체 획과 두 모델의 회차별 1위 예측 점수');
    hint.textContent = '드래그로 회전 · 스크롤로 확대 · 점으로 회차 선택';
  } else if (blockMode) {
    space.setAttribute(
      'aria-label',
      flat ? '완성형 한글의 초성, 중성, 받침별 판정' : '완성형 한글의 학습 회차별 3D 궤적',
    );
    hint.textContent = flat
      ? '검증 글자 선택 · 초성과 중성으로 좁혀 보기'
      : '드래그로 회전 · 둘레의 글자 또는 점 선택';
  } else if (inAtlas()) {
    space.setAttribute(
      'aria-label',
      flat
        ? '자모별 검증 그림과 두 모델의 판정'
        : '원 둘레는 자모, 높이는 학습 회차, 반지름은 두 모델의 기준 자모 평균 점수',
    );
    hint.textContent = flat ? '점 선택 · 자모별 판정 확인' : '드래그로 회전 · 자모 선택 · 점 선택';
  } else {
    space.setAttribute('aria-label', 'ㅁ · ㅇ 실험의 두 모델 판정 비교');
    hint.textContent = flat ? '점 선택 · 해당 글자의 판정 확인' : '드래그로 회전 · 스크롤로 확대 · 점 선택';
  }
}

const prompts = {
  block: ['한 글자를 쓰세요', '가부터 힣까지 · 11,172자'],
  jamo: ['자음이나 모음 하나를 쓰세요', '자음 30종 · 모음 21종'],
  binary: ['ㅁ 또는 ㅇ을 쓰세요', '모델 A와 B의 ㅇ 점수 비교'],
};

function updateChartLabels() {
  const scoreTitle = isMulticlass ? '회차별 1위 글자 점수' : '회차별 ㅇ 점수';
  $('scores').setAttribute('aria-label', scoreTitle + ', A 실선과 B 점선');
  $('chartTitle').textContent = writing ? scoreTitle : '회차별 불일치 수';
  $('sampleTitle').textContent = writing ? inkTitle() : '선택한 글자';
  $('bars').hidden = writing;
  $('scores').toggleAttribute('hidden', !writing);
}

function setView(mode) {
  stop();
  rasterize();
  if (mode === 'trace' && !ink) mode = 'write';
  tracking = mode === 'trace';
  flat = mode === 'map';
  writing = mode === 'write' || tracking;
  document.querySelector('main').classList.toggle('tracking', tracking);
  $('traceIntro').hidden = !tracking;
  document.querySelector('main').classList.toggle('blocks', blockMode);
  document.querySelector('main').classList.toggle('multiclass', isMulticlass);
  $('recognizer').hidden = false;
  if (blockMode) glyph = blockGlyph;
  else glyph = isMulticlass ? (letterGlyph ?? 0) : binaryGlyph;
  document.querySelector('main').classList.toggle('atlas', inAtlas());
  $('letterControls').hidden = blockMode || !inAtlas();
  $('blockControls').hidden = !blockMode || writing;
  $('correctCounts').hidden = $('atlasLegend').hidden = !inAtlas();
  $('syllables').setAttribute('aria-pressed', blockMode);
  $('allLetters').setAttribute('aria-pressed', isMulticlass && !blockMode);
  $('pick').textContent = blockMode ? '완성형 예시' : '자모 예시';
  $('modeText').textContent = blockMode ? '초성 · 중성 · 받침  /  혼합 학습 36회' : modeLabel();
  $('settings').title = blockMode ? '완성형은 저장된 모델을 사용합니다' : '실험 설정';
  $('settings').disabled = blockMode;
  $('twoLetters').setAttribute('aria-pressed', !isMulticlass);
  $('pick').hidden = !isMulticlass;
  const [prompt, detail] = prompts[taskKind()];
  $('prompt').querySelector('b').textContent = prompt;
  $('prompt').querySelector('span').textContent = detail;
  refreshInk();
  document.querySelector('main').classList.toggle('drawing', writing && !tracking);
  $('studio').hidden = !writing || tracking;
  for (const v of ['map', 'vol', 'write', 'trace']) $(v).setAttribute('aria-pressed', mode === v);
  document.querySelector('.tools').hidden = flat || (writing && (!tracking || !results));
  $('mapTools').hidden = !flat;
  document.querySelector('main').classList.toggle('flat', flat);
  const title = inkTitle();
  $('traceTitle').textContent = title;
  if (tracking && !results) scene.waitForTrace(coach.restoreFailed);
  else scene.view(flat, inAtlas() ? view : null, tracking ? inkTrace(paths, results, title) : null);
  scene.spin(rotating && (!writing || (tracking && !!results)));
  updateSceneLabels(title);
  if (flat && scene.mapState().scale > 1) $('hint').textContent = '드래그 또는 방향키로 이동 · 점 선택';
  updateChartLabels();
  updateBars();
  draw();
}

function modeLabel() {
  let order = '다른 학습 순서';
  if (config.mode === 'same') order = '같은 학습 순서';
  if (config.mode === 'custom') order = 'B 시드 ' + config.seed;
  return order + ' · 학습률 ' + config.rate;
}

function busy(message) {
  document.querySelector('main').inert = true;
  $('openAnalysis').disabled = $('settings').disabled = $('share').disabled = $('export').disabled = true;
  $('loadingMessage').textContent = message;
  $('loading').hidden = false;
}

let blockDownload;
$('skipBlocks').onclick = () => blockDownload?.abort('jamo');

async function prepareBlocks() {
  if (blockAtlas) return true;
  busy('완성형 11,172자 · 모델 불러오는 중');
  const controller = new AbortController();
  blockDownload = controller;
  const { signal } = controller;
  const progress = $('modelProgress');
  progress.removeAttribute('value');
  $('modelBytes').textContent = '';
  $('slowDownload').hidden = true;
  $('blockLoading').hidden = false;
  const slow = setTimeout(() => ($('slowDownload').hidden = false), 8000);
  const timeout = setTimeout(() => controller.abort('timeout'), 120000);
  try {
    const weights = await loadCheckpoints(signal, (received, total) => {
      const percent = total ? Math.min(100, Math.floor((100 * received) / total)) : null;
      if (total) progress.value = percent;
      const amount = (received / 1e6).toFixed(2) + ' MB';
      $('modelBytes').textContent = total ? percent + '% · ' + amount : amount;
    });
    signal.throwIfAborted();
    blockAtlas = createBlockAtlas(blocks, weights);
    blockView = blockAtlas.subset();
    blockGlyph = blockView.frames[35].diff[0] ?? blocks.index('한');
    $('medial').disabled = true;
    $('loading').hidden = true;
    document.querySelector('main').inert = false;
    return true;
  } catch (error) {
    if (signal.reason === 'jamo') return 'jamo';
    if (signal.reason === 'navigate') return false;
    $('errorText').textContent =
      signal.reason === 'timeout'
        ? '다운로드 시간이 초과됐습니다. 다시 시도하거나 자모 모드로 시작하세요.'
        : error.message === 'decompression'
          ? '최신 브라우저에서 열거나 자모 모드로 시작하세요.'
          : '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    $('loadError').showModal();
    return false;
  } finally {
    clearTimeout(slow);
    clearTimeout(timeout);
    blockDownload = null;
    $('blockLoading').hidden = true;
  }
}

async function switchTask(all, syllables = false, mode = currentView(), target = null) {
  if (!target && view && isMulticlass === all && blockMode === syllables) {
    $('loading').hidden = true;
    document.querySelector('main').inert = false;
    return setView(mode);
  }
  if (target?.positions) positions = { ...target.positions };
  // 완성형 링크에는 학습 설정이 없지만 같은 탭의 방문 기록에는 공통 설정이 있다.
  if (target?.config && (!syllables || target.positions)) {
    if (trainingKey(target.config) !== trainingKey(config)) coach.invalidate();
    config = target.config;
  }
  if (syllables && !blockAtlas) {
    stop();
    failedBlock = { mode, target };
    const result = await prepareBlocks();
    if (!result) return;
    failedBlock = null;
    if (result === 'jamo') return switchTask(true, false, mode === 'trace' ? 'write' : mode);
  }
  stop();
  if (blockMode) blockEpoch = epoch;
  else if (isMulticlass) letterEpoch = epoch;
  else binaryEpoch = epoch;
  const kind = syllables ? 'block' : all ? 'jamo' : 'binary';
  const position = target ?? positions[kind];
  const nextExample = target?.example || '';
  if (target || all !== isMulticlass || syllables !== blockMode) {
    if (sampleName) showSample(null, '', true);
    if (all && nextExample) {
      const id = syllables ? blocks.index(nextExample) : jamo.labels.indexOf(nextExample);
      if (id >= 0) showSample((syllables ? blocks : jamo).outline(id), nextExample, true);
    }
  }
  blockMode = syllables;
  isMulticlass = all;
  record = null;
  if (position) {
    if (blockMode) {
      blockEpoch = position.epoch;
      if (position.id != null || position.level || blockView?.level) restoreBlockSelection(position);
    } else if (isMulticlass) {
      letterEpoch = position.epoch;
      filterIndex = position.group;
      $('letterFilter').value = String(filterIndex);
      letterGlyph = position.id;
    } else {
      binaryEpoch = position.epoch;
      binaryGlyph = position.id ?? 556;
    }
  }
  if (blockMode) epoch = blockEpoch;
  else epoch = isMulticlass ? letterEpoch : binaryEpoch;
  if (blockMode) {
    view = blockView;
    setView(mode);
  } else await train(mode, position ? -1 : initialLetterId);
  restoreSection(position);
}

function mapSelection() {
  return [glyph, blockMode ? view.level : isMulticlass ? filterIndex : 0].join('/');
}
function restoreSection(position) {
  if (!flat || !position?.map) return;
  const changed = position.mapSelection != null && position.mapSelection !== mapSelection();
  scene.restoreMap(position.map, changed);
}

// 모드와 필터 변경은 방문 기록에 남기고, 연속으로 움직이는 회차와 표본은 현재 항목만 갱신한다.
let lastAddress = location.href;
function syncAddress(push = false, keepURL = false) {
  if (!view || $('loadError').open) return;
  const last = positions[taskKind()];
  const position = {
    epoch,
    id: glyph,
    group: filterIndex,
    level: blockMode ? view.level : 0,
    map: flat ? scene.mapState() : (last?.map ?? null),
    mapSelection: flat ? mapSelection() : last?.mapSelection,
  };
  positions[taskKind()] = position;
  if (location.protocol === 'file:') return;
  const previous = history.state?.parallax;
  const url = keepURL ? location.href : experimentURL();
  const target = {
    ...position,
    all: isMulticlass,
    syllables: blockMode,
    mode: currentView(),
    example: sampleName,
    config,
    positions,
  };
  const state = { parallax: target, url };
  if (keepURL && history.state?.returnToMain) state.returnToMain = true;
  if (keepURL && history.state?.parentCorpus) state.parentCorpus = history.state.parentCorpus;
  const changed =
    !previous ||
    ['all', 'syllables', 'mode', 'epoch', 'id', 'group', 'level', 'example'].some(
      k => previous[k] !== target[k],
    ) ||
    (!blockMode && (!previous.config || trainingKey(previous.config) !== trainingKey(config)));
  if (push && changed) history.pushState(state, '', url);
  else history.replaceState(state, '', url);
  lastAddress = location.href;
}

// 회차를 움직이거나 검색할 때마다 뒤로 가기 항목이 늘어나지 않게 한다.
function studyAddress(study, round) {
  const url = new URL(location.href);
  url.hash = writing ? 'write-block' : 'syllables';
  url.search = new URLSearchParams({ study, epoch: round + 1 });
  if (blockMode && !writing) {
    url.searchParams.set('id', glyph);
    if (view.level) url.searchParams.set('level', view.level);
    if (flat) url.searchParams.set('view', 'map');
  }
  if ($('seriGroup').selectedIndex > 0) url.searchParams.set('scope', $('seriGroup').value);
  if ($('corpusMetric').selectedIndex > 0) url.searchParams.set('curve', $('corpusMetric').value);
  return url;
}
function syncErrorAddress(url) {
  if (location.protocol === 'file:' || location.href === url || lastAddress !== location.href) return;
  const state = { ...history.state, url };
  const before = new URLSearchParams(location.search);
  const after = new URL(url).searchParams;
  const fromMain = !before.has('study') && !before.has('compare');
  if (fromMain) state.returnToMain = true;
  const drillDown =
    !state.returnToMain && before.get('study') === 'corpus' && after.get('study') === 'errors';
  if (drillDown) state.parentCorpus = location.href;
  if (state.parentCorpus && after.get('study') === 'corpus') {
    const parent = new URL(state.parentCorpus);
    const sameQuery = [
      'epoch',
      'id',
      'scope',
      'curve',
      'view',
      'level',
      'sample',
      'width',
      'slant',
      'dx',
      'dy',
      'input',
    ].every(
      key => (parent.searchParams.get(key) ?? (key === 'id' ? String(glyph) : null)) === after.get(key),
    );
    if (sameQuery) {
      history.back();
      return;
    }
    delete state.parentCorpus;
  }
  if (fromMain || drillDown) history.pushState(state, '', url);
  else history.replaceState(state, '', url);
  lastAddress = location.href;
}

function chooseTask(all, syllables = false) {
  if (view && all === isMulticlass && syllables === blockMode) return;
  const url = location.href;
  navigation = switchTask(all, syllables).then(() => {
    if (location.href === url) syncAddress(true);
  });
}
function chooseView(mode) {
  if (mode === currentView()) return;
  const entering = mode === 'map' && !flat;
  setView(mode);
  if (entering) restoreSection(positions[taskKind()]);
  syncAddress(true);
}
$('syllables').onclick = () => chooseTask(true, true);
$('allLetters').onclick = () => chooseTask(true);
$('twoLetters').onclick = () => chooseTask(false);
for (const id of ['map', 'write', 'trace']) $(id).onclick = () => chooseView(id);
$('vol').onclick = () => chooseView(writing && !tracking && results ? 'trace' : 'vol');
$('traceOpen').onclick = () => chooseView('trace');

$('mapIn').onclick = () => scene.scaleMap(1.5);
$('mapOut').onclick = () => scene.scaleMap(1 / 1.5);
$('mapReset').onclick = () => scene.scaleMap(0);

function setRotation(value) {
  rotating = value;
  scene.spin(value);
  $('spin').setAttribute('aria-pressed', value);
}
$('spin').onclick = () => setRotation(!rotating);
$('resetView').onclick = () => {
  setRotation(false);
  scene.reset();
};
document.addEventListener('keydown', ev => {
  if (
    document.querySelector('dialog[open]') ||
    document.querySelector('main').inert ||
    ev.defaultPrevented ||
    ev.isComposing ||
    ev.target.matches('input,select,textarea') ||
    ev.target.isContentEditable ||
    !view
  )
    return;
  if (
    writing &&
    !tracking &&
    !ev.shiftKey &&
    !ev.altKey &&
    (ev.ctrlKey || ev.metaKey) &&
    ev.key.toLowerCase() === 'z'
  ) {
    ev.preventDefault();
    $('undo').click();
    return;
  }
  if (ev.target.matches('button')) return;
  if (ev.key === 'ArrowLeft') select(Math.max(0, epoch - 1), glyph);
  if (ev.key === 'ArrowRight') select(Math.min(35, epoch + 1), glyph);
  if (ev.key === ' ') {
    ev.preventDefault();
    $('play').click();
  }
});

function dialog(id) {
  stop();
  $(id).showModal();
}
document.querySelectorAll('.dismiss').forEach(b => (b.onclick = () => b.closest('dialog').close()));
$('about').onclick = () => dialog('info');
function loadFocusScript(id, ready) {
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(false), 30000);
    function finish(ok) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      if (ok) resolve();
      else reject(Error(id));
    }
    script.onload = () => finish(ready());
    script.onerror = () => finish(false);
    script.src = $(id).dataset.src;
    document.head.append(script);
  });
}

let loadingFocus = false;
async function openFocus() {
  if (!$('focusDialog').open) dialog('focusDialog');
  if (loadingFocus) return;
  loadingFocus = true;
  const status = $('focusStatus');
  $('focusContent').hidden = $('retryFocus').hidden = true;
  status.hidden = false;
  status.textContent = '보강 모델을 불러오는 중입니다.';
  try {
    await loadFocusScript('focusSource', () => typeof showFocus === 'function');
    await loadFocusScript(
      'focusWeights',
      () =>
        typeof focusModel !== 'undefined' &&
        focusModel?.heads?.length === 2 &&
        focusModel.guards?.length === 2,
    );
    if (!$('focusDialog').open) return;
    showFocus(blockAtlas, results && !sampleName ? ink : null);
    status.hidden = true;
    $('focusContent').hidden = false;
  } catch {
    status.textContent = '보강 비교를 불러오지 못했습니다. 입력한 글씨는 그대로 남아 있습니다.';
    $('retryFocus').hidden = false;
  } finally {
    loadingFocus = false;
  }
}
$('openFocus').onclick = $('retryFocus').onclick = openFocus;
let savedDrawing = null;
function updateSaveButtons() {
  const busy = writing && (!results || coach.restoring || coach.restoreFailed);
  $('csv').disabled = $('png').disabled = busy;
  $('glyphCsv').hidden = !blockMode || writing;
  if (blockMode && !writing) {
    $('glyphCsv').textContent = '‘' + blocks.labels[glyph] + '’ 36회 상세 점수 · CSV';
    $('saveNote').textContent =
      '범위 CSV는 미리 계산한 점수를 1/65,535 단위로 저장합니다. 상세 CSV는 브라우저에서 다시 계산해 점수가 최대 약 0.00153%p 다를 수 있습니다.';
    return;
  }
  $('saveNote').textContent = coach.restoreFailed
    ? '학습 기록을 복원하지 못했습니다. 내 학습 기록에서 다시 시도하세요.'
    : busy
      ? '학습 기록 복원 중입니다. 복원이 끝나면 저장할 수 있습니다.'
      : writing
        ? savedDrawing?.note || '창을 열었을 때의 손글씨와 판정을 저장합니다.'
        : '';
}
$('save').onclose = () => {
  savedDrawing = null;
};
$('export').onclick = () => {
  if (writing && (!results || coach.restoring || coach.restoreFailed)) return;
  savedDrawing = null;
  if (writing) {
    // 다른 탭에서 재학습해도 CSV와 그림에는 같은 판정을 담는다.
    const context = exportContext();
    const note = coach.predictionNote;
    savedDrawing = {
      rows: results,
      context,
      note,
      caption: pngCaption(context, note),
      filename: pngName(),
      image: tracking ? scene.snapshot() : inkSnapshot(),
    };
    const title = inkTitle();
    $('png').textContent = title + (tracking ? ' 3D 저장 · PNG' : ' 판정 저장 · PNG');
    $('csv').textContent = title + ' 36회 판정 저장 · CSV';
  } else {
    $('png').textContent = '현재 시각화 저장 · PNG';
    $('csv').textContent = inAtlas() ? '선택 범위 판정 기록 저장 · CSV' : '전체 판정 기록 저장 · CSV';
  }
  updateSaveButtons();
  dialog('save');
};
$('mode').onchange = () => {
  $('seedBox').hidden = $('seed').disabled = $('mode').value !== 'custom';
};
$('settings').onclick = () => {
  $('mode').value = config.mode;
  $('seed').value = config.seed;
  $('rate').value = String(config.rate);
  $('mode').onchange();
  dialog('options');
};
$('config').onsubmit = ev => {
  ev.preventDefault();
  $('options').close();
  coach.invalidate();
  config = { mode: $('mode').value, rate: +$('rate').value, seed: +$('seed').value };
  const url = location.href;
  navigation = train().then(() => {
    if (location.href === url) syncAddress(true);
  });
};

function download(blob, name) {
  const url = URL.createObjectURL(blob),
    anchor = document.createElement('a');
  anchor.download = 'parallax-' + name;
  anchor.href = url;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  if ($('save').open) $('save').close();
}

function inkSnapshot() {
  const image = document.createElement('canvas');
  image.width = 1120;
  image.height = 620;
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#0b131f';
  ctx.fillRect(0, 0, 1120, 620);
  ctx.fillStyle = '#f1f6fb';
  ctx.font = '600 32px sans-serif';
  ctx.fillText('PARALLAX   /   ' + inkTitle() + '     ' + (epoch + 1) + '회차', 48, 68);
  ctx.drawImage($('ink'), 32, 108, 400, 400);
  ctx.drawImage($('glyph'), 450, 220, 176, 176);
  ['A', 'B'].forEach((m, i) => {
    const score = results[epoch][m.toLowerCase()];
    ctx.fillStyle = i ? '#ff926b' : '#62f6dd';
    ctx.font = '26px sans-serif';
    ctx.fillText('모델 ' + m, 704, 190 + 160 * i);
    ctx.fillStyle = '#f1f6fb';
    ctx.font = '600 56px sans-serif';
    const label = isMulticlass
      ? score.label + '   ' + scoreText(score.score)
      : binaryLabel(score) + '   ' + scoreText(Math.max(score, 1 - score));
    ctx.fillText(label, 704, 260 + 160 * i, 390);
  });
  ctx.font = '22px sans-serif';
  ctx.fillStyle = '#b6c4d4';
  ctx.fillText(sampleName ? '예시 획' : '직접 그린 획', 164, 542);
  ctx.fillText(blockMode ? '24 × 24 입력' : '20 × 20 입력', 472, 542);
  const combined = ensembleAnswer(results[epoch]);
  ctx.fillStyle = '#d4b3fd';
  ctx.fillText('앙상블   ' + combined.label + '   ' + scoreText(combined.score), 704, 488);
  ctx.fillStyle = '#b6c4d4';
  ctx.fillText('36회 중 ' + results.filter(r => r.diff).length + '회 불일치', 704, 542);
  return image;
}
function pngCaption(context, note) {
  const experiment = blockMode ? '완성형 11,172자' : tasks[taskKind()].name + ' · ' + modeLabel();
  const applied = key =>
    context[key + '_applied'] ? '적용 ' + lessonCount(context[key + '_count']) : '미적용';
  const labels = {
    ok: '연결됨',
    off: '꺼짐',
    stale: '이전 자료',
    offline: '연결 실패',
    local: '로컬',
    syncing: '동기화 중',
    pending: '확인 전',
  };
  const status = labels[context.community_status];
  const connection = labels[context.community_connection];
  const extra = connection && connection !== status ? ' · ' + connection : '';
  return [
    experiment + ' · ' + context.model_version,
    '개인 학습 ' + applied('personal') + '  /  공동 학습 ' + applied('community'),
    status && '공동 학습 ' + status + extra + ' · 마지막 동기화 ' + (context.community_synced_at || '없음'),
    context.source === 'handwriting' ? note : '',
  ].filter(Boolean);
}

// 캔버스 아래에 별도 공간을 두어 작은 단면 지도에서도 범례를 가리지 않는다.
function captionedImage(image, lines) {
  const out = document.createElement('canvas');
  const size = Math.min(32, Math.max(13, Math.round(image.width / 56)));
  const pad = Math.round(size * 1.2);
  out.width = image.width;
  const ctx = out.getContext('2d');
  ctx.font = size + 'px sans-serif';
  const rows = [];
  lines.forEach((line, index) => {
    let row = '';
    for (const word of line.split(' ')) {
      const next = row ? row + ' ' + word : word;
      if (row && ctx.measureText(next).width > out.width - 2 * pad) {
        rows.push({ row, index });
        row = word;
      } else row = next;
    }
    rows.push({ row, index });
  });
  const step = Math.ceil(1.5 * size);
  out.height = image.height + rows.length * step + 2 * pad;
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = '#11202c';
  ctx.fillRect(0, image.height, out.width, out.height - image.height);
  ctx.font = size + 'px sans-serif';
  ctx.textBaseline = 'top';
  rows.forEach(({ row, index }, i) => {
    ctx.fillStyle = ['#ecffff', '#b8cad8', '#ffac87'][index];
    ctx.fillText(row, pad, image.height + pad + i * step);
  });
  return out;
}

function pngName() {
  const type = writing ? (sampleName ? 'example-' + sampleName : 'handwriting') : 'validation';
  const mode = flat ? 'map' : writing && !tracking ? 'drawing' : '3d';
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  return [taskKind(), type, mode, epoch + 1, stamp].join('-') + '.png';
}
$('png').onclick = () => {
  if (writing && (!results || coach.restoring || coach.restoreFailed)) return;
  const name = savedDrawing?.filename ?? pngName();
  const image = savedDrawing?.image ?? (writing && !tracking ? inkSnapshot() : scene.snapshot());
  const caption = savedDrawing?.caption ?? pngCaption(exportContext(), coach.predictionNote);
  captionedImage(image, caption).toBlob(blob => download(blob, name));
};
function exportContext() {
  const kind = taskKind();
  const source = !writing ? 'validation' : sampleName ? 'example' : 'handwriting';
  const metadata =
    source === 'handwriting'
      ? coach.metadata(kind)
      : {
          personal_applied: 0,
          personal_count: 0,
          personal_status: 'unused',
          community_applied: 0,
          community_count: 0,
          community_revision: '',
          community_status: 'unused',
          community_connection: 'unused',
          community_synced_at: '',
        };
  return {
    experiment_at: experimentTime,
    model_version: blockMode ? blockModelId : kind + '-v' + trainingKey(config, kind).split('/')[0],
    source,
    ...metadata,
  };
}

$('csv').onclick = () => exportCsv(false);
$('glyphCsv').onclick = () => {
  if (blockMode && !writing && record?.index === glyph) exportCsv(true);
};
function exportCsv(detail) {
  if (writing && (!results || coach.restoring || coach.restoreFailed)) return;
  const context = savedDrawing?.context ?? exportContext();
  if (blockMode && !writing) context.score_format = detail ? 'float64' : 'rounded_1_over_65535';
  const predictions = savedDrawing?.rows ?? results;
  const columns = ',' + Object.keys(context).join(',') + (writing ? ',ensemble_label,ensemble_score' : '');
  function combinedFields(a, b) {
    const { label, score } = ensembleAnswer({ a, b });
    return values + ',' + label + ',' + score;
  }
  const values = ',' + Object.values(context).join(',');
  const seedB = config.mode === 'custom' ? config.seed : '';
  const example = writing && sampleName ? 'example-' + sampleName + '.csv' : '';
  if (blockMode) {
    const header = writing
      ? 'epoch,A_label,A_score,B_label,B_score,disagree'
      : 'epoch,reference,A_label,A_score,A_target,B_label,B_score,B_target,disagree';
    const chunks = ['\ufeff' + header + columns + '\r\n'];
    if (writing)
      predictions.forEach(({ a, b, diff }, j) =>
        chunks.push(
          [j + 1, a.label, a.score, b.label, b.score, +diff].join(',') + combinedFields(a, b) + '\r\n',
        ),
      );
    else if (detail) {
      const reference = blocks.labels[glyph];
      record.scores.forEach(({ a, b, diff }, j) => {
        chunks.push(
          [
            j + 1,
            reference,
            a.label,
            a.score,
            answerScore(a, reference),
            b.label,
            b.score,
            answerScore(b, reference),
            +diff,
          ].join(',') +
            values +
            '\r\n',
        );
      });
    } else
      view.frames.forEach(({ a, b }, j) => {
        const label = blocks.labels;
        chunks.push(
          view.indices
            .map(
              i =>
                [
                  j + 1,
                  label[i],
                  label[a.winner[i]],
                  a.score[i],
                  a.target[i],
                  label[b.winner[i]],
                  b.score[i],
                  b.target[i],
                  +(a.winner[i] !== b.winner[i]),
                ].join(',') + values,
            )
            .join('\r\n') + '\r\n',
        );
      });
    download(
      new Blob(chunks, { type: 'text/csv;charset=utf-8' }),
      detail
        ? 'syllable-' + blocks.labels[glyph] + '.csv'
        : example || (writing ? 'syllable-drawing.csv' : 'syllables.csv'),
    );
    return;
  }
  if (inAtlas()) {
    const data = [
      'mode,seed_B,initial_rate,epoch,reference,sample,A_label,B_label,A_top_score,B_top_score,A_reference_score,B_reference_score,disagree' +
        columns,
    ];
    const ls = jamo.labels;
    view.frames.forEach(({ a, b }, j) => {
      for (const i of view.indices) {
        data.push(
          [
            config.mode,
            seedB,
            config.rate,
            j + 1,
            ls[i % K],
            1 + Math.floor(i / K),
            ls[a.winner[i]],
            ls[b.winner[i]],
            a.score[i],
            b.score[i],
            a.target[i],
            b.target[i],
            +(a.winner[i] !== b.winner[i]),
          ].join(',') + values,
        );
      }
    });
    download(
      new Blob(['\ufeff' + data.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'atlas-' + (groupNames[view.c] ?? ls[view.c]) + '.csv',
    );
    return;
  }
  if (isMulticlass) {
    const header = ['mode', 'seed_B', 'initial_rate', 'epoch', 'A_label', 'B_label', 'disagree'];
    for (const m of ['A', 'B']) for (const c of jamo.labels) header.push(m + '_' + c);
    const data = [header.join(',') + columns];
    predictions.forEach(({ a, b, diff }, j) => {
      const row = [config.mode, seedB, config.rate, j + 1, a.label, b.label, +diff];
      for (const pred of [a, b]) {
        const probs = new Map(pred.ranked.map(p => [p.label, p.score]));
        for (const c of jamo.labels) row.push(probs.get(c));
      }
      data.push(row.join(',') + combinedFields(a, b));
    });
    download(
      new Blob(['\ufeff' + data.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      example || 'jamo.csv',
    );
    return;
  }
  if (writing) {
    const data = [
      'mode,seed_B,learning_rate,epoch,A_score_circle,B_score_circle,A_label,B_label,disagree' + columns,
    ];
    predictions.forEach(({ a, b, diff }, j) =>
      data.push(
        [config.mode, seedB, config.rate, j + 1, a, b, binaryLabel(a), binaryLabel(b), Number(diff)].join(
          ',',
        ) + combinedFields(a, b),
      ),
    );
    download(new Blob(['\ufeff' + data.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'handwriting.csv');
    return;
  }
  const rows = [
    'mode,seed_B,learning_rate,epoch,glyph_id,roundness,width_px,A_score_circle,B_score_circle,A_label,B_label,disagree' +
      columns,
  ];
  frames.forEach(({ a, b }, j) => {
    for (let i = 0; i < a.length; i++)
      rows.push(
        [
          config.mode,
          seedB,
          config.rate,
          j + 1,
          i + 1,
          (i % 41) / 40,
          (8.8 + (6.8 * Math.floor(i / 41)) / 24).toFixed(4),
          a[i],
          b[i],
          binaryLabel(a[i]),
          binaryLabel(b[i]),
          Number(binaryLabel(a[i]) !== binaryLabel(b[i])),
        ].join(',') + values,
      );
  });
  download(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'predictions.csv');
}

async function trainWithProgress(name, deps, run, input, steps) {
  const progress = $('trainingProgress');
  const hint = $('trainingHint');
  let local = false,
    slow;
  function update(n) {
    clearTimeout(slow);
    progress.value = n;
    $('loadingMessage').textContent = name + ' 학습 중　' + n + ' / 36';
    hint.textContent = local ? '이 기기에서 직접 계산하고 있습니다.' : '';
    if (n < 36)
      slow = setTimeout(() => {
        hint.textContent = n + 1 + '회차를 계산 중입니다. 기기 성능에 따라 시간이 더 걸릴 수 있어요.';
      }, 8000);
  }
  $('trainingStatus').hidden = false;
  update(0);
  try {
    return await runTraining(deps, run, input, update, {
      steps,
      onLocal() {
        local = true;
        update(0);
      },
    });
  } finally {
    clearTimeout(slow);
    $('trainingStatus').hidden = true;
  }
}

async function train(mode = currentView(), requestedId = initialLetterId) {
  stop();
  busy('두 모델 학습 중');
  $('play').disabled = true;

  coach.visible(false);
  view = null;
  record = null;
  if (isMulticlass) {
    const next = await trainedFrames('jamo', config, () =>
      trainWithProgress('자모 51종', [rasterInk, createJamo], trainJamo, config, jamo.atlasSteps),
    );
    if (next !== letterFrames) atlas = createAtlas(jamo, next);
    letterFrames = next;
    view = atlas.subset(filterIndex);
    if (!view.indices.includes(letterGlyph)) {
      const frame = view.frames[letterEpoch];
      const id = requestedId;
      letterGlyph = view.indices.includes(id) ? id : (frame.diff[0] ?? frame.misses[0] ?? view.indices[0]);
    }
  } else {
    const next = await trainedFrames('binary', config, () =>
      trainWithProgress('ㅁ · ㅇ', [createLab], trainBinary, { fixture, config }, input =>
        lab.trainingSteps(input.fixture, input.config),
      ),
    );
    if (next !== frames) {
      frames = next;
      for (const frame of frames) {
        frame.diff = [];
        for (let i = 0; i < frame.a.length; i++) {
          if (different(frame, i)) frame.diff.push(i);
        }
      }
      scene.data(frames);
    }
    view = { frames };
  }
  $('loading').hidden = true;
  $('play').disabled = false;
  document.querySelector('main').inert = false;
  setView(mode);
}

// 공유 주소에 개인 필체가 들어가지 않도록 손글씨 모드는 빈 입력판으로 연다.
function experimentURL(includeScope = false) {
  const u = new URL(location.href);
  u.search = '';
  if (blockMode) u.hash = writing ? 'write-block' : 'syllables';
  else if (isMulticlass) u.hash = writing ? 'draw' : 'vol';
  else u.hash = 'binary';
  const q = u.searchParams;
  q.set('epoch', epoch + 1);
  if (writing) q.set('view', 'draw');
  else if (flat) q.set('view', 'map');
  // 직접 그리기에서도 오답 목록은 검증 표본의 초성·중성 또는 자모 필터를 따른다.
  if (!writing || (includeScope && isMulticlass)) {
    q.set('id', glyph);
    if (blockMode) q.set('level', view.level);
    else if (isMulticlass) q.set('group', filterIndex);
  }
  if (!blockMode) {
    q.set('order', config.mode);
    q.set('rate', config.rate);
    if (config.mode === 'custom') q.set('seed', config.seed);
  }
  return u.href;
}
let noticeTimer;
$('share').onclick = async () => {
  const link = experimentURL();
  try {
    await navigator.clipboard.writeText(link);
    $('notice').textContent = writing
      ? '빈 입력판 링크를 복사했습니다.'
      : '현재 글자와 회차의 링크를 복사했습니다.';
    $('notice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => ($('notice').hidden = true), 3000);
  } catch {
    $('shareUrl').value = link;
    dialog('shareDialog');
    $('shareUrl').select();
  }
};
$('share').hidden = location.protocol === 'file:';
$('loadError').oncancel = ev => ev.preventDefault();
function resumeLoading(fallback) {
  $('loadError').close();
  const { mode, target } = failedBlock;
  failedBlock = null;
  const url = location.href;
  // 대체 모드는 실패한 완성형의 방문 기록과 표본 번호를 사용하지 않는다.
  navigation = switchTask(
    true,
    !fallback,
    fallback && mode === 'trace' ? 'write' : mode,
    fallback ? null : target,
  ).then(() => {
    // 모드 버튼으로 시작한 이동만 새 항목으로 남긴다. 첫 로딩과 뒤로 가기는 현재 항목을 복구한다.
    if (url !== location.href || $('loadError').open) return;
    if (!fallback && target && blockMode) return restoreAddress(url);
    syncAddress(!target);
  });
}
$('retry').onclick = () => resumeLoading(false);
$('fallback').onclick = () => resumeLoading(true);

function restoreBlockSelection({ id, level }) {
  blockGlyph = id ?? blockAtlas.subset().frames[35].diff[0] ?? blocks.index('한');
  const l = level ? Math.floor(blockGlyph / 588) : -1;
  const v = level === 2 ? Math.floor(blockGlyph / 28) % 21 : -1;
  blockView = blockAtlas.subset(l, v);
  $('initial').value = l;
  $('medial').disabled = l < 0;
  $('medial').value = v;
  setLookup(level === 2 ? blocks.labels[blockGlyph] : '');
}

function savedView(url) {
  const saved = history.state;
  if (saved?.url !== url || !saved.parallax) return null;
  return { positions: {}, ...saved.parallax };
}
async function start() {
  const url = location.href;
  const saved = savedView(url);
  const target = saved ?? initial;
  if (saved || blockMode) await switchTask(target.all, target.syllables, target.mode, target);
  else await train(initial.mode);
  restoreAddress(url, blockMode === initial.syllables);
}

// 링크를 처음 열거나, 다운로드를 재시도하거나, 방문 기록으로 돌아올 때 동일하게 복원한다.
function restoreAddress(url, keep = true) {
  if (url !== location.href || $('loadError').open || !view) return;
  syncAddress(false, keep);
  if (!keep) return;
  const query = new URL(url).searchParams;
  const study = query.get('study');
  if (['units', 'pair', 'field', 'race', 'heat', 'mistakes', 'effects'].includes(study))
    return launchStudy(study);
  if (blockMode && (study === 'corpus' || study === 'errors')) return launchStudy(study);
  if (query.has('compare') && query.get('rng')?.trim()) {
    let input;
    try {
      input = comparisonInput(
        taskKind(),
        tasks[taskKind()].labels,
        query.get('compare'),
        Number(query.get('rng')),
        query.get('fixed') === '1',
        Number(query.get('runs') ?? 1),
      );
    } catch {
      return;
    }
    launchStudy(input);
  }
}
const launchStudy = setupAnalysis();
let navigation = start();

function followAddress() {
  const url = location.href;
  const saved = savedView(url);
  if (
    lastAddress === url &&
    (!saved || (currentView() === saved.mode && (saved.example || '') === sampleName))
  )
    return;
  // 해시만 바꾼 링크는 이전 모드의 쿼리를 물려받지 않는다.
  const fragmentOnly = !saved && new URL(lastAddress).search === location.search;
  const target = saved ?? readAddress(fragmentOnly ? { hash: location.hash, search: '' } : location);
  lastAddress = url;
  stop();
  blockDownload?.abort('navigate');
  navigation = navigation.then(async () => {
    if (url !== location.href) return;
    for (const modal of document.querySelectorAll('dialog[open]')) {
      if (modal.id === 'analysis') modal.dataset.navigating = 'true';
      modal.close();
    }
    await switchTask(target.all, target.syllables, target.mode, target);
    restoreAddress(url, blockMode === target.syllables && (!fragmentOnly || !location.search));
  });
}
window.addEventListener('popstate', followAddress);
window.addEventListener('hashchange', followAddress);
