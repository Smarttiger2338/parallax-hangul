const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { buildSite } = require('../scripts/build.cjs');

const target = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-build-'));
try {
  buildSite(target);
  const html = fs.readFileSync(path.join(target, 'index.html'), 'utf8');
  for (const key of ['block', 'real', 'mixed', 'previous']) {
    assert.ok(
      html.includes(
        'id="' + key + 'Weights" type="application/json" data-weights="src/' + key + '-weights.js?v=',
      ),
    );
    assert.ok(html.includes('data-bytes="' + fs.statSync('src/' + key + '-weights.js').size + '"'));
  }
  for (const [, file, version] of html.matchAll(/"(src\/[^"?]+)(?:\?v=([a-f0-9]+))?"/g)) {
    assert.equal(version, createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16));
    assert.ok(fs.readFileSync(file).equals(fs.readFileSync(path.join(target, file))));
  }
  assert.deepEqual(
    fs.readdirSync(path.join(target, 'src')).sort(),
    fs
      .readdirSync('src')
      .filter(name => /\.(js|css|svg)$/.test(name))
      .sort(),
  );
} finally {
  fs.rmSync(target, { recursive: true, force: true });
}
if (fs.existsSync('.git')) {
  const names = [
    'original.txt',
    'original-pending-0.txt',
    'original-1797989315984.txt',
    'evaluation-1797989315984.txt',
    'evaluation-original.txt',
    'lessons.json',
    'evaluation.json',
  ].map(n => 'parallax-block-' + n);
  names.push(
    'parallax-block-handwriting-drawing-36-20261221T120000000Z.png',
    'parallax-jamo-handwriting-3d-1-20261221T120000000Z (1).png',
    'parallax-epoch-17.png',
  );
  assert.deepEqual(
    execFileSync('git', ['check-ignore', '--no-index', ...names], { encoding: 'utf8' })
      .trim()
      .split('\n'),
    names,
  );
}
console.log('배포 파일별 버전과 개인 백업 제외 규칙 확인');
