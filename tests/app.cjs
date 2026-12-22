const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { jamo, blocks, trainingKey } = require('../scripts/models.cjs');

// 모델 로딩을 보류하고 주소 해석과 실제 CSV 버튼이 만든 파일을 검사한다.
const app = fs.readFileSync('src/app.js', 'utf8');
function page(url) {
  const element = () => ({
    setAttribute() {},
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
    Option: class {},
    location: new URL(url, 'https://example.org/'),
    window: { addEventListener() {} },
    document: {
      createElement: element,
      getElementById: get,
      querySelector: element,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    scoreText: String,
    binaryLabel: p => (p >= 0.5 ? 'ㅇ' : 'ㅁ'),
    createScene() {},
    createLab() {},
    createPad() {},
    setupAnalysis() {},
    rasterInk() {},
    createBlocks: () => blocks,
    createJamo: () => jamo,
    trainedFrames: pending,
    loadCheckpoints: pending,
    blockWeightsVersion: 1,
    trainingKey,
    createCoach: () => ({
      visible() {},
      metadata: () => ({
        personal_applied: 0,
        personal_count: 2,
        community_applied: 1,
        community_count: 1,
        community_revision: 'abcdef',
      }),
    }),
    capture(blob) {
      context.file = blob;
    },
  });
  const run = script => vm.runInContext(script, context);
  run(app);
  run('download = capture;');
  return { run, get, context };
}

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
      assert.equal(field('model_version'), kind + '-v1');
      assert.equal(field('experiment_at'), '2026-12-21T01:00:00.000Z');
      assert.equal(field('personal_count'), source === 'handwriting' ? '2' : '0');
      assert.equal(field('personal_applied'), '0');
      assert.equal(field('community_applied'), source === 'handwriting' ? '1' : '0');
      assert.equal(field('community_revision'), source === 'handwriting' ? 'abcdef' : '');
    }
  }
  console.log('링크의 모드별 표본 번호와 CSV 실험 조건 확인');
}
checkExports().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
