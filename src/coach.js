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

  function load(kind) {
    const { labels, classify } = tasks[kind];
    const adapter = createFeedback(kind, labels, classify);
    const key = prefix + kind;
    const state = { adapter, key, kind, saved: true, applied: true };
    try {
      const data = localStorage.getItem(key);
      if (data) adapter.restore(JSON.parse(data));
    } catch {
      state.saved = false;
    }
    cache.set(kind, state);
    return state;
  }

  function save() {
    const { adapter, key } = current;
    try {
      if (adapter.count) localStorage.setItem(key, JSON.stringify(adapter.serialize()));
      else localStorage.removeItem(key);
      current.saved = true;
    } catch {
      current.saved = false;
    }
  }

  function controls() {
    const { adapter, kind, applied, saved } = current;
    const enabled = !!rows && !isExample;
    submit.disabled = !enabled;
    input.disabled = !enabled;
    input.placeholder = tasks[kind].example;
    get('manageLessons').textContent = '내 학습 기록 ' + lessonCount(adapter.count);
    apply.checked = applied;
    get('applyWrap').hidden = isExample || !adapter.count;
    get('chooseLesson').disabled = !adapter.count;
    get('chooseLesson').textContent = adapter.count
      ? '내 학습 기록에서 선택 · ' + lessonCount(adapter.count)
      : '공유할 글씨 없음';
    const hint = get('lessonHint');
    if (isExample) hint.textContent = '직접 쓴 글씨만 학습할 수 있습니다.';
    else if (!saved) hint.textContent = '저장 실패 · 현재 탭에서만 적용';
    else hint.textContent = '내 학습 기록은 이 브라우저에만 저장됩니다.';
  }

  function classify(kind, x, example) {
    active = true;
    if (current?.kind !== kind) {
      clearReport();
      current = cache.get(kind) || load(kind);
    }
    image = x;
    isExample = !!example;
    rows = null;
    const shared = community.select(kind);
    if (image) {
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
    if (!active || !rows || isExample) return;
    const label = input.value.trim().normalize('NFC'),
      task = tasks[current.kind];
    if (!task.labels.includes(label)) {
      status(task.error);
      input.focus();
      input.select();
      return;
    }
    const { adapter } = current;
    previous = rows;
    const replaced = adapter.teach(image, label);
    current.applied = true;
    save();
    status('‘' + label + '’ ' + (replaced ? '정답 수정 완료' : '학습 완료'));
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
    get('noLessons').hidden = !!records.length;
    get('backup').disabled = !records.length;
    get('removeAll').hidden = !records.length;
    get('removeAll').textContent = '이 모드의 내 학습 기록 모두 지우기';
    get('removeAll').onclick = () => {
      get('removeAll').textContent = '한 번 더 누르면 모두 삭제됩니다';
      get('removeAll').onclick = () => remove([]);
    };

    function remove(remaining) {
      current.adapter.restore(remaining);
      save();
      clearReport();
      redraw();
      showHistory();
    }
    for (let i = records.length - 1; i >= 0; i--) {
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
  }
  get('manageLessons').onclick = () => {
    get('backupMessage').textContent = '';
    showHistory();
    dialog('lessons');
  };
  get('backup').onclick = () => {
    const { kind, adapter } = current;
    const payload = JSON.stringify({ format: 'parallax-lessons-v1', kind, entries: adapter.serialize() });
    const a = document.createElement('a');
    a.download = 'parallax-' + kind + '-lessons.json';
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  get('restore').onclick = () => get('lessonFile').click();
  get('lessonFile').onchange = async ev => {
    const [file] = ev.target.files;
    ev.target.value = '';
    if (!file) return;
    const state = current,
      output = get('backupMessage');
    try {
      if (file.size > 5 * 1024 * 1024) throw Error('size');
      const contents = await file.text();
      if (!get('lessons').open || state !== current) return;
      const { kind, adapter } = state;
      const list = mergeLessons(contents, kind, adapter, tasks[kind].labels);
      const added = list.length - adapter.count;
      if (added) {
        adapter.restore(list);
        save();
        clearReport();
        redraw();
        showHistory();
      }
      output.textContent = added
        ? '내 학습 기록에 ' + lessonCount(added) + '를 추가했습니다.'
        : '모두 저장된 글씨입니다.';
      if (!state.saved) output.textContent += ' 저장 공간이 부족해 현재 탭에서만 적용됩니다.';
    } catch (err) {
      if (err.message === 'mode') output.textContent = '백업과 같은 모드를 선택한 뒤 불러오세요.';
      else if (err.message === 'size') output.textContent = '5MB 이하인 백업 파일을 선택하세요.';
      else output.textContent = '올바른 Parallax 학습 백업을 선택하세요.';
    }
  };
  window.addEventListener('storage', ev => {
    if (ev.key !== null && !ev.key.startsWith(prefix)) return;
    for (const kind of cache.keys()) if (!ev.key || ev.key === prefix + kind) cache.delete(kind);
    if (current && !cache.has(current.kind)) {
      current = null;
      clearReport();
      if (active) redraw();
      if (get('lessons').open && current) showHistory();
    }
  });
  return {
    classify,
    evaluation(kind) {
      const { adapter } = cache.get(kind) || load(kind);
      const { classify, labels, example, error } = tasks[kind];
      return {
        personal: adapter,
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
      cache.clear();
      current = null;
      clearReport();
    },
    get count() {
      return active && current?.applied && !isExample ? current.adapter.count : 0;
    },
  };
}
