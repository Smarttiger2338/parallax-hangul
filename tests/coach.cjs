const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createFeedback } = require('../scripts/models.cjs');

const html = fs.readFileSync('index.html', 'utf8');
const code = fs.readFileSync('src/coach.js', 'utf8');
const labels = ['ㅁ', 'ㅇ'];
const x = new Float64Array(400);
x[12] = 1;
const key = 'parallax.personal.v1.binary';

function open(raw) {
  const nodes = new Map([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => [id, {}]));
  const get = id => nodes.get(id);
  const data = new Map(raw === undefined ? [] : [[key, raw]]);
  const localStorage = {
    getItem: k => data.get(k) ?? null,
    setItem(k, value) {
      if (this.full) throw Error('quota');
      data.set(k, value);
    },
    removeItem: k => data.delete(k),
  };
  const events = {};
  const element = () => ({ append() {}, setAttribute() {}, replaceChildren() {} });
  Object.assign(get('lessonList'), element());
  const context = {
    dialog() {},
    lessonPreview() {},
    localStorage,
    createFeedback,
    document: { getElementById: get, createElement: element },
    window: {
      addEventListener(name, fn) {
        events[name] = fn;
      },
    },
    lessonCount: n => n + '개',
    createCommunity: () => ({
      select() {},
      invalidate() {},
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
  const redraw = () => coach.classify('binary', x);
  const coach = createCoach({ tasks: { binary: { labels, classify } }, redraw });
  const teach = () => {
    get('truth').value = 'ㅁ';
    get('teachForm').onsubmit({ preventDefault() {} });
  };
  redraw();
  return { get, data, localStorage, redraw, teach, events, coach, learns: () => learns };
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
