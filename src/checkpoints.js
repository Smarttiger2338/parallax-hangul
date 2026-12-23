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

const defaultCorpus = 'mixed';
const blockModelId = 'block-v4';

// 파일로 열 때는 브라우저가 fetch를 제한하므로 로컬 스크립트를 사용한다.
function localWeights(url, signal) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    function finish(error) {
      tag.remove();
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(window.packedBlocks);
      window.packedBlocks = null;
    }
    const cancel = () => finish(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    tag.src = url;
    tag.onload = () => finish();
    tag.onerror = () => finish(Error('download'));
    document.head.append(tag);
  });
}

async function downloadWeights(url, size, signal, progress) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw Error('download');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const total =
    size || (!response.headers.get('content-encoding') && Number(response.headers.get('content-length')));
  let received = 0,
    text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    text += decoder.decode(value, { stream: true });
    progress(received, total);
  }
  text += decoder.decode();
  // 배포 파일에서 데이터만 추출한다.
  const packed = text.match(/var packedBlocks="([A-Za-z0-9+/=]+)";\s*$/);
  if (!packed || (size && received !== size)) throw Error('download');
  return packed[1];
}

async function loadCheckpoints(
  signal,
  progress,
  source = document.getElementById(defaultCorpus + 'Weights'),
) {
  if (!window.DecompressionStream) throw Error('decompression');
  const { weights, bytes } = source.dataset;
  const packed =
    location.protocol === 'file:'
      ? await localWeights(weights, signal)
      : await downloadWeights(weights, Number(bytes), signal, progress);
  signal.throwIfAborted();
  const binary = atob(packed);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < data.length; i++) data[i] = binary.charCodeAt(i);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return decodeCheckpoints(new Uint8Array(await new Response(stream).arrayBuffer()));
}
