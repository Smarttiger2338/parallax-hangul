const assert = require('node:assert/strict');
const { resolveObjectURL } = require('node:buffer');
const { runTraining, trainBinary, createLab, fixture } = require('../scripts/models.cjs');

// Node에서 브라우저 워커에 전달할 스크립트와 프레임 전송 목록을 그대로 검사한다.
class TestWorker {
  static sent = 0;

  constructor(url) {
    this.script = resolveObjectURL(url).text();
  }

  async postMessage(data) {
    const send = (frame, transfer) => {
      TestWorker.sent++;
      this.onmessage({ data: structuredClone(frame, { transfer }) });
    };
    const start = Function('self', 'postMessage', (await this.script) + '\nreturn self.onmessage;');
    start({}, send)({ data });
  }

  terminate() {}
}

async function checkTraining() {
  const input = { fixture, config: { mode: 'base' } };
  const progress = [];
  const local = await runTraining([createLab], trainBinary, input);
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
  } finally {
    delete global.Worker;
  }
  console.log('ㅁ·ㅇ 학습 36회차의 워커 결과와 로컬 결과 일치');
}
checkTraining().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
