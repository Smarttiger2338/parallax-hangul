const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { jamo, blocks, trainingKey, ensembleAnswer } = require('../scripts/models.cjs');

// 모델 로딩을 보류하고 주소 해석과 실제 CSV 버튼이 만든 파일을 검사한다.
const app = fs.readFileSync('src/app.js', 'utf8');
function page(url) {
  const element = () => ({
    setAttribute() {},
    removeAttribute() {},
    setCustomValidity(message) {
      this.error = message;
    },
    reportValidity() {},
    append() {},
    querySelector: element,
  });
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const pending = () => new Promise(() => {});
  const context = vm.createContext({
    URLSearchParams,
    Blob,
    clearInterval,
    AbortController,
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimeout,
    Option: class {},
    location: new URL(url, 'https://example.org/'),
    window: { addEventListener() {} },
    document: {
      createElement: element,
      getElementById: get,
      querySelector: element,
      querySelectorAll: () => [],
      addEventListener(name, handler) {
        context[name] = handler;
      },
    },
    ensembleAnswer,
    scoreText: String,
    binaryLabel: p => (p >= 0.5 ? 'ㅇ' : 'ㅁ'),
    history: { state: null },
    createScene() {
      return {
        mapState: () => ({ scale: 2.25, x: -0.8, y: -0.25 }),
        restoreMap: (map, changed) => {
          context.restored = map;
          context.centered = changed;
        },
      };
    },
    createLab() {},
    createPad(canvas, update) {
      return (paths, label, silent) => update(paths || [], label, silent);
    },
    setupAnalysis() {},
    rasterInk() {},
    createBlocks: () => blocks,
    createJamo: () => jamo,
    trainedFrames: pending,
    loadCheckpoints: pending,
    blockModelId: 'block-v3',
    trainingKey,
    createCoach: () => ({
      restoreFailed: false,
      visible() {},
      invalidate() {},
      clearReport() {},
      metadata: () => ({
        personal_applied: 0,
        personal_count: 2,
        personal_status: 'read',
        community_applied: 1,
        community_count: 1,
        community_revision: 'abcdef',
        community_status: 'stale',
        community_synced_at: '2026-12-21T00:50:00.000Z',
      }),
    }),
    capture(blob, name) {
      context.filename = name;
      context.file = blob;
    },
  });
  const run = script => vm.runInContext(script, context);
  run(app);
  run('download = capture;');
  return { run, get, context };
}

const blank = page('?id=&group=&seed=%20#vol').run('initial');
assert.equal(blank.id, null);
assert.equal(blank.group, -1);
assert.equal(blank.config.seed, 42);
const lookupPage = page('#syllables');
lookupPage.get('lookup').value = 'ㄱ';
lookupPage.get('findBlock').onsubmit({ preventDefault() {} });
assert.ok(lookupPage.get('lookup').error);
lookupPage.run("setLookup('한')");
assert.equal(lookupPage.get('lookup').error, '');
const jamoLink = page('?epoch=36&id=285&group=30#vol');
assert.equal(jamoLink.run('initialLetterId'), 285);
assert.equal(jamoLink.run('binaryGlyph'), 556);
assert.equal(jamoLink.run("route('#write-block').mode"), 'write');
assert.equal(jamoLink.run("route('#consonants').group"), -2);
const binary = page('?id=79&group=30#binary');
assert.equal(binary.run('binaryGlyph'), 79);
assert.equal(binary.run('initialLetterId'), -1);
assert.equal(binary.run('filterIndex'), -1);
assert.equal(page('?id=176#syllables').run('initialLetterId'), -1);

async function checkExports() {
  const { run, get, context } = jamoLink;
  run(`
    experimentTime = '2026-12-21T01:00:00.000Z';
    const answer = {winner:[0],score:[1],target:[1]};
    view = {c:-1, indices:[0],frames:[{a:answer,b:answer}]};
    frames = [{a:[0.7],b:[0.5]}];
    const prediction={label:'ㄱ',score:1,ranked:[{label:'ㄱ',score:1}]};
  `);
  for (const kind of ['block', 'jamo', 'binary']) {
    for (const source of ['validation', 'handwriting', 'example']) {
      context.kind = kind;
      context.source = source;
      run(`
        blockMode = kind === 'block';
        isMulticlass = kind !== 'binary';
        writing = source !== 'validation';
        sampleName = source === 'example' ? 'ㄱ' : '';
        results = [isMulticlass ? {a:prediction,b:prediction,diff:false} : {a:0.7,b:0.5,diff:false}];
      `);
      get('csv').onclick();
      const [header, row] = (await context.file.text())
        .trim()
        .split('\r\n')
        .map(s => s.split(','));
      assert.equal(header.length, row.length);
      const field = name => row[header.indexOf(name)];
      assert.equal(field('source'), source);
      if (source !== 'validation') assert.equal(field('ensemble_label'), kind === 'binary' ? 'ㅇ' : 'ㄱ');
      assert.equal(field('model_version'), kind === 'block' ? 'block-v3' : kind + '-v1');
      assert.equal(field('experiment_at'), '2026-12-21T01:00:00.000Z');
      assert.equal(field('personal_count'), source === 'handwriting' ? '2' : '0');
      assert.equal(field('personal_applied'), '0');
      assert.equal(field('personal_status'), source === 'handwriting' ? 'read' : 'unused');
      assert.equal(field('community_applied'), source === 'handwriting' ? '1' : '0');
      assert.equal(field('community_revision'), source === 'handwriting' ? 'abcdef' : '');
      assert.equal(field('community_status'), source === 'handwriting' ? 'stale' : 'unused');
    }
  }
  const lines = run(
    "pngCaption({community_status:'stale',community_synced_at:'2026-12-21T00:50:00.000Z',source:'handwriting'},'임시 판정')",
  );
  assert.match(lines.join(' '), /이전 자료.*2026-12-21T00:50:00.000Z.*임시 판정/);
  const disabled = run(
    "pngCaption({community_status:'off',community_connection:'offline',source:'handwriting'},'')",
  );
  assert.match(disabled.join(' '), /미적용.*꺼짐.*연결 실패/);
  console.log('링크의 모드별 표본 번호와 CSV 실험 조건 확인');
}
checkExports().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkBlockDetail() {
  const { blockAtlas, answerScore } = require('../scripts/models.cjs');
  const atlas = blockAtlas();
  const { run, get, context } = page('?epoch=36&id=1#syllables');
  Object.assign(context, { atlasForTest: atlas, answerScore });
  run(
    'view=atlasForTest.subset(0,0);glyph=1;record={index:glyph,...atlasForTest.record(glyph)};updateSaveButtons()',
  );
  assert.equal(get('glyphCsv').hidden, false);
  assert.match(get('saveNote').textContent, /65,535/);
  get('csv').onclick();
  const csv = (await context.file.text()).trim().split('\r\n');
  assert.match(csv[0], /score_format$/);
  const rounded = csv.find(row => row.startsWith('36,각,')).split(',');
  assert.equal(rounded.at(-1), 'rounded_1_over_65535');
  assert.equal(+rounded[3], atlas.subset(0, 0).frames[35].a.score[1]);
  assert.equal(+rounded[4], +rounded[3]);
  get('glyphCsv').onclick();
  const rows = (await context.file.text()).trim().split('\r\n');
  assert.equal(rows.length, 37);
  assert.equal(context.filename, 'syllable-각.csv');
  const data = atlas.record(1).scores;
  rows.slice(1).forEach((line, j) => {
    const cells = line.split(',');
    assert.equal(cells.at(-1), 'float64');
    assert.equal(cells[1], '각');
    for (const [k, offset] of [
      ['a', 2],
      ['b', 5],
    ]) {
      assert.equal(cells[offset], data[j][k].label);
      assert.equal(+cells[offset + 1], data[j][k].score);
      assert.equal(+cells[offset + 2], answerScore(data[j][k], '각'));
    }
  });
  assert.ok(data[35].a.score < 1);
  run('writing=true;updateSaveButtons()');
  assert.equal(get('glyphCsv').hidden, true);
}
checkBlockDetail().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkHistory() {
  const { run, get, context } = page('?epoch=36&id=285&group=30#vol');
  const stack = [];
  context.URL = URL;
  context.history = {
    state: null,
    replaceState(state, title, url) {
      this.state = structuredClone(state);
      context.location = new URL(url);
    },
    pushState(state, title, url) {
      stack.push(this.state);
      this.replaceState(state, title, url);
    },
  };
  run(`
    navigation=Promise.resolve();
    view={};
    draw=()=>{};
    glyph=letterGlyph=285;
    syncAddress(false,true);
    select(35,336);
  `);
  assert.equal(context.location.searchParams.get('id'), '336');
  run('flat=true;syncAddress(true);filterIndex=-2;glyph=222;flat=false;syncAddress(true);');
  const target = stack.pop();
  assert.equal(target.parallax.id, 336);
  assert.equal(target.parallax.mode, 'map');
  context.history.replaceState(target, '', target.url);
  await run(`
    train=async mode=>{flat=mode==='map';glyph=letterGlyph;view={};};
    followAddress();
    navigation;
  `);
  assert.equal(run('glyph'), 336);
  assert.deepEqual(context.restored, { scale: 2.25, x: -0.8, y: -0.25 });
  assert.equal(get('letterFilter').value, '30');
  const before = stack.length;
  run("chooseTask(true);chooseView('map');syncAddress(true)");
  assert.equal(stack.length, before);
  assert.equal(run('flat'), true);
  assert.equal(run('epoch'), 35);
  assert.equal(context.location.href, target.url);
  run("sampleName='ㅏ'; writing=tracking=true; flat=false; syncAddress();");
  const example = context.history.state;
  assert.equal(example.parallax.example, 'ㅏ');
  assert.equal(example.parallax.mode, 'trace');
  assert.ok(!example.url.includes(encodeURIComponent('ㅏ')));
  run("sampleName=''; tracking=false; train=async mode=>{rasterize();tracking=mode==='trace' && !!ink;};");
  context.rasterInk = strokes => (strokes.length ? [1] : null);
  await run('followAddress();navigation;');
  assert.equal(run('sampleName'), 'ㅏ');
  assert.equal(run('tracking'), true);
  await run("sampleName='';tracking=false;start();");
  assert.equal(run('sampleName'), 'ㅏ');
  assert.equal(run('tracking'), true);
  assert.equal('paths' in context.history.state.parallax, false);
  console.log('회차와 선택 표본, 필터와 단면 방문 기록 복원 확인');
}
checkHistory().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkModeRestore() {
  const { run, context, get } = page('?epoch=36&id=56#syllables');
  context.URL = URL;
  const initial = run('initial');
  const saved = {
    ...initial,
    example: '',
    config: { mode: 'custom', rate: 0.15, seed: 517 },
    positions: {
      binary: { epoch: 34, id: 969 },
      jamo: { epoch: 22, id: 285, group: 30 },
      block: { epoch: 35, id: 56, level: 0 },
    },
  };
  context.history = {
    state: { url: context.location.href, parallax: saved },
    replaceState(state, title, url) {
      this.state = structuredClone(state);
      context.location = new URL(url);
    },
  };
  const modal = get('loadError');
  modal.close = () => (modal.open = false);
  modal.showModal = () => (modal.open = true);
  let attempts = 0;
  context.loadCheckpoints = async () => {
    attempts++;
    throw Error('download');
  };
  run(`
    let trained=0;
    train=async mode=>{trained++;view={};glyph=isMulticlass?letterGlyph:binaryGlyph;};
  `);
  await run('start()');
  assert.equal(modal.open, true);
  get('fallback').onclick();
  await run('navigation');
  assert.equal(attempts, 1);
  assert.equal(modal.open, false);
  assert.equal(run('trained'), 1);
  assert.equal(run('taskKind()'), 'jamo');
  assert.equal(run('filterIndex'), 30);
  assert.equal(run('glyph'), 285);
  assert.equal(context.location.hash, '#vol');
  context.history.state = { url: context.location.href, parallax: saved };
  run(`
    prepareBlocks=async()=>true;
    restoreBlockSelection=target=>{blockView={level:target.level};blockGlyph=target.id;};
    setView=()=>{glyph=blockGlyph;};
    positions={};
    config={mode:'base',rate:0.075,seed:42};
  `);
  await run('start()');
  assert.equal(run('glyph'), 56);
  await run('switchTask(false)');
  assert.equal(run('glyph'), 969);
  assert.equal(run('epoch'), 34);
  assert.deepEqual(run('config'), { mode: 'custom', rate: 0.15, seed: 517 });
  run('frames[34]={diff:[969]}');
  assert.equal(run('choices().length'), 0);
  run('glyph=556');
  assert.equal(run('choices()[0]'), 969);
  console.log('완성형 실패 시 자모로 전환, 모드별 회차·설정 복원과 단일 불일치 탐색 확인');
}
checkModeRestore().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

{
  const { run, get, context } = page('#draw');
  let undone = 0;
  run('view={};writing=true;');
  context.document.querySelector = selector => (selector === 'main' ? {} : null);
  get('undo').click = () => undone++;
  const send = (target, flags) =>
    context.keydown({
      key: 'z',
      preventDefault() {},
      target: { matches: s => s.split(',').includes(target) },
      ...flags,
    });
  send('button', { ctrlKey: true });
  send('canvas', { metaKey: true });
  send('input', { metaKey: true });
  send('canvas', { ctrlKey: true, shiftKey: true });
  send('canvas', { ctrlKey: true, isComposing: true });
  assert.equal(undone, 2);
}

async function checkFailedSwitch(retry) {
  const { run, get, context } = page('?epoch=17&id=556#binary');
  const before = context.location.href,
    stack = [];
  context.URL = URL;
  context.history = {
    replaceState(state, _, url) {
      this.state = structuredClone(state);
      context.location = new URL(url);
    },
    pushState(state, _, url) {
      stack.push(this.state);
      this.replaceState(state, '', url);
    },
  };
  const modal = get('loadError');
  modal.close = () => (modal.open = false);
  modal.showModal = () => (modal.open = true);
  context.loadCheckpoints = async () => {
    throw Error('offline');
  };
  run(`
    view={};glyph=556;navigation=Promise.resolve();syncAddress(false,true);
    train=async()=>{view={};glyph=0;};setView=()=>{view={level:0};glyph=0;};
  `);
  get('syllables').onclick();
  await run('navigation');
  assert.equal(modal.open, true);
  assert.equal(stack.length, 0);
  run('prepareBlocks=async()=>true;');
  get(retry ? 'retry' : 'fallback').onclick();
  await run('navigation');
  assert.equal(stack.length, 1);
  assert.equal(stack[0].url, before);
  assert.equal(stack[0].parallax.id, 556);
  assert.equal(context.location.hash, retry ? '#syllables' : '#vol');
}
Promise.all([true, false].map(checkFailedSwitch)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function checkSavedDrawing() {
  const { run, get, context } = page('#binary');
  get('save').showModal = () => (get('save').open = true);
  run(`
    writing=true;
    results=Array.from({length:36},()=>({a:0.25,b:0.75,diff:true}));
    experimentTime='before';
    coach.predictionNote='임시 판정 · 복구 필요';
    inkSnapshot=()=>({ width: 320, height: 500, original:true });
  `);
  get('export').onclick();
  const captions = [];
  const ctx = {
    measureText: word => ({ width: word.length * 10 }),
    fillText: text => captions.push(text),
    fillRect() {},
    drawImage(image) {
      assert.equal(image.original, true);
    },
  };
  context.document.createElement = () => ({
    getContext: () => ctx,
    toBlob: cb => cb(new Blob(['original'])),
  });
  run("results=null;coach.restoring=true;coach.predictionNote='';updateSaveButtons()");
  assert.equal(get('csv').disabled, true);
  assert.equal(get('png').disabled, true);
  get('csv').onclick();
  assert.equal(context.file, undefined);
  run('results=[];coach.restoring=false;coach.restoreFailed=true;updateSaveButtons()');
  assert.match(get('saveNote').textContent, /다시 시도/);
  assert.equal(get('csv').disabled, true);
  assert.equal(get('png').disabled, true);
  get('csv').onclick();
  get('png').onclick();
  assert.equal(context.file, undefined);
  run("coach.restoreFailed=false;experimentTime='after';updateSaveButtons()");
  assert.equal(get('csv').disabled, false);
  get('csv').onclick();
  const rows = (await context.file.text()).trim().split('\r\n');
  assert.equal(rows.length, 37);
  assert.match(rows[1], /0.25,0.75,ㅁ,ㅇ,1,before/);
  get('png').onclick();
  assert.equal(await context.file.text(), 'original');
  assert.match(captions.join(' '), /binary-v1.*개인 학습 미적용.*공동 학습 적용 1개.*임시 판정/);
  assert.match(context.filename, /^binary-handwriting-drawing-17-\d{8}T\d{9}Z\.png$/);
  assert.equal(context.filename, run('savedDrawing.filename'));
  assert.match(run('tracking=true;pngName()'), /^binary-handwriting-3d-17-/);
  assert.match(run("sampleName='한';blockMode=true;pngName()"), /^block-example-한-3d-17-/);
  assert.match(run('writing=tracking=false;flat=true;pngName()'), /^block-validation-map-17-/);
  get('save').onclose();
  assert.equal(run('savedDrawing'), null);
}
checkSavedDrawing().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

{
  const { run, context } = page('#vol');
  context.URL = URL;
  context.history = { replaceState() {}, pushState() {} };
  run(`
    view={};glyph=285;filterIndex=30;
    setView=mode=>{ flat=mode==='map';writing=mode==='write'; };
    flat=true;syncAddress();
    chooseView('vol');chooseView('write');chooseView('map');
  `);
  assert.equal(context.restored.scale, 2.25);
  assert.equal(context.centered, false);
  run("chooseView('vol');glyph=336;syncAddress();chooseView('map')");
  assert.equal(context.centered, true);
  assert.equal(context.restored.scale, 2.25);
}

async function checkSlowDownload() {
  const { run, get, context } = page('#binary');
  const timers = new Map();
  context.setTimeout = (fn, ms) => {
    timers.set(ms, fn);
    return ms;
  };
  context.clearTimeout = ms => timers.delete(ms);
  context.loadCheckpoints = (signal, progress) =>
    new Promise((_, reject) => {
      progress(1500000, 6000000);
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  const modal = get('loadError');
  modal.showModal = () => (modal.open = true);
  const waiting = run('prepareBlocks()');
  assert.equal(get('modelProgress').value, 25);
  assert.equal(get('slowDownload').hidden, true);
  timers.get(8000)();
  assert.equal(get('slowDownload').hidden, false);
  timers.get(120000)();
  assert.equal(await waiting, false);
  assert.equal(modal.open, true);
  assert.match(get('errorText').textContent, /초과/);
  assert.equal(timers.size, 0);
}
checkSlowDownload().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
