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

async function checkMobile(page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await stroke(page, [0.22, 0.27], [0.72, 0.27]);
  await page.click('#pick');
  await page.locator('#blockChoices').getByRole('button', { name: '한', exact: true }).click();
  await stroke(page, [0.67, 0.22], [0.67, 0.7]);
  await page.locator('#restoreDraft').waitFor();
  for (const button of await page.locator('.penTools button').all()) {
    const rect = await button.boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 320);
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

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-browser-'));
  let browser;
  try {
    buildSite(dir);
    build([], path.join(dir, 'community'));
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // 테스트용 배포 파일만 읽는다. 외부 연결과 기존 브라우저 기록은 사용하지 않는다.
    const origin = 'http://127.0.0.1';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const file = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
      return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    });
    await page.goto(origin + '/#write-block');
    await page.locator('main:not([inert])').waitFor();
    await checkDrawing(page);
    await checkEvaluation(page);
    await checkMobile(page);
    assert.deepEqual(errors, []);
    console.log('Chrome에서 획 수정, 임시 정답, 3D 저장, 평가 편집과 모바일 단면 확인');
  } finally {
    await browser?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
