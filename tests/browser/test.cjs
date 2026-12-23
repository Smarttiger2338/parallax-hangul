const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { buildSite } = require('../../scripts/build.cjs');
const { build } = require('../../scripts/community.cjs');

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

async function checkDrawing(page) {
  const truth = page.locator('#truth');
  await page.locator('#ink').click();
  await page.locator('#shortStroke').waitFor();
  assert.ok(await truth.isDisabled());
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
  await page.click('[data-panel="effects"]');
  await page.fill('#testLabel', '이');
  await page.click('#addTest button');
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
  await page.click('#analysis .dismiss');
  await page.click('#erase');
  assert.equal(await page.inputValue('#truth'), '');
}

async function checkCorrection(page) {
  await stroke(page, [0.35, 0.2], [0.35, 0.68]);
  await page.fill('#truth', '이');
  await page.click('#teachNow');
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
  await page.click('#skipBlocks');
  await page.locator('#allLetters[aria-pressed=true]').waitFor();
  assert.ok(await page.isHidden('#loading'));
  await page.unroute(weights);
  await page.route(weights, route => route.fulfill({ status: 503 }), { times: 1 });
  await page.click('#syllables');
  await page.click('#retry');
  await page.locator('#syllables[aria-pressed=true]').waitFor();
  assert.equal(await page.locator('#modelProgress').getAttribute('value'), '100');
}

async function checkCorpus(page, origin) {
  await page.goto(origin + '/?study=corpus&epoch=36&id=0#syllables');
  await page.locator('#seriRows').filter({ hasText: '76.30%' }).waitFor();
  assert.equal(await page.locator('#seriRows tr').count(), 3);
  assert.match(await page.textContent('#seriRows'), /76.46%/);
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
  assert.ok(rows.includes('all,36,real,51785,39514,39594,13574'));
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
  assert.equal(await page.locator('#corpusAnswers td').count(), 6);
  const before = await page.textContent('#corpusAnswers');
  await page.locator('#analysisEpoch').press('Home');
  assert.notEqual(await page.textContent('#corpusAnswers'), before);
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#analysis .dismiss');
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
      await page.fill('#raceSeed', '18');
      await page.click('#raceForm button');
      await page.locator('#raceTitle').filter({ hasText: '시드 18' }).waitFor();
    }
    await page.setInputFiles('#studyFile', await file.path());
    await page.locator('#replayNote').filter({ hasText: '36회 결과 일치' }).waitFor();
    assert.match(await page.textContent('#replayDelta'), /내 실험/);
    await fit();
    await page.click('#forgetReplay');
  }
  await replay('race');
  assert.match(await page.textContent('#raceTitle'), /시드 18/);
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
  await page.selectOption('#seriGroup', 'closed');
  assert.match(await page.textContent('#seriResults'), /35,418/);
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
  await page.click('#pairSubmit');
  assert.ok(await page.isDisabled('#publicDraft'));
  await page.check('#testConsent');
  assert.ok(await page.isEnabled('#publicDraft'));
  await page.click('#publicTest .dismiss');
  await replay('pair');
  await page.click('#pairClear');
  assert.ok(await page.isHidden('#pairOutput'));
  await page.click('#analysis .dismiss');
  for (const hash of ['vol', 'binary']) {
    await page.goto(origin + '/?epoch=21&id=13#' + hash);
    await page.click('#openAnalysis');
    await page.click('[data-panel=study]');
    await panel('units');
    await page.locator('#unitScores').filter({ hasText: '활성값' }).waitFor();
    assert.equal(await page.locator('#unitSlider').getAttribute('max'), hash === 'vol' ? '48' : '18');
    await page.click('#analysis .dismiss');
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
  assert.equal(result.model, 'block-v3');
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
  assert.equal(row[header.indexOf('community_status')], 'stale');
  assert.ok(Date.parse(row[header.indexOf('community_synced_at')]));
  await page.click('#openAnalysis');
  await page.click('[data-panel=study]');
  await page.locator('#fieldCount').filter({ hasText: '모델 버전' }).waitFor();
  await page.click('#analysis .dismiss');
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
  await page.click('#analysis .dismiss');
  await page.click('#map');
  await page.goBack();
  await page.locator('#seriRows tr').first().waitFor();
  assert.equal(page.url(), url);
  await page.goForward();
  await page.locator('#map[aria-pressed=true]').waitFor();
  assert.ok(await page.isHidden('#analysis'));
  await page.goBack();
  await page.click('[data-study=units]');
  assert.match(await page.textContent('#unitScores'), /한 점수 >99\.9%/);
  await page.click('[data-study=field]');
  await page.route('**/seri-matrices.js*', r => r.fulfill({ status: 503 }), { times: 1 });
  await page.click('#realErrors summary');
  await page.click('#errorRetry');
  await page.locator('#errorScope').filter({ hasText: '3,451장' }).waitFor();
  assert.match(await page.textContent('#errorScope'), /14자/);
  assert.match(await page.textContent('#errorPairs'), /흥 → 홍 14장/);
  assert.equal(await page.locator('#errorParts tr').count(), 4);
  assert.equal(await page.locator('#errorMatrix tr').count(), 6);
  await page.selectOption('#errorSort', 'weak');
  await page.click('#rankNext');
  assert.equal(await page.locator('#rankRows tr').count(), 6);
  await page.fill('#errorSearch', '흥');
  assert.match(await page.textContent('#rankRows'), /45 \/ 99.*48 \/ 99/);
  await page.selectOption('#matrixPart', '2');
  assert.match(await page.textContent('#errorPairs'), /ㅡ → ㅗ/);
  await page.click('#errorReset');
  await page.selectOption('#matrixMetric', 'a');
  await page.locator('#analysisEpoch').press('Home');
  await page
    .locator('#errorScope')
    .filter({ hasText: /^1회차/ })
    .waitFor();
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#matrixSave')]);
  assert.match(fs.readFileSync(await csv.path(), 'utf8'), /block-v3,1,가,/);
  await page.click('#analysis .dismiss');
  await page.goto(origin + '/?study=errors&epoch=36#syllables');
  await page.locator('#errorScope').filter({ hasText: '3,451장' }).waitFor();
  assert.ok(await page.isVisible('#rankRows'));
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
  assert.ok(await page.isHidden('#pairOutput'));
  assert.ok(await page.locator('#analysis').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#analysis .dismiss');
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-browser-'));
  let browser;
  try {
    buildSite(dir);
    build([], path.join(dir, 'community'));
    browser = await chromium.launch({ channel: 'chrome' });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // 테스트용 배포 파일만 읽는다. 외부 연결과 기존 브라우저 기록은 사용하지 않는다.
    const origin = 'http://127.0.0.1';
    await page.context().route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const file = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
      return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    });
    await checkLoading(page, origin);
    await page.goto(origin + '/?epoch=36#write-block');
    await page.locator('main:not([inert])').waitFor();
    await checkDrawing(page);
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
    assert.match(rows[36], /^36,각,각,0\.999439.*float64$/);
    await page.click('#openAnalysis');
    await page.click('#partStats summary');
    assert.equal(await page.locator('#partRows tr').count(), 5);
    assert.ok(await page.locator('#partStats').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.match(await page.textContent('#partRows'), /받침 없는 글자.*385 \/ 399/);
    await page.click('[data-panel="heat"]');
    assert.match(await page.textContent('#heatNote'), /^각/);
    assert.ok(await page.isHidden('#returnSource'));
    await page.click('[data-panel="mistakes"]');
    await page.click('#openHeat');
    assert.match(await page.textContent('#heatNote'), /^쑑/);
    await page.click('#returnSource');
    await page.locator('#heatReadout').filter({ hasText: '최대' }).waitFor();
    const map = page.locator('#mapA');
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    await map.hover({ position: { x: box.width * 0.75, y: box.height * 0.75 } });
    await page
      .locator('#heatReadout')
      .filter({ hasText: /미만 감소.*미만 증가/ })
      .waitFor();
    await page.click('#analysis .dismiss');
    await page.goto(origin + '/?epoch=21&id=778#binary');
    await page.locator('#twoLetters[aria-pressed=true]').waitFor();
    await page.locator('#models strong').first().filter({ hasText: '>99.9%' }).waitFor();
    await page.click('#openAnalysis');
    await page.locator('#answerA').filter({ hasText: '>99.9%' }).waitFor();
    await page.click('#analysis .dismiss');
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
