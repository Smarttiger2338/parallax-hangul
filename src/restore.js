// 현재 실험의 가중치를 복사한다. 학습 순서와 보정 계산은 동기 복원과 같다.
function restoreWorker({ data: { kind, labels, weights, entries } }) {
  let classify;
  if (kind === 'block') {
    classify = (x, adjust) => {
      weights.forEach((pair, j) =>
        pair.forEach((layers, m) => {
          adjust(2 * j + m)(blockLogits(layers, x));
        }),
      );
    };
  } else {
    const model = kind === 'binary' ? createLab() : createJamo(rasterInk);
    classify = (x, adjust) => model.classify(weights, x, adjust);
  }
  const centers = [];
  const adapter = createFeedback(kind, labels, classify, centers);
  let last = -Infinity;
  for (const done of adapter.restoreSteps(entries)) {
    if (performance.now() - last > 50) {
      self.postMessage({ done });
      last = performance.now();
    }
  }
  self.postMessage({ centers });
}

async function restoreFeedback(kind, task, entries, progress, signal) {
  const { labels, classify } = task;
  let worker, url;
  try {
    signal.throwIfAborted();
    const functions =
      kind === 'block' ? [blockLogits] : kind === 'binary' ? [createLab] : [rasterInk, createJamo];
    const source = [...functions, createFeedback, restoreWorker].map(fn => fn.toString()).join('\n');
    url = URL.createObjectURL(
      new Blob([source, '\nself.onmessage = restoreWorker;'], { type: 'text/javascript' }),
    );
    worker = new Worker(url);
    const centers = await new Promise((resolve, reject) => {
      signal.onabort = () => reject(signal.reason);
      worker.onmessage = ({ data }) => {
        if (data.centers) resolve(data.centers);
        else progress(data.done);
      };
      worker.onmessageerror = () => reject(Error('restore'));
      worker.onerror = event => {
        event.preventDefault();
        reject(event.error);
      };
      worker.postMessage({ kind, labels, entries, weights: task.weights() });
    });
    return createFeedback(kind, labels, classify, centers);
  } catch {
    signal.throwIfAborted();
  } finally {
    signal.onabort = null;
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
  }

  // 워커가 차단된 환경에서도 화면을 갱신할 시간을 둔다.
  const adapter = createFeedback(kind, labels, classify);
  let last = performance.now();
  for (const done of adapter.restoreSteps(entries)) {
    signal.throwIfAborted();
    if (performance.now() - last >= 10) {
      progress(done);
      await new Promise(resolve => setTimeout(resolve, 0));
      last = performance.now();
    }
  }
  return adapter;
}
