// 한 행은 정답, 판정, A 횟수, B 횟수, 두 모델이 함께 고른 횟수다.
function seriLetters(bytes, labels) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const letters = new Map();
  for (let pos = 0; pos < view.byteLength; pos += 10) {
    const read = offset => view.getUint16(pos + offset, true);
    const truth = labels[read(0)],
      guess = labels[read(2)];
    const a = read(4),
      b = read(6),
      same = read(8);
    if (!truth || !guess || same > Math.min(a, b)) throw Error('SERI95');
    if (!letters.has(truth)) letters.set(truth, { truth, n: 0, a: 0, b: 0, same: 0, pairs: [] });
    const item = letters.get(truth);
    item.n += a;
    if (truth === guess) {
      item.a = a;
      item.b = b;
    } else item.same += same;
    item.pairs.push({ guess, a, b, same });
  }
  return Array.from(letters.values());
}

function attachSeriDetails(letters, rows, labels) {
  if (rows.length !== letters.length) throw Error('SERI95');
  rows.forEach(([id, ensemble, gains, losses, sharedParts, gainExample, lossExample], i) => {
    const item = letters[i];
    const [both, onlyA, onlyB] = seriOutcomes(item);
    if (
      item.truth !== labels[id] ||
      ensemble !== both + onlyA + onlyB + gains - losses ||
      ![ensemble, gains, losses].every(n => Number.isInteger(n) && n >= 0 && n <= item.n)
    )
      throw Error('SERI95');
    Object.assign(item, { ensemble, gains, losses, sharedParts, gainExample, lossExample });
  });
  return letters;
}

function ensembleMargin(row) {
  return row.ensemble - Math.max(row.a, row.b);
}
function matchesRank(row, key) {
  switch (key) {
    case 'weak':
      return Math.max(row.a, row.b) / row.n < 0.6;
    case 'weakEnsemble':
      return row.ensemble / row.n < 0.6;
    case 'belowBest':
      return ensembleMargin(row) < 0;
    case 'belowBoth':
      return row.ensemble < Math.min(row.a, row.b);
    default:
      return true;
  }
}
function seriConfusions(letters, blocks) {
  const groups = ['글자', '초성', '중성', '받침'].map(name => ({
    name,
    a: 0,
    b: 0,
    same: 0,
    partSame: 0,
    pairs: new Map(),
  }));
  function parts(c) {
    return [c, ...blocks.parts(blocks.index(c))];
  }
  for (const { truth, pairs, sharedParts = [] } of letters) {
    const correct = parts(truth);
    for (const row of pairs) {
      if (row.guess === truth) continue;
      const predicted = parts(row.guess);
      groups.forEach((group, i) => {
        const left = correct[i],
          right = predicted[i];
        if (left === right) return;
        const key = left + right;
        if (!group.pairs.has(key)) group.pairs.set(key, { left, right, a: 0, b: 0, same: 0, partSame: 0 });
        const entry = group.pairs.get(key);
        for (const k of ['a', 'b', 'same']) {
          entry[k] += row[k];
          group[k] += row[k];
        }
      });
    }
    // 글자 전체의 판정이 달라도 같은 자모로 틀릴 수 있다.
    for (const [k, index, count] of sharedParts) {
      const group = groups[k + 1];
      const right = [blocks.L, blocks.V, blocks.T][k][index];
      group.pairs.get(correct[k + 1] + right).partSame += count;
      group.partSame += count;
    }
  }
  groups[0].partSame = groups[0].same;
  for (const entry of groups[0].pairs.values()) entry.partSame = entry.same;
  return groups;
}

function seriOutcomes(r) {
  const together = r.pairs.find(p => p.guess === r.truth)?.same || 0;
  return [together, r.a - together, r.b - together, r.same, r.n - r.a - r.b + together - r.same];
}

function createSeriAnalysis(studyAddress) {
  const changes = setupLetterChanges(sync);
  const details = $('realErrors'),
    search = $('errorSearch'),
    order = $('errorSort');
  const pageSize = 8;
  let anchor = null,
    pinned = null;
  let request,
    at,
    loaded,
    loading,
    letters,
    groups,
    page = 0,
    listPage = 0;
  const metricSelect = $('matrixMetric'),
    part = $('matrixPart');
  const controls = { sort: order, metric: metricSelect, part };
  const filteredSort = () => ['weak', 'weakEnsemble', 'belowBest', 'belowBoth'].includes(order.value);
  const term = () => search.value.trim().normalize('NFC');
  function address() {
    const url = studyAddress('errors', at);
    const q = url.searchParams;
    // 공유 주소에는 공개 통계의 완성형 한 글자와 선택지 값만 넣는다.
    if (/^[가-힣]$/.test(term())) q.set('letter', term());
    for (const [key, select] of Object.entries(controls))
      if (select.selectedIndex > 0) q.set(key, select.value);
    changes.write(q);
    if (anchor !== null) q.set('anchor', anchor + 1);
    if (listPage) q.set('page', listPage + 1);
    url.search = q;
    return url.href;
  }
  function sync() {
    if (!$('analysis').open || details.closest('[hidden]')) return;
    if (!details.open) {
      syncErrorAddress(studyAddress('corpus', at).href);
      return;
    }
    $('errorURL').hidden = true;
    const invalid = (!!term() && !/^[가-힣]$/.test(term())) || changes.invalid();
    $('errorShare').disabled = invalid;
    $('errorShareNote').textContent = invalid
      ? '검색어를 지우거나 완성형 한 글자를 입력하면 링크를 복사할 수 있습니다.'
      : '';
    try {
      syncErrorAddress(address());
    } catch (err) {
      // 브라우저가 짧은 시간의 연속 주소 변경을 제한해도 분석과 링크 복사는 유지한다.
      if (err.name !== 'SecurityError') throw err;
      $('errorShareNote').textContent = '주소를 갱신하지 못했습니다. 오답 분석 링크 복사를 이용하세요.';
    }
  }
  function restore(params) {
    const letter = (params.get('letter') || '').normalize('NFC');
    search.value = /^[가-힣]$/.test(letter) ? letter : '';
    for (const [key, select] of Object.entries(controls)) {
      select.value = params.get(key) || '';
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    }
    const base = Number(params.get('anchor'));
    anchor = filteredSort() && Number.isInteger(base) && base >= 1 && base <= 36 ? base - 1 : null;
    pinned = null;
    const requested = Number(params.get('page'));
    listPage = page = Number.isSafeInteger(requested) && requested > 0 ? requested - 1 : 0;
    changes.restore(params);
    details.open = true;
    refresh();
  }
  $('errorShare').hidden = location.protocol === 'file:';
  $('errorShare').onclick = async () => {
    const url = address();
    try {
      await navigator.clipboard.writeText(url);
      if (url === address()) $('errorShareNote').textContent = '오답 분석 링크를 복사했습니다.';
    } catch {
      if (url !== address()) return;
      $('errorURL').value = url;
      $('errorURL').hidden = false;
      $('errorURL').select();
    }
  };
  function load() {
    if (request) return request;
    request = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = $('matrixSource').dataset.src;
      const timeout = setTimeout(() => finish(false), 60000);
      function finish(ok) {
        clearTimeout(timeout);
        script.onload = script.onerror = null;
        script.remove();
        const data = window.seriMatrices;
        if (
          ok &&
          data?.sha256 === corpusResults.mixed.sha256 &&
          data.rounds?.length === 36 &&
          data.details?.length === 36
        )
          resolve(data);
        else {
          request = null;
          reject(Error('SERI95'));
        }
      }
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.head.append(script);
    });
    return request;
  }
  async function inflate(encoded) {
    const packed = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function decodeRound(data, epoch) {
    const [pairs, extra] = await Promise.all([inflate(data.rounds[epoch]), inflate(data.details[epoch])]);
    return attachSeriDetails(
      seriLetters(pairs, blocks.labels),
      JSON.parse(new TextDecoder().decode(extra)),
      blocks.labels,
    );
  }

  // 전체 행렬을 메모리에 남기지 않고 글자마다 판정 유형과 앙상블 집계만 보관한다.
  const trends = new Map();
  const colors = ['#62f6dd', '#88b9ff', '#ff926b', '#e8c274', '#c798fb'];
  const types = ['둘 다 정답', 'A만 정답', 'B만 정답', '같은 오답', '서로 다른 오답'];
  const chart = $('outcomeChart');
  let building = false,
    scope;
  function cacheCounts(epoch, items) {
    trends.set(
      epoch,
      new Map(
        items.map(item => [item.truth, [...seriOutcomes(item), item.ensemble, item.gains, item.losses]]),
      ),
    );
  }
  function totals(counts) {
    const sum = Array(8).fill(0);
    for (const item of scope) counts.get(item.truth).forEach((n, i) => (sum[i] += n));
    return sum;
  }
  function plotOutcomes() {
    if (!scope || trends.size !== 36) return;
    const ctx = chart.getContext('2d');
    chart.hidden = false;
    ctx.clearRect(0, 0, chart.width, chart.height);
    ctx.font = '25px sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 36; i++) {
      const row = totals(trends.get(i)).slice(0, 5);
      const size = row.reduce((a, b) => a + b);
      const x = 16 + i * 28;
      ctx.globalAlpha = at === i ? 1 : 0.72;
      let y = 236;
      row.forEach((n, j) => {
        const h = (220 * n) / size;
        ctx.fillStyle = colors[j];
        ctx.fillRect(x, y - h, 23, h);
        y -= h;
      });
      ctx.globalAlpha = 1;
      if (at === i) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.strokeRect(x - 2, 12, 27, 228);
      }
      if ([0, 5, 11, 17, 23, 29, 35].includes(i)) {
        ctx.fillStyle = '#c1ccdb';
        ctx.fillText(i + 1, x + 12, 273);
      }
    }
    $('outcomeNote').textContent =
      '막대 하나가 100%입니다. 누르면 해당 회차로 이동합니다.' +
      (pinned
        ? anchor + 1 + '회차 기준으로 고정했습니다.'
        : filteredSort() && !term()
          ? ' 현재 회차에서 고른 글자들을 36회에 걸쳐 비교합니다.'
          : '');
    plotEnsemble();
  }
  const combined = $('ensembleChart');
  const series = ['모델 A', '모델 B', '앙상블'];
  const inks = ['#88b9ff', '#ff926b', '#62f6dd'];
  const correct = v => [v[0] + v[1], v[0] + v[2], v[5]];
  const sizeOf = v => v.slice(0, 5).reduce((a, b) => a + b);
  function plotEnsemble() {
    const ctx = combined.getContext('2d');
    combined.hidden = false;
    const data = Array.from({ length: 36 }, (_, i) => totals(trends.get(i)));
    const n = sizeOf(data[0]);
    const x = i => 28 + 28 * i,
      y = v => 228 - (206 * v) / n;
    ctx.clearRect(0, 0, combined.width, combined.height);
    ctx.font = '23px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#334252';
    for (const t of [0, 0.5, 1]) ctx.fillRect(22, y(n * t), 990, 2);
    ctx.fillRect(x(at), 12, 3, 226);
    ctx.fillStyle = '#c1ccdb';
    for (const i of [0, 5, 11, 17, 23, 29, 35]) ctx.fillText(i + 1, x(i), 272);
    inks.forEach((color, k) => {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 4;
      ctx.setLineDash([[], [12, 7], [5, 4]][k]);
      ctx.beginPath();
      data.forEach((v, i) => ctx.lineTo(x(i), y(correct(v)[k])));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x(at), y(correct(data[at])[k]), 9 - k * 2, 0, 2 * Math.PI);
      ctx.fill();
    });
    $('ensembleCSV').disabled = false;
  }
  $('ensembleCSV').onclick = () => {
    const rows = [
      'model,epoch,sort,anchor,letter,characters,samples,correct_A,correct_B,correct_ensemble,both_wrong_rescued,either_right_lost',
    ];
    for (let i = 0; i < 36; i++) {
      const v = totals(trends.get(i));
      rows.push(
        [
          blockModelId,
          i + 1,
          order.value,
          anchor === null ? (filteredSort() ? at + 1 : '') : anchor + 1,
          term(),
          scope.length,
          sizeOf(v),
          ...correct(v),
          v[6],
          v[7],
        ].join(','),
      );
    }
    download(
      new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'seri95-ensemble.csv',
    );
  };
  function showEnsemble(rows, values, n) {
    $('ensembleRows').replaceChildren(
      ...correct(values).map((v, k) => {
        const tr = document.createElement('tr');
        cell(tr, series[k], 'row').style.setProperty('--swatch', inks[k]);
        cell(tr, formatCount(v) + '장');
        cell(tr, ((100 * v) / n).toFixed(2) + '%');
        return tr;
      }),
    );
    $('ensembleCases').replaceChildren(
      ...['gainExample', 'lossExample'].map((key, i) => {
        const p = document.createElement('p');
        const sample = rows.find(r => r[key]);
        p.textContent =
          (i ? 'A 또는 B가 맞혔지만 앙상블이 놓친 글씨 ' : '둘 다 틀렸지만 앙상블이 맞힌 글씨 ') +
          formatCount(values[6 + i]) +
          '장';
        if (sample) {
          const [a, b, e] = sample[key].map(id => blocks.labels[id]);
          p.textContent += ' · 예시 정답 ' + sample.truth + ' / A ' + a + ' / B ' + b + ' / 앙상블 ' + e;
        }
        return p;
      }),
    );
  }
  chart.onclick = combined.onclick = e => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((((e.clientX - box.left) * chart.width) / box.width - 14) / 28);
    if (i < 0 || i > 35) return;
    $('analysisEpoch').value = i + 1;
    $('analysisEpoch').dispatchEvent(new Event('input'));
  };
  async function showOutcomes(rows) {
    scope = rows;
    const values = totals(trends.get(at));
    const n = sizeOf(values);
    showEnsemble(rows, values, n);
    $('outcomeRows').replaceChildren(
      ...types.map((name, i) => {
        const tr = document.createElement('tr');
        cell(tr, name, 'row').style.setProperty('--swatch', colors[i]);
        cell(tr, formatCount(values[i]) + '장');
        cell(tr, ((100 * values[i]) / n).toFixed(2) + '%');
        return tr;
      }),
    );
    $('outcomeRound').textContent = at + 1 + '회차 · ' + formatCount(n) + '장';
    if (building) return;
    if (trends.size === 36) return plotOutcomes();
    building = true;
    $('outcomeNote').textContent = '36회차 판정 추이를 계산하고 있어요…';
    $('outcomeRetry').hidden = true;
    try {
      const data = await load();
      for (let j = 0; j < 36; j++) {
        if (!trends.has(j)) cacheCounts(j, await decodeRound(data, j));
      }
      plotOutcomes();
    } catch {
      $('outcomeNote').textContent = '판정 추이를 계산하지 못했습니다.';
      $('outcomeRetry').hidden = false;
    } finally {
      building = false;
    }
  }
  $('outcomeRetry').onclick = () => showOutcomes(scope);

  async function refresh() {
    if (!details.open || loading === at) return;
    $('errorBody').inert = true;
    $('errorRetry').hidden = true;
    const epoch = (loading = at);
    $('errorScope').textContent = '글자별 집계를 불러오는 중…';
    try {
      if (loaded !== epoch) {
        const data = await load();
        if (at !== epoch) return;
        const decoded = await decodeRound(data, epoch);
        if (at !== epoch) return;
        letters = decoded;
        cacheCounts(epoch, letters);
        loaded = epoch;
      }
      while (anchor !== null && !pinned) {
        const base = anchor;
        const source = base === at ? letters : await decodeRound(await load(), base);
        if (at !== epoch) return;
        if (base === anchor) pinned = weakSet(source);
      }
      const weak = letters.filter(r => matchesRank(r, 'weak')).length;
      const improved = letters.filter(r => ensembleMargin(r) > 0).length;
      const lower = letters.filter(r => matchesRank(r, 'belowBest')).length;
      const both = letters.filter(r => matchesRank(r, 'belowBoth')).length;
      $('ensembleScope').textContent =
        '520자 중 앙상블이 A·B의 높은 쪽보다 앞선 글자는 ' +
        improved +
        '자, 같은 글자는 ' +
        (letters.length - improved - lower) +
        '자, 낮은 글자는 ' +
        lower +
        '자입니다. 이 중 두 모델 모두보다 낮은 글자는 ' +
        both +
        '자입니다.';
      $('errorScope').textContent =
        epoch +
        1 +
        '회차 · 둘 다 60% 미만 ' +
        weak +
        '자 · 공통 오답 ' +
        formatCount(letters.reduce((sum, r) => sum + r.same, 0)) +
        '장';
      $('errorBody').inert = $('errorBody').hidden = false;
      filter();
    } catch {
      if (at !== epoch) return;
      $('errorScope').textContent = '글자별 집계를 읽지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.';
      $('errorBody').hidden = true;
      $('errorRetry').hidden = false;
    } finally {
      if (loading === epoch) loading = null;
    }
  }

  const isWeak = r => matchesRank(r, order.value);
  const weakSet = items => new Set(items.filter(isWeak).map(r => r.truth));
  $('pinWeak').onclick = () => {
    anchor = pinned ? null : at;
    pinned = anchor === null ? null : weakSet(letters);
    applyFilter();
  };
  function sortKey(r) {
    switch (order.value) {
      case 'ensemble':
      case 'weakEnsemble':
        return r.ensemble / r.n;
      case 'gain':
        return -ensembleMargin(r) / r.n;
      case 'belowBest':
      case 'belowBoth':
      case 'loss':
        return ensembleMargin(r) / r.n;
      case 'same':
        return -r.same;
      case 'a':
        return r.a / r.n;
      case 'b':
        return r.b / r.n;
      case 'high':
        return -(r.a + r.b) / r.n;
      default:
        return (r.a + r.b) / r.n;
    }
  }
  function cell(row, text, scope) {
    const el = document.createElement(scope ? 'th' : 'td');
    if (scope) el.scope = scope;
    el.append(text);
    row.append(el);
    return el;
  }
  function filter() {
    if (loaded !== at) return;
    const text = term();
    const pin = $('pinWeak');
    pin.hidden = !filteredSort();
    pin.setAttribute('aria-pressed', String(!!pinned));
    pin.textContent = pinned ? anchor + 1 + '회차 ' + pinned.size + '자 고정 해제' : '이 회차의 글자 고정';
    const ranked = letters.filter(r => (pinned ? pinned.has(r.truth) : !filteredSort() || isWeak(r)));
    ranked.sort((a, b) => sortKey(a) - sortKey(b));
    const rows = text ? ranked.filter(r => r.truth === text) : ranked;
    const pages = Math.ceil(rows.length / pageSize);
    listPage = Math.max(0, Math.min(Math.ceil(ranked.length / pageSize) - 1, text ? listPage : page));
    page = text ? 0 : listPage;
    const valid = /^[가-힣]$/.test(text);
    const filtered = valid && !rows.length && letters.some(r => r.truth === text);
    $('errorUnfilter').hidden = !filtered;
    $('rankScope').textContent = rows.length
      ? text
        ? ranked.length + '자 중 ' + (ranked.indexOf(rows[0]) + 1) + '번째'
        : rows.length + '자 · 글자를 누르면 해당 글씨의 오답만 봅니다.'
      : !text
        ? '이 회차에는 조건에 맞는 글자가 없습니다.'
        : !valid
          ? '가부터 힣까지 완성형 한 글자를 입력하세요.'
          : filtered
            ? '‘' +
              text +
              '’ 검색 결과가 ‘' +
              order.selectedOptions[0].textContent +
              '’ 조건에서 제외됐습니다.'
            : 'SERI95 검증 자료 520자에 ‘' + text + '’이 없습니다.';
    $('rankRows').replaceChildren(
      ...rows.slice(page * pageSize, (page + 1) * pageSize).map((r, i) => {
        const tr = document.createElement('tr');
        const button = document.createElement('button');
        button.textContent = r.truth;
        button.onclick = () => {
          search.value = r.truth;
          applyFilter();
        };
        const title = cell(tr, button, 'row');
        if (!text) {
          const position = document.createElement('small');
          position.textContent = page * pageSize + i + 1 + '위';
          title.append(position);
        }
        for (const k of ['a', 'b', 'ensemble']) {
          const detail = document.createElement('small');
          detail.textContent = r[k] + ' / ' + r.n;
          cell(tr, ((100 * r[k]) / r.n).toFixed(2) + '%').append(detail);
        }
        const margin = ensembleMargin(r);
        const value = cell(tr, (margin > 0 ? '+' : '') + ((100 * margin) / r.n).toFixed(2));
        value.dataset.sign = Math.sign(margin);
        cell(tr, r.same + '장');
        return tr;
      }),
    );
    $('rankSave').disabled = !rows.length;
    $('rankNav').hidden = pages < 2;
    $('rankBack').disabled = page === 0;
    $('rankNext').disabled = page + 1 >= pages;
    $('rankJump').max = Math.max(1, pages);
    $('rankJump').value = page + 1;
    $('rankPage').textContent = page + 1 + ' / ' + pages;
    sync();
    $('errorDetail').hidden = !rows.length;
    if (!rows.length) return;
    $('errorTitle').textContent =
      (text || rows.length + '자') + ' · ' + formatCount(rows.reduce((s, r) => s + r.n, 0)) + '장 분석';
    showOutcomes(rows);
    groups = seriConfusions(rows, blocks);
    $('errorParts').replaceChildren(
      ...groups.map(group => {
        const tr = document.createElement('tr');
        cell(tr, group.name, 'row');
        for (const k of ['a', 'b', 'same', 'partSame']) cell(tr, formatCount(group[k]));
        return tr;
      }),
    );
    matrix();
  }
  function rankedPairs(group, metric) {
    return Array.from(group.pairs.values())
      .filter(r => r[metric])
      .sort((a, b) => b[metric] - a[metric]);
  }
  function matrix() {
    const metric = metricSelect.value;
    const group = groups[Number(part.value)];
    const pairs = rankedPairs(group, metric);
    $('matrixFiltered').disabled = !pairs.length;
    const table = $('errorMatrix');
    table.replaceChildren();
    $('errorPairs').textContent = pairs
      .slice(0, 5)
      .map(r => r.left + ' → ' + r.right + ' ' + formatCount(r[metric]) + '장')
      .join('　');
    $('matrixNote').textContent = pairs.length
      ? '행은 정답, 열은 판정입니다. 빈도가 높은 오답 쌍부터 각 축에 최대 5개씩 표시합니다. · 는 받침 없음입니다.'
      : '이 조건의 오답이 없습니다.';
    if (!pairs.length) return;
    const axis = key => Array.from(new Set(pairs.map(r => r[key]))).slice(0, 5);
    const cols = axis('right'),
      head = table.insertRow();
    cell(head, '정답', 'col');
    for (const c of cols) cell(head, c, 'col');
    for (const truth of axis('left')) {
      const tr = table.insertRow();
      cell(tr, truth, 'row');
      for (const c of cols) {
        const n = group.pairs.get(truth + c)?.[metric] || 0;
        const td = cell(tr, truth === c ? '—' : formatCount(n));
        td.style.setProperty('--shade', n ? 0.1 + (0.38 * n) / pairs[0][metric] : 0);
      }
    }
  }
  $('matrixFiltered').onclick = () => {
    const group = groups[Number(part.value)];
    const rows = ['model,epoch,letter,sort,metric,unit,truth,prediction,count' + (pinned ? ',anchor' : '')];
    const scope = [blockModelId, at + 1, term(), order.value, metricSelect.value, group.name];
    for (const r of rankedPairs(group, metricSelect.value)) {
      rows.push(
        [...scope, r.left, r.right, r[metricSelect.value], ...(pinned ? [anchor + 1] : [])].join(','),
      );
    }
    download(
      new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'seri95-errors-' +
        (at + 1) +
        '-' +
        (term() || order.value) +
        '-' +
        metricSelect.value +
        '-' +
        group.name +
        '.csv',
    );
  };
  $('rankSave').onclick = () => {
    const selected = letters.filter(
      r => (pinned ? pinned.has(r.truth) : matchesRank(r, order.value)) && (!term() || r.truth === term()),
    );
    selected.sort((a, b) => sortKey(a) - sortKey(b));
    const rows = [
      'model,epoch,sort,anchor,truth,samples,correct_A,correct_B,correct_ensemble,margin_pp,same_wrong',
    ];
    for (const r of selected)
      rows.push(
        [
          blockModelId,
          at + 1,
          order.value,
          anchor === null ? '' : anchor + 1,
          r.truth,
          r.n,
          r.a,
          r.b,
          r.ensemble,
          ((100 * ensembleMargin(r)) / r.n).toFixed(2),
          r.same,
        ].join(','),
      );
    download(
      new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'seri95-rank-' + (at + 1) + '.csv',
    );
  };
  $('matrixSave').onclick = () => {
    const rows = ['model,epoch,truth,prediction,A,B,both'];
    for (const item of letters)
      for (const r of item.pairs)
        rows.push([blockModelId, at + 1, item.truth, r.guess, r.a, r.b, r.same].join(','));
    download(
      new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'seri95-' + (at + 1) + '.csv',
    );
  };
  metricSelect.onchange = part.onchange = () => {
    matrix();
    sync();
  };
  function applyFilter() {
    page = listPage;
    filter();
  }
  search.oninput = applyFilter;
  order.onchange = () => {
    pinned = anchor = null;
    listPage = 0;
    applyFilter();
  };
  $('rankGo').onsubmit = event => {
    event.preventDefault();
    if (!$('rankJump').checkValidity()) return;
    page = $('rankJump').valueAsNumber - 1;
    filter();
  };
  $('errorUnfilter').onclick = () => {
    order.value = 'low';
    pinned = anchor = null;
    applyFilter();
  };
  $('errorReset').onclick = () => {
    search.value = '';
    applyFilter();
  };
  $('rankBack').onclick = () => {
    page--;
    filter();
  };
  $('rankNext').onclick = () => {
    page++;
    filter();
  };
  details.ontoggle = () => {
    if (details.open) {
      sync();
      refresh();
    } else if (
      $('analysis').open &&
      !details.closest('[hidden]') &&
      new URLSearchParams(location.search).get('study') === 'errors'
    ) {
      syncErrorAddress(studyAddress('corpus', at).href);
    }
  };
  $('errorRetry').onclick = refresh;
  return {
    restore,
    sync,
    render(epoch) {
      if (epoch === at) return;
      at = epoch;
      page = listPage;
      refresh();
    },
  };
}

// 36회차의 동일한 검증 표본끼리만 비교한다.
function letterChanges(rows, base, metric) {
  return rows.map(row => {
    const [letter, n] = row,
      before = row[base + metric],
      now = row[8 + metric];
    return { letter, n, before, now, delta: now - before, points: ((now - before) * 100) / n };
  });
}
function setupLetterChanges(sync) {
  const section = $('letterChanges'),
    search = $('changeSearch'),
    filter = $('changeFilter');
  const base = $('changeBase'),
    model = $('changeModel');
  const size = 8;
  let start = 0,
    visible = [];
  const signed = n => (n > 0 ? '+' : '') + n;
  const term = () => search.value.trim().normalize('NFC');
  const invalid = () => !!term() && !/^[가-힣]$/.test(term());
  function update(page = 1) {
    const rows = letterChanges(letterResults.rows, Number(base.value), Number(model.value));
    const down = rows.filter(r => r.delta < 0).length,
      up = rows.filter(r => r.delta > 0).length;
    $('changeSummary').textContent =
      '증가 ' + up + '자 · 동일 ' + (rows.length - up - down) + '자 · 감소 ' + down + '자';
    const letter = term();
    search.setAttribute('aria-invalid', String(invalid()));
    visible = rows.filter(r => {
      if (letter && letter !== r.letter) return false;
      return filter.value === 'all' || filter.value === (r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : 'same');
    });
    const direction = filter.value === 'up' ? -1 : 1;
    visible.sort((a, b) => direction * (a.delta - b.delta || a.points - b.points));
    const last = Math.max(1, Math.ceil(visible.length / size));
    start = Number.isSafeInteger(page) && page > 0 ? (Math.min(last, page) - 1) * size : 0;
    render();
  }
  function render() {
    const end = Math.min(visible.length, start + size);
    $('changeCount').textContent = visible.length
      ? visible.length + '자 중 ' + (start + 1) + '~' + end + '번째 · 정답 수 / 검증 장수'
      : invalid()
        ? '완성형 한 글자를 입력하세요.'
        : '이 조건에 맞는 글자가 없습니다.';
    $('changeRows').replaceChildren(
      ...visible.slice(start, end).map(r => {
        const tr = document.createElement('tr');
        const th = document.createElement('th');
        th.scope = 'row';
        th.textContent = r.letter;
        tr.append(th);
        for (const count of [r.before, r.now]) {
          const td = tr.insertCell();
          const small = document.createElement('small');
          small.textContent = count + ' / ' + r.n;
          td.append(((count * 100) / r.n).toFixed(2) + '%', small);
        }
        tr.insertCell().textContent = signed(r.delta) + '장';
        const diff = tr.insertCell();
        diff.dataset.sign = Math.sign(r.delta);
        diff.textContent = (r.delta > 0 ? '+' : '') + r.points.toFixed(2);
        return tr;
      }),
    );
    $('changeBack').disabled = !start;
    $('changeNext').disabled = end === visible.length;
    $('changeSave').disabled = !visible.length;
  }
  section.ontoggle = () => {
    if (section.open) update(start / size + 1);
    sync();
  };
  base.onchange =
    model.onchange =
    filter.onchange =
    search.oninput =
      () => {
        update();
        sync();
      };
  $('changeBack').onclick = () => {
    start -= size;
    render();
    sync();
  };
  $('changeNext').onclick = () => {
    start += size;
    render();
    sync();
  };
  $('changeSave').onclick = () => {
    const method = ['A', 'B', 'ensemble'][Number(model.value)],
      reference = base.value === '2' ? 'previous' : 'control';
    const rows = [
      'model,epoch,method,baseline,letter,samples,baseline_correct,current_correct,change,change_pp',
    ];
    for (const r of visible)
      rows.push(
        [
          blockModelId,
          36,
          method,
          reference,
          r.letter,
          r.n,
          r.before,
          r.now,
          r.delta,
          r.points.toFixed(2),
        ].join(','),
      );
    download(
      new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      'seri95-change-' + reference + '-' + method + '.csv',
    );
  };
  const controls = { baseline: base, method: model, change: filter };
  return {
    invalid: () => section.open && invalid(),
    write(q) {
      if (!section.open) return;
      if (start) q.set('changePage', start / size + 1);
      q.set('changes', '1');
      for (const [key, control] of Object.entries(controls))
        if (control.selectedIndex > 0) q.set(key, control.value);
      if (/^[가-힣]$/.test(term())) q.set('target', term());
    },
    restore(q) {
      section.open = q.get('changes') === '1';
      if (!section.open) return;
      for (const [key, control] of Object.entries(controls)) {
        control.value = q.get(key) ?? '';
        if (control.selectedIndex < 0) control.selectedIndex = 0;
      }
      const term = (q.get('target') || '').normalize('NFC');
      search.value = /^[가-힣]$/.test(term) ? term : '';
      update(Number(q.get('changePage')));
    },
  };
}
