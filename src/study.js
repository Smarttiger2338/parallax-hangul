function openPublicTest(kind, entry) {
  const x = createFeedback(kind, tasks[kind].labels).decode(entry.data);
  const valid = contribution.validShape(kind, x);
  $('publicPreview').replaceChildren(lessonPreview(x), tasks[kind].name + ' · 정답 ' + entry.label);
  const consent = $('testConsent'),
    button = $('publicDraft');
  consent.checked = false;
  consent.disabled = !valid;
  button.disabled = true;
  button.textContent = valid ? 'GitHub에서 제출 내용 확인 ↗' : '글씨의 크기와 위치를 확인해 다시 써 주세요.';
  consent.onchange = () => (button.disabled = !valid || !consent.checked);
  button.onclick = () => {
    if (!valid || !consent.checked) return;
    window.open(contribution.draft(kind, entry, true).url, '_blank', 'noopener,noreferrer');
  };
  $('publicTest').onclose = () => {
    button.onclick = null;
    $('publicPreview').replaceChildren();
  };
  dialog('publicTest');
}

function studyCard(title, value, note) {
  const card = document.createElement('div');
  for (const [tag, text] of [
    ['small', title],
    ['strong', value],
    ['span', note],
  ]) {
    const el = document.createElement(tag);
    el.textContent = text;
    card.append(el);
  }
  return card;
}

function validPublicStats(data, kind) {
  const size = data?.count;
  const valid = n => Number.isInteger(n) && n >= 0 && n <= size;
  return (
    valid(size) &&
    size <= 256 &&
    valid(data.authors) &&
    size <= 32 * data.authors &&
    (!size || data.authors > 0) &&
    Array.isArray(data.rounds) &&
    data.rounds.length === 36 &&
    data.rounds.every(
      r =>
        r &&
        valid(r.a) &&
        valid(r.b) &&
        valid(r.diff) &&
        (r.ensemble === undefined ||
          (valid(r.ensemble) &&
            r.ensemble >= Math.ceil((r.a + r.b - r.diff) / 2) &&
            r.ensemble <=
              (kind === 'binary' ? Math.floor((r.a + r.b + r.diff) / 2) : Math.min(r.a, r.b) + r.diff))) &&
        r.diff >= Math.abs(r.a - r.b) &&
        r.diff <= 2 * size - r.a - r.b &&
        (kind !== 'binary' || (r.a + r.b - r.diff) % 2 === 0),
    )
  );
}

function createStudy(withSample) {
  let tab = 'field',
    kind,
    at,
    source,
    sourceName,
    transformed,
    stats,
    request;
  const menu = Array.from($('studyMenu').children);
  const percent = n => (n * 100).toFixed(1) + '%';
  const corpus = createCorpusComparison(
    jump,
    () => {
      $('unitInput').value = $('corpusInput').value;
      unit = null;
    },
    (tab, round) => withSample(studyAddress(tab, round)),
  );
  function field() {
    $('seri').hidden = kind !== 'block';
    if (kind === 'block') corpus.render(at, source, sourceName, transformed);
    $('fieldResults').replaceChildren();
    $('fieldDiff').textContent = '';
    if (!stats) return;
    if (stats.mismatch) {
      $('fieldCount').textContent =
        '공개 평가의 모델 버전이 현재 혼합 모델과 달라요. 페이지를 새로고침한 뒤 집계를 다시 확인하세요.';
      return;
    }
    if (stats.invalid) {
      $('fieldCount').textContent =
        '공개 평가 집계에 빠지거나 잘못된 값이 있어요. 집계 새로고침으로 다시 시도하세요.';
      return;
    }
    if (stats.error) {
      $('fieldCount').textContent = '집계를 가져오지 못했어요. 사이트 연결을 확인하세요.';
      return;
    }
    const { count, authors, rounds } = stats;
    $('fieldCount').textContent = '공개 평가 ' + count + '장 · 참여 계정 ' + authors + '개';
    if (!count) {
      $('fieldDiff').textContent = '아직 집계된 글씨가 없어요. 첫 제출이 반영되면 정답률이 표시됩니다.';
      return;
    }
    const row = rounds[at];
    $('fieldResults').replaceChildren(
      ...['a', 'b', 'ensemble']
        .filter(k => row[k] !== undefined)
        .map(k =>
          studyCard(
            k === 'ensemble' ? '앙상블' : '모델 ' + k.toUpperCase(),
            percent(row[k] / count),
            row[k] + ' / ' + count + ' 정답',
          ),
        ),
    );
    $('fieldDiff').textContent = at + 1 + '회차 · 두 모델의 답이 다른 글씨 ' + row.diff + '장';
  }
  async function reload() {
    request?.abort();
    const controller = (request = new AbortController());
    const timeout = setTimeout(() => controller.abort(), 15000);
    stats = null;
    field();
    $('fieldCount').textContent = '공개 평가 집계 확인 중…';
    try {
      const response = await fetch('community/index.json', {
        cache: 'no-store',
        credentials: 'omit',
        signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const index = await response.json();
      if (index.version !== 1 || !index.modes?.[kind]) {
        if (request === controller) stats = { invalid: true };
        return;
      }
      const { model, evaluation: data } = index.modes[kind];
      if (request !== controller) return;
      if (kind === 'block' && model !== blockModelId) {
        stats = { mismatch: true };
        return;
      }
      stats = validPublicStats(data, kind) ? data : { invalid: true };
    } catch {
      if (request !== controller) return;
      stats = { error: true };
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = null;
        field();
      }
    }
  }
  $('fieldReload').onclick = reload;
  window.addEventListener('online', () => {
    if (!stats?.error && !stats?.invalid) return;
    stats = null;
    if ($('analysis').open && !$('study').hidden && tab === 'field') reload();
  });
  $('fieldStart').onclick = () => {
    choose('pair');
    syncLocation();
  };
  let layer = 0,
    unit = null,
    maps;
  $('unitDraw').onclick = () => {
    $('analysis').close();
    chooseView('write');
  };
  $('unitLayer').onchange = e => {
    layer = Number(e.target.value);
    unit = null;
    neurons();
    syncLocation();
  };
  $('unitSlider').oninput = e => {
    unit = Number(e.target.value) - 1;
    drawMaps();
    syncLocation();
  };
  $('unitInput').onchange = () => {
    $('corpusInput').value = $('unitInput').value;
    unit = null;
    neurons();
    syncLocation();
  };
  function neurons() {
    $('unitEmpty').hidden = !!source;
    $('unitBody').hidden = !source;
    if (!source) return;
    const sizes = kind === 'block' ? [192, 160] : [kind === 'binary' ? 18 : 48];
    $('unitLayer').replaceChildren(
      ...sizes.map((n, i) => new Option('은닉층 ' + (i + 1) + ' · ' + n + '개', i)),
    );
    $('unitLayer').value = layer;
    $('unitVariant').hidden = !transformed;
    const changed = transformed && $('unitInput').value === 'changed';
    const pixels = changed ? transformed : source;
    $('unitImage').replaceChildren(lessonPreview(pixels));
    $('unitName').textContent = sourceName + (transformed ? (changed ? ' · 변형본' : ' · 원본') : '');
    $('unitGuide').textContent =
      (kind === 'binary' ? 'tanh · 보라색은 음수입니다.' : 'ReLU · 어두운 칸의 값은 0입니다.') +
      ' 밝을수록 절댓값이 큽니다. 칸을 선택하고 회차를 바꿔 보세요.';
    maps = inspectLayer(tasks[kind], pixels, at, layer);
    const strength = Array.from(maps[0].values, (x, i) => Math.abs(x) + Math.abs(maps[1].values[i]));
    if (!Number.isInteger(unit) || unit < 0 || unit >= sizes[layer])
      unit = strength.indexOf(Math.max(...strength));
    $('unitSlider').max = sizes[layer];
    drawMaps();
  }
  function drawMaps() {
    $('unitSlider').value = unit + 1;
    $('unitNumber').textContent = '뉴런 ' + (unit + 1) + '번';
    const peak = Math.max(1e-8, ...maps.flatMap(m => Array.from(m.values, Math.abs)));
    $('unitScores').replaceChildren(
      ...maps.map(({ values, top, silence }, i) => {
        const id = i ? 'B' : 'A';
        const canvas = $('units' + id),
          ctx = canvas.getContext('2d');
        const cols = values.length === 18 ? 6 : values.length === 48 ? 8 : 16;
        canvas.width = cols * 32;
        canvas.height = (values.length / cols) * 32;
        values.forEach((v, j) => {
          const x = (j % cols) * 32,
            y = Math.floor(j / cols) * 32;
          ctx.globalAlpha = 0.09 + (0.91 * Math.abs(v)) / peak;
          ctx.fillStyle = v < 0 ? '#c49aff' : i ? '#ff926b' : '#62f6dd';
          ctx.fillRect(x + 2, y + 2, 28, 28);
          if (unit === j) {
            ctx.globalAlpha = 1;
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#fff';
            ctx.strokeRect(x + 2, y + 2, 28, 28);
          }
        });
        canvas.onclick = event => {
          const box = canvas.getBoundingClientRect();
          const x = Math.floor(((event.clientX - box.left) / box.width) * cols);
          const y = Math.floor((((event.clientY - box.top) / box.height) * values.length) / cols);
          if (x < 0 || y < 0 || x >= cols || y * cols + x >= values.length) return;
          unit = y * cols + x;
          drawMaps();
          syncLocation();
        };
        const after = silence(unit);
        return studyCard(
          id + ' · 활성값 ' + values[unit].toFixed(3),
          top.label + ' → ' + after.label,
          top.label + ' 점수 ' + scoreText(top.score) + ' → ' + scoreText(after.score),
        );
      }),
    );
  }
  let race,
    running = false;
  function chart(canvas, lines, dashed = false) {
    const ctx = canvas.getContext('2d'),
      w = canvas.width,
      h = canvas.height;
    const x = j => 110 + ((w - 148) * j) / 35,
      y = v => h - 52 - v * (h - 80);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '23px sans-serif';
    ctx.fillStyle = '#abbed0';
    ctx.textAlign = 'right';
    for (const value of [0, 0.5, 1]) {
      ctx.fillText(100 * value + '%', 90, y(value) + 8);
      ctx.fillStyle = '#293947';
      ctx.fillRect(x(0), y(value), w - 140, 2);
      ctx.fillStyle = '#abbed0';
    }
    ctx.textAlign = 'center';
    for (const j of [0, 11, 23, 35]) ctx.fillText(j + 1, x(j), h - 14);
    ctx.fillRect(x(at) - 1, y(1), 3, y(0) - y(1));
    lines.forEach((values, i) => {
      ctx.strokeStyle = ctx.fillStyle = i % 2 ? '#ff926b' : '#62f6dd';
      ctx.lineWidth = 5;
      ctx.setLineDash((dashed ? i < 2 : i === 1) ? [12, 9] : []);
      ctx.beginPath();
      values.forEach((v, j) => ctx.lineTo(x(j), y(v)));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x(at), y(values[at]), i === 0 ? 10 : 6, 0, 2 * Math.PI);
      ctx.fill();
    });
    canvas.onclick = ev => {
      const box = canvas.getBoundingClientRect();
      const p = (((ev.clientX - box.left) * w) / box.width - 110) / (w - 148);
      jump(Math.max(0, Math.min(35, Math.round(p * 35))));
    };
  }
  function jump(j) {
    $('studyURL').hidden = true;
    $('analysisEpoch').value = j + 1;
    $('analysisEpoch').dispatchEvent(new Event('input'));
  }
  function syncRuns() {
    const fixed = $('raceFixed').value === 'fixed';
    if (!fixed) $('raceRuns').value = '1';
    $('raceRuns').disabled = !fixed || running;
  }
  function raceName(input) {
    const seeds = Array.from({ length: input.runs || 1 }, (_, i) => (input.seed + i) % 1000000);
    return input.letters + ' · 시드 ' + seeds.join(', ') + (input.fixed ? ' · 검증 고정' : ' · 시드별 검증');
  }
  function accuracy(r, n) {
    return r.sd == null
      ? percent(r.correct / n)
      : '평균 ' + percent(r.correct / n) + ' · 표준편차 ' + ((r.sd * 100) / n).toFixed(2) + '%p';
  }
  function raceChanged() {
    return (
      race &&
      (race.input.letters !== $('raceLetters').value.trim().normalize('NFC') ||
        race.input.seed !== $('raceSeed').valueAsNumber ||
        !!race.input.fixed !== ($('raceFixed').value === 'fixed') ||
        (race.input.runs || 1) !== Number($('raceRuns').value))
    );
  }
  $('raceForm').oninput = () => {
    syncRuns();
    $('fileMessage').textContent = '';
    $('studyURL').hidden = true;
    $('raceStatus').textContent = !race
      ? ''
      : raceChanged()
        ? '조건이 바뀌었습니다. 다시 학습한 뒤 저장하거나 공유하세요.'
        : '직전 학습과 같은 조건입니다.';
    raceResults();
    sharing();
    syncLocation();
  };
  function raceResults() {
    $('raceOutput').hidden = !race || raceChanged();
    if ($('raceOutput').hidden) return;
    const { input, rows } = race;
    const n = input.letters.length * 16;
    $('raceTitle').textContent = raceName(input) + ' · ' + (at + 1) + '회차';
    const keys = ['linear', 'mlp'];
    $('raceCards').replaceChildren(
      ...keys.map((k, i) => {
        const r = rows[at][k];
        return studyCard(
          i ? '은닉층 1개 · 점선' : '선형 · 실선',
          accuracy(r, n),
          (input.runs > 1 ? r.correct.toFixed(2) : r.correct) + '/' + n + ' 정답 · 손실 ' + r.loss.toFixed(3),
        );
      }),
    );
    chart(
      $('raceChart'),
      keys.map(k => rows.map(r => r[k].correct / n)),
    );
    const gap = rows[at].linear.correct - rows[at].mlp.correct;
    $('raceReadout').textContent =
      (gap
        ? (gap > 0 ? '선형 모델' : '신경망') +
          '이 ' +
          (input.runs > 1 ? '평균 ' + Math.abs(gap).toFixed(2) : Math.abs(gap)) +
          '장 더 맞혔어요.'
        : '두 구조의 정답 수가 같습니다.') + ' 그래프를 눌러 회차를 바꿔 보세요.';
  }
  let comparisonId = 0,
    comparisonController;
  function releaseComparison() {
    comparisonId++;
    comparisonController?.abort();
    comparisonController = null;
    $('stopRace').hidden = true;
    running = false;
    for (const el of $('raceForm').elements) el.disabled = false;
    syncRuns();
  }
  async function compare(input, imported) {
    if (running) return;
    running = true;
    const job = ++comparisonId;
    comparisonController = new AbortController();
    $('stopRace').hidden = false;
    const key = sessionKey;
    $('fileMessage').textContent = '';
    sharing();
    const status = $('raceStatus');
    status.textContent = '학습 자료를 그리고 있어요…';
    const form = $('raceForm');
    for (const el of form.elements) el.disabled = true;
    try {
      const legacy = imported?.version === 'linear-relu24-v1';
      const rows = await runTraining(
        [rasterInk, createJamo, createBlocks, comparisonData, comparisonSteps],
        trainComparison,
        { ...input, legacy },
        n => {
          if (job === comparisonId && key === sessionKey) status.textContent = '학습 중 · ' + n + ' / 36';
        },
        { signal: comparisonController.signal, steps: comparisonSteps },
      );
      if (job !== comparisonId || sessionKey !== key) return;
      if (imported) {
        if (imported.id !== importId) {
          status.textContent = '';
          return;
        }
        status.textContent = '파일 재현 완료';
        finishReplay(imported, { input, rows });
        return;
      }
      race = { input, rows };
      status.textContent =
        '학습 완료 · ' +
        (input.runs > 1 ? '시드마다 ' : '') +
        input.letters.length * 32 +
        '장 학습 · ' +
        input.letters.length * 16 +
        '장 검증';
      raceResults();
      $('studyURL').hidden = true;
      sharing();
    } catch {
      if (job === comparisonId) status.textContent = '학습에 실패했습니다. 다시 시도해 주세요.';
    } finally {
      if (job === comparisonId) {
        releaseComparison();
        if (key === sessionKey && (race?.input === input || replay?.result.input === input)) syncLocation();
        sharing();
      }
    }
  }
  $('stopRace').onclick = () => {
    if (!running) return;
    releaseComparison();
    $('raceStatus').textContent = '학습을 중단했습니다.';
    sharing();
    syncLocation();
  };
  function raceSettings() {
    return comparisonInput(
      kind,
      tasks[kind].labels,
      $('raceLetters').value.trim().normalize('NFC'),
      $('raceSeed').valueAsNumber,
      $('raceFixed').value === 'fixed',
      Number($('raceRuns').value),
    );
  }
  function setRaceFields(input) {
    $('raceLetters').value = input.letters;
    $('raceSeed').value = input.seed;
    $('raceFixed').value = input.fixed ? 'fixed' : 'vary';
    $('raceRuns').value = input.runs || 1;
    syncRuns();
  }
  $('raceForm').onsubmit = event => {
    event.preventDefault();
    try {
      compare(raceSettings());
    } catch (err) {
      $('raceStatus').textContent = err.message;
    }
  };
  let pair;
  function invalidatePair() {
    pair = null;
    $('pairOutput').hidden = true;
    $('pairStatus').textContent = '';
    sharing();
  }
  function pad(id, undo) {
    const canvas = $(id),
      ctx = canvas.getContext('2d');
    const paths = [];
    let pointer = null;
    function draw() {
      ctx.clearRect(0, 0, 480, 480);
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.lineWidth = 22;
      ctx.strokeStyle = '#edfff9';
      for (const stroke of paths) {
        ctx.beginPath();
        for (const [x, y] of stroke) ctx.lineTo(480 * x, 480 * y);
        ctx.stroke();
      }
    }
    function add(e) {
      const r = canvas.getBoundingClientRect();
      const clip = v => Math.max(0, Math.min(1, v));
      paths.at(-1).push([clip((e.clientX - r.left) / r.width), clip((e.clientY - r.top) / r.height)]);
      draw();
    }
    canvas.onpointerdown = e => {
      if (pointer !== null || e.button !== 0) return;
      e.preventDefault();
      invalidatePair();
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      paths.push([]);
      add(e);
    };
    canvas.onpointermove = e => {
      if (e.pointerId === pointer) add(e);
    };
    canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        e => {
          if (e.pointerId !== pointer) return;
          if (e.type === 'pointerup') add(e);
          if (e.type === 'pointercancel') paths.pop();
          pointer = null;
          draw();
        };
    $(undo).onclick = () => {
      if (pointer !== null) return;
      paths.pop();
      invalidatePair();
      draw();
    };
    return {
      image: () => pointer === null && tasks[kind].pixels(paths),
      clear: () => {
        pointer = null;
        paths.length = 0;
        draw();
      },
    };
  }
  const trainPad = pad('pairTrain', 'trainUndo'),
    testPad = pad('pairTest', 'pairUndo');
  $('pairClear').onclick = () => {
    trainPad.clear();
    testPad.clear();
    $('pairLabel').value = '';
    invalidatePair();
  };
  $('pairLabel').oninput = invalidatePair;
  $('pairForm').onsubmit = e => {
    e.preventDefault();
    try {
      const label = $('pairLabel').value.trim().normalize('NFC');
      const task = tasks[kind],
        adapter = createFeedback(kind, task.labels);
      const train = trainPad.image(),
        test = testPad.image();
      if (!train || !test) throw Error('양쪽 칸에 한 글자씩 충분히 크게 써 주세요.');
      pair = runPair(task, { kind, label, train: adapter.encode(train), test: adapter.encode(test) });
      $('pairStatus').textContent = '이 창에서만 학습했습니다. 아래에서 두 번째 글씨의 판정을 비교하세요.';
      pairResults();
      sharing();
      $('pairOutput').scrollIntoView({ block: 'nearest' });
    } catch (err) {
      $('pairStatus').textContent = err.message;
    }
  };
  $('pairSubmit').onclick = () => openPublicTest(kind, { label: pair.input.label, data: pair.input.test });
  function delta(a, b) {
    const d = (b - a) * 100;
    if (d && Math.abs(d) < 0.005) return '0.005%p 미만 ' + (d > 0 ? '증가' : '감소');
    return (d > 0 ? '+' : '') + d.toFixed(2) + '%p';
  }
  function pairResults() {
    $('pairOutput').hidden = !pair;
    if (!pair) return;
    const { rows, input } = pair;
    $('pairTitle').textContent =
      at + 1 + '회차 · 정답 ' + input.label + ' · ' + (kind === 'block' ? '완성형 혼합 모델' : modeLabel());
    $('pairCards').replaceChildren(
      ...['A', 'B'].map((k, i) => {
        const a = rows[at][i],
          b = rows[at][i + 2];
        return studyCard(
          '모델 ' + k + ' · ' + delta(a.score, b.score),
          a.label + ' → ' + b.label,
          scoreText(a.score) + ' → ' + scoreText(b.score),
        );
      }),
    );
    chart(
      $('pairChart'),
      [0, 1, 2, 3].map(i => rows.map(row => row[i].score)),
      true,
    );
    $('pairReadout').textContent =
      ['A', 'B']
        .map((key, i) => {
          const improve = rows.filter(
            r => r[i].label !== input.label && r[i + 2].label === input.label,
          ).length;
          const loss = rows.filter(r => r[i].label === input.label && r[i + 2].label !== input.label).length;
          return key + ' 오답 → 정답 ' + improve + '회 · 정답 → 오답 ' + loss + '회';
        })
        .join(' / ') + ' · 한 글씨의 36회 기록입니다. 전체 정답률과는 달라요.';
  }
  let replay, sessionKey, legacyRequest;
  function cancelLegacy() {
    legacyRequest?.abort();
    legacyRequest = null;
    $('readStudy').disabled = running;
  }
  function modelKey() {
    return kind === 'block' ? blockModelId : kind + '-' + trainingKey(config, kind);
  }
  const current = () => (tab === 'pair' ? pair : raceChanged() ? null : race);
  function version(type) {
    if (type === 'pair') return modelKey();
    return race.input.fixed ? 'linear-relu24-v3' : 'linear-relu24-v2';
  }
  function sharing() {
    const show = tab === 'race' || tab === 'pair';
    $('exchange').hidden = !show;
    if (!show) return;
    $('fileHint').textContent =
      tab === 'pair'
        ? '저장하는 JSON에 두 글씨의 픽셀과 정답, 36회 결과가 포함됩니다. 파일을 전달하면 상대방도 글씨를 볼 수 있어요. 같은 모드와 학습 설정에서 재현하세요.'
        : '링크에 글자와 시드, 검증 조건, 회차를 담습니다. JSON 파일로는 36회 결과가 일치하는지도 확인할 수 있어요.';
    if (tab === 'pair' && kind === 'block')
      $('fileHint').textContent += ' 이전 파일은 당시 모델을 불러와 현재 혼합 모델과 비교합니다.';
    $('raceLink').hidden = tab !== 'race';
    $('saveStudy').disabled = $('raceLink').disabled = !current() || (running && tab === 'race');
    $('readStudy').disabled = running || !!legacyRequest;
    $('replayBox').hidden = replay?.type !== tab;
    if (replay?.type !== tab) return;
    const { result, matched, mixed, legacy } = replay;
    const { input, rows, samples } = result;
    $('replayTitle').textContent =
      (mixed ? (replay.previous ? '이전 혼합 모델 파일 · ' : '합성 모델 파일 · ') : '파일 · ') +
      replay.name +
      ' · ' +
      (tab === 'race' ? raceName(input) : input.label);
    $('replayNote').textContent =
      (matched ? '36회 결과 일치' : '저장된 결과와 차이가 있습니다. 다시 계산한 수치를 표시합니다.') +
      ' · ' +
      (at + 1) +
      '회차' +
      (legacy ? ' · 이전 방식으로 재현했습니다. 학습과 검증 그림이 겹칠 수 있습니다.' : '');
    $('replayImages').replaceChildren();
    $('replayImages').hidden = !samples;
    if (samples)
      $('replayImages').append('학습', lessonPreview(samples[0]), '평가', lessonPreview(samples[1]));
    const cards = [],
      diff = [];
    for (const i of [0, 1]) {
      if (tab === 'race') {
        const key = i ? 'mlp' : 'linear',
          title = i ? '은닉층 1개' : '선형';
        const score = r => r.rows[at][key].correct / (r.input.letters.length * 16);
        cards.push(
          studyCard(
            title,
            accuracy(rows[at][key], input.letters.length * 16),
            '손실 ' + rows[at][key].loss.toFixed(3),
          ),
        );
        if (current()) diff.push(title + ' ' + delta(score(race), score(result)));
      } else {
        const title = i ? 'B' : 'A',
          a = rows[at][i],
          b = rows[at][i + 2];
        cards.push(
          studyCard(
            title + ' · ' + delta(a.score, b.score),
            a.label + ' → ' + b.label,
            scoreText(a.score) + ' → ' + scoreText(b.score),
          ),
        );
        const reference = mixed ? mixed.rows[at][i + 2] : b;
        if (pair) diff.push(title + ' ' + delta(pair.rows[at][i + 2].score, reference.score));
      }
    }
    $('replayResults').replaceChildren(...cards);
    $('mixedReplay').hidden = !mixed;
    if (mixed) {
      $('mixedCards').replaceChildren(
        ...['A', 'B'].map((title, i) => {
          const before = mixed.rows[at][i],
            after = mixed.rows[at][i + 2];
          return studyCard(
            title + ' · ' + delta(before.score, after.score),
            before.label + ' → ' + after.label,
            scoreText(before.score) + ' → ' + scoreText(after.score),
          );
        }),
      );
      $('mixedDelta').textContent =
        (replay.previous
          ? '모델 차이 · 학습 후 정답 점수 (현재 − 이전 혼합)　'
          : '모델 차이 · 학습 후 정답 점수 (혼합 − 합성)　') +
        ['A', 'B']
          .map((name, i) => name + ' ' + delta(rows[at][i + 2].score, mixed.rows[at][i + 2].score))
          .join(' / ');
    }
    const own = current();
    const same =
      own && (tab === 'race' ? input.letters === own.input.letters : input.label === own.input.label);
    $('replayDelta').textContent = !own
      ? '위에서 내 실험을 실행하면 차이를 비교할 수 있습니다.'
      : !same
        ? '같은 글자를 선택하면 차이를 비교할 수 있습니다.'
        : tab === 'race' &&
            (legacy || !!input.fixed !== !!own.input.fixed || (!input.fixed && input.seed !== own.input.seed))
          ? '파일과 내 실험의 검증 그림이 다를 수 있어 차이를 표시하지 않습니다. 같은 글자로 검증 그림을 고정하세요.'
          : (mixed ? '필체 차이 · 혼합 모델끼리 비교 · ' : '') +
            '파일 − 내 실험 · ' +
            (tab === 'race' ? '검증 정확도' : '학습 후 정답 점수') +
            ' · ' +
            diff.join(' / ');
  }
  $('saveStudy').onclick = () => {
    if (!current()) return;
    const { input, rows } = current();
    const file = {
      format: 'parallax-study-v1',
      type: tab,
      version: version(tab),
      input,
      epoch: at + 1,
      scores: experimentScores(tab, rows),
    };
    download(
      new Blob([JSON.stringify(file)], { type: 'application/json' }),
      'study-' + kind + '-' + tab + '.json',
    );
  };
  function raceAddress() {
    const url = new URL(location.href);
    url.search = new URLSearchParams({ compare: race.input.letters, rng: race.input.seed, epoch: at + 1 });
    if (race.input.fixed) {
      url.searchParams.set('fixed', '1');
      url.searchParams.set('runs', race.input.runs);
    }
    url.hash = kind === 'block' ? 'syllables' : kind === 'jamo' ? 'vol' : 'binary';
    return url;
  }
  function syncLocation() {
    if (!$('analysis').open || $('study').hidden) return;
    if (tab === 'field' && kind === 'block') return corpus.errors.sync();
    if (
      tab === 'pair' ||
      tab === 'units' ||
      tab === 'field' ||
      (tab === 'race' && (running || !race || raceChanged()))
    ) {
      const url = new URL(experimentURL());
      url.searchParams.set('study', tab);
      url.searchParams.set('epoch', at + 1);
      if (tab === 'units' && source) {
        withSample(url);
        url.searchParams.set('layer', layer + 1);
        url.searchParams.set('neuron', unit + 1);
      }
      if (tab === 'race') {
        // 입력 중인 유효한 조건은 복원하되 완료된 실험 링크와 달리 자동 실행하지 않는다.
        let draft;
        try {
          draft = raceSettings();
        } catch {
          /* 미완성 입력은 주소에 남기지 않는다. */
        }
        if (draft) {
          url.searchParams.set('draft', draft.letters);
          url.searchParams.set('rng', draft.seed);
          if (draft.fixed) {
            url.searchParams.set('fixed', '1');
            url.searchParams.set('runs', draft.runs);
          }
        }
      }
      return syncErrorAddress(url.href);
    }
    if (tab === 'race') syncErrorAddress(raceAddress().href);
  }
  $('raceLink').onclick = async () => {
    if (!race || running || raceChanged()) return;
    const shared = race,
      round = at;
    const stillCurrent = () =>
      tab === 'race' && race === shared && !raceChanged() && !running && at === round;
    const url = raceAddress();
    try {
      await navigator.clipboard.writeText(url.href);
      if (stillCurrent()) $('fileMessage').textContent = '구조 비교 재현 링크를 복사했습니다.';
    } catch {
      if (!stillCurrent()) return;
      const box = $('studyURL');
      box.value = url.href;
      box.hidden = false;
      box.select();
    }
  };
  let importId = 0;
  function clearReplay() {
    importId++;
    if (replay?.type === 'race') $('raceStatus').textContent = '';
    for (const id of [
      'replayTitle',
      'replayNote',
      'replayResults',
      'replayDelta',
      'mixedCards',
      'mixedDelta',
    ])
      $(id).replaceChildren();
    replay = null;
    $('replayImages').replaceChildren();
    $('fileMessage').textContent = '';
    sharing();
  }
  $('forgetReplay').onclick = clearReplay;
  $('readStudy').onclick = () => $('studyFile').click();
  function finishReplay(file, result, mixed) {
    replay = {
      type: file.type,
      name: file.name,
      previous: file.version === 'block-v3',
      legacy: file.type === 'race' && file.version === 'linear-relu24-v1',
      matched: matchesExperiment(file.type, result.rows, file.scores),
      result,
      mixed,
    };
    if (tab === file.type && $('analysis').open && !$('study').hidden) {
      jump(file.epoch - 1);
      $('fileMessage').textContent = '파일 조건으로 다시 계산했습니다.';
    }
  }
  async function replayLegacy(file, input) {
    const mixed = runPair(tasks.block, input);
    const controller = (legacyRequest = new AbortController());
    const timeout = setTimeout(() => controller.abort('timeout'), 120000);
    const message = $('fileMessage');
    $('readStudy').disabled = true;
    const previous = file.version === 'block-v3',
      title = previous ? '이전 혼합' : '합성';
    message.textContent = title + ' 모델을 불러오는 중…';
    try {
      const atlas = await corpus.legacyAtlas(
        previous ? 'previous' : 'block',
        controller.signal,
        (loaded, total) => {
          if (legacyRequest === controller && total)
            message.textContent = title + ' 모델 불러오는 중 · ' + Math.round((loaded * 100) / total) + '%';
        },
      );
      if (legacyRequest !== controller || !$('analysis').open) return;
      const old = runPair({ ...tasks.block, classify: atlas.classify }, input);
      finishReplay(file, old, mixed);
    } catch {
      if (legacyRequest === controller)
        message.textContent = title + ' 모델을 불러오지 못했습니다. 연결을 확인하고 파일을 다시 선택하세요.';
    } finally {
      clearTimeout(timeout);
      if (legacyRequest === controller) cancelLegacy();
    }
  }
  $('studyFile').onchange = async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file || running) return;
    clearReplay();
    const id = importId;
    const type = tab,
      key = sessionKey;
    const message = $('fileMessage');
    message.textContent = '';
    try {
      if (file.size > 32768) throw Error();
      const f = JSON.parse(await file.text());
      if (id !== importId || key !== sessionKey || tab !== type || !$('analysis').open || running) return;
      if (f.format !== 'parallax-study-v1' || !Number.isInteger(f.epoch) || f.epoch < 1 || f.epoch > 36)
        throw Error();
      if (f.type !== tab || f.input.kind !== kind) {
        message.textContent = '파일을 만든 글자 모드와 실험 종류를 선택한 뒤 다시 불러오세요.';
        return;
      }
      f.id = id;
      f.name = file.name;
      const fixed = f.version === 'linear-relu24-v3';
      if (tab === 'race' && typeof f.input.letters !== 'string') throw Error();
      const width = tab === 'pair' ? 8 : fixed && f.input.runs > 1 ? 6 : 4;
      if (
        !Array.isArray(f.scores) ||
        f.scores.length !== 36 ||
        !f.scores.every(
          row =>
            Array.isArray(row) &&
            row.length === width &&
            row.every((v, i) => {
              if (tab === 'pair' && i % 2 === 0) return tasks[kind].labels.includes(v);
              if (!Number.isFinite(v) || v < 0) return false;
              if (tab === 'pair') return v <= 1;
              if (i === 1 || i === 3) return true;
              return (width === 6 || Number.isInteger(v)) && v <= 16 * f.input.letters.length;
            }),
        )
      )
        throw Error();
      if (tab === 'pair' && kind === 'block' && ['block-v2', 'block-v3'].includes(f.version)) {
        const { label, train, test } = f.input;
        return await replayLegacy(f, { kind, label, train, test });
      }
      if (
        tab === 'pair'
          ? f.version !== modelKey()
          : !['linear-relu24-v1', 'linear-relu24-v2', 'linear-relu24-v3'].includes(f.version)
      ) {
        message.textContent = '모델 버전 또는 학습 설정이 달라요. 저장할 때와 같은 설정에서 열어 주세요.';
        return;
      }
      if (tab === 'pair') {
        const { label, train, test } = f.input;
        finishReplay(f, runPair(tasks[kind], { kind, label, train, test }));
      } else {
        if (fixed && (f.input.fixed !== true || ![1, 3, 5].includes(f.input.runs))) throw Error();
        await compare(
          comparisonInput(
            kind,
            tasks[kind].labels,
            f.input.letters,
            f.input.seed,
            fixed,
            fixed ? f.input.runs : 1,
          ),
          f,
        );
      }
    } catch {
      if (id !== importId) return;
      message.textContent = '32KB 이하의 PARALLAX 실험 결과 JSON 파일을 확인하세요.';
    }
  };
  function update() {
    if (tab === 'field') {
      if (!stats && !request) reload();
      else field();
    }
    if (tab === 'units') neurons();
    if (tab === 'race') raceResults();
    if (tab === 'pair') pairResults();
    sharing();
  }
  function choose(next) {
    if (next !== tab) {
      importId++;
      cancelLegacy();
    }
    tab = next;
    $('fileMessage').textContent = '';
    $('studyURL').hidden = true;
    for (const b of menu) {
      const active = tab === b.dataset.study;
      b.setAttribute('aria-pressed', active);
      $(b.dataset.study).hidden = !active;
    }
    $('analysis').scrollTop = 0;
    update();
  }
  menu.forEach(
    b =>
      (b.onclick = () => {
        choose(b.dataset.study);
        syncLocation();
      }),
  );
  function render(epoch, image, name, variant) {
    if (image !== source || transformed !== variant) {
      unit = null;
      $('unitInput').value = $('corpusInput').value = variant ? 'changed' : 'original';
    }
    transformed = variant;
    if (at !== epoch) {
      $('studyURL').hidden = true;
      if (tab === 'race') $('fileMessage').textContent = '';
    }
    at = epoch;

    source = image;
    sourceName = name;
    kind = taskKind();
    const key = modelKey();
    if (key !== sessionKey) {
      if (running) releaseComparison();
      sessionKey = key;
      request?.abort();
      request = stats = null;
      layer = 0;
      unit = replay = race = null;
      $('raceLetters').value = { block: '가각갈갇갓같', jamo: 'ㄱㄴㄷㅌㄹㅁ', binary: 'ㅁㅇ' }[kind];
      $('raceStatus').textContent = '';
      $('pairLabel').placeholder = tasks[kind].example;
      $('pairClear').click();
      choose('field');
    } else update();
  }
  function launch(input) {
    const query = new URLSearchParams(location.search);
    if (transformed) {
      // 히트맵의 비교 버튼은 지금 표시한 변형본을 보낸다.
      const choice = input !== 'drawing' && query.get('input') === 'original' ? 'original' : 'changed';
      if ($('unitInput').value !== choice) unit = null;
      $('unitInput').value = $('corpusInput').value = choice;
    }
    if (['units', 'pair', 'field', 'race'].includes(input)) {
      if (input === 'units') {
        layer = kind === 'block' && query.get('layer') === '2' ? 1 : 0;
        unit = Number(query.get('neuron')) - 1;
      }
      if (input === 'race' && query.has('draft') && query.get('rng')?.trim()) {
        try {
          setRaceFields(
            comparisonInput(
              kind,
              tasks[kind].labels,
              query.get('draft'),
              Number(query.get('rng')),
              query.get('fixed') === '1',
              Number(query.get('runs') ?? 1),
            ),
          );
          $('raceStatus').textContent = '실험 조건을 불러왔습니다. 학습을 시작하세요.';
        } catch {
          $('raceStatus').textContent = '저장한 실험 조건을 확인하세요.';
        }
      }
      choose(input);
      return;
    }
    if (input === 'corpus' || input === 'drawing' || input === 'errors') {
      if (input !== 'drawing') {
        for (const [name, id] of [
          ['scope', 'seriGroup'],
          ['curve', 'corpusMetric'],
        ]) {
          const control = $(id);
          control.value = query.get(name) || '';
          if (control.selectedIndex < 0) control.selectedIndex = 0;
        }
      }
      choose('field');
      if (input === 'errors') {
        corpus.errors.restore(query);
        $(query.get('changes') === '1' ? 'letterChanges' : 'realErrors')
          .querySelector('summary')
          .scrollIntoView({ block: 'center' });
      }
      if (input !== 'errors') $('realErrors').open = false;
      if (input === 'drawing') $('corpusSample').scrollIntoView({ block: 'center' });
      return;
    }
    setRaceFields(input);
    choose('race');
    compare(input);
  }
  return {
    render,
    launch,
    syncLocation,
    close() {
      if (running) {
        releaseComparison();
        $('raceStatus').textContent = '';
      }
      importId++;
      cancelLegacy();
      corpus.close();
      request?.abort();
      stats = request = null;
      source = transformed = null;
      maps = null;
      $('unitImage').replaceChildren();
      $('studyURL').hidden = true;
      $('fileMessage').textContent = '';
    },
  };
}
