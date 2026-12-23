function binaryLabel(score) {
  return score >= 0.5 ? 'ㅇ' : 'ㅁ';
}

function pct(score) {
  return (score * 100).toFixed(1) + '%';
}

function scoreText(score) {
  if (score > 0 && score < 0.001) return '<0.1%';
  // Float32로 저장한 예측 점수는 1로 반올림될 수 있다.
  if (score > 0.999) return '>99.9%';
  return pct(score);
}

function inkTrace(strokes, results, title) {
  const convert = p =>
    typeof p === 'number'
      ? { label: binaryLabel(p), score: Math.max(p, 1 - p) }
      : { label: p.label, score: p.score };
  const rows = results.map(({ a, b, diff }) => ({ models: [convert(a), convert(b)], diff }));
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const path of strokes)
    for (const [x, y] of path) {
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
    }
  const scale = 1 / Math.max(right - left, bottom - top);
  const paths = strokes.map(path =>
    path.map(([x, y]) => [(x - (left + right) / 2) * scale, ((top + bottom) / 2 - y) * scale]),
  );
  return { rows, paths, title };
}

function renderInkTrace(trace, api) {
  const { ctx, W, H, rot, tilt, zoom, epoch, hits, dot, line, text, stars, halos } = api;
  const { rows, paths } = trace;
  const tight = W < 750,
    top = tight ? 139 : 83,
    left = tight ? 12 : 184;
  const width = W - left - 14,
    height = H - top - (tight ? 76 : 66);
  const cx = left + width / 2,
    cy = top + height / 2;
  const angle = rot + 1.12,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const pitch = tilt * 0.76,
    ct = Math.cos(pitch),
    st = Math.sin(pitch);
  const base = zoom * Math.min(width / 3.36, height / (2.17 * ct + 2.73 * Math.abs(st) + 0.14));

  function project(x, y, z) {
    const u = x * cos + z * sin,
      v = z * cos - x * sin;
    const depth = v * ct + y * st,
      s = base / (1 - 0.085 * depth);
    return [cx + s * u, cy + s * (v * st - y * ct), depth];
  }
  const polar = (a, r, y) => project(Math.cos(a) * r, y, Math.sin(a) * r);
  const yOf = j => 1.86 * (j / 35 - 0.5);
  const colors = ['#62f6dd', '#ff926b'];
  for (const [x, y, b] of stars) dot(x * W, y * H, b * 0.72 + 0.15, '#c0dcff', 0.08 + 0.37 * b);
  const points = [],
    links = [];
  for (let m = 0; m < 2; m++) {
    let prev;
    rows.forEach(({ models, diff }, j) => {
      const { label, score } = models[m];
      const a = Math.PI * (1 - m) + 2.5 * Math.PI * (j / 35 - 1);
      const p = polar(a, 0.63 + 0.62 * score, yOf(j));
      points.push({ p, j, m, diff, label, score });
      if (prev) links.push({ p, prev, m, z: (p[2] + prev[2]) / 2 });
      prev = p;
    });
  }

  function arc(j, r, front, alpha) {
    ctx.beginPath();
    const start = angle + (front ? 0 : Math.PI);
    for (let k = 0; k <= 72; k++) {
      const [x, y] = polar(start + (k * Math.PI) / 72, r, yOf(j));
      ctx.lineTo(x, y);
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = '#9dc8e2';
    ctx.stroke();
  }

  function drawHalf(front) {
    for (const j of [0, 8, 17, 26, 35]) arc(j, 1.25, front, 0.18);
    for (const r of [0.63, 0.94, 1.25]) arc(epoch, r, front, r === 1.25 ? 0.55 : 0.25);
    for (const { p, prev, m, z } of links)
      if (z >= 0 === front) {
        line(prev, p, colors[m], 0.08, 7);
        line(prev, p, colors[m], front ? 0.9 : 0.61, 1.65);
      }
    for (const {
      p: [x, y, z],
      j,
      m,
      diff,
    } of points)
      if (z >= 0 === front) {
        const size = (j === epoch ? 5 : 2.8) * Math.min(zoom, 1.35);
        const glow = size * 5;
        ctx.globalAlpha = front ? 0.92 : 0.64;
        ctx.drawImage(halos[m + 1], x - glow, y - glow, 2 * glow, 2 * glow);
        dot(x, y, size, colors[m], front ? 1 : 0.83);
        if (diff || j === epoch) {
          ctx.beginPath();
          ctx.arc(x, y, size + 2.8, 0, Math.PI * 2);
          ctx.globalAlpha = 1;
          ctx.lineWidth = 1.45;
          ctx.strokeStyle = diff ? '#e1a8ff' : '#f4fcff';
          ctx.stroke();
        }
        hits.push({ x, y, j, r: 9, priority: front ? 2 : 0 });
      }
  }
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    line(polar(a, 1.25, yOf(0)), polar(a, 1.25, yOf(35)), '#a9d1ed', 0.09, 0.8);
  }
  drawHalf(false);
  // 글자와 궤적에 같은 투영을 써야 회전할 때 획이 따로 움직이지 않는다.
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  const facing = cos >= 0 ? 1 : -1;
  for (let k = 0; k <= 14; k++) {
    const z = facing * (k - 7) * 0.013;
    ctx.beginPath();
    for (const path of paths) {
      for (let t = 0; t < path.length; t++) {
        const [x, y] = project(path[t][0], path[t][1], z);
        if (!t) ctx.moveTo(x, y);
        ctx.lineTo(x, y);
      }
    }
    ctx.lineWidth = base * (k === 14 ? 0.065 : 0.078);
    ctx.strokeStyle = k === 14 ? '#edffff' : k === 13 ? '#98dbed' : 'hsl(196 51% ' + (23 + 2.4 * k) + '%)';
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
  ctx.restore();
  drawHalf(true);
  const selected = points.filter(v => v.j === epoch);
  const close = Math.abs(selected[0].p[0] - selected[1].p[0]) < 112;
  for (const {
    p: [x, y],
    m,
    label,
    score,
  } of selected) {
    const side = close ? (m ? 1 : -1) : x < cx ? -1 : 1;
    const offset = Math.max(base * 0.61 + 52, Math.abs(x - cx) + 65);
    const px = Math.max(left + 48, Math.min(W - 56, cx + side * offset));
    const py = Math.max(top + 12, Math.min(H - 65, y + (epoch < 18 ? 23 : -23)));
    line([x, y], [px, py], colors[m], 0.68);
    dot(x, y, 4, colors[m]);
    ctx.beginPath();
    ctx.roundRect(px - 48, py - 13, 96, 26, 7);
    ctx.globalAlpha = 0.97;
    ctx.fillStyle = '#101f2c';
    ctx.fill();
    ctx.strokeStyle = colors[m];
    ctx.lineWidth = 0.8;
    ctx.stroke();
    text((m ? 'B  ' : 'A  ') + label + '  ' + scoreText(score), px, py + 4, colors[m], 'center', 12);
  }
}
