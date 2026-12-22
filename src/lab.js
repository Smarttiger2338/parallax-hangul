function setupAnalysis() {
  const modal = $('analysis');
  const tabs = Array.from($('analysisTabs').children);
  const names = ['둘 다 정답', 'A만 정답', 'B만 정답', '서로 다른 오답', '같은 오답'];
  let panel, at, selected, source, sourceName, ids, pairs, timer;

  function sample(i) {
    if (!isMulticlass) return lab.probe(i);
    return blockMode ? blocks.image(i) : view.images[i];
  }
  function name(i) {
    return isMulticlass ? view.name(i) : '표본 #' + (i + 1);
  }
  function pair(row, i) {
    const answer = m => (isMulticlass ? view.labels[m.winner[i]] : binaryLabel(m[i]));
    return 'A ' + answer(row.a) + '　B ' + answer(row.b);
  }
  function go(j) {
    modal.close();
    if (writing) setView('vol');
    select(j, selected);
    if (flat) setView('vol');
  }
  function showMistake() {
    const pos = ids.indexOf(selected);
    $('mistakeCount').textContent = ids.length
      ? formatCount(pos + 1) + ' / ' + lessonCount(ids.length)
      : '해당하는 표본이 없습니다.';
    $('mistakeCard').hidden = !ids.length;
    $('prevMistake').disabled = $('nextMistake').disabled = ids.length < 2;
    if (!ids.length) return;
    const rows = visibleFrames();
    const kind = r => (isMulticlass ? r.kinds[selected] : Number(different(r, selected)));
    const key = isMulticlass ? names : ['일치', '불일치'];
    $('mistakeImage').replaceChildren(lessonPreview(sample(selected)));
    $('mistakeName').textContent = (isMulticlass ? '정답 ' : '') + name(selected);
    $('mistakeAnswers').textContent = pair(rows[at], selected) + '　' + key[kind(rows[at])];
    $('mistakeHistory').replaceChildren(
      ...rows.map((r, j) => {
        const b = document.createElement('button');
        b.textContent = j + 1;
        b.dataset.kind = kind(r);
        b.title = j + 1 + '회 · ' + pair(r, selected) + ' · ' + key[kind(r)];
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-current', at === j);
        b.onclick = () => go(j);
        return b;
      }),
    );
    $('mistakeKey').replaceChildren(
      ...key.map((text, k) => {
        const item = document.createElement('span');
        item.dataset.kind = k;
        item.textContent = text;
        return item;
      }),
    );
  }
  function choose(idsForFilter) {
    ids = idsForFilter;
    if (!ids.includes(selected)) selected = ids[0];
    showMistake();
  }
  function mistakes() {
    $('mistakeFilters').hidden = !isMulticlass;
    $('mistakeNote').textContent = isMulticlass
      ? '선택 범위의 검증 그림을 36회 동안 답이 자주 바뀐 순으로 봅니다. 같은 그림에서 나온 같은 오답은 한 번만 셉니다.'
      : 'ㅁ과 ㅇ 사이의 경계 표본에는 정답이 없습니다. 두 모델의 답이 갈린 그림만 봅니다.';
    if (blockMode) $('mistakeNote').textContent += ' 초성·중성·받침별로 묶었으며 · 표시는 받침 없음입니다.';
    if (!isMulticlass) return choose(frames[at].diff);
    const keep = pairs?.[$('mistakePair').selectedIndex]?.[0];
    const group = mistakeList(view, at, $('mistakeKind').value);
    pairs = [['모든 혼동 쌍', group.ids], ...group.pairs];
    const menu = $('mistakePair');
    menu.replaceChildren(
      ...pairs.map(([text, list], i) => new Option(text + ' · ' + lessonCount(list.length), i)),
    );
    menu.disabled = !group.ids.length;
    menu.selectedIndex = Math.max(
      0,
      pairs.findIndex(([text]) => text === keep),
    );
    choose(pairs[menu.selectedIndex][1]);
  }
  $('mistakeKind').onchange = () => {
    pairs = null;
    mistakes();
  };
  $('mistakePair').onchange = ev => choose(pairs[ev.target.value][1]);
  for (const [id, step] of [
    ['prevMistake', -1],
    ['nextMistake', 1],
  ]) {
    $(id).onclick = () => {
      selected = ids[(ids.indexOf(selected) + step + ids.length) % ids.length];
      showMistake();
    };
  }
  $('openScene').onclick = () => go(at);
  $('openHeat').onclick = () => {
    source = sample(selected);
    sourceName = name(selected);
    useHandwriting = false;
    resetShape();
    show('heat');
  };

  const shape = {},
    sliders = [];
  for (const [id, label, min, max, step, unit] of [
    ['width', '획 굵기', -0.8, 1, 0.1, ' px'],
    ['slant', '기울기', -25, 25, 1, '°'],
    ['dx', '가로 이동', -5, 5, 0.5, ' px'],
    ['dy', '세로 이동', -5, 5, 0.5, ' px'],
  ]) {
    const field = document.createElement('label'),
      slider = document.createElement('input'),
      value = document.createElement('output');
    Object.assign(slider, { type: 'range', min, max, step, value: 0 });
    slider.setAttribute('aria-label', label);
    slider.oninput = () => {
      shape[id] = Number(slider.value);
      value.textContent = slider.value + unit;
      heat();
    };
    sliders.push(() => {
      shape[id] = 0;
      slider.value = 0;
      value.textContent = '0' + unit;
    });
    field.append(label, slider, value);
    $('shapeControls').append(field);
  }
  function resetShape() {
    sliders.forEach(reset => reset());
  }
  $('shapeReset').onclick = () => {
    resetShape();
    heat();
  };

  let useHandwriting;
  function drawInput() {
    modal.close();
    setView('write');
  }
  $('heatDraw').onclick = drawInput;

  function paint(canvas, pixels, cells, key, scale) {
    const ctx = canvas.getContext('2d'),
      step = (canvas.width / Math.sqrt(pixels.length)) * 4;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(lessonPreview(pixels), 0, 0, canvas.width, canvas.height);
    for (const cell of cells) {
      ctx.fillStyle = cell[key] > 0 ? '#ff6044' : '#259aff';
      ctx.globalAlpha = 0.85 * Math.sqrt(Math.abs(cell[key]) / scale);
      ctx.fillRect((cell.x * step) / 4, (cell.y * step) / 4, step, step);
    }
    ctx.globalAlpha = 1;
  }
  function difference(x) {
    return (x > 0 ? '+' : '') + (100 * x).toFixed(1) + '%p';
  }
  function heat() {
    clearTimeout(timer);
    $('heatBody').hidden = !source;
    $('heatDraw').hidden = !!source;
    if (!source) {
      $('heatNote').textContent = '입력판에 한 글자를 쓰면 두 모델의 히트맵을 볼 수 있습니다.';
      return;
    }
    $('heatNote').textContent =
      sourceName +
      ' · ' +
      (useHandwriting ? '현재 학습 설정' : '기본 모델') +
      ' · 4×4픽셀씩 가리고 각 모델이 고른 글자의 점수 변화를 잽니다. 두 지도는 같은 색상 척도를 씁니다.';
    const predict = x => coach.predictAt(taskKind(), x, at, useHandwriting);
    const pixels = transformInk(source, shape);
    const baseline = predict(pixels);
    const original = predict(source);
    const maps = ['a', 'b'].map(key => {
      const model = key.toUpperCase(),
        canvas = $('map' + model);
      $('answer' + model).textContent = model + '　' + quickAnswer(baseline[key]);
      $('original' + model).textContent = '원본 ' + quickAnswer(original[key]);
      $('change' + model).textContent = '';
      canvas.onpointermove = canvas.onpointerdown = null;
      paint(canvas, pixels, [], key, 1);
      return { canvas, key, model };
    });
    $('heatReadout').textContent = '점수 변화 계산 중';
    timer = setTimeout(() => {
      const cells = occlusion(pixels, predict, baseline);
      const scale = Math.max(0.00001, ...cells.flatMap(c => [Math.abs(c.a), Math.abs(c.b)]));
      function readCell(cell) {
        if (!cell) return;
        $('heatReadout').textContent =
          cell.y / 4 +
          1 +
          '행 ' +
          (cell.x / 4 + 1) +
          '열 가림　A ' +
          difference(-cell.a) +
          '　B ' +
          difference(-cell.b);
      }
      for (const { canvas, key, model } of maps) {
        paint(canvas, pixels, cells, key, scale);
        const peak = cells.reduce((p, c) => (Math.abs(c[key]) > Math.abs(p[key]) ? c : p));
        const text =
          Math.abs(peak[key]) < 0.0005
            ? '변화 0.05%p 미만'
            : peak.y / 4 + 1 + '행 ' + (peak.x / 4 + 1) + '열　' + difference(-peak[key]);
        $('change' + model).textContent = text;
        canvas.setAttribute('aria-label', model + ' 최대 변화 ' + text);
        canvas.onpointermove = canvas.onpointerdown = e => {
          const box = canvas.getBoundingClientRect(),
            n = Math.sqrt(cells.length);
          const x = Math.floor((n * (e.clientX - box.left)) / box.width),
            y = Math.floor((n * (e.clientY - box.top)) / box.height);
          readCell(cells[y * n + x]);
        };
      }
      $('heatReadout').textContent = '칸을 짚어 점수 변화 확인 · 최대 ±' + (scale * 100).toFixed(2) + '%p';
    }, 80);
  }

  const testKey = () => 'parallax.evaluation.v1.' + taskKind();
  let tests = [];
  $('testDraw').onclick = drawInput;
  function saveTests(next, message) {
    try {
      if (next.length) localStorage.setItem(testKey(), JSON.stringify(next));
      else localStorage.removeItem(testKey());
    } catch {
      $('testMessage').textContent =
        '저장 공간과 브라우저 설정을 확인하세요. 변경 사항을 저장하지 못했습니다.';
      return;
    }
    $('testMessage').textContent = message;
    effects();
  }
  $('addTest').onsubmit = e => {
    e.preventDefault();
    if (!writing || !ink || sampleName) return;
    const models = coach.evaluation(taskKind());
    const label = $('testLabel').value.trim().normalize('NFC');
    const data = models.personal.encode(ink);
    if (!models.labels.includes(label)) $('testMessage').textContent = models.errorText;
    else if (trainedImages(models).has(data))
      $('testMessage').textContent = '이미 학습에 사용한 글씨입니다. 새로 써 주세요.';
    else if (tests.some(t => t.data === data))
      $('testMessage').textContent = '이미 평가용으로 저장한 글씨입니다.';
    else saveTests([...tests, { label, data }], '평가용으로 저장했습니다.');
  };
  function effects() {
    $('testDraw').hidden = writing && !!ink && !sampleName;
    $('testDraw').textContent = writing ? '입력판으로 돌아가기' : '직접 그리기로 이동';
    const models = coach.evaluation(taskKind());
    const { personal, shared, enabled, busy, error, example, labels } = models;
    $('addTest').hidden = !writing || !ink || !!sampleName;
    if (writing && ink && !sampleName) $('testImage').replaceChildren(lessonPreview(ink));
    $('testLabel').placeholder = '정답 · ' + example;
    try {
      tests = JSON.parse(localStorage.getItem(testKey()) || '[]');
      if (
        !Array.isArray(tests) ||
        !tests.every(t => labels.includes(t.label) && personal.encode(personal.decode(t.data)) === t.data)
      )
        throw Error();
    } catch {
      tests = [];
      $('testMessage').textContent = '이 브라우저의 평가 기록을 읽을 수 없습니다.';
      $('addTest').hidden = true;
    }
    const { runs, n, trained } = evaluateHandwriting(models, tests, at);
    const common = shared
      ? lessonCount(shared.count)
      : busy
        ? '확인 중'
        : error
          ? '연결 실패'
          : enabled
            ? '미연결'
            : '꺼짐';
    $('testSummary').textContent =
      '개인 학습 ' +
      lessonCount(personal.count) +
      ' · 공동 학습 ' +
      common +
      (shared && error ? ' (이전 자료)' : '') +
      ' · 평가 ' +
      lessonCount(n) +
      ' · 중복 제외 ' +
      lessonCount(tests.length - n);
    $('testResults').replaceChildren(
      ...runs.map(run => {
        const row = document.createElement('tr');
        const name = document.createElement('th');
        name.textContent = run.name;
        row.append(name);
        for (const key of ['a', 'b']) {
          const cell = document.createElement('td');
          if (!run.predict || !n) cell.textContent = '—';
          else {
            cell.textContent = pct(run[key] / n);
            const detail = document.createElement('small');
            detail.textContent =
              run[key] +
              '/' +
              n +
              (run === runs[0] ? ' 정답' : ' · ' + difference((run[key] - runs[0][key]) / n));
            cell.append(detail);
          }
          row.append(cell);
        }
        return row;
      }),
    );
    $('testHint').textContent = n
      ? '각 조건을 따로 적용한 정답률과 기본 대비 차이입니다. 적용 스위치와 관계없이 저장된 학습 자료를 비교합니다. 자료가 없는 조건은 —로 표시합니다.'
      : '직접 쓴 평가 글씨가 필요합니다. 학습 자료와 픽셀이 같은 그림은 제외합니다.';
    $('testCount').textContent = '평가 기록 ' + lessonCount(tests.length);
    $('testClear').hidden = !tests.length;
    $('testClear').textContent = '평가 기록 지우기';
    $('testClear').onclick = () => {
      $('testClear').textContent = '한 번 더 누르면 삭제';
      $('testClear').onclick = () => saveTests([], '이 모드의 평가 기록을 지웠습니다.');
    };
    $('testList').replaceChildren(
      ...tests
        .map(({ data, label }, i) => {
          const item = document.createElement('div'),
            button = document.createElement('button');
          button.textContent = '삭제';
          button.setAttribute('aria-label', label + ' 평가 기록 삭제');
          button.onclick = () =>
            saveTests(
              tests.filter((_, j) => i !== j),
              '평가 글씨를 지웠습니다.',
            );
          item.append(
            lessonPreview(personal.decode(data)),
            label + (trained.has(data) ? ' · 제외' : ''),
            button,
          );
          return item;
        })
        .reverse(),
    );
  }
  function refreshAnalysis() {
    if (modal.open && (panel === 'effects' || (panel === 'heat' && useHandwriting))) update();
  }
  window.addEventListener('storage', e => {
    if (e.key === null || e.key === testKey() || e.key === 'parallax.personal.v1.' + taskKind())
      refreshAnalysis();
  });
  window.addEventListener('communitysync', refreshAnalysis);

  function update() {
    clearTimeout(timer);
    $('analysisScope').textContent =
      panel === 'mistakes' && isMulticlass
        ? view.title
        : blockMode
          ? '완성형'
          : isMulticlass
            ? '자모'
            : 'ㅁ · ㅇ';
    $('analysisRound').textContent = at + 1 + '회차';
    if (panel === 'mistakes') mistakes();
    if (panel === 'heat') heat();
    if (panel === 'effects') effects();
  }
  function show(next) {
    panel = next;
    for (const b of tabs) {
      const active = b.dataset.panel === panel;
      b.setAttribute('aria-pressed', active);
      $(b.dataset.panel).hidden = !active;
    }
    modal.scrollTop = 0;
    update();
  }
  tabs.forEach(b => (b.onclick = () => show(b.dataset.panel)));
  $('analysisEpoch').oninput = ev => {
    at = Number(ev.target.value) - 1;
    update();
  };
  modal.onclose = () => clearTimeout(timer);
  $('openAnalysis').onclick = () => {
    at = epoch;
    selected = glyph;
    pairs = null;
    $('analysisEpoch').value = at + 1;
    $('mistakeKind').value = 'all';
    source = writing ? ink : sample(glyph);
    sourceName = writing ? inkTitle() : name(glyph);
    useHandwriting = writing && !sampleName;
    resetShape();
    $('testLabel').value = writing ? $('truth').value : '';
    $('testMessage').textContent = '';
    show(writing ? (ink ? 'heat' : 'effects') : isMulticlass ? 'mistakes' : 'heat');
    dialog('analysis');
  };
}
