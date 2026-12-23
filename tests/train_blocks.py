"""generate_blocks.cjs로 만든 입력에서 두 모델을 학습하고 회차별 가중치를 저장한다."""

from pack_blocks import write_weights
import argparse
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
args = parser.parse_args()
data = np.memmap(args.synthetic, dtype=np.uint8, mode="r").reshape(-1, 576)
assert len(data) == len(train_ids) + N
valid = data[-N:].astype("d") / 9
if args.corpus == "block":
    x = data[:-N].astype("f") / 9
else:
    if args.seri is None:
        parser.error("--seri 경로를 지정하세요.")
    real_ids = np.fromfile(args.seri / "train.ids", dtype="<u2").astype(int)
    real = np.memmap(args.seri / "train.bin", dtype=np.uint8, mode="r").reshape(-1, 576)
    assert len(real) == len(real_ids) and len(np.unique(real_ids)) == 520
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


def train(seed):
    rng = np.random.default_rng(seed)
    net = init()
    vel = [(w * 0, b * 0) for w, b in net]
    batch = 512
    for epoch in range(36):
        lr = 0.077 * (0.06 + 0.94 * np.cos(epoch * np.pi / 70) ** 2)
        order = rng.permutation(len(x))
        for pos in range(0, len(x), batch):
            ix = order[pos : pos + batch]
            layers = forward(net, x[ix])
            delta = probabilities(layers[-1])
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
write_weights(packs, args.corpus)
