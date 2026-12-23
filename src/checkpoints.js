function decodeCheckpoints(bytes) {
  // 이전 회차의 같은 모델과의 차이만 저장한다. 순서는 A, B가 번갈아 나온다.
  const stride = 222584;
  if (bytes.length !== 72 * stride) throw Error('Unexpected model size');
  for (let i = 2 * stride; i < bytes.length; i++) bytes[i] += bytes[i - 2 * stride];
  return Array.from({ length: 36 }, (_, j) =>
    [0, 1].map(m => {
      const start = (j * 2 + m) * stride;
      return bytes.subarray(start, start + stride);
    }),
  );
}

const blockWeightsVersion = 1;
async function loadCheckpoints() {
  if (!window.DecompressionStream) throw Error('decompression');
  // file://에서도 열 수 있도록 가중치는 일반 스크립트로 읽는다.
  await new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = document.querySelector('script[data-weights]').dataset.weights;
    tag.onload = () => {
      tag.remove();
      resolve();
    };
    tag.onerror = () => {
      tag.remove();
      reject(Error('download'));
    };
    document.head.append(tag);
  });
  const binary = atob(window.packedBlocks);
  window.packedBlocks = null;
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < data.length; i++) data[i] = binary.charCodeAt(i);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return decodeCheckpoints(new Uint8Array(await new Response(stream).arrayBuffer()));
}
