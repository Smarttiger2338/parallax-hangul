const assert = require('node:assert/strict');
const { resolveObjectURL } = require('node:buffer');
const {
  runTraining,
  trainBinary,
  createLab,
  fixture,
  comparisonSteps,
  trainComparison,
} = require('../scripts/models.cjs');

// Node에서 브라우저 워커에 전달할 스크립트와 프레임 전송 목록을 그대로 검사한다.
class TestWorker {
  static sent = 0;

  constructor(url) {
    this.script = resolveObjectURL(url).text();
  }

  async postMessage(data) {
    const send = (frame, transfer) => {
      if (!frame.done) TestWorker.sent++;
      this.onmessage({ data: structuredClone(frame, { transfer }) });
    };
    const start = Function('self', 'postMessage', (await this.script) + '\nreturn self.onmessage;');
    start({}, send)({ data });
  }

  terminate() {}
}

async function checkRecovery() {
  const expected = Array.from({ length: 36 }, (_, e) => ({ e, source: 'local' }));
  for (const fault of ['messageerror', 'gap', 'duplicate', 'last', 'stalled']) {
    let terminated = false;
    global.Worker = class {
      postMessage() {
        const send = e => this.onmessage({ data: { e, source: 'worker' } });
        send(0);
        if (fault === 'messageerror') return this.onmessageerror();
        if (fault === 'stalled') return;
        if (fault === 'duplicate') send(0);
        for (let e = 1; e < 36; e++) {
          if ((fault === 'gap' && e === 12) || (fault === 'last' && e === 35)) continue;
          send(e);
        }
        this.onmessage({ data: { done: true } });
      }
      terminate() {
        terminated = true;
      }
    };
    let local = 0;
    const result = await runTraining([], trainBinary, {}, null, {
      onLocal: () => local++,
      idleMs: 50,
      steps: () => expected,
    });
    assert.ok(terminated, fault);
    assert.equal(local, 1, fault);
    assert.deepEqual(result, expected, fault);
  }
}

async function checkTraining() {
  const input = { fixture, config: { mode: 'base' } };
  const progress = [];
  const local = await runTraining([createLab], trainBinary, input, null, {
    steps: ({ fixture, config }) => createLab().trainingSteps(fixture, config),
  });
  assert.equal(local.length, 36);
  global.Worker = TestWorker;
  try {
    const frames = await runTraining([createLab], trainBinary, input, n => progress.push(n));
    assert.deepEqual(
      progress,
      Array.from({ length: 36 }, (_, i) => i + 1),
    );
    assert.equal(TestWorker.sent, 36);
    assert.deepEqual(frames, local);
    await checkRecovery();
    let terminated = 0,
      fallback = 0;
    global.Worker = class {
      postMessage() {}
      terminate() {
        terminated++;
      }
    };
    const controller = new AbortController();
    const pending = runTraining(
      [],
      function stalled() {
        fallback++;
      },
      {},
      null,
      { signal: controller.signal },
    );
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(terminated, 1);
    assert.equal(fallback, 0);
  } finally {
    delete global.Worker;
  }
  const sample = { kind: 'jamo', letters: 'ㄱㄴ', seed: 17, runs: 3, fixed: true };
  const expected = [];
  trainComparison(sample, row => expected.push(row));
  assert.deepEqual(
    await runTraining([], trainComparison, sample, null, { steps: comparisonSteps }),
    expected,
  );
  const stop = new AbortController();
  let count = 0;
  function* steps(input) {
    for (const row of comparisonSteps(input)) {
      if (++count === 2) stop.abort();
      yield row;
    }
  }
  await assert.rejects(runTraining([], trainComparison, sample, null, { signal: stop.signal, steps }), {
    name: 'AbortError',
  });
  assert.equal(count, 2);
  console.log('구조 비교 워커 종료와 브라우저 직접 학습 중단 확인');
  console.log('ㅁ·ㅇ 학습 36회차의 워커 결과와 로컬 결과 일치');
}
checkTraining().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
