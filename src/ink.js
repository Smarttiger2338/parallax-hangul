// 자모는 가로세로 비율을 유지한다. 완성형은 짧은 축의 기준 길이를 긴 축의 65% 이상으로 잡는다.
function rasterInk(strokes, radius = 1.15, side = 20) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const stroke of strokes)
    for (const [x, y] of stroke) {
      x0 = Math.min(x, x0);
      y0 = Math.min(y, y0);
      x1 = Math.max(x, x1);
      y1 = Math.max(y, y1);
    }
  const span = Math.max(x1 - x0, y1 - y0);
  if (span < 0.02) return null;
  const S = side === 20 ? 5 : 3,
    N = side * S,
    r = radius * S,
    scale = (13.2 * S) / span;
  const sx = side === 20 ? scale : (19 * S) / Math.max(span * 0.65, x1 - x0);
  const sy = side === 20 ? scale : (19 * S) / Math.max(span * 0.65, y1 - y0);
  const pixels = new Float64Array(side * side),
    occupied = new Uint8Array(N * N);

  function segment(ax, ay, bx, by) {
    const dx = bx - ax,
      dy = by - ay,
      length = dx * dx + dy * dy;
    const left = Math.max(0, Math.floor(Math.min(ax, bx) - r)),
      right = Math.min(N, Math.ceil(Math.max(ax, bx) + r));
    const top = Math.max(0, Math.floor(Math.min(ay, by) - r)),
      bottom = Math.min(N, Math.ceil(Math.max(ay, by) + r));
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (occupied[y * N + x]) continue;
        const u = x + 0.5 - ax,
          v = y + 0.5 - ay;
        const t = length ? Math.min(1, Math.max(0, (u * dx + v * dy) / length)) : 0;
        if ((u - t * dx) ** 2 + (v - t * dy) ** 2 <= r * r) {
          occupied[y * N + x] = 1;
          pixels[((y / S) | 0) * side + ((x / S) | 0)]++;
        }
      }
    }
  }
  for (const stroke of strokes) {
    let a, b;
    for (const [u, v] of stroke) {
      const x = N / 2 + (u - (x0 + x1) / 2) * sx,
        y = N / 2 + (v - (y0 + y1) / 2) * sy;
      segment(a ?? x, b ?? y, x, y);
      a = x;
      b = y;
    }
  }
  for (let i = 0; i < pixels.length; i++) pixels[i] /= S * S;
  return pixels;
}

function createPad(canvas, onInput, onStart, answerFor) {
  const ctx = canvas.getContext('2d');
  const drafts = [];
  const recent = document.getElementById('openDrafts');
  const gallery = document.getElementById('drafts');
  const list = document.getElementById('draftList');
  const blank = document.getElementById('newDraft');
  let strokes = [],
    usable = false,
    showingOriginal = false;
  const restore = document.getElementById('restoreDraft');
  const undo = document.getElementById('undo'),
    erase = document.getElementById('erase');
  let pointer = null,
    pending = false,
    example = null;
  const undoSample = (restoring = false) => {
    example = null;
    onStart();
    refresh(restoring);
  };

  function refresh(restoring = false) {
    pending = false;
    undo.disabled = erase.disabled = (!example && !strokes.length) || pointer !== null;
    undo.querySelector('span').textContent = example ? '내 글씨로' : '한 획 취소';

    restore.hidden = !!example || !drafts.length;
    restore.disabled = pointer !== null;
    restore.textContent = drafts.length > 1 ? '직전 글씨' : showingOriginal ? '새 글씨로' : '내 글씨로';
    const visible = example?.paths || strokes;
    document.getElementById('prompt').hidden = !!visible.length;
    ctx.clearRect(0, 0, 720, 720);
    paintStrokes(ctx, visible, 720);
    const recognized = onInput(visible, example?.label, restoring);
    // 짧은 터치를 취소해도 이전 8개는 그대로 둔다.
    if (!example && !restoring && pointer === null) {
      usable = !!recognized;
      if (usable && drafts.length >= 8) drafts.pop();
    }
    recent.disabled = pointer !== null || (!drafts.length && !usable);
  }

  function paintStrokes(ctx, visible, size) {
    ctx.lineWidth = (33 * size) / 720;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#e4fff9';
    ctx.shadowColor = '#62f6dd60';
    ctx.shadowBlur = (13 * size) / 720;
    for (const stroke of visible) {
      ctx.beginPath();
      ctx.moveTo(stroke[0][0] * size, stroke[0][1] * size);
      for (const [x, y] of stroke) ctx.lineTo(x * size, y * size);
      ctx.stroke();
    }
  }

  function add(ev) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const unit = q => Math.min(1, Math.max(0, q));
    const stroke = strokes.at(-1);
    const x = unit((ev.clientX - rect.left) / rect.width),
      y = unit((ev.clientY - rect.top) / rect.height);
    const last = stroke.at(-1);
    if (!last || Math.hypot(last[0] - x, last[1] - y) > 0.0015) stroke.push([x, y]);
    if (!pending) {
      pending = true;
      requestAnimationFrame(() => refresh());
    }
  }
  // 배열을 복사하지 않아야 글씨에 연결된 모드별 정답도 따라온다.
  function switchDraft(next) {
    if (next !== strokes) {
      const i = drafts.indexOf(next);
      if (i >= 0) drafts.splice(i, 1);
      if (usable) drafts.unshift(strokes);
      strokes = next;
      usable = i >= 0;
    }
    example = null;
    showingOriginal = false;
  }
  function resume(next) {
    onStart();
    switchDraft(next);
    refresh();
  }
  restore.onclick = () => {
    if (!drafts.length || pointer !== null || example) return;
    const original = !showingOriginal;
    onStart();
    switchDraft(drafts[0]);
    showingOriginal = original;
    refresh();
  };
  recent.onclick = () => {
    if (pointer !== null) return;
    onStart();
    const all = usable ? [strokes, ...drafts] : drafts;
    list.replaceChildren();
    all.forEach((item, index) => {
      const button = document.createElement('button');
      const preview = document.createElement('canvas');
      preview.width = preview.height = 144;
      preview.setAttribute('aria-hidden', 'true');
      paintStrokes(preview.getContext('2d'), item, 144);
      const text = document.createElement('span');
      text.textContent = answerFor(item) || item.length + '획';
      button.setAttribute('aria-label', index + 1 + '번째 글씨 · ' + text.textContent);
      if (item === strokes) button.setAttribute('aria-current', 'true');
      button.append(preview, text);
      button.onclick = () => {
        gallery.close();
        resume(item);
      };
      list.append(button);
    });
    blank.disabled = !usable;
    gallery.showModal();
  };
  gallery.onclose = () => list.replaceChildren();
  blank.onclick = () => {
    gallery.close();
    resume([]);
  };
  canvas.onpointerdown = ev => {
    if (pointer !== null || ev.button !== 0) return;
    ev.preventDefault();
    canvas.focus({ preventScroll: true });
    if (example) switchDraft([]);
    pointer = ev.pointerId;
    canvas.setPointerCapture(pointer);
    onStart();
    strokes.push([]);
    add(ev);
  };
  canvas.onpointermove = ev => {
    if (ev.pointerId !== pointer) return;
    const points = ev.getCoalescedEvents?.();
    if (points?.length) points.forEach(add);
    else add(ev);
  };

  function finish(ev) {
    if (pointer !== ev.pointerId) return;
    if (ev.type === 'pointerup') add(ev);
    else if (ev.type === 'pointercancel') strokes.pop();
    pointer = null;
    if (!pending) refresh();
  }
  canvas.onlostpointercapture = canvas.onpointerup = canvas.onpointercancel = finish;
  undo.onclick = () => {
    if (pointer !== null) return;
    if (example) return undoSample();
    onStart();
    strokes.pop();
    refresh();
  };
  erase.onclick = () => {
    if (pointer !== null) return;
    onStart();
    if (example) switchDraft([]);
    else strokes = [];
    refresh();
  };
  return (paths, label, restoring = false) => {
    if (!paths) return undoSample(restoring);
    const points = paths.flat(),
      xs = points.map(p => p[0]),
      ys = points.map(p => p[1]);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    const scale = 0.65 / Math.max(right - left, bottom - top);
    example = {
      label,
      paths: paths.map(s =>
        s.map(([x, y]) => [0.5 + (x - (right + left) / 2) * scale, 0.5 + (y - (top + bottom) / 2) * scale]),
      ),
    };
    refresh(restoring);
  };
}
