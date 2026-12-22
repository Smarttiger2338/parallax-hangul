const assert = require('node:assert/strict');
const fs = require('node:fs');
const { resolveObjectURL } = require('node:buffer');
const { Worker } = require('node:worker_threads');
const { blocks, blockAtlas, fixture, lab, jamo, createFeedback } = require('../scripts/models.cjs');
const source = file => fs.readFileSync('src/' + file + '.js', 'utf8');
const restoreFeedback = Function(
  ['block-atlas', 'network', 'ink', 'jamo', 'feedback', 'restore'].map(source).join('\n') +
    '\nreturn restoreFeedback;',
)();

let completed = 0;
class TestWorker {
  constructor(url) {
    this.source = resolveObjectURL(url).text();
  }
  async postMessage(data) {
    const script = await this.source;
    this.worker = new Worker(
      `
      const port=require('node:worker_threads').parentPort;
      const self = {postMessage: message=>port.postMessage(message)};
      ${script}
      port.on('message', data=>self.onmessage({data}));
    `,
      { eval: true },
    );
    this.worker.on('message', data => {
      if (data.centers) completed++;
      this.onmessage({ data });
    });
    this.worker.on('error', error => this.onerror({ error, preventDefault() {} }));
    this.worker.postMessage(data);
  }
  terminate() {
    this.worker?.terminate();
  }
}

async function check(kind, task, images) {
  const sync = createFeedback(kind, task.labels, task.classify);
  const entries = images.map((x, i) => ({
    label: task.labels[i % task.labels.length],
    data: sync.encode(x),
  }));
  sync.restore(entries);
  const expected = sync.exportModel();
  for (const worker of [undefined, TestWorker]) {
    global.Worker = worker;
    const progress = [];
    const result = await restoreFeedback(
      kind,
      task,
      entries,
      n => progress.push(n),
      new AbortController().signal,
    );
    assert.deepEqual(result.exportModel(), expected);
    if (worker) assert.ok(progress.length);
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    restoreFeedback(kind, task, entries, () => {}, controller.signal),
    { name: 'AbortError' },
  );
}
async function main() {
  const atlas = blockAtlas();
  await check(
    'block',
    {
      labels: blocks.labels,
      classify: atlas.classify,
      weights: () => atlas.checkpoints.map(({ a, b }) => [a.layers, b.layers]),
    },
    Array.from({ length: 14 }, (_, i) => blocks.image(i)),
  );
  const frames = [];
  lab.run(fixture, { mode: 'custom', seed: 185 }, r => frames.push(r));
  await check(
    'binary',
    {
      labels: ['ㅁ', 'ㅇ'],
      classify: (x, a) => lab.classify(frames, x, a),
      weights: () => frames.map(({ weights }) => ({ weights })),
    },
    Array.from({ length: 17 }, (_, i) => lab.probe(i * 43)),
  );
  const letters = [];
  jamo.run({ mode: 'same' }, f => letters.push(f));
  await check(
    'jamo',
    { labels: jamo.labels, classify: (x, a) => jamo.classify(letters, x, a), weights: () => letters },
    Array.from({ length: 13 }, (_, i) => jamo.example(i)),
  );
  assert.equal(completed, 3);
  console.log('세 모드의 복원 워커와 분할 계산 결과 일치');
}
main()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => delete global.Worker);
