"""배포용 8비트 가중치를 읽어 36회 모두 같은 두 검증 세트로 측정한다."""
import base64
import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

import numpy as np

src = Path(__file__).resolve().parents[1] / 'src'
work = Path(sys.argv[1])
test = np.memmap(work / 'test.bin', dtype='<f8', mode='r').reshape(-1, 576)
truth = np.fromfile(work / 'test.ids', dtype='<u2').astype(int)
learned = np.fromfile(work / 'train.ids', dtype='<u2')
classes = np.unique(learned)
assert len(learned) == 465675 and len(classes) == 520
assert len(truth) == len(test) == 51785 and np.array_equal(classes, np.unique(truth))
synthetic = np.arange(11172)
seen = np.isin(synthetic, classes)
groups = {
    'all': (truth, slice(None)),
    'open': (truth, truth % 28 == 0),
    'closed': (truth, truth % 28 != 0),
    'synthetic': (synthetic, slice(None)),
    'seen': (synthetic, seen),
    'other': (synthetic, ~seen),
}


def decode(path):
    payload = re.search(rb'var packedBlocks="([A-Za-z0-9+/=]+)";', path.read_bytes())[1]
    raw = gzip.decompress(base64.b64decode(payload))
    data = np.frombuffer(raw, dtype='u1').reshape(36, 2, 222584)
    return np.cumsum(data, axis=0, dtype='u1')


def predict(raw):
    pos = 0

    def read(n, dtype):
        nonlocal pos
        x = np.frombuffer(raw, count=n, offset=pos, dtype=dtype)
        pos += x.nbytes
        return x

    x = test
    for m, n in [(576, 192), (192, 160), (160, 68)]:
        scale, bias = read(n, '<f4'), read(n, '<f4')
        weights = (read(m * n, 'i1').reshape(m, n) * scale).astype('d')
        x = x @ weights
        x += bias
        if n != 68:
            np.maximum(0, x, out=x)
    # 각 부분에서 softmax 전후의 최댓값 위치는 같다.
    answer = x[:, :19].argmax(1) * 588 + x[:, 19:40].argmax(1) * 28 + x[:, 40:].argmax(1)
    return answer, read(11172, '<u2')


def benchmark(name):
    file = src / (name + '-weights.js')
    result = {'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'rounds': []}
    for epoch, pair in enumerate(decode(file), 1):
        (a, sa), (b, sb) = map(predict, pair)
        row = {}
        for key, (target, mask) in groups.items():
            left, right = (a, b) if target is truth else (sa, sb)
            row[key] = [int(np.count_nonzero(t[mask])) for t in
                        (left == target, right == target, left != right)]
        result['rounds'].append(row)
        print(name, epoch, row['all'], row['synthetic'], flush=True)
    return result


def export_errors():
    # 정답과 예측의 조합별로 A, B, 두 모델이 같은 답을 고른 횟수만 공개한다.
    file = src / 'mixed-weights.js'
    rounds = []
    for pair in decode(file):
        (a, _), (b, _) = map(predict, pair)
        keys, inverse = np.unique(np.concatenate([truth * 11172 + a, truth * 11172 + b]),
                                  return_inverse=True)
        left, right = np.split(inverse, 2)
        rows = np.column_stack([keys // 11172, keys % 11172,
                                np.bincount(left, minlength=len(keys)),
                                np.bincount(right, minlength=len(keys)),
                                np.bincount(left[a == b], minlength=len(keys))])
        assert rows.max() < 65536
        packed = gzip.compress(rows.astype('<u2').tobytes(), compresslevel=6, mtime=0)
        rounds.append(base64.b64encode(packed).decode('ascii'))
        print('혼합 모델 오답 집계', len(rounds), len(keys), flush=True)
    data = {'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'rounds': rounds}
    (src / 'seri-matrices.js').write_text(
        '// scripts/compare-seri.py --errors\nvar seriMatrices = ' + json.dumps(data, separators=(',', ':')) + ';\n')


if sys.argv[2:] == ['--errors']:
    export_errors()
elif len(sys.argv) > 2:
    for corpus in sys.argv[2:]:
        (work / (corpus + '.json')).write_text(json.dumps(benchmark(corpus)))
else:
    data = {'counts': {k: len(y[m]) for k, (y, m) in groups.items()}}
    for corpus in ['block', 'real', 'mixed']:
        result = json.loads((work / (corpus + '.json')).read_text())
        assert result['sha256'] == hashlib.sha256((src / (corpus + '-weights.js')).read_bytes()).hexdigest()
        data[corpus] = result
    (src / 'corpus-results.js').write_text(
        '// scripts/compare-seri.py\nconst corpusResults = ' + json.dumps(data, separators=(',', ':')) + ';\n')
