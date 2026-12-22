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
  }

  function clearReport() {
    previous = null;
    input.value = '';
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

  // 복원 중에는 기존 모델을 보관하고, 마지막으로 요청한 작업이 끝나야 교체한다.
  function rebuild(state, entries, action, message = '', mergeSource) {
    state.job?.controller.abort();
    state.job = null;
    // 작은 목록은 모델을 워커에 복사하는 비용이 더 크다.
    if (entries.length < 12) {
      state.adapter.restore(entries);
      return true;
    }
    const job = { entries, action, message, mergeSource, controller: new AbortController(), done: 0 };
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
          if (action === 'edit') save(state, mergeSource);
        },
        () => {
          if (state.job !== job) return;
          if (action === 'read') state.problem = 'corrupt';
          job.message = '학습 기록을 복원하지 못했습니다. 기존 기록을 유지합니다.';
        },
      )
      .finally(() => {
        if (state.job !== job) return;
        state.job = null;
        updateProgress(state);
        if (state === current && active) {
          if (job.message) {
            const result = state.pending ? warning() : job.message;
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
      state = { adapter, key: prefix + kind, kind, applied: true, pending: false };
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
        interrupted?.entries ?? state.adapter.serialize(),
        interrupted?.action ?? 'train',
        interrupted?.message,
        interrupted?.mergeSource,
      );
    }
    return state;
  }

  function read(state) {
    try {
      state.raw = localStorage.getItem(state.key);
    } catch {
      state.problem = 'read';
      return;
    }
    try {
      const entries = state.raw === null ? [] : JSON.parse(state.raw);
      if (
        !Array.isArray(entries) ||
        !entries.every(
          entry => typeof entry?.data === 'string' && tasks[state.kind].labels.includes(entry.label),
        )
      )
        throw Error('format');
      rebuild(state, entries, 'read');
      state.problem = null;
      state.retrain = false;
    } catch {
      state.problem = 'corrupt';
    }
  }

  function save(state = current, mergeSource) {
    if (mergeSource) {
      state.raw = mergeSource.raw;
      state.problem = null;
    }
    const { adapter, key } = state;
    state.pending = true;
    if (['corrupt', 'conflict'].includes(state.problem)) return;
    try {
      const raw = localStorage.getItem(key);
      if (state.problem === 'read' && raw === null) state.raw = null;
      if (raw !== state.raw) {
        state.problem = 'conflict';
        return;
      }
      const next = adapter.count ? JSON.stringify(adapter.serialize()) : null;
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
    read: '기록을 읽지 못했습니다. 브라우저의 저장 권한을 확인하세요.',
    corrupt: '손상된 기록을 보호하고 있습니다. 원본을 내려받을 수 있습니다.',
    conflict:
      '다른 기록이 저장되어 있어 덮어쓰지 않았습니다. 다른 탭과 기록을 비교하거나 이 탭을 백업하세요.',
    write: '저장에 실패했습니다. 저장 공간을 확인한 뒤 다시 시도하세요.',
  };
  function warning() {
    return (current.pending ? '변경 사항은 이 탭에만 있습니다. ' : '') + (warnings[current.problem] || '');
  }

  function controls() {
    const { adapter, kind, applied, problem } = current;
    const enabled = !!rows && !isExample && !current.job;
    get('manageLessons').disabled = !!current.job;
    get('chooseLesson').disabled = !!current.job || !adapter.count;
    apply.disabled = !!current.job;
    submit.disabled = !enabled;
    input.disabled = !enabled;
    input.placeholder = tasks[kind].example;
    get('manageLessons').textContent = '내 학습 기록 ' + lessonCount(adapter.count);
    apply.checked = applied;
    get('applyWrap').hidden = isExample || !adapter.count;
    updateProgress(current);
    get('chooseLesson').textContent = adapter.count
      ? '내 학습 기록에서 선택 · ' + lessonCount(adapter.count)
      : '공유할 글씨 없음';
    const hint = get('lessonHint');
    if (current.job) hint.textContent = '복원이 끝나면 판정을 갱신합니다.';
    else if (problem) hint.textContent = warning();
    else if (isExample) hint.textContent = '직접 쓴 글씨만 학습할 수 있습니다.';
    else hint.textContent = '내 학습 기록은 이 브라우저에만 저장됩니다.';
  }

  function classify(kind, x, example) {
    active = true;
    if (current?.kind !== kind) clearReport();
    current = stateFor(kind);
    image = x;
    isExample = !!example;
    rows = null;
    const shared = community.select(kind);
    if (image && !current.job) {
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
    for (const key of ['a', 'b']) {
      get('lesson' + key).textContent = summary(previous[epoch][key]) + ' → ' + summary(rows[epoch][key]);
    }
  }
  input.oninput = () => status();
  get('teachForm').onsubmit = ev => {
    ev.preventDefault();
    if (!active || !rows || isExample || current.job) return;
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
    const replaced = adapter.teach(image, label, records =>
      rebuild(current, records, 'edit', '‘' + label + '’ 정답 수정 완료'),
    );
    if (current.job) {
      status(progressText(current));
      redraw();
      return;
    }
    if (replaced === null) {
      previous = null;
      get('lessonResult').hidden = true;
      if (current.pending && current.problem === 'write') save();
      status(current.pending ? warning() : '같은 글씨와 정답이 이미 저장되어 있습니다.');
      controls();
      return;
    }
    save();
    if (current.problem) status('저장되지 않았습니다. 내 학습 기록에서 백업하세요.');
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
    const records = current.adapter.serialize(),
      list = get('lessonList');
    list.replaceChildren();
    get('lessonScope').textContent = tasks[current.kind].name + ' · ' + lessonCount(records.length);
    get('noLessons').hidden = !!records.length || !!current.problem;
    get('storageWarning').textContent = warning();
    get('rawBackup').hidden = current.problem !== 'corrupt' && current.archived === undefined;
    get('recoverLessons').hidden = current.problem !== 'corrupt';
    get('resolveLessons').hidden = current.problem !== 'conflict';
    get('retrySave').hidden = !['write', 'read'].includes(current.problem);
    get('recoverLessons').textContent = '손상된 원본 보관 후 현재 기록 저장';
    get('recoverLessons').onclick = () => {
      get('recoverLessons').textContent = '한 번 더 누르면 원본을 별도 보관하고 저장합니다';
      get('recoverLessons').onclick = () => {
        try {
          localStorage.setItem(current.key + '.original.' + Date.now(), current.raw);
          current.archived = current.raw;
          current.problem = null;
          save();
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
    get('backup').disabled = !records.length;
    get('removeAll').hidden = !records.length;
    get('removeAll').textContent = '이 모드의 내 학습 기록 모두 지우기';
    get('removeAll').onclick = () => {
      get('removeAll').textContent = '한 번 더 누르면 모두 삭제됩니다';
      get('removeAll').onclick = () => remove([]);
    };

    function remove(remaining) {
      if (!rebuild(current, remaining, 'edit', '학습 기록을 삭제했습니다.')) {
        clearReport();
        redraw();
        return;
      }
      save();
      clearReport();
      redraw();
      showHistory();
    }
    let end = records.length;
    function renderNext() {
      const start = Math.max(0, end - 48);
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
        row.append(canvas, name, share, button);
        list.append(row);
      }
      get('moreLessons').hidden = !end;
    }
    get('moreLessons').onclick = renderNext;
    renderNext();
  }
  get('manageLessons').onclick = () => {
    get('backupMessage').textContent = '';
    if (current.archived === undefined) {
      try {
        const prefix = current.key + '.original.';
        const latest = Object.keys(localStorage)
          .filter(key => key.startsWith(prefix))
          .sort()
          .at(-1);
        if (latest) current.archived = localStorage.getItem(latest);
      } catch {
        // 저장 권한이 없어도 이 탭의 기록은 백업할 수 있다.
      }
    }
    showHistory();
    dialog('lessons');
  };
  get('retrySave').onclick = () => {
    if (current.pending) save();
    else read(current);
    if (!current.problem && !current.job)
      get('backupMessage').textContent = '브라우저에 저장된 기록을 확인했습니다.';
    status();
    redraw();
    showHistory();
  };
  get('rawBackup').onclick = () =>
    download(
      new Blob([current.problem === 'corrupt' ? current.raw : current.archived], { type: 'text/plain' }),
      current.kind + '-original.txt',
    );
  get('backup').onclick = () => {
    const { kind, adapter } = current;
    downloadRecords('lessons', kind, adapter.serialize());
  };
  function mergeHistory(state, plan, remote) {
    const { adapter, kind, key } = state;
    const output = get('backupMessage');
    const fromTab = !!remote;
    const choices = new Set();
    const raw = fromTab ? remote.raw : state.raw;
    const source = fromTab ? '이 탭' : '백업';
    const merge = get('mergeDialog');
    function applyMerge() {
      if (merge.open) merge.close();
      if (state !== current || state.job || !get('lessons').open) return;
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
      const { entries, added, changed, removed, duplicates, kept } = plan.resolve(choices);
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
    }
    if (!fromTab && !plan.conflicts.length) return applyMerge();
    const list = get('mergeChoices');
    list.replaceChildren();
    get('mergeSummary').textContent =
      '새 글씨 ' +
      lessonCount(plan.resolve(choices).added) +
      ' · 선택 필요 ' +
      lessonCount(plan.conflicts.length) +
      '. 같은 그림은 한 번만 학습합니다.';
    get('mergeNote').textContent = fromTab
      ? '다른 탭에서만 변경한 내용은 유지됩니다.'
      : '그림마다 사용할 정답을 골라 주세요.';
    for (const { data, left, right } of plan.conflicts) {
      const row = document.createElement('label');
      const select = document.createElement('select');
      select.required = true;
      select.setAttribute(
        'aria-label',
        '기존 ' + (left || '삭제') + ', ' + source + ' ' + (right || '삭제') + ' 중 선택',
      );
      select.append(
        new Option('선택하세요', ''),
        new Option('기존 · ' + (left || '삭제 유지'), 'left'),
        new Option(source + ' · ' + (right || '삭제'), 'right'),
      );
      select.onchange = () => {
        if (select.value === 'right') choices.add(data);
        else choices.delete(data);
      };
      row.append(lessonPreview(adapter.decode(data)), select);
      list.append(row);
    }
    get('mergeForm').onsubmit = ev => {
      ev.preventDefault();
      applyMerge();
    };
    dialog('mergeDialog');
  }
  get('mergeDialog').onclose = () => {
    get('mergeForm').onsubmit = null;
    get('mergeChoices').replaceChildren();
  };
  get('resolveLessons').onclick = () => {
    if (current.problem !== 'conflict' || current.job) return;
    try {
      const { kind, adapter, key } = current;
      const raw = localStorage.getItem(key);
      const decode = text =>
        normalizeRecords(text == null ? [] : JSON.parse(text), adapter, tasks[kind].labels);
      const plan = planLessonMerge(decode(raw), adapter.serialize(), decode(current.raw));
      mergeHistory(current, plan, { raw });
    } catch {
      get('backupMessage').textContent = '기록을 비교할 수 없습니다. 이 탭의 기록을 먼저 백업하세요.';
    }
  };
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
      if (!get('lessons').open || state !== current || state.job) return;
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
    if (get('mergeDialog').open && (!ev.key || ev.key === current.key)) {
      get('mergeDialog').close();
      get('backupMessage').textContent = '기록이 바뀌었습니다. 다시 비교하거나 백업을 다시 선택하세요.';
    }
    for (const state of cache.values()) {
      if (ev.key && ev.key !== state.key) continue;
      if (state.pending || state.job?.action === 'edit' || state.interrupted?.action === 'edit') {
        state.problem = 'conflict';
      } else {
        state.job?.controller.abort();
        state.job = state.interrupted = null;
        state.reload = true;
      }
      if (state === current && active) {
        previous = null;
        status();
        get('lessonResult').hidden = true;
        redraw();
        if (get('lessons').open) showHistory();
      }
    }
  });
  return {
    classify,
    metadata(kind) {
      const { enabled, shared, revision } = community.snapshot(kind);
      const state = cache.get(kind);
      const personal = state?.adapter.count ?? 0;
      const common = shared?.count ?? 0;
      return {
        personal_applied: Number(!!personal && state.applied),
        personal_count: personal,
        community_applied: Number(enabled && !!common),
        community_count: common,
        community_revision: revision,
      };
    },
    retryCommunity: kind => community.retry(kind),
    evaluation(kind) {
      const state = stateFor(kind);
      const { classify, labels, example, error } = tasks[kind];
      return {
        personal: state.adapter,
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
    get count() {
      return active && !current?.job && current?.applied && !isExample ? current.adapter.count : 0;
    },
  };
}
