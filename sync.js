/* ============================================================
   나만의 영어 공부 — GitHub 동기화 (통신 담당)

   · data/answers.json 만 읽고 씁니다.
   · 토큰은 이 브라우저(localStorage)에만 두고, 답안 파일이나 저장소에는 담지 않습니다.
   ============================================================ */
(function (root) {
  'use strict';

  var API = 'https://api.github.com';
  var DEFAULT_REPO = '323wendy/my-english';
  var FILE = 'data/answers.json';
  var BRANCH = 'main';
  var CFG_KEY = 'my-english:sync';

  var st = {
    token: '',
    repo: DEFAULT_REPO,
    branch: BRANCH,
    lastSyncAt: '',
    phase: 'off',        /* off | syncing | synced | error */
    message: ''
  };
  var hooks = {};

  function readCfg() {
    try {
      var d = JSON.parse(root.localStorage.getItem(CFG_KEY) || 'null') || {};
      if (typeof d.token === 'string') st.token = d.token;
      if (typeof d.repo === 'string' && d.repo) st.repo = d.repo;
      if (typeof d.lastSyncAt === 'string') st.lastSyncAt = d.lastSyncAt;
    } catch (e) { /* noop */ }
    return config();
  }

  function writeCfg() {
    try {
      root.localStorage.setItem(CFG_KEY, JSON.stringify({
        token: st.token,
        repo: st.repo,
        lastSyncAt: st.lastSyncAt
      }));
    } catch (e) { /* noop */ }
  }

  function config() {
    return { token: st.token, repo: st.repo, hasToken: !!st.token, lastSyncAt: st.lastSyncAt };
  }

  function setConfig(opts) {
    opts = opts || {};
    if (typeof opts.token === 'string') st.token = opts.token.trim();
    if (typeof opts.repo === 'string' && opts.repo.trim()) st.repo = normalizeRepo(opts.repo);
    writeCfg();
    return config();
  }

  function disconnect() {
    st.token = '';
    setPhase('off', '');
    writeCfg();
    return config();
  }

  function normalizeRepo(name) {
    return String(name || '')
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '') || DEFAULT_REPO;
  }

  function setPhase(phase, message) {
    st.phase = phase;
    st.message = message || '';
    if (phase === 'synced') st.lastSyncAt = new Date().toISOString();
    if (phase === 'synced' || phase === 'error') writeCfg();
    if (typeof hooks.onStatus === 'function') {
      try { hooks.onStatus(status()); } catch (e) { /* noop */ }
    }
  }

  function status() {
    return {
      phase: st.phase,
      message: st.message,
      repo: st.repo,
      hasToken: !!st.token,
      lastSyncAt: st.lastSyncAt
    };
  }

  function messageFor(code, data) {
    var api = (data && data.message) || '';
    if (code === 401) return 'GitHub 토큰이 올바르지 않거나 만료됐어요.';
    if (code === 403) {
      if (/rate limit/i.test(api)) return 'GitHub 요청 한도를 넘었어요. 잠시 뒤 다시 시도할게요.';
      return '이 토큰으로는 저장소에 쓸 수 없어요. 토큰 권한(repo)을 확인해 주세요.';
    }
    if (code === 404) return '저장소나 파일을 찾지 못했어요. 저장소 이름과 토큰 권한을 확인해 주세요.';
    if (code === 409 || code === 422) return '다른 기기에서 먼저 저장했어요. 최신 내용과 합쳐 다시 저장할게요.';
    if (code >= 500) return 'GitHub가 잠시 응답하지 않아요. 조금 뒤 다시 시도할게요.';
    return api || 'GitHub와 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
  }

  function request(method, url, body) {
    var target = /^https?:\/\//.test(url) ? url : API + url;
    var headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (st.token) headers['Authorization'] = 'Bearer ' + st.token;
    var opts = { method: method, headers: headers, mode: 'cors', cache: 'no-store', credentials: 'omit' };
    if (body) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(target, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error(messageFor(res.status, data));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }, function () {
      var err = new Error('인터넷에 연결하지 못했어요.');
      err.status = 0;
      throw err;
    });
  }

  function checkRepo() {
    return request('GET', '/repos/' + st.repo + '?_=' + Date.now()).then(function (repo) {
      repo = repo || {};
      if (repo.default_branch) st.branch = repo.default_branch;
      return {
        fullName: repo.full_name || st.repo,
        branch: st.branch,
        canPush: (repo.permissions || {}).push !== false,
        isPrivate: !!repo.private
      };
    });
  }

  function decodeB64(b64) {
    var s = String(b64 || '').replace(/\s+/g, '');
    if (!s) return '';
    var bin = root.atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function utf8ToBase64(text) {
    var bytes = new TextEncoder().encode(String(text || ''));
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return root.btoa(bin);
  }

  function fetchRemote() {
    var url = '/repos/' + st.repo + '/contents/' + FILE
      + '?ref=' + encodeURIComponent(st.branch) + '&_=' + Date.now();
    return request('GET', url).then(function (data) {
      var text = '';
      if (data && data.content) {
        try { text = decodeB64(data.content); } catch (e) { text = ''; }
      }
      var doc = null;
      if (text) { try { doc = JSON.parse(text); } catch (e) { doc = null; } }
      return { doc: doc, text: text, sha: (data && data.sha) || null, missing: !doc };
    }, function (err) {
      if (err.status === 404) return { doc: null, text: '', sha: null, missing: true };
      throw err;
    });
  }

  function putRemote(text, sha, message) {
    var body = {
      message: message || '영어 공부 답안 업데이트',
      content: utf8ToBase64(text),
      branch: st.branch || BRANCH
    };
    if (sha) body.sha = sha;
    return request('PUT', '/repos/' + st.repo + '/contents/' + FILE, body).then(function (res) {
      return { sha: (res && res.content && res.content.sha) || sha || null };
    });
  }

  function init(h) {
    hooks = h || {};
    readCfg();
    if (typeof hooks.onStatus === 'function') {
      try { hooks.onStatus(status()); } catch (e) { /* noop */ }
    }
    return status();
  }

  root.EnglishSync = {
    DEFAULT_REPO: DEFAULT_REPO,
    FILE: FILE,
    init: init,
    readCfg: readCfg,
    config: config,
    setConfig: setConfig,
    disconnect: disconnect,
    status: status,
    setPhase: setPhase,
    checkRepo: checkRepo,
    fetchRemote: fetchRemote,
    putRemote: putRemote,
    normalizeRepo: normalizeRepo
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
