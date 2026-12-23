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

function seriConfusions(letters, blocks) {
  const groups = ['글자', '초성', '중성', '받침'].map(name => ({
    name,
    a: 0,
    b: 0,
    same: 0,
    pairs: new Map(),
  }));
  function parts(c) {
    return [c, ...blocks.parts(blocks.index(c))];
  }
  for (const { truth, pairs } of letters) {
    const correct = parts(truth);
    for (const row of pairs) {
      if (row.guess === truth) continue;
      const predicted = parts(row.guess);
      groups.forEach((group, i) => {
        const left = correct[i],
          right = predicted[i];
        if (left === right) return;
        const key = left + right;
        if (!group.pairs.has(key)) group.pairs.set(key, { left, right, a: 0, b: 0, same: 0 });
        const entry = group.pairs.get(key);
        for (const k of ['a', 'b', 'same']) {
          entry[k] += row[k];
          group[k] += row[k];
        }
      });
    }
  }
  return groups;
}

function createSeriAnalysis() {
  const details = $('realErrors'),
    search = $('errorSearch'),
    order = $('errorSort');
  const pageSize = 8;
  let request,
    at,
    loaded,
    loading,
    letters,
    groups,
    page = 0;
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
        if (ok && data?.sha256 === corpusResults.mixed.sha256 && data.rounds?.length === 36) resolve(data);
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
        const packed = Uint8Array.from(atob(data.rounds[epoch]), c => c.charCodeAt(0));
        const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
        const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        if (at !== epoch) return;
        letters = seriLetters(bytes, blocks.labels);
        loaded = epoch;
      }
      const weak = letters.filter(isWeak).length;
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

  const isWeak = r => Math.max(r.a, r.b) / r.n < 0.6;
  function sortKey(r) {
    switch (order.value) {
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
    const text = search.value.trim().normalize('NFC');
    const ranked = letters.filter(r => order.value !== 'weak' || isWeak(r));
    ranked.sort((a, b) => sortKey(a) - sortKey(b));
    const rows = text ? ranked.filter(r => r.truth === text) : ranked;
    const pages = Math.ceil(rows.length / pageSize);
    page = Math.max(0, Math.min(pages - 1, page));
    $('rankScope').textContent = rows.length
      ? text
        ? ranked.length + '자 중 ' + (ranked.indexOf(rows[0]) + 1) + '번째'
        : rows.length + '자 · 글자를 누르면 해당 글씨의 오답만 봅니다.'
      : '이 조건에 맞는 검증 글자가 없습니다.';
    $('rankRows').replaceChildren(
      ...rows.slice(page * pageSize, (page + 1) * pageSize).map((r, i) => {
        const tr = document.createElement('tr');
        const button = document.createElement('button');
        button.textContent = r.truth;
        button.onclick = () => {
          search.value = r.truth;
          filter();
        };
        const title = cell(tr, button, 'row');
        if (!text) {
          const position = document.createElement('small');
          position.textContent = page * pageSize + i + 1 + '위';
          title.append(position);
        }
        for (const k of ['a', 'b']) {
          const detail = document.createElement('small');
          detail.textContent = r[k] + ' / ' + r.n;
          cell(tr, ((100 * r[k]) / r.n).toFixed(2) + '%').append(detail);
        }
        cell(tr, r.same + '장');
        return tr;
      }),
    );
    $('rankNav').hidden = pages < 2;
    $('rankBack').disabled = page === 0;
    $('rankNext').disabled = page + 1 >= pages;
    $('rankPage').textContent = page + 1 + ' / ' + pages;
    $('errorDetail').hidden = !rows.length;
    if (!rows.length) return;
    $('errorTitle').textContent =
      (text || rows.length + '자') + ' · ' + formatCount(rows.reduce((s, r) => s + r.n, 0)) + '장 분석';
    groups = seriConfusions(rows, blocks);
    $('errorParts').replaceChildren(
      ...groups.map(group => {
        const tr = document.createElement('tr');
        cell(tr, group.name, 'row');
        for (const k of ['a', 'b', 'same']) cell(tr, formatCount(group[k]));
        return tr;
      }),
    );
    matrix();
  }
  function matrix() {
    const metric = $('matrixMetric').value;
    const group = groups[Number($('matrixPart').value)];
    const pairs = Array.from(group.pairs.values())
      .filter(r => r[metric])
      .sort((a, b) => b[metric] - a[metric]);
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
  $('matrixMetric').onchange = $('matrixPart').onchange = matrix;
  search.oninput = order.onchange = () => {
    page = 0;
    filter();
  };
  $('errorReset').onclick = () => {
    search.value = '';
    order.value = 'low';
    page = 0;
    filter();
  };
  $('rankBack').onclick = () => {
    page--;
    filter();
  };
  $('rankNext').onclick = () => {
    page++;
    filter();
  };
  details.ontoggle = $('errorRetry').onclick = refresh;
  return {
    render(epoch) {
      if (epoch === at) return;
      at = epoch;
      page = 0;
      refresh();
    },
  };
}
