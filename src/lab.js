function setupAnalysis() {
  const modal = $('analysis');
  const tabs = Array.from($('analysisTabs').children);
  const names = ['둘 다 정답', 'A만 정답', 'B만 정답', '서로 다른 오답', '같은 오답'];
  let panel, at, selected, source, sourceName, ids, pairs, timer;

  let study;
  function launchStudy(input) {
    // 복원 중에는 기본 탭의 주소로 공유 링크나 방문 기록을 덮어쓰지 않는다.
    openAnalysis();
    if (input !== 'drawing') {
      at = readAddress(location).epoch;
      $('analysisEpoch').value = at + 1;
    }
    const query = new URLSearchParams(location.search);
    const index = query.get('sample');
    if (
      index &&
      /^\d+$/.test(index) &&
      (isMulticlass ? view.indices.includes(Number(index)) : Number(index) < 1025)
    ) {
      selected = Number(index);
      heatSource(selected);
    }
    if (heatIndex !== null && source) {
      resetShape(query);
      transformed = Object.values(shape).some(Boolean) ? transformInk(source, shape) : null;
    }
    if (['heat', 'mistakes', 'effects'].includes(input)) return show(input, query);
    show('study');
    study.launch(input);
  }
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
    if (writing || flat) chooseView('vol');
    select(j, selected);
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
  function showAccuracy() {
    $('partStats').hidden = !blockMode;
    if (!blockMode) return;
    $('partScope').textContent = view.title + ' · ' + (at + 1) + '회차 · 오답 필터 적용 전';
    $('partRows').replaceChildren(
      ...syllableAccuracy(view, at).map(row => {
        const tr = document.createElement('tr');
        const header = document.createElement('th');
        header.scope = 'row';
        header.textContent = row.name;
        tr.append(header);
        for (const key of ['a', 'b']) {
          const cell = document.createElement('td');
          cell.textContent = row.n ? ((100 * row[key]) / row.n).toFixed(2) + '%' : '—';
          const count = document.createElement('small');
          count.textContent = formatCount(row[key]) + ' / ' + formatCount(row.n);
          cell.append(count);
          tr.append(cell);
        }
        return tr;
      }),
    );
  }
  function mistakes(query) {
    if (query) {
      const preview = query.get('preview');
      if (preview && /^\d+$/.test(preview)) selected = Number(preview);
      const kind = $('mistakeKind');
      kind.value = query.get('mistake') || 'all';
      if (kind.selectedIndex < 0) kind.value = 'all';
    }
    showAccuracy();
    $('mistakeFilters').hidden = !isMulticlass;
    $('mistakeNote').textContent = isMulticlass
      ? '선택 범위의 검증 그림을 36회 동안 답이 자주 바뀐 순으로 봅니다. 같은 그림에서 나온 같은 오답은 한 번만 셉니다.'
      : 'ㅁ과 ㅇ 사이의 경계 표본에는 정답이 없습니다. 두 모델의 답이 갈린 그림만 봅니다.';
    if (blockMode) $('mistakeNote').textContent += ' 초성·중성·받침별로 묶었으며 · 표시는 받침 없음입니다.';
    if (!isMulticlass) return choose(frames[at].diff);
    const keep = query ? query.get('confusion') : pairs?.[$('mistakePair').selectedIndex]?.[0];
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
    syncPanel();
  };
  $('mistakePair').onchange = ev => {
    choose(pairs[ev.target.value][1]);
    syncPanel();
  };
  for (const [id, step] of [
    ['prevMistake', -1],
    ['nextMistake', 1],
  ]) {
    $(id).onclick = () => {
      selected = ids[(ids.indexOf(selected) + step + ids.length) % ids.length];
      showMistake();
      heatSource(selected);
      syncPanel();
    };
  }
  $('openScene').onclick = () => go(at);
  // 목록의 첫 오답은 미리보기다. 직접 이동하거나 히트맵 보기를 눌렀을 때만 대상을 바꾼다.
  let heatIndex, pickedCell, transformed;
  function heatSource(index) {
    if (heatIndex === index) return;
    heatIndex = index;
    transformed = null;
    pickedCell = null;
    useHandwriting = index === null && !sampleName;
    source = index === null ? ink : sample(index);
    sourceName = index === null ? inkTitle() : name(index);
    $('returnSource').hidden = index === (writing ? null : glyph) || (writing && !ink);
    $('returnSource').textContent = writing ? inkTitle() + ' 보기' : '처음 글자 보기';
    resetShape();
  }
  $('returnSource').onclick = () => {
    heatSource(writing ? null : glyph);
    heat();
    syncPanel();
  };
  $('openHeat').onclick = () => {
    if (selected == null) return;
    heatSource(selected);
    show('heat');
    syncPanel();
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
      transformed = null;
      shape[id] = Number(slider.value);
      value.textContent = slider.value + unit;
      heat();
      syncPanel();
    };
    sliders.push(query => {
      const n = Number(query?.get(id) ?? 0);
      const steps = n / step;
      const valid = n >= min && n <= max && Math.abs(steps - Math.round(steps)) < 1e-8;
      shape[id] = valid ? Number(n.toFixed(1)) : 0;
      slider.value = shape[id];
      value.textContent = shape[id] + unit;
    });
    field.append(label, slider, value);
    $('shapeControls').append(field);
  }
  function resetShape(query) {
    sliders.forEach(reset => reset(query));
  }

  // 원래 화면의 글자와 분석 중에 직접 고른 공개 표본을 구분한다.
  function withSample(url) {
    if (heatIndex == null) return url;
    const q = url.searchParams;
    if (writing || heatIndex !== glyph) q.set('sample', heatIndex);
    for (const [key, n] of Object.entries(shape)) if (n) q.set(key, n);
    if (transformed && panel === 'study' && $('unitInput').value === 'original') q.set('input', 'original');
    return url;
  }
  function syncPanel() {
    if (!modal.open) return;
    if (panel === 'study') return study.syncLocation();
    const url = new URL(experimentURL(panel === 'mistakes'));
    url.searchParams.set('study', panel);
    url.searchParams.set('epoch', at + 1);
    if (panel === 'mistakes') {
      // 목록에서 미리 보는 글자와 히트맵에 직접 보낸 글자는 다를 수 있다.
      const q = url.searchParams;
      if (selected != null) q.set('preview', selected);
      if (isMulticlass) {
        if ($('mistakeKind').value !== 'all') q.set('mistake', $('mistakeKind').value);
        const index = $('mistakePair').selectedIndex;
        if (index > 0) q.set('confusion', pairs[index][0]);
      }
    }
    syncErrorAddress(withSample(url).href);
  }
  $('shapeReset').onclick = () => {
    resetShape();
    heat();
    syncPanel();
  };

  let useHandwriting;
  function drawInput() {
    modal.close();
    chooseView('write');
  }
  $('heatDraw').onclick = drawInput;
  $('compareDrawing').onclick = () => {
    show('study');
    study.launch('drawing');
    syncPanel();
  };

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
    if (x && Math.abs(x) < 0.0005) return '0.05%p 미만 ' + (x > 0 ? '증가' : '감소');
    return (x > 0 ? '+' : '') + (100 * x).toFixed(1) + '%p';
  }
  function heat() {
    $('compareDrawing').hidden = !source || !blockMode;
    clearTimeout(timer);
    const restoring = useHandwriting && (coach.restoring || coach.restoreFailed);
    $('heatBody').hidden = !source || restoring;
    $('heatDraw').hidden = !!source || restoring;
    if (restoring) {
      $('heatNote').textContent = coach.restoreFailed
        ? '학습 기록 복원 실패 · 내 학습 기록에서 다시 시도하세요.'
        : '학습 기록 복원 중 · 복원이 끝나면 다시 계산합니다.';
      return;
    }
    if (!source) {
      $('heatNote').textContent = '입력판에 한 글자를 쓰면 두 모델의 히트맵을 볼 수 있습니다.';
      return;
    }
    $('heatNote').textContent =
      sourceName + ' · ' + (useHandwriting ? coach.predictionNote || '현재 학습 설정' : '기본 모델');
    const predict = x => coach.predictAt(taskKind(), x, at, useHandwriting);
    const changed = Object.values(shape).some(Boolean);
    const pixels = changed && transformed ? transformed : transformInk(source, shape);
    const baseline = predict(pixels);
    transformed = changed ? pixels : null;
    const original = transformed ? predict(source) : baseline;
    paint($('beforeInk'), source, [], null, 1);
    paint($('afterInk'), pixels, [], null, 1);
    const area = $('heatMaps');
    area.classList.remove('hasCell');
    const maps = ['a', 'b'].map(key => {
      const model = key.toUpperCase(),
        canvas = $('map' + model);
      $('answer' + model).textContent = model + '　' + quickAnswer(baseline[key]);
      $('original' + model).textContent = '원본 ' + quickAnswer(original[key]);
      $('change' + model).textContent = '';
      canvas.onpointermove = canvas.onpointerdown = canvas.onkeydown = null;
      paint(canvas, pixels, [], key, 1);
      return { canvas, key, model };
    });
    $('heatReadout').textContent = '점수 변화 계산 중';
    timer = setTimeout(() => {
      if (useHandwriting && coach.restoring) return heat();
      const cells = occlusion(pixels, predict, baseline);
      const maximum = Math.max(...cells.flatMap(c => [Math.abs(c.a), Math.abs(c.b)]));
      const scale = maximum || 1;
      const n = Math.sqrt(cells.length);
      area.style.setProperty('--cell', 100 / n + '%');
      function readCell(index) {
        pickedCell = index;
        area.classList.toggle('hasCell', index !== null);
        if (index === null) {
          $('heatReadout').textContent =
            '칸을 짚어 비교 · 최대 ' +
            (maximum > 0 && maximum < 0.0001 ? '0.01%p 미만' : '±' + (maximum * 100).toFixed(2) + '%p');
          return;
        }
        const cell = cells[index],
          row = cell.y / 4,
          col = cell.x / 4;
        area.style.setProperty('--col', col);
        area.style.setProperty('--row', row);
        $('heatReadout').textContent =
          row + 1 + '행 ' + (col + 1) + '열 가림　A ' + difference(-cell.a) + '　B ' + difference(-cell.b);
      }
      const clamp = x => Math.min(n - 1, Math.max(0, x));
      function point(event) {
        const box = event.currentTarget.getBoundingClientRect();
        const x = clamp(Math.floor((n * (event.clientX - box.left)) / box.width));
        const y = clamp(Math.floor((n * (event.clientY - box.top)) / box.height));
        readCell(y * n + x);
      }
      function move(event) {
        const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
          event.key
        ];
        if (!delta) return;
        event.preventDefault();
        const i = pickedCell ?? Math.floor(cells.length / 2);
        readCell(clamp(Math.floor(i / n) + delta[1]) * n + clamp((i % n) + delta[0]));
      }
      for (const { canvas, key, model } of maps) {
        paint(canvas, pixels, cells, key, scale);
        const peak = cells.reduce((p, c) => (Math.abs(c[key]) > Math.abs(p[key]) ? c : p));
        const text =
          Math.abs(peak[key]) < 0.0005
            ? '변화 0.05%p 미만'
            : peak.y / 4 + 1 + '행 ' + (peak.x / 4 + 1) + '열　' + difference(-peak[key]);
        $('change' + model).textContent = text;
        canvas.setAttribute('aria-label', model + ' 최대 변화 ' + text + ' · 방향키로 칸 이동');
        canvas.onpointermove = canvas.onpointerdown = point;
        canvas.onkeydown = move;
      }
      readCell(pickedCell);
    }, 80);
  }

  const testKey = () => 'parallax.evaluation.v1.' + taskKind();
  let archivedTest;
  let tests = [],
    evaluation,
    storedTests,
    damaged = false,
    restoreFailed = false,
    waiting = false;
  const message = text => {
    $('testMessage').textContent = text;
  };
  function rawDownload(raw) {
    download(new Blob([raw], { type: 'text/plain' }), taskKind() + '-evaluation-original.txt');
  }
  $('testRaw').onclick = () => rawDownload(storedTests);
  $('testRetry').onclick = () => {
    message('');
    effects();
  };
  function confirmRecovery(next) {
    const original = storedTests;
    message('');
    $('testRecoveryNote').textContent = next.length
      ? '백업의 평가 기록 ' + lessonCount(next.length) + '로 교체합니다.'
      : '손상된 평가 기록을 별도로 보관하고 빈 목록으로 시작합니다.';
    $('testConfirm').hidden = false;
    $('testConfirm').onclick = () => {
      if (!damaged || storedTests !== original) return;
      saveTests(next, '원본을 별도로 보관하고 평가 기록을 복구했습니다.', true);
    };
    $('testConfirm').focus();
  }
  $('testReset').onclick = () => confirmRecovery([]);
  $('testBackup').onclick = () => downloadRecords('evaluation', taskKind(), tests);
  $('testRestore').onclick = () => $('testFile').click();
  $('testFile').onchange = async ev => {
    const [file] = ev.target.files;
    ev.target.value = '';
    if (!file) return;
    const kind = taskKind();
    const original = storedTests;
    $('testConfirm').hidden = true;
    $('testRecoveryNote').textContent = '';
    try {
      if (file.size > 12 * 1024 * 1024) throw Error('size');
      const json = await file.text();
      if (!modal.open || panel !== 'effects' || kind !== taskKind() || $('testRestore').disabled) return;
      if (original !== storedTests) return message('평가 기록이 바뀌었습니다. 백업을 다시 선택하세요.');
      const { personal, labels } = coach.evaluation(kind);
      const plan = mergeRecords(json, 'evaluation', kind, personal, labels, tests);
      chooseRecords(plan, personal, 'evaluation', ({ entries, added, changed }) => {
        if (!modal.open || panel !== 'effects' || kind !== taskKind() || original !== storedTests)
          return message('평가 기록이 바뀌었습니다. 백업을 다시 선택하세요.');
        if (damaged && !entries.length) return message('평가 백업에 글씨가 없습니다.');
        if (damaged) return confirmRecovery(entries);
        if (!added && !changed) message('이미 평가 기록에 있는 글씨입니다.');
        else
          saveTests(entries, '평가 기록 추가 ' + lessonCount(added) + ' · 정답 변경 ' + lessonCount(changed));
      });
    } catch (err) {
      if (err.message === 'mode') message('백업을 만든 모드에서 불러오세요.');
      else if (err.message === 'size') message('12MB 이하인 평가 백업을 선택하세요.');
      else message('Parallax 평가 백업 파일을 확인하세요. 학습 백업은 사용할 수 없습니다.');
    }
  };

  function editTest(index, models) {
    const { data, x, label } = evaluation.records[index];
    editAnswer('평가 정답 수정', x, label, models.labels, models.errorText, value => {
      const record = evaluation.records[index];
      if (record?.data !== data || record.label !== label) {
        message('기록이 바뀌었습니다. 다시 선택하세요.');
        return;
      }
      const next = tests.slice();
      next[index] = { data, label: value };
      saveTests(next, '평가 정답을 ‘' + value + '’으로 수정했습니다.');
    });
  }
  $('testDraw').onclick = drawInput;
  $('resolveTests').onclick = () => {
    if (!evaluation?.conflicts) return;
    const original = storedTests,
      kind = taskKind();
    const plan = planLessonMerge([], tests, null, evaluation.answers);
    const { personal } = coach.evaluation(kind);
    chooseRecords(plan, personal, 'storedEvaluation', ({ entries }) => {
      if (!modal.open || panel !== 'effects' || kind !== taskKind() || original !== storedTests)
        return message('평가 기록이 바뀌었습니다. 목록을 다시 확인하세요.');
      saveTests(entries, '선택한 정답으로 평가 기록을 정리했습니다.', false, true);
    });
  };
  function saveTests(next, success, recover = false, resolving = false) {
    if (evaluation?.conflicts && !resolving) return;
    if (damaged !== recover || !$('testRetry').hidden) return;
    try {
      if (localStorage.getItem(testKey()) !== storedTests) {
        message('다른 탭에서 기록이 바뀌었습니다. 목록을 확인하고 다시 시도하세요.');
        effects();
        return;
      }
      if (
        recover &&
        (archivedTest?.key !== testKey() ||
          archivedTest.raw !== storedTests ||
          localStorage.getItem(archivedTest.archive) !== storedTests)
      ) {
        const archive = archiveOriginal(testKey(), storedTests);
        archivedTest = { key: testKey(), raw: storedTests, archive };
      }
      if (next.length) localStorage.setItem(testKey(), JSON.stringify(next));
      else localStorage.removeItem(testKey());
    } catch {
      $('testMessage').textContent =
        '저장 공간과 브라우저 설정을 확인하세요. 변경 사항을 저장하지 못했습니다.';
      return;
    }
    archivedTest = null;
    message(success);
    effects();
  }
  $('addTest').onsubmit = e => {
    e.preventDefault();
    if (!writing || !ink || sampleName || waiting || damaged) return;
    const models = coach.evaluation(taskKind());
    if (models.restoring || (models.busy && !models.shared)) return effects();
    const label = $('testLabel').value.trim().normalize('NFC');
    const data = models.personal.encode(ink);
    if (!models.labels.includes(label)) $('testMessage').textContent = models.errorText;
    else if (trainedImages(models).has(data))
      $('testMessage').textContent = '이미 학습에 사용한 글씨입니다. 새로 써 주세요.';
    else if (evaluation.records.some(t => t.data === data))
      $('testMessage').textContent = '이미 평가용으로 저장한 글씨입니다.';
    else saveTests([...tests, { label, data }], '평가용으로 저장했습니다.');
  };
  $('retryCommunity').onclick = () => {
    coach.retryCommunity(taskKind());
    effects();
  };
  function effects() {
    const list = $('testList');
    const shown = Math.max(24, list.children.length);
    const offset = list.scrollTop;
    const position = modal.scrollTop;
    $('testDraw').hidden = writing && !!ink && !sampleName;
    $('testDraw').textContent = writing ? '입력판으로 돌아가기' : '직접 그리기로 이동';
    const models = coach.evaluation(taskKind());
    const { personal, shared, busy, error, example, labels } = models;
    $('addTest').hidden = !writing || !ink || !!sampleName;
    if (writing && ink && !sampleName) $('testImage').replaceChildren(lessonPreview(ink));
    $('testLabel').placeholder = '정답 · ' + example;
    waiting =
      models.restoring ||
      (models.communityProgress
        ? '공동 학습 적용 중 ' + models.communityProgress
        : busy && !shared
          ? '공동 학습 기록 확인 중'
          : '');
    const issue = models.personalProblem;
    restoreFailed = issue === 'restore';
    if (restoreFailed) waiting = '학습 기록 복원 실패';
    $('personalWarning').hidden = !issue;
    $('personalWarning').textContent = restoreFailed
      ? '개인 학습 기록을 적용하지 못해 평가를 중단했습니다. 직접 그리기에서 내 학습 기록을 열어 다시 시도하세요.'
      : !issue
        ? ''
        : (issue === 'corrupt' || issue === 'read' || issue === 'answers'
            ? '개인 학습 기록을 모두 읽지 못해 학습한 글씨가 평가에 포함될 수 있습니다.'
            : '이 탭의 개인 학습 기록이 저장된 내용과 다릅니다.') +
          ' 내 학습 기록에서 확인할 때까지 임시 결과로 표시합니다.';
    $('testConnection').hidden = !error;
    $('retryCommunity').disabled = !!busy;
    $('testWarning').textContent = !error
      ? ''
      : shared
        ? '이전 공동 자료로 계산한 임시 결과입니다. 최신 글씨와 중복될 수 있습니다.'
        : '공동 자료를 확인하지 못했습니다. 중복 글씨가 포함될 수 있어 결과는 임시로 표시합니다.';
    damaged = false;
    $('testRetry').hidden = $('testRecovery').hidden = $('testArchive').hidden = true;
    const old = storedTests;
    storedTests = undefined;
    try {
      storedTests = localStorage.getItem(testKey());
      tests = storedTests === null ? [] : JSON.parse(storedTests);
      if (!Array.isArray(tests) || !tests.every(t => labels.includes(t.label))) throw Error();
      evaluation = createEvaluation(models, tests);
      tests = evaluation.records.map(({ data, label }) => ({ data, label }));
    } catch {
      tests = [];
      evaluation = createEvaluation(models, []);
      damaged = typeof storedTests === 'string';
      $('testRecovery').hidden = !damaged;
      $('testRetry').hidden = damaged;
      if (!damaged) message('브라우저의 저장 권한을 확인한 후 다시 시도하세요.');
      $('addTest').hidden = true;
    }
    if (old !== storedTests || !damaged) {
      $('testConfirm').hidden = true;
      $('testConfirm').onclick = null;
      $('testRecoveryNote').textContent = '';
    }
    const count = evaluation.conflicts;
    $('testConflicts').hidden = !count;
    $('testConflictNote').textContent = count
      ? '정답이 여러 개인 글씨 ' +
        lessonCount(count) +
        '를 평가에서 뺐습니다. 사용할 정답을 고르면 다시 계산합니다.'
      : '';
    if (count) $('addTest').hidden = true;
    $('testRestore').disabled = !!count || !$('testRetry').hidden;
    $('testOriginalList').hidden = true;
    if ($('testRetry').hidden) {
      originalPicker(
        testKey(),
        $('testOriginalList'),
        $('testArchive'),
        [],
        (raw, stamp) =>
          download(new Blob([raw], { type: 'text/plain' }), taskKind() + '-evaluation-' + stamp + '.txt'),
        message,
      );
    }
    if (waiting) $('addTest').hidden = true;
    const n = evaluation.n;
    const common = shared
      ? lessonCount(shared.count) + (models.local ? ' (이전 로컬 자료)' : '')
      : busy
        ? '확인 중'
        : error
          ? '연결 실패'
          : models.local
            ? '로컬'
            : '미연결';
    $('testSummary').textContent =
      (issue || error ? '임시 결과 · ' : '') +
      '개인 ' +
      lessonCount(personal.count) +
      ' · 공동 ' +
      common +
      (shared && error ? ' (이전 자료)' : '') +
      ' · 평가 ' +
      lessonCount(n) +
      ' · 제외 ' +
      lessonCount(tests.length - n);
    $('testHint').textContent = n
      ? '같은 글씨의 정답률과 기본 대비 차이입니다. 적용 스위치와 관계없이 저장된 학습 자료를 비교합니다. 자료가 없는 조건은 —로 표시합니다.'
      : '직접 쓴 평가 글씨가 필요합니다. 학습 자료와 픽셀이 같은 그림은 제외합니다.';
    if (count && !n) $('testHint').textContent = '정답이 정해지고 학습에 쓰이지 않은 글씨만 평가합니다.';
    if (damaged) $('testHint').textContent = '원본을 보관할 공간이 부족하면 기존 기록을 그대로 유지합니다.';
    $('testCount').textContent = damaged ? '평가 기록 복구 필요' : '평가 기록 ' + lessonCount(tests.length);
    $('testBackup').disabled = !tests.length;
    $('testClear').hidden = !tests.length || !!count;
    $('testClear').textContent = '평가 기록 지우기';
    $('testClear').onclick = () => {
      $('testClear').textContent = '한 번 더 누르면 삭제';
      $('testClear').onclick = () => saveTests([], '이 모드의 평가 기록을 지웠습니다.');
    };
    list.replaceChildren();
    let end = tests.length;
    function more(limit) {
      const start = Math.max(0, end - limit);
      while (end > start) {
        const i = --end;
        const { x, label, excluded, conflict } = evaluation.records[i];
        const item = document.createElement('div'),
          button = document.createElement('button');
        button.textContent = '삭제';
        button.setAttribute('aria-label', label + ' 평가 기록 삭제');
        button.onclick = () =>
          saveTests(
            tests.filter((_, j) => i !== j),
            '평가 글씨를 지웠습니다.',
          );
        const edit = document.createElement('button');
        edit.textContent = '수정';
        edit.setAttribute('aria-label', label + ' 평가 정답 수정');
        edit.onclick = () => editTest(i, models);
        edit.disabled = button.disabled = !!count;
        item.append(
          lessonPreview(x),
          label + (conflict ? ' · 정답 확인' : excluded ? ' · 제외' : ''),
          edit,
          button,
        );
        if (!excluded && !count && !waiting) {
          const share = document.createElement('button');
          share.textContent = '공개';
          share.setAttribute('aria-label', label + ' 평가용 공개 제출');
          const entry = tests[i];
          share.onclick = () => openPublicTest(taskKind(), entry);
          item.append(share);
        }
        list.append(item);
      }
      $('moreTests').hidden = !end;
    }
    $('moreTests').onclick = () => more(24);
    more(shown);
    scoreTests();
    list.scrollTop = offset;
    modal.scrollTop = position;
  }

  function scoreTests(sliding = false) {
    clearTimeout(timer);
    const table = $('testTable');
    if (waiting) {
      table.setAttribute('aria-busy', String(!restoreFailed));
      $('testProgress').textContent = waiting;
      $('testSummary').textContent = restoreFailed ? '평가 중단' : '학습에 쓴 글씨를 확인하고 있습니다.';
      $('testResults').replaceChildren();
      return;
    }
    const job = evaluation.score(at);
    const n = evaluation.n;
    function calculate() {
      const start = performance.now();
      do {
        const step = job.next();
        if (step.done) {
          renderScores(step.value, n);
          table.removeAttribute('aria-busy');
          $('testProgress').textContent = '';
          return;
        }
      } while (performance.now() - start < 6);
      timer = setTimeout(calculate, 0);
    }
    table.setAttribute('aria-busy', 'true');
    $('testProgress').textContent = at + 1 + '회차 계산 중';
    if (sliding) timer = setTimeout(calculate, 65);
    else calculate();
  }

  function renderScores(runs, n) {
    $('testResults').replaceChildren(
      ...runs.map(run => {
        const row = document.createElement('tr');
        const name = document.createElement('th');
        name.textContent = run.name;
        row.append(name);
        for (const key of ['a', 'b', 'ensemble']) {
          const cell = document.createElement('td');
          if (!run.enabled || !n) cell.textContent = '—';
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
  }
  function refreshAnalysis() {
    if (modal.open && (panel === 'effects' || (panel === 'heat' && useHandwriting))) update();
  }
  window.addEventListener('storage', e => {
    if (e.key === null || e.key === testKey() || e.key === 'parallax.personal.v1.' + taskKind())
      refreshAnalysis();
  });
  window.addEventListener('communitysync', refreshAnalysis);
  window.addEventListener('lessonsync', refreshAnalysis);
  window.addEventListener('communityprogress', ({ detail }) => {
    if (!restoreFailed && modal.open && panel === 'effects' && detail.kind === taskKind()) {
      waiting = '공동 학습 적용 중 ' + detail.text;
      if (detail.done === 0) {
        $('addTest').hidden = true;
        scoreTests();
      } else $('testProgress').textContent = waiting;
    }
  });
  window.addEventListener('lessonprogress', ({ detail }) => {
    if (modal.open && panel === 'effects' && detail.kind === taskKind())
      $('testProgress').textContent = detail.text;
  });

  function update(query) {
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
    if (panel === 'mistakes') mistakes(query);
    if (panel === 'heat') heat();
    if (panel === 'effects') effects();
    if (panel === 'study') {
      study ??= createStudy(withSample);
      study.render(at, source, sourceName, transformed);
    }
  }
  function show(next, query) {
    panel = next;
    for (const b of tabs) {
      const active = b.dataset.panel === panel;
      b.setAttribute('aria-pressed', active);
      $(b.dataset.panel).hidden = !active;
    }
    modal.scrollTop = 0;
    update(query);
  }
  tabs.forEach(
    b =>
      (b.onclick = () => {
        show(b.dataset.panel);
        syncPanel();
      }),
  );
  $('analysisEpoch').oninput = ev => {
    at = Number(ev.target.value) - 1;
    if (panel === 'effects') {
      $('analysisRound').textContent = at + 1 + '회차';
      scoreTests(true);
    } else update();
    syncPanel();
  };
  modal.onclose = () => {
    if (modal.open) return;
    const query = new URLSearchParams(location.search);
    if (
      !modal.dataset.navigating &&
      (query.has('study') || query.has('compare')) &&
      lastAddress === location.href
    ) {
      if (history.state?.returnToMain) history.back();
      else syncAddress();
    }
    study?.close();
    clearTimeout(timer);
    evaluation = null;
    storedTests = undefined;
    $('testConfirm').onclick = $('testArchive').onclick = null;
    $('editTestForm').onsubmit = null;
    $('moreTests').onclick = null;
    $('testList').replaceChildren();
  };
  function openAnalysis() {
    delete modal.dataset.navigating;
    at = epoch;
    selected = glyph;
    pairs = null;
    $('analysisEpoch').value = at + 1;
    $('mistakeKind').value = 'all';
    panel = null;
    heatIndex = undefined;
    heatSource(writing ? null : glyph);
    $('testLabel').value = writing ? $('truth').value : '';
    $('testMessage').textContent = '';
    show(writing ? (ink ? 'heat' : 'effects') : isMulticlass ? 'mistakes' : 'heat');
    dialog('analysis');
  }
  $('openAnalysis').onclick = () => {
    openAnalysis();
    syncPanel();
  };
  return launchStudy;
}
