// 집계는 공개한 체크포인트로 미리 계산한다. 개별 판정에만 추가 가중치가 필요하다.
function createCorpusComparison(jump, inputChanged, address) {
  const names = { block: '합성', real: '실제', mixed: '혼합' };
  const keys = Object.keys(names);
  const alternatives = keys.filter(k => k !== defaultCorpus);
  const colors = ['#b7bef9', '#ffba72', '#62f6dd'];
  const weights = new Map();
  // 이전 필체 파일용 가중치도 이 캐시에 들어오므로 비교에 쓰는 키를 확인한다.
  const readyForComparison = () => alternatives.every(key => weights.has(key));
  const errors = createSeriAnalysis(address);
  let at = 35,
    source,
    original,
    transformed,
    active;
  const group = () => $('seriGroup').value;
  const count = () => corpusResults.counts[group()];
  const sample = (key, j = at) => corpusResults[key].rounds[j][group()];
  const rate = n => ((100 * n) / count()).toFixed(2) + '%';

  function tableRow(key, cells) {
    const row = document.createElement('tr');
    const title = document.createElement('th');
    title.scope = 'row';
    title.textContent = names[key];
    row.style.setProperty('--series', colors[keys.indexOf(key)]);
    row.append(title);
    for (const [value, detail] of cells) {
      const cell = document.createElement('td');
      const small = document.createElement('small');
      small.textContent = detail;
      cell.append(value, small);
      row.append(cell);
    }
    return row;
  }

  function summary() {
    const n = count(),
      baseline = sample('block');
    const scope = $('seriGroup').selectedOptions[0].textContent;
    $('seriScope').textContent = scope + ' · ' + formatCount(n) + '장 · ' + (at + 1) + '회차';
    $('seriRows').replaceChildren(
      ...keys.map(key => {
        const answers = sample(key);
        return tableRow(
          key,
          [0, 1, 3].map(i => [rate(answers[i]), formatCount(answers[i]) + ' / ' + formatCount(n)]),
        );
      }),
    );
    const delta = n => (n > 0 ? '+' : '') + ((100 * n) / count()).toFixed(2) + '%p';
    $('seriNote').textContent = ['real', 'mixed']
      .map(key => {
        const row = sample(key);
        return (
          names[key] +
          ' − 합성　A ' +
          delta(row[0] - baseline[0]) +
          ' · B ' +
          delta(row[1] - baseline[1]) +
          ' · 앙상블 ' +
          delta(row[3] - baseline[3])
        );
      })
      .join('\n');
    plot();
  }

  function plot() {
    const metric = Number($('corpusMetric').value);
    const canvas = $('corpusChart'),
      ctx = canvas.getContext('2d');
    const x = j => 94 + j * 26,
      y = v => 245 - (210 * v) / count();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '25px sans-serif';
    ctx.textAlign = 'right';
    for (const tick of [0, 50, 100]) {
      const top = y((count() * tick) / 100);
      ctx.fillStyle = '#334252';
      ctx.fillRect(x(0), top, 910, 2);
      ctx.fillStyle = '#c1ccdb';
      ctx.fillText(tick + '%', 78, top + 8);
    }
    ctx.textAlign = 'center';
    for (const j of [0, 11, 23, 35]) ctx.fillText(j + 1, x(j), 284);
    ctx.fillRect(x(at) - 1, 22, 2, 234);
    $('corpusKey').replaceChildren(
      ...keys.map((key, i) => {
        ctx.strokeStyle = ctx.fillStyle = colors[i];
        ctx.lineWidth = 5;
        ctx.setLineDash([[], [14, 8], [5, 5]][i]);
        ctx.beginPath();
        for (let j = 0; j < 36; j++) ctx.lineTo(x(j), y(sample(key, j)[metric]));
        ctx.stroke();
        const v = sample(key)[metric];
        ctx.beginPath();
        ctx.arc(x(at), y(v), 11 - 2 * i, 0, 2 * Math.PI);
        ctx.fill();
        const item = document.createElement('span');
        item.textContent = names[key] + ' ' + rate(v);
        item.style.color = colors[i];
        return item;
      }),
    );
  }
  $('corpusChart').onclick = e => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) * 1040) / box.width;
    jump(Math.max(0, Math.min(35, Math.round((x - 94) / 26))));
  };
  $('corpusMetric').onchange = () => {
    plot();
    errors.sync();
  };
  $('seriGroup').onchange = () => {
    summary();
    errors.sync();
  };
  $('corpusCSV').onclick = () => {
    const rows = ['validation,epoch,training,samples,correct_A,correct_B,disagree,correct_ensemble'];
    for (const [set, n] of Object.entries(corpusResults.counts)) {
      for (let i = 0; i < 36; i++)
        for (const key of keys) {
          rows.push([set, i + 1, key, n, ...corpusResults[key].rounds[i][set]].join(','));
        }
    }
    download(new Blob([rows.join('\r\n')], { type: 'text/csv' }), 'corpus-36.csv');
  };

  function showAnswers() {
    const ready = readyForComparison();
    $('corpusLoad').hidden = !source || ready;
    $('corpusTable').hidden = !source || !ready;
    $('corpusAnswers').replaceChildren();
    if (!source || !ready) return;
    for (const key of keys) {
      // 36회 전체를 메모리에 풀어 두지 않고 지금 비교할 한 쌍만 복원한다.
      const [result] =
        key === defaultCorpus
          ? blockAtlas.classify(source, null, at)
          : createBlockAtlas(blocks, [weights.get(key)[at]]).classify(source, null, 0);
      $('corpusAnswers').append(
        tableRow(
          key,
          [result.a, result.b, ensembleAnswer(result)].map(p => [p.label, scoreText(p.score)]),
        ),
      );
    }
    $('corpusProgress').textContent = at + 1 + '회차 · 위 슬라이더로 회차를 바꿀 수 있어요.';
  }

  function describeDownload() {
    const bytes = alternatives
      .filter(k => !weights.has(k))
      .reduce((n, k) => n + Number($(k + 'Weights').dataset.bytes || 0), 0);
    $('corpusProgress').textContent =
      source && bytes ? '추가 모델 ' + (bytes / 1000000).toFixed(1) + ' MB를 한 번 내려받습니다.' : '';
  }

  async function getWeights(key, signal, progress) {
    if (!weights.has(key)) {
      const pair = await loadCheckpoints(signal, progress, $(key + 'Weights'));
      signal.throwIfAborted();
      weights.set(key, pair);
    }
    return weights.get(key);
  }

  $('corpusLoad').onclick = async () => {
    if (active) {
      active.abort();
      return;
    }
    const controller = (active = new AbortController());
    const signal = controller.signal;
    let timeout;
    $('corpusLoad').textContent = '불러오기 취소';
    try {
      for (const key of alternatives) {
        if (weights.has(key)) continue;
        const progress = (n, total) => {
          if (active === controller)
            $('corpusProgress').textContent =
              names[key] + ' 모델 불러오는 중' + (total ? ' · ' + Math.round((100 * n) / total) + '%' : '');
        };
        progress(0, 0);
        timeout = setTimeout(() => controller.abort('timeout'), 120000);
        await getWeights(key, signal, progress);
        clearTimeout(timeout);
      }
      showAnswers();
    } catch {
      if (active === controller)
        $('corpusProgress').textContent =
          signal.aborted && signal.reason !== 'timeout'
            ? '다운로드를 취소했습니다.'
            : '모델을 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.';
    } finally {
      clearTimeout(timeout);
      if (active === controller) {
        active = null;
        $('corpusLoad').textContent = '이 글씨로 비교';
      }
    }
  };
  const selectedImage = () => (transformed && $('corpusInput').value === 'changed' ? transformed : original);
  function selectImage() {
    source = selectedImage();
    $('corpusImage').replaceChildren(...(source ? [lessonPreview(source)] : []));
    showAnswers();
  }
  $('corpusInput').onchange = () => {
    inputChanged();
    selectImage();
    errors.sync();
  };
  $('corpusDraw').onclick = () => {
    $('analysis').close();
    chooseView('write');
  };
  return {
    errors,
    async legacyAtlas(key, signal, progress) {
      active?.abort();
      const checkpoints = await getWeights(key, signal, progress);
      signal.throwIfAborted();
      return createBlockAtlas(blocks, checkpoints);
    },
    render(epoch, image, name, variant) {
      at = epoch;
      errors.render(at);
      summary();
      $('corpusName').textContent = image ? name : '한 글자를 써 보세요';
      if (original !== image || transformed !== variant || source !== selectedImage()) {
        original = image;
        transformed = variant;
        $('corpusVariant').hidden = !variant;
        selectImage();
      } else showAnswers();
      if (!active && !readyForComparison()) describeDownload();
    },
    close() {
      active?.abort();
      active = null;
      source = original = transformed = null;
      $('corpusVariant').hidden = true;
      $('corpusLoad').textContent = '이 글씨로 비교';
      $('corpusProgress').textContent = '';
      $('corpusImage').replaceChildren();
      $('corpusAnswers').replaceChildren();
    },
  };
}
