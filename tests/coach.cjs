const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createFeedback, normalizeRecords, planLessonMerge } = require('../scripts/models.cjs');

const html = fs.readFileSync('index.html', 'utf8');
const code = ['feedback', 'coach'].map(name => fs.readFileSync('src/' + name + '.js', 'utf8')).join('\n');
const labels = ['ㅁ', 'ㅇ'];
const x = new Float64Array(400);
x[12] = 1;
const key = 'parallax.personal.v1.binary';

function open(raw, failures = 0) {
  const nodes = new Map([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => [id, {}]));
  const get = id => nodes.get(id);
  const data = new Map(raw === undefined ? [] : [[key, raw]]);
  const downloads = [];
  const localStorage = {
    getItem: k => data.get(k) ?? null,
    setItem(k, value) {
      if (this.full) throw Error('quota');
      data.set(k, value);
    },
    removeItem: k => data.delete(k),
  };
  const storage = new Proxy(localStorage, {
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
  });
  const events = {};
  const element = () => ({
    children: [],
    append(...items) {
      this.children.push(...items);
    },
    setAttribute() {},
    replaceChildren(...items) {
      this.children = items;
    },
  });
  Object.assign(get('mergeChoices'), element());
  Object.assign(get('originalList'), element());
  get('mergeDialog').close = () => {
    get('mergeDialog').open = false;
  };
  Object.assign(get('lessonList'), element(), {
    contains: node => get('lessonList').children.some(row => row.children.includes(node)),
  });
  Object.assign(get('editPreview'), element());
  get('editLabel').select = () => {};
  get('editTest').close = () => {
    get('editTest').open = false;
  };
  const context = {
    AbortController,
    Event,
    async restoreFeedback(kind, task, entries, progress, signal) {
      await new Promise(setImmediate);
      signal.throwIfAborted();
      if (failures-- > 0) throw Error('일시적인 계산 실패');
      const adapter = createFeedback(kind, task.labels, task.classify);
      adapter.restore(entries);
      return adapter;
    },
    dialog(id) {
      get(id).open = true;
    },
    normalizeRecords,
    planLessonMerge,
    Option: class {
      constructor(label, value) {
        this.label = label;
        this.value = value;
      }
    },
    lessonPreview: () => ({}),
    atob,
    btoa,
    localStorage: storage,
    Blob,
    download: blob => downloads.push(blob),
    createFeedback,
    document: { getElementById: get, createElement: element },
    window: {
      dispatchEvent() {},
      addEventListener(name, fn) {
        events[name] = fn;
      },
    },
    lessonCount: n => n + '개',
    createCommunity: () => ({
      select() {},
      invalidate() {},
      hide() {},
      snapshot: () => ({ enabled: true, shared: { count: 1 }, revision: '1234' }),
    }),
  };
  const createCoach = vm.runInNewContext(code + '\ncreateCoach;', context);
  let learns = 0;
  function classify(image, adjust) {
    if (adjust) {
      learns++;
      adjust(0)([0, 0]);
    }
    return [{ a: 0.5, b: 0.5 }];
  }
  const strokes = [
    [
      [0.1, 0.2],
      [0.5, 0.6],
    ],
  ];
  let mode = 'binary',
    pixels = x;
  const redraw = () => coach.classify(mode, pixels, '', strokes);
  const switchMode = (kind, image) => {
    mode = kind;
    pixels = image;
    redraw();
  };
  const task = { labels, classify, pixels: () => pixels };
  const coach = createCoach({ tasks: { binary: task, jamo: task }, redraw });
  const teach = () => {
    get('truth').value = 'ㅁ';
    get('truth').oninput();
    get('teachForm').onsubmit({ preventDefault() {} });
  };
  redraw();
  return {
    switchMode,
    strokes,
    get,
    data,
    downloads,
    localStorage,
    redraw,
    teach,
    events,
    coach,
    learns: () => learns,
  };
}

{
  const { coach, get, data, localStorage, teach, redraw, learns } = open();
  localStorage.full = true;
  teach();
  assert.match(get('lessonMessage').textContent, /저장되지/);
  assert.equal(coach.count, 1);
  const before = learns();
  coach.invalidate();
  redraw();
  assert.ok(learns() >= before + 2);
  assert.equal(coach.count, 1);
  assert.ok(!data.has(key));
  get('manageLessons').onclick();
  assert.equal(get('retrySave').hidden, false);
  localStorage.full = false;
  get('retrySave').onclick();
  assert.equal(JSON.parse(data.get(key)).length, 1);
}
for (const raw of ['{', 'null', '""', '[{"label":"ㄹ"}]', '']) {
  const { coach, get, data, teach, redraw } = open(raw);
  assert.equal(coach.evaluation('binary').personalProblem, 'corrupt');
  teach();
  coach.invalidate();
  redraw();
  assert.equal(data.get(key), raw);
  assert.match(get('lessonHint').textContent, /손상/);
  assert.equal(coach.count, 1);
  get('manageLessons').onclick();
  assert.equal(get('rawBackup').hidden, false);
  get('recoverLessons').onclick();
  assert.equal(data.get(key), raw);
  get('recoverLessons').onclick();
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅁ');
  assert.equal([...data].find(([k]) => k.startsWith(key + '.original.'))[1], raw);
}
{
  const { coach, events, get, teach, redraw, data } = open();
  teach();
  get('applyFeedback').checked = false;
  get('applyFeedback').onchange();
  get('truth').value = 'ㅇ';
  get('truth').oninput();
  coach.invalidate();
  redraw();
  assert.equal(get('applyFeedback').checked, false);
  events.storage({ key });
  assert.equal(get('applyFeedback').checked, false);
  assert.equal(get('truth').value, 'ㅇ');
  const meta = coach.metadata('binary');
  assert.equal(meta.personal_applied, 0);
  assert.equal(meta.personal_count, 1);
  assert.equal(meta.community_applied, 1);
  assert.equal(meta.community_revision, '1234');
  teach();
  assert.match(get('lessonMessage').textContent, /이미 저장/);
  data.set(key, '[]');
  get('truth').value = 'ㅇ';
  get('teachForm').onsubmit({ preventDefault() {} });
  assert.equal(data.get(key), '[]');
  assert.match(get('lessonHint').textContent, /덮어쓰지/);
}
console.log('임시 학습 유지, 손상된 원본 보호, 다른 탭과 실험 설정 변경 확인');
{
  const { get, data, localStorage, events, teach } = open();
  teach();
  localStorage.full = true;
  const submit = { preventDefault() {} };
  get('truth').value = 'ㅇ';
  get('teachForm').onsubmit(submit);
  localStorage.full = false;
  const stored = JSON.parse(data.get(key));
  const y = x.slice();
  y[14] = 1;
  stored.push({ label: 'ㅁ', data: createFeedback('binary', labels).encode(y) });
  data.set(key, JSON.stringify(stored));
  events.storage({ key });
  get('manageLessons').onclick();
  assert.equal(get('resolveLessons').hidden, false);
  get('resolveLessons').onclick();
  assert.equal(get('mergeDialog').open, true);
  const select = get('mergeChoices').children[0].children[1];
  select.value = 'ㅇ';
  select.onchange();
  get('mergeForm').onsubmit(submit);
  assert.deepEqual(
    JSON.parse(data.get(key)).map(r => r.label),
    ['ㅇ', 'ㅁ'],
  );
  assert.equal(get('resolveLessons').hidden, true);
  assert.match(get('backupMessage').textContent, /정답 변경 1개/);
}

{
  const adapter = createFeedback('binary', labels);
  const entries = [12, 13, 14].map(i => {
    const pixels = new Float64Array(400);
    pixels[i] = 1;
    return { data: adapter.encode(pixels), label: 'ㅁ' };
  });
  const { get, data, events } = open(JSON.stringify(entries));
  get('manageLessons').onclick();
  const edit = () => get('lessonList').children[1].children[2].onclick();
  edit();
  const submit = value => {
    get('editLabel').value = value;
    get('editTestForm').onsubmit({ preventDefault() {} });
  };
  submit('가');
  assert.deepEqual(JSON.parse(data.get(key)), entries);
  submit('ㅇ');
  entries[1].label = 'ㅇ';
  assert.deepEqual(JSON.parse(data.get(key)), entries);
  edit();
  data.set(key, JSON.stringify(entries.slice(1)));
  events.storage({ key });
  submit('ㅁ');
  assert.deepEqual(JSON.parse(data.get(key)), entries.slice(1));
  assert.match(get('backupMessage').textContent, /바뀌었습니다/);
}

const encoder = createFeedback('binary', labels);
const sample = { data: encoder.encode(x), label: 'ㅇ' };
{
  const { data, events, get, teach, localStorage } = open('{');
  teach();
  get('manageLessons').onclick();
  get('recoverLessons').onclick();
  const write = localStorage.setItem;
  localStorage.setItem = function (k, v) {
    if (k === key) throw Error('quota');
    write.call(this, k, v);
  };
  get('recoverLessons').onclick();
  localStorage.setItem = write;
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  get('resolveLessons').onclick();
  assert.equal(get('mergeDialog').open, true);
  const select = get('mergeChoices').children[0].children[1];
  select.value = 'ㅁ';
  select.onchange();
  get('mergeForm').onsubmit({ preventDefault() {} });
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅁ');
  assert.equal([...data.values()].filter(v => v === '{').length, 1);
}
const submit = { preventDefault() {} };
{
  const { data, events, get, teach, localStorage } = open('{');
  teach();
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  get('manageLessons').onclick();
  for (const id of ['rawBackup', 'recoverLessons']) assert.equal(get(id).hidden, false);
  assert.match(get('recoverLessons').textContent, /다른 탭과 기록 비교/);
  get('recoverLessons').onclick();
  assert.equal(get('mergeDialog').open, true);
  const choose = () => {
    const select = get('mergeChoices').children[0].children[1];
    select.value = 'ㅁ';
    select.onchange();
    get('mergeForm').onsubmit(submit);
  };
  localStorage.full = true;
  choose();
  assert.deepEqual(JSON.parse(data.get(key)), [sample]);
  assert.equal(get('rawBackup').hidden, false);
  localStorage.full = false;
  get('recoverLessons').onclick();
  choose();
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅁ');
  assert.equal([...data].find(([k]) => k.startsWith(key + '.original.'))[1], '{');
}
{
  const { data, events, get, teach, localStorage } = open(JSON.stringify([sample]));
  localStorage.full = true;
  teach();
  localStorage.full = false;
  data.set(key, 'broken');
  events.storage({ key });
  get('manageLessons').onclick();
  assert.equal(get('recoverLessons').hidden, false);
  assert.equal(get('rawBackup').hidden, false);
  get('recoverLessons').onclick();
  data.set(key, JSON.stringify([sample]));
  get('recoverLessons').onclick();
  assert.deepEqual(JSON.parse(data.get(key)), [sample]);
  assert.match(get('recoverLessons').textContent, /다른 탭과 기록 비교/);
  data.set(key, 'broken');
  events.storage({ key });
  get('recoverLessons').onclick();
  get('recoverLessons').onclick();
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅁ');
  assert.equal([...data].find(([k]) => k.startsWith(key + '.original.'))[1], 'broken');
}

async function checkInterruptedEdit() {
  const records = Array.from({ length: 12 }, (_, i) => {
    const p = new Float64Array(400);
    p[12 + i] = 1;
    return { data: encoder.encode(p), label: 'ㅁ' };
  });
  const { coach, get, data, redraw } = open(JSON.stringify(records));
  const settle = () => new Promise(setImmediate);
  await settle();
  get('manageLessons').onclick();
  get('lessonList').children[0].children[2].onclick();
  get('editLabel').value = 'ㅇ';
  get('editTestForm').onsubmit(submit);
  assert.equal(coach.restoring, true);
  records.at(-1).label = 'ㅇ';
  assert.deepEqual(JSON.parse(data.get(key)), records);
  get('lessons').open = false;
  coach.visible(false);
  coach.invalidate();
  await settle();
  assert.deepEqual(JSON.parse(data.get(key)), records);
  redraw();
  await settle();
  assert.equal(coach.restoring, false);
  assert.equal(coach.evaluation('binary').personal.serialize().at(-1).label, 'ㅇ');
  console.log('설정 변경 전 편집 저장과 손상 원본·다른 탭 충돌 복구 확인');
}
checkInterruptedEdit().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

{
  const other = x.slice();
  other[11] = 1;
  const second = { data: encoder.encode(other), label: 'ㅁ' };
  const raw = JSON.stringify([sample, second, { data: sample.data.replace(/=+$/, ''), label: 'ㅁ' }]);
  const { coach, get, teach, data } = open(raw);
  assert.equal(coach.evaluation('binary').personalProblem, 'answers');
  assert.equal(coach.count, 1);
  assert.equal(get('teachNow').disabled, true);
  teach();
  assert.equal(data.get(key), raw);
  get('manageLessons').onclick();
  assert.equal(get('restore').disabled, true);
  assert.equal(get('rawBackup').hidden, false);
  get('resolveLessons').onclick();
  assert.equal(get('mergeChoices').children.length, 1);
  const select = get('mergeChoices').children[0].children[1];
  assert.deepEqual(
    select.children.map(o => o.value),
    ['', 'ㅇ', 'ㅁ'],
  );
  assert.equal(data.get(key), raw);
  select.value = 'ㅁ';
  select.onchange();
  get('mergeForm').onsubmit(submit);
  assert.deepEqual(JSON.parse(data.get(key)), [{ ...sample, label: 'ㅁ' }, second]);
  assert.equal(get('teachNow').disabled, false);
  assert.equal(coach.count, 2);
}

async function checkOriginals() {
  const { get, events, data, downloads } = open('broken A');
  data.set(key, 'broken B');
  events.storage({ key });
  get('manageLessons').onclick();
  const list = get('originalList');
  for (const expected of [
    ['broken A', 'broken B'],
    ['broken B', 'broken A'],
  ]) {
    assert.equal(list.children.length, 2);
    for (const [i, option] of list.children.entries()) {
      list.value = option.value;
      get('rawBackup').onclick();
      assert.equal(await downloads.pop().text(), expected[i]);
    }
    if (expected[0] === 'broken A') {
      get('recoverLessons').onclick();
      get('recoverLessons').onclick();
      get('manageLessons').onclick();
    }
  }
  console.log('저장된 정답 충돌과 보관 날짜별 원본 다운로드 확인');
}
checkOriginals().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkRestore() {
  const { coach, events, data, redraw } = open();
  const adapter = createFeedback('binary', labels);
  const records = Array.from({ length: 12 }, (_, i) => {
    const pixels = new Float64Array(400);
    pixels[i] = 1;
    return { data: adapter.encode(pixels), label: labels[i % 2] };
  });
  const raw = JSON.stringify(records);
  const previous = open(undefined, 1);
  previous.teach();
  assert.equal(previous.coach.count, 1);
  previous.data.set(key, raw);
  previous.events.storage({ key });
  await new Promise(setImmediate);
  assert.equal(previous.redraw(), null);
  assert.equal(previous.coach.restoreFailed, true);
  assert.equal(previous.coach.predictAt('binary', x, 35, true), null);
  assert.ok(previous.coach.predictAt('binary', x, 35, false));
  assert.equal(previous.coach.metadata('binary').personal_applied, 0);
  assert.equal(previous.coach.count, 0);
  previous.get('manageLessons').onclick();
  previous.get('retrySave').onclick();
  await new Promise(setImmediate);
  assert.equal(previous.coach.restoreFailed, false);
  assert.equal(previous.coach.count, 12);
  const failed = open(raw, 1);
  await new Promise(setImmediate);
  failed.get('manageLessons').onclick();
  assert.equal(failed.get('retrySave').hidden, false);
  assert.equal(failed.get('recoverLessons').hidden, true);
  assert.equal(failed.get('teachNow').disabled, true);
  assert.equal(failed.get('backup').disabled, false);
  assert.doesNotMatch(failed.get('storageWarning').textContent, /손상/);
  assert.equal(failed.data.get(key), raw);
  failed.get('backup').onclick();
  assert.deepEqual(JSON.parse(await failed.downloads[0].text()).entries, records);
  failed.get('retrySave').onclick();
  await new Promise(setImmediate);
  assert.equal(failed.coach.count, 12);
  assert.equal(failed.get('retrySave').hidden, true);
  assert.equal(failed.get('teachNow').disabled, false);
  assert.equal(failed.data.get(key), raw);

  data.set(key, raw);
  events.storage({ key });
  assert.equal(coach.restoring, true);
  assert.equal(redraw(), null);
  assert.equal(coach.predictAt('binary', x, 35, true), null);
  assert.ok(coach.predictAt('binary', x, 35, false));
  await new Promise(setImmediate);
  assert.equal(coach.restoring, false);
  assert.equal(coach.count, 12);
  assert.ok(redraw());
}
checkRestore().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

{
  const { teach, get, data, events } = open();
  teach();
  get('manageLessons').onclick();
  get('lessonList').children[0].children[2].onclick();
  get('editLabel').value = 'ㅇ';
  get('editTestForm').onsubmit(submit);
  assert.equal(get('truth').value, 'ㅇ');
  get('teachForm').onsubmit(submit);
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅇ');
  data.set(key, JSON.stringify([{ ...sample, label: 'ㅁ' }]));
  events.storage({ key });
  assert.equal(get('truth').value, 'ㅁ');
  get('truth').value = '';
  get('truth').oninput();
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  assert.equal(get('truth').value, '');
}

{
  const other = x.slice();
  other[74] = 1;
  const entries = [sample, { data: encoder.encode(other), label: 'ㅁ' }];
  const { get, coach, data, redraw } = open(JSON.stringify(entries));
  get('manageLessons').onclick();
  const adapter = coach.evaluation('binary').personal;
  const restore = adapter.restore;
  adapter.restore = () => {
    throw Error('일시적인 계산 실패');
  };
  const staleDelete = get('lessonList').children[1].children[4].onclick;
  get('lessonList').children[0].children[2].onclick();
  get('editLabel').value = 'ㅇ';
  get('editTestForm').onsubmit(submit);
  entries[1].label = 'ㅇ';
  assert.deepEqual(JSON.parse(data.get(key)), entries);
  assert.equal(get('lessonList').children[0].children[1].textContent, 'ㅇ');
  assert.equal(get('retrySave').hidden, false);
  assert.equal(get('lessonList').inert, true);
  assert.equal(get('backup').disabled, false);
  assert.equal(get('removeAll').disabled, true);
  assert.equal(redraw(), null);
  adapter.restore = restore;
  staleDelete();
  assert.deepEqual(JSON.parse(data.get(key)), entries);
  get('retrySave').onclick();
  assert.ok(redraw());
  staleDelete();
  assert.deepEqual(JSON.parse(data.get(key)), entries);
  get('lessonList').children[1].children[4].onclick();
  assert.deepEqual(JSON.parse(data.get(key)), entries.slice(1));
}

for (const preview of [false, true]) {
  const { get, coach, teach, events, data, strokes, switchMode } = open();
  teach();
  switchMode('jamo', x);
  const changed = x.slice();
  changed[74] = 1;
  strokes.push([
    [0.1, 0.6],
    [0.2, 0.7],
  ]);
  switchMode('jamo', changed);
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  if (preview) assert.equal(coach.draftAnswer(strokes, 'binary'), 'ㅁ');
  switchMode('binary', changed);
  assert.equal(get('truth').value, 'ㅁ');
  assert.equal(coach.evaluation('binary').personal.labelFor(sample.data), 'ㅇ');
}
console.log('복원 실패 후 편집 차단과 모드 전환 시 변경된 글씨의 정답 유지 확인');

{
  const { get, teach, localStorage, data } = open();
  teach();
  localStorage.full = true;
  get('manageLessons').onclick();
  get('lessonList').children[0].children[2].onclick();
  get('editLabel').value = 'ㅇ';
  get('editTestForm').onsubmit(submit);
  assert.equal(get('truth').value, 'ㅇ');
  assert.equal(JSON.parse(data.get(key))[0].label, 'ㅁ');
  localStorage.full = false;
  get('retrySave').onclick();
  assert.equal(get('truth').value, 'ㅇ');
  get('teachForm').onsubmit(submit);
  assert.deepEqual(JSON.parse(data.get(key)), [sample]);
}
for (const manual of [false, true]) {
  const { get, teach, switchMode, events, data } = open();
  teach();
  const y = x.slice();
  y[31] = 1;
  switchMode('binary', y);
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  assert.equal(get('truth').value, 'ㅁ');
  if (manual) {
    get('truth').value = '';
    get('truth').oninput();
  }
  switchMode('binary', x);
  assert.equal(get('truth').value, manual ? '' : 'ㅇ');
}
for (const problem of ['read', 'corrupt']) {
  const { coach, teach, events, get, localStorage, data } = open();
  teach();
  const read = localStorage.getItem;
  if (problem === 'corrupt') data.set(key, '{');
  else
    localStorage.getItem = () => {
      throw Error('read');
    };
  events.storage({ key });
  assert.match(coach.predictionNote, /임시 판정.*남아 있는/);
  assert.equal(coach.metadata('binary').personal_status, problem);
  assert.equal(coach.metadata('binary').personal_applied, 1);
  get('teachForm').onsubmit(submit);
  assert.doesNotMatch(get('lessonMessage').textContent, /이미 저장/);
  assert.match(get('lessonMessage').textContent, /손상|읽지 못/);
  localStorage.getItem = read;
  get('manageLessons').onclick();
  if (problem === 'corrupt') {
    get('recoverLessons').onclick();
    get('recoverLessons').onclick();
  } else get('retrySave').onclick();
  assert.equal(coach.predictionNote, '');
  assert.equal(coach.metadata('binary').personal_status, 'ok');
}

// 읽기 실패 사이에 다른 탭이 전체 삭제한 경우 예전 두 장을 되살리지 않는다.
{
  const second = x.slice();
  second[13] = 1;
  const { get, localStorage, events, data, switchMode, teach } = open(
    JSON.stringify([sample, { data: encoder.encode(second), label: 'ㅁ' }]),
  );
  const read = localStorage.getItem;
  data.delete(key);
  localStorage.getItem = () => {
    throw Error('read');
  };
  events.storage({ key });
  localStorage.getItem = read;
  const fresh = x.slice();
  fresh[45] = 1;
  switchMode('binary', fresh);
  teach();
  assert.equal(data.has(key), false);
  assert.match(get('lessonMessage').textContent, /다른 탭/);
  get('manageLessons').onclick();
  get('resolveLessons').onclick();
  assert.equal(get('mergeChoices').children.length, 0);
  get('mergeForm').onsubmit(submit);
  assert.deepEqual(JSON.parse(data.get(key)), [{ data: encoder.encode(fresh), label: 'ㅁ' }]);
}

for (const typing of [false, true]) {
  const { data, get, teach, events } = open();
  teach();
  data.delete(key);
  events.storage({ key });
  assert.equal(get('truth').value, '');
  if (typing) {
    get('truth').value = 'ㅁ';
    get('truth').oninput();
  }
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  assert.equal(get('truth').value, typing ? 'ㅁ' : 'ㅇ');
  if (!typing) get('teachForm').onsubmit(submit);
  assert.deepEqual(JSON.parse(data.get(key)), [sample]);
}
{
  const { data, get, teach, events, localStorage } = open();
  teach();
  localStorage.full = true;
  get('manageLessons').onclick();
  const edit = label => {
    get('lessonList').children[0].children[2].onclick();
    get('editLabel').value = label;
    get('editTestForm').onsubmit(submit);
  };
  edit('ㅇ');
  data.set(key, JSON.stringify([sample]));
  events.storage({ key });
  edit('ㅁ');
  assert.equal(get('truth').value, 'ㅁ');
  assert.deepEqual(JSON.parse(data.get(key)), [sample]);
  assert.match(get('lessonHint').textContent, /다른 탭/);
}
