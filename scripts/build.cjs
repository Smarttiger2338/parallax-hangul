const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// HTML에서 참조하는 파일만 배포한다. 나중에 읽는 완성형 가중치도 같은 규칙을 쓴다.
function buildSite(output) {
  const root = path.join(__dirname, '..');
  const versions = new Map();
  fs.mkdirSync(path.join(output, 'src'), { recursive: true });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const result = html.replace(
    /(src|href|data-weights)="(src\/[\w.-]+\.(?:js|css|svg))"/g,
    (_, attr, file) => {
      if (!versions.has(file)) {
        const data = fs.readFileSync(path.join(root, file));
        versions.set(file, createHash('sha256').update(data).digest('hex').slice(0, 16));
        fs.writeFileSync(path.join(output, file), data);
      }
      const url = attr + '="' + file + '?v=' + versions.get(file) + '"';
      // 전송 압축을 풀고 난 크기를 기준으로 다운로드 진행률을 계산한다.
      if (attr === 'data-weights')
        return url + ' data-bytes="' + fs.statSync(path.join(root, file)).size + '"';
      return url;
    },
  );
  fs.writeFileSync(path.join(output, 'index.html'), result);
}
module.exports = { buildSite };
if (require.main === module) buildSite('_site');
