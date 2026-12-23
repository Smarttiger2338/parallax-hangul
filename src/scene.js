// 각도는 글자 폭, 반지름은 둥글기, 높이는 학습 회차다.
// 두 경계선은 폭마다 ㅇ 점수가 0.5를 지나는 위치를 보간한 값이다.
function createScene(canvas, choose, filter, saveMap) {
  let atlas = null,
    trace = null,
    waiting = false;
  const ctx = canvas.getContext('2d'),
    tau = 2 * Math.PI;
  const colors = ['#61ffe0', '#ff9068'],
    dark = '#080e17';
  let frames = [],
    epoch = 16,
    glyph = 556,
    flat = false,
    spin = false,
    rot = -1.35,
    tilt = 0.44,
    zoom = 1;
  let W = 0,
    H = 0,
    dpr = 1,
    drag = null,
    hits = [],
    hover = null,
    dirty = true,
    last = 0;
  let seed = 7;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const stars = Array.from({ length: 850 }, () => [random(), random(), random()]);
  const shade = (f, i) => (f.a[i] < 0.5 ? 0 : 1);

  function boundary(arr) {
    const out = [];
    for (let z = 0; z < 25; z++) {
      const s = z * 41;
      let best = Infinity,
        x = null;
      for (let k = 0; k < 40; k++) {
        const a = arr[s + k],
          b = arr[s + k + 1];
        if (a < 0.5 && b >= 0.5) {
          const value = (k + (0.5 - a) / (b - a)) / 40;
          if (Math.abs(value - 0.5) < best) {
            x = value;
            best = Math.abs(value - 0.5);
          }
        }
      }
      out.push(x);
    }
    return out;
  }

  function place(t, z, j) {
    const angle = rot + z * 5.96,
      radius = 0.56 + t * 0.94;
    const x = Math.cos(angle) * radius,
      depth = Math.sin(angle) * radius;
    const y = (j / 35 - 0.5) * 1.56;
    const distance = depth * Math.cos(tilt) + y * Math.sin(tilt);
    const small = W < 600,
      factor = (Math.min(W / (small ? 3.47 : 3.28), H / 3.12) * zoom) / (1 - distance * 0.082);
    return [
      (small ? 0.5 : 0.52) * W + x * factor,
      (small ? 0.555 : 0.495) * H + (depth * Math.sin(tilt) - y * Math.cos(tilt)) * factor,
      distance,
    ];
  }

  function dot(x, y, r, color, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
  }

  function line(a, b, color, alpha, width = 1) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }

  function text(str, x, y, color = '#acbdce', align = 'center', size = 12) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = size + 'px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(str, x, y);
  }

  function glow(col) {
    const s = document.createElement('canvas');
    s.width = s.height = 96;
    const c = s.getContext('2d'),
      gradient = c.createRadialGradient(48, 48, 0, 48, 48, 48);
    ['f5', '70', '26', '09', '00'].forEach((v, i) =>
      gradient.addColorStop([0, 0.09, 0.27, 0.63, 1][i], col + v),
    );
    c.fillStyle = gradient;
    c.fillRect(0, 0, 96, 96);
    return s;
  }
  const glows = colors.map(glow);
  const halos = ['#6894ac', ...colors, '#dda4ff', '#ff658d'].map(glow);

  function draw3d() {
    for (const [x, y, b] of stars) dot(x * W, y * H, b * 0.8 + 0.15, '#b1cde8', 0.1 + 0.36 * b);
    const isSmall = W < 600;
    for (const z of [0, 0.25, 0.5, 0.75, 1])
      line(place(0, z, epoch), place(1, z, epoch), '#9ebaca', 0.26, 0.8);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      for (let q = 0; q <= 120; q++) {
        const p = place(t, q / 120, epoch);
        ctx.lineTo(p[0], p[1]);
      }
      ctx.strokeStyle = '#aacddd';
      ctx.lineWidth = 0.8;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    const points = [];
    ctx.globalCompositeOperation = 'lighter';
    for (let j = 0; j < frames.length; j++) {
      const f = frames[j],
        selected = j === epoch;
      for (let m = 0; m < 2; m++) {
        const row = f.edges[m],
          color = colors[m];
        for (let index = 0; index < 24; index++) {
          if (row[index] === null || row[index + 1] === null) continue;
          const pos = t => place(row[index] * (1 - t) + row[index + 1] * t, (index + t) / 24, j);
          let p = pos(0);
          for (let k = 1; k <= 9; k++) {
            const next = pos(k / 9),
              front = (next[2] + 1.6) / 3.2;
            if (selected) line(p, next, color, 0.11, 6);
            line(p, next, color, selected ? 0.69 : 0.05 + 0.19 * front, selected ? 1.45 : 0.83);
            if (k % 3 === 0)
              dot(next[0], next[1], selected ? 1.3 : 0.68, color, selected ? 0.95 : 0.13 + 0.37 * front);
            p = next;
          }
        }
      }
      for (const i of f.diff) {
        const [x, y, d] = place((i % 41) / 40, ((i / 41) | 0) / 24, j);
        const m = shade(f, i);
        points.push({ x, y, d, m, i, j });
      }
    }
    points.sort((a, b) => a.d - b.d);
    for (const { x, y, d, m, j, i } of points) {
      const active = j === epoch,
        front = Math.max(0.12, Math.min(1, 0.55 + d * 0.31));
      const radius = (active ? 2.45 : 1.35) * (0.65 + front * 0.65) * Math.min(1.6, zoom);
      const r = radius * 6;
      ctx.globalAlpha = active ? 0.99 : 0.23 + front * 0.49;
      ctx.drawImage(glows[m], x - r, y - r, 2 * r, 2 * r);
      dot(x, y, radius, colors[m], active ? 1 : 0.28 + front * 0.69);
      if (active) dot(x, y, radius * 0.47, '#f6feff', 0.92);
      hits.push({ x, y, j, i });
    }
    ctx.globalCompositeOperation = 'source-over';
    const pt = place((glyph % 41) / 40, ((glyph / 41) | 0) / 24, epoch);
    const start = place((glyph % 41) / 40, ((glyph / 41) | 0) / 24, 0);
    const end = place((glyph % 41) / 40, ((glyph / 41) | 0) / 24, 35);
    ctx.setLineDash([2, 5]);
    line(start, end, '#eaf6ff', 0.55);
    ctx.setLineDash([]);
    for (let j = 0; j < 36; j++) {
      const f = frames[j];
      if (f.diff.includes(glyph)) {
        const [x, y] = place((glyph % 41) / 40, ((glyph / 41) | 0) / 24, j);
        dot(x, y, 2.5, colors[shade(f, glyph)], 0.96);
      }
    }
    marker(pt[0], pt[1], 9);
    if (!isSmall && pt[0] > 70 && pt[0] < W - 70 && pt[1] > 60 && pt[1] < H - 70) {
      const side = pt[0] > 0.69 * W ? -1 : 1;
      line([pt[0] + side * 7, pt[1] - 7], [pt[0] + side * 29, pt[1] - 29], '#eef7ff', 0.75);
      pill('#' + String(glyph + 1).padStart(4, '0'), pt[0] + side * 57, pt[1] - 30);
    }
    if (!frames.some(f => f.diff.length)) pill('모든 회차의 판정이 같습니다', W / 2, H * 0.5);
  }

  function marker(x, y, r) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.stroke();
    dot(x, y, 2.4, '#ffffff');
  }

  function pill(str, x, y) {
    const width = str.length > 6 ? 189 : 67;
    x = Math.max(width / 2 + 5, Math.min(x, W - width / 2 - 5));
    y = Math.max(16, Math.min(y, H - 15));
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = '#192736';
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - 13, width, 26, 7);
    ctx.fill();
    text(str, x, y + 4, '#f4fbff');
  }

  // 단면과 클릭 좌표에 같은 확대·이동 값을 쓴다.
  let mapBox, pendingMap;
  const map = { scale: 1, x: 0, y: 0 };
  function mapBounds() {
    const rect = canvas.getBoundingClientRect();
    const wide = W >= 780 && window.innerWidth > 1029;
    const bottomOf = selector => document.querySelector(selector).getBoundingClientRect().bottom - rect.top;
    const top = wide
      ? 78
      : Math.max(
          bottomOf('.switch'),
          bottomOf('#amount'),
          bottomOf('#correctCounts'),
          bottomOf('#blockControls'),
          bottomOf('#letterControls'),
        ) + 12;
    const x = wide ? 217 : 12;
    const bottom = window.innerWidth <= 800 ? 85 : 77;
    return { x, y: top, w: W - x, h: H - top - bottom, bottom };
  }
  function clampMap() {
    for (const [key, size] of [
      ['x', 'w'],
      ['y', 'h'],
    ])
      map[key] = Math.max((1 - map.scale) * mapBox[size], Math.min(0, map[key]));
  }
  // 좌표는 단면 영역에 대한 비율로 저장해 창 크기가 달라도 같은 범위를 복원한다.
  function mapState() {
    if (pendingMap) return pendingMap;
    return {
      scale: map.scale,
      x: map.x / (mapBox?.w || 1),
      y: map.y / (mapBox?.h || 1),
    };
  }
  function restoreMap(saved, recenter = false) {
    if (!flat || !saved || ![saved.scale, saved.x, saved.y].every(Number.isFinite)) return;
    map.scale = Math.min(6, Math.max(1, saved.scale));
    pendingMap = saved;
    if (recenter) centerSelection();
    updateMapTools();
  }
  function centerSelection() {
    if (!flat || map.scale <= 1) return;
    if (!mapBox || pendingMap) paint();
    if (!mapBox) return;
    const point = hits.find(p => p.i === glyph && p.filter == null);
    if (!point) return;
    map.x = mapBox.w / 2 - (point.x - mapBox.x) * map.scale;
    map.y = mapBox.h / 2 - (point.y - mapBox.y) * map.scale;
    clampMap();
    dirty = true;
  }
  function scaleMap(factor) {
    pendingMap = null;
    map.scale = factor ? Math.min(6, Math.max(1, map.scale * factor)) : 1;
    if (map.scale === 1) map.x = map.y = 0;
    else centerSelection();
    updateMapTools();
  }
  function updateMapTools() {
    const enlarged = flat && map.scale > 1;
    canvas.classList.toggle('panning', enlarged);
    if (enlarged) canvas.tabIndex = 0;
    else canvas.removeAttribute('tabindex');
    document.getElementById('mapReset').textContent = Math.round(map.scale * 100) + '%';
    document.getElementById('mapOut').disabled = !enlarged;
    document.getElementById('mapIn').disabled = map.scale === 6;
    if (flat)
      document.getElementById('hint').textContent = enlarged
        ? '드래그 또는 방향키로 이동 · 점 선택'
        : '점 선택 · + 버튼으로 확대';
    hover = null;
    dirty = true;
  }
  canvas.onkeydown = ev => {
    if (!flat || map.scale <= 1) return;
    const delta = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
    if (!delta) return;
    ev.preventDefault();
    map.x += delta[0] * 60;
    map.y += delta[1] * 60;
    clampMap();
    saveMap();
    hover = null;
    dirty = true;
  };
  function drawMap() {
    const top = mapBox.y + 24,
      left = mapBox.x + 14;
    const cell = Math.min((W - left - 25) / 41, (H - top - mapBox.bottom - 25) / 25);
    const ox = left + (W - left - 25 - cell * 41) / 2,
      oy = top + (H - top - mapBox.bottom - 25 - cell * 25) / 2;
    const f = frames[epoch];
    for (let i = 0; i < 1025; i++) {
      const x = ox + ((i % 41) + 0.5) * cell,
        y = oy + (24 - ((i / 41) | 0) + 0.5) * cell;
      const m = shade(f, i),
        different = m !== +(f.b[i] >= 0.5);
      dot(x, y, cell * 0.402, different ? colors[m] : m ? '#53647b' : '#283849');
      hits.push({ x, y, i, j: epoch, r: cell * 0.72 });
    }
    const p = hits[glyph];
    marker(p.x, p.y, cell * 0.57);
    text('넓음', ox, oy - 10, '#a6b5c7', 'left');
    text('좁음', ox, oy + 25 * cell + 18, '#a6b5c7', 'left');
    text('ㅁ   ←   둥글기   →   ㅇ', ox + cell * 20.5, oy + 25 * cell + 18);
    text('회색은 두 모델의 판정 일치', ox + cell * 20.5, oy - 10);
  }

  function paint() {
    if (!W || (!waiting && !frames.length && !atlas && !trace)) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    hits = [];
    if (waiting) {
      text(waiting, W / 2, H / 2);
      dirty = false;
      return;
    }
    if (flat) {
      mapBox = mapBounds();
      if (pendingMap) {
        map.x = pendingMap.x * mapBox.w;
        map.y = pendingMap.y * mapBox.h;
        pendingMap = null;
      }
      clampMap();
      ctx.save();
      ctx.beginPath();
      ctx.rect(mapBox.x, mapBox.y, mapBox.w, mapBox.h);
      ctx.clip();
      ctx.translate(mapBox.x + map.x, mapBox.y + map.y);
      ctx.scale(map.scale, map.scale);
      ctx.translate(-mapBox.x, -mapBox.y);
    }
    if (trace)
      renderInkTrace(trace, { ctx, W, H, rot, tilt, zoom, epoch, hits, dot, line, text, stars, halos });
    else if (atlas)
      renderAtlas(atlas, {
        mapBox: flat ? mapBox : null,
        ctx,
        W,
        H,
        rot,
        tilt,
        zoom,
        epoch,
        glyph,
        flat,
        hits,
        dot,
        line,
        marker,
        text,
        pill,
        stars,
        halos,
      });
    else if (flat) drawMap();
    else draw3d();
    if (flat) ctx.restore();
    if ((hover && hover.j === epoch) || (hover && !flat)) {
      marker(hover.x, hover.y, 7);
      if (trace) {
        const { j, x, y } = hover,
          [a, b] = trace.rows[j].models;
        pill(
          j +
            1 +
            '회   A ' +
            a.label +
            ' ' +
            scoreText(a.score) +
            '   B ' +
            b.label +
            ' ' +
            scoreText(b.score),
          x,
          y - 31,
        );
      } else if (atlas) {
        const { i, j } = hover,
          f = atlas.frames[j],
          ls = atlas.labels;
        const note =
          hover.filter != null
            ? (hover.caption || ls[i]) + '만 보기'
            : atlas.name(i) + '  /  ' + (j + 1) + '회  A ' + ls[f.a.winner[i]] + '  B ' + ls[f.b.winner[i]];
        pill(note, hover.x, hover.y - 30);
      } else pill(hover.j + 1 + '회 · #' + (hover.i + 1), hover.x, hover.y - 30);
    }
    dirty = false;
  }

  function find(ev) {
    const r = canvas.getBoundingClientRect(),
      x = ev.clientX - r.left,
      y = ev.clientY - r.top;
    if (flat && (!mapBox || x < mapBox.x || y < mapBox.y || y > H - mapBox.bottom)) return null;
    const u = flat ? mapBox.x + (x - mapBox.x - map.x) / map.scale : x;
    const v = flat ? mapBox.y + (y - mapBox.y - map.y) / map.scale : y;
    let best = Infinity,
      hit = null;
    for (const p of hits) {
      const d = (u - p.x) ** 2 + (v - p.y) ** 2;
      if (p.rx) {
        if (Math.abs(u - p.x) <= p.rx && Math.abs(v - p.y) <= p.ry) {
          hit = p;
          break;
        }
        continue;
      }
      const penalty = (epoch === p.j ? 0 : 10) - (p.priority || 0) * 2;
      if (d < (p.r || 12) ** 2 && d + penalty < best) {
        hit = p;
        best = d + penalty;
      }
    }
    if (!hit || !flat) return hit;
    return {
      ...hit,
      x: mapBox.x + map.x + (hit.x - mapBox.x) * map.scale,
      y: mapBox.y + map.y + (hit.y - mapBox.y) * map.scale,
    };
  }
  const contacts = new Map();
  const toggle = document.getElementById('touchMode');
  let manipulating = false;
  function touchMode(active) {
    cancelGesture();
    manipulating = active;
    canvas.classList.toggle('manipulating', active);
    toggle.setAttribute('aria-pressed', String(active));
    toggle.textContent = active ? '조작 종료' : '화면 조작';
    document.getElementById('touchHelp').textContent = active
      ? flat
        ? '한 손가락 이동 · 두 손가락 확대'
        : '한 손가락 회전 · 두 손가락 확대'
      : '위아래로 밀어 페이지 이동';
  }
  toggle.onclick = () => touchMode(!manipulating);
  function beginGesture(moved) {
    const [first, second] = contacts.values();
    if (!first) {
      drag = null;
      return;
    }
    const { clientX: x, clientY: y } = first;
    drag = { x, y, rot, tilt, mx: map.x, my: map.y, moved };
    if (second) {
      drag.distance = Math.max(1, Math.hypot(x - second.clientX, y - second.clientY));
      drag.scale = flat ? map.scale : zoom;
      drag.x = (x + second.clientX) / 2;
      drag.y = (y + second.clientY) / 2;
    }
  }
  canvas.onpointerdown = ev => {
    if (ev.button !== 0 || contacts.size >= 2) return;
    if (
      contacts.size &&
      (ev.pointerType !== 'touch' || contacts.values().next().value.pointerType !== 'touch')
    )
      return;
    canvas.setPointerCapture(ev.pointerId);
    contacts.set(ev.pointerId, ev);
    hover = null;
    dirty = true;
    beginGesture(contacts.size > 1);
  };
  canvas.onpointermove = ev => {
    if (!drag) {
      hover = find(ev);
      canvas.style.cursor = hover ? 'pointer' : flat && map.scale === 1 ? 'default' : 'grab';
      dirty = true;
      return;
    }
    if (!contacts.has(ev.pointerId)) return;
    contacts.set(ev.pointerId, ev);
    if (contacts.size === 2) {
      const [a, b] = contacts.values();
      const ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / drag.distance;
      if (flat && mapBox) {
        // 두 손가락 사이의 점이 확대 후에도 같은 위치에 오도록 맞춘다.
        const rect = canvas.getBoundingClientRect();
        const x = rect.left + mapBox.x,
          y = rect.top + mapBox.y;
        map.scale = Math.max(1, Math.min(6, drag.scale * ratio));
        map.x = (a.clientX + b.clientX) / 2 - x - ((drag.x - x - drag.mx) * map.scale) / drag.scale;
        map.y = (a.clientY + b.clientY) / 2 - y - ((drag.y - y - drag.my) * map.scale) / drag.scale;
        clampMap();
        updateMapTools();
      } else if (!flat) zoom = Math.max(0.53, Math.min(3, drag.scale * ratio));
      dirty = true;
      return;
    }
    const dx = ev.clientX - drag.x,
      dy = ev.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (
      ev.pointerType === 'touch' &&
      window.innerWidth <= 800 &&
      !manipulating &&
      Math.abs(dy) >= Math.abs(dx)
    )
      return;
    if (flat && drag.moved && mapBox) {
      map.x = drag.mx + dx;
      map.y = drag.my + dy;
      clampMap();
      dirty = true;
    }
    if (!flat && drag.moved) {
      rot = drag.rot + dx * 0.009;
      tilt = Math.max(-1.5, Math.min(1.5, drag.tilt + dy * 0.007));
      dirty = true;
    }
  };
  function endGesture(ev, tap) {
    if (!contacts.delete(ev.pointerId)) return;
    const selectPoint = tap && !drag.moved;
    if (flat && drag.moved && !contacts.size) saveMap();
    // 손가락을 하나 떼면 남은 손가락의 현재 좌표에서 이동을 이어 간다.
    beginGesture(true);
    if (selectPoint) {
      const p = find(ev);
      if (p?.filter != null) filter(p.filter);
      else if (p) choose(p.j, p.i ?? glyph);
    }
    hover = null;
    dirty = true;
  }
  canvas.onpointerup = ev => endGesture(ev, true);
  canvas.onpointercancel = canvas.onlostpointercapture = ev => endGesture(ev, false);
  canvas.onpointerleave = () => {
    hover = null;
    dirty = true;
  };
  function cancelGesture() {
    contacts.clear();
    drag = null;
  }
  canvas.addEventListener(
    'wheel',
    ev => {
      if (flat) return;
      ev.preventDefault();
      zoom = Math.max(0.53, Math.min(3, zoom * Math.exp(-ev.deltaY * 0.0015)));
      hover = null;
      dirty = true;
    },
    { passive: false },
  );
  new ResizeObserver(() => {
    const recenter =
      flat &&
      map.scale > 1 &&
      mapBox &&
      !pendingMap &&
      (W !== canvas.clientWidth || H !== canvas.clientHeight);
    if (W !== canvas.clientWidth || H !== canvas.clientHeight) cancelGesture();
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    dirty = true;
    hover = null;
    if (recenter && W && H) {
      // 가로·세로 전환 뒤 새 배치에서 선택한 점의 좌표를 다시 구한다.
      mapBox = null;
      centerSelection();
      saveMap();
    }
  }).observe(canvas);

  function tick(now) {
    if (spin && !drag && !hover && !flat && now - last > 30) {
      rot += Math.min(now - last, 80) * 0.00021;
      last = now;
      dirty = true;
    }
    if (dirty) paint();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return {
    data(f) {
      frames = f;
      for (const v of f) v.edges = [boundary(v.a), boundary(v.b)];
      dirty = true;
    },
    select(j, i) {
      const changed = glyph !== i;
      epoch = j;
      glyph = i;
      hover = null;
      if (changed || !mapBox) centerSelection();
      dirty = true;
    },
    scaleMap(factor) {
      scaleMap(factor);
      saveMap();
    },
    mapState,
    restoreMap,
    waitForTrace(failed = false) {
      touchMode(false);
      waiting = failed ? '학습 기록 복원 실패' : '학습 기록 복원 중';
      canvas.inert = toggle.disabled = true;
      hover = trace = null;
      hits = [];
      dirty = true;
      paint();
    },
    view(isFlat, data = null, drawing = null, keepScale = false) {
      canvas.inert = toggle.disabled = waiting = false;
      const changed = flat !== isFlat || atlas !== data;
      cancelGesture();
      trace = drawing;
      atlas = data;
      flat = isFlat;
      if (changed || (!drawing && !data && !isFlat)) touchMode(false);
      if (changed) {
        mapBox = null;
        pendingMap = null;
        if (!keepScale) scaleMap(0);
      }
      hover = null;
      dirty = true;
    },
    spin(on) {
      spin = on;
    },
    reset() {
      cancelGesture();
      rot = -1.35;
      tilt = 0.44;
      zoom = 1;
      hover = null;
      dirty = true;
    },
    snapshot() {
      hover = null;
      paint();
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      const g = out.getContext('2d');
      g.fillStyle = dark;
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(canvas, 0, 0);
      g.scale(dpr, dpr);
      g.font = 'bold 14px sans-serif';
      g.fillStyle = '#edf7ff';
      g.fillText('PARALLAX   /   ' + (epoch + 1) + '회', 15, 25);
      g.font = '12px sans-serif';
      if (trace) {
        const [a, b] = trace.rows[epoch].models;
        g.fillStyle = '#e8efff';
        g.fillText(
          trace.title + '  ·  36회 중 ' + trace.rows.filter(x => x.diff).length + '회 불일치',
          15,
          46,
        );
        g.fillStyle = colors[0];
        g.fillText('A   ' + a.label + '   ' + scoreText(a.score), 15, 66);
        g.fillStyle = colors[1];
        g.fillText('B   ' + b.label + '   ' + scoreText(b.score), 130, 66);
        g.fillStyle = '#c6d2df';
        g.fillText('높이  학습 회차     반지름  1위 점수     보라색  불일치', 15, H - 16);
        return out;
      }
      if (atlas) {
        const f = atlas.frames[epoch],
          ls = atlas.labels;
        g.fillStyle = '#e8efff';
        g.fillText(
          atlas.title +
            ' · ' +
            atlas.name(glyph) +
            '   A ' +
            ls[f.a.winner[glyph]] +
            ' / B ' +
            ls[f.b.winner[glyph]],
          15,
          46,
        );
        g.fillText(
          '불일치 ' + formatCount(f.diff.length) + ' / ' + formatCount(atlas.indices.length),
          15,
          65,
        );
        const legend = ['둘 다 정답', 'A만 정답', 'B만 정답', '서로 다른 오답', '같은 오답'];
        const palette = ['#93b6d0', '#62f6dd', '#ff926b', '#dda4ff', '#ff658d'];
        legend.forEach((s, i) => {
          g.fillStyle = palette[i];
          g.fillText('● ' + s, 10 + 92 * (i % 3), H - 28 + 17 * Math.floor(i / 3));
        });
        return out;
      }
      g.fillStyle = colors[0];
      g.fillText('● A ㅁ · B ㅇ', 15, H - 14);
      g.fillStyle = colors[1];
      g.fillText('● A ㅇ · B ㅁ', 116, H - 14);
      return out;
    },
  };
}
