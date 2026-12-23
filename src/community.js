function createCommunity({ tasks, custom, changed, history }) {
  const get = id => document.getElementById(id);
  const remote = location.protocol === 'https:' || location.protocol === 'http:';
  const loopback = /^(localhost|127(?:\.\d+){3}|\[::1\])$/.test(location.hostname);
  const states = new Map();
  const missingIndex = new Error('Local index missing');
  const missingLocalFile = new Error('Local file missing');
  let indexMissing = false,
    current,
    visible = false,
    enabled = true;

  function localOnly(state) {
    return !remote || indexMissing || !!state.fileMissing;
  }

  function connection(state) {
    if (localOnly(state)) return 'local';
    if (state.busy) return 'syncing';
    if (state.error) return 'offline';
    return state.revision ? 'ok' : 'pending';
  }

  function syncStatus(state) {
    if (!enabled) return 'off';
    if (state.error || localOnly(state)) {
      if (state.revision) return 'stale';
      return state.error ? 'offline' : 'local';
    }
    return connection(state);
  }

  function buttonLabel(state) {
    const { busy, error, revision, adapter, progress } = state;
    if (!enabled) return '꺼짐';
    if (localOnly(state)) return '로컬';
    if (progress) return progress;
    if (busy && !revision) return '연결 중';
    if (error) return revision ? '이전 자료' : '재시도';
    return lessonCount(adapter.count);
  }

  function statusMessage(state) {
    const { busy, error, revision, adapter, progress } = state;
    if (!enabled) {
      const label = {
        local: '로컬',
        syncing: '연결 확인 중',
        offline: '연결 실패',
        ok: '연결됨',
        pending: '연결 확인 전',
      };
      return '공동 학습 꺼짐 · 판정에 미적용 · ' + label[connection(state)];
    }
    if (!remote) return '공동 학습은 웹사이트에서 이용할 수 있습니다.';
    if (localOnly(state))
      return revision
        ? '로컬 파일이 없어 이전 자료를 유지합니다. 파일을 복구한 뒤 새로고침하세요.'
        : '로컬에 공동 학습 자료가 없습니다. 자료를 추가한 뒤 새로고침하세요.';
    if (progress) return '공동 학습 적용 중 ' + progress;
    if (busy) return '최신 학습 결과 확인 중';
    if (error)
      return revision
        ? '연결 실패 · 이전 결과 유지'
        : '공동 학습 연결 실패 · 내 학습 기록은 계속 사용할 수 있습니다.';
    if (!adapter.count) return '이 모드에 반영된 글씨가 없습니다.';
    return '손글씨 판정과 3D에 적용 중입니다. 예시와 검증 점수는 그대로입니다.';
  }

  function status(progressOnly = false) {
    if (!current) return;
    const { kind, adapter, busy, numbers } = current;
    get('communityButton').textContent = '공동 학습  ' + buttonLabel(current) + '  ›';
    get('communityMode').textContent =
      (kind === 'block' ? '완성형 · 혼합' : tasks[kind].name) + ' · ' + lessonCount(adapter.count);
    get('syncCommunity').disabled = busy || !remote;
    get('applyCommunity').disabled = !remote || (localOnly(current) && !current.revision);
    get('communityStatus').textContent =
      statusMessage(current) +
      (current.syncedAt ? ' 마지막 동기화 ' + new Date(current.syncedAt).toLocaleString('ko-KR') : '');
    if (!progressOnly && get('community').open) {
      const list = get('sharedSamples');
      list.replaceChildren();
      adapter.serialize().forEach(({ label, data }, i) => {
        const link = document.createElement('a');
        link.href = contribution.repo + '/issues/' + numbers[i];
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = '공개 제출 #' + numbers[i] + ' · ' + label;
        link.append(lessonPreview(adapter.decode(data)), label);
        list.prepend(link);
      });
    }
  }

  async function read(file) {
    const res = await fetch('community/' + file, {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    if (loopback && res.status === 404)
      throw file.startsWith('index.json?') ? missingIndex : missingLocalFile;
    if (!res.ok) throw Error('Unavailable');
    return res.json();
  }

  async function sync(state, force = false) {
    if (!state || localOnly(state) || state.busy) return;
    if (!force && Date.now() < state.nextSync) return;
    if (state.timer) clearTimeout(state.timer);
    state.nextSync = Date.now() + 120000;
    state.busy = true;
    status();
    const { kind } = state;
    try {
      const index = await read('index.json?minute=' + Math.floor(Date.now() / 60000));
      const { model, revision, count } = index.modes[kind];
      if (
        index.version !== 1 ||
        !/^(?:block-v[0-9]+-)?[a-f0-9]{20}$/.test(revision) ||
        !Number.isInteger(count) ||
        count < 0 ||
        count > 256 ||
        (revision === state.revision && count !== state.adapter.count)
      )
        throw Error('Version');
      if (state.revision !== revision) {
        const records = count ? await read(kind + '-' + revision + '.json') : [];
        if (
          !Array.isArray(records) ||
          records.length !== count ||
          records.some(r => !Number.isSafeInteger(r.number))
        )
          throw Error('Invalid');
        if (states.get(kind) !== state) return;
        const { labels, classify } = tasks[kind];
        let next;
        if (count && (kind === 'block' ? model !== tasks.block.model : custom())) {
          const controller = new AbortController();
          state.controller = controller;
          const progress = done => {
            if (controller.signal.aborted) return;
            state.progress = done + ' / ' + count;
            if (state === current) status(true);
            if (state === evaluationState)
              window.dispatchEvent(
                new CustomEvent('communityprogress', { detail: { kind, done, text: state.progress } }),
              );
          };
          progress(0);
          next = await restoreFeedback(kind, tasks[kind], records, progress, controller.signal);
          if (states.get(kind) !== state || controller.signal.aborted) return;
        } else {
          next = createFeedback(kind, labels, classify);
          next.importModel(records);
        }
        const update = count || state.adapter.count;
        state.adapter = next;
        state.revision = revision;
        state.numbers = records.map(r => r.number);
        if (update && enabled && visible && state === current) changed();
      }
      state.syncedAt = new Date().toISOString();
      state.error = false;
      state.failures = 0;
    } catch (error) {
      if (states.get(kind) !== state) return;
      if (error === missingIndex || error === missingLocalFile) {
        // 목록이 없을 때만 모든 모드를 멈춘다.
        if (error === missingIndex) indexMissing = true;
        else state.fileMissing = true;
        for (const item of error === missingIndex ? states.values() : [state]) {
          if (item.timer) clearTimeout(item.timer);
          item.error = item.retryOnline = false;
          item.failures = item.nextSync = 0;
        }
        return;
      }
      state.error = true;
      state.failures = (state.failures || 0) + 1;
      state.nextSync = Date.now() + Math.min(60000, 5000 * 2 ** (state.failures - 1));
    } finally {
      state.progress = '';
      state.controller = null;
      state.busy = false;
      if (indexMissing || state === current) status();
      if (states.get(kind) === state) {
        if (state.retryOnline && state.error) {
          state.retryOnline = false;
          sync(state, true);
        } else {
          state.retryOnline = false;
          window.dispatchEvent(new Event('communitysync'));
          if (!localOnly(state) && state.error && window.navigator?.onLine && !state.busy) {
            const delay = Math.max(0, state.nextSync - Date.now());
            state.timer = setTimeout(() => {
              if (states.get(kind) === state && needed(state) && !document.hidden) sync(state, true);
            }, delay);
          }
        }
      }
    }
  }

  function stateFor(kind) {
    if (!states.has(kind)) {
      const { labels, classify } = tasks[kind];
      states.set(kind, { kind, adapter: createFeedback(kind, labels, classify), numbers: [], nextSync: 0 });
    }
    return states.get(kind);
  }

  function select(kind) {
    visible = true;
    const next = stateFor(kind);
    if (next !== current) {
      current = next;
      status();
    }
    if (enabled) sync(current);
    return enabled ? current.adapter : null;
  }

  let evaluationState;
  function needed(state) {
    return (
      (state === current && visible && enabled) ||
      (state === evaluationState && get('analysis').open && !get('effects').hidden)
    );
  }
  function refresh() {
    if (!document.hidden) for (const state of states.values()) if (needed(state)) sync(state);
  }
  window.addEventListener('online', () => {
    for (const state of states.values()) {
      if (state.busy) state.retryOnline = true;
      else if (state.error || needed(state)) sync(state, true);
    }
  });
  setInterval(refresh, 120000);
  document.addEventListener('visibilitychange', refresh);
  get('communityButton').onclick = () => {
    dialog('community');
    status();
  };
  function retry(state) {
    if (!state || state.busy) return;
    indexMissing = state.fileMissing = false;
    return sync(state, true);
  }
  get('syncCommunity').onclick = () => retry(current);
  get('applyCommunity').onchange = ev => {
    enabled = ev.target.checked;
    status();
    changed();
  };
  get('chooseLesson').onclick = () => {
    get('community').close();
    history();
  };

  function share(kind, lesson, adapter) {
    const { label, data } = lesson;
    const pixels = adapter.decode(data);
    const valid = contribution.validShape(kind, pixels);
    get('shareSample').replaceChildren(lessonPreview(pixels), tasks[kind].name + ' · 정답 ' + label);
    get('shareInvalid').hidden = valid;
    get('publicConsent').checked = false;
    const go = get('openIssue');
    go.disabled = true;
    get('publicConsent').disabled = !valid;
    get('publicConsent').onchange = ev => {
      go.disabled = !valid || !ev.target.checked;
    };
    go.onclick = () => {
      if (!valid || !get('publicConsent').checked) return;
      window.open(contribution.draft(kind, lesson).url, '_blank', 'noopener,noreferrer');
    };
    dialog('contribute');
  }
  return {
    select,
    snapshot(kind, refresh = false) {
      const state = stateFor(kind);
      // 평가 표본의 중복 검사는 손글씨 판정 스위치와 독립적이다.
      if (refresh) {
        evaluationState = state;
        sync(state);
      }
      return {
        local: localOnly(state),
        revision: state.revision || '',
        syncedAt: state.syncedAt || '',
        status: syncStatus(state),
        connection: connection(state),
        shared: state?.revision ? state.adapter : null,
        enabled,
        busy: !!state?.busy,
        communityProgress: state.progress,
        error: !!state?.error,
      };
    },
    retry(kind) {
      return retry(stateFor(kind));
    },
    share,
    hide() {
      visible = false;
    },
    invalidate() {
      for (const state of states.values()) {
        if (state.timer) clearTimeout(state.timer);
        state.controller?.abort();
      }
      evaluationState = null;
      states.clear();
      current = null;
    },
  };
}

function lessonPreview(pixels) {
  const canvas = document.createElement('canvas'),
    n = Math.sqrt(pixels.length);
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ecffff';
  pixels.forEach((v, k) => {
    ctx.globalAlpha = v;
    ctx.fillRect(k % n, (k / n) | 0, 1, 1);
  });
  return canvas;
}
