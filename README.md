# 📚 나만의 영어 공부

뼈대 문장에 덩어리를 하나씩 붙여 영어 문장을 늘려 가는 **개인 학습 노트**예요.
매일 오전 8시에 오는 `Day N` 학습 카드(STEP 1 · STEP 2)를 이 사이트에서 직접 풀고,
정답과 비교하며 폰과 PC에서 이어서 봅니다.

- 주소: https://323wendy.github.io/my-english/
- 만든 사람: 문민아 님 / 만든 날: 2026-11-30

## 화면 구성

| 구역 | 내용 |
| --- | --- |
| 달력(첫 화면) | 이번 달 월간 달력. `<` `>`로 달 이동, 날짜를 누르면 그날 학습으로 들어가요. 완료한 날에는 스티커(⭐ 🐣 🌸 🔥 🍀 🎉 💜 ☀️) |
| 학습 화면 | 위 `← 캘린더로`로 돌아가기, Day 탭으로 Day 전환 |
| STEP 1 | 오늘의 뼈대 패턴 → 1단계는 늘 보이고 2~4단계는 접어 둠 → 유제 1·2·응용 (직접 쓰고 `정답 확인`) |
| STEP 2 | 실생활 응용 10문장 (어순 구조 + 힌트만 보고 영어로 쓰기) |
| 완료 | `완료로 표시`를 누르면 달력에 스티커가 붙고, `스티커 바꾸기`로 다른 스티커를 고를 수 있어요 |
| ☁️ | GitHub 토큰을 연결하면 `data/answers.json`에 답안·완료·스티커까지 자동 저장·동기화 |

## 폴더

```
index.html            화면
styles.css            스타일(파스텔·모바일 390px·데스크톱 대응)
app.js                화면 그리기 · 답안 저장(localStorage) · 진행률
sync.js               GitHub Contents API 동기화 (data/answers.json)
data/days.json        학습 내용 (Day별 STEP 1·2 + 모범 답안, 날짜 포함)
data/answers.json     내가 쓴 답안 · 완료 여부 · 스티커 (동기화 파일)
manifest.json, sw.js  PWA(홈 화면에 추가 · 오프라인)
```

## 새 Day 추가하는 법

1. `data/days.json`의 `days` 배열 끝에 Day 객체를 하나 더 넣습니다.
   ```json
   {
     "id": "day4", "day": 4, "unit": "Unit 4", "date": "2026-12-01",
     "title": "조동사 + 조건",
     "goal": "오늘의 목표 한 줄",
     "pattern": { "ko": "...", "parts": ["..."], "answer": "...",
                  "steps": [{ "n": 1, "label": "뼈대", "ko": "...", "hint": "...", "answer": "..." }],
                  "tip": "..." },
     "exercises": [{ "id": "day4-e1", "no": "유제 1", "ko": "...", "parts": ["..."],
                     "hints": [{ "label": "뼈대", "text": "..." }],
                     "point": "...", "answer": "..." }],
     "writing": [{ "id": "day4-w1", "no": 1, "ko": "...", "parts": ["..."],
                   "hint": "...", "answer": "..." }]
   }
   ```
2. `version`과 `updatedAt`을 올리고 커밋·푸시하면, 사이트를 열 때 새 Day가 나타납니다.
   (`sw.js`가 `data/days.json`을 네트워크 우선으로 받아요.)

### 날짜 규칙

- 모든 Day에는 `date`(`YYYY-MM-DD`)가 있어야 달력에 표시되고 그날로 들어갈 수 있어요.
- **새 학습은 평일(월~금)에만 추가합니다.** 토·일은 비워 두고, 달력 아래 안내처럼 “주말에는 밀린 평일 학습을 복습·보충”하는 날로 둬요. (이미 올라간 Day 1·2처럼 주말 날짜의 기록이 있으면 그대로 보입니다.)
- 한 날짜에 Day는 하나만 둡니다.

## 답안 동기화(☁️) 준비

1. 이 저장소(`323wendy/my-english`)가 있어야 해요. (공개·비공개 모두 가능)
2. GitHub → Settings → Developer settings → Personal access tokens에서 **repo** 권한 토큰을 만듭니다.
3. 폰과 PC에서 사이트의 `☁️`를 열고 토큰을 붙여 넣은 뒤 **연결 확인 및 지금 동기화**를 누릅니다.
4. 토큰은 각 기기 브라우저(localStorage)에만 저장되고, 답안 파일에는 들어가지 않아요.
   같은 문항을 두 기기에서 고치면 **나중에 고친 답**이 남고, 다른 문항의 답은 합쳐집니다.

`data/answers.json`에는 답안·완료 여부와 함께 달력 스티커가 저장돼요.

```json
{
  "answers": { "day3-e1": { "text": "…", "updatedAt": "…" } },
  "done":    { "day3": { "done": true, "updatedAt": "…" } },
  "stickers":{ "day3": { "sticker": "⭐", "updatedAt": "…" } }
}
```

## 참고

- `robots.txt`로 검색 노출을 막아 두었어요(`noindex`).
- 화면(`styles.css`·`app.js`·`index.html`)을 고쳐 올릴 때는 `sw.js`의 `CACHE` 이름(예: `english-v2` → `english-v3`)도 함께 올려 주세요. 그래야 폰에 저장된 예전 화면이 남지 않아요. (`data/days.json`은 네트워크 우선이라 이름을 올리지 않아도 새 Day가 바로 보여요. HTML 화면도 네트워크 우선으로 받습니다.)
- 답안은 이 기기에 먼저 저장되므로 토큰을 연결하지 않아도 그대로 쓸 수 있어요.
