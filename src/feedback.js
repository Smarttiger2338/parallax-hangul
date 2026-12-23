// 기본 모델은 고정하고 손글씨마다 출력 보정값만 학습한다.
function createFeedback(kind, labels, classify, centers = []) {
  const block = kind === 'block',
    levels = block ? 9 : 25,
    dimension = block ? 576 : 400;
  const splits = block ? [0, 19, 40, 68] : [0, labels.length];

  function encode(image) {
    if (image.length !== dimension) throw Error('Invalid input size');
    return btoa(String.fromCharCode(...Uint8Array.from(image, v => Math.round(v * levels))));
  }

  function decode(data) {
    const bytes = atob(data);
    if (bytes.length !== dimension) throw Error('Invalid sample size');
    const x = Float64Array.from(bytes, c => c.charCodeAt(0) / levels);
    if (!x.some(v => v > 0) || x.some(v => v > 1)) throw Error('Invalid pixel range');
    return x;
  }

  function similarity(x, y) {
    // 가는 획과 굵은 획의 거리 기준을 맞추기 위해 잉크 양으로 나눈다.
    let distance = 0,
      mass = 0;
    for (let k = 0; k < x.length; k++) {
      distance += (x[k] - y[k]) ** 2;
      mass += x[k] ** 2 + y[k] ** 2;
    }
    return Math.exp((-8 * distance) / Math.max(mass, 1e-8));
  }

  // 같은 입력은 회차가 달라도 학습 표본과의 거리가 같다.
  function adjustment(x) {
    const basis = centers.map(c => similarity(x, c.x));
    const peak = basis.reduce((max, value) => Math.max(max, value), 0);
    const apply =
      (slot, scale = 1) =>
      logits => {
        for (let i = 0; i < centers.length; i++) {
          const w = centers[i].weights[slot],
            activation = scale * basis[i];
          for (let k = 0; k < w.length; k++) logits[k] += activation * w[k];
        }
      };
    return { peak, apply };
  }

  function learn({ data, label }, x = decode(data)) {
    const id = labels.indexOf(label);
    if (id < 0) throw Error('Invalid target');
    const targets = block ? [(id / 588) | 0, ((id / 28) | 0) % 21, id % 28] : [id];
    const weights = [],
      previous = adjustment(x).apply;
    classify(x, slot => logits => {
      previous(slot)(logits);
      const delta = (weights[slot] = new Float32Array(logits.length));
      for (let h = 0; h < targets.length; h++) {
        const start = splits[h],
          end = splits[h + 1],
          truth = start + targets[h];
        // 새 표본에서 자기 자신의 RBF 값은 1이다. 이전 표본의 가중치는 건드리지 않는다.
        const probs = new Float64Array(end - start);
        for (let step = 0; step < 20; step++) {
          let peak = -Infinity,
            sum = 0;
          for (let k = start; k < end; k++) peak = Math.max(peak, logits[k] + delta[k]);
          for (let k = start; k < end; k++) sum += probs[k - start] = Math.exp(logits[k] + delta[k] - peak);
          for (let k = start; k < end; k++)
            delta[k] += 1.6 * ((k === truth ? 1 : 0) - probs[k - start] / sum);
        }
      }
    });
    centers.push({ data, label, x, weights });
  }

  // 내 학습 기록과 픽셀이 일치하면 공동 학습의 영향은 0이다.
  function conditions(x, shared) {
    const own = centers.length ? adjustment(x) : null;
    const common = shared?.count ? shared.adjustment(x) : null;
    const both =
      own && common
        ? slot => logits => {
            common.apply(slot, 1 - own.peak)(logits);
            own.apply(slot)(logits);
          }
        : null;
    return [null, own?.apply, common?.apply, both];
  }

  function predict(x, shared, at) {
    const [, own, common, both] = conditions(x, shared);
    return classify(x, both ?? own ?? common, at);
  }

  // 저장 순서는 1회 A, 1회 B, …, 36회 A, 36회 B다.
  function exportModel() {
    return centers.map(({ data, label, weights }) => {
      const floats = new Float32Array(weights.length * splits.at(-1));
      weights.forEach((w, i) => floats.set(w, i * w.length));
      return { data, label, coeff: btoa(String.fromCharCode(...new Uint8Array(floats.buffer))) };
    });
  }

  function importModel(records) {
    const size = splits.at(-1);
    const next = records.map(({ data, label, coeff }) => {
      if (!labels.includes(label) || typeof coeff !== 'string' || coeff.length > 27000)
        throw Error('Invalid model');
      const bytes = Uint8Array.from(atob(coeff), c => c.charCodeAt(0));
      const f = new Float32Array(bytes.buffer);
      if (f.length !== 72 * size || !f.every(v => Math.abs(v) <= 33)) throw Error('Invalid coefficients');
      const weights = Array.from({ length: 72 }, (_, i) => f.subarray(i * size, (i + 1) * size));
      const x = decode(data);
      return { data: encode(x), label, x, weights };
    });
    centers.splice(0, centers.length, ...next);
  }

  function serialize() {
    return centers.map(({ data, label }) => ({ data, label }));
  }

  function* restoreSteps(records) {
    const saved = centers.splice(0);
    try {
      // 예전 백업에 줄바꿈이나 패딩 차이가 있어도 같은 픽셀은 한 번만 학습한다.
      const seen = new Set();
      for (const entry of records) {
        const x = decode(entry.data),
          data = encode(x);
        if (seen.has(data)) continue;
        seen.add(data);
        learn({ data, label: entry.label }, x);
        yield centers.length;
      }
    } catch (e) {
      centers.splice(0, centers.length, ...saved);
      throw e;
    }
  }

  function restore(records) {
    const job = restoreSteps(records);
    while (!job.next().done) {}
  }

  function teach(image, label, replace = restore) {
    const data = encode(image);
    const existing = centers.findIndex(c => c.data === data);
    if (existing < 0) {
      learn({ data, label });
      return false;
    }
    if (centers[existing].label === label) return null;
    const records = serialize();
    records[existing].label = label;
    replace(records);
    return true;
  }
  return {
    adjustment,
    conditions,
    exportModel,
    importModel,
    predict,
    teach,
    restore,
    restoreSteps,
    serialize,
    labelFor: data => centers.find(entry => entry.data === data)?.label,
    encode,
    decode,
    get count() {
      return centers.length;
    },
  };
}

function downloadRecords(type, kind, entries) {
  const format = 'parallax-' + type + '-v1';
  const text = JSON.stringify({ format, kind, entries });
  download(new Blob([text], { type: 'application/json' }), kind + '-' + type + '.json');
}

function mergeLessons(json, kind, adapter, labels) {
  return mergeRecords(json, 'lessons', kind, adapter, labels, adapter.serialize());
}

function mergeRecords(json, type, kind, adapter, labels, existing) {
  const file = JSON.parse(json);
  if (file?.format !== 'parallax-' + type + '-v1' || !Array.isArray(file.entries)) throw Error('format');
  if (file.kind !== kind) throw Error('mode');
  const answers = new Map();
  const incoming = normalizeRecords(file.entries, adapter, labels, answers);
  return planLessonMerge(existing, incoming, null, answers);
}
function normalizeRecords(records, adapter, labels, answers = new Map()) {
  if (!Array.isArray(records)) throw Error('format');
  const entries = [];
  for (const entry of records) {
    if (
      !entry ||
      typeof entry.data !== 'string' ||
      typeof entry.label !== 'string' ||
      !labels.includes(entry.label)
    )
      throw Error('data');
    const { label } = entry;
    const data = adapter.encode(adapter.decode(entry.data));
    if (answers.has(data)) {
      answers.get(data).add(label);
      continue;
    }
    answers.set(data, new Set([label]));
    entries.push({ data, label });
  }
  return entries;
}

// 삭제된 글씨를 되살릴 때도 원래 순서를 유지하고 새 글씨만 뒤에 붙인다.
function planLessonMerge(stored, incoming, base = null, answers = null) {
  const labels = list => new Map(list.map(({ data, label }) => [data, label]));
  const current = labels(stored),
    other = labels(incoming),
    original = labels(base || []);
  const conflicts = [],
    order = new Set([...original.keys(), ...current.keys(), ...other.keys()]);
  let duplicates = 0;
  for (const data of order) {
    const left = current.get(data),
      right = other.get(data);
    const options = answers?.get(data);
    if (options?.size > 1) {
      const alternatives = new Set(options);
      if (right || original.has(data)) alternatives.add(right);
      alternatives.delete(left);
      conflicts.push({ data, left, right, options: [...alternatives], multiple: true });
      continue;
    }
    if (left === right) {
      if (left) duplicates++;
      continue;
    }
    if (!base && !right) continue;
    if (base && original.get(data) === right) continue;
    if (!left && !original.has(data)) current.set(data, right);
    else conflicts.push({ data, left, right });
  }
  function resolve(choices) {
    const result = new Map(current);
    for (const { data } of conflicts) {
      if (!choices.has(data)) continue;
      const choice = choices.get(data);
      if (choice) result.set(data, choice);
      else result.delete(data);
    }
    const entries = [];
    let added = 0,
      changed = 0,
      removed = 0;
    const before = labels(stored);
    for (const data of order) {
      const label = result.get(data);
      if (label) entries.push({ data, label });
      if (label === before.get(data)) continue;
      if (!label) removed++;
      else if (!before.has(data)) added++;
      else changed++;
    }
    return { entries, added, changed, removed, duplicates, kept: conflicts.length - choices.size };
  }
  return { conflicts, resolve };
}

// 원본 내용은 내려받을 때만 읽는다. 한 번에 여러 건을 보관해도 키가 겹치지 않는다.
function archiveOriginal(key, raw) {
  let stamp = Date.now();
  const prefix = key + '.original.';
  while (localStorage.getItem(prefix + stamp) !== null) stamp++;
  localStorage.setItem(prefix + stamp, raw);
  return prefix + stamp;
}

function originalPicker(key, select, button, pending, save, error) {
  const prefix = key + '.original.';
  const items = pending.map((raw, i) => ({
    id: 'pending-' + i,
    label: '보관 전 원본 ' + (i + 1),
    read: () => raw,
  }));
  try {
    const dates = Object.keys(localStorage)
      .filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length))
      .filter(s => /^\d+$/.test(s))
      .sort((a, b) => b - a);
    for (const stamp of dates) {
      const date = new Date(Number(stamp));
      const label = date.toLocaleString('ko-KR') + '.' + String(date.getMilliseconds()).padStart(3, '0');
      items.push({ id: stamp, label, read: () => localStorage.getItem(prefix + stamp) });
    }
  } catch {
    // 저장 권한을 잃어도 현재 탭의 원본은 받을 수 있다.
  }
  const previous = select.value;
  select.replaceChildren(...items.map(item => new Option(item.label, item.id)));
  select.hidden = button.hidden = !items.length;
  select.value = items.find(item => item.id === previous)?.id ?? items[0]?.id ?? '';
  button.onclick = () => {
    const item = items.find(item => item.id === select.value);
    try {
      const raw = item?.read();
      if (typeof raw === 'string') return save(raw, item.id);
    } catch {}
    error('보관한 원본을 읽지 못했습니다.');
  };
}

// 탭 간 삭제 충돌과 백업 안의 여러 정답을 같은 선택 화면에서 처리한다.
function chooseRecords(plan, adapter, type, apply) {
  const fromTab = type === 'tab';
  const stored = type === 'stored' || type === 'storedEvaluation';
  const get = id => document.getElementById(id);
  const merge = get('mergeDialog');
  const choices = new Map();
  if (!fromTab && !plan.conflicts.length) return apply(plan.resolve(choices));
  const list = get('mergeChoices');
  list.replaceChildren();
  get('mergeTitle').textContent = stored
    ? type === 'storedEvaluation'
      ? '평가 정답 선택'
      : '저장된 정답 선택'
    : type === 'evaluation'
      ? '평가 기록 합치기'
      : '학습 기록 합치기';
  get('mergeSummary').textContent =
    '선택 필요 ' + lessonCount(plan.conflicts.length) + ' · 같은 그림은 한 번만 저장합니다.';
  get('mergeNote').textContent = fromTab
    ? '다른 탭에서만 변경한 내용은 유지됩니다.'
    : '그림마다 사용할 정답을 골라 주세요.';
  for (const { data, left, right, multiple, options = [right] } of plan.conflicts) {
    const row = document.createElement('label');
    const select = document.createElement('select');
    select.required = true;
    select.setAttribute('aria-label', '정답 선택 · ' + [left, ...options].filter(Boolean).join(', '));
    select.append(new Option('선택하세요', ''));
    if (left || fromTab) select.append(new Option('기존 · ' + (left || '삭제 유지'), 'left'));
    options.forEach(value => {
      const name =
        (stored || (fromTab && multiple && value !== right) ? '저장된 정답' : fromTab ? '이 탭' : '백업') +
        ' · ' +
        (value || '삭제');
      select.append(new Option(name, value || 'delete'));
    });
    select.onchange = () => {
      if (!select.value || select.value === 'left') choices.delete(data);
      else choices.set(data, select.value === 'delete' ? undefined : select.value);
    };
    row.append(lessonPreview(adapter.decode(data)), select);
    list.append(row);
  }
  get('mergeForm').onsubmit = ev => {
    ev.preventDefault();
    if (stored && choices.size !== plan.conflicts.length) return;
    merge.close();
    apply(plan.resolve(choices));
  };
  merge.onclose = () => {
    get('mergeForm').onsubmit = null;
    list.replaceChildren();
  };
  dialog('mergeDialog');
}

function editAnswer(title, pixels, label, labels, error, save) {
  const get = id => document.getElementById(id);
  const field = get('editLabel');
  get('editTitle').textContent = title;
  get('editPreview').replaceChildren(lessonPreview(pixels));
  field.value = label;
  get('editError').textContent = '';
  get('editTestForm').onsubmit = ev => {
    ev.preventDefault();
    const value = field.value.trim().normalize('NFC');
    if (!labels.includes(value)) {
      get('editError').textContent = error;
      field.select();
      return;
    }
    get('editTest').close();
    save(value);
  };
  dialog('editTest');
  field.select();
}
