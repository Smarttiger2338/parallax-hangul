# <img src="src/icon.svg" width="32" alt=""> PARALLAX

[17회차의 557번 글자](https://smarttiger2338.github.io/parallax-hangul/?epoch=17&id=556#binary)를 A는 **ㅁ**으로, B는 **ㅇ**으로 읽는다. [36회차](https://smarttiger2338.github.io/parallax-hangul/?epoch=36&id=556#binary)에는 둘의 답이 뒤바뀐다. 두 모델은 같은 가중치에서 출발했고, 학습할 때 그림을 본 순서만 다르다.

PARALLAX는 이 차이를 36회에 걸쳐 기록한다. 점을 하나 고르면 해당 글자의 입력 픽셀과 두 모델의 판정이 보인다. 아래 슬라이더로 회차를 앞뒤로 옮길 수 있다.

[손글씨 쓰기](https://smarttiger2338.github.io/parallax-hangul/#write-block) · [한글 11,172자](https://smarttiger2338.github.io/parallax-hangul/) · [자모 51종](https://smarttiger2338.github.io/parallax-hangul/#vol)

## 판정이 갈린 표본

| 실험 | 전체 | 1회차 | 36회차 |
| --- | ---: | ---: | ---: |
| 완성형 | 11,172 | 2,729 | 376 |
| 자음과 모음 | 2,040 | 233 | 8 |
| ㅁ과 ㅇ | 1,025 | 224 | 20 |

기본 설정에서 같은 합성 표본을 반복해서 측정했다. 두 모델이 똑같이 틀린 글자는 불일치에서 빠진다. 실제 손글씨의 인식률은 따로 측정하지 않았다.

## 내 글씨로 실험하기

**직접 그리기**에서 한 글자를 쓰고 **3D로 보기**를 누르면 두 선이 나타난다. 민트색은 A, 주황색은 B다. 보라색 테두리가 있는 회차에서 두 모델이 서로 다른 답을 골랐다.

정답을 입력하고 **두 모델 학습**을 누르면 같은 글씨를 학습 전후에 어떻게 읽었는지 비교할 수 있다. 직접 가르친 글씨는 브라우저의 **내 학습 기록**에 남는다.

**내 학습 기록 → 공동 학습**에서 한 장씩 골라 GitHub에 공개 이슈로 제출할 수 있다. 그림과 정답이 계정 이름과 함께 공개된다. 검사를 통과한 글씨는 다음 배포부터 모두의 손글씨 판정에 반영된다. 제출한 이슈를 닫으면 다음 학습에서 빠진다.

## 로컬 실행

저장소 루트에서 아래 명령을 실행한 뒤 [localhost:8796](http://localhost:8796/)을 연다. 공동 학습 데이터는 배포된 사이트에서 제공한다.

```sh
python3 -m http.server 8796 --bind 127.0.0.1
```

[실험 방법과 결과](docs/experiments.md) · [공동 학습 기준](docs/experiments.md#공동-학습-기준) · [테스트](docs/experiments.md#코드와-검증) · [배포 기록](https://github.com/Smarttiger2338/parallax-hangul/actions/workflows/pages.yml)
