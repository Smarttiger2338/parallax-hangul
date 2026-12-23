// 이슈 본문 형식을 바꾸면 기존 제출분도 읽을 수 있게 parse를 함께 수정한다.
const contribution = (() => {
  const repo = 'https://github.com/Smarttiger2338/parallax-hangul';
  const modes = { block: '완성형', jamo: '자모', binary: 'ㅁ · ㅇ' };
  const consent = '이 손글씨 한 장과 정답을 공개하고 PARALLAX 공동 학습에 사용하는 데 동의합니다.';

  const evaluationConsent =
    '제가 직접 쓴 글씨 한 장과 정답을 공개하고 PARALLAX의 인식률 평가에 사용하는 데 동의합니다.';

  function draft(kind, { label, data }, evaluation = false) {
    const title = '[PARALLAX] ' + (evaluation ? '평가 · ' : '') + modes[kind] + ' · ' + label;
    const body =
      (evaluation ? evaluationConsent : consent) +
      '\n\n```\nparallax-v1 ' +
      (evaluation ? 'test ' : '') +
      kind +
      ' ' +
      label +
      ' ' +
      data +
      '\n```';
    return { title, body, url: repo + '/issues/new?' + new URLSearchParams({ title, body }) };
  }

  function parse(issue) {
    if (
      issue.state !== 'open' ||
      issue.pull_request ||
      issue.user?.type !== 'User' ||
      !Number.isSafeInteger(issue.user.id) ||
      !Number.isSafeInteger(issue.number) ||
      typeof issue.body !== 'string' ||
      issue.body.length > 1100 ||
      issue.locked
    )
      return;
    const body = issue.body.trim().replaceAll('\r\n', '\n');
    const match = /^parallax-v1 (test )?(block|jamo|binary) ([가-힣ㄱ-ㅣ]) ([A-Za-z0-9+/=]+)$/m.exec(body);
    if (!match) return;
    const [, test, kind, label, data] = match,
      expected = draft(kind, { label, data }, !!test);
    if (issue.title !== expected.title || body !== expected.body) return;
    return { kind, label, data, evaluation: !!test, number: issue.number, author: issue.user.id };
  }

  function validShape(kind, x) {
    const n = Math.sqrt(x.length);
    let mass = 0,
      left = n,
      top = n,
      right = 0,
      bottom = 0;
    x.forEach((v, i) => {
      mass += v;
      if (v < 0.25) return;
      const col = i % n,
        row = (i / n) | 0;
      left = Math.min(left, col);
      top = Math.min(top, row);
      right = Math.max(right, col);
      bottom = Math.max(bottom, row);
    });
    const width = right - left + 1,
      height = bottom - top + 1;
    return (
      mass >= 14 &&
      mass < x.length * 0.63 &&
      Math.max(width, height) >= n * 0.6 &&
      Math.abs(left + right + 1 - n) <= 3 &&
      Math.abs(top + bottom + 1 - n) <= 3 &&
      (kind === 'jamo' || Math.min(width, height) >= 5)
    );
  }
  return { repo, modes, draft, parse, validShape };
})();
if (typeof module !== 'undefined') module.exports = contribution;
