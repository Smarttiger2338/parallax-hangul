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
