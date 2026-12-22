// file://로 열었을 때도 워커를 쓸 수 있도록 필요한 함수만 Blob에 넣는다.
async function runTraining(dependencies, run, input, progress) {
  const source = [...dependencies, run].map(fn => fn.toString()).join('\n');
  const handler = `self.onmessage = ({data}) => ${run.name}(data, postMessage.bind(self));`;
  const url = URL.createObjectURL(new Blob([source, '\n', handler], { type: 'text/javascript' }));
  const frames = [];
  let worker;

  function receive(frame) {
    frames[frame.e] = frame;
    progress?.(frame.e + 1);
  }

  try {
    worker = new Worker(url);
    await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        receive(data);
        if (data.e === 35) resolve();
      };
      worker.onerror = event => {
        event.preventDefault();
        reject(event.error);
      };
      worker.postMessage(input);
    });
    return frames;
  } catch {
    // 워커가 중간에 멈춰도 같은 시드로 처음부터 재현할 수 있다.
    frames.length = 0;
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(url);
  }

  await new Promise(resolve => setTimeout(resolve, 0));
  run(input, receive);
  return frames;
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
function trainingKey({ mode, rate, seed }) {
  return [1, mode, rate, mode === 'custom' ? seed : ''].join('/');
}

function validTraining(kind, rows) {
  const sized = (x, n) => ArrayBuffer.isView(x) && x.length === n;
  return (
    Array.isArray(rows) &&
    rows.length === 36 &&
    Array.from(rows).every((f, j) => {
      if (f?.e !== j) return false;
      if (kind === 'binary')
        return (
          sized(f.a, 1025) &&
          sized(f.b, 1025) &&
          [0, 1].every(i => sized(f.weights?.[i]?.w, 7200) && sized(f.weights?.[i]?.v, 18))
        );
      return ['a', 'b'].every(k => {
        const m = f[k],
          t = f.test?.[k];
        return (
          sized(m?.w, 19200) &&
          sized(m.v, 2448) &&
          sized(m.bias, 48) &&
          sized(m.out, 51) &&
          sized(t?.winner, 2040) &&
          sized(t.score, 2040) &&
          sized(t.target, 2040)
        );
      });
    })
  );
}

function trainingStore(kind, value) {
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
          const store = db.transaction('frames', value ? 'readwrite' : 'readonly').objectStore('frames');
          const request = value ? store.put(value, kind) : store.get(kind);
          request.onsuccess = () => finish(request.result);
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
  const key = trainingKey(config);
  const memory = trainedModes.get(kind);
  if (memory?.key === key) return memory.rows;
  const saved = await trainingStore(kind);
  const hit = saved?.key === key && validTraining(kind, saved.rows);
  const rows = hit ? saved.rows : await compute();
  trainedModes.set(kind, { key, rows });
  if (!hit) void trainingStore(kind, { key, rows });
  return rows;
}
