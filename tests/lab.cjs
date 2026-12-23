// 분석창은 실제 HTML의 버튼과 입력 필드에 연결하고 그림 출력만 생략한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { blockAtlas, blocks, mistakeList, transformInk, occlusion } = require('../scripts/models.cjs');

const html = fs.readFileSync('index.html', 'utf8');
const elements = new Map();
function element() {
  return {
    dataset: {},
    children: [],
    style: { setProperty() {} },
    classList: { remove() {}, toggle() {} },
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    setAttribute() {},
    getContext() {
      return { clearRect() {}, drawImage() {}, fillRect() {} };
    },
  };
}
for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
  assert.ok(!elements.has(id), '중복된 id ' + id);
  elements.set(id, element());
}
const $ = id => {
  assert.ok(elements.has(id), '누락된 id ' + id);
  return elements.get(id);
};
const tabs = new Map();
for (const [, panel] of html.matchAll(/data-panel="(\w+)"/g)) {
  const button = element();
  button.dataset.panel = panel;
  $('analysisTabs').append(button);
  tabs.set(panel, button);
}
const atlas = blockAtlas();
const context = {
  URL,
  experimentURL: () => 'https://example.com/',
  syncErrorAddress() {},
  $,
  blocks,
  blockMode: true,
  isMulticlass: true,
  writing: false,
  epoch: 35,
  glyph: blocks.index('먪'),
  view: atlas.subset(),
  visibleFrames: () => context.view.frames,
  taskKind: () => 'block',
  mistakeList,
  syllableAccuracy: require('../scripts/models.cjs').syllableAccuracy,
  transformInk,
  occlusion,
  coach: { restoreFailed: false, predictAt: (kind, x, at) => atlas.classify(x, null, at)[0] },
  lessonPreview: x => x,
  quickAnswer: p => p.label,
  lessonCount: String,
  formatCount: String,
  window: { addEventListener() {} },
  document: { createElement: element, getElementById: $ },
  Option: class {},
  dialog() {},
  clearTimeout() {},
  setTimeout(fn) {
    fn();
  },
};
vm.runInNewContext(fs.readFileSync('src/lab.js', 'utf8') + '\nsetupAnalysis();', context);

context.glyph = blocks.index('각');
$('openAnalysis').onclick();
assert.match($('mistakeName').textContent, /^정답 굃/);
tabs.get('heat').onclick();
assert.match($('heatNote').textContent, /^각/);
assert.equal($('returnSource').hidden, true);
tabs.get('mistakes').onclick();
$('openHeat').onclick();
assert.match($('heatNote').textContent, /^굃/);
$('returnSource').onclick();
assert.match($('heatNote').textContent, /^각/);
context.glyph = blocks.index('먪');
for (const button of [tabs.get('heat'), $('openHeat')]) {
  $('openAnalysis').onclick();
  $('mistakeKind').value = '4';
  $('mistakeKind').onchange();
  $('nextMistake').onclick();
  assert.match($('mistakeName').textContent, /정답 듙/);
  button.onclick();
  assert.match($('heatNote').textContent, /^듙/);
  assert.match($('answerA').textContent, /듈/);
  $('mapA').onkeydown({ key: 'ArrowRight', preventDefault() {} });
  assert.match($('heatReadout').textContent, /행 .*열 가림/);
  $('returnSource').onclick();
  assert.match($('heatNote').textContent, /^먪/);
}
{
  const predict = context.coach.predictAt;
  Object.assign(context, { writing: true, ink: blocks.image(0), inkTitle: () => '손글씨', sampleName: '' });
  context.coach.restoring = true;
  context.coach.predictAt = () => assert.fail('복원 중 이전 판정으로 히트맵 계산');
  $('openAnalysis').onclick();
  assert.equal($('heatBody').hidden, true);
  assert.match($('heatNote').textContent, /복원 중/);
  context.coach.restoring = false;
  context.coach.restoreFailed = true;
  tabs.get('heat').onclick();
  assert.equal($('heatBody').hidden, true);
  assert.match($('heatNote').textContent, /복원 실패/);
  context.coach.restoreFailed = false;
  context.coach.predictAt = predict;
  tabs.get('heat').onclick();
  assert.equal($('heatBody').hidden, false);
  assert.match($('heatReadout').textContent, /최대/);
  context.ink = blocks.image(blocks.index('각'));
  $('openAnalysis').onclick();
  const canvas = $('mapA');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 360 });
  canvas.onpointermove({ currentTarget: canvas, clientX: 90, clientY: 210 });
  assert.match($('heatReadout').textContent, /A 0\.05%p 미만 감소.*B 0\.05%p 미만 증가/);
  canvas.onpointermove({ currentTarget: canvas, clientX: 150, clientY: 30 });
  assert.match($('heatReadout').textContent, /A 0\.0%p.*B 0\.0%p/);
  context.writing = false;
}
console.log('두 히트맵 경로, 선택 칸, 처음 글자로 돌아가기와 복원 중 대기 확인');

async function checkEvaluation() {
  const { createFeedback, createEvaluation } = require('../scripts/models.cjs');
  const classify = (x, adjust, at) => atlas.classify(x, adjust, at);
  const personal = createFeedback('block', blocks.labels, classify);
  const key = 'parallax.evaluation.v1.block';
  const storage = new Map();
  let backup;
  Object.assign(context, {
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
    performance,
    Blob,
    atob,
    btoa,
    createEvaluation,
    pct: n => n * 100 + '%',
    download(blob, name) {
      assert.equal(name, 'block-evaluation.json');
      backup = blob;
    },
  });
  vm.runInNewContext(fs.readFileSync('src/feedback.js', 'utf8'), context);
  context.coach.evaluation = () => ({ personal, classify, labels: blocks.labels, errorText: '잘못된 정답' });
  $('analysis').open = true;
  $('testTable').removeAttribute = () => {};
  $('editLabel').select = $('editTest').close = () => {};
  const data = personal.encode(blocks.image(blocks.index('한')));
  storage.set(key, JSON.stringify([{ data, label: '글' }]));
  tabs.get('effects').onclick();
  function checkActions(locked) {
    for (const row of $('testList').children) {
      assert.equal(row.children[2].disabled, locked);
      assert.equal(row.children[3].disabled, locked);
    }
  }
  checkActions(false);
  $('testList').children[0].children[2].onclick();
  const event = { preventDefault() {} };
  $('editLabel').value = 'ㅁ';
  $('editTestForm').onsubmit(event);
  assert.equal($('editError').textContent, '잘못된 정답');
  $('editLabel').value = '한';
  $('editTestForm').onsubmit(event);
  assert.equal(JSON.parse(storage.get(key))[0].label, '한');
  $('testBackup').onclick();
  const json = await backup.text();
  const payload = JSON.parse(json);
  assert.deepEqual(payload, {
    format: 'parallax-evaluation-v1',
    kind: 'block',
    entries: [{ data, label: '한' }],
  });
  $('testList').children[0].children[3].onclick();
  assert.ok(!storage.has(key));
  const restore = file => $('testFile').onchange({ target: { files: [file] } });
  await restore(backup);
  assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
  for (const change of [
    { kind: 'jamo' },
    { format: 'parallax-lessons-v1' },
    { entries: [{ label: '한', data: 'bad' }] },
    { entries: [{ label: 'ㅁ', data }] },
  ]) {
    await restore(new Blob([JSON.stringify({ ...payload, ...change })]));
    assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
  }
  $('mergeDialog').close = () => {};
  await restore(
    new Blob([
      JSON.stringify({
        ...payload,
        entries: [
          { label: '글', data: data + '\n' },
          { label: '별', data },
        ],
      }),
    ]),
  );
  assert.equal($('mergeChoices').children.length, 1);
  const select = $('mergeChoices').children[0].children[1];
  assert.equal(select.children.length, 4);
  assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
  select.value = '별';
  select.onchange();
  $('mergeForm').onsubmit(event);
  assert.equal(JSON.parse(storage.get(key))[0].label, '별');
  const models = context.coach.evaluation();
  context.coach.evaluation = () => ({ ...models, personalProblem: 'restore' });
  tabs.get('effects').onclick();
  assert.match($('testSummary').textContent, /평가 중단/);
  assert.equal($('testResults').children.length, 0);
  assert.equal($('addTest').hidden, true);
  context.coach.evaluation = () => ({ ...models, personalProblem: 'corrupt' });
  tabs.get('effects').onclick();
  assert.match($('testSummary').textContent, /임시 결과/);
  assert.match($('personalWarning').textContent, /개인 학습/);
  assert.equal($('testConnection').hidden, true);
  context.coach.evaluation = () => models;
  $('testConfirm').focus = () => {};
  storage.set(key, '{');
  tabs.get('effects').onclick();
  assert.equal($('personalWarning').hidden, true);
  assert.equal($('testRecovery').hidden, false);
  assert.equal($('testRestore').disabled, false);
  await restore(backup);
  assert.equal(storage.get(key), '{');
  assert.equal($('testConfirm').hidden, false);
  const write = context.localStorage.setItem;
  context.localStorage.setItem = (k, v) => {
    if (k === key) throw Error('quota');
    write(k, v);
  };
  for (let n = 0; n < 2; n++) {
    $('testConfirm').onclick();
    assert.match($('testMessage').textContent, /저장하지 못/);
    assert.equal(storage.get(key), '{');
    assert.equal([...storage.keys()].filter(k => k.startsWith(key + '.original.')).length, 1);
  }
  context.localStorage.setItem = write;
  $('testConfirm').onclick();
  assert.equal([...storage].find(([k]) => k.startsWith(key + '.original.'))[1], '{');
  assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
  // 정답이 충돌하면 저장 순서와 상관없이 어느 쪽도 집계하지 않는다.
  for (const pair of [
    ['한', '글'],
    ['글', '한'],
  ]) {
    const original = JSON.stringify([
      { data, label: pair[0] },
      { data: data + '\n', label: pair[1] },
    ]);
    storage.set(key, original);
    tabs.get('effects').onclick();
    assert.equal($('testConflicts').hidden, false);
    checkActions(true);
    assert.match($('testSummary').textContent, /평가 0 · 제외 2/);
    assert.equal($('testRestore').disabled, true);
    $('resolveTests').onclick();
    assert.equal($('mergeChoices').children.length, 1);
    $('mergeForm').onsubmit(event);
    assert.equal(storage.get(key), original);
    const select = $('mergeChoices').children[0].children[1];
    select.value = '한';
    select.onchange();
    $('mergeForm').onsubmit(event);
    assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
    assert.equal($('testConflicts').hidden, true);
    checkActions(false);
    assert.match($('testSummary').textContent, /평가 1 · 제외 0/);
  }
  storage.set(key, JSON.stringify([...payload.entries, { data, label: '글' }]));
  tabs.get('effects').onclick();
  $('resolveTests').onclick();
  const stale = $('mergeChoices').children[0].children[1];
  stale.value = '글';
  stale.onchange();
  storage.set(key, JSON.stringify(payload.entries));
  $('mergeForm').onsubmit(event);
  assert.deepEqual(JSON.parse(storage.get(key)), payload.entries);
  assert.match($('testMessage').textContent, /다른 탭/);
  const many = Array.from({ length: 32 }, (_, i) => ({
    label: blocks.labels[i],
    data: personal.encode(blocks.image(i)),
  }));
  storage.set(key, JSON.stringify(many));
  tabs.get('effects').onclick();
  $('moreTests').onclick();
  const list = $('testList');
  assert.equal(list.children.length, 32);
  checkActions(false);
  list.scrollTop = 310;
  $('analysis').scrollTop = 110;
  list.children[30].children[2].onclick();
  $('editLabel').value = '한';
  $('editTestForm').onsubmit(event);
  assert.equal(JSON.parse(storage.get(key))[1].label, '한');
  assert.equal(list.children.length, 32);
  assert.equal(list.scrollTop, 310);
  assert.equal($('analysis').scrollTop, 110);
  assert.equal(personal.count, 0);
  console.log('평가 정답 수정, 백업·복원, 중복 및 학습 기록 분리 확인');
}
checkEvaluation().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
