const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { buildSite } = require('../../scripts/build.cjs');
const { build } = require('../../scripts/community.cjs');

// 닫기 이벤트가 history.back()으로 원래 화면을 복원한 뒤에만 다음 주소로 이동한다.
async function closeAnalysis(page) {
  await page.click('#analysis .dismiss');
  await page.locator('#analysis').waitFor({ state: 'hidden' });
  await page.waitForURL(u => !u.searchParams.has('study') && !u.searchParams.has('compare'));
  await page.locator('main:not([inert])').waitFor();
}

async function stroke(page, from, to) {
  const pad = page.locator('#ink');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  const move = ([x, y]) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 4 });
  await move(from);
  await page.mouse.down();
  await move(to);
  await page.mouse.up();
}

// 각 회차가 끝날 때마다 대기 시간을 새로 잰다. 이미 저장된 학습 결과는 바로 통과한다.
async function waitForTraining(page, selector) {
  let last = -1;
  for (;;) {
    const state = await page.waitForFunction(
      ({ selector, last }) => {
        const ready = document.querySelector(selector);
        if (ready?.getClientRects().length && document.getElementById('loading').hidden) return 'ready';
        const progress = document.getElementById('trainingProgress');
        if (progress.getClientRects().length && progress.value !== last) return String(progress.value);
        return false;
      },
      { selector, last },
      { timeout: 130000 },
    );
    const value = await state.jsonValue();
    await state.dispose();
    if (value === 'ready') return;
    last = Number(value);
  }
}

async function checkSuggestions(page, origin) {
  await page.goto(origin + '/?epoch=36#write-block');
  const choices = page.locator('#answerChoices button');
  await page.locator('#ink').waitFor();
  assert.ok(await page.isHidden('#suggestions'));
  await stroke(page, [0.35, 0.2], [0.35, 0.68]);
  assert.match(await page.textContent('#answerHint'), /정답을 확인/);
  const labels = await choices.allTextContents();
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.length >= 2 && labels.length <= 7);
  for (const label of await page.locator('#models em, #models .runners i').allTextContents())
    assert.ok(labels.includes(label));
  await choices.nth(1).click();
  assert.equal(await page.inputValue('#truth'), labels[1]);
  assert.equal(await choices.nth(1).getAttribute('aria-pressed'), 'true');
  assert.match(await page.textContent('#manageLessons'), /0개/);
  await page.fill('#truth', '힣');
  assert.equal(await page.locator('#answerChoices [aria-pressed=true]').count(), 0);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const file of ['focus', 'focus-weights'])
    await page.route('**/' + file + '.js*', route => route.abort(), { times: 1 });
  await page.click('#openFocus');
  for (let failure = 0; failure < 2; failure++) {
    await page.locator('#retryFocus').waitFor();
    assert.match(await page.textContent('#focusStatus'), /불러오지 못했습니다/);
    assert.ok(await page.isHidden('#focusContent'));
    await page.click('#retryFocus');
  }
  await page.locator('#focusContent').waitFor();
  assert.match(await page.textContent('#focusInput'), /앙상블.*→/);
  assert.equal(await page.locator('#focusRows tr').count(), 8);
  assert.match(await page.textContent('#focusSummary'), /49장.*30 → 32/);
  await page.selectOption('#focusSet', 'seri95');
  assert.match(await page.textContent('#focusSummary'), /496장.*286 → 313/);
  assert.match(await page.textContent('#focusPair'), /‘될’ 100장.*69 → 69/);
  assert.ok(await page.locator('#focusDialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#focusDialog .dismiss');
  assert.equal(await page.inputValue('#truth'), '힣');
  await choices.first().click();
  await page.click('#teachNow');
  await page.locator('#lessonResult').waitFor();
  assert.ok(
    await page.locator('#coach').evaluate(el => {
      const top = el.getBoundingClientRect().top;
      return (
        el.querySelector('.row').getBoundingClientRect().top >= top &&
        el.querySelector('#lessonResult').getBoundingClientRect().top < top + el.clientHeight
      );
    }),
  );
  const visibleInCoach = id =>
    page.locator('#coach').evaluate((el, id) => {
      const panel = el.getBoundingClientRect();
      const row = document.getElementById(id).getBoundingClientRect();
      return row.height > 0 && row.top >= panel.top && row.bottom <= panel.bottom;
    }, id);
  const correction = await choices.last().textContent();
  await choices.last().click();
  assert.equal(await page.inputValue('#truth'), correction);
  assert.ok(await visibleInCoach('truth'));
  assert.ok(await page.isHidden('#lessonResult'));
  await page.click('#teachNow');
  await page.locator('#lessonMessage').filter({ hasText: '정답 수정 완료' }).waitFor();
  assert.ok(await visibleInCoach('truth'));
  assert.ok(await visibleInCoach('lessonMessage'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.click('#play');
  await choices.first().focus();
  assert.equal(await page.getAttribute('#play', 'aria-label'), '학습 회차 재생');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#truth'), await choices.first().textContent());
  await page.click('#play');
  await choices.first().hover();
  await page.mouse.down();
  const down = await choices.first().textContent();
  assert.equal(await page.getAttribute('#play', 'aria-label'), '학습 회차 재생');
  await page.mouse.up();
  assert.equal(await page.inputValue('#truth'), down);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.click('#erase');
  assert.ok(await page.isHidden('#suggestions'));
  for (const path of ['?epoch=36#draw', '?view=draw&epoch=36#binary']) {
    await page.goto(origin + '/' + path);
    await waitForTraining(page, '#ink');
    await stroke(page, [0.35, 0.2], [0.35, 0.68]);
    assert.ok(await page.isHidden('#openFocus'));
    if (path.endsWith('binary')) assert.deepEqual((await choices.allTextContents()).sort(), ['ㅁ', 'ㅇ']);
    await choices.first().click();
    assert.equal(await page.inputValue('#truth'), await choices.first().textContent());
  }
}

async function checkDrawing(page) {
  const truth = page.locator('#truth');
  await page.locator('#ink').click();
  await page.locator('#shortStroke').waitFor();
  assert.ok(await truth.isDisabled());
  assert.ok(await page.isHidden('#suggestions'));
  await page.click('#erase');
  await stroke(page, [0.25, 0.25], [0.52, 0.25]);
  await page.locator('#shortStroke').waitFor({ state: 'hidden' });
  await truth.fill('기');
  await stroke(page, [0.52, 0.25], [0.52, 0.65]);
  await page.click('#undo');
  assert.equal(await truth.inputValue(), '기');
  await page.click('#pick');
  await page.locator('#blockChoices').getByRole('button', { name: '한', exact: true }).click();
  assert.ok(await truth.isDisabled());
  await stroke(page, [0.65, 0.25], [0.65, 0.72]);
  assert.equal(await truth.inputValue(), '');
  await truth.fill('이');
  await page.click('#restoreDraft');
  assert.equal(await truth.inputValue(), '기');
  await page.click('#restoreDraft');
  assert.equal(await truth.inputValue(), '이');
  await page.click('#export');
  const [drawing] = await Promise.all([page.waitForEvent('download'), page.click('#png')]);
  const bytes = fs.readFileSync(await drawing.path());
  assert.equal(bytes.readUInt32BE(16), 1120);
  assert.ok(bytes.readUInt32BE(20) > 620);
  await page.click('#traceOpen');
  await page.locator('#trace[aria-pressed="true"]').waitFor();
  await page.locator('#space').waitFor();
  await page.click('#export');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#png')]);
  assert.match(file.suggestedFilename(), /^parallax-block-handwriting-3d-36-\d{8}T\d{9}Z\.png$/);
  assert.equal(await file.failure(), null);
  await page.click('#write');
  assert.equal(await truth.inputValue(), '이');
}

async function checkEvaluation(page) {
  await page.click('#openAnalysis');
  const heat = new URL(page.url()).searchParams;
  assert.equal(heat.get('study'), 'heat');
  assert.deepEqual([...heat.keys()].sort(), ['epoch', 'study', 'view']);
  await page.click('[data-panel="effects"]');
  await page.fill('#testLabel', '이');
  await page.click('#addTest button');
  await page.locator('#testResults tr:first-child td:nth-of-type(3) small').waitFor();
  assert.doesNotMatch(await page.textContent('#testResults'), /NaN/);
  await page.getByRole('button', { name: '이 평가용 공개 제출' }).click();
  assert.ok(await page.isDisabled('#publicDraft'));
  await page.click('#publicTest .dismiss');
  const edit = page.getByRole('button', { name: '이 평가 정답 수정' });
  await edit.waitFor();
  assert.ok(await edit.isEnabled());
  await edit.click();
  await page.fill('#editLabel', '기');
  await page.click('#editTestForm button[type=submit]');
  const remove = page.getByRole('button', { name: '기 평가 기록 삭제' });
  await remove.waitFor();
  assert.ok(await remove.isEnabled());
  await remove.click();
  await page.locator('#testList > div').waitFor({ state: 'detached' });
  assert.match(await page.textContent('#testCount'), /0개/);
  await closeAnalysis(page);
  await page.click('#erase');
  assert.equal(await page.inputValue('#truth'), '');
}

async function checkHiddenReport(page, origin) {
  await page.goto(origin + '/?epoch=36#write-block');
  await page.locator('#ink').waitFor();
  await stroke(page, [0.35, 0.2], [0.35, 0.68]);
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    for (const [view, answer] of [
      ['map', '기'],
      ['vol', ''],
    ]) {
      await page.fill('#truth', '이');
      await page.click('#teachNow');
      await page.locator('#lessonResult').waitFor();
      if (view === 'vol') await page.click('#traceOpen');
      await page.click('#' + view);
      await page.locator('#' + view + '[aria-pressed=true]').waitFor();
      await other.click('#manageLessons');
      if (answer) {
        await other.getByRole('button', { name: '이 학습 정답 수정' }).click();
        await other.fill('#editLabel', answer);
        await other.click('#editTestForm button[type=submit]');
      } else {
        await other.getByRole('button', { name: '내 학습 기록에서 ‘이’ 삭제' }).click();
      }
      await other.click('#lessons .dismiss');
      await page.click('#write');
      await page.waitForFunction(value => document.getElementById('truth').value === value, answer);
      assert.ok(await page.isHidden('#lessonMessage'));
      assert.ok(await page.isHidden('#lessonResult'));
      assert.match(await page.textContent('#manageLessons'), answer ? /1개/ : /0개/);
    }
  } finally {
    await other.close();
  }
}

async function checkCorrection(page) {
  await stroke(page, [0.35, 0.2], [0.35, 0.68]);
  await page.fill('#truth', '이');
  await page.click('#teachNow');
  await page
    .locator('#lessonEnsemble')
    .filter({ hasText: /% → .+%/ })
    .waitFor();
  await page.click('#manageLessons');
  await page.getByRole('button', { name: '이 학습 정답 수정' }).click();
  await page.fill('#editLabel', '기');
  await page.click('#editTestForm button[type=submit]');
  await page.click('#lessons .dismiss');
  assert.equal(await page.inputValue('#truth'), '기');
  await stroke(page, [0.35, 0.2], [0.7, 0.2]);
  await page.click('#undo');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.click('#manageLessons');
  await other.getByRole('button', { name: '기 학습 정답 수정' }).click();
  await other.fill('#editLabel', '가');
  await other.click('#editTestForm button[type=submit]');
  await page.waitForFunction(() => document.getElementById('truth').value === '가');
  await page.click('#twoLetters');
  await page.locator('#twoLetters[aria-pressed=true]').waitFor();
  await stroke(page, [0.35, 0.2], [0.7, 0.2]);
  await other.getByRole('button', { name: '가 학습 정답 수정' }).click();
  await other.fill('#editLabel', '나');
  await other.click('#editTestForm button[type=submit]');
  await other.getByRole('button', { name: '나 학습 정답 수정' }).waitFor();
  await other.close();
  await page.click('#syllables');
  await page.locator('#syllables[aria-pressed=true]').waitFor();
  assert.equal(await page.inputValue('#truth'), '가');
  await page.click('#openDrafts');
  await page.click('#newDraft');
}

async function checkMobile(page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await stroke(page, [0.22, 0.27], [0.72, 0.27]);
  assert.match(await page.textContent('#quickEnsemble'), /합산 .+%/);
  assert.ok(await page.locator('#mobileGuess').evaluate(el => el.scrollWidth <= innerWidth));
  await page.click('#pick');
  await page.locator('#blockChoices').getByRole('button', { name: '한', exact: true }).click();
  const geometry = () =>
    page.locator('#ink').evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.left + scrollX, r.top + scrollY, r.width, r.height];
    });
  const before = await geometry();
  await stroke(page, [0.67, 0.22], [0.67, 0.7]);
  await page.locator('#restoreDraft').waitFor();
  assert.deepEqual(await geometry(), before);
  await page.fill('#truth', '나');
  await page.click('#openDrafts');
  assert.ok((await page.locator('#draftList canvas').count()) >= 3);
  await page.locator('#draftList button').filter({ hasText: '가' }).click();
  assert.equal(await page.inputValue('#truth'), '가');
  await page.click('#openDrafts');
  await page.locator('#draftList button').filter({ hasText: '나' }).click();
  assert.equal(await page.inputValue('#truth'), '나');
  for (const button of await page.locator('.penTools button').all()) {
    const rect = await button.boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 320);
    assert.ok(
      await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
    );
  }
  await page.click('#map');
  await page.click('#mapIn');
  await page.click('#touchMode');
  await page.locator('#touchMode[aria-pressed=true]').waitFor();
  await page.click('#vol');
  await page.click('#map');
  assert.equal(await page.textContent('#mapReset'), '150%');
  assert.equal(await page.getAttribute('#touchMode', 'aria-pressed'), 'false');
}

async function checkLoading(page, origin) {
  const weights = '**/mixed-weights.js*';
  await page.route(weights, () => {});
  await page.goto(origin + '/#syllables');
  await page.locator('#skipBlocks').waitFor();
  // 화면이 열려도 캐시나 메인 스레드에서 결과를 가져왔을 수 있다.
  await page.evaluate(() => {
    window.jamoEpochs = [];
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', ({ data }) => {
          if (data?.test?.a && data.test.b) window.jamoEpochs.push(data.e);
        });
      }
    };
  });
  await page.click('#skipBlocks');
  await waitForTraining(page, '#allLetters[aria-pressed=true]');
  assert.deepEqual(
    await page.evaluate(() => window.jamoEpochs),
    Array.from({ length: 36 }, (_, i) => i),
  );
  assert.ok(await page.isHidden('#loading'));
  await page.unroute(weights);
  await page.route(weights, route => route.fulfill({ status: 503 }), { times: 1 });
  await page.click('#syllables');
  await page.click('#retry');
  await page.locator('#syllables[aria-pressed=true]').waitFor();
  assert.equal(await page.locator('#modelProgress').getAttribute('value'), '100');
}

async function checkLocalTraining(page, origin) {
  await page.addInitScript(() => Object.defineProperty(window, 'Worker', { value: undefined }));
  await page.goto(origin + '/?epoch=36#vol', { waitUntil: 'domcontentloaded' });
  // 한 번에 36회차를 모두 계산하면 브라우저가 중간 진행률을 표시할 수 없다.
  await page.waitForFunction(
    () => {
      const match = document.getElementById('loadingMessage')?.textContent.match(/(\d+) \/ 36/);
      return (
        match &&
        Number(match[1]) > 0 &&
        Number(match[1]) < 36 &&
        document.getElementById('trainingProgress').value === Number(match[1]) &&
        document.getElementById('trainingHint').textContent.includes('직접 계산')
      );
    },
    null,
    { timeout: 130000 },
  );
  await waitForTraining(page, '#letterFilter');
  assert.match(await page.textContent('#loadingMessage'), /36 \/ 36$/);
}

async function checkAnalysisHistory(page, origin) {
  await page.goto(origin + '/?epoch=36&id=2265&level=1#syllables');
  await page.click('#map');
  await page.click('#mapIn');
  const map = page.url();
  await page.click('#openAnalysis');
  const analysis = page.url();
  assert.equal(new URL(analysis).searchParams.get('study'), 'mistakes');
  const count = await page.textContent('#mistakeCount');
  await page.goBack();
  await page.locator('#analysis').waitFor({ state: 'hidden' });
  assert.equal(page.url(), map);
  assert.equal(await page.getAttribute('#map', 'aria-pressed'), 'true');
  assert.equal(await page.textContent('#mapReset'), '150%');
  await page.goForward();
  await page.locator('#analysis[open] #mistakeKind').waitFor();
  assert.equal(page.url(), analysis);
  await page.reload();
  await page.locator('#analysis[open] #mistakeKind').waitFor();
  assert.equal(page.url(), analysis);
  assert.equal(await page.textContent('#analysisScope'), 'ㄷ 초성');
  assert.equal(await page.textContent('#mistakeCount'), count);
  await closeAnalysis(page);
  assert.equal(page.url(), map);
  assert.equal(await page.textContent('#mapReset'), '150%');
  await page.goBack();
  await page.locator('#vol[aria-pressed=true]').waitFor();
}

async function checkMistakeLinks(page, origin) {
  for (const [query, filter, kind] of [
    ['epoch=36&id=2265&level=1#syllables', '#initial', '4'],
    ['epoch=36&id=2265&level=2#syllables', '#medial', 'all'],
    ['epoch=35&group=-3#vol', '#letterFilter', 'all'],
  ]) {
    await page.goto(origin + '/?' + query);
    await waitForTraining(page, filter);
    await page.click('#write');
    assert.ok(!new URL(page.url()).searchParams.has('id'));
    await page.click('#openAnalysis');
    assert.equal(new URL(page.url()).searchParams.get('study'), 'effects');
    await page.click('[data-panel=mistakes]');
    await page.selectOption('#mistakeKind', kind);
    // 새 탭에는 원래 탭의 history.state가 없다.
    const copy = await page.context().newPage();
    try {
      await copy.goto(page.url());
      await copy.locator('#analysis[open] #mistakeKind').waitFor({ timeout: 60000 });
      for (const id of ['analysisScope', 'mistakeName', 'mistakeCount']) {
        assert.equal(await copy.textContent('#' + id), await page.textContent('#' + id), query + ' ' + id);
      }
      assert.equal(await copy.inputValue('#mistakeKind'), kind);
      assert.equal(await copy.inputValue(filter), await page.inputValue(filter));
    } finally {
      await copy.close();
    }
  }
}

async function checkCorpus(page, origin) {
  await page.goto(origin + '/?study=corpus&epoch=36&id=0#syllables');
  await page.locator('#seriRows').filter({ hasText: '76.36%' }).waitFor();
  assert.equal(await page.locator('#seriRows tr').count(), 3);
  assert.match(await page.textContent('#seriRows'), /76.15%/);
  await page.selectOption('#seriGroup', 'other');
  assert.match(await page.textContent('#seriScope'), /10,652/);
  await page.selectOption('#corpusMetric', '2');
  await page.locator('#analysisEpoch').press('Home');
  assert.match(await page.textContent('#seriScope'), /1회차/);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#corpusCSV')]);
  const rows = fs
    .readFileSync(await csv.path(), 'utf8')
    .trim()
    .split('\r\n');
  assert.equal(rows.length, 649);
  assert.ok(rows.includes('all,36,real,51783,39542,39432,13593,41696'));
  await page.click('#corpusDraw');
  await stroke(page, [0.25, 0.28], [0.65, 0.62]);
  await page.click('#openAnalysis');
  await page.click('#compareDrawing');
  assert.match(await page.textContent('#corpusName'), /내 손글씨/);
  await page.route('**/real-weights.js*', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.click('#corpusLoad');
  await page.locator('#corpusProgress').filter({ hasText: '다시 시도' }).waitFor();
  await page.click('#corpusLoad');
  await page.locator('#corpusTable').waitFor();
  assert.equal(await page.locator('#corpusAnswers td').count(), 9);
  const before = await page.textContent('#corpusAnswers');
  await page.locator('#analysisEpoch').press('Home');
  assert.notEqual(await page.textContent('#corpusAnswers'), before);
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await closeAnalysis(page);
}

async function checkStudy(page, origin) {
  const fit = async () =>
    assert.ok(
      await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
      '분석창 가로 넘침',
    );
  const panel = id => page.click('[data-study="' + id + '"]');
  await page.goto(origin + '/?compare=가각갈갇갓같&rng=42&epoch=17#syllables');
  await page.locator('#raceStatus').filter({ hasText: '학습 완료' }).waitFor();
  assert.match(await page.textContent('#raceTitle'), /17회차/);
  async function replay(type) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#saveStudy')]);
    assert.equal(file.suggestedFilename(), 'parallax-study-block-' + type + '.json');
    const data = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    assert.equal(data.scores.length, 36);
    if (type === 'race') {
      assert.equal(data.version, 'linear-relu24-v2');
      await page.fill('#raceLetters', '한글');
      assert.ok(await page.isDisabled('#raceLink'));
      assert.ok(await page.isDisabled('#saveStudy'));
      assert.ok(await page.isHidden('#raceOutput'));
      await page.fill('#raceLetters', data.input.letters);
      assert.ok(await page.isEnabled('#saveStudy'));
      await page.fill('#raceSeed', '18');
      assert.match(await page.textContent('#raceStatus'), /다시 학습/);
      assert.ok(await page.isDisabled('#saveStudy'));
      await panel('pair');
      await panel('race');
      assert.equal(new URL(page.url()).searchParams.get('study'), 'race');
      assert.ok(!new URL(page.url()).searchParams.has('compare'));
      await page.reload();
      await page.locator('#raceForm').waitFor();
      assert.equal(await page.inputValue('#raceSeed'), '18');
      assert.equal(await page.inputValue('#raceLetters'), data.input.letters);
      assert.ok(await page.isHidden('#raceOutput'));
      assert.ok(await page.isDisabled('#raceLink'));
      // 학습 완료 메시지를 받기 전에 같은 이벤트에서 탭을 왕복한다.
      const pending = await page.evaluate(() => {
        document.querySelector('#raceForm').requestSubmit();
        document.querySelector('[data-study=pair]').click();
        document.querySelector('[data-study=race]').click();
        const url = location.href;
        document.querySelector('#stopRace').click();
        return url;
      });
      const draft = new URL(pending).searchParams;
      assert.equal(draft.get('study'), 'race');
      assert.equal(draft.get('draft'), data.input.letters);
      assert.equal(draft.get('rng'), '18');
      assert.ok(!draft.has('compare'));
      assert.match(await page.textContent('#raceStatus'), /중단/);
      assert.ok(await page.isHidden('#stopRace'));
      assert.ok(await page.isEnabled('#raceForm button'));
      await page.click('#raceForm button');
      await page.locator('#raceTitle').filter({ hasText: '시드 18' }).waitFor();
    }
    await page.setInputFiles('#studyFile', {
      name: file.suggestedFilename(),
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...data, epoch: type === 'race' ? 23 : data.epoch })),
    });
    await page.locator('#replayNote').filter({ hasText: '36회 결과 일치' }).waitFor();
    if (type === 'race') {
      assert.equal(await page.inputValue('#analysisEpoch'), '23');
      assert.equal(new URL(page.url()).searchParams.get('epoch'), '23');
      assert.equal(new URL(page.url()).searchParams.get('rng'), '18');
      await page.locator('#analysisEpoch').press('Home');
      for (let i = 1; i < 17; i++) await page.locator('#analysisEpoch').press('ArrowRight');
    }
    assert.match(await page.textContent('#replayDelta'), /내 실험/);
    await fit();
    assert.match(await page.textContent('#replayTitle'), /json/);
    if (type === 'race') assert.match(await page.textContent('#replayDelta'), /검증 그림/);
    await page.setInputFiles('#studyFile', {
      name: 'incomplete.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...data, scores: [] })),
    });
    await page.locator('#fileMessage').filter({ hasText: '32KB' }).waitFor();
    assert.ok(await page.isHidden('#replayBox'));
    assert.equal(await page.textContent('#replayNote'), '');
    assert.equal(await page.locator('#replayImages canvas').count(), 0);
  }
  await replay('race');
  assert.match(await page.textContent('#raceTitle'), /시드 18/);
  await page.selectOption('#raceFixed', 'fixed');
  await page.selectOption('#raceRuns', '3');
  await page.click('#raceForm button');
  await page.locator('#raceCards').filter({ hasText: '표준편차' }).waitFor();
  await page.locator('#analysisEpoch').press('End');
  const completed = new URL(page.url()).searchParams;
  assert.equal(completed.get('rng'), '18');
  assert.equal(completed.get('epoch'), '36');
  assert.equal(completed.get('runs'), '3');
  await page.reload();
  await page.locator('#raceCards').filter({ hasText: '표준편차' }).waitFor();
  assert.match(await page.textContent('#raceTitle'), /시드 18.*36회차/);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#saveStudy')]);
  const fixed = JSON.parse(fs.readFileSync(await saved.path(), 'utf8'));
  assert.equal(fixed.version, 'linear-relu24-v3');
  assert.equal(fixed.input.runs, 3);
  await page.setInputFiles('#studyFile', await saved.path());
  await page.locator('#replayNote').filter({ hasText: '36회 결과 일치' }).waitFor();
  assert.match(await page.textContent('#replayDelta'), /검증 정확도/);
  await page.click('#forgetReplay');
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  );
  await page.click('#raceLink');
  const link = new URL(await page.inputValue('#studyURL'));
  assert.equal(link.searchParams.get('fixed'), '1');
  assert.equal(link.searchParams.get('runs'), '3');
  await page.goto(link.href);
  await page.locator('#raceCards').filter({ hasText: '표준편차' }).waitFor();
  assert.equal(await page.inputValue('#raceRuns'), '3');
  await fit();
  await panel('units');
  await page.selectOption('#unitLayer', '1');
  await page.locator('#unitSlider').press('Home');
  assert.match(await page.textContent('#unitNumber'), /뉴런 1번/);
  await page.locator('#analysisEpoch').press('End');
  assert.match(await page.textContent('#unitScores'), /활성값/);
  await fit();
  await panel('field');
  await page.locator('#fieldCount').filter({ hasText: '공개 평가 0장' }).waitFor();
  await fit();
  assert.match(await page.textContent('#seriResults'), /2.50%/);
  await page.route(
    '**/community/index.json',
    route =>
      route.fulfill({
        json: {
          modes: {
            block: {
              model: 'block-v4',
              evaluation: { count: 1, authors: 1, rounds: Array(36).fill(null) },
            },
          },
        },
      }),
    { times: 1 },
  );
  await page.click('#fieldReload');
  await page.locator('#fieldCount').filter({ hasText: '잘못된 값' }).waitFor();
  assert.equal(await page.textContent('#fieldResults'), '');
  await page.click('#fieldReload');
  await page.locator('#fieldCount').filter({ hasText: '공개 평가 0장' }).waitFor();
  await page.selectOption('#seriGroup', 'closed');
  assert.match(await page.textContent('#seriResults'), /35,416/);
  await page.click('#fieldStart');
  for (const id of ['pairTrain', 'pairTest']) {
    const pad = page.locator('#' + id);
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    const move = (x, y) => page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 5 });
    await move(0.15, 0.2);
    await page.mouse.down();
    await move(0.55, 0.2);
    await move(id === 'pairTrain' ? 0.48 : 0.56, 0.8);
    await page.mouse.up();
    await move(0.72, 0.12);
    await page.mouse.down();
    await move(0.72, 0.88);
    await page.mouse.up();
    await move(0.72, 0.48);
    await page.mouse.down();
    await move(0.87, 0.48);
    await page.mouse.up();
  }
  await page.fill('#pairLabel', '가');
  await page.getByRole('button', { name: '학습 전후 비교' }).click();
  await page.locator('#pairTitle').filter({ hasText: '정답 가' }).waitFor();
  const [ownFile] = await Promise.all([page.waitForEvent('download'), page.click('#saveStudy')]);
  const own = JSON.parse(fs.readFileSync(await ownFile.path(), 'utf8'));
  const { blocks, blockAtlas, runPair, experimentScores } = require('../../scripts/models.cjs');
  const previous = runPair({ labels: blocks.labels, classify: blockAtlas('block').classify }, own.input);
  const oldFile = { ...own, version: 'block-v2', scores: experimentScores('pair', previous.rows) };
  await page.setInputFiles('#studyFile', {
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(oldFile)),
  });
  await page.locator('#mixedDelta').filter({ hasText: '모델 차이' }).waitFor();
  assert.match(await page.textContent('#replayDelta'), /혼합 모델끼리.*A 0\.00%p.*B 0\.00%p/);
  await page.click('#forgetReplay');
  await page.click('#pairSubmit');
  assert.ok(await page.isDisabled('#publicDraft'));
  await page.check('#testConsent');
  assert.ok(await page.isEnabled('#publicDraft'));
  await page.click('#publicTest .dismiss');
  await replay('pair');
  await page.click('#pairClear');
  assert.ok(await page.isHidden('#pairOutput'));
  await panel('race');
  await page.evaluate(() => {
    const terminate = Worker.prototype.terminate;
    Worker.prototype.terminate = function () {
      Worker.prototype.terminate = terminate;
      terminate.call(this);
      document.querySelector('#raceForm').dataset.stopped = 'yes';
    };
    document.querySelector('#raceForm').requestSubmit();
    document.querySelector('#analysis').close();
  });
  await page.locator('#raceForm[data-stopped=yes]').waitFor({ state: 'attached' });
  assert.ok(await page.isEnabled('#raceForm button'));
  await page.waitForURL(u => !u.searchParams.has('study') && !u.searchParams.has('compare'));
  const { trainComparison } = require('../../scripts/models.cjs');
  const input = { kind: 'jamo', letters: 'ㅣㅡ', seed: 22 };
  await page.goto(origin + '/?compare=ㅣㅡ&rng=22&epoch=36#vol');
  await page.locator('#raceStatus').filter({ hasText: '학습 완료' }).waitFor();
  const [raceFile] = await Promise.all([page.waitForEvent('download'), page.click('#saveStudy')]);
  const race = JSON.parse(fs.readFileSync(await raceFile.path(), 'utf8'));
  const scores = legacy => {
    const rows = [];
    trainComparison({ ...input, legacy }, r => rows.push(r));
    return experimentScores('race', rows);
  };
  const expected = scores(false);
  assert.equal(race.scores.length, 36);
  for (const [j, row] of race.scores.entries()) {
    for (const i of [0, 2]) assert.equal(row[i], expected[j][i]);
    for (const i of [1, 3]) assert.ok(Math.abs(row[i] - expected[j][i]) < 1e-9);
  }
  const v1 = { ...race, version: 'linear-relu24-v1', scores: scores(true) };
  assert.notDeepEqual(v1.scores, expected);
  await page.setInputFiles('#studyFile', {
    name: 'v1.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(v1)),
  });
  await page
    .locator('#replayNote')
    .filter({ hasText: /36회 결과 일치.*이전 방식/ })
    .waitFor();
  await closeAnalysis(page);
  for (const hash of ['vol', 'binary']) {
    await page.goto(origin + '/?epoch=21&id=13#' + hash);
    await page.click('#openAnalysis');
    await page.click('[data-panel=study]');
    await panel('units');
    await page.locator('#unitScores').filter({ hasText: '활성값' }).waitFor();
    assert.equal(await page.locator('#unitSlider').getAttribute('max'), hash === 'vol' ? '48' : '18');
    await closeAnalysis(page);
  }
}

// 배포 직후 이전 공동 학습 파일을 받아도 개인 기록과 같은 혼합 모델로 다시 보정한다.
async function checkLegacyLessons(page, origin) {
  const { blocks, blockAtlas, createFeedback } = require('../../scripts/models.cjs');
  const old = createFeedback('block', blocks.labels, blockAtlas('block').classify);
  old.teach(blocks.image(0, 0), '갸');
  const [record] = old.exportModel();
  const raw = JSON.stringify(old.serialize());
  const revision = '1234567890abcdef1234';
  const key = 'parallax.personal.v1.block';
  await page.addInitScript(({ key, raw }) => localStorage.setItem(key, raw), { key, raw });
  await page.route('**/community/index.json*', route =>
    route.fulfill({ json: { version: 1, modes: { block: { count: 1, revision } } } }),
  );
  await page.route('**/community/block-' + revision + '.json', route =>
    route.fulfill({ json: [{ ...record, number: 1 }] }),
  );
  await page.goto(origin + '/?epoch=36#write-block');
  await page.locator('main:not([inert])').waitFor();
  await page.waitForFunction(() => coach.evaluation('block').shared?.count === 1);
  const result = await page.evaluate(key => {
    const { personal, shared } = coach.evaluation('block');
    return {
      raw: localStorage.getItem(key),
      model: exportContext().model_version,
      personal: personal.exportModel()[0].coeff,
      shared: shared.exportModel()[0].coeff,
    };
  }, key);
  assert.equal(result.raw, raw);
  assert.equal(result.model, 'block-v4');
  assert.ok(result.personal !== record.coeff);
  assert.ok(result.personal === result.shared);
  await stroke(page, [0.2, 0.3], [0.6, 0.7]);
  await page.locator('#teachNow:enabled').waitFor();
  await page.click('#communityButton');
  await page.route('**/community/index.json*', r => r.fulfill({ status: 503 }), { times: 1 });
  await page.click('#syncCommunity');
  await page.locator('#communityStatus').filter({ hasText: '연결 실패' }).waitFor();
  assert.match(await page.textContent('#communityStatus'), /마지막 동기화/);
  await page.click('#community .dismiss');
  await page.locator('#predictionNote').filter({ hasText: '이전 공동' }).waitFor();
  await page.click('#export');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
  const [header, row] = fs
    .readFileSync(await csv.path(), 'utf8')
    .split('\r\n')
    .map(s => s.split(','));
  assert.ok(row[header.indexOf('ensemble_label')]);
  assert.ok(+row[header.indexOf('ensemble_score')] >= 0);
  assert.equal(row[header.indexOf('community_status')], 'stale');
  assert.ok(Date.parse(row[header.indexOf('community_synced_at')]));
  assert.equal(row[header.indexOf('community_connection')], 'offline');
  await page.click('#communityButton');
  await page.uncheck('#applyCommunity');
  assert.match(await page.textContent('#communityStatus'), /꺼짐.*미적용.*연결 실패/);
  await page.click('#community .dismiss');
  assert.ok(await page.isHidden('#predictionNote'));
  const off = await page.evaluate(() => exportContext());
  assert.equal(off.community_status, 'off');
  assert.equal(off.community_applied, 0);
  assert.equal(off.community_connection, 'offline');
  await page.click('#communityButton');
  await page.check('#applyCommunity');
  await page.click('#community .dismiss');
  await page.click('#openAnalysis');
  await page.click('[data-panel=study]');
  await page.locator('#fieldCount').filter({ hasText: '모델 버전' }).waitFor();
  await closeAnalysis(page);
  await page.click('#communityButton');
  await page.click('#syncCommunity');
  await page.locator('#predictionNote').waitFor({ state: 'hidden' });
}

async function checkStudyLinks(page, origin) {
  const url = origin + '/?study=corpus&epoch=36&id=10588#syllables';
  await page.route('**/mixed-weights.js*', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(url);
  await page.click('#retry');
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(page.url(), url);
  await closeAnalysis(page);
  await page.click('#map');
  await page.goBack();
  await page.locator('#vol[aria-pressed=true]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('id'), '10588');
  await page.goForward();
  await page.locator('#map[aria-pressed=true]').waitFor();
  assert.ok(await page.isHidden('#analysis'));
  await page.click('#openAnalysis');
  await page.click('[data-panel=study]');
  await page.click('#realErrors > summary');
  await page.waitForURL(u => u.searchParams.get('study') === 'errors');
  await closeAnalysis(page);
  await page.goBack();
  await page.locator('#vol[aria-pressed=true]').waitFor();
  await page.goto(url);
  await page.click('#realErrors > summary');
  await page.waitForURL(u => u.searchParams.get('study') === 'errors');
  await page.click('#realErrors > summary');
  await page.waitForURL(url);
  await page.goBack();
  await page.waitForURL(u => !u.searchParams.has('study'));
  await page.goto(url);
  await page.selectOption('#seriGroup', 'closed');
  await page.selectOption('#corpusMetric', '2');
  await page.reload();
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(await page.inputValue('#seriGroup'), 'closed');
  assert.equal(await page.inputValue('#corpusMetric'), '2');
  await page.selectOption('#seriGroup', 'all');
  await page.selectOption('#corpusMetric', '0');
  await page.goto(url);
  await page.click('#realErrors > summary');
  await page.locator('#analysisEpoch').press('ArrowLeft');
  await page.click('#realErrors > summary');
  await page.waitForURL(
    u => u.searchParams.get('study') === 'corpus' && u.searchParams.get('epoch') === '35',
  );
  await page.reload();
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(await page.inputValue('#analysisEpoch'), '35');
  assert.match(await page.textContent('#corpusName'), /한 ·/);
  await page.locator('#analysisEpoch').press('End');
  await page.reload();
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(await page.inputValue('#analysisEpoch'), '36');
  await page.click('[data-study=units]');
  await page.selectOption('#unitLayer', '1');
  await page.locator('#unitSlider').press('Home');
  await page.reload();
  await page.locator('#unitScores strong').first().waitFor();
  assert.equal(await page.inputValue('#unitLayer'), '1');
  assert.equal(await page.inputValue('#unitSlider'), '1');
  await page.selectOption('#unitLayer', '0');
  assert.match(await page.textContent('#unitScores'), /한 점수 99\.7%/);
  await page.click('[data-panel=heat]');
  await page.getByRole('slider', { name: '가로 이동' }).press('End');
  assert.match(await page.textContent('#answerA'), /힌/);
  assert.match(await page.textContent('#answerB'), /힌/);
  await page.reload();
  await page.locator('#answerA').filter({ hasText: '힌' }).waitFor();
  assert.equal(await page.getByRole('slider', { name: '가로 이동' }).inputValue(), '5');
  await page.click('#compareDrawing');
  assert.equal(new URL(page.url()).searchParams.get('study'), 'corpus');
  await page.reload();
  await page.locator('#corpusLoad').waitFor();
  assert.equal(await page.inputValue('#corpusInput'), 'changed');
  await page.click('#corpusLoad');
  const mixed = page.locator('#corpusAnswers tr').last();
  await mixed.waitFor();
  assert.match(await mixed.textContent(), /힌13\.5%힌69\.1%/);
  await page.selectOption('#corpusInput', 'original');
  assert.match(await mixed.textContent(), /한99\.7%한97\.0%/);
  await page.locator('#analysisEpoch').press('Home');
  assert.equal(await page.inputValue('#corpusInput'), 'original');
  await page.locator('#analysisEpoch').press('End');
  await page.click('[data-panel=heat]');
  await page.click('#compareDrawing');
  assert.equal(await page.inputValue('#corpusInput'), 'changed');
  assert.ok(!new URL(page.url()).searchParams.has('input'));
  assert.match(await mixed.textContent(), /힌13\.5%힌69\.1%/);
  await page.click('[data-study=units]');
  assert.equal(await page.inputValue('#unitInput'), 'changed');
  assert.match(await page.textContent('#unitScores'), /힌 점수.*힌 점수/);
  const neuron = await page.inputValue('#unitSlider');
  await page.reload();
  await page.locator('#unitScores').filter({ hasText: '힌 점수' }).waitFor();
  assert.equal(await page.inputValue('#unitSlider'), neuron);
  await page.selectOption('#unitInput', 'original');
  await page.reload();
  await page.locator('#unitScores').filter({ hasText: '한 점수' }).waitFor();
  assert.equal(await page.inputValue('#unitInput'), 'original');
  assert.match(await page.textContent('#unitScores'), /한 점수/);
  await page.click('[data-study=field]');
  await page.click('#corpusLoad');
  await mixed.waitFor();
  assert.equal(await page.inputValue('#corpusInput'), 'original');
  assert.match(await mixed.textContent(), /한99\.7%한97\.0%/);
  await page.click('[data-panel=heat]');
  await page.click('#shapeReset');
  await page.click('[data-panel=study]');
  await page.route('**/seri-matrices.js*', r => r.fulfill({ status: 503 }), { times: 1 });
  await page.click('#realErrors > summary');
  await page.click('#errorRetry');
  await page.locator('#errorScope').filter({ hasText: '3,351장' }).waitFor();
  assert.match(await page.textContent('#errorScope'), /6자/);
  assert.match(await page.textContent('#errorPairs'), /무 → 우 12장/);
  assert.equal(await page.locator('#errorParts tr').count(), 4);
  assert.deepEqual(await page.locator('#errorParts td:last-child').allTextContents(), [
    '3,351',
    '2,221',
    '2,262',
    '1,234',
  ]);
  assert.match(await page.textContent('#ensembleRows'), /41,439장80.02%/);
  assert.match(await page.textContent('#ensembleCases'), /368장.*2,900장/);
  assert.equal(await page.locator('#errorMatrix tr').count(), 6);
  await page.locator('#outcomeChart').waitFor();
  assert.deepEqual(await page.locator('#outcomeRows td:first-of-type').allTextContents(), [
    '34,385장',
    '4,742장',
    '4,844장',
    '3,351장',
    '4,461장',
  ]);
  await page.locator('#outcomeChart').click({ position: { x: 7, y: 24 } });
  await page
    .locator('#outcomeRound')
    .filter({ hasText: /^1회차/ })
    .waitFor();
  await page.locator('#analysisEpoch').press('End');
  await page
    .locator('#outcomeRound')
    .filter({ hasText: /^36회차/ })
    .waitFor();
  await page.click('#letterChanges > summary');
  await page.locator('#changeRows tr').first().waitFor();
  assert.match(await page.textContent('#changeSummary'), /증가 282자.*동일 58자.*감소 180자/);
  await page.selectOption('#changeFilter', 'down');
  assert.match(await page.locator('#changeRows tr').first().textContent(), /^즉.*-11장/);
  await page.click('#changeNext');
  assert.match(await page.textContent('#changeCount'), /9~16/);
  assert.equal(new URL(page.url()).searchParams.get('changePage'), '2');
  await page.reload();
  await page.locator('#changeCount').filter({ hasText: '9~16' }).waitFor();
  await page.locator('#errorScope').filter({ hasText: '3,351장' }).waitFor();
  assert.equal(await page.inputValue('#changeFilter'), 'down');
  const [changes] = await Promise.all([page.waitForEvent('download'), page.click('#changeSave')]);
  const changeRows = fs
    .readFileSync(await changes.path(), 'utf8')
    .trim()
    .split('\r\n')
    .slice(1);
  assert.equal(changeRows.length, 180);
  assert.ok(changeRows.every(r => Number(r.split(',')[8]) < 0));
  await page.fill('#changeSearch', '가나');
  assert.match(await page.textContent('#changeCount'), /완성형 한 글자/);
  assert.ok(await page.isDisabled('#errorShare'));
  assert.ok(await page.isDisabled('#changeSave'));
  await page.fill('#errorSearch', '두글자');
  await page.fill('#changeSearch', '즉');
  assert.ok(await page.isDisabled('#errorShare'));
  await page.fill('#changeSearch', '가나');
  await page.click('#errorReset');
  assert.ok(await page.isDisabled('#errorShare'));
  assert.ok(!new URL(page.url()).searchParams.has('changePage'));
  assert.ok(!new URL(page.url()).searchParams.has('target'));
  await page.selectOption('#changeBase', '5');
  await page.fill('#changeSearch', '밀');
  assert.match(await page.textContent('#changeRows'), /밀.*-7장/);
  assert.ok(await page.isEnabled('#errorShare'));
  const changeURL = new URL(page.url()).searchParams;
  assert.equal(changeURL.get('changes'), '1');
  assert.equal(changeURL.get('target'), '밀');
  assert.equal(changeURL.get('baseline'), '5');
  await page.selectOption('#changeModel', '0');
  await page.fill('#changeSearch', '');
  assert.match(await page.textContent('#changeSummary'), /감소 180자/);
  await page.selectOption('#changeModel', '1');
  assert.match(await page.textContent('#changeSummary'), /감소 190자/);
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#letterChanges > summary');
  await page.selectOption('#errorSort', 'ensemble');
  const [ranking] = await Promise.all([page.waitForEvent('download'), page.click('#rankSave')]);
  const ranks = fs
    .readFileSync(await ranking.path(), 'utf8')
    .trim()
    .split('\r\n')
    .slice(1)
    .map(r => r.split(','));
  assert.equal(ranks.length, 520);
  assert.ok(ranks.every((r, i) => !i || r[8] / r[5] >= ranks[i - 1][8] / ranks[i - 1][5]));
  for (const key of ['belowBest', 'belowBoth', 'weakEnsemble']) {
    await page.selectOption('#errorSort', key);
    assert.equal(new URL(page.url()).searchParams.get('sort'), key);
    const count = ranks.filter(
      r =>
        +r[8] <
        (key === 'weakEnsemble'
          ? 0.6 * r[5]
          : key === 'belowBest'
            ? Math.max(r[6], r[7])
            : Math.min(r[6], r[7])),
    ).length;
    if (count) assert.ok((await page.textContent('#rankScope')).startsWith(count + '자'));
  }
  await page.selectOption('#errorSort', 'b');
  await page.fill('#rankJump', '2');
  await page.click('#rankGo button');
  await page.click('#rankRows button:text-is("피")');
  assert.match(await page.textContent('#outcomeRound'), /100장/);
  await page.click('#errorReset');
  assert.equal(await page.inputValue('#errorSort'), 'b');
  assert.equal(await page.textContent('#rankPage'), '2 / 65');
  await page.selectOption('#errorSort', 'weak');
  assert.ok(await page.isHidden('#rankNav'));
  assert.equal(await page.locator('#rankRows tr').count(), 6);
  await page.fill('#errorSearch', '티');
  assert.match(await page.textContent('#rankRows'), /57 \/ 100.*50 \/ 100/);
  await page.selectOption('#matrixPart', '2');
  assert.match(await page.textContent('#errorPairs'), /ㅣ → ㅓ/);
  const [filtered] = await Promise.all([page.waitForEvent('download'), page.click('#matrixFiltered')]);
  const pairs = fs
    .readFileSync(await filtered.path(), 'utf8')
    .trim()
    .split('\r\n');
  assert.ok(pairs.length > 1);
  assert.ok(pairs.slice(1).every(r => r.startsWith('block-v4,36,티,weak,same,중성,ㅣ,')));
  // ‘더’ 4장과 ‘터’ 3장은 모두 ㅣ를 ㅓ로 잘못 읽었다.
  assert.ok(pairs.includes('block-v4,36,티,weak,same,중성,ㅣ,ㅓ,7'));
  await page.selectOption('#matrixMetric', 'a');
  await page.locator('#analysisEpoch').press('ArrowLeft');
  await page
    .locator('#errorScope')
    .filter({ hasText: /^35회차/ })
    .waitFor();
  const conditions = {
    study: 'errors',
    id: '10588',
    epoch: '35',
    letter: '티',
    sort: 'weak',
    metric: 'a',
    part: '2',
  };
  const checkAddress = async () => {
    await page
      .locator('#errorScope')
      .filter({ hasText: /^35회차/ })
      .waitFor();
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), conditions);
    for (const [name, value] of Object.entries({
      errorSearch: '티',
      errorSort: 'weak',
      matrixMetric: 'a',
      matrixPart: '2',
      analysisEpoch: '35',
    }))
      assert.equal(await page.inputValue('#' + name), value);
  };
  await checkAddress();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  );
  await page.click('#errorShare');
  assert.equal(await page.inputValue('#errorURL'), page.url());
  await page.goBack();
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(page.url(), url);
  await page.goForward();
  await checkAddress();
  await page.reload();
  await checkAddress();
  await page.fill('#errorSearch', '가');
  assert.match(await page.textContent('#rankScope'), /60% 미만/);
  await page.click('#errorUnfilter');
  assert.match(await page.textContent('#errorTitle'), /가 · 100장/);
  await page.fill('#errorSearch', '힣');
  assert.match(await page.textContent('#rankScope'), /520자에.*없습니다/);
  await page.fill('#errorSearch', '두글자');
  assert.match(await page.textContent('#rankScope'), /완성형 한 글자/);
  assert.ok(await page.isDisabled('#errorShare'));
  assert.ok(!new URL(page.url()).searchParams.has('letter'));
  await page.click('#errorReset');
  await page.selectOption('#matrixMetric', 'a');
  await page.locator('#analysisEpoch').press('Home');
  await page
    .locator('#errorScope')
    .filter({ hasText: /^1회차/ })
    .waitFor();
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#matrixSave')]);
  assert.match(fs.readFileSync(await csv.path(), 'utf8'), /block-v4,1,가,/);
  await closeAnalysis(page);
  await page.goto(origin + '/?study=errors&epoch=36&changes=1&target=즉&change=down#syllables');
  await page.locator('#errorScope').filter({ hasText: '3,351장' }).waitFor();
  await page.locator('#changeRows').filter({ hasText: '즉' }).waitFor();
  assert.equal(await page.inputValue('#changeFilter'), 'down');
  assert.equal(await page.inputValue('#changeSearch'), '즉');
  assert.equal(await page.locator('#changeRows tr').count(), 1);
  await page.click('#letterChanges > summary');
  assert.ok(await page.isVisible('#rankRows'));
  await page.click('#rankNext');
  assert.equal(new URL(page.url()).searchParams.get('page'), '2');
  await page.reload();
  await page.locator('#rankPage').filter({ hasText: '2 / 65' }).waitFor();
  assert.match(await page.textContent('#rankRows'), /9위/);
  await page.selectOption('#errorSort', 'weak');
  await page.click('#pinWeak');
  await page.fill('#errorSearch', '월');
  await page.selectOption('#matrixMetric', 'partSame');
  await page.selectOption('#matrixPart', '2');
  await page.locator('#analysisEpoch').press('ArrowLeft');
  await page
    .locator('#outcomeRound')
    .filter({ hasText: /^35회차/ })
    .waitFor();
  assert.equal(new URL(page.url()).searchParams.get('anchor'), '36');
  await page.reload();
  await page.locator('#ensembleChart').waitFor();
  assert.match(await page.textContent('#pinWeak'), /36회차 6자/);
  assert.equal(await page.inputValue('#matrixMetric'), 'partSame');
  assert.match(await page.textContent('#errorTitle'), /월/);
  await page.click('#errorReset');
  assert.match(await page.textContent('#errorTitle'), /6자.*595장/);
  const [ensemble] = await Promise.all([page.waitForEvent('download'), page.click('#ensembleCSV')]);
  const report = fs
    .readFileSync(await ensemble.path(), 'utf8')
    .trim()
    .split('\r\n');
  assert.equal(report.length, 37);
  assert.ok(report.slice(1).every(line => line.includes(',weak,36,,6,595,')));
  await page.click('#pinWeak');
  assert.ok(!new URL(page.url()).searchParams.has('anchor'));
}

async function checkPairReplay(page, origin) {
  const {
    blocks,
    blockAtlas,
    createFeedback,
    runPair,
    experimentScores,
  } = require('../../scripts/models.cjs');
  const encoder = createFeedback('block', blocks.labels);
  const input = {
    kind: 'block',
    label: '가',
    train: encoder.encode(blocks.image(0, 0)),
    test: encoder.encode(blocks.image(0, 1)),
  };
  const calculate = corpus =>
    runPair({ classify: blockAtlas(corpus).classify, labels: blocks.labels }, input).rows;
  const old = calculate('block'),
    mixed = calculate('mixed');
  const file = {
    format: 'parallax-study-v1',
    type: 'pair',
    version: 'block-v2',
    epoch: 9,
    input,
    scores: experimentScores('pair', old),
  };
  await page.goto(origin + '/?study=corpus&epoch=36#syllables');
  await page.click('[data-study=pair]');
  const load = () =>
    page.setInputFiles('#studyFile', {
      name: 'pair.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file)),
    });
  await page.route('**/block-weights.js*', r => r.fulfill({ status: 503 }), { times: 1 });
  await load();
  await page.locator('#fileMessage').filter({ hasText: '다시 선택' }).waitFor();
  await load();
  await page.locator('#replayNote').filter({ hasText: '36회 결과 일치' }).waitFor();
  for (const at of [8, 35]) {
    if (at === 35) await page.locator('#analysisEpoch').press('End');
    for (const [id, rows] of [
      ['replayResults', old],
      ['mixedCards', mixed],
    ])
      assert.deepEqual(
        await page.locator('#' + id + ' strong').allTextContents(),
        [0, 1].map(i => rows[at][i].label + ' → ' + rows[at][i + 2].label),
      );
  }
  await page.locator('#analysisEpoch').press('Home');
  for (let i = 1; i < 11; i++) await page.locator('#analysisEpoch').press('ArrowRight');
  assert.match(await page.textContent('#mixedCards'), /0\.005%p 미만 증가/);
  assert.ok(await page.isHidden('#pairOutput'));
  file.version = 'block-v3';
  file.scores = experimentScores('pair', calculate('previous'));
  await load();
  await page.locator('#replayTitle').filter({ hasText: '이전 혼합' }).waitFor();
  assert.match(await page.textContent('#replayNote'), /36회 결과 일치/);
  await page.click('[data-study=field]');
  await page.click('#corpusLoad');
  await page.locator('#corpusAnswers tr').last().waitFor();
  assert.equal(await page.locator('#corpusAnswers tr').count(), 3);
  await page.reload();
  await page.click('[data-study=pair]');
  await load();
  await page.locator('#replayTitle').filter({ hasText: '이전 혼합' }).waitFor();
  await page.click('[data-study=field]');
  await page.click('#corpusLoad');
  await page.locator('#corpusAnswers tr').last().waitFor();
  assert.equal(await page.locator('#corpusAnswers tr').count(), 3);
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await closeAnalysis(page);
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-browser-'));
  let browser;
  try {
    buildSite(dir);
    build([], path.join(dir, 'community'));
    browser = await chromium.launch({ channel: 'chrome' });
    const errors = [];
    const origin = 'http://127.0.0.1';
    async function newTestPage() {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      // 두 학습 경로 모두 테스트용 배포 파일만 읽는다.
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        const file = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
        return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', error => errors.push(error.message));
      return page;
    }
    const suggestions = await newTestPage();
    await checkSuggestions(suggestions, origin);
    await suggestions.context().close();
    // 같은 컨텍스트의 탭은 IndexedDB 학습 결과를 공유한다.
    const local = await newTestPage();
    await checkLocalTraining(local, origin);
    await local.context().close();
    const page = await newTestPage();
    await checkLoading(page, origin);
    await checkAnalysisHistory(page, origin);
    await checkMistakeLinks(page, origin);
    await checkHiddenReport(page, origin);
    await page.goto(origin + '/?epoch=36#write-block');
    await page.locator('main:not([inert])').waitFor();
    await checkDrawing(page);
    assert.match(await page.textContent('#ensembleAnswer'), /앙상블/);
    await checkEvaluation(page);
    await checkCorrection(page);
    await checkMobile(page);
    await page.click('#write');
    for (const label of '가나다라마바사아자') {
      await page.click('#openDrafts');
      await page.click('#newDraft');
      await stroke(page, [0.3, 0.25], [0.7, 0.65]);
      await page.fill('#truth', label);
    }
    await page.click('#openDrafts');
    assert.deepEqual(await page.locator('#draftList span').allTextContents(), Array.from('자아사바마라다나'));
    await page.click('#newDraft');
    await page.click('#ink');
    await page.locator('#shortStroke').waitFor();
    await page.click('#undo');
    await page.click('#openDrafts');
    assert.deepEqual(await page.locator('#draftList span').allTextContents(), Array.from('자아사바마라다나'));
    await page.click('#drafts .dismiss');
    const direct = origin + '/?epoch=36&id=1#syllables';
    await page.goto(direct);
    await page.locator('main:not([inert])').waitFor();
    assert.match(await page.textContent('#modeText'), /혼합 학습/);
    await page.click('#syllables');
    await page.click('#vol');
    assert.equal(page.url(), direct);
    await page.click('#map');
    await page.click('#mapIn');
    await page.click('#map');
    assert.match(await page.textContent('#hint'), /방향키/);
    assert.equal(await page.textContent('#mapReset'), '150%');
    await page.goBack();
    await page.locator('#vol[aria-pressed=true]').waitFor();
    assert.equal(page.url(), direct);
    await page.click('#export');
    const [detail] = await Promise.all([page.waitForEvent('download'), page.click('#glyphCsv')]);
    const rows = fs
      .readFileSync(await detail.path(), 'utf8')
      .trim()
      .split('\r\n');
    assert.equal(rows.length, 37);
    assert.match(rows[36], /^36,각,각,0\.999825.*float64$/);
    await page.click('#openAnalysis');
    await page.click('#partStats summary');
    assert.equal(await page.locator('#partRows tr').count(), 5);
    assert.ok(await page.locator('#partStats').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.match(await page.textContent('#partRows'), /받침 없는 글자.*385 \/ 399/);
    await page.click('[data-panel="heat"]');
    assert.match(await page.textContent('#heatNote'), /^각/);
    assert.ok(await page.isHidden('#returnSource'));
    await page.click('[data-panel="mistakes"]');
    assert.match(await page.textContent('#mistakeName'), /^정답 굃/);
    await page.selectOption('#mistakeKind', '4');
    await page.click('#nextMistake');
    const selected = await page.textContent('#mistakeName');
    const position = await page.textContent('#mistakeCount');
    await page.reload();
    await page.locator('#mistakeKind').waitFor();
    assert.equal(await page.inputValue('#mistakeKind'), '4');
    assert.match(position, /2 \/ 55개/);
    assert.match(selected, /^정답 듙/);
    assert.equal(await page.textContent('#mistakeName'), selected);
    assert.equal(await page.textContent('#mistakeCount'), position);
    await page.selectOption('#mistakePair', '2');
    const preview = await page.textContent('#mistakeName');
    await page.reload();
    await page.locator('#mistakePair').waitFor();
    assert.equal(await page.inputValue('#mistakePair'), '2');
    assert.equal(await page.textContent('#mistakeName'), preview);
    await page.click('[data-panel=heat]');
    assert.match(await page.textContent('#heatNote'), /^듙/);
    await page.click('[data-panel=mistakes]');
    await page.selectOption('#mistakeKind', 'all');
    await page.click('#openHeat');
    assert.ok((await page.textContent('#heatNote')).startsWith(preview.slice(3)));
    await page.click('[data-panel=study]');
    await page.click('[data-study=units]');
    await page.reload();
    await page
      .locator('#unitName')
      .filter({ hasText: preview.slice(3) })
      .waitFor();
    await page.click('[data-panel=heat]');
    await page.click('#returnSource');
    assert.match(await page.textContent('#heatNote'), /^각/);
    await page.locator('#heatReadout').filter({ hasText: '최대' }).waitFor();
    const map = page.locator('#mapA');
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    await map.hover({ position: { x: box.width * 0.25, y: box.height * 0.58 } });
    await page
      .locator('#heatReadout')
      .filter({ hasText: /미만 감소.*미만 증가/ })
      .waitFor();
    await closeAnalysis(page);
    await page.goto(origin + '/?epoch=21&id=778#binary');
    await page.locator('#twoLetters[aria-pressed=true]').waitFor();
    await page.locator('#models strong').first().filter({ hasText: '>99.9%' }).waitFor();
    await page.click('#openAnalysis');
    assert.equal(new URL(page.url()).searchParams.get('study'), 'heat');
    await page.locator('#answerA').filter({ hasText: '>99.9%' }).waitFor();
    await closeAnalysis(page);
    await page.setViewportSize({ width: 320, height: 650 });
    await checkStudy(page, origin);
    await checkCorpus(page, origin);
    await checkStudyLinks(page, origin);
    await checkPairReplay(page, origin);
    await checkLegacyLessons(page, origin);
    assert.deepEqual(errors, []);
    console.log(
      'Chrome에서 두 탭 정답 동기화, 최근 글씨 유지, 3D 저장, 평가 편집, 모바일 위치, 상세 CSV와 히트맵 확인',
    );
  } finally {
    await browser?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
