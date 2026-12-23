"""generate_blocks.cjs로 만든 입력에서 두 모델을 학습하고 회차별 가중치를 저장한다."""

from pack_blocks import write_weights
import argparse
import hashlib
import json
from pathlib import Path
import time
import numpy as np

N = 11172
dims = (576, 192, 160, 68)
splits = (0, 19, 40, 68)
ids = np.arange(N)
# generate_blocks.cjs와 같은 순서로 받침 없음, ㄹ, ㅌ 표본을 추가한다.
focus = ids[np.isin(ids % 28, [0, 8, 25])]
train_ids = np.concatenate((np.tile(ids, 40), np.tile(focus, 64)))
parser = argparse.ArgumentParser()
parser.add_argument('synthetic', type=Path)
parser.add_argument('--corpus', choices=['block', 'real', 'mixed'], default='block')
parser.add_argument('--seri', type=Path)
parser.add_argument('--control', action='store_true', help='취약 글자 보강 전 혼합 모델을 별도로 저장')
args = parser.parse_args()
if args.control and args.corpus != 'mixed':
    parser.error('--control은 혼합 학습에만 사용합니다.')
data = np.memmap(args.synthetic, dtype=np.uint8, mode="r").reshape(-1, 576)
assert len(data) == len(train_ids) + N
valid = data[-N:].astype("d") / 9
if args.corpus == "block":
    x = data[:-N].astype("f") / 9
else:
    if args.seri is None:
        parser.error("--seri 경로를 지정하세요.")
    expected = json.loads((Path(__file__).resolve().parents[1] / 'docs/seri-quality.json').read_text())
    for key, ext in [('images', 'bin'), ('labels', 'ids')]:
        if hashlib.sha256((args.seri / ('train.' + ext)).read_bytes()).hexdigest() != expected['train'][key]:
            parser.error('정제된 학습 자료의 체크섬을 확인하세요.')
    real_ids = np.fromfile(args.seri / "train.ids", dtype="<u2").astype(int)
    real = np.memmap(args.seri / "train.bin", dtype=np.uint8, mode="r").reshape(-1, 576)
    assert len(real) == len(real_ids) == 465665 and len(np.unique(real_ids)) == 520
    if args.corpus == "real":
        train_ids = real_ids
        x = real.astype("f") / 255
    else:
        n = len(train_ids)
        train_ids = np.concatenate([train_ids, real_ids])
        x = np.empty((len(train_ids), 576), dtype="f")
        np.divide(data[:-N], 9, out=x[:n], dtype="f")
        np.divide(real, 255, out=x[n:], dtype="f")
print(args.corpus, len(x), flush=True)
y = np.column_stack([train_ids // 588, train_ids // 28 % 21 + 19, train_ids % 28 + 40])
start = time.time()


def init():
    rng = np.random.default_rng(17)
    return [
        (
            rng.standard_normal((a, b), dtype=np.float32) * np.float32((2 / a) ** 0.5),
            np.zeros(b, "f"),
        )
        for a, b in zip(dims, dims[1:])
    ]


def forward(net, inputs):
    layers = [inputs]
    for j, (w, b) in enumerate(net):
        z = layers[-1] @ w
        z += b
        if j < 2:
            np.maximum(z, 0, out=z)
        layers.append(z)
    return layers


def probabilities(z):
    for a, b in zip(splits, splits[1:]):
        q = z[:, a:b]
        q -= q.max(axis=1, keepdims=True)
        np.exp(q, out=q)
        q /= q.sum(axis=1, keepdims=True)
    return z


def slanted(samples, rng):
    # 획이 끊어지지 않도록 옆 칸과 보간한다. 위·아래 끝의 이동량은 최대 한 칸이다.
    images = samples.reshape(-1, 24, 24)
    amount = np.linspace(-1, 1, 24, dtype='f')[None, :, None]
    direction = rng.choice([-1, 1], size=(len(images), 1, 1)).astype('f')
    shift = amount * direction
    neighbor = np.where(shift > 0, np.roll(images, 1, axis=2), np.roll(images, -1, axis=2))
    images += np.abs(shift) * (neighbor - images)
    return samples


def train(seed):
    rng = np.random.default_rng(seed)
    net = init()
    vel = [(w * 0, b * 0) for w, b in net]
    batch = 512
    augment = args.corpus == 'mixed' and not args.control
    extra = np.random.default_rng(900 + seed)
    if augment:
        offset = len(x) - len(real_ids)
        classes, counts = np.unique(real_ids, return_counts=True)
        difficulty = np.zeros(N)
    for epoch in range(36):
        lr = 0.077 * (0.06 + 0.94 * np.cos(epoch * np.pi / 70) ** 2)
        order = rng.permutation(len(x))
        if augment:
            losses = np.empty(len(x), dtype='f')
            if epoch >= 4:
                weak = classes[np.argsort(-difficulty[classes], kind='stable')[:104]]
                rate = np.where(np.isin(real_ids, weak), 0.5, 0.15)
                replay = np.flatnonzero(extra.random(len(real_ids)) < rate) + offset
                # 음수 인덱스는 변형본으로 표시한다.
                order = extra.permutation(np.concatenate([order, -1 - replay]))
        for pos in range(0, len(order), batch):
            ix = order[pos : pos + batch]
            if augment and epoch >= 4:
                mask = ix < 0
                ix = np.where(mask, -1 - ix, ix)
                inputs = x[ix]
                inputs[mask] = slanted(inputs[mask], extra)
            else:
                inputs = x[ix]
            layers = forward(net, inputs)
            delta = probabilities(layers[-1])
            if augment:
                score = delta[np.arange(len(ix))[:, None], y[ix]].prod(axis=1)
                if epoch >= 4:
                    losses[ix[~mask]] = 1 - score[~mask]
                else:
                    losses[ix] = 1 - score
            delta[np.arange(len(ix))[:, None], y[ix]] -= 1
            for j in range(2, -1, -1):
                w, b = net[j]
                u, v = vel[j]
                prev = layers[j]
                if j:
                    grad = delta @ w.T
                    grad[prev <= 0] = 0
                u *= 0.88
                v *= 0.88
                u += prev.T @ delta
                v += delta.sum(0)
                w -= np.float32(lr / batch) * u
                b -= np.float32(lr / batch) * v
                if j:
                    delta = grad
        if augment:
            sums = np.bincount(real_ids, weights=losses[offset:], minlength=N)
            difficulty[classes] = 0.6 * difficulty[classes] + 0.4 * sums[classes] / counts
        buf = bytearray()
        quantized = []
        for w, b in net:
            scale = np.max(np.abs(w), axis=0) / 127
            values = np.rint(w / scale).astype("i1")
            buf.extend(scale.tobytes() + b.tobytes() + values.tobytes())
            quantized.append(((values * scale).astype("d"), b))
        p = probabilities(forward(quantized, valid)[-1])
        best = [p[:, a:b].argmax(1) for a, b in zip(splits, splits[1:])]
        pred = best[0] * 588 + best[1] * 28 + best[2]
        correct = (pred == ids).sum()

        def confidence(i):
            return p[ids, i // 588] * p[ids, 19 + i // 28 % 21] * p[ids, 40 + i % 28]

        buf.extend(pred.astype("<u2").tobytes())
        for i in (pred, ids):
            buf.extend(np.rint(confidence(i) * 65535).astype("<u2").tobytes())
        print(
            round(time.time() - start, 1),
            seed,
            epoch + 1,
            correct,
            round(correct * 100 / N, 2),
            flush=True,
        )
        yield bytes(buf), pred


packs = []
for a, b in zip(train(2), train(5)):
    packs.append([a[0], b[0]])
    print("disagree", np.count_nonzero(a[1] != b[1]), flush=True)
write_weights(packs, args.corpus, args.seri / 'control.js' if args.control else None)
