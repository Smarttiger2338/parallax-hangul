"""브라우저의 완성형 체크포인트와 같은 가중치로 판정한다."""
import base64
import gzip
import re
import subprocess
from pathlib import Path

import numpy as np

src = Path(__file__).resolve().parents[1] / 'src'


def decode(path):
    payload = re.search(rb'var packedBlocks="([A-Za-z0-9+/=]+)";', path.read_bytes())[1]
    raw = gzip.decompress(base64.b64decode(payload))
    data = np.frombuffer(raw, dtype='u1').reshape(36, 2, 222584)
    return np.cumsum(data, axis=0, dtype='u1')


def predict(raw, images, features=False):
    pos = 0

    def read(n, dtype):
        nonlocal pos
        x = np.frombuffer(raw, count=n, offset=pos, dtype=dtype)
        pos += x.nbytes
        return x

    x = images
    for m, n in [(576, 192), (192, 160), (160, 68)]:
        scale, bias = read(n, '<f4'), read(n, '<f4')
        weights = (read(m * n, 'i1').reshape(m, n) * scale).astype('d')
        x = x @ weights
        x += bias
        if n != 68:
            np.maximum(0, x, out=x)
        if n == 160:
            hidden = x
    # 각 부분에서 softmax 전후의 최댓값 위치는 같다.
    answer = x[:, :19].argmax(1) * 588 + x[:, 19:40].argmax(1) * 28 + x[:, 40:].argmax(1)
    return (answer, x, hidden) if features else (answer, x)


def combined(x, y):
    result = np.zeros(len(x), dtype=int)
    for start, end, stride in [(0, 19, 588), (19, 40, 28), (40, 68, 1)]:
        def probabilities(scores):
            values = scores[:, start:end]
            p = np.exp(values - values.max(axis=1, keepdims=True))
            return p / p.sum(axis=1, keepdims=True)

        result += ((probabilities(x) + probabilities(y)) / 2).argmax(1) * stride
    return result


def synthetic_images(variant=1000):
    # 브라우저와 같은 합성 검증 그림을 생성한다.
    raw = subprocess.check_output(['node', '-e', '''
        const {blocks} = require('./scripts/models.cjs');
        const data = new Float64Array(blocks.size * 576);
        for (let i=0; i<blocks.size; i++) data.set(blocks.image(i,Number(process.argv[1])), i * 576);
        process.stdout.write(Buffer.from(data.buffer));
    ''', str(variant)], cwd=src.parent)
    return np.frombuffer(raw, dtype='d').reshape(11172, 576)
