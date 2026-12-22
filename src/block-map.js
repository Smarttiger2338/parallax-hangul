// 받침 없음까지 28칸. 전체 화면에서는 한 음절 묶음을 7열 4행으로 접는다.
function renderBlockMap(view, api, box, paint) {
  const { ctx, epoch, glyph, dot, text, marker, hits } = api;
  const { left, top, usableW, usableH } = box;
  const { level, indices, blocks, frames, labels, start } = view,
    f = frames[epoch];
  const detail = level === 2,
    cols = [21, 28, 7][level],
    rows = [19, 21, 4][level];
  const x0 = left + (detail ? 0 : 22),
    y0 = top + (detail ? 0 : 21);
  const dx = (usableW - x0 + left) / cols,
    dy = (usableH - y0 + top) / rows;
  if (!detail) {
    const colText = level ? blocks.T : blocks.V,
      rowText = level ? blocks.V : blocks.L;
    for (let k = 0; k < cols; k++)
      text(colText[k], x0 + (k + 0.5) * dx, y0 - 7, '#9dc1cd', 'center', Math.min(14, dx));
    for (let k = 0; k < rows; k++) {
      const y = y0 + (k + 0.5) * dy;
      text(rowText[k], x0 - 13, y + 4, '#d0e9ed', 'center', Math.min(14, dy));
      hits.push({
        x: x0 - 13,
        y,
        i: start + k * view.stride,
        j: epoch,
        filter: k,
        caption: rowText[k],
        r: 10,
      });
    }
  }
  if (detail && !view.samples) view.samples = indices.map(i => blocks.image(i));
  for (const i of indices) {
    const k = i - start,
      kind = f.kinds[i],
      color = paint[kind];
    const cell = level ? k : Math.floor(k / 28);
    const ax = x0 + (cell % cols) * dx,
      ay = y0 + Math.floor(cell / cols) * dy;
    const w = level ? dx : dx / 7,
      h = level ? dy : dy / 4;
    const x = ax + w * (0.5 + (level ? 0 : k % 7)),
      y = ay + h * (0.5 + (level ? 0 : Math.floor((k % 28) / 7)));
    if (detail) {
      const side = Math.min(w, h) * 0.7,
        u = side / 24;
      ctx.globalAlpha = 1;
      ctx.fillStyle = i === glyph ? '#233c50' : '#121f2d';
      ctx.fillRect(x - w * 0.47, y - h * 0.47, w * 0.94, h * 0.94);
      const pixels = view.samples[k];
      ctx.fillStyle = kind ? color : '#c9e1ea';
      for (let m = 0; m < pixels.length; m++)
        if (pixels[m]) {
          ctx.globalAlpha = pixels[m];
          ctx.fillRect(x + ((m % 24) - 12) * u, y + (((m / 24) | 0) - 12) * u + 4, u + 0.2, u + 0.2);
        }
      text(labels[i], x - w * 0.4, y - h * 0.46 + 15, '#dbe7ed', 'left', 12);
      dot(x + w * 0.34, y - h * 0.34, 3, color);
      if (i === glyph) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x - w * 0.47, y - h * 0.47, w * 0.94, h * 0.94);
      }
    } else {
      const r = Math.min(w, h) * (level ? 0.33 : kind ? 0.5 : 0.33);
      dot(x, y, Math.max(0.55, r), color, kind ? 1 : level ? 0.65 : 0.5);
      if (i === glyph) marker(x, y, r + 3);
    }
    hits.push({ x, y, i, j: epoch, rx: w / 2, ry: h / 2 });
  }
}
