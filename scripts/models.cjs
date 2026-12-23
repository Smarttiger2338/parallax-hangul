const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');

// 브라우저용 스크립트의 전역 함수들을 Node에서는 한 모듈로 묶는다.
function source(name) {
  return fs.readFileSync(path.join(__dirname, '../src', name + '.js'), 'utf8');
}

const files = [
  'fixture',
  'network',
  'ink',
  'jamo',
  'atlas',
  'syllables',
  'checkpoints',
  'block-atlas',
  'ink-view',
  'feedback',
  'training',
  'analysis',
  'research',
];
const api = Function(
  files.map(source).join('\n') +
    `
  const jamo = createJamo(rasterInk);
  return {
    runPair, experimentScores, matchesExperiment, trainComparison, comparisonInput, inspectLayer, fixture, rasterInk, jamo, lab: createLab(), blocks: createBlocks(jamo, rasterInk),
    createAtlas, createBlockAtlas, decodeCheckpoints, createFeedback, mergeLessons, planLessonMerge, normalizeRecords,
    inkTrace, renderInkTrace, runTraining, trainBinary, createLab,
    trainingKey, trainedFrames, validTraining, syllableAccuracy, mistakeList, answerScore, occlusion, transformInk, createEvaluation
  };
`,
)();

// 자모와 ㅁ·ㅇ만 다룰 때는 완성형 가중치를 읽지 않는다.
function readCheckpoints() {
  const packed = Function(source('block-weights') + '\nreturn packedBlocks;')();
  const data = gunzipSync(Buffer.from(packed, 'base64'));
  return api.decodeCheckpoints(new Uint8Array(data));
}

function blockAtlas() {
  return api.createBlockAtlas(api.blocks, readCheckpoints());
}

module.exports = { ...api, blockAtlas, readCheckpoints };
