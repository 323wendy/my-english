/* ============================================================
   나만의 영어 공부 — 화면과 저장
   · 탭 하나에서 Day를 바꿔 가며 STEP 1·2를 풀고,
     답안은 localStorage에 즉시 저장, 토큰을 연결하면 GitHub data/answers.json과 동기화.
   ============================================================ */
(function () {
  'use strict';

  var ANSWERS_KEY = 'my-english:answers:v1';
  var UI_KEY = 'my-english:ui:v1';
  var SYNC_FILE = 'data/answers.json';

  var state = {
    days: [],
    currentId: '',
    doc: { app: 'my-english', version: 1, updatedAt: '', answers: {}, done: {} },
    reveal: {},          /* 세션 동안만: 어떤 문항의 정답을 펼쳤는지 */
    patternOpen: false,  /* STEP 1 확장 설명(2~4단계)을 펼쳐 두었는지 */
    remoteSha: null,
    syncTimer: 0,
    saveTimer: 0,
    pushing: false,
    pushAgain: false,
    loaded: false
  };

  /* ---------- 작은 도우미 ---------- */
  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /* `백틱`을 <code>로, 줄바꿈은 그대로 */
  function rich(text) {
    var frag = document.createDocumentFragment();
    var parts = String(text == null ? '' : text).split('`');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (i % 2 === 1) {
        frag.appendChild(el('code', '', parts[i]));
      } else {
        frag.appendChild(document.createTextNode(parts[i]));
      }
    }
    return frag;
  }

  function nowISO() { return new Date().toISOString(); }

  function fmtDate(iso) {
    if (!iso) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return '';
    return Number(m[2]) + '/' + Number(m[3]);
  }

  function normalizeSentence(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[’‘`´]/g, "'")
      .replace(/[.!?,;:"“”()\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- 저장 ---------- */
  function normalizeDoc(d) {
    var out = {
      app: 'my-english',
      version: 1,
      updatedAt: (d && d.updatedAt) || '',
      answers: {},
      done: {}
    };
    var srcA = (d && d.answers) || {};
    Object.keys(srcA).forEach(function (k) {
      var v = srcA[k];
      if (v && typeof v === 'object' && typeof v.text === 'string') {
        out.answers[k] = { text: v.text, updatedAt: v.updatedAt || '' };
      } else if (typeof v === 'string') {
        out.answers[k] = { text: v, updatedAt: '' };
      }
    });
    var srcD = (d && d.done) || {};
    Object.keys(srcD).forEach(function (k) {
      var v = srcD[k];
      if (v && typeof v === 'object') {
        out.done[k] = { done: !!v.done, updatedAt: v.updatedAt || '' };
      } else {
        out.done[k] = { done: !!v, updatedAt: '' };
      }
    });
    return out;
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(ANSWERS_KEY);
      if (raw) return normalizeDoc(JSON.parse(raw));
    } catch (e) { /* noop */ }
    return normalizeDoc(null);
  }

  function saveLocal() {
    state.doc.updatedAt = nowISO();
    try {
      localStorage.setItem(ANSWERS_KEY, JSON.stringify(state.doc));
    } catch (e) {
      toast('이 브라우저에 저장하지 못했어요.');
    }
  }

  function loadUI() {
    try {
      var d = JSON.parse(localStorage.getItem(UI_KEY) || 'null') || {};
      if (typeof d.day === 'string') state.currentId = d.day;
      if (typeof d.patternOpen === 'boolean') state.patternOpen = d.patternOpen;
    } catch (e) { /* noop */ }
  }

  function saveUI() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ day: state.currentId, patternOpen: !!state.patternOpen }));
    } catch (e) { /* noop */ }
  }

  function getAnswer(key) {
    var rec = state.doc.answers[key];
    return rec && typeof rec.text === 'string' ? rec.text : '';
  }

  function setAnswer(key, text) {
    var prev = state.doc.answers[key];
    if ((prev && prev.text) === text && prev) return false;
    if (!text) {
      delete state.doc.answers[key];
    } else {
      state.doc.answers[key] = { text: text, updatedAt: nowISO() };
    }
    return true;
  }

  function isDone(dayId) {
    var rec = state.doc.done[dayId];
    return !!(rec && rec.done);
  }

  function setDone(dayId, done) {
    state.doc.done[dayId] = { done: !!done, updatedAt: nowISO() };
  }

  /* ---------- 두 기록 합치기 (문항별로 나중에 고친 답) ---------- */
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    var ta = Date.parse(a.updatedAt || '') || 0;
    var tb = Date.parse(b.updatedAt || '') || 0;
    if (ta === tb) return a;
    return ta > tb ? a : b;
  }

  function mergeDocs(localDoc, remoteDoc) {
    var merged = normalizeDoc(localDoc);
    var remote = normalizeDoc(remoteDoc);
    Object.keys(remote.answers).forEach(function (k) {
      merged.answers[k] = newer(merged.answers[k], remote.answers[k]);
    });
    Object.keys(remote.done).forEach(function (k) {
      merged.done[k] = newer(merged.done[k], remote.done[k]);
    });
    var tl = Date.parse(localDoc && localDoc.updatedAt || '') || 0;
    var tr = Date.parse(remote.updatedAt || '') || 0;
    merged.updatedAt = tr > tl ? remote.updatedAt : merged.updatedAt;
    return merged;
  }

  function sameDocs(a, b) {
    return JSON.stringify(normalizeDoc(a)) === JSON.stringify(normalizeDoc(b));
  }

  /* ---------- Day 데이터 ---------- */
  function currentDay() {
    for (var i = 0; i < state.days.length; i++) {
      if (state.days[i].id === state.currentId) return state.days[i];
    }
    return state.days[state.days.length - 1] || null;
  }

  function dayTotals(day) {
    if (!day) return { total: 0, filled: 0 };
    var total = (day.exercises || []).length + (day.writing || []).length;
    var filled = 0;
    (day.exercises || []).forEach(function (q) {
      if (getAnswer(q.id).trim()) filled++;
    });
    (day.writing || []).forEach(function (q) {
      if (getAnswer(q.id).trim()) filled++;
    });
    return { total: total, filled: filled };
  }

  /* ---------- Day 탭 ---------- */
  function renderDayStrip() {
    var strip = $('day-strip');
    strip.textContent = '';
    state.days.forEach(function (day) {
      var b = el('button', 'day-chip');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', day.id === state.currentId ? 'true' : 'false');
      b.dataset.day = day.id;

      var head = el('b');
      head.appendChild(document.createTextNode('Day ' + day.day));
      var check = el('span', 'chip-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      head.appendChild(check);
      b.appendChild(head);
      b.appendChild(el('small', '', day.unit + ' · ' + fmtDate(day.date)));

      if (isDone(day.id)) b.classList.add('done');
      if (!dayTotals(day).filled) b.classList.add('empty');

      b.addEventListener('click', function () {
        if (state.currentId === day.id) return;
        state.currentId = day.id;
        saveUI();
        renderDayStrip();
        renderDay();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      strip.appendChild(b);
    });
  }

  /* ---------- STEP 1 · 대표 패턴 ---------- */
  function stepItem(s) {
    var li = el('li');
    li.appendChild(el('span', 'step-n', String(s.n)));
    var body = el('div', 'step-body');
    body.appendChild(el('span', 's-label', s.label || ''));
    body.appendChild(el('span', 's-ko', s.ko || ''));
    if (s.hint) {
      var h = el('p', 'step-hint');
      h.appendChild(rich(s.hint));
      body.appendChild(h);
    }
    if (s.answer) body.appendChild(el('p', 'step-ans', s.answer));
    li.appendChild(body);
    return li;
  }

  function renderPattern(day) {
    var card = $('pattern-card');
    card.textContent = '';
    var p = day.pattern || {};
    var steps = p.steps || [];

    card.appendChild(el('span', 'pattern-label', '오늘의 뼈대 패턴'));
    card.appendChild(el('p', 'pattern-ko', p.ko || ''));

    var parts = el('div', 'parts-row');
    (p.parts || []).forEach(function (part) { parts.appendChild(el('span', 'part', part)); });
    card.appendChild(parts);

    if (p.answer) {
      var ans = el('p', 'pattern-answer');
      var tag = el('span', 'ans-tag', '완성 문장');
      ans.appendChild(tag);
      ans.appendChild(document.createTextNode(p.answer));
      card.appendChild(ans);
    }

    /* 1단계(핵심 뼈대)는 늘 보이고, 2~4단계 설명과 팁은 접어 둡니다.
       펼친 상태는 기기에 기억해 두어 다음에도 그대로 보여요. */
    if (steps.length) {
      var firstOl = el('ol', 'steps steps-first');
      firstOl.appendChild(stepItem(steps[0]));
      card.appendChild(firstOl);
    }

    var rest = steps.slice(1);
    if (rest.length || p.tip) {
      var more = document.createElement('details');
      more.className = 'pattern-more';

      var sum = document.createElement('summary');
      var sumLabel = rest.length > 1
        ? (rest[0].n + '~' + rest[rest.length - 1].n + '단계 · 덩어리 붙이기')
        : (rest.length ? (rest[0].n + '단계 · 덩어리 붙이기') : '한 걸음 더');
      sum.appendChild(el('span', '', sumLabel));
      var side = el('span', 'more-side', state.patternOpen ? '접기' : '펼치기');
      sum.appendChild(side);
      more.appendChild(sum);

      if (rest.length) {
        var ol = el('ol', 'steps');
        rest.forEach(function (s) { ol.appendChild(stepItem(s)); });
        more.appendChild(ol);
      }

      if (p.tip) {
        var tip = el('p', 'tip');
        tip.appendChild(rich(p.tip));
        more.appendChild(tip);
      }

      if (state.patternOpen) more.open = true;
      more.addEventListener('toggle', function () {
        state.patternOpen = more.open;
        side.textContent = more.open ? '접기' : '펼치기';
        saveUI();
      });

      card.appendChild(more);
    }
  }

  /* ---------- 문항 카드 ---------- */
  function buildQuestion(day, q, kind) {
    var key = q.id;
    var saved = getAnswer(key);
    var isWriting = kind === 'writing';

    var card = el('article', 'q-card');
    card.dataset.key = key;

    var head = el('div', 'q-head');
    var no = el('span', 'q-no', isWriting ? String(q.no) : (q.no || ''));
    if (!isWriting && String(q.no || '').length > 3) no.classList.add('wide');
    head.appendChild(no);
    head.appendChild(el('p', 'q-ko', q.ko || ''));
    card.appendChild(head);

    if (q.parts && q.parts.length) {
      var row = el('div', 'q-parts');
      q.parts.forEach(function (part, i) {
        if (i) row.appendChild(el('span', 'q-arrow', '→'));
        row.appendChild(el('span', 'q-part', part));
      });
      card.appendChild(row);
    }

    if (q.hints && q.hints.length) {
      var hints = el('div', 'q-hints');
      q.hints.forEach(function (h) {
        var line = el('p', 'q-hint');
        line.appendChild(el('b', '', h.label || '힌트'));
        line.appendChild(rich(h.text || ''));
        hints.appendChild(line);
      });
      card.appendChild(hints);
    } else if (q.hint) {
      var hints2 = el('div', 'q-hints');
      var line2 = el('p', 'q-hint');
      line2.appendChild(el('b', '', '힌트'));
      line2.appendChild(rich(q.hint));
      hints2.appendChild(line2);
      card.appendChild(hints2);
    }

    if (q.point) {
      var note = el('p', 'q-note');
      note.appendChild(el('b', '', '포인트 '));
      note.appendChild(rich(q.point));
      card.appendChild(note);
    }

    var input = document.createElement('textarea');
    input.className = 'answer-input';
    input.rows = 1;
    input.spellcheck = false;
    input.autocapitalize = 'sentences';
    input.placeholder = '영어 문장을 써 보세요';
    input.value = saved;
    input.setAttribute('aria-label', (q.ko || '') + ' — 영어 답안');
    card.appendChild(input);

    var foot = el('div', 'q-foot');
    var btn = el('button', 'answer-btn', '정답 확인');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    var flag = el('span', 'save-flag', saved ? '저장됨' : '');
    if (saved) flag.classList.add('saved');
    foot.appendChild(btn);
    foot.appendChild(flag);
    card.appendChild(foot);

    var box = el('div', 'answer-box');
    box.hidden = true;
    var ansLabel = el('span', 'ans-label', '모범 답안');
    box.appendChild(ansLabel);
    box.appendChild(el('p', 'ans-en', q.answer || ''));
    var cmp = el('span', 'cmp');
    cmp.hidden = true;
    box.appendChild(cmp);
    card.appendChild(box);

    function syncCompare() {
      var mine = input.value.trim();
      var cmpText = cmp.textContent;
      if (!mine || !q.answer) {
        cmp.hidden = true;
        return;
      }
      var same = normalizeSentence(mine) === normalizeSentence(q.answer);
      cmp.hidden = false;
      cmp.className = 'cmp' + (same ? '' : ' diff');
      cmp.textContent = same ? '내 답안과 같아요 ✓' : '표현이 조금 달라요 · 뜻이 통하면 괜찮아요';
      void cmpText;
    }

    function setReveal(open) {
      state.reveal[key] = !!open;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '정답 숨기기' : '정답 확인';
      card.classList.toggle('revealed', !!open);
      if (open) syncCompare();
    }

    btn.addEventListener('click', function () {
      setReveal(box.hidden);
    });

    if (state.reveal[key]) setReveal(true);

    function autoGrow() {
      input.style.height = 'auto';
      input.style.height = Math.max(42, input.scrollHeight) + 'px';
    }

    var pending = 0;
    input.addEventListener('input', function () {
      card.classList.toggle('filled', !!input.value.trim());
      autoGrow();
      if (box.hidden === false) syncCompare();
      clearTimeout(pending);
      pending = setTimeout(function () {
        var changed = setAnswer(key, input.value);
        if (changed) {
          removeEmptyDayKeys();
          saveLocal();
          scheduleSync();
        }
        flag.textContent = input.value.trim() ? '저장됨' : '';
        flag.classList.toggle('saved', !!input.value.trim());
        updateProgress();
        updateDayChipStates();
      }, 420);
    });

    input.addEventListener('blur', function () {
      clearTimeout(pending);
      var changed = setAnswer(key, input.value);
      if (changed) {
        removeEmptyDayKeys();
        saveLocal();
        scheduleSync();
        flag.textContent = input.value.trim() ? '저장됨' : '';
        flag.classList.toggle('saved', !!input.value.trim());
        updateProgress();
        updateDayChipStates();
      }
    });

    if (saved) card.classList.add('filled');
    setTimeout(autoGrow, 0);

    card._input = input;
    card._setReveal = setReveal;
    return card;
  }

  /* 빈 답안 키를 남기지 않아 다른 기기와 합칠 때 지운 답이 되살아나지 않게 해요. */
  function removeEmptyDayKeys() {
    Object.keys(state.doc.answers).forEach(function (k) {
      if (!state.doc.answers[k] || !String(state.doc.answers[k].text || '').trim()) {
        delete state.doc.answers[k];
      }
    });
  }

  /* ---------- Day 전체 그리기 ---------- */
  function renderDay() {
    var day = currentDay();
    if (!day) return;

    $('day-summary').textContent = 'Day ' + day.day + ' · ' + day.unit + ' — ' + day.title;
    $('step1-sub').textContent = day.goal || '오늘의 뼈대 패턴을 한 덩어리씩 늘려 봐요.';

    renderPattern(day);

    var exList = $('exercise-list');
    exList.textContent = '';
    (day.exercises || []).forEach(function (q) {
      exList.appendChild(buildQuestion(day, q, 'exercise'));
    });

    var wrList = $('writing-list');
    wrList.textContent = '';
    (day.writing || []).forEach(function (q) {
      wrList.appendChild(buildQuestion(day, q, 'writing'));
    });

    var allOpen = (day.writing || []).length > 0 && (day.writing || []).every(function (q) {
      return state.reveal[q.id];
    });
    var allBtn = $('toggle-all-answers');
    allBtn.textContent = allOpen ? '정답 모두 숨기기' : '정답 모두 보기';
    allBtn.setAttribute('aria-pressed', allOpen ? 'true' : 'false');

    var doneBtn = $('btn-done');
    var done = isDone(day.id);
    doneBtn.setAttribute('aria-pressed', done ? 'true' : 'false');
    $('btn-done-label').textContent = done ? '완료했어요' : '완료로 표시';
    $('finish-sub').textContent = done
      ? '완료로 표시했어요. Day 탭에 ✓가 남아 있어요.'
      : '다 써 봤으면 체크해 두세요. Day 탭에 ✓ 표시가 남아요.';

    updateProgress();
    updateDayChipStates();
  }

  function updateProgress() {
    var day = currentDay();
    if (!day) return;
    var t = dayTotals(day);
    var pct = t.total ? Math.round(t.filled / t.total * 100) : 0;
    $('progress-label').textContent = t.filled
      ? t.total + '문항 중 ' + t.filled + '개 작성' + (t.filled === t.total ? ' · 다 썼어요' : '')
      : '아직 쓴 답안이 없어요 (' + t.total + '문항)';
    $('progress-pct').textContent = pct + '%';
    var bar = $('progress-bar');
    bar.style.width = pct + '%';
    bar.classList.toggle('full', pct === 100);
    var track = bar.parentNode;
    if (track && track.setAttribute) track.setAttribute('aria-valuenow', String(pct));
  }

  function updateDayChipStates() {
    var chips = $('day-strip').querySelectorAll('.day-chip');
    Array.prototype.forEach.call(chips, function (chip) {
      var day = null;
      for (var i = 0; i < state.days.length; i++) {
        if (state.days[i].id === chip.dataset.day) day = state.days[i];
      }
      if (!day) return;
      var t = dayTotals(day);
      chip.classList.toggle('done', isDone(day.id));
      chip.classList.toggle('empty', !t.filled);
      var small = chip.querySelector('small');
      if (small) {
        small.textContent = day.unit + ' · ' + fmtDate(day.date)
          + (t.filled ? ' · ' + t.filled + '/' + t.total : '');
      }
    });
  }

  /* ---------- 동기화 ---------- */
  function syncStatusUI(st) {
    var dot = $('sync-dot');
    var dotBig = $('sync-dot-big');
    if (dot) dot.setAttribute('data-state', st.hasToken ? st.phase : 'local');
    if (dotBig) dotBig.setAttribute('data-state', st.hasToken ? st.phase : 'off');

    var title = $('sync-state-text');
    var detail = $('sync-state-detail');
    var msg = $('sync-msg');
    var unlink = $('sync-unlink');

    if (title) {
      if (!st.hasToken) title.textContent = '☁️ 동기화 미연결';
      else if (st.phase === 'syncing') title.textContent = '⏳ 동기화하는 중…';
      else if (st.phase === 'error') title.textContent = '⚠️ 동기화 확인 필요';
      else if (st.phase === 'synced') title.textContent = '✅ 동기화 연결됨';
      else title.textContent = '☁️ 토큰 저장됨';
    }
    if (detail) {
      if (!st.hasToken) {
        detail.textContent = '이 기기에만 저장하고 있어요.';
      } else if (st.phase === 'error') {
        detail.textContent = st.message || '연결을 다시 확인해 주세요.';
      } else if (st.lastSyncAt) {
        var d = new Date(st.lastSyncAt);
        var hh = String(d.getHours()).padStart(2, '0');
        var mm = String(d.getMinutes()).padStart(2, '0');
        detail.textContent = st.repo + ' · 마지막 동기화 ' + hh + ':' + mm;
      } else {
        detail.textContent = st.repo;
      }
    }
    if (msg) {
      msg.className = 'sync-msg' + (st.phase === 'error' ? ' error' : (st.phase === 'synced' ? ' ok' : ''));
      if (st.phase === 'error') msg.textContent = st.message || '';
      else if (st.phase === 'syncing') msg.textContent = '답안을 GitHub 저장소와 맞추는 중이에요.';
      else if (st.phase === 'synced') msg.textContent = '최신 답안으로 맞췄어요.';
      else msg.textContent = '';
    }
    if (unlink) unlink.hidden = !st.hasToken;
    var foot = $('foot-sync');
    if (foot) {
      foot.textContent = st.hasToken && st.phase !== 'error'
        ? '답안은 이 기기와 GitHub(' + st.repo + ')에 함께 저장돼요.'
        : '이 기기에 자동 저장돼요. ☁️를 연결하면 폰과 PC에서 이어서 볼 수 있어요.';
    }
  }

  function openSyncModal() {
    var cfg = window.EnglishSync ? window.EnglishSync.config() : null;
    $('sync-repo').value = (cfg && cfg.repo) || '323wendy/my-english';
    $('sync-token').value = '';
    $('sync-token').placeholder = cfg && cfg.hasToken ? '저장된 토큰 사용 중 (바꾸려면 새로 입력)' : 'ghp_… 또는 github_pat_…';
    $('sync-modal').hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function () { $('sync-repo').focus(); }, 60);
    if (window.EnglishSync) syncStatusUI(window.EnglishSync.status());
  }

  function closeSyncModal() {
    $('sync-modal').hidden = true;
    document.body.classList.remove('modal-open');
  }

  function pullAndMerge(sha) {
    return window.EnglishSync.fetchRemote().then(function (remote) {
      state.remoteSha = remote.sha || sha || null;
      if (remote.doc) {
        var merged = mergeDocs(state.doc, remote.doc);
        if (!sameDocs(merged, state.doc)) {
          state.doc = merged;
          saveLocal();
          renderDayStrip();
          renderDay();
        } else {
          state.doc = merged;
        }
      }
      return remote;
    });
  }

  function pushLocal() {
    if (!window.EnglishSync || !window.EnglishSync.config().hasToken) return Promise.resolve(false);
    if (state.pushing) {
      state.pushAgain = true;
      return Promise.resolve(false);
    }
    state.pushing = true;
    window.EnglishSync.setPhase('syncing', '');
    var body = JSON.stringify(state.doc, null, 2) + '\n';
    return window.EnglishSync.putRemote(body, state.remoteSha, '영어 공부 답안 업데이트')
      .then(function (res) {
        if (res && res.sha) state.remoteSha = res.sha;
        window.EnglishSync.setPhase('synced', '');
        return true;
      })
      .catch(function (err) {
        if (err && (err.status === 409 || err.status === 422)) {
          return pullAndMerge().then(function () {
            return window.EnglishSync.putRemote(JSON.stringify(state.doc, null, 2) + '\n', state.remoteSha, '영어 공부 답안 업데이트 (합침)')
              .then(function (res) {
                if (res && res.sha) state.remoteSha = res.sha;
                window.EnglishSync.setPhase('synced', '');
                return true;
              });
          });
        }
        throw err;
      })
      .then(function (ok) {
        state.pushing = false;
        if (state.pushAgain) {
          state.pushAgain = false;
          return pushLocal();
        }
        return ok;
      })
      .catch(function (err) {
        state.pushing = false;
        window.EnglishSync.setPhase('error', err.message || '동기화하지 못했어요.');
        return false;
      });
  }

  function scheduleSync() {
    if (!window.EnglishSync || !window.EnglishSync.config().hasToken) return;
    clearTimeout(state.syncTimer);
    state.syncTimer = setTimeout(function () { pushLocal(); }, 2200);
  }

  function connectSync() {
    if (!window.EnglishSync) return;
    var repo = $('sync-repo').value;
    var token = $('sync-token').value.trim();
    var cfg = window.EnglishSync.config();

    if (!token && !cfg.hasToken) {
      window.EnglishSync.setPhase('error', 'GitHub 토큰을 붙여 넣어 주세요.');
      return;
    }
    if (token) window.EnglishSync.setConfig({ token: token, repo: repo });
    else window.EnglishSync.setConfig({ repo: repo });

    window.EnglishSync.setPhase('syncing', '');
    window.EnglishSync.checkRepo()
      .then(function (info) {
        if (!info.canPush) {
          throw new Error('이 토큰으로는 저장소에 쓸 수 없어요. 토큰 권한(repo)을 확인해 주세요.');
        }
        return pullAndMerge();
      })
      .then(function () { return pushLocal(); })
      .then(function (ok) {
        if (ok) {
          $('sync-token').value = '';
          toast('☁️ 동기화 연결됐어요.');
          syncStatusUI(window.EnglishSync.status());
        }
      })
      .catch(function (err) {
        window.EnglishSync.setPhase('error', err.message || '연결하지 못했어요.');
        syncStatusUI(window.EnglishSync.status());
      });
  }

  /* ---------- 시작 ---------- */
  function bindUI() {
    $('btn-sync').addEventListener('click', openSyncModal);
    $('sync-close').addEventListener('click', closeSyncModal);
    $('sync-modal').addEventListener('click', function (e) {
      if (e.target === $('sync-modal')) closeSyncModal();
    });
    $('sync-connect').addEventListener('click', connectSync);
    $('sync-unlink').addEventListener('click', function () {
      if (!window.EnglishSync) return;
      window.EnglishSync.disconnect();
      state.remoteSha = null;
      syncStatusUI(window.EnglishSync.status());
      toast('연결을 해제했어요. 답안은 이 기기에 그대로 있어요.');
    });

    $('toggle-all-answers').addEventListener('click', function () {
      var day = currentDay();
      if (!day) return;
      var cards = $('writing-list').querySelectorAll('.q-card');
      var allOpen = (day.writing || []).every(function (q) {
        return state.reveal[q.id];
      });
      Array.prototype.forEach.call(cards, function (card) {
        if (card._setReveal) card._setReveal(!allOpen);
      });
      this.textContent = allOpen ? '정답 모두 보기' : '정답 모두 숨기기';
      this.setAttribute('aria-pressed', allOpen ? 'false' : 'true');
    });

    $('btn-done').addEventListener('click', function () {
      var day = currentDay();
      if (!day) return;
      var next = !isDone(day.id);
      setDone(day.id, next);
      saveLocal();
      scheduleSync();
      $('btn-done').setAttribute('aria-pressed', next ? 'true' : 'false');
      $('btn-done-label').textContent = next ? '완료했어요' : '완료로 표시';
      $('finish-sub').textContent = next
        ? '완료로 표시했어요. Day 탭에 ✓가 남아 있어요.'
        : '다 써 봤으면 체크해 두세요. Day 탭에 ✓ 표시가 남아요.';
      updateDayChipStates();
      if (next) toast('Day ' + day.day + ' 완료로 표시했어요.');
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('sync-modal').hidden) closeSyncModal();
    });

    window.addEventListener('online', function () {
      if (window.EnglishSync && window.EnglishSync.config().hasToken) pushLocal();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && window.EnglishSync && window.EnglishSync.config().hasToken) {
        pullAndMerge().then(function () {
          if (window.EnglishSync.status().phase !== 'syncing') window.EnglishSync.setPhase('synced', '');
        }).catch(function (err) {
          window.EnglishSync.setPhase('error', err.message || '');
        });
      }
    });
  }

  function showLoadError(err) {
    var main = $('main');
    main.textContent = '';
    var box = el('div', 'finish-card');
    var t = el('div', 'finish-text');
    t.appendChild(el('strong', '', '학습 내용을 불러오지 못했어요'));
    t.appendChild(el('p', '', '인터넷 연결을 확인하고 새로 고쳐 주세요. (' + (err && err.message ? err.message : '알 수 없는 오류') + ')'));
    box.appendChild(t);
    var btn = el('button', 'btn-soft', '다시 불러오기');
    btn.type = 'button';
    btn.addEventListener('click', function () { location.reload(); });
    box.appendChild(btn);
    main.appendChild(box);
    $('day-summary').textContent = 'Day 데이터를 불러오지 못했어요';
  }

  function start() {
    state.doc = loadLocal();
    loadUI();

    if (window.EnglishSync) {
      window.EnglishSync.init({ onStatus: syncStatusUI });
    }
    bindUI();

    fetch('data/days.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        state.days = (data && data.days) || [];
        if (!state.days.length) throw new Error('Day 데이터가 비어 있어요');
        var exists = state.days.some(function (d) { return d.id === state.currentId; });
        if (!exists) state.currentId = state.days[state.days.length - 1].id;
        state.loaded = true;
        renderDayStrip();
        renderDay();

        if (window.EnglishSync && window.EnglishSync.config().hasToken) {
          pullAndMerge().then(function () {
            window.EnglishSync.setPhase('synced', '');
          }).catch(function (err) {
            window.EnglishSync.setPhase('error', err.message || '');
          });
        }
      })
      .catch(function (err) {
        showLoadError(err);
        if (window.EnglishSync) syncStatusUI(window.EnglishSync.status());
      });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* noop */ });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
