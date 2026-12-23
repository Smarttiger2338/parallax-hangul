"""배포용 8비트 가중치를 읽어 36회 모두 같은 두 검증 세트로 측정한다."""
import base64
import gzip
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

src = Path(__file__).resolve().parents[1] / 'src'
work = Path(sys.argv[1])
quality = json.loads((src.parent / 'docs/seri-quality.json').read_text())
for split in ['train', 'test']:
    for key, suffix in [('images', 'bin'), ('labels', 'ids')]:
        if hashlib.sha256((work / (split + '.' + suffix)).read_bytes()).hexdigest() != quality[split][key]:
            raise ValueError('정제 결과가 다릅니다: ' + split + '.' + suffix)
test = np.memmap(work / 'test.bin', dtype='<f8', mode='r').reshape(-1, 576)
truth = np.fromfile(work / 'test.ids', dtype='<u2').astype(int)
learned = np.fromfile(work / 'train.ids', dtype='<u2')
classes = np.unique(learned)
assert len(learned) == 465665 and len(classes) == 520
assert len(truth) == len(test) == 51783 and np.array_equal(classes, np.unique(truth))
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


def predict(raw, images):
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
    # 각 부분에서 softmax 전후의 최댓값 위치는 같다.
    answer = x[:, :19].argmax(1) * 588 + x[:, 19:40].argmax(1) * 28 + x[:, 40:].argmax(1)
    return answer, x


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


def benchmark(name):
    file = src / (name + '-weights.js')
    result = {'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'rounds': []}
    for epoch, pair in enumerate(decode(file), 1):
        (a, x), (b, y) = (predict(raw, test) for raw in pair)
        (sa, sx), (sb, sy) = (predict(raw, images) for raw in pair)
        e, se = combined(x, y), combined(sx, sy)
        row = {}
        for key, (target, mask) in groups.items():
            left, right, avg = (a, b, e) if target is truth else (sa, sb, se)
            row[key] = [int(np.count_nonzero(t[mask])) for t in
                        (left == target, right == target, left != right, avg == target)]
        result['rounds'].append(row)
        print(name, epoch, row['all'], row['synthetic'], flush=True)
    return result


def ensemble_counts(a, b, x, y):
    # 초성·중성·받침의 확률을 각각 평균한다. 행별 합만 저장하고 스캔은 내보내지 않는다.
    result = combined(x, y)
    shared = [[] for _ in classes]
    for k, (start, end, stride) in enumerate([(0, 19, 588), (19, 40, 28), (40, 68, 1)]):
        size = end - start
        part = a // stride % size
        mask = (part == b // stride % size) & (part != truth // stride % size)
        keys, counts = np.unique(truth[mask] * size + part[mask], return_counts=True)
        for key, count in zip(keys, counts):
            shared[np.searchsorted(classes, key // size)].append([k, int(key % size), int(count)])

    correct = result == truth
    either = (a == truth) | (b == truth)
    rescued, lost = correct & ~either, ~correct & either

    def example(indices):
        if not len(indices):
            return None
        i = indices[0]
        return [int(a[i]), int(b[i]), int(result[i])]

    rows = []
    for index, label in enumerate(classes):
        ids = np.flatnonzero(truth == label)
        gains, losses = ids[rescued[ids]], ids[lost[ids]]
        rows.append([int(label), int(correct[ids].sum()), len(gains), len(losses),
                     shared[index], example(gains), example(losses)])
    raw = json.dumps(rows, separators=(',', ':')).encode()
    return base64.b64encode(gzip.compress(raw, compresslevel=6, mtime=0)).decode('ascii')


def export_errors():
    # 스캔 대신 글자별 판정 집계와 예시 답만 내보낸다.
    file = src / 'mixed-weights.js'
    rounds, details = [], []
    for pair in decode(file):
        (a, x), (b, y) = (predict(raw, test) for raw in pair)
        details.append(ensemble_counts(a, b, x, y))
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
    data = {'sha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'rounds': rounds, 'details': details}
    (src / 'seri-matrices.js').write_text(
        '// scripts/compare-seri.py --errors\nvar seriMatrices = ' + json.dumps(data, separators=(',', ':')) + ';\n')


def reference_counts(actual):
    # 화면용 표의 글자별 마스크와 독립적으로 정답을 맞힌 표본의 라벨을 센다.
    header = ['letter', 'samples']
    columns = [np.bincount(truth, minlength=11172)]
    for model in ('previous', 'control', 'mixed'):
        for metric, correct in zip(('A', 'B', 'ensemble'), actual[model]):
            header.append(model + '_' + metric)
            columns.append(np.bincount(truth[correct], minlength=11172))
    lines = ['\t'.join(header)]
    for i in classes:
        lines.append('\t'.join([chr(0xac00 + i), *(str(col[i]) for col in columns)]))
    return ('\n'.join(lines) + '\n').encode('utf-8')


def compare_training():
    # 정제 전 모델의 취약 집합은 사후 분석용이다. 학습 스크립트에는 전달하지 않는다.
    files = {'previous': src / 'previous-weights.js', 'control': work / 'control.js',
             'mixed': src / 'mixed-weights.js'}
    pairs = {key: decode(file)[-1] for key, file in files.items()}

    def scores(data, target):
        results = {}
        for name, pair in pairs.items():
            (a, x), (b, y) = (predict(raw, data) for raw in pair)
            results[name] = np.stack([a, b, combined(x, y)]) == target
        return results

    def counts(results, mask):
        return {name: rows[:, mask].sum(axis=1).tolist() for name, rows in results.items()}

    actual = scores(test, truth)
    weak = [i for i in classes if actual['previous'][2, truth == i].mean() < 0.6]
    subset = np.isin(truth, weak)
    output = {
        'sha256': {k: hashlib.sha256(f.read_bytes()).hexdigest() for k, f in files.items()},
        'real': {'n': len(truth), **counts(actual, slice(None))},
        'weak': {'n': int(subset.sum()), **counts(actual, subset)},
        'letters': {chr(0xac00 + i): {'n': int((truth == i).sum()), **counts(actual, truth == i)}
                    for i in weak},
    }
    # 36회차의 정답 수만 공개한다. 행 순서는 글자, 장수, 모델별 A·B·앙상블이다.
    rows = []
    for i in classes:
        mask = truth == i
        values = counts(actual, mask)
        rows.append([chr(0xac00 + i), int(mask.sum()), *values['previous'],
                     *values['control'], *values['mixed']])
    summary = {'sha256': output['sha256'], 'rows': rows}
    variants = []
    for variant in range(2101, 2106):
        data = synthetic_images(variant)
        variants.append(scores(data, synthetic))
    total = {key: np.concatenate([v[key] for v in variants], axis=1) for key in pairs}
    output['variants'] = {'n': len(synthetic) * len(variants), **counts(total, slice(None))}
    reference = reference_counts(actual)
    output['referenceSha256'] = hashlib.sha256(reference).hexdigest()
    (src.parent / 'docs/letter-reference.tsv').write_bytes(reference)
    (src.parent / 'docs/augmentation.json').write_text(
        json.dumps(output, ensure_ascii=False, indent=2) + '\n')
    (src / 'letter-results.js').write_text(
        '// scripts/compare-seri.py --augmentation\nconst letterResults = ' +
        json.dumps(summary, ensure_ascii=False, separators=(',', ':')) + ';\n')
    for name, start in [('previous', 4), ('control', 7)]:
        drops = sorted((r[10] - r[start], r[0]) for r in rows if r[10] < r[start])
        print(name, '앙상블 정답 수 감소', len(drops), '자', drops[:10])
    print(output['real'], output['weak'], output['variants'])


if sys.argv[2:] == ['--augmentation']:
    compare_training()
elif sys.argv[2:] == ['--errors']:
    export_errors()
elif len(sys.argv) > 2:
    images = synthetic_images()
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
