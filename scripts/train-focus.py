"""36회차 혼합 모델의 은닉층과 원본 획을 함께 쓰는 보조 분류기."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

from block_model import combined, decode, predict, src, synthetic_images

letters = '티밀필밑물'
targets = np.array([ord(c) - 0xac00 for c in letters])
threshold = 0.70
doel, pil = [ord(c) - 0xac00 for c in '될필']
switch_margin = 0.5
base = src / 'mixed-weights.js'
pair = decode(base)[-1]


def corpus(folder, name):
    quality = json.loads((src.parent / 'docs' / (name + '-quality.json')).read_text())
    for split in ('train', 'test'):
        for key, suffix in [('images', 'bin'), ('labels', 'ids')]:
            path = folder / (split + '.' + suffix)
            if hashlib.sha256(path.read_bytes()).hexdigest() != quality[split][key]:
                raise ValueError(str(path))
        x = np.memmap(folder / (split + '.bin'), dtype='u1' if split == 'train' else '<f8', mode='r')
        yield x.reshape(-1, 576), np.fromfile(folder / (split + '.ids'), dtype='<u2').astype(int)


def hashes(images):
    for row in images:
        pixels = row if row.dtype == np.uint8 else np.floor(row * 255 + .5).astype('u1')
        yield hashlib.sha256(pixels).digest()


def separate(dataset, reserved):
    x, y = dataset
    keep = np.fromiter((key not in reserved for key in hashes(x)), bool)
    print('다른 자료와 겹친 그림', int((~keep).sum()))
    return x[keep], y[keep]


def inputs(images, hidden):
    pooled = images.reshape(-1, 12, 2, 12, 2).mean((2, 4))
    return np.column_stack((hidden / 4, pooled.reshape(-1, 144) * 3))


def softmax(x):
    p = np.exp(x - x.max(1, keepdims=True))
    return p / p.sum(1, keepdims=True)


def train(images, labels, raw, seed):
    # 초성, 중성, 종성 중 두 부분 이상이 같은 글자는 전부 남긴다.
    rng = np.random.default_rng(seed)
    take = rng.random(len(labels)) < 0.08
    for t in targets:
        same = [(labels // step % n == t // step % n) for step, n in [(588, 19), (28, 21), (1, 28)]]
        take |= np.sum(same, axis=0) >= 2
    y = np.eye(6)[((labels[take, None] == targets) @ np.arange(1, 6))]
    print('학습 표본 수', y.sum(0).astype(int))
    x = []
    for batch in np.array_split(images[take], 20):
        data = batch / 255.
        x.append(inputs(data, predict(raw, data, True)[2]))
    x = np.concatenate(x).astype('f')
    params = [rng.normal(0, .07, (304, 48)).astype('f'), np.zeros(48, 'f'),
              rng.normal(0, .15, (48, 6)).astype('f'), np.zeros(6, 'f')]
    first, second = [[np.zeros_like(p) for p in params] for _ in range(2)]
    step = 0
    for epoch in range(24):
        for idx in np.array_split(rng.permutation(len(x)), len(x) // 512):
            step += 1
            a = x[idx]
            w, b, v, c = params
            h = np.maximum(a @ w + b, 0)
            d = (softmax(h @ v + c) - y[idx]).astype('f') / len(idx)
            g = (d @ v.T) * (h > 0)
            grads = [a.T @ g + .0001 * w, g.sum(0), h.T @ d + .0001 * v, d.sum(0)]
            for p, m, s, grad in zip(params, first, second, grads):
                m[:] = .9 * m + .1 * grad
                s[:] = .999 * s + .001 * grad ** 2
                rate = .002 if epoch < 18 else .0005
                p -= rate * (m / (1 - .9 ** step)) / (np.sqrt(s / (1 - .999 ** step)) + 1e-8)
    return [np.round(p.astype(float), 6) for p in params]


def train_pair(images, labels, raw):
    # 두 글자의 실제 학습 표본만 사용한다. '될'은 -1, '필'은 +1에 맞춘다.
    take = (labels == doel) | (labels == pil)
    data = images[take] / 255.
    x = inputs(data, predict(raw, data, True)[2])
    y = np.where(labels[take] == pil, 1., -1.)
    center = x.mean(0)
    x -= center
    weights = np.linalg.solve(x.T @ x + 10 * np.eye(x.shape[1]), x.T @ (y - y.mean()))
    return np.round(np.r_[weights, y.mean() - center @ weights], 8)


def measure(dataset, heads, guards):
    images, labels = dataset
    before, logits, scores = [], [], []
    margins = []
    for raw, (w, b, v, c), guard in zip(pair, heads, guards):
        pred, values, h = predict(raw, images, True)
        before.append(pred)
        logits.append(values)
        x = inputs(images, h)
        scores.append(softmax(np.maximum(x @ w + b, 0) @ v + c))
        margins.append(x @ guard[:-1] + guard[-1])
    before.append(combined(*logits))
    scores.append((scores[0] + scores[1]) / 2)
    margins.append((margins[0] + margins[1]) / 2)
    after = []
    for pred, p, margin in zip(before, scores, margins):
        candidate = np.where(p[:, 1:].max(1) >= threshold, targets[p[:, 1:].argmax(1)], pred)
        review = (pred == doel) & (candidate == pil)
        after.append(np.where(review & (margin < switch_margin), pred, candidate))
    selected = np.isin(labels, targets)
    result = {}
    for name, mask in [('all', np.ones(len(labels), bool)), ('focus', selected), ('other', ~selected),
                       ('될', labels == doel), *zip(letters, [labels == t for t in targets])]:
        row = [int(mask.sum())]
        for old, new in zip(before, after):
            row.extend([int(((p == labels) & mask).sum()) for p in [old, new]])
        result[name] = row
    print(result)
    return result


(seri, known), (pe, unseen) = [list(corpus(Path(folder), name))
                              for folder, name in zip(sys.argv[1:], ['seri', 'pe92'])]
unseen = separate(unseen, set(hashes(seri[0])) | set(hashes(known[0])))
pe = separate(pe, set(hashes(known[0])) | set(hashes(seri[0])))
print('추가 손글씨', [int((pe[1] == t).sum()) for t in targets])
real_images = np.vstack([seri[0], pe[0]])
real_labels = np.concatenate([seri[1], pe[1]])
print('될·필 구분 학습', [int((real_labels == t).sum()) for t in (doel, pil)])
guards = [train_pair(real_images, real_labels, raw) for raw in pair]
del real_images, real_labels
images = np.vstack([seri[0], pe[0], np.rint(255 * synthetic_images(42)).astype('u1')])
labels = np.concatenate([seri[1], pe[1], np.arange(11172)])
heads = [train(images, labels, raw, seed) for seed, raw in enumerate(pair, 401)]
report = {name: measure(dataset, heads, guards) for name, dataset in
          [('pe92', unseen), ('seri95', known), ('synthetic', (synthetic_images(), np.arange(11172)))]}
model = dict(letters=letters, threshold=threshold, base=hashlib.sha256(base.read_bytes()).hexdigest(),
             guards=[g.tolist() for g in guards], switchMargin=switch_margin,
             report=report, heads=[[p.flatten().tolist() for p in head] for head in heads])
(src / 'focus-weights.js').write_text('// scripts/train-focus.py\nvar focusModel = ' +
                                      json.dumps(model, ensure_ascii=False, separators=(',', ':')) + ';\n')
