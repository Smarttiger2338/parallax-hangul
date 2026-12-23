function createCoach({ tasks, redraw, format, custom }) {
  const get = id => document.getElementById(id);
  const input = get('truth'),
    submit = get('teachNow'),
    apply = get('applyFeedback');
  const cache = new Map(),
    prefix = 'parallax.personal.v1.';
  let current = null,
    active = false,
    isExample = false,
    image = null,
    rows = null,
    previous = null;
  const community = createCommunity({
    tasks,
    custom,
    history: () => get('manageLessons').click(),
    changed: () => {
      previous = null;
      get('lessonResult').hidden = true;
      if (active && current) redraw();
    },
  });

  function status(message = '') {
    get('lessonMessage').textContent = message;
    get('lessonMessage').hidden = !message;
    if (message) get('coach').scrollTop = 0;
  }

  function clearReport() {
    previous = null;
    status();
    get('lessonResult').hidden = true;
  }

  function progressText(state) {
    return state.job ? '학습 기록 복원 중 ' + state.job.done + ' / ' + state.job.entries.length : '';
  }

  function updateProgress(state) {
    if (state === current) {
      get('restoreProgress').textContent = progressText(state);
      get('lessonTools').inert = !!state.job;
      if (state.job) get('manageLessons').textContent = progressText(state);
    }
    if (get('analysis').open && state.job)
      window.dispatchEvent(
        new CustomEvent('lessonprogress', { detail: { kind: state.kind, text: progressText(state) } }),
      );
  }

  function failedRestore(state, entries) {
    state.failed = entries;
    if (state === current && active) {
      clearReport();
      if (!state.job && get('lessons').open) {
        get('backupMessage').textContent = '';
        showHistory();
      }
    }
  }

  // 복원 중에는 기존 모델을 보관하고, 마지막으로 요청한 작업이 끝나야 교체한다.
  function rebuild(state, entries, action, message = '', mergeSource) {
    state.job?.controller.abort();
    state.job = null;
    state.failed = null;
    state.revision = (state.revision || 0) + 1;
    // 작은 목록은 모델을 워커에 복사하는 비용이 더 크다.
    if (entries.length < 12) {
      try {
        state.adapter.restore(entries);
        return true;
      } catch {
        if (action === 'edit') save(state, mergeSource, entries);
        failedRestore(state, entries);
        return false;
      }
    }
    // 정답은 모델 계산과 독립적이다. 화면을 나가거나 설정을 바꿔도 수정 내용을 잃지 않게 먼저 저장한다.
    if (action === 'edit') {
      save(state, mergeSource, entries);
      action = 'train';
    }
    const job = { entries, action, message, controller: new AbortController(), done: 0 };
    state.job = job;
    const progress = n => {
      if (state.job !== job) return;
      job.done = n;
      updateProgress(state);
    };
    progress(0);
    restoreFeedback(state.kind, tasks[state.kind], entries, progress, job.controller.signal)
      .then(
        adapter => {
          if (state.job !== job) return;
          state.adapter = adapter;
          state.failed = null;
        },
        () => {
          if (state.job !== job) return;
          // 형식 검사를 통과한 원본은 계산 실패로 손상 처리하지 않는다.
          failedRestore(state, entries);
          job.message = '학습 기록을 적용하지 못했습니다. 내 학습 기록에서 다시 시도하세요.';
        },
      )
      .finally(() => {
        if (state.job !== job) return;
        state.job = null;
        updateProgress(state);
        if (state === current && active) {
          if (job.message) {
            const result = state.pending || state.problem ? warning() : job.message;
            status(result);
            get('backupMessage').textContent = result;
          }
          redraw();
          if (get('lessons').open) showHistory();
        }
        window.dispatchEvent(new Event('lessonsync'));
      });
    return false;
  }

  function stateFor(kind) {
    let state = cache.get(kind);
    if (!state) {
      const { labels, classify } = tasks[kind];
      const adapter = createFeedback(kind, labels, classify);
      state = { adapter, key: prefix + kind, kind, applied: true, pending: false, originals: new Set() };
      cache.set(kind, state);
      read(state);
    } else if (state.reload) {
      state.reload = false;
      read(state);
    }
    if (state.retrain) {
      // 새 기본 모델이 준비된 뒤에만 보정값을 다시 계산한다.
      const interrupted = state.interrupted;
      state.interrupted = null;
      state.retrain = false;
      rebuild(
        state,
        interrupted?.entries ?? state.failed ?? state.adapter.serialize(),
        interrupted?.action ?? 'train',
        interrupted?.message,
      );
    }
    return state;
  }

  function protect(state, raw) {
    if (typeof raw === 'string') state.originals.add(raw);
    state.problem = 'corrupt';
  }

  function decodeRecords(state, raw, answers) {
    return normalizeRecords(
      raw === null ? [] : JSON.parse(raw),
      state.adapter,
      tasks[state.kind].labels,
      answers,
    );
  }

  function conflict(state) {
    state.problem = 'conflict';
    state.badRemote = undefined;
    try {
      const raw = localStorage.getItem(state.key);
      try {
        decodeRecords(state, raw);
      } catch {
        state.originals.add(raw);
        state.badRemote = raw;
      }
    } catch {
      // 저장 권한이 돌아오면 비교할 때 다시 읽는다.
    }
  }

  function archive(state) {
    for (const raw of state.originals) {
      archiveOriginal(state.key, raw);
      state.originals.delete(raw);
    }
  }

  function read(state) {
    try {
      state.raw = localStorage.getItem(state.key);
    } catch {
      state.problem = 'read';
      return;
    }
    const answers = new Map();
    let entries;
    try {
      entries = decodeRecords(state, state.raw, answers);
    } catch {
      protect(state, state.raw);
      return;
    }
    // 정답이 하나로 정해진 글씨만 적용하고 선택이 끝날 때까지 저장본은 그대로 둔다.
    const ready = entries.filter(entry => answers.get(entry.data).size === 1);
    state.problem = ready.length === entries.length ? null : 'answers';
    rebuild(state, ready, 'read');
    state.retrain = false;
  }

  function save(state = current, mergeSource, entries = state.adapter.serialize()) {
    if (mergeSource) {
      state.raw = mergeSource.raw;
      state.problem = null;
    }
    const { key } = state;
    state.pending = true;
    if (['corrupt', 'conflict', 'answers'].includes(state.problem)) return;
    try {
      const raw = localStorage.getItem(key);
      // 처음부터 읽지 못했던 빈 저장소와, 마지막 확인 후 다른 탭에서 지운 기록을 구분한다.
      if (state.raw === undefined && state.problem === 'read' && raw === null) state.raw = null;
      if (raw !== state.raw) {
        conflict(state);
        return;
      }
      const next = entries.length ? JSON.stringify(entries) : null;
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      state.raw = next;
      state.problem = null;
      state.pending = false;
    } catch {
      if (state.problem !== 'read') state.problem = 'write';
    }
  }

  const warnings = {
    answers:
      '같은 글씨에 정답이 여러 개 있어 해당 글씨의 학습을 보류했습니다. 내 학습 기록에서 정답을 선택하세요.',
    read: '기록을 읽지 못했습니다. 브라우저의 저장 권한을 확인하세요.',
    corrupt: '손상된 기록을 보호하고 있습니다. 원본을 내려받을 수 있습니다.',
    conflict: '저장된 기록이 바뀌어 덮어쓰지 않았습니다. 다른 탭과 기록을 비교하거나 이 탭을 백업하세요.',
    write: '저장되지 않았습니다. 저장 공간을 확인한 뒤 다시 시도하세요.',
  };
  function warning() {
    const damaged = current.originals.size && current.problem !== 'corrupt';
    return (
      (current.pending ? '변경 사항은 이 탭에만 있습니다. ' : '') +
      (damaged ? warnings.corrupt + ' ' : '') +
      (current.badRemote !== undefined
        ? '다른 탭의 기록이 손상되어 합칠 수 없습니다. 원본을 보관한 뒤 이 탭의 기록으로 복구할 수 있습니다.'
        : warnings[current.problem] || '') +
      (current.failed ? ' 학습 기록을 적용하지 못했습니다. 다시 시도하세요.' : '')
    );
  }

  function controls() {
    const { adapter, kind, applied, problem } = current;
    const enabled = !!rows && !isExample && !current.job && !current.failed && problem !== 'answers';
    get('manageLessons').disabled = !!current.job;
    get('chooseLesson').disabled = !!current.job || !!current.failed || !adapter.count;
    apply.disabled = !!current.job || !!current.failed;
    submit.disabled = !enabled;
    input.disabled = !enabled;
    input.placeholder = tasks[kind].example;
    get('manageLessons').textContent = '내 학습 기록 ' + lessonCount(current.failed?.length ?? adapter.count);
    apply.checked = applied;
    get('applyWrap').hidden = isExample || !!current.failed || !adapter.count;
    updateProgress(current);
    get('chooseLesson').textContent = current.failed
      ? '학습 기록 복원 필요'
      : adapter.count
        ? '내 학습 기록에서 선택 · ' + lessonCount(adapter.count)
        : '공유할 글씨 없음';
    const hint = get('lessonHint');
    hint.className = problem || current.failed ? 'lessonWarning' : '';
    if (current.job) hint.textContent = '복원이 끝나면 판정을 갱신합니다.';
    else if (problem || current.failed) hint.textContent = warning();
    else if (isExample) hint.textContent = '직접 쓴 글씨만 학습할 수 있습니다.';
    else hint.textContent = '내 학습 기록은 이 브라우저에만 저장됩니다.';
  }

  // 획 배열은 예시를 보거나 이전 글씨로 돌아와도 유지된다. 입력값은 이 탭에서만 보관한다.
  const answers = new WeakMap();
  let draft;

  function rememberAnswer(value, data) {
    if (!draft) return;
    const labels = answers.get(draft) ?? {};
    labels[current.kind] = { value, data };
    answers.set(draft, labels);
  }

  // 획을 취소해 원본으로 돌아올 수 있으므로 다른 그림을 그리는 동안에도 연결은 보관한다.
  function draftAnswer(strokes, kind, pixels) {
    const answer = answers.get(strokes)?.[kind];
    if (!answer?.data) return answer?.value ?? '';
    const state = cache.get(kind);
    const x = pixels === undefined ? tasks[kind].pixels(strokes) : pixels;
    if (!x || state.adapter.encode(x) !== answer.data) return answer.value;
    // 충돌 중에는 이 탭의 목록을 따른다. 삭제 후 다시 등록해도 같은 픽셀을 찾을 수 있게 한다.
    if (!state.job) {
      const label = state.failed
        ? state.failed.find(entry => entry.data === answer.data)?.label
        : state.adapter.labelFor(answer.data);
      answer.value = label ?? '';
    }
    return answer.value;
  }

  function classify(kind, x, example, strokes) {
    active = true;
    if (current?.kind !== kind) clearReport();
    const next = !example && strokes?.length ? strokes : null;
    if (strokes && !strokes.length) answers.delete(strokes);
    const changed = draft !== next || current?.kind !== kind;
    current = stateFor(kind);
    draft = next;
    if (changed || answers.get(draft)?.[kind]?.data) {
      const value = draftAnswer(draft, kind, x);
      if (input.value !== value) input.value = value;
    }
    image = x;
    isExample = !!example;
    rows = null;
    const shared = community.select(kind);
    if (image && !current.job && (isExample || !current.failed)) {
      if (isExample) rows = tasks[kind].classify(image);
      else if (current.applied) rows = current.adapter.predict(image, shared);
      else rows = shared ? shared.predict(image) : tasks[kind].classify(image);
    }
    controls();
    return rows;
  }

  function summary(p) {
    if (typeof p === 'number') return binaryLabel(p) + ' ' + format(Math.max(p, 1 - p));
    return p.label + ' ' + format(p.score);
  }

  function report(epoch) {
    if (!previous || !rows) return;
    get('lessonResult').hidden = false;
    get('lessonTitle').textContent = epoch + 1 + '회차 · 학습 전 → 후';
    get('lessonEnsemble').textContent =
      summary(ensembleAnswer(previous[epoch])) + ' → ' + summary(ensembleAnswer(rows[epoch]));
    for (const key of ['a', 'b']) {
      get('lesson' + key).textContent = summary(previous[epoch][key]) + ' → ' + summary(rows[epoch][key]);
    }
  }
  input.oninput = () => {
    clearReport();
    get('coach').scrollTop = 0;
    if (!draft || !image) return;
    // 저장된 정답과 다른 내용을 입력 중이라면 다른 탭의 수정으로 덮어쓰지 않는다.
    const data = current.adapter.encode(image);
    rememberAnswer(input.value, current.adapter.labelFor(data) === input.value ? data : null);
  };
  get('teachForm').onsubmit = ev => {
    ev.preventDefault();
    if (!active || !rows || isExample || current.job || current.failed || current.problem === 'answers')
      return;
    const label = input.value.trim().normalize('NFC'),
      task = tasks[current.kind];
    if (!task.labels.includes(label)) {
      status(task.error);
      input.focus();
      input.select();
      return;
    }
    const { adapter } = current;
    previous = current.applied ? rows : null;
    get('lessonResult').hidden = !previous;
    rememberAnswer(label, adapter.encode(image));
    const replaced = adapter.teach(image, label, records =>
      rebuild(current, records, 'edit', '‘' + label + '’ 정답 수정 완료'),
    );
    if (current.job || current.failed) {
      status(progressText(current) || warning());
      redraw();
      return;
    }
    if (replaced === null) {
      previous = null;
      get('lessonResult').hidden = true;
      if (current.pending && current.problem === 'write') {
        save();
        redraw();
      }
      status(
        personalProblem(current) || current.pending
          ? warning()
          : '같은 글씨와 정답이 이미 저장되어 있습니다.',
      );
      controls();
      return;
    }
    save();
    if (current.problem) status(warning());
    else if (!current.applied) status('정답 저장 완료 · 내 학습 기록 적용 꺼짐');
    else status('‘' + label + '’ ' + (replaced ? '정답 수정 완료' : '학습 완료'));
    redraw();
  };
  apply.onchange = () => {
    current.applied = apply.checked;
    clearReport();
    redraw();
  };

  function showHistory() {
    const owner = current,
      version = current.revision;
    const records = current.failed ?? current.adapter.serialize(),
      list = get('lessonList');
    const shown = Math.max(48, list.children.length);
    const offset = list.scrollTop;
    list.replaceChildren();
    get('lessonScope').textContent = tasks[current.kind].name + ' · ' + lessonCount(records.length);
    get('noLessons').hidden = !!records.length || !!current.problem;
    get('storageWarning').textContent = warning();
    const damaged = current.originals.size > 0;
    const compare = current.problem === 'conflict' && current.badRemote === undefined;
    const unresolved = current.problem === 'answers';
    const originals = unresolved ? [current.raw] : [...current.originals];
    originalPicker(
      current.key,
      get('originalList'),
      get('rawBackup'),
      originals,
      (raw, id) =>
        download(new Blob([raw], { type: 'text/plain' }), current.kind + '-original-' + id + '.txt'),
      text => (get('backupMessage').textContent = text),
    );
    get('resolveLessons').textContent = unresolved ? '저장된 정답 선택' : '다른 탭과 기록 비교';
    get('recoverLessons').hidden = !damaged || !!current.failed;
    get('resolveLessons').hidden = (!compare && !unresolved) || damaged || !!current.failed;
    get('retrySave').hidden = !current.failed && !['write', 'read'].includes(current.problem);
    const recover = get('recoverLessons');
    recover.textContent = compare
      ? '다른 탭과 기록 비교 · 합칠 때 손상된 원본 보관'
      : '손상된 원본 보관 후 현재 기록 저장';
    recover.onclick = () => {
      if (compare) return compareRecords();
      const expected = current.badRemote ?? current.raw;
      recover.textContent = '한 번 더 누르면 원본을 별도 보관하고 저장합니다';
      recover.onclick = () => {
        try {
          if (localStorage.getItem(current.key) !== expected) {
            conflict(current);
            showHistory();
            get('backupMessage').textContent = '저장된 기록이 바뀌었습니다. 다시 확인하세요.';
            return;
          }
          archive(current);
          current.badRemote = undefined;
          save(current, { raw: expected });
          status();
          redraw();
          showHistory();
          if (!current.pending)
            get('backupMessage').textContent = '원본을 별도로 보관하고 현재 기록을 저장했습니다.';
        } catch {
          get('storageWarning').textContent = '원본을 보관하지 못해 변경하지 않았습니다.';
        }
      };
    };
    const locked = unresolved || !!current.failed;
    get('restore').disabled = list.inert = get('removeAll').disabled = locked;
    get('backup').disabled = unresolved || !records.length;
    get('removeAll').hidden = !records.length;
    get('removeAll').textContent = '이 모드의 내 학습 기록 모두 지우기';
    get('removeAll').onclick = () => {
      get('removeAll').textContent = '한 번 더 누르면 모두 삭제됩니다';
      get('removeAll').onclick = () => remove([]);
    };

    function remove(remaining) {
      updateRecords(remaining, '학습 기록을 삭제했습니다.');
    }

    function updateRecords(remaining, message) {
      if (locked || current !== owner || current.job || current.failed || current.revision !== version)
        return;
      get('backupMessage').textContent = '';
      if (!rebuild(current, remaining, 'edit', message)) {
        clearReport();
        redraw();
        return;
      }
      save();
      get('backupMessage').textContent = current.pending ? warning() : message;
      clearReport();
      redraw();
      showHistory();
    }

    function edit(i, canvas) {
      const state = current;
      const { label, data } = records[i];
      const { labels, error } = tasks[state.kind];
      editAnswer('학습 정답 수정', state.adapter.decode(data), label, labels, error, value => {
        if (
          current !== state ||
          state.job ||
          state.failed ||
          !get('lessons').open ||
          !list.contains(canvas)
        ) {
          get('backupMessage').textContent = '기록이 바뀌었습니다. 다시 선택하세요.';
          return;
        }
        if (value === label) return;
        const next = records.slice();
        next[i] = { data, label: value };
        updateRecords(next, '학습 정답을 ‘' + value + '’으로 수정했습니다.');
      });
    }
    let end = records.length;
    function renderNext(count) {
      const start = Math.max(0, end - count);
      while (end > start) {
        const i = --end;
        const { data, label } = records[i];
        const row = document.createElement('div'),
          canvas = lessonPreview(current.adapter.decode(data));
        const name = document.createElement('b'),
          button = document.createElement('button');
        const share = document.createElement('button');
        share.textContent = '공동 학습';
        share.className = 'border shareLesson';
        share.setAttribute('aria-label', label + ' 공동 학습에 기여');
        share.onclick = () => community.share(current.kind, records[i], current.adapter);
        name.textContent = label;
        button.textContent = '삭제';
        button.className = 'border';
        button.setAttribute('aria-label', '내 학습 기록에서 ‘' + label + '’ 삭제');
        button.onclick = () => remove(records.filter((_, j) => j !== i));
        const change = document.createElement('button');
        change.className = 'border';
        change.textContent = '정답 수정';
        change.setAttribute('aria-label', label + ' 학습 정답 수정');
        change.onclick = () => edit(i, canvas);
        row.append(canvas, name, change, share, button);
        list.append(row);
      }
      get('moreLessons').hidden = !end;
    }
    get('moreLessons').onclick = () => renderNext(48);
    renderNext(shown);
    list.scrollTop = offset;
  }
  get('manageLessons').onclick = () => {
    get('backupMessage').textContent = '';
    showHistory();
    dialog('lessons');
  };
  get('retrySave').onclick = () => {
    if (current.failed) {
      const entries = current.failed;
      rebuild(current, entries, 'train', '학습 기록을 다시 적용했습니다.');
    } else if (current.pending) save();
    else read(current);
    get('backupMessage').textContent = current.job
      ? ''
      : current.problem || current.failed || current.pending
        ? warning()
        : '브라우저에 저장된 기록을 확인했습니다.';
    status();
    redraw();
    showHistory();
  };
  get('backup').onclick = () => {
    const { kind, adapter } = current;
    downloadRecords('lessons', kind, current.failed ?? adapter.serialize());
  };
  function mergeHistory(state, plan, remote) {
    const { adapter, key } = state;
    const output = get('backupMessage');
    const fromTab = !!remote;
    const raw = fromTab ? remote.raw : state.raw;
    chooseRecords(plan, adapter, remote?.stored ? 'stored' : fromTab ? 'tab' : 'lessons', result => {
      if (state !== current || state.job || state.failed || !get('lessons').open) return;
      if (fromTab) {
        try {
          if (localStorage.getItem(key) !== raw) {
            output.textContent = '저장된 기록이 바뀌었습니다. 다시 비교하세요.';
            return;
          }
        } catch {
          output.textContent = '저장된 기록을 읽지 못했습니다. 이 탭의 기록을 먼저 백업하세요.';
          return;
        }
      }
      if (fromTab && state.originals.size) {
        try {
          archive(state);
        } catch {
          output.textContent = '손상된 원본을 보관할 공간이 부족해 합치지 않았습니다.';
          return;
        }
      }
      const { entries, added, changed, removed, duplicates, kept } = result;
      const message =
        '추가 ' +
        lessonCount(added) +
        ' · 정답 변경 ' +
        lessonCount(changed) +
        ' · 삭제 ' +
        lessonCount(removed) +
        ' · 동일 ' +
        lessonCount(duplicates) +
        ' · 기존 선택 ' +
        lessonCount(kept);
      output.textContent = message;
      if (!fromTab && !added && !changed) return;
      clearReport();
      if (!rebuild(state, entries, 'edit', message, remote)) {
        output.textContent = '';
        redraw();
        return;
      }
      save(state, remote);
      redraw();
      showHistory();
      if (state.pending) output.textContent += ' 현재 탭에서만 적용됩니다.';
    });
  }
  function compareRecords() {
    const unresolved = current.problem === 'answers';
    if ((!unresolved && current.problem !== 'conflict') || current.job) return;
    try {
      const raw = localStorage.getItem(current.key);
      const answers = new Map();
      const stored = decodeRecords(current, raw, answers);
      if (unresolved) {
        if (raw !== current.raw) {
          read(current);
          redraw();
          showHistory();
          get('backupMessage').textContent = '저장된 기록이 바뀌었습니다. 다시 확인하세요.';
          return;
        }
        const plan = planLessonMerge([], stored, null, answers);
        return mergeHistory(current, plan, { raw, stored: true });
      }
      // 손상된 이전 원본에서는 삭제 여부를 판단할 수 없어 두 목록의 글씨를 모두 보존한다.
      let base = null;
      if (current.raw !== undefined) {
        try {
          base = decodeRecords(current, current.raw);
        } catch {
          // 보관 후 저장에 실패하면 원본 목록이 비어도 비교 기준은 여전히 손상된 상태다.
        }
      }
      const plan = planLessonMerge(stored, current.adapter.serialize(), base, answers);
      mergeHistory(current, plan, { raw });
    } catch {
      conflict(current);
      showHistory();
      get('backupMessage').textContent = '기록을 비교할 수 없습니다. 이 탭의 기록을 먼저 백업하세요.';
    }
  }
  get('resolveLessons').onclick = compareRecords;
  get('restore').onclick = () => get('lessonFile').click();
  get('lessonFile').onchange = async ev => {
    const [file] = ev.target.files;
    ev.target.value = '';
    if (!file) return;
    const state = current,
      original = state.raw,
      output = get('backupMessage');
    try {
      if (file.size > 12 * 1024 * 1024) throw Error('size');
      const contents = await file.text();
      if (
        !get('lessons').open ||
        state !== current ||
        state.job ||
        state.failed ||
        state.problem === 'answers'
      )
        return;
      const { kind, adapter } = state;
      if (original !== state.raw) {
        output.textContent = '기록이 바뀌었습니다. 백업을 다시 선택하세요.';
        return;
      }
      const plan = mergeLessons(contents, kind, adapter, tasks[kind].labels);
      mergeHistory(state, plan);
    } catch (err) {
      if (err.message === 'mode') output.textContent = '백업과 같은 모드를 선택한 뒤 불러오세요.';
      else if (err.message === 'size') output.textContent = '12MB 이하인 백업 파일을 선택하세요.';
      else output.textContent = '올바른 Parallax 학습 백업을 선택하세요.';
    }
  };
  window.addEventListener('storage', ev => {
    if (ev.key !== null && !ev.key.startsWith(prefix)) return;
    if (current && ev.key?.startsWith(current.key + '.original.')) {
      if (get('lessons').open) showHistory();
      return;
    }
    if (get('lessons').open && get('mergeDialog').open && (!ev.key || ev.key === current?.key)) {
      get('mergeDialog').close();
      get('backupMessage').textContent = '기록이 바뀌었습니다. 다시 비교하거나 백업을 다시 선택하세요.';
    }
    for (const state of cache.values()) {
      if (ev.key && ev.key !== state.key) continue;
      if (state.pending || state.originals.size) {
        conflict(state);
      } else {
        state.job?.controller.abort();
        state.job = state.interrupted = null;
        state.reload = true;
      }
      if (state !== current) continue;
      // 검증 화면을 보는 동안에도 이전 학습 전후 비교는 더 이상 유효하지 않다.
      clearReport();
      if (!active) continue;
      redraw();
      if (get('lessons').open) showHistory();
    }
  });
  function personalProblem(state) {
    return state.failed ? 'restore' : state.originals.size ? 'corrupt' : state.problem || null;
  }
  function personalNote() {
    if (!current.applied) return '';
    const problem = personalProblem(current);
    if (!problem || problem === 'restore') return '';
    if (problem === 'answers') return '임시 판정 · 정답이 여러 개인 글씨를 제외했습니다.';
    if (problem === 'conflict') return '임시 판정 · 다른 탭과 기록이 달라 이 탭의 기록을 사용했습니다.';
    if (problem === 'write') return '임시 판정 · 변경 사항이 이 탭에만 적용됐습니다.';
    const source = current.adapter.count ? '이 탭에 남아 있는 학습 기록으로' : '개인 학습 없이';
    return '임시 판정 · ' + source + ' 판정했습니다. 내 학습 기록에서 복구하세요.';
  }
  return {
    get predictionNote() {
      if (!active || isExample || !current || !rows) return '';
      const { status, shared } = community.snapshot(current.kind);
      const warning =
        status === 'stale'
          ? shared?.count
            ? '임시 판정 · 이전 공동 학습 자료를 사용했습니다.'
            : '임시 판정 · 새 공동 학습 자료가 있는지 확인하지 못했습니다.'
          : status === 'offline'
            ? '임시 판정 · 연결 실패로 공동 학습을 적용하지 못했습니다.'
            : '';
      return [personalNote(), warning].filter(Boolean).join(' ');
    },
    classify,
    draftAnswer,
    metadata(kind) {
      const { enabled, shared, revision, status, connection, syncedAt } = community.snapshot(kind);
      const state = cache.get(kind);
      const personal = state?.failed || state?.job ? 0 : (state?.adapter.count ?? 0);
      const common = shared?.count ?? 0;
      return {
        personal_applied: Number(!!personal && state.applied),
        personal_count: personal,
        personal_status: (state && personalProblem(state)) || 'ok',
        community_applied: Number(enabled && !!common),
        community_count: common,
        community_revision: revision,
        community_status: status,
        community_connection: connection,
        community_synced_at: syncedAt,
      };
    },
    retryCommunity: kind => community.retry(kind),
    evaluation(kind) {
      const state = stateFor(kind);
      const { classify, labels, example, error } = tasks[kind];
      return {
        personal: state.adapter,
        personalProblem: personalProblem(state),
        restoring: progressText(state),
        classify,
        labels,
        example,
        errorText: error,
        ...community.snapshot(kind, true),
      };
    },
    predictAt(kind, x, at, handwritten) {
      if (handwritten && current?.kind === kind) {
        if (current.job || current.failed) return null;
        const { shared, enabled } = community.snapshot(kind);
        if (current.applied) return current.adapter.predict(x, enabled ? shared : null, at)[0];
        if (enabled && shared) return shared.predict(x, null, at)[0];
      }
      return tasks[kind].classify(x, null, at)[0];
    },
    report,
    clearReport,
    visible(flag) {
      get('coach').hidden = !flag;
      active = flag;
      if (!flag) community.hide();
    },
    invalidate() {
      community.invalidate();
      for (const state of cache.values()) {
        if (state.kind === 'block') continue;
        if (state.job) {
          state.job.controller.abort();
          state.interrupted = state.job;
          state.job = null;
        }
        state.retrain = true;
      }
      previous = null;
      status();
      get('lessonResult').hidden = true;
    },
    get restoring() {
      return active && !!current?.job;
    },
    get restoreFailed() {
      return active && !!current?.failed && !isExample;
    },
    get count() {
      return active && !current?.job && !current?.failed && current?.applied && !isExample
        ? current.adapter.count
        : 0;
    },
  };
}
