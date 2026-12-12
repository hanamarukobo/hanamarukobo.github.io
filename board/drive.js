// Google ドライブに 控える・ドライブから 戻す（Web 版。2026-11-20 社長の 決定。Android の アプリにも 2026-11-27 に 足した）。
//   Android の アプリは WebView の 中で Google に ログインできないので、ネイティブの 小さな プラグイン（app/android の
//   DriveAuthPlugin.java。AuthorizationClient で drive.file の トークンを 取る）を 使う（make の auth）。Google の 仕組みが ない 端末
//   （プラグインが「使えない」と 言う）では 出さない。アプリは 窓なしで トークンを 取りなおせるので「つなぎ直す」は ほとんど 出ない。
//   QR で 置いた端末に つないだ ブラウザ・置いた端末に つないだ スマホ・localhost の 開発・見るだけの 画面では 出さない（Drive.on）。
//   家の 外から 見る（見るだけ。view.js）は Drive.canView（Web 版で ID が ある・アプリで プラグインが 使える）。
//   クライアント ID は config.js の googleClientId（Web 版の ビルド build-web.ps1 が 入れる）。空なら 機能ごと 出さない。ソースに ID を 書かない
//   - Google Identity Services の トークンモデル（https://accounts.google.com/gsi/client。設定の「おうちの人」を ひらいた とき・押した とき、
//     つないで いる 間は 起動した とき・設定を 開いた ときにも 読む）。トークンは メモリだけ（約1時間）。切れたら おうちの人が 押した
//     ついでに 取りなおす（makeAuto の nudge。設定を 開いた・「みました」）
//   - 範囲は drive.file だけ（この アプリが 作った ファイルだけ 触れる）。控えは 端末（ブラウザ）ごとに 1つの ファイル（2026-11-22 案 A。0.1.35）。
//     ブラウザが 自分の ファイルの id を おぼえ（drive:file）、自分の ファイルだけを 書きかえる（ドライブに 版の 履歴が のこる）。
//     ほかの 端末の ファイルは 上書きしない。ファイルには 中身の 目印（appProperties: 端末の 名前・子どもの 名前と 人数・記録の 日数・
//     いちばん 古い 日）を 付け、一覧は 目印だけで 出す（目印の ない 前の 版の ファイルは 中身を 読んで 数える）
//   - データは その人の ドライブと この ブラウザの あいだだけ。はなまる工房の サーバーには 送らない
//   画面は settings.js（「おうちの人」の 控える・戻す）。中身は datafile.js（書き出しと 同じ）。fetch と gsi は 差し替えられる（tools/dev/test-drive.mjs）
(function () {
  "use strict";

  var SCOPE = "https://www.googleapis.com/auth/drive.file";
  var GSI = "https://accounts.google.com/gsi/client";
  var FILES = "https://www.googleapis.com/drive/v3/files";
  var UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
  var NAME = "はなまるボードの控え.json";
  // ファイルの 名前は 作った 日時を 付ける（2026-11-30 社長。同じ 名前が いくつも 並ぶと 見分けられない）。例「はなまるボードの控え_2026-11-30_14-05-32.json」
  //   その 端末の 時刻。書きかえても 日時は かえない（作った ときの まま）
  // 2026-12-03 社長: 端末の 種類も 入れる（ドライブの 画面で どの 端末の ものか 分かる）。例「はなまるボードの控え_Android・アプリ_2026-12-03_00-19-35.json」。
  //   dev が 空なら 日時だけ（目印の ない 前の ファイル）。名前に 使えない 字と「_」は 落とす
  function fileName(ms, dev) {
    var d = new Date(ms), p = function (n) { return (n < 10 ? "0" : "") + n; };
    var kind = String(dev || "").replace(/[_\\\/:*?"<>|]/g, "").trim();
    return NAME.replace(/\.json$/, "_" + (kind ? kind + "_" : "") + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "_" +
      p(d.getHours()) + "-" + p(d.getMinutes()) + "-" + p(d.getSeconds()) + ".json");
  }
  // アプリが 付けた 名前か（前の 名前・日時だけ・端末＋日時）。おうちの人が かえた 名前は 触らない
  function autoName(name) {
    return name === NAME || /^はなまるボードの控え_(?:[^_]+_)?\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.json$/.test(String(name || ""));
  }
  // 片づけの 版。上がったら どの 端末でも 次の 控えで 1回だけ ほかの 端末の ファイルも 片づける（2: 端末の 種類を 名前に。2026-12-03）
  var TIDY_KEY = "drive:tidy", TIDY_VER = "2";
  // アプリが 作った 控えの しるし（名前を かえられても 見つける）
  var MARK_KEY = "hanamaru", MARK_VALUE = "backup";
  // 控えを 入れる フォルダ（2026-11-30 社長。マイドライブの いちばん 上に ファイルが ちらばらない ように）。しるしは hanamaru=folder。
  //   なければ 作る。名前を かえられても・ほかの 場所に 動かされても しるしで 見つける。いくつか あれば いちばん 古い もの
  var FOLDER = "はなまるボード", FOLDER_VALUE = "folder", FOLDER_MIME = "application/vnd.google-apps.folder";
  // この ブラウザの 控えの ファイルを フォルダに 入れた 印（フォルダの id）。前の 版で いちばん 上に 作った ファイルは、次の 控えで
  //   1回だけ フォルダに 動かし、名前も 作った 日時に する（ほかの 端末の 前の 名前の ファイルも。tidy）。そのあと おうちの人が ファイルを ほかへ 動かしても 動かし直さない
  var FOLDER_KEY = "drive:folder";
  // この ブラウザで 最後に 控えた 日時（ISO。自分の ファイルの ドライブの 更新日時）。ブラウザが 記録を 消すと これも 消える
  var LAST_KEY = "drive:last";
  var STALE_DAYS = 7;
  // つないで いる 印（"1"）。トークンは メモリだけ（2026-11-21 社長。ストレージに 置かない）なので、読みなおすと「切れた」に なる
  var LINK_KEY = "drive:link";
  // この ブラウザの 控えの ファイルの id（2026-11-22。なければ 次の 控えで 作って おぼえる）。前の 版の「drive:fresh」は もう 読まない
  var FILE_KEY = "drive:file";
  // この ブラウザの 控えの 中身（最後に 控えた ときの 人数・日数。設定に 出す）{ kn, days }
  var SUM_KEY = "drive:sum";
  // appProperties の 1組（キー＋値）の 上限（UTF-8 の バイト）。Google の 決まり
  var PROP_BYTES = 124;
  // つないだ Google アカウント（メールアドレス）。Google の 窓に 伝えて、アカウントを 選ぶ 画面を 出さない（2026-11-22。
  //   iPad に 2人ぶんの アカウントが あると 毎回 選ばされた）。この ブラウザの 中だけ。控えの ファイルには 入れない
  var WHO_KEY = "drive:who";
  // この 端末が 送った 中身の 目印（新しい 順に 3つ。2026-12-04）。送った あと 返事を 受け取れなかった（画面を 閉じた・読みなおした・
  //   通信が 切れた）とき、ドライブの 更新日時は すすむのに drive:last は 前の まま なので「ほかで 書きかえられた」と 取り違えて、自動の 控えが 止まって いた
  var SENT_MARKS = "drive:marks";
  var ABOUT = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";

  // 失敗は code を もった Error（画面は code で 文を えらぶ。Words.adult の driveErr…）
  //   cancel（Google の 画面を 閉じた）・popup（開けない）・denied（許可されない）・auth・load（gsi を 読めない）・
  //   nogms（アプリで Google の 仕組みが ない）・
  //   offline・full（ドライブが いっぱい）・busy（混んで いる）・broken（控えを 読めない）・http・
  //   expired（自動の 控えで トークンが ない・切れた。窓は 開かない。設定の「つなぎ直す」で 押して もらう）
  function fail(code, status) {
    var e = new Error(code);
    e.code = code;
    if (status) e.status = status;
    return e;
  }

  // ---- 中身の 目印（appProperties。2026-11-22）----
  // 端末の 名前を UA から（「iPad・Safari」「Android・Chrome」「Windows・Edge」）。o: { touch: 指の 数（iPad は Mac の UA で 来る）, standalone: ホーム画面の アプリ,
  //   app: はなまるボードの Android アプリ（「Android・アプリ」。2026-11-27） }
  function deviceName(ua, o) {
    ua = String(ua || "");
    o = o || {};
    var os = /iPad/.test(ua) || (/Macintosh/.test(ua) && o.touch > 1) ? "iPad"
      : /iPhone|iPod/.test(ua) ? "iPhone"
      : /Android/.test(ua) ? "Android"
      : /CrOS/.test(ua) ? "Chromebook"
      : /Windows/.test(ua) ? "Windows"
      : /Macintosh|Mac OS X/.test(ua) ? "Mac"
      : /Linux/.test(ua) ? "Linux" : "";
    var br = o.app ? "アプリ"
      : o.standalone ? "ホーム画面のアプリ"
      : /Edg(A|iOS)?\//.test(ua) ? "Edge"
      : /SamsungBrowser\//.test(ua) ? "Samsung Internet"
      : /OPR\/|OPiOS\//.test(ua) ? "Opera"
      : /Firefox\/|FxiOS\//.test(ua) ? "Firefox"
      : /Chrome\/|CriOS\//.test(ua) ? "Chrome"
      : /Safari\//.test(ua) ? "Safari" : "";
    return [os, br].filter(Boolean).join("・") || "ブラウザ";
  }
  // UTF-8 の バイト数
  function bytes(s) { return encodeURIComponent(s).replace(/%[0-9A-F]{2}/gi, "x").length; }
  // 1組が 上限に おさまる ように 値を 切る（切ったら …）
  function cut(key, value) {
    value = String(value == null ? "" : value);
    if (bytes(key) + bytes(value) <= PROP_BYTES) return value;
    var ch = Array.from(value);
    while (ch.length && bytes(key) + bytes(ch.join("") + "…") > PROP_BYTES) ch.pop();
    return ch.join("") + "…";
  }
  // データ（書き出しと 同じ 形）の 中身の まとめ { kids: 名前を「・」で, kn: 人数, days: 記録の 日数, from: いちばん 古い 日 }
  function summary(d) {
    var kids = d && Array.isArray(d.kids) ? d.kids : [];
    var keys = Object.keys((d && d.days && typeof d.days === "object" && d.days) || {}).filter(function (k) { return /^\d{4}-\d\d-\d\d$/.test(k); }).sort();
    return {
      kids: kids.map(function (k) { return String((k && k.name) || "").trim(); }).filter(Boolean).join("・"),
      kn: kids.length, days: keys.length, from: keys[0] || "",
    };
  }
  // 中身の 目印（長さ ＋ ハッシュ。送った ものと 同じかを 見るだけ）
  function markOf(text) {
    var a = 0x811c9dc5, b = 5381, s = String(text);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return s.length.toString(36) + "." + (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
  }
  // 書き出しの 中身が 同じか（書き出した 時刻と 欄の 順は 見ない）
  function same(a, b) { return plain(a) === plain(b); }
  function plain(d) {
    return JSON.stringify(d, function (k, v) {
      if (!v || typeof v !== "object" || Array.isArray(v)) return v;
      var o = {};
      Object.keys(v).sort().forEach(function (x) { if (v !== d || x !== "exportedAt") o[x] = v[x]; });
      return o;
    });
  }
  // a の 子ども・記録・おさいふが b に ぜんぶ 入って いるか（b で a を 書きかえても 何も なくならない）
  function within(a, b) {
    function ids(x, y) { return (x || []).every(function (i) { return (y || []).some(function (j) { return j.id === i.id; }); }); }
    if (!ids(a.kids, b.kids)) return false;
    return Object.keys(a.days || {}).every(function (d) {
      return Object.keys(a.days[d] || {}).every(function (kid) {
        var x = a.days[d][kid] || {}, y = ((b.days || {})[d] || {})[kid];
        return !!y && (!x.approved || !!y.approved) && (x.checks || []).every(function (t) { return (y.checks || []).indexOf(t) >= 0; }) &&
          Object.keys(x.counts || {}).every(function (t) { return ((y.counts || {})[t] || 0) >= x.counts[t]; });
      });
    }) && Object.keys(a.wallets || {}).every(function (kid) {
      return ids((a.wallets[kid] || {}).log, ((b.wallets || {})[kid] || {}).log);
    });
  }
  // ファイルに 付ける 目印（しるし ＋ 端末の 名前 ＋ まとめ）。名前が 長ければ 切る
  //   pre: ほかの 控えに 置きかえる 前に 控えた（一覧で「置きかえる前の控え」の 札。2026-11-22 案 D）
  function props(sum, dev, pre) {
    var p = {};
    p[MARK_KEY] = MARK_VALUE;
    p.dev = cut("dev", dev || "");
    if (sum) {
      p.kids = cut("kids", sum.kids);
      p.kn = String(sum.kn);
      p.days = String(sum.days);
      p.from = sum.from;
    }
    if (pre) p.pre = "1";
    return p;
  }
  // 目印から まとめを 読む（目印の ない 前の 版の ファイルは null）
  function fromProps(p) {
    if (!p || p.days === undefined || p.kn === undefined) return null;
    return { dev: p.dev || "", kids: p.kids || "", kn: Number(p.kn) || 0, days: Number(p.days) || 0, from: p.from || "", pre: p.pre === "1" };
  }

  // o: { clientId, fetch(url, init), loadGsi() → Promise<google>, storage: { get(k), set(k, v) }, now() → ミリ秒, device: 端末の 名前,
  //   auth: アプリの トークンの 取り方（nativeAuth。あれば gsi は 使わない）{ authorize(interactive) → Promise<トークン>, clear(トークン) → Promise } }
  function make(o) {
    var now = o.now || function () { return Date.now(); };
    var dev = o.device || "";
    var store = o.storage || { get: function () { return null; }, set: function () {} };
    var auth = o.auth || null;
    var tok = null;          // { value, exp }
    var client = null, gsi = null, pending = null;

    // gsi を 読んで、トークン クライアントも 先に 作って おく（押した ときに 同期で 窓を 開ける ように。tokenNow）。アプリは 何も しない
    function prepare() {
      if (auth) return Promise.resolve(true);
      return o.loadGsi().then(function (google) {
        try { ensureClient(google); return true; } catch (e) { return false; }
      }, function () { return false; });
    }
    function ensureClient(google) {
      if (client && gsi === google) return client;
      gsi = google;
      client = google.accounts.oauth2.initTokenClient({
        client_id: o.clientId,
        scope: SCOPE,
        callback: function (r) {
          var p = pending;
          pending = null;
          if (!p) return;
          if (!r || r.error || !r.access_token) return p.reject(fail(r && r.error === "access_denied" ? "denied" : "auth"));
          // 画面で ドライブの チェックを 外された とき
          var ok = google.accounts.oauth2.hasGrantedAllScopes;
          if (typeof ok === "function" && !ok(r, SCOPE)) return p.reject(fail("denied"));
          tok = { value: r.access_token, exp: now() + (Number(r.expires_in) || 3600) * 1000 };
          p.resolve(tok.value);
          remember(tok.value);
        },
        error_callback: function (e) {
          var p = pending;
          pending = null;
          if (!p) return;
          var t = e && e.type;
          p.reject(fail(t === "popup_closed" ? "cancel" : t === "popup_failed_to_open" ? "popup" : "auth"));
        },
      });
      return client;
    }
    // Google の 窓を 開く。requestAccessToken は この 呼び出しの 中で 同期で 呼ぶ（Promise の 中身は すぐ 動く）
    function request() {
      return new Promise(function (resolve, reject) {
        if (pending) pending.reject(fail("cancel"));
        var me = pending = { resolve: resolve, reject: reject };
        // Google の 画面が 閉じられたのに 知らせが 来ない ときに 待ちつづけない（2分）
        setTimeout(function () { if (pending === me) { pending = null; reject(fail("cancel")); } }, 120000);
        var who = account();
        client.requestAccessToken(who ? { prompt: "", login_hint: who, hint: who } : { prompt: "" });
      });
    }
    // 取れた トークンで、どの アカウントか（メールアドレス）を 聞いて おぼえる。失敗しても 控えには 関係ない
    function remember(t) {
      if (!o.remember) return;  // 本物の クライアントだけ（確かめの にせの fetch の 回数を かえない）
      Promise.resolve().then(function () {
        return o.fetch(ABOUT, { method: "GET", headers: { Authorization: "Bearer " + t } });
      }).then(function (r) {
        return r && r.ok ? r.json() : null;
      }).then(function (j) {
        var mail = j && j.user && j.user.emailAddress;
        if (mail) store.set(WHO_KEY, String(mail));
      }).catch(function () { /* おぼえられなくても よい（つぎも 選ぶ 画面が 出るだけ） */ });
    }
    function account() { return store.get(WHO_KEY) || ""; }

    function ready() { return !!tok && tok.exp - 60000 > now(); }
    // アクセストークン（1時間）。のこりが 1分を 切ったら 取りなおす。はじめては Google の 画面で 許可を もらう。
    //   { silent: true } は 窓を 開かない（自動の 控え。iPhone は 押して いない ときの 窓を 止める）→ なければ expired。
    //   アプリ（auth）は silent でも 許可済みなら 画面なしで 取れる（まだ 許可して いない・取り消された ときだけ expired）。
    //   fresh（true か { fresh: true }）: 401 の あと。アプリは 端末が おぼえた 古い トークンを 消して から 取りなおす
    function token(opt) {
      var silent = !!(opt && opt.silent), fresh = opt === true || !!(opt && opt.fresh);
      if (!fresh && ready()) return Promise.resolve(tok.value);
      var old = tok && tok.value;
      tok = null;
      if (auth) return nativeToken(!silent, fresh ? old : "");
      if (silent) return Promise.reject(fail("expired"));
      return o.loadGsi().catch(function () { throw fail("load"); }).then(function (google) {
        ensureClient(google);
        return request();
      });
    }
    // アプリ: プラグインに たのむ（interactive なら 許可の 画面を 出して よい）。端末の トークンは 約1時間なので 50分 使う（Google は 期限を 返さない）
    function nativeToken(interactive, stale) {
      return Promise.resolve(stale ? auth.clear(stale) : null).catch(function () { /* 消せなくても 取りなおす */ }).then(function () {
        return auth.authorize(interactive);
      }).then(function (t) {
        if (!t) throw fail("auth");
        tok = { value: t, exp: now() + 50 * 60000 };
        remember(t);
        return t;
      }, function (e) {
        var c = (e && e.code) || "auth";
        // 窓を 出さない ときに 許可が 要る（まだ・取り消された）→ expired（設定の「つなぎ直す」）
        if (!interactive && c !== "offline") throw fail("expired");
        throw fail(c);
      });
    }
    // 押した 処理の 中で そのまま（同期で）窓を 開いて 取りなおす（Safari は 押した 処理から 同期で 開いた 窓しか 許さない。
    //   token() は loadGsi().then の あとに 開くので 止められる 心配が ある）。gsi と クライアントが 先に できて いる（prepare の あと）
    //   ときだけ。できて いなければ null（何も しない）。アプリは 同期の 縛りが ないので token() と 同じ
    function tokenNow() {
      if (ready()) return Promise.resolve(tok.value);
      if (auth) return token();
      if (!client) return null;
      tok = null;
      return request();
    }

    // Drive の API。401（トークン切れ）は 1回だけ 取りなおして やりなおす（silent の ときは 窓を 開かず expired。
    //   アプリは silent でも 画面なしで 取りなおせるので やりなおす）
    function call(method, url, body, type, retried, silent) {
      return token(silent ? { silent: true, fresh: !!retried } : !!retried).then(function (t) {
        var h = { Authorization: "Bearer " + t };
        if (type) h["Content-Type"] = type;
        var init = { method: method, headers: h };
        if (body !== undefined) init.body = body;
        return Promise.resolve().then(function () { return o.fetch(url, init); }).catch(function () { throw fail("offline"); });
      }).then(function (r) {
        if (r.status === 401 && silent && !auth) { tok = null; throw fail("expired", 401); }
        // アプリは 古い トークンを token(fresh) が 端末から 消すので、ここでは 忘れない
        if (r.status === 401 && !retried) { if (!auth) tok = null; return call(method, url, body, type, true, silent); }
        if (r.status === 401 && silent) { tok = null; throw fail("expired", 401); }
        if (r.ok) {
          // ドライブと やりとり できたら、前の 失敗は 直った（空きが ない・読めない は 書けた とき だけ。trouble.js。2026-12-12）
          if (typeof window !== "undefined" && window.Trouble) window.Trouble.clear("DRIVE-", /\/upload\//.test(url) ? null : /-(full|broken)$/);
          return r;
        }
        if (r.status === 401) throw fail("auth", 401);
        if (r.status === 403 || r.status === 429) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            var why = (((j && j.error && j.error.errors) || [])[0] || {}).reason || "";
            throw fail(/quota/i.test(why) && /storage/i.test(why) ? "full" : /rate|limit/i.test(why) || r.status === 429 ? "busy" : "http", r.status);
          });
        }
        throw fail(r.status >= 500 ? "busy" : "http", r.status);
      });
    }

    // この ブラウザの 控えの ファイルの id（まだ なら ""）
    function mine() { return store.get(FILE_KEY) || ""; }
    // この ブラウザの 控えの 中身（最後に 控えた ときの { kn, days }。まだ なら null）
    function mineSum() {
      try { var s = JSON.parse(store.get(SUM_KEY) || "null"); return s && typeof s === "object" ? s : null; } catch (e) { return null; }
    }

    // アプリが 作った 控えの 一覧（ごみ箱は 見ない）。[{ id, at（ドライブの 更新日時 ISO）, mine（この 端末の）, dev, kids, kn, days, from, old }]。
    //   この 端末の ものを 先に、ほかは 新しい 順。中身は 目印（appProperties）だけで 出し、目印の ない 前の 版の ファイル（old）は
    //   中身を 読んで 数える（端末の 名前は 分からない ""）。こわれて 読めない ファイルは 出さない（ドライブには 残る）
    function list() {
      var q = "appProperties has { key='" + MARK_KEY + "' and value='" + MARK_VALUE + "' } and trashed = false";
      var url = FILES + "?q=" + encodeURIComponent(q) + "&spaces=drive&orderBy=" + encodeURIComponent("modifiedTime desc") +
        "&pageSize=100&fields=" + encodeURIComponent("files(id,modifiedTime,appProperties)");
      return call("GET", url).then(function (r) { return r.json(); }).then(function (j) {
        var me = mine();
        return Promise.all(((j && j.files) || []).map(function (f) {
          var e = { id: f.id, at: f.modifiedTime, mine: !!me && f.id === me, old: false };
          var s = fromProps(f.appProperties);
          if (s) return assign(e, s);
          return read(f.id).then(function (d) {
            return assign(assign(e, summary(d)), { dev: "", old: true });
          }, function (err) {
            if (err && err.code === "broken") return null;
            throw err;
          });
        }));
      }).then(function (a) {
        return a.filter(Boolean).sort(function (x, y) {
          return x.mine !== y.mine ? (x.mine ? -1 : 1) : Date.parse(y.at) - Date.parse(x.at);
        });
      });
    }
    function assign(a, b) { for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; return a; }

    // 控える。text は 書き出しと 同じ 中身（datafile.js の text）。この ブラウザの ファイル（drive:file）だけを 書きかえる。
    //   なければ（はじめて・ごみ箱に 入った・消された）新しく 作って おぼえる。ほかの 端末の ファイルは 書きかえない。
    //   自分の ファイルが 自分の 知らない 時刻に 書きかえられて いた（ドライブの 更新日時 > drive:last）ときは:
    //     opts.auto（自動）は 止めて { held: "other", file } を かえす（窓も 開かない）。
    //     手で 控える ときは、書きかえた 内容を 残して 別の ファイルを 作り、そちらを おぼえる。
    //     ただし ドライブの 中身が 自分の 送った もの（drive:marks）なら 自分の もの（wrote。2026-12-04）
    //   opts.apart: 別の ファイルを 作り、おぼえない（「このデータを使う」で この 端末の 控えを 選んだ ときに、いまの 内容を 残す）
    //   opts.pre: 置きかえる 前の 控え（目印に pre）。ふつうの 控えで 書きかえる ときは pre を 消す（PATCH の 目印は 足し合わせなので
    //     null で 消す。置きかえを やめた あとに 札が 残らない ように）
    function backup(text, opts) {
      opts = opts || {};
      var auto = !!opts.auto, id = opts.apart ? "" : mine();
      var sum = null;
      try { sum = summary(JSON.parse(text)); } catch (e) { /* 目印なしで 控える */ }
      var meta = props(sum, dev, !!opts.pre);
      var look = !id ? Promise.resolve(null) :
        call("GET", FILES + "/" + encodeURIComponent(id) + "?fields=" + encodeURIComponent("id,name,modifiedTime,createdTime,trashed,parents"), undefined, undefined, false, auto)
          .then(function (r) { return r.json(); }, function (e) { if (e && e.status === 404) return null; throw e; });
      return look.then(function (f) {
        if (f && f.trashed) f = null;
        if (f) {
          var me = last();
          if (me && Date.parse(f.modifiedTime) > Date.parse(me)) {
            return wrote(f.id, text, auto).then(function (ok) {
              if (ok) { store.set(LAST_KEY, f.modifiedTime); return put(f); }
              return auto ? { held: "other", file: { id: f.id, at: f.modifiedTime } } : put(null);
            });
          }
        }
        return put(f);
      });
      // f: 書きかえる ファイル（null なら 新しく 作る）
      function put(f) {
        if (f && !opts.pre) meta.pre = null;
        // 作る ときは フォルダの 中に。この ブラウザで はじめて フォルダを 使う とき（drive:folder が ない）は、前の 版の
        //   ファイルを 1回だけ 片づける（自分の ファイルは この PATCH で、ほかの 端末の ものは あとの tidy で）
        var first = !opts.apart && !store.get(FOLDER_KEY), placed = "";
        var sweep = !opts.apart && store.get(TIDY_KEY) !== TIDY_VER;
        return (!f || first || sweep ? folder(auto) : Promise.resolve("")).then(function (dir) {
          placed = dir;
          if (!opts.apart) addMark(text);
          if (!f) return send("POST", UPLOAD, { name: fileName(now(), dev), mimeType: "application/json", appProperties: meta, parents: [dir] }, text, auto, "");
          var m = { appProperties: meta }, q = "";
          if (first) {
            var ps = f.parents || [];
            if (ps.indexOf(dir) < 0) q = "&addParents=" + encodeURIComponent(dir) + (ps.length ? "&removeParents=" + encodeURIComponent(ps.join(",")) : "");
          }
          // アプリが 付けた 名前なら、端末の 種類と 作った 日時の 名前に（前の 名前・日時だけ の 名前も。おうちの人が かえた 名前は そのまま）
          if (autoName(f.name) && f.createdTime) {
            var want = fileName(Date.parse(f.createdTime), dev);
            if (f.name !== want) m.name = want;
          }
          return send("PATCH", UPLOAD + "/" + encodeURIComponent(f.id), m, text, auto, q);
        }).then(function (r) { return r.json(); }).then(function (j) {
          var at = (j && j.modifiedTime) || new Date(now()).toISOString();
          if (!opts.apart) {
            if (first || !f) store.set(FOLDER_KEY, placed);
            store.set(FILE_KEY, (j && j.id) || "");
            store.set(LAST_KEY, at);
            store.set(SUM_KEY, sum ? JSON.stringify({ kn: sum.kn, days: sum.days }) : "");
          }
          var res = { id: j && j.id, at: at, created: !f };
          if (!first && !sweep) return res;
          return tidy(placed, res.id, auto).then(function () { store.set(TIDY_KEY, TIDY_VER); return res; });
        });
      }
    }
    function marks() { return (store.get(SENT_MARKS) || "").split(" ").filter(Boolean); }
    function addMark(text) {
      var m = markOf(text);
      store.set(SENT_MARKS, [m].concat(marks().filter(function (x) { return x !== m; })).slice(0, 3).join(" "));
    }
    // 知らない 時刻に 書きかわって いた 自分の ファイルが、この 端末の 送った ものか。
    //   目印を まだ 持たない（〜0.1.46 で 止まった）家は、ドライブの 中身が いまの 記録に ぜんぶ 入って いれば 自分の もの と みる
    function wrote(id, text, silent) {
      return call("GET", FILES + "/" + encodeURIComponent(id) + "?alt=media", undefined, undefined, false, silent).then(function (r) { return r.text(); }).then(function (t) {
        var m = marks();
        if (m.length) return m.indexOf(markOf(t)) >= 0;
        try { return within(JSON.parse(t), JSON.parse(text)); } catch (e) { return false; }
      });
    }
    // 前の 版（〜0.1.40）で マイドライブの いちばん 上に「はなまるボードの控え.json」の 名前で 作った 控えを、フォルダに 入れて
    //   作った 日時の 名前に する（2026-11-30 社長。ほかの 端末の ファイルも。中身・目印は かえない）。更新日時は もとの まま
    //   送る（かえると、その 端末が「ほかで 書きかえられた」と 思って 自動の 控えを 止める）。失敗しても 控えは 済んで いるので だまって 終わる
    function tidy(dir, skip, silent) {
      var q = "appProperties has { key='" + MARK_KEY + "' and value='" + MARK_VALUE + "' } and trashed = false";
      var url = FILES + "?q=" + encodeURIComponent(q) + "&spaces=drive&pageSize=100&fields=" + encodeURIComponent("files(id,name,parents,createdTime,modifiedTime,appProperties)");
      // 名前を 付け直すのは アプリが 付けた 名前だけ（端末の 種類は その ファイルの 目印から）。いちばん 上に ある 前の 名前の ものは フォルダへも
      var want = function (f) { return fileName(Date.parse(f.createdTime || f.modifiedTime), (f.appProperties || {}).dev); };
      return call("GET", url, undefined, undefined, false, silent).then(function (r) { return r.json(); }).then(function (j) {
        var old = ((j && j.files) || []).filter(function (f) { return f.id !== skip && autoName(f.name) && f.name !== want(f); });
        return old.reduce(function (p, f) {
          return p.then(function () {
            var move = f.name === NAME;
            var ps = move ? (f.parents || []).filter(function (x) { return x !== dir; }) : [];
            var u = FILES + "/" + encodeURIComponent(f.id) + "?fields=id" +
              (move && (f.parents || []).indexOf(dir) < 0 ? "&addParents=" + encodeURIComponent(dir) : "") +
              (ps.length ? "&removeParents=" + encodeURIComponent(ps.join(",")) : "");
            var meta = { name: want(f), modifiedTime: f.modifiedTime };
            return call("PATCH", u, JSON.stringify(meta), "application/json; charset=UTF-8", false, silent).catch(function () { return null; });
          });
        }, Promise.resolve());
      }).catch(function () { return null; });
    }
    // 中身と 目印を いっしょに 送る（作る: POST・書きかえる: PATCH。どちらも multipart）
    function send(method, url, meta, text, silent, extra) {
      var b = "hanamaru-" + now().toString(36) + Math.random().toString(36).slice(2);
      var body = "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
        "\r\n--" + b + "\r\nContent-Type: application/json\r\n\r\n" + text + "\r\n--" + b + "--";
      return call(method, url + "?uploadType=multipart&fields=" + encodeURIComponent("id,modifiedTime") + (extra || ""), body, "multipart/related; boundary=" + b, false, silent);
    }
    // 控えを 入れる フォルダの id（しるしで 探し、なければ 作る）。ごみ箱の フォルダは 見ない
    function folder(silent) {
      var q = "appProperties has { key='" + MARK_KEY + "' and value='" + FOLDER_VALUE + "' } and mimeType = '" + FOLDER_MIME + "' and trashed = false";
      var url = FILES + "?q=" + encodeURIComponent(q) + "&spaces=drive&orderBy=createdTime&pageSize=1&fields=" + encodeURIComponent("files(id)");
      return call("GET", url, undefined, undefined, false, silent).then(function (r) { return r.json(); }).then(function (j) {
        var f = ((j && j.files) || [])[0];
        if (f && f.id) return f.id;
        var meta = { name: FOLDER, mimeType: FOLDER_MIME, appProperties: {} };
        meta.appProperties[MARK_KEY] = FOLDER_VALUE;
        return call("POST", FILES + "?fields=id", JSON.stringify(meta), "application/json; charset=UTF-8", false, silent)
          .then(function (r) { return r.json(); }).then(function (n) { return n.id; });
      });
    }

    // 一覧で 選んだ 控えの データを 使う（2026-11-22 案 A。どの 操作でも データを 消さない）。
    //   sel: list() の 1つ。h: { text() → Promise<いまの 書き出しの 中身>, hasRecords: この 端末に 記録が ある,
    //     apply(data) → Promise<読みこんだら true> }
    //   ① 選んだ 控えを 読む ② この 端末に 記録が あれば、先に この 端末の ファイルに 控える（選んだのが この 端末の 控えで、
    //   いまの 中身が その 控えと ちがえば、別の ファイルに 残す）。控えられなければ 読みこまない（code を もった Error、e.kept = false）。
    //   ちがうかは 中身で 見る。印（dirty）は「つなぐのを やめる」で 消え、やめて いる 間は 付かないので、いまの 記録が 残らず 消えて いた（2026-12-04）
    //   ③ 読みこむ ④ ほかの 端末の 控えを 使ったら、おぼえた id を 外す（外さないと 次の 控えで 置きかえる 前の 控えを 上書きする。
    //   次の 控えは 新しい ファイル）。この 端末の 控えを 使ったら、その 控えを 最後に 控えた ものに する
    function useFile(sel, h) {
      var own = !!sel && sel.id === mine();
      var data;
      return read(sel.id).then(function (d) {
        data = d;
        if (!h.hasRecords) return null;
        return Promise.resolve().then(h.text).then(function (text) {
          if (own && same(JSON.parse(text), data)) return null;
          return backup(text, own ? { apart: true, pre: true } : { pre: true });
        }).catch(function (e) {
          var x = e && e.code ? e : fail("http");
          x.kept = false;
          throw x;
        });
      }).then(function (kept) {
        return Promise.resolve(h.apply(data)).then(function (ok) {
          if (!ok) return null;
          if (own) {
            store.set(LAST_KEY, sel.at);
            var s = summary(data);
            store.set(SUM_KEY, JSON.stringify({ kn: s.kn, days: s.days }));
          } else detach();
          return { kept: kept };
        });
      });
    }
    // この ブラウザの 控えの ファイルを 外す（ファイルは ドライブに 残る。次の 控えは 新しい ファイル）
    function detach() {
      store.set(FILE_KEY, "");
      store.set(LAST_KEY, "");
      store.set(SUM_KEY, "");
    }

    // 控えの 中身（はなまるボードの データ）。戻すのは 画面（datafile.js の apply → /api/parent/import）
    function read(id) {
      return call("GET", FILES + "/" + encodeURIComponent(id) + "?alt=media").then(function (r) { return r.text(); }).then(function (t) {
        var d;
        try { d = JSON.parse(t); } catch (e) { throw fail("broken"); }
        if (!d || !Array.isArray(d.kids) || !d.days || typeof d.days !== "object") throw fail("broken");
        return d;
      });
    }

    // この ブラウザで 最後に 控えた 日時（ISO）。まだ なら null
    function last() {
      var v = store.get(LAST_KEY);
      return v && !isNaN(Date.parse(v)) ? v : null;
    }
    // 控えてから 7日を すぎたか（まだ 控えて いない ときは false。すすめるのは 設定の 中だけ）
    function stale() {
      var v = last();
      return !!v && now() - Date.parse(v) > STALE_DAYS * 86400000;
    }

    // つないで いるか（つないで はじめた・控えた・戻した）。トークンが 切れても つないだ まま（「つなぎ直す」を 出す）
    function linked() { return store.get(LINK_KEY) === "1"; }
    function setLinked(v) { store.set(LINK_KEY, v ? "1" : ""); }
    // つなぐのを やめる: Google の 許可を 取り消して（できれば）、印を 消す。控えの ファイルは ドライブに 残る
    function unlink() {
      var t = tok && tok.value;
      tok = null;
      setLinked(false);
      store.set(WHO_KEY, "");
      // アプリ: 端末が おぼえた トークンを 消す（Google の 許可は 残る。外すのは Google アカウントの「サードパーティの アクセス」から）
      if (auth) { if (t) Promise.resolve().then(function () { return auth.clear(t); }).catch(function () { /* 消せなくても 印は 消えて いる */ }); return; }
      var o2 = gsi && gsi.accounts && gsi.accounts.oauth2;
      if (t && o2 && typeof o2.revoke === "function") { try { o2.revoke(t, function () {}); } catch (e) { /* 取り消せなくても 印は 消えて いる */ } }
    }
    // トークンを 忘れる（確かめの 道具で「切れた」形を 作る）
    function forget() { tok = null; }

    return { prepare: prepare, token: token, tokenNow: tokenNow, ready: ready, list: list, backup: backup, read: read, useFile: useFile, detach: detach,
      mine: mine, mineSum: mineSum, device: function () { return dev; }, last: last, stale: stale,
      linked: linked, setLinked: setLinked, account: account, unlink: unlink, forget: forget,
      // アプリ（窓なしで 取りなおせる。自動の 控えは トークンが 切れて いても 試す）
      canSilent: !!auth };
  }

  // アプリの プラグイン（app/android の DriveAuthPlugin.java。名前 HanamaruDriveAuth）を make の auth の 形に する。
  //   プラグインの 失敗の code: need（許可の 画面が 要る）・cancel・denied・offline・nogms・auth
  function nativeAuth(p) {
    return {
      authorize: function (interactive) {
        return Promise.resolve().then(function () { return p.authorize({ interactive: !!interactive }); }).then(function (r) {
          return r && r.accessToken;
        }, function (e) {
          var c = e && e.code;
          throw fail(c === "cancel" || c === "denied" || c === "offline" || c === "nogms" ? c : c === "need" ? "expired" : "auth");
        });
      },
      clear: function (t) { return Promise.resolve().then(function () { return p.clear({ token: t }); }); },
    };
  }

  // ---- 自動で 控える（つないで いる 間。2026-11-21 社長）----
  //   o: { client() → make の 組, text() → Promise<書き出しの 中身>, hasRecords() → bool, storage, now(), timer: { set(fn, ms), clear(id) } }
  //   changed()（保存の たび）→ 最後の 変更から 20秒 静かに なったら 1回。続く ときは 最初の 変更から 2分で 1回（秒数は 推測。実物で 調整）。
  //   窓は 開かない（token silent）。トークンが なければ「expired」で 待つ（設定の「つなぎ直す」）。
  //   status: "" | "expired" | "held-other" | "full" | "offline" | "busy"（held と full は 押して もらう まで 止める）。
  //   held-other は この 端末の ファイルが 自分の 知らない 時刻に 書きかえられた ときだけ（2026-11-22。前の 版の held-ask は 読んだら 外す）
  //   押した ついでの 取りなおし（nudge）は 同じ 窓を 何度も 出さない ように 3分 あける（推測。実物で 調整）
  //   アプリ（2026-11-27。家の 外から 見る ための 写し）: 最後の 変更から 5分 静かに なったら 置く。置くのは 多くても 30分に 1回
  //   （o.quiet・o.maxWait・o.minGap。社長「頻度が 増えると 怖い。見るだけなら 頻繁で なくて いい」。置いた 端末は 一日中 ついて いるので 待っても 送れる）。
  //   前に 置いた 時刻は drive:sent（読みなおしても 30分を 守る）。
  //   窓なしで トークンを 取れる（client().canSilent）ので、切れて いても 試す。nudge は 窓も 一言も 出さずに 取りなおすだけ
  var QUIET = 20000, MAX_WAIT = 120000, BUSY_WAIT = [60000, 300000, 900000], NUDGE_GAP = 180000;
  var APP_QUIET = 300000, APP_MAX_WAIT = 1800000, APP_MIN_GAP = 1800000;
  var LONGEST = 1800000;   // 待つのは 長くても 30分（時計が ずれて いて、とても 長い 待ちに ならない ように）
  var DIRTY_KEY = "drive:dirty", HELD_KEY = "drive:held", SENT_KEY = "drive:sent";
  function makeAuto(o) {
    var now = o.now || function () { return Date.now(); };
    var quiet = o.quiet || QUIET, maxWait = o.maxWait || MAX_WAIT, minGap = o.minGap || 0;
    var store = o.storage;
    var timer = o.timer || { set: function (f, ms) { return setTimeout(f, ms); }, clear: function (id) { clearTimeout(id); } };
    var waiting = null, running = false, again = false, busyN = 0, heldAt = "", seq = 0, startedAt = 0;
    var status = store.get(HELD_KEY) || "", subs = [];
    // 開きなおした ときは、止まって いた（held-other）わけを 1回だけ 見なおす（自分の 書いた ものだった 家が 動き出す ように。2026-12-04）
    var review = status === "held-other";
    // 前の 版（〜0.1.34）の「まだ 控えて いない 端末で 控えが ある」止め。いまは 端末ごとの ファイルに 作るので 止めない
    if (status === "held-ask") { status = ""; store.set(HELD_KEY, ""); }

    function stopped() { return !review && /^(held-|full)/.test(status); }
    function dirtySince() { var v = Number(store.get(DIRTY_KEY)); return v > 0 ? v : 0; }
    // 前に 置いてから minGap たつまでの のこり（ミリ秒。0 なら いま 置いて よい）
    //   置いた 時刻が 先に なって いる（時計が すすんで いて 直った）ときは 待たない（その 日まで 止まって いた。2026-12-04）
    function gapLeft() { var v = Number(store.get(SENT_KEY)), t = now(); return minGap && v > 0 && v <= t ? Math.max(0, v + minGap - t) : 0; }
    function emit() { subs.forEach(function (f) { try { f(status); } catch (e) { /* 画面の 失敗で 止めない */ } }); }
    function set(s) {
      if (s === status) return;
      status = s;
      store.set(HELD_KEY, /^(held-|full)/.test(s) ? s : "");
      emit();
    }
    function schedule(ms) {
      if (waiting !== null) timer.clear(waiting);
      waiting = timer.set(function () { waiting = null; return run(); }, Math.max(0, Math.min(ms, LONGEST)));
    }
    function changed() {
      seq++;
      if (!o.client().linked()) return;
      var t = now(), first = dirtySince();
      if (!first) { first = t; store.set(DIRTY_KEY, String(t)); }
      if (running) again = true;
      if (!stopped()) schedule(Math.max(Math.min(quiet, first + maxWait - t), gapLeft()));
      emit();
    }
    // いま 控える（隠れた・つながった・つなぎ直した とき・間引きの 時間が 来た とき）。
    //   force: おうちの人が 押した（つなぎ直す）ときは 30分を 待たない
    function run(force) {
      var c = o.client();
      if (!c.linked() || !dirtySince() || stopped()) return Promise.resolve(status);
      if (running) { again = true; return Promise.resolve(status); }
      if (!force && gapLeft()) { schedule(gapLeft()); return Promise.resolve(status); }
      if (!o.hasRecords()) { store.set(DIRTY_KEY, ""); emit(); return Promise.resolve(status); }   // 空の 内容は 送らない
      if (!c.ready() && !c.canSilent) { set("expired"); emit(); return Promise.resolve(status); }
      running = true;
      startedAt = now();
      again = false;
      return Promise.resolve().then(o.text).then(function (text) {
        return c.backup(text, { auto: true });
      }).then(function (r) {
        running = false;
        busyN = 0;
        review = false;
        if (r && r.held) { heldAt = (r.file && r.file.at) || ""; set("held-" + r.held); return status; }
        store.set(SENT_KEY, String(now()));
        // 控えて いる 間に また 変わったら、もう 1回
        if (again) { again = false; store.set(DIRTY_KEY, String(now())); schedule(Math.max(quiet, gapLeft())); }
        else store.set(DIRTY_KEY, "");
        set("");
        emit();
        return status;
      }, function (e) {
        running = false;
        again = false;
        var k = e && e.code;
        // offline: つながった 知らせ（online）は 家の Wi-Fi の 先だけ 切れた ときは 来ないので、混んで いる ときと 同じ 間隔で 送り直す（2026-12-04）
        if (k === "offline" || k === "busy" || k === "http") { set(k === "offline" ? "offline" : "busy"); schedule(BUSY_WAIT[Math.min(busyN++, BUSY_WAIT.length - 1)]); }
        else if (k === "full") { review = false; set("full"); }
        else set("expired");
        return status;
      });
    }
    // 止まって いた 控えを 戻した・上書きした あと
    function clearHeld() { review = false; set(""); }
    // 戻した あとは 控えて いない 変更は ない（戻した 内容が ドライブの 控えと 同じ）
    //   since: 手で 控えた ときの、中身を 取る 前の rev()。そのあとに 変わって いたら 印を 残して もう 1回 控える（2026-12-04）
    function clearDirty(since) {
      if (waiting !== null) { timer.clear(waiting); waiting = null; }
      if (since !== undefined && since !== seq) {
        store.set(DIRTY_KEY, String(now()));
        schedule(Math.max(quiet, gapLeft()));
      } else store.set(DIRTY_KEY, "");
      emit();
    }
    // 「つなぎ直す」を 出すか: つないで いる・切れた・控えて いない 変更が ある（そろった ときだけ）
    //   アプリは 窓なしで 取りに 行って だめだった（expired）ときだけ
    function needsReconnect() {
      var c = o.client();
      return c.linked() && !!dirtySince() && !stopped() && (c.canSilent ? status === "expired" : !c.ready());
    }
    // おうちの人が 押した ついでに 通行証を 取りなおす（2026-11-22 社長。案 B）。鍵の あとの 操作（設定を 開いた・「みました」）の
    //   押した 処理の 中で 同期で 呼ぶ。子どもの 操作では 呼ばない（子どもの 前で Google の 窓を 出さない）。
    //   試すのは つないで いる・トークンが ない・止まって いない（held・full）・押した 扱いが 続いて いる（o.active）・
    //   前に 試してから NUDGE_GAP たった ときだけ。gsi が まだ なら 窓は 開かず、つぎの ために 読んで おく。
    //   取れたら たまって いる 変更を すぐ 控える。失敗（窓が 止められた・閉じられた・エラー）は 黙って いまの 帯の まま。
    //   返り値: 試したら Promise<status>、試さなければ null
    var tried = 0;
    function nudge() {
      var c = o.client();
      if (!c.linked() || c.ready() || stopped() || typeof c.tokenNow !== "function") return null;
      var t = now();
      // アプリ: 窓も 一言も 出さずに 取りなおす（取れなければ いまの 帯の まま）
      if (c.canSilent) {
        if (tried && t - tried < NUDGE_GAP) return null;
        tried = t;
        return c.token({ silent: true }).then(function () {
          if (dirtySince()) return run();
          if (status === "expired") set("");
          emit();
          return status;
        }, function () { emit(); return status; });
      }
      if (o.active && !o.active()) return null;
      if (tried && t - tried < NUDGE_GAP) return null;
      var p = c.tokenNow();
      if (!p) { c.prepare(); return null; }
      tried = t;
      // 窓が 一瞬 白く 出るので、何を して いるかを 画面の まんなかに 出す（2026-11-22 社長「バグかと思う」）
      tell("start");
      return p.then(function () {
        tell("done");
        if (dirtySince()) return run();
        if (status === "expired") set("");
        emit();
        return status;
      }, function () {
        tell("");
        emit();
        return status;
      });
    }
    function tell(kind) { if (o.notice) { try { o.notice(kind); } catch (e) { /* 知らせの 失敗で 止めない */ } } }
    return {
      changed: changed, run: run, clearHeld: clearHeld, clearDirty: clearDirty, needsReconnect: needsReconnect, nudge: nudge,
      status: function () { return status; }, dirty: function () { return !!dirtySince(); }, heldAt: function () { return heldAt; },
      // 送って いる 途中か（update.js の 自動の 読みなおしが 待つ。返事が 来ない まま 5分 たったら 待たない）・変わった 回数（clearDirty の since）
      running: function () { return running && now() - startedAt < 300000; }, rev: function () { return seq; },
      onChange: function (f) { subs.push(f); },
    };
  }

  // ---- ブラウザでの 既定 ----
  var loading = null;
  // 押した ついでの 取りなおし（nudge）の あいだ、画面の まんなかに 一言（start: つないで います… / done: つなぎ直しました を 2秒 / "": 消す）。
  //   Google の 窓が 一瞬 白く 出るのが 何か 分かる ように（2026-11-22 社長）。style.css に 頼らず ここで 形を 決める
  var noticeEl = null, noticeTimer = null;
  function notice(kind) {
    if (typeof document === "undefined") return;
    if (!noticeEl) {
      noticeEl = document.createElement("div");
      noticeEl.setAttribute("role", "status");
      noticeEl.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;padding:14px 22px;" +
        "border-radius:14px;background:rgba(40,40,48,.92);color:#fff;font-size:18px;font-weight:700;box-shadow:0 6px 24px rgba(0,0,0,.3);" +
        "pointer-events:none;max-width:80vw;text-align:center";
      document.body.appendChild(noticeEl);
    }
    clearTimeout(noticeTimer);
    var AW = window.Words && window.Words.adult;
    if (!kind || !AW) { noticeEl.hidden = true; return; }
    noticeEl.textContent = AW(kind === "done" ? "driveNudged" : "driveNudging");
    noticeEl.hidden = false;
    noticeTimer = setTimeout(function () { noticeEl.hidden = true; }, kind === "done" ? 2000 : 30000);
  }

  function loadGsi() {
    var g = window.google;
    if (g && g.accounts && g.accounts.oauth2) return Promise.resolve(g);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = GSI;
      s.async = true;
      var timer = setTimeout(function () { done(false); }, 20000);
      function done(ok) {
        clearTimeout(timer);
        var gg = window.google;
        if (ok && gg && gg.accounts && gg.accounts.oauth2) return resolve(gg);
        loading = null;
        s.remove();
        reject(fail("load"));
      }
      s.onload = function () { done(true); };
      s.onerror = function () { done(false); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function clientId() {
    var c = window.CONFIG || {};
    return typeof c.googleClientId === "string" ? c.googleClientId.trim() : "";
  }
  // ---- 見るだけの 画面（view.js）で どの 写しを 開くか（2026-11-28 社長）----
  //   一覧は いちばん 最近に 控えた ものを 上に して「いちばん 新しい」の 印（newest）を 付ける（この 端末の ものを 先に しない）
  function viewOrder(list) {
    var a = (list || []).slice().sort(function (x, y) { return Date.parse(y.at) - Date.parse(x.at); });
    return a.map(function (f, i) { return assign(assign({}, f), { newest: i === 0 }); });
  }
  //   前に 選んだ 写し（id）が あれば 一覧を 出さずに それを 開く。1つだけなら それを 開く。消えて いたら・2つ 以上 なら 一覧。
  //   again: 帯の「ほかの写し」（いつも 一覧）。→ { open: 写し } か { choose: 並べた 一覧 }
  function viewChoice(list, remembered, again) {
    var a = viewOrder(list);
    var hit = a.filter(function (f) { return !!remembered && f.id === remembered; })[0];
    if (!again && hit) return { open: hit };
    if (!again && a.length === 1) return { open: a[0] };
    return { choose: a };
  }
  //   見て いる 写し（cur）より 新しい 写しが あるか。古い（今日のもの では ない。old）ときは どれでも、今日の ものなら
  //   同じ 子どもの 写しだけ（ボードが 別の ファイルに 控えはじめた。ほかの 家族の ボードとは 比べない。2026-12-04）
  function viewNewer(list, id, old) {
    var cur = (list || []).filter(function (f) { return f.id === id; })[0];
    return !!cur && list.some(function (f) { return Date.parse(f.at) > Date.parse(cur.at) && (old || f.kids === cur.kids); });
  }
  function assign(a, b) { for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; return a; }

  // ---- アプリ（Capacitor の Android）: ネイティブの プラグインが あって、Google の 仕組みが ある 端末だけ ----
  var PLUGIN = "HanamaruDriveAuth";
  function isNative() {
    var cap = window.Capacitor;
    return !!cap && typeof cap.isNativePlatform === "function" && !!cap.isNativePlatform();
  }
  function plugin() {
    var cap = window.Capacitor;
    if (!isNative()) return null;
    if (typeof cap.isPluginAvailable === "function" && !cap.isPluginAvailable(PLUGIN)) return null;
    return (cap.Plugins && cap.Plugins[PLUGIN]) || null;
  }
  // Google の 仕組みが あるかは プラグインに 聞く（非同期）。null: まだ / true / false。分かったら "drive:native" を 知らせる
  var nativeState = null, checking = null;
  function check() {
    if (checking) return checking;
    var p = plugin();
    if (!p) { nativeState = false; return (checking = Promise.resolve(false)); }
    checking = Promise.resolve().then(function () { return p.available(); }).then(function (r) { return !!(r && r.available); }, function () { return false; })
      .then(function (ok) {
        nativeState = ok;
        try { if (ok) window.dispatchEvent(new Event("drive:native")); } catch (e) { /* 知らせられなくても 次に 設定を 開いた ときに 出る */ }
        return ok;
      });
    return checking;
  }
  function nativeOn() { return nativeState === true && !!plugin(); }
  // 起動の ときに 使えなかった（Play 開発者サービスの 更新中 など）なら、前に 戻った ときに 聞きなおす（2026-12-04。前は アプリを 開きなおすまで 控えが 動かなかった）
  if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("visibilitychange", function () {
    if (document.hidden || nativeState !== false || !plugin()) return;
    checking = null;
    check();
  });

  // 出すのは 1台で つかう ブラウザの Web 版で クライアント ID が ある とき、または アプリで Google の 仕組みが ある とき（2026-11-27）。
  //   どちらも データが この 端末に ある とき だけ（置いた端末に つないだ スマホ・QR の ブラウザ・見るだけの 画面では 出さない）
  function on() {
    var A = window.BoardApi;
    if (!A || !A.local || A.remote || A.paired || A.view) return false;
    if (isNative()) return nativeOn();
    if (!clientId() || !A.web) return false;
    if (window.EchoBoard) return false;
    return true;
  }
  // 家の 外から 見る（見るだけの 画面。view.js）を 出せるか: Web 版で ID が ある（置いた端末に つないで いても よい）・アプリで プラグインが 使える
  function canView() {
    var A = window.BoardApi;
    if (isNative()) return nativeOn();
    return !!clientId() && !!A && !!A.web && !window.EchoBoard;
  }
  var storage = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* おぼえられなくても 控えは できて いる */ } },
  };
  var current = null, currentNative = false, auto = null;
  // この ブラウザの 名前（控えの 目印。iPad の Safari は Mac の UA で 来るので 指の 数で 見分ける）。アプリは「Android・アプリ」
  function here() {
    var n = window.navigator || {}, standalone = false;
    try { standalone = n.standalone === true || (!!window.matchMedia && window.matchMedia("(display-mode: standalone)").matches); } catch (e) { /* 分からなければ ふつうの ブラウザ */ }
    return deviceName(n.userAgent, { touch: n.maxTouchPoints || 0, standalone: standalone, app: isNative() });
  }

  window.Drive = {
    SCOPE: SCOPE,
    NAME: NAME,
    STALE_DAYS: STALE_DAYS,
    PROP_BYTES: PROP_BYTES,
    make: make,
    makeAuto: makeAuto,
    nativeAuth: nativeAuth,
    on: on,
    canView: canView,
    viewOrder: viewOrder,
    // アプリの 写しを 置く 間隔（テストで 値を 見る）
    APP_TIMING: { quiet: APP_QUIET, maxWait: APP_MAX_WAIT, minGap: APP_MIN_GAP },
    viewChoice: viewChoice,
    viewNewer: viewNewer,
    // 見るだけの 画面へ（…?view=1 で この ページを 開きなおす。閉じると 元の ページ。view.js）
    openView: function () { location.href = location.pathname + "?view=1"; },
    // アプリの Google の 仕組みを 確かめる（Promise<bool>。ブラウザは すぐ false）・アプリか
    check: check,
    native: isNative,
    deviceName: deviceName,
    here: here,
    summary: summary,
    props: props,
    // 画面が 使う もの（開発の 確かめでは use で 差し替える。tools/dev/drive-on.js）。アプリは プラグインで トークンを 取る
    client: function () {
      var nat = nativeOn();
      if (current && (current.fixed || currentNative === nat)) return current;
      currentNative = nat;
      var fetch = function (u, i) { return window.fetch(u, i); };
      return (current = nat ? make({ auth: nativeAuth(plugin()), fetch: fetch, storage: storage, remember: true, device: here() })
        : make({ clientId: clientId(), fetch: fetch, loadGsi: loadGsi, storage: storage, remember: true, device: here() }));
    },
    use: function (c) { current = c; if (c) c.fixed = true; },
    notice: notice,   // 確かめの 道具から 形を 見る
    // 失敗の 文（Words.adult の driveErr…。設定と 入口で 同じ 文）
    errText: function (e) {
      var AW = window.Words.adult;
      var key = { cancel: "driveErrCancel", popup: "driveErrPopup", denied: "driveErrDenied", auth: "driveErrDenied", expired: "driveErrDenied", load: "driveErrLoad",
        nogms: "driveErrNoGms",
        offline: "driveErrOffline", full: "driveErrFull", busy: "driveErrBusy", broken: "driveErrBroken" }[e && e.code];
      var text = key ? AW(key) : e && e.message && !e.code ? e.message : AW("driveErr");
      // 困りごとの 記録（trouble.js）。自分で Google の 画面を 閉じた ときは 記録しない
      if (window.Trouble && !(e && e.code === "cancel")) window.Trouble.log("DRIVE-" + ((e && e.code) || "x"), text);
      return text;
    },
    // 自動で 控える（settings.js が 保存の 知らせ board:saved で changed を 呼ぶ）
    //   アプリは 最後の 変更から 2分（続く ときは 10分で 1回）。家の 外から 見る 写しに なる
    auto: function () {
      var nat = isNative();
      return auto || (auto = makeAuto({
        quiet: nat ? APP_QUIET : QUIET, maxWait: nat ? APP_MAX_WAIT : MAX_WAIT, minGap: nat ? APP_MIN_GAP : 0,
        client: function () { return window.Drive.client(); },
        text: function () { return window.DataFile.text().then(function (f) { return f.text; }); },
        hasRecords: function () { return window.BoardApi.hasRecords(); },
        storage: storage,
        // 押した 扱いが 続いて いるか（長押しの タイマーや ページの 読みこみから 呼ばれた ときは 窓を 出さない。知らない ブラウザは 試す）
        active: function () { var u = window.navigator && window.navigator.userActivation; return !u || !!u.isActive; },
        notice: notice,
      }));
    },
  };
  // アプリは 起動した ときに Google の 仕組みが あるかを 聞いて おく（設定・見るだけの 画面は "drive:native" の あとで 出す）
  check();
})();
