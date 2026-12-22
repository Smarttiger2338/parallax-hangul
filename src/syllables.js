// 유니코드 조합 순서. T[0]은 받침이 없는 경우다.
function createBlocks(jamo, raster) {
  const L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ',
    V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ',
    T = '·ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const size = L.length * V.length * T.length;
  const labels = Array.from({ length: size }, (_, i) => String.fromCharCode(0xac00 + i));
  const parts = i => [L[(i / 588) | 0], V[((i / 28) | 0) % 21], T[i % 28]];

  function index(str) {
    const s = str.trim().normalize('NFC');
    return /^[가-힣]$/.test(s) ? s.charCodeAt(0) - 0xac00 : -1;
  }

  function outline(i, variant = 0) {
    let seed = Math.imul(variant, 190081) + i;

    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const j = () => (variant ? random() * 2 - 1 : 0);
    const [l, v, t] = parts(i),
      final = t !== '·',
      paths = [];
    const base = final ? 0.59 + 0.054 * j() : 1,
      gap = 0.1 + 0.035 * j();

    function fit(c, x, y, w, h) {
      const shapes = jamo.outline(jamo.labels.indexOf(c), variant ? random : null);
      const pts = shapes.flat(),
        xs = pts.map(p => p[0]),
        ys = pts.map(p => p[1]);
      const a = Math.min(...xs),
        b = Math.min(...ys),
        dx = Math.max(...xs) - a,
        dy = Math.max(...ys) - b;
      const straight = c === 'ㅣ' || c === 'ㅡ';
      for (const path of shapes)
        paths.push(
          path.map(([u, z]) => [
            x + w * (straight && c === 'ㅣ' ? 0.5 + (u - a - dx / 2) / dy : (u - a) / dx),
            y + h * (straight && c === 'ㅡ' ? 0.5 + (z - b - dy / 2) / dx : (z - b) / dy),
          ]),
        );
    }
    const line = (x, y, u, z) =>
      paths.push([
        [x, y],
        [u, z],
      ]);

    function lower(c, w, h) {
      const y = h * ('ㅜㅠ'.includes(c) ? 0.686 + 0.04 * j() : 0.97);
      line(0.02, y, w, y + 0.027 * j());
      if (c === 'ㅡ') return;
      const down = 'ㅜㅠ'.includes(c);
      for (const ratio of 'ㅛㅠ'.includes(c) ? [0.34, 0.66] : [0.5]) {
        const x = w * (ratio + 0.04 * j());
        line(x, y, x + 0.025 * j(), down ? h : y - h * (0.23 + 0.05 * j()));
      }
    }
    const compound = 'ㅘㅙㅚㅝㅞㅟㅢ'.indexOf(v);
    if (compound >= 0 || 'ㅗㅛㅜㅠㅡ'.includes(v)) {
      const c = compound >= 0 ? 'ㅗㅗㅗㅜㅜㅜㅡ'[compound] : v;
      const w =
        compound < 0
          ? 1
          : 'ㅙㅞ'.includes(v)
            ? 0.49 + 0.04 * j()
            : 'ㅚㅟㅢ'.includes(v)
              ? 0.83 + 0.05 * j()
              : 0.62 + 0.043 * j();
      const h = base * (c === 'ㅡ' ? 0.76 + 0.04 * j() : 0.54 + 0.044 * j());
      const pad = 0.11 + 0.065 * j();
      fit(l, w * pad, 0.01, w * (1 - 2 * pad), h);
      lower(c, w, base);
      if (compound >= 0) {
        const right = 'ㅏㅐㅣㅓㅔㅣㅣ'[compound],
          left = w + gap * 0.8;
        const x = 'ㅓㅔ'.includes(right) ? left - 0.1 : left;
        fit(right, x, 0, 1 - x, base);
      }
    } else {
      const split = ('ㅣ' === v ? 0.8 : 'ㅔㅖ'.includes(v) ? 0.43 : 0.54) + 0.058 * j();
      const pad = 0.125 + 0.073 * j();
      fit(l, 0, pad * base, split, (1 - 2 * pad) * base);
      fit(v, split + gap, 0, 1 - split - gap, base);
    }
    if (final) {
      const pad = ('ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ'.includes(t) ? 0.056 : 0.15) + 0.064 * j();
      const y = base + 0.097 + 0.027 * j();
      fit(t, pad + 0.04 * j(), y, 1 - 2 * pad, 1 - y);
    }
    const skew = 0.066 * j(),
      tilt = 0.045 * j();
    return paths.map(stroke => stroke.map(([x, y]) => [x + y * skew, y + x * tilt]));
  }
  const pixels = (paths, r = 0.68) => raster(paths, r, 24);
  const image = (i, v = 1000) => pixels(outline(i, v), v ? 0.54 + ((i * 17 + v * 23) % 31) / 100 : 0.68);
  return { L, V, T, labels, parts, index, outline, pixels, image, size };
}
