// file://로 열었을 때도 워커를 쓸 수 있도록 필요한 함수만 Blob에 넣는다.
async function runTraining(
  dependencies,
  run,
  input,
  progress,
  { signal, steps, idleMs = 120000, onLocal } = {},
) {
  signal?.throwIfAborted();
  const source = [...dependencies, run].map(fn => fn.toString()).join('\n');
  // 마지막 회차가 빠져도 결과 전송이 끝났음을 알 수 있게 별도로 통지한다.
  const handler = `self.onmessage = ({data}) => {
    ${run.name}(data, postMessage.bind(self));
    postMessage({done: true});
  };`;
  const frames = [];
  let worker, cancel, url, timer;

  function receive(frame) {
    if (frame?.e !== frames.length || frames.length >= 36) throw Error('학습 회차 순서 오류');
    frames.push(frame);
    progress?.(frames.length);
  }

  function complete() {
    if (frames.length !== 36) throw Error('학습 결과 누락');
    return frames;
  }

  try {
    url = URL.createObjectURL(new Blob([source, '\n', handler], { type: 'text/javascript' }));
    worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      function waitForNext() {
        clearTimeout(timer);
        timer = setTimeout(() => reject(Error('학습 워커 응답 지연')), idleMs);
      }
      cancel = () => reject(signal.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      worker.onmessage = ({ data }) => {
        if (signal?.aborted) return;
        try {
          if (data?.done === true) return resolve(complete());
          receive(data);
          waitForNext();
        } catch (error) {
          reject(error);
        }
      };
      worker.onmessageerror = () => reject(Error('학습 결과 수신 실패'));
      worker.onerror = event => {
        event.preventDefault();
        reject(event.error);
      };
      waitForNext();
      worker.postMessage(input);
    });
  } catch {
    signal?.throwIfAborted();
    // 워커가 중간에 멈춰도 같은 시드로 처음부터 재현할 수 있다.
    frames.length = 0;
  } finally {
    clearTimeout(timer);
    if (cancel) signal?.removeEventListener('abort', cancel);
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
  }

  onLocal?.();
  // 다음 계산보다 화면 표시와 페이지 로딩 이벤트가 먼저 처리될 수 있도록 태스크를 나눈다.
  const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));
  await yieldToBrowser();
  signal?.throwIfAborted();
  if (steps) {
    let last = performance.now();
    for (const frame of steps(input)) {
      if (frame) receive(frame);
      if (performance.now() - last >= 12) {
        await yieldToBrowser();
        last = performance.now();
      }
      signal?.throwIfAborted();
    }
  } else run(input, receive);
  return complete();
}

function trainJamo(config, send) {
  createJamo(rasterInk).runAtlas(config, frame => {
    const arrays = [frame.a, frame.b, frame.test.a, frame.test.b].flatMap(model => Object.values(model));
    send(
      frame,
      arrays.map(array => array.buffer),
    );
  });
}

function trainBinary({ fixture, config }, send) {
  createLab().run(fixture, config, frame => {
    const weights = frame.weights.flatMap(model => [model.w.buffer, model.v.buffer]);
    send(frame, [frame.a.buffer, frame.b.buffer, ...weights]);
  });
}

// 학습 데이터와 모델 구조가 바뀌면 버전도 올린다. 모드별로 마지막 설정 한 벌만 보관한다.
function trainingKey({ mode, rate, seed }, kind) {
  const version = kind === 'binary' && mode === 'custom' && (seed === 2 || seed === 5) ? 2 : 1;
  return [version, mode, rate, mode === 'custom' ? seed : ''].join('/');
}

function validTraining(kind, rows) {
  function valid(x, type, n, min = -Infinity, max = Infinity) {
    if (!(x instanceof type) || x.length !== n) return false;
    for (let i = 0; i < n; i++) if (!Number.isFinite(x[i]) || x[i] < min || x[i] > max) return false;
    return true;
  }
  return (
    Array.isArray(rows) &&
    rows.length === 36 &&
    Array.from(rows).every((f, j) => {
      if (f?.e !== j) return false;
      if (kind === 'binary')
        return (
          valid(f.a, Float64Array, 1025, 0, 1) &&
          valid(f.b, Float64Array, 1025, 0, 1) &&
          [0, 1].every(
            i => valid(f.weights?.[i]?.w, Float64Array, 7200) && valid(f.weights?.[i]?.v, Float64Array, 18),
          )
        );
      return ['a', 'b'].every(k => {
        const m = f[k],
          t = f.test?.[k];
        return (
          valid(m?.w, Float32Array, 19200) &&
          valid(m.v, Float32Array, 2448) &&
          valid(m.bias, Float32Array, 48) &&
          valid(m.out, Float32Array, 51) &&
          valid(t?.winner, Uint8Array, 2040, 0, 50) &&
          valid(t.score, Float32Array, 2040, 0, 1) &&
          valid(t.target, Float32Array, 2040, 0, 1) &&
          t.target.every((value, i) => value <= t.score[i])
        );
      });
    }) &&
    verifySamples(kind, rows)
  );
}

// 회차별로 검증 표본을 다시 판정해 저장한 점수와 가중치가 서로 맞는지 확인한다.
function verifySamples(kind, rows) {
  if (kind === 'binary') {
    const model = createLab();
    return rows.every((f, j) => {
      const i = [0, 556, 1024][j % 3];
      const [row] = model.classify(rows, model.probe(i), null, j);
      return Math.abs(row.a - f.a[i]) < 1e-10 && Math.abs(row.b - f.b[i]) < 1e-10;
    });
  }
  const model = createJamo(rasterInk);
  const sample = model.validation(1);
  return rows.every((f, j) => {
    const i = (j * 7) % sample.length;
    const [row] = model.classify(rows, model.pixels(sample[i]), null, j);
    return ['a', 'b'].every(k => {
      const test = f.test[k],
        pred = row[k];
      const target = pred.ranked.find(r => r.label === model.labels[i]);
      return (
        model.labels[test.winner[i]] === pred.label &&
        Math.abs(test.score[i] - pred.score) < 1e-6 &&
        Math.abs(test.target[i] - target.score) < 1e-6
      );
    });
  });
}

// 저장 후 추가하는 화면용 좌표와 불일치 목록은 체크섬에서 제외한다.
function trainingChecksum(kind, key, rows) {
  let sum = 2166136261;
  function add(array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i++) sum = Math.imul(sum ^ bytes[i], 16777619);
  }
  add(new TextEncoder().encode(kind + '/' + key));
  for (const f of rows) {
    if (kind === 'binary') {
      add(f.a);
      add(f.b);
      for (let i = 0; i < 2; i++) {
        add(f.weights[i].w);
        add(f.weights[i].v);
      }
    } else {
      for (const k of ['a', 'b']) {
        const m = f[k],
          t = f.test[k];
        [m.w, m.v, m.bias, m.out, t.winner, t.score, t.target].forEach(add);
      }
    }
  }
  return sum >>> 0;
}

function validCache(kind, { key, rows, checksum }) {
  return (
    Number.isInteger(checksum) && validTraining(kind, rows) && checksum === trainingChecksum(kind, key, rows)
  );
}

function trainingStore(kind, value, invalidKey) {
  return new Promise(resolve => {
    let expired = false;
    function finish(result) {
      expired = true;
      clearTimeout(timer);
      resolve(result);
    }
    const timer = setTimeout(finish, 1500);
    try {
      const open = indexedDB.open('parallax.training', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('frames');
      open.onblocked = open.onerror = () => finish();
      open.onsuccess = () => {
        const db = open.result;
        try {
          if (expired) return;
          const store = db
            .transaction('frames', value || invalidKey ? 'readwrite' : 'readonly')
            .objectStore('frames');
          const request = value ? store.put(value, kind) : store.get(kind);
          request.onsuccess = () => {
            const saved = request.result;
            if (invalidKey && saved?.key === invalidKey && !validCache(kind, saved)) {
              store.delete(kind);
              finish();
            } else finish(saved);
          };
          request.onerror = () => finish();
        } catch {
          finish();
        } finally {
          db.close();
        }
      };
    } catch {
      finish();
    }
  });
}

const trainedModes = new Map();
async function trainedFrames(kind, config, compute) {
  const key = trainingKey(config, kind);
  const memory = trainedModes.get(kind);
  if (memory?.key === key) {
    if (validCache(kind, memory)) return memory.rows;
    trainedModes.delete(kind);
  }
  const saved = await trainingStore(kind, null, key);
  if (saved?.key === key) {
    trainedModes.set(kind, saved);
    return saved.rows;
  }
  const rows = await compute();
  const entry = { key, rows, checksum: trainingChecksum(kind, key, rows) };
  trainedModes.set(kind, entry);
  void trainingStore(kind, entry);
  return rows;
}
