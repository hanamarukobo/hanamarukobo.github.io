// データの読み書きの窓口。ボード（board.js・kids.js など）と ママ・パパのページ（admin.html）が使う。
// - この端末の中（LOCAL）: アプリ（http://localhost）・Web 版・PC で直接開いたとき（file://）。決まり（routes）をここで動かし、
//   データは端末の中（localStorage）に保存する
// - 置いた端末につないだ スマホのアプリ（REMOTE）: 置いた端末の アプリの中の サーバー（LanServer）へ /api/... を送る
// - QR で置いた端末を開いた ブラウザ（paired）: 開いた ページの 置いた端末へ /api/... を送る（番号は X-Board-Token）
//   どちらも 決まりは 置いた端末の この ファイルが 動かす（LanServer が この ファイルの routes を 呼ぶ）
(function () {
  "use strict";

  // PC で index.html を直接開いたとき（file://）も この端末の中（動作確認用）。
  // Web 版（config.js の web。build-web.ps1 が つける）も、データは この端末（ブラウザ）の中
  var WEB = !!(window.CONFIG && window.CONFIG.web);
  var LOCAL = WEB || location.hostname === "localhost" || location.protocol === "file:";
  // 2台連携: おうちの人の スマホ（アプリ）が 置いた端末に つないで いるとき。データは 置いた端末に ある
  var REMOTE_KEY = "remote:board";
  var REMOTE = LOCAL && !!remoteConf();
  // 家の 外から 見る（見るだけ。…?view=1。view.js。2026-11-27）: データは Google ドライブの 写しを メモリに 持つだけ。
  //   この 端末の データ（localStorage）は 読まない・書かない。書く 操作は「見るだけです」で 断る（控えから 戻すと 家の ボードと ずれる）
  var VIEW = /[?&]view=1(&|$)/.test(location.search || "");
  var viewData = null;
  function viewOnly() { return httpError(403, window.Words ? window.Words.adult("viewOnlyTap") : "この画面は閲覧のみです"); }
  // ブラウザで 置いた端末を ひらくとき（…/?pair=番号）の つなぐための番号。
  // アドレスにも のこす（履歴・ブックマーク・開きなおし・ブラウザの保存が きえる ときでも つながるように）。
  // がんばり管理（iframe）は 親の ページの アドレスから よむ
  var TOKEN_KEY = "lan:token";
  function urlToken() {
    var wins = [window];
    try { if (window.parent !== window) wins.push(window.parent); } catch (e) { /* べつの 場所 */ }
    for (var i = 0; i < wins.length; i++) {
      try {
        var m = /[?&]pair=(\d{4,8})/.exec(wins[i].location.search);
        if (m) return m[1];
      } catch (e) { /* よめない */ }
    }
    return "";
  }
  (function () {
    var t = urlToken();
    if (t) storageSet(TOKEN_KEY, t);
  })();
  var KEY = "ganbari:data";
  // 使い方。board1: リビングなどに置いて この端末だけ / board2: 置いて おうちの人のスマホからも / phone: おうちの人のスマホだけ
  var USAGES = ["board1", "board2", "phone"];
  var BACKUP_PREFIX = "ganbari:backup:";
  var BACKUP_DAYS = 3;   // 2026-12-04 に 7 から（データと 同じ 場所を 使うので、1年ほどで 保存まで 止まった）

  // 色の 並びは palette.js と同じ
  var COLORS = ["purple", "pink", "blue", "green", "orange", "yellow", "mint"];
  var MAX_KIDS = 4, MAX_NAME = 12, MAX_COUNT = 99;
  // ことばの だんかい（words.js と同じ）
  var LEVELS = ["kinder", "lower", "upper"];
  var HONORS = ["", "ちゃん", "くん"];   // 名前の あとに 小さく つける
  // やることは 家族で1つの リスト。1件ごとに「だれが」「いつ」を もつ（id・name・kana・yen・kind・kids（null は みんな）・repeat・slot・active）
  var INITIAL_TASKS = [
    { id: "t1", name: "帰ったら手をあらう", kana: "かえったら てを あらう", yen: 1, active: true, kind: "check", kids: null, repeat: { type: "daily" }, slot: null },
    { id: "t2", name: "くつをそろえる", kana: "くつを そろえる", yen: 1, active: true, kind: "check", kids: null, repeat: { type: "daily" }, slot: null },
    { id: "t3", name: "あしたのじゅんび", kana: "あしたの じゅんび", yen: 1, active: true, kind: "check", kids: null, repeat: { type: "daily" }, slot: null },
  ];
  var MAX_TASK_NAME = 30;
  // 無料と Pro で 数の 上限は 分けない（2026-11-19。前は 子どもは 2人まで・3人目から Pro。人数で 分けるのは 理不尽なので やめた）。
  // 子どもの 表示は だれでも MAX_KIDS（4人。ホームに スクロールなしで 全員 並べられる 数。2026-11-22 に 8人から）まで。やることの 数は かぎらない。
  // PRO は ビルドの 印（config.js の pro。build-app.ps1 の -Pro）。Pro かは isPro(state) で 見る（ビルドの 印か、招待コードで 開いた 家）
  var PRO = !!(window.CONFIG && window.CONFIG.pro);
  // 招待コードの 照合の 値（2026-11-20）: コードから 英数字 いがいを 取り、大文字に した 文字列の SHA-256。コードそのものは どこにも 書かない。
  //   テストは CONFIG.proCodeHash で 仮の コードの 値に かえる（64桁の 16進の ときだけ）
  var PRO_CODE_HASH = window.CONFIG && /^[0-9a-f]{64}$/.test(window.CONFIG.proCodeHash) ? window.CONFIG.proCodeHash
    : "256aa1e18eccb3e0898b5e948a131c03f9fb0a1c0bf309f9061c31dd77cbdf15";
  // まとめ（「もう できる」）の はじめの 名前。おうちの人が あとで かえられる
  var BUNDLE_NAME = "もう できる", OLD_BUNDLE_NAME = "いつもの";
  var DEFAULT_DATA = {
    kids: [],
    tasks: INITIAL_TASKS,
    days: {},
    // 前の 版の「渡した」（paid）・みんなの目標（goals）・ごほうび交換（rewards・exchanges）は、
    //   読みこんだ データに のこすが もう 使わない（2026-11-12 から ポイントと 子どもごとの もくひょう だけ。前の 版に もどしても 動くように 消さない）
    // できるようになったこと（「もう できる」に まとめた やること）の きろく [{id, kid, taskId, name, kana, date, note, back}]。
    // やることを けしても のこる。back は やることに もどした日（子どもの 画面には 出さない）。データの 名前は 卒業の ころの まま
    graduations: [],
    // おさいふ（2026-11-18。子どもごとに 設定で 使うと きめた 子だけ。kid.wallet = true）。
    //   { 子の id: { wants: [{id, name, price}], log: [{id, date, amount, pocket, what, by, pair}] } }
    //   amount は 入ると プラス・出ると マイナス。pocket は "wallet"（おさいふ）か "kept"（ちょきん。2026-11-18 に「あずけてる」から 名前を かえた）。
    //   by は "kid"（本人が 書いた）か "parent"。pair は おさいふと ちょきんの 間で うつした ときの 2つの 行を つなぐ（けす ときは いっしょに）。
    //   goal は もくひょうの「こうかんした」で 入れた 行（金額は ごほうびの yen。2026-11-24 までは kid.walletRate）
    wallets: {},
    settings: {
      weekStart: 0,
      lowPower: false,
      timeSlots: false,
      parentLock: { type: "none" },
      display: {
        weekday: { from: "07:00", to: "09:00" },
        holiday: { from: "07:00", to: "09:00" },
        idleMinutes: 1,
      },
    },
  };

  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // 日付 ⇔ "YYYY-MM-DD"（この 端末の 時刻で）
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dateOf(s) { return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function today() { return ymd(new Date()); }
  function uid(prefix) { return prefix + Math.random().toString(16).slice(2, 10); }
  // データの 中の id の 形（2026-11-27。読み込んだ ファイル・送られた やることの id が そのまま 画面の 属性に 入って いた）。
  //   合わない id は 読み込み・保存して ある データを 読む とき（tidyIds）と やることの ルート（normTask）で つけなおす
  var ID_RE = /^[A-Za-z0-9_-]{1,40}$/, GOAL_ID_RE = /^g[\w-]{1,16}$/;
  function okId(v) { return typeof v === "string" && ID_RE.test(v) && !(v in Object.prototype); }   // constructor・__proto__ なども だめ
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function isDate(v) { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v); }
  function int(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
  function weekDay(v) { return v === 0 || v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6; }

  // ---- ローカル版の保存 ----
  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  // この端末の 中の 日ごとの 控え（古い 順）
  function backupKeys() {
    try { return Object.keys(localStorage).filter(function (k) { return k.indexOf(BACKUP_PREFIX) === 0; }).sort(); } catch (e) { return []; }
  }
  // 書けない とき（いっぱい）は 古い 控えから 消して 書きなおす。それでも だめなら 消した 控えを もどして false（2026-12-04）
  function storeWithRoom(key, value) {
    var gone = [];
    while (!storageSet(key, value)) {
      var k = backupKeys().filter(function (x) { return x !== key; })[0];
      if (!k) {
        gone.reverse().forEach(function (g) { storageSet(g[0], g[1]); });
        return false;
      }
      gone.push([k, storageGet(k)]);
      localStorage.removeItem(k);
    }
    return true;
  }

  // アプリの 控えの ファイル（MainActivity の saveData・loadData。Android の 自動バックアップは この ファイルだけを 控える）。
  //   WebView の データ（localStorage）は 控えから 外した（戻すと 画面が 真っ黒に なった。2026-11-12）。
  //   入れなおして localStorage が 空の ときに、ファイルが あれば そこから 戻す。ブラウザでは なにも しない
  var fileSaved = false;
  function fileBox() {
    var eb = window.EchoBoard;
    return LOCAL && !REMOTE && eb && typeof eb.saveData === "function" && typeof eb.loadData === "function" ? eb : null;
  }
  function saveFile(raw) {
    var eb = fileBox();
    if (!eb || !raw) return;
    try { fileSaved = !!eb.saveData(raw) || fileSaved; } catch (e) { /* 控えに 書けなくても 本体の 保存は つづける */ }
  }
  function restoreFromFile() {
    var eb = fileBox();
    if (!eb || storageGet(KEY)) return false;
    try {
      var raw = eb.loadData(), d = raw ? JSON.parse(raw) : null;
      if (!d || !Array.isArray(d.kids) || !d.days || typeof d.days !== "object") return false;
      storageSet(KEY, raw);
      storageSet("ganbari:restored", today());
      return true;
    } catch (e) { return false; }
  }

  function load() {
    restoreFromFile();
    var raw = storageGet(KEY), data = raw ? JSON.parse(raw) : copy(DEFAULT_DATA);
    // うつしかえたら すぐ 保存する（つけなおした id が 読むたびに かわらないように）
    if (fill(data) && raw) storeWithRoom(KEY, JSON.stringify(data));
    // 上げた あと はじめて 開いた ときも 控えの ファイルを つくる（さわらない 日が あっても 控えが あるように）
    if (raw && !fileSaved) saveFile(storageGet(KEY));
    return data;
  }
  // 足りない 項目を 入れ、前の 版の 形を 今の 形に うつす（うつしたら true）。見るだけの 写し（viewSet）も 同じ 形に そろえる。
  //   形と id も ととのえる（tidyShape・tidyIds。ドライブから 読む 写しも 細工されうるので 通す）
  function fill(data) {
    var tidied = tidyShape(data);
    defaults(data);
    var moved = migrateTasks(data);
    if (tidyIds(data) || tidied) moved = true;
    if (migrateBundles(data)) moved = true;
    if (migrateGoals(data)) moved = true;
    if (sameWords(data.settings)) moved = true;
    if (markStarted(data)) moved = true;
    return moved;
  }

  function defaults(data) {
    Object.keys(DEFAULT_DATA).forEach(function (k) { if (!(k in data)) data[k] = copy(DEFAULT_DATA[k]); });
    Object.keys(DEFAULT_DATA.settings).forEach(function (k) { if (!(k in data.settings)) data.settings[k] = copy(DEFAULT_DATA.settings[k]); });
    data.kids.forEach(function (k, i) {
      if (!k.color) k.color = COLORS[i % COLORS.length];
      if (k.active === undefined) k.active = true;
    });
  }
  // つないだ スマホ・QR の ブラウザが 置いた端末から 受けとった データも 同じ 形に ととのえる（2026-12-04。にせの 置いた端末が
  //   細工した 文字を 返すと 画面で 動いた）。前の 版からの うつしかえは 置いた端末が するので、ここでは しない
  function received(d) {
    if (!isObj(d)) throw httpError(502, "置いてある端末のデータを読めませんでした");
    tidyShape(d);
    if (!Array.isArray(d.tasks)) d.tasks = [];
    defaults(d);
    tidyIds(d);
    if (!isDate(d.today)) d.today = today();
    if ("board" in d) d.board = isObj(d.board) ? { update: !!d.board.update, version: String(d.board.version || "").replace(/[^\w.-]/g, "").slice(0, 20) } : {};
    return d;
  }

  // みんなで 見る ところ（時計・天気・予定）の 文字は 1つに する（2026-11-18。前は 3つ べつべつに 選べた）。
  //   データの 形は { clock, weather, schedule } の まま 同じ 値を 入れる。ばらばらなら いちばん 多い 値（同じ 数なら 天気・予定・時計の 順）
  function sameWords(s) {
    var w = s && s.words;
    if (!w || typeof w !== "object") return false;
    var secs = ["weather", "schedule", "clock"], n = {}, best = null;
    secs.forEach(function (k) { var v = w[k] || "auto"; n[v] = (n[v] || 0) + 1; });
    secs.forEach(function (k) { var v = w[k] || "auto"; if (n[v] > (n[best] || 0)) best = v; });
    if (secs.every(function (k) { return (w[k] || "auto") === best; })) return false;
    secs.forEach(function (k) { w[k] = best; });
    return true;
  }

  // 前から 使っている 人の 印（2026-11-21 社長）: はじめて 開いた 日と 版を 1度だけ 書く（settings.started = { at, v }）。
  //   at は データの 中で いちばん 古い 記録の 日と きょうの 古いほう（前の 版から 使っている 人も 本当に 始めた 日に なる）。
  //   課金を 始める 版で「その日より 前なら 不自由なく 使い続けられる」ように する ための 印で、印を 書くだけ（制限は 何も かけない）。
  //   書き出し・ドライブの 控えに 乗るので、ブラウザ → アプリ・機種変更でも ついてくる。書いた あとは 変えない（読み込みは 古いほうを のこす）
  function markStarted(data) {
    var s = data.settings;
    if (s.started && isDate(s.started.at)) return false;
    s.started = { at: oldestDate(data), v: window.APP_VERSION || "" };
    return true;
  }
  function oldestDate(data) {
    var at = today();
    function see(d) { if (isDate(d) && d < at) at = d; }
    Object.keys(data.days || {}).forEach(see);
    (Array.isArray(data.graduations) ? data.graduations : []).forEach(function (g) { see(g && g.date); });
    var w = data.wallets && typeof data.wallets === "object" ? data.wallets : {};
    Object.keys(w).forEach(function (k) { ((w[k] && w[k].log) || []).forEach(function (x) { see(x && x.date); }); });
    return at;
  }

  // 卒業の ころの データ: まとめた やること（grad）が あるのに 「もう できる」が ない 子には、「もう できる」を つくる
  //   （ないと まとめた やることが どこにも 出ない）。ポイントは いま まとめている やることの 合計
  //   2026-11-04 に 名前を「いつもの」から かえた。おうちの人が 名前を かえて いなければ 新しい 名前に する
  function migrateBundles(data) {
    var changed = false;
    data.tasks.forEach(function (t) {
      if (t.bundle && t.name === OLD_BUNDLE_NAME) { t.name = BUNDLE_NAME; changed = true; }
    });
    data.kids.forEach(function (k) {
      if (bundleOf(data.tasks, k.id)) return;
      var inside = data.tasks.filter(function (t) { return !t.bundle && graduatedNow(t, k.id); });
      if (!inside.length) return;
      data.tasks.push({ id: uid("t"), name: BUNDLE_NAME, kind: "check", kids: [k.id], repeat: { type: "daily" }, slot: null, active: true, bundle: true,
        yen: inside.reduce(function (a, t) { return a + yenOf(t, k.id); }, 0) });
      changed = true;
    });
    return changed;
  }

  // 以前は やることを 子どもごとに 持っていた（{ kidId: [...] }）。家族で1つの リストに うつす
  //   名前・種類・使う/使わない が おなじ ものは 1件に まとめる。金額が ちがう子は yenByKid に のこす
  //   id が ほかと ぶつかる ものは つけなおし、記録（days）の id も あわせて かきかえる
  function migrateTasks(data) {
    if (Array.isArray(data.tasks)) {
      data.tasks.forEach(function (t) {
        if (!t.repeat) t.repeat = { type: "daily" };
        if (!("kids" in t)) t.kids = null;
        if (!("slot" in t)) t.slot = null;
        if (!t.kind) t.kind = "check";
      });
      return false;
    }
    var old = data.tasks || {}, groups = [], rename = {}, used = {}, list = [];
    if (!Object.keys(old).length) { data.tasks = copy(INITIAL_TASKS); return true; }
    Object.keys(old).forEach(function (kid) {
      (old[kid] || []).forEach(function (t) {
        var kind = t.kind === "count" ? "count" : "check", active = t.active !== false;
        var g = groups.filter(function (g) {
          return g.name === t.name && g.kind === kind && g.active === active && g.kids.indexOf(kid) < 0;
        })[0];
        if (!g) groups.push(g = { name: t.name, kind: kind, active: active, kids: [], items: [] });
        g.kids.push(kid);
        g.items.push({ kid: kid, id: t.id, yen: int(t.yen, 0) });
      });
    });
    var allKids = data.kids.map(function (k) { return k.id; });
    groups.forEach(function (g) {
      var id = g.items[0].id;
      if (!id || used[id]) id = uid("t");
      used[id] = true;
      // いちばん おおい 金額を ふつうの 金額に する
      var votes = {};
      g.items.forEach(function (x) { votes[x.yen] = (votes[x.yen] || 0) + 1; });
      var yen = +Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; })[0], byKid = {};
      g.items.forEach(function (x) {
        if (x.yen !== yen) byKid[x.kid] = x.yen;
        if (x.id !== id) (rename[x.kid] = rename[x.kid] || {})[x.id] = id;
      });
      var everyone = allKids.length > 0 && allKids.every(function (k) { return g.kids.indexOf(k) >= 0; });
      var task = { id: id, name: g.name, kind: g.kind, yen: yen, kids: everyone ? null : g.kids,
        repeat: { type: "daily" }, slot: null, active: g.active };
      if (Object.keys(byKid).length) task.yenByKid = byKid;
      list.push(task);
    });
    Object.keys(rename).forEach(function (kid) {
      var m = rename[kid];
      function to(id) { return m.hasOwnProperty(id) ? m[id] : id; }
      Object.keys(data.days).forEach(function (d) {
        var e = data.days[d][kid];
        if (!e) return;
        e.checks = (e.checks || []).map(to);
        if (e.counts) {
          var c = {};
          Object.keys(e.counts).forEach(function (id) { c[to(id)] = e.counts[id]; });
          e.counts = c;
        }
        if (e.result) e.result.done.forEach(function (x) { x.id = to(x.id); });
      });
    });
    data.tasks = list;
    return true;
  }

  // 読み込む ファイル・保存して ある データの 形を ととのえる（2026-11-27。子どもの 中身が null などで 描画が 落ちて ボードが 出なく なった）。
  //   配列で ない・中身が null の ものは 落とす か 空に する。前の 版の ふつうの データは かわらない。かえたら true
  //   2026-12-04: 画面に そのまま 入る 欄（数・日付・色や 絵の 名前・呼び方）も そろえる（細工した ファイルの 文字が 画面で 動いた。
  //   数が 文字だと 合計が "055"・NaN に なった）。形の あって いる 値には さわらない（長い 呼び方・絵文字の 絵も そのまま）
  var PLAIN = { "<": "＜", ">": "＞", '"': "”", "'": "’", "`": "｀" };
  function plainText(v) { return v.replace(/[<>"'`]/g, function (c) { return PLAIN[c]; }); }
  function tidyShape(data) {
    var n = 0;
    function num(o, k, d) {
      if (typeof o[k] === "number" && isFinite(o[k])) return;
      var v = parseFloat(o[k]);
      o[k] = isFinite(v) ? v : d || 0;
      n++;
    }
    function nums(o, keys) { keys.forEach(function (k) { if (k in o) num(o, k); }); }
    // 色・絵・段階などの 名前。印（< " など）の ある もの・文字で ない ものは 消す（ない ときの 値に なる）
    function name(o, k) { if (o[k] != null && !(typeof o[k] === "string" && o[k].length <= 24 && !/[<>"'`&]/.test(o[k]))) { delete o[k]; n++; } }
    function oneOf(o, k, list) { if (o[k] != null && list.indexOf(o[k]) < 0) { delete o[k]; n++; } }
    function date(o, k) { if (!isDate(o[k])) { o[k] = today(); n++; } }
    function part(o, k) { if (k in o && !isObj(o[k])) { delete o[k]; n++; } return o[k]; }
    function list(v) {
      if (!Array.isArray(v)) { n++; return []; }
      var a = v.filter(isObj);
      if (a.length !== v.length) n++;
      return a;
    }
    function text(o, k) { if (k in o && typeof o[k] !== "string") { o[k] = o[k] == null ? "" : String(o[k]); n++; } }
    data.kids = list(data.kids);
    data.kids.forEach(function (k) {
      text(k, "name");
      name(k, "color");
      oneOf(k, "level", LEVELS);
      oneOf(k, "honor", HONORS);
      nums(k, ["walletRate"]);
      var g = part(k, "goal");
      if (!g) return;
      nums(g, ["size", "base", "count"]);
      if (Array.isArray(g.log)) g.log = list(g.log);
      if (Array.isArray(g.menu)) (g.menu = list(g.menu)).forEach(function (m) { text(m, "name"); name(m, "icon"); nums(m, ["size", "yen"]); });
    });
    if (Array.isArray(data.tasks)) {
      data.tasks = list(data.tasks);
      data.tasks.forEach(function (t) {
        text(t, "name");
        text(t, "kana");
        num(t, "yen");
        if (isObj(t.yenByKid)) nums(t.yenByKid, Object.keys(t.yenByKid));
        else if (t.yenByKid) { delete t.yenByKid; n++; }
        oneOf(t, "kind", ["check", "count"]);
        oneOf(t, "slot", ["am", "pm"]);
        if ("repeat" in t && !isObj(t.repeat)) { t.repeat = { type: "daily" }; n++; }
        var r = t.repeat || {};
        if (r.type === "weekly" && !Array.isArray(r.days)) { r.days = []; n++; }
        if (r.type === "weekly" && !r.days.every(weekDay)) { r.days = r.days.map(Number).filter(weekDay); n++; }
        if (r.type === "perweek" && !(r.n >= 1 && r.n <= 6 && typeof r.n === "number")) { r.n = Math.max(1, Math.min(6, int(r.n, 1))); n++; }
        // 日の わからない 1回だけの やることは「使っていない」へ（毎日 出さない）
        if (r.type === "once" && !isDate(r.date)) { t.repeat = { type: "daily" }; t.active = false; n++; }
        if (t.kids != null && !Array.isArray(t.kids)) { t.kids = null; n++; }
        if (t.bundle && !(t.kids && t.kids.length)) { delete t.bundle; t.active = false; n++; }
        var gr = part(t, "grad");
        Object.keys(gr || {}).forEach(function (kid) {
          var ok = list(gr[kid]).filter(function (p) { return isDate(p.from) && (!p.back || isDate(p.back)); });
          if (!Array.isArray(gr[kid]) || ok.length !== gr[kid].length) { gr[kid] = ok; n++; }
        });
      });
    } else if (isObj(data.tasks)) {   // 前の 版の 子どもごとの やること（migrateTasks が うつす）
      Object.keys(data.tasks).forEach(function (kid) {
        if (Array.isArray(data.tasks[kid])) data.tasks[kid] = list(data.tasks[kid]);
        else { delete data.tasks[kid]; n++; }
      });
    } else if ("tasks" in data) { delete data.tasks; n++; }
    if (!isObj(data.days)) { data.days = {}; n++; }
    Object.keys(data.days).forEach(function (d) {
      var day = data.days[d];
      if (!isDate(d) || !isObj(day)) { delete data.days[d]; n++; return; }
      Object.keys(day).forEach(function (kid) {
        var e = day[kid];
        if (!isObj(e)) { delete day[kid]; n++; return; }
        if (!Array.isArray(e.checks)) { e.checks = []; n++; }   // ない と チェックが できない
        if ("starts" in e && !Array.isArray(e.starts)) { e.starts = []; n++; }
        if ("counts" in e && !isObj(e.counts)) { e.counts = {}; n++; }
        if (e.counts) nums(e.counts, Object.keys(e.counts));
        if ("result" in e && !(isObj(e.result) && Array.isArray(e.result.done))) { delete e.result; n++; }
        else if (e.result) {
          var res = e.result;
          (res.done = list(res.done)).forEach(function (x) { text(x, "name"); num(x, "yen"); num(x, "count", 1); });
          num(res, "total", res.done.length);
          num(res, "yen", res.done.reduce(function (a, x) { return a + x.yen * x.count; }, 0));
        }
      });
    });
    if ("graduations" in data) (data.graduations = list(data.graduations)).forEach(function (g) {
      if (typeof g.name !== "string") g.name = null;
      text(g, "name");
      text(g, "kana");
      text(g, "comment");
      date(g, "date");
      if (g.back && !isDate(g.back)) date(g, "back");
    });
    if ("wallets" in data && !isObj(data.wallets)) { data.wallets = {}; n++; }
    Object.keys(data.wallets || {}).forEach(function (kid) {
      var w = data.wallets[kid];
      if (!isObj(w)) { delete data.wallets[kid]; n++; return; }
      if ("wants" in w) (w.wants = list(w.wants)).forEach(function (h) { text(h, "name"); num(h, "price"); });
      if ("log" in w) (w.log = list(w.log)).forEach(function (x) { text(x, "what"); num(x, "amount"); name(x, "pocket"); date(x, "date"); });
    });
    if (!isObj(data.settings)) { data.settings = {}; n++; }
    // 設定
    var s = data.settings, hhmm = /^\d{2}:\d{2}$/;
    nums(s, ["weekStart"]);
    name(s, "clock");
    name(s, "usage");
    text(s, "parentName");
    if (s.parentName && plainText(s.parentName) !== s.parentName) { s.parentName = plainText(s.parentName); n++; }
    var w = part(s, "words"), c = part(s, "clothes"), d = part(s, "display"), lock = part(s, "parentLock");
    if (w) ["clock", "weather", "schedule"].forEach(function (k) { oneOf(w, k, ["auto", "kana", "kanji", "ruby"]); });
    if (c) nums(c, Object.keys(c));
    if (d) {
      ["weekday", "holiday"].forEach(function (k) {
        if (!isObj(d[k]) || !hhmm.test(d[k].from) || !hhmm.test(d[k].to)) { d[k] = copy(DEFAULT_DATA.settings.display[k]); n++; }
      });
      if ("idleMinutes" in d) num(d, "idleMinutes", 1);
    }
    if (lock) {
      if (["none", "easy", "pin"].indexOf(lock.type) < 0) { lock.type = "easy"; n++; }   // 分からない 鍵は 開けっぱなしに しない
      if (lock.pin != null && !/^\d{4}$/.test(lock.pin)) { delete lock.pin; n++; }
      else if (typeof lock.pin === "number") { lock.pin = String(lock.pin); n++; }
      if ("resetAt" in lock && typeof lock.resetAt !== "number") { delete lock.resetAt; n++; }
    }
    var loc = s.location, cal = s.calendar;
    if (loc && !(isObj(loc) && /^\d{6}$/.test(loc.office) && /^\d{6}$/.test(loc.area))) { s.location = null; n++; }
    else if (loc) {
      text(loc, "name");
      if (loc.city && !(isObj(loc.city) && /^\d{7}$/.test(loc.city.code))) { delete loc.city; n++; }
      if (loc.city) { text(loc.city, "name"); text(loc.city, "kana"); }
    }
    if (cal && !(isObj(cal) && ["none", "device", "ical", "gas"].indexOf(cal.type) >= 0)) { s.calendar = null; n++; }
    else if (cal) {
      text(cal, "url");
      if ("ids" in cal && !(Array.isArray(cal.ids) && cal.ids.every(function (id) { return /^[0-9]{1,12}$/.test(id); }))) {
        cal.ids = (Array.isArray(cal.ids) ? cal.ids : []).map(String).filter(function (id) { return /^[0-9]{1,12}$/.test(id); });
        n++;
      }
    }
    var st = part(s, "started"), pro = part(s, "pro");
    if (st) name(st, "v");
    if (pro && pro.at && !isDate(pro.at)) date(pro, "at");
    return n > 0;
  }

  // id を 形（ID_RE）に そろえる。合わない id は つけなおし、ほかから 指して いる ところ（やることの だれ・記録・
  //   できるようになったこと・おさいふ・ごほうびの pick と 交換の 記録）も あわせる。前の 版の ふつうの id（t…・k…・g… など）は そのまま。
  //   どこも 指して いない 形の ちがう id（記録の チェックなど）は 落とす。tidyShape・migrateTasks の あとに 呼ぶ。かえたら true
  function tidyIds(data) {
    var n = 0, kidTo = Object.create(null), taskTo = Object.create(null), rowTo = Object.create(null);
    function to(map, v) { return v != null && String(v) in map ? map[String(v)] : v; }
    function swap(o, key, map) { var v = o[key], nv = to(map, v); if (nv !== v) { o[key] = nv; n++; } }
    // map が あれば 同じ 古い id は 同じ 新しい id に する（ほかから 指して いる ところを あわせる）
    function renew(o, key, prefix, map, re) {
      var v = o[key];
      if (re ? typeof v === "string" && re.test(v) : okId(v)) return;
      var nu = map && v != null && String(v) in map ? map[String(v)] : uid(prefix);
      if (map && v != null) map[String(v)] = nu;
      o[key] = nu;
      n++;
    }
    function ids(list, map) {
      var out = [];
      list.forEach(function (v) { var nv = to(map, v); if (nv !== v) n++; if (okId(nv)) out.push(nv); else n++; });
      return out;
    }
    function rekey(o, map) {
      var out = {};
      Object.keys(o).forEach(function (k) { var nk = to(map, k); if (nk !== k) n++; if (okId(nk)) out[nk] = o[k]; else n++; });
      return out;
    }
    data.kids.forEach(function (k) { renew(k, "id", "k", kidTo); });
    var tasks = Array.isArray(data.tasks) ? data.tasks : [];
    tasks.forEach(function (t) {
      renew(t, "id", "t", taskTo);
      if (Array.isArray(t.kids)) t.kids = ids(t.kids, kidTo);
      if (isObj(t.yenByKid)) t.yenByKid = rekey(t.yenByKid, kidTo);
      if (isObj(t.grad)) t.grad = rekey(t.grad, kidTo);
    });
    Object.keys(data.days).forEach(function (d) {
      var day = data.days[d];
      Object.keys(day).forEach(function (kid) {
        var nk = to(kidTo, kid), e = day[kid];
        if (nk !== kid) { delete day[kid]; day[nk] = e; n++; } else if (!okId(kid)) { delete day[kid]; n++; return; }
        if (Array.isArray(e.checks)) e.checks = ids(e.checks, taskTo);
        if (Array.isArray(e.starts)) e.starts = ids(e.starts, taskTo);
        if (isObj(e.counts)) e.counts = rekey(e.counts, taskTo);
        if (e.result) e.result.done.forEach(function (x) { if ("id" in x) { swap(x, "id", taskTo); if (!okId(x.id)) { delete x.id; n++; } } });
      });
    });
    if (Array.isArray(data.graduations)) {
      data.graduations = data.graduations.filter(function (g) {
        renew(g, "id", "gr");
        swap(g, "kid", kidTo);
        if ("taskId" in g) { swap(g, "taskId", taskTo); if (!okId(g.taskId)) { delete g.taskId; n++; } }
        if (okId(g.kid)) return true;
        n++;
        return false;
      });
    }
    var wallets = isObj(data.wallets) ? data.wallets : {};
    Object.keys(wallets).forEach(function (kid) {
      var nk = to(kidTo, kid), w = wallets[kid];
      if (nk !== kid) { delete wallets[kid]; wallets[nk] = w; n++; } else if (!okId(kid)) { delete wallets[kid]; n++; return; }
      var pairTo = Object.create(null);
      rowTo[nk] = Object.create(null);
      (Array.isArray(w.wants) ? w.wants : []).forEach(function (h) { renew(h, "id", "h"); });
      (Array.isArray(w.log) ? w.log : []).forEach(function (r) {
        renew(r, "id", "w", rowTo[nk]);
        if (r.pair != null) renew(r, "pair", "p", pairTo);
      });
    });
    // ごほうびの メニュー（id は g…）・えらんで いる もの（pick）・こうかんの 記録（item・おさいふの 行）
    data.kids.forEach(function (k) {
      var g = k.goal, menuTo = Object.create(null);
      if (!isObj(g)) return;
      if (Array.isArray(g.menu)) {
        var menu = g.menu.filter(isObj);
        if (menu.length !== g.menu.length) { g.menu = menu; n++; }
        g.menu.forEach(function (m) { renew(m, "id", "g", menuTo, GOAL_ID_RE); });
      }
      if ("pick" in g) { swap(g, "pick", menuTo); if (!(typeof g.pick === "string" && GOAL_ID_RE.test(g.pick))) { delete g.pick; n++; } }
      (Array.isArray(g.log) ? g.log : []).forEach(function (x) {
        if (!isObj(x)) return;
        if ("item" in x) swap(x, "item", menuTo);
        if ("walletRow" in x && rowTo[k.id]) swap(x, "walletRow", rowTo[k.id]);
      });
    });
    return n > 0;
  }

  // 日ごとの 控え。アプリでは アプリの ファイル（files/snapshots。30日ぶん。MainActivity の saveSnapshot）、
  //   ブラウザでは localStorage（3日ぶん）。ファイルに 書けたら localStorage の 前の 控えは けす（上限 約5MB を 食わないように）
  var SNAP_DAY = "ganbari:snap-day";
  function dailySnapshot(name, raw) {
    var eb = fileBox();
    if (!eb || typeof eb.saveSnapshot !== "function") return false;
    try { if (!eb.saveSnapshot(name, raw)) return false; } catch (e) { return false; }
    backupKeys().forEach(function (k) { localStorage.removeItem(k); });
    return true;
  }
  function save(data) {
    // 1日1回、その日はじめて書く前の状態を のこす
    var backup = BACKUP_PREFIX + today(), old = storageGet(KEY);
    var due = old && storageGet(SNAP_DAY) !== today();
    if (due && dailySnapshot(today(), old)) storageSet(SNAP_DAY, today());
    else if (due && !storageGet(backup)) {   // ブラウザ・ファイルに 書けなかった とき
      // のこせなくても 本体の保存は つづける（ブラウザ版は きょうは もう ためさない。チェックの たびに 消して 戻すと 重い）
      if (!storeWithRoom(backup, old) && !fileBox()) storageSet(SNAP_DAY, today());
      backupKeys().reverse().slice(BACKUP_DAYS).forEach(function (k) { localStorage.removeItem(k); });
    }
    var json = JSON.stringify(data);
    // 507: この端末の 場所が いっぱい（つないだ スマホにも 507 で 返る。呼んだ 側が 知らせる）
    if (!storeWithRoom(KEY, json)) {
      if (troubleBox()) troubleBox().log("FULL-1", adultText("saveFull", "記録を保存する場所がいっぱいです"));   // 困りごとの 記録（trouble.js）
      throw httpError(507, adultText("saveFull", "記録を保存する場所がいっぱいです"));
    }
    if (troubleBox()) troubleBox().clear("FULL-");
    saveFile(json);
    notifySaved();
  }
  // 困りごとの 記録（trouble.js）。設定に うめこんだ admin.html（iframe）では 親の 画面の もの
  function troubleBox() {
    try { return window.Trouble || (window.parent !== window && window.parent.Trouble) || null; } catch (e) { return null; }
  }
  // 保存したと 知らせる（Web 版の Google ドライブの 自動の 控え。drive.js の makeAuto）。
  //   設定に うめこんだ admin.html（iframe）は drive.js を 読まないので、親の 窓にも 知らせる
  function notifySaved() {
    try {
      if (typeof window.dispatchEvent !== "function" || typeof Event !== "function") return;
      window.dispatchEvent(new Event("board:saved"));
      var p = window.parent;
      if (p && p !== window && typeof p.dispatchEvent === "function") p.dispatchEvent(new Event("board:saved"));
    } catch (e) { /* 知らせられなくても 保存は できて いる */ }
  }

  function httpError(status, message) {
    var e = new Error(message);
    e.status = status;
    return e;
  }

  // ---- 決まり（だれに・いつ 出るか・数え方）----
  // その日に その子に 出る やること（ボード・管理ページも これを つかう）
  function weekday(date) { return dateOf(date).getDay(); }
  function taskOn(t, kid, date) {
    if (!t.active || (t.kids && t.kids.indexOf(kid) < 0) || graduatedOn(t, kid, date)) return false;
    var r = t.repeat || { type: "daily" };
    if (r.type === "once") return r.date === date;
    if (r.type === "weekly") return (r.days || []).indexOf(weekday(date)) >= 0;
    return true;   // 毎日・週に何回（perweek は 毎日 出して、週の 回数に とどいたら「こんしゅう できた」）
  }
  // 週に何回（repeat: { type: "perweek", n: 1〜6 }）。週の どこかで n 回 できれば よい（塾の宿題など）。
  // - その日に やらなくても よいので、その日の 数（total）には やった 日だけ 入れる（「ぜんぶ できた」を じゃましない）
  // - 週の はじまりは 設定の weekStart（0: 日曜 / 1: 月曜）。ほかの 日で n 回に とどいたら、その週の のこりの 日は チェックできない
  // - できた 日は ふつうの やることと 同じに かぞえる（はなまる・ポイント）
  function perWeek(t) { return !!t.repeat && t.repeat.type === "perweek"; }
  function required(t, e) { return !perWeek(t) || taskCount(t, e) > 0; }
  function weekDates(date, weekStart) {
    var d = dateOf(date), out = [];
    d.setDate(d.getDate() - ((d.getDay() - (weekStart === 1 ? 1 : 0) + 7) % 7));
    for (var i = 0; i < 7; i++) {
      out.push(ymd(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  // その週に（skip の 日を のぞいて）チェックした 日の 数
  function weekDone(data, t, kid, date, skip) {
    var ws = (data.settings || {}).weekStart === 1 ? 1 : 0;
    return weekDates(date, ws).filter(function (d) {
      var e = (data.days[d] || {})[kid];
      return d !== skip && e && (e.checks || []).indexOf(t.id) >= 0;
    }).length;
  }
  // 「もう できる」に まとめた やること（t.grad = { kidId: [{from, back}] }）は、まとめた 日から もどした 日の まえの日まで
  // ひとつずつ には 出さず、その子の 「もう できる」（bundle）の 中に 出す。まとめた 日より まえの きろくは そのまま
  function graduatedOn(t, kid, date) {
    return ((t.grad || {})[kid] || []).some(function (p) { return date >= p.from && (!p.back || date < p.back); });
  }
  function graduatedNow(t, kid) {
    return ((t.grad || {})[kid] || []).some(function (p) { return !p.back; });
  }
  // 「もう できる」は いちばん 上（なれた ことを さきに 1回 おして、のこりの チャレンジへ）
  function tasksFor(tasks, kid, date) {
    var list = (tasks || []).filter(function (t) { return t.bundle ? bundleOn(tasks, t, kid, date) : taskOn(t, kid, date); });
    return list.filter(function (t) { return t.bundle; }).concat(list.filter(function (t) { return !t.bundle; }));
  }
  // まとめ（「もう できる」）: 子どもごとに 1つの やること（bundle: true、kids: [その子]）。1タップで 1つと かぞえ、ポイントは
  //   まとめた ときの 合計（おうちの人が あとで かえられる）。中身が ある 日だけ 出す
  function bundleOf(tasks, kid) {
    return (tasks || []).filter(function (t) { return t.bundle && t.kids && t.kids[0] === kid; })[0];
  }
  function bundleItems(tasks, kid, date) {
    return (tasks || []).filter(function (t) {
      return !t.bundle && t.active && (!t.kids || t.kids.indexOf(kid) >= 0) && graduatedOn(t, kid, date);
    });
  }
  function bundleOn(tasks, b, kid, date) {
    return b.active && !!b.kids && b.kids[0] === kid && bundleItems(tasks, kid, date).length > 0;
  }
  // まとめる めやす（2026-11-05 から）: 直近2週間で、その子に その やることが あった 日の 8割に「みました」で できた（毎日なら 14日で 12回）。
  //   回数の すくない もの（曜日だけ）は 最低4回 みられる よう、ある 日が 5回に なるまで 1週ずつ さかのぼる（6週まで）
  var GRAD_DAYS = 14, GRAD_MAX_DAYS = 42, GRAD_MIN = 4, GRAD_SCHED = 5, GRAD_RATE = 0.8;
  // 週に何回は 週で かぞえる: 今週を のぞく 直近2週（1週に 1回なら 4回 みられる よう 4週）のうち 8割の 週で n 回に とどいた
  function gradWeeks(data, t, kid, day) {
    var ws = (data.settings || {}).weekStart === 1 ? 1 : 0, start = weekDates(day, ws)[0], ok = 0, weeks = 0;
    var need = Math.max(2, Math.ceil(GRAD_MIN / t.repeat.n));
    for (var i = 1; i <= need; i++) {
      var d = dateOf(start);
      d.setDate(d.getDate() - 7 * i);
      var dates = weekDates(ymd(d), ws);
      if (!dates.some(function (x) { return taskOn(t, kid, x); })) continue;
      weeks++;
      var n = dates.filter(function (x) {
        var e = (data.days[x] || {})[kid];
        return e && e.approved && e.result && e.result.done.some(function (r) { return r.id === t.id; });
      }).length;
      if (n >= t.repeat.n) ok++;
    }
    return { done: ok, days: weeks, weeks: true, ready: weeks >= need && ok >= Math.round(need * GRAD_RATE) };
  }
  function gradStats(data, t, kid, day) {
    if (perWeek(t)) return gradWeeks(data, t, kid, day);
    var d = dateOf(day), done = 0, sched = 0;
    for (var i = 0; i < GRAD_MAX_DAYS; i++) {
      if (i >= GRAD_DAYS && i % 7 === 0 && sched >= GRAD_SCHED) break;   // 2週間 みて、たりなければ 1週ずつ
      var key = ymd(d);
      d.setDate(d.getDate() - 1);
      if (!taskOn(t, kid, key)) continue;
      sched++;
      var e = (data.days[key] || {})[kid];
      if (e && e.approved && e.result && e.result.done.some(function (x) { return x.id === t.id; })) done++;
    }
    return { done: done, days: sched, ready: sched >= GRAD_SCHED && done >= Math.max(GRAD_MIN, Math.ceil(sched * GRAD_RATE - 1e-9)) };
  }
  function yenOf(t, kid) { return t.yenByKid && t.yenByKid.hasOwnProperty(kid) ? t.yenByKid[kid] : t.yen; }
  function kidTasks(data, kid, date) { return tasksFor(data.tasks, kid, date); }

  // 管理ページ・ボードから おくられた やることを ととのえる。名前が からの ものは null
  function normTask(t, kidIds) {
    var name = String(t.name || "").trim().slice(0, MAX_TASK_NAME);
    if (!name) return null;
    var r = t.repeat || {}, repeat = { type: "daily" };
    if (r.type === "weekly") {
      var days = (r.days || []).map(function (d) { return int(d, -1); })
        .filter(function (d, i, a) { return d >= 0 && d <= 6 && a.indexOf(d) === i; }).sort();
      if (days.length) repeat = { type: "weekly", days: days };
    } else if (r.type === "perweek") {
      repeat = { type: "perweek", n: Math.max(1, Math.min(6, int(r.n, 1))) };
    } else if (r.type === "once" && isDate(r.date)) {
      repeat = { type: "once", date: r.date };
    }
    var kids = Array.isArray(t.kids) ? t.kids.filter(function (k) { return kidIds.indexOf(k) >= 0; }) : [];
    var task = {
      id: okId(t.id) ? t.id : uid("t"),
      name: name,
      kind: t.kind === "count" && repeat.type !== "perweek" ? "count" : "check",   // 週に何回は チェックだけ
      yen: Math.max(0, int(t.yen, 0)),
      kids: kids.length ? kids : null, // null は「みんな」（あとから ふえた子も ふくむ）
      repeat: repeat,
      slot: t.slot === "am" || t.slot === "pm" ? t.slot : null,
      active: t.active !== false,
    };
    // だいじ（2026-11-23）: 付けた ときだけ 持つ。子どもの 画面で 上の 箱に まとめる（kids.js の grouped）。「もう できる」には 付けない
    if (t.important === true) task.important = true;
    var kana = String(t.kana || "").trim().slice(0, MAX_TASK_NAME);
    if (kana && kana !== name) task.kana = kana;
    var byKid = {};
    Object.keys(t.yenByKid || {}).forEach(function (k) {
      if (kidIds.indexOf(k) >= 0) byKid[k] = Math.max(0, int(t.yenByKid[k], 0));
    });
    if (Object.keys(byKid).length) task.yenByKid = byKid;
    var grad = {};
    Object.keys(t.grad || {}).forEach(function (k) {
      if (kidIds.indexOf(k) < 0 || !Array.isArray(t.grad[k])) return;
      var list = t.grad[k].filter(function (p) { return p && isDate(p.from); }).map(function (p) {
        return isDate(p.back) ? { from: p.from, back: p.back } : { from: p.from };
      });
      if (list.length) grad[k] = list;
    });
    if (Object.keys(grad).length) task.grad = grad;
    return task;
  }
  function knownKid(data, kid) { return data.kids.some(function (k) { return k.id === kid; }); }
  // その子（いなければ 400）
  function kidOf(data, kid) {
    var k = data.kids.filter(function (x) { return x.id === kid; })[0];
    if (!k) throw httpError(400, "unknown kid");
    return k;
  }
  function dayEntry(data, date, kid) {
    data.days[date] = data.days[date] || {};
    var e = data.days[date][kid] = data.days[date][kid] || { checks: [], approved: false };
    e.counts = e.counts || {};
    return e;
  }
  // その日の その子の 記録（読むだけ。なければ 空の 記録で、データには 足さない）。counts は かならず ある（kids.js・admin.js も つかう）
  function entryOf(data, date, kid) {
    var e = ((data.days || {})[date] || {})[kid] || { checks: [], approved: false };
    e.counts = e.counts || {};
    return e;
  }
  // 子どもが なおせる いちばん 古い 日（先月1日。1月なら 前の 年の 12月1日）。day は 基準の 日（"YYYY-MM-DD"。ふつうは きょう）
  function editFrom(day) {
    var n = +day.slice(0, 4) * 12 + (+day.slice(5, 7)) - 2;
    return Math.floor(n / 12) + "-" + pad(n % 12 + 1) + "-01";
  }
  // 子どもが その日を なおせるか: きょう か、先月1日 からの すぎた日（kidDate・waitingPoints・kids.js の kidEditable が つかう）。
  //   now は きょうの 日（わたさなければ この 端末の きょう。ためす ときは 時計を 差しかえられる）
  function kidEditable(date, now) {
    now = now || today();
    return date >= editFrom(now) && date <= now;
  }
  // 子どもが チェックする 日。前の 版の「渡した」（data.paid）は 読みこみの ために のこすが、もう 使わない（2026-11-05 から）
  function kidDate(data, req) {
    var date = req.date == null ? today() : req.date;
    if (!isDate(date) || !kidEditable(date, today())) throw httpError(400, "bad date");
    return date;
  }
  // 「みました」の あとに 子どもが かえたら とりけす。もういちど みてもらう まで ポイントに たさない
  function unapprove(e) {
    e.approved = false;
    delete e.result;
    return e;
  }
  // その やることを なんかい やったか（チェックは 0 か 1、かいすうは ＋− の 数。kids.js・admin.js も つかう）
  function taskCount(t, e) {
    return t.kind === "count" ? int((e.counts || {})[t.id], 0) : ((e.checks || []).indexOf(t.id) >= 0 ? 1 : 0);
  }
  function snapshot(data, kid, e, date) {
    var active = kidTasks(data, kid, date), done = [];
    active.forEach(function (t) {
      var n = taskCount(t, e);
      if (n > 0) done.push({ id: t.id, name: t.name, yen: yenOf(t, kid), count: n });
    });
    e.result = { done: done, total: active.filter(function (t) { return required(t, e); }).length, yen: done.reduce(function (a, d) { return a + d.yen * d.count; }, 0) };
  }
  function earned(data, kid) {
    var total = 0;
    Object.keys(data.days).forEach(function (d) {
      var e = data.days[d][kid];
      if (e && e.approved && e.result) total += e.result.yen;
    });
    return total;
  }
  // もくひょう（2026-11-12）: 子どもごとに「○ポイント たまったら たっせい」。ポイントは「みました」の 日だけ かぞえる。
  //   こえた ぶんも そのまま 出す（54 / 50）。おうちの人が「こうかんした」を 押した ときに はじめて 1回分（size）へる
  //   （押すまで 金色の まま。まだ こうかん して もらって いないと 子どもにも わかる）。こうかんの 中身は 家庭に まかせる。
  //   kid.goal = { size, base, count, log }。size は 1回の 大きさ（はじめ 50）。base は 合計から ひく ぶん（こうかんした ぶんの 合計）。
  //   count・log は こうかんの 回数と 記録 [{date, size}]（データに のこす だけ。画面には 出さない。取り消しは ない）。
  //   大きさを かえても base は かえない（たまった ぶんは そのまま。届く前に 50 → 100 に すぐ できる）
  // ごほうびの メニュー（2026-11-24。前の 版で 外した「みんなの目標」「ごほうび交換」を 子どもごとに した もの）:
  //   おうちの人が 子どもごとに ごほうびを いくつか 作り（menu。6つまで）、どれを めざすかは 子どもが えらぶ（pick。がんばりカレンダーの もくひょうの はこ）。
  //   item = { id, icon, name, size, yen }。name が 空なら「もくひょう」。yen は こうかんした ときに おさいふに 入れる 金額（0 は お金で ない ごほうび。
  //   前の「1ポイント＝○円」（kid.walletRate）は 1つめの ごほうびの yen に うつした。お金に する 道を 1本に する）。
  //   えらびなおしても base は かえない（たまった ぶんは そのまま。小さい ごほうびに かえると その場で たっせい する ことも ある。こうかんは 鍵の あと）。
  //   size は えらんだ ごほうびの 大きさ（前の 版でも 読めるように のこす）。家族の 合算は まだ 作らない（作るなら 個人の 数を へらさない 別の ゲージ）
  var GOAL_SIZE = 50, MAX_GOAL = 9999, MAX_MENU = 6, MAX_GOAL_NAME = 16;
  var GOAL_ICONS = ["goal-flag", "gift", "party", "coins", "allowance", "shop-bag", "house", "boots"];
  function goalSizeOf(v) { return Math.max(1, Math.min(MAX_GOAL, int(v, GOAL_SIZE))); }
  function goalItem(m) {
    m = m || {};
    return { id: typeof m.id === "string" && /^g[\w-]{1,16}$/.test(m.id) ? m.id : uid("g"),
      icon: GOAL_ICONS.indexOf(m.icon) >= 0 ? m.icon : GOAL_ICONS[0],
      name: String(m.name || "").trim().slice(0, MAX_GOAL_NAME), size: goalSizeOf(m.size),
      yen: Math.max(0, Math.min(MAX_YEN, int(m.yen, 0))) };
  }
  function goalOf(kid) {
    var g = (kid && kid.goal) || {}, size = goalSizeOf(g.size);
    var menu = Array.isArray(g.menu) ? g.menu.slice(0, MAX_MENU).map(goalItem) : [];
    // メニューの ない 前の データは、いまの 大きさと 1ポイント＝○円 から 1つめを 作る
    if (!menu.length) menu = [goalItem({ id: "g1", size: size, yen: kid && kid.walletRate > 0 ? size * kid.walletRate : 0 })];
    var pick = menu.filter(function (m) { return m.id === g.pick; })[0] || menu[0];
    return { size: pick.size, base: Math.max(0, int(g.base, 0)), count: Math.max(0, int(g.count, 0)),
      log: Array.isArray(g.log) ? g.log : [], menu: menu, pick: pick.id };
  }
  function goalPicked(g) { return g.menu.filter(function (m) { return m.id === g.pick; })[0]; }
  // total: これまでの 合計 / progress: いまの もくひょうに たまった ぶん（size を こえる ことも ある）/ reached: とどいて いる /
  //   reachedToday: date の ぶんで とどいた / waiting: みました まちの ポイント
  function goalInfo(data, kidId, date) {
    var kid = (data.kids || []).filter(function (k) { return k.id === kidId; })[0], g = goalOf(kid);
    var total = earned(data, kidId), n = Math.max(0, total - g.base);
    var e = data.days[date] && data.days[date][kidId];
    var day = e && e.approved && e.result ? e.result.yen : 0;
    return {
      size: g.size, total: total, progress: n, reached: n >= g.size, reachedToday: day > 0 && n >= g.size && n - day < g.size,
      waiting: waitingPoints(data, kidId, date),
      // ごほうびの メニュー（えらぶ 画面で、どれに どこまで とどいて いるか を 見せる）と、いま めざして いる もの
      item: goalPicked(g), pick: g.pick,
      menu: g.menu.map(function (m) { return Object.assign({ reached: n >= m.size }, m); }),
    };
  }
  // 「みました」を まって いる ポイント（できたけど まだ おうちの人が みて いない 日。2026-11-20 テスターの 声:
  //   はなまるが ついても 0 / 50 の まま で わからない）。もくひょうには 入れず、ゲージの うすい 色と 一言で 見せるだけ。
  //   日は 子どもが なおせる はんい（先月1日〜その日。kidEditable）
  function waitingPoints(data, kidId, date) {
    var sum = 0;
    Object.keys(data.days || {}).forEach(function (d) {
      var e = data.days[d][kidId];
      if (!kidEditable(d, date) || !e || e.approved) return;
      var tmp = { checks: e.checks || [], counts: e.counts || {} };
      snapshot(data, kidId, tmp, d);
      sum += tmp.result.yen;
    });
    return sum;
  }
  // もくひょうを まだ もたない 子（前の 版の データ・新しい 子）は、これまでの 合計を まるごと 入れる（まだ 1回も こうかん して いない。
  //   2026-11-12 ユーザーの 方針。いまから はじめたい ときは、もくひょうを 合計に して「こうかんした」→ 数を もどす）
  function migrateGoals(data) {
    var changed = false;
    (data.kids || []).forEach(function (k) {
      if (!k.goal) k.goal = { size: GOAL_SIZE, base: 0, count: 0, log: [] };
      else if (Array.isArray(k.goal.menu) && k.goal.menu.length) return;
      // ごほうびの メニューを まだ もたない 子は、いまの もくひょうを 1つめに する（2026-11-24。1ポイント＝○円 も ここへ うつす）
      var g = goalOf(k);
      k.goal = Object.assign(k.goal, { size: g.size, menu: g.menu, pick: g.pick });
      changed = true;
    });
    return changed;
  }

  var routes = {
    "/api/kid/check": function (data, req) {
      if (!knownKid(data, req.kid)) throw httpError(400, "unknown kid");
      var date = kidDate(data, req), active = kidTasks(data, req.kid, date).map(function (t) { return t.id; });
      if (active.indexOf(req.taskId) < 0) throw httpError(400, "unknown task");
      var task = data.tasks.filter(function (t) { return t.id === req.taskId; })[0];
      if (req.done && perWeek(task) && weekDone(data, task, req.kid, date, date) >= task.repeat.n) throw httpError(409, "week done");
      var e = unapprove(dayEntry(data, date, req.kid));
      var checks = e.checks.filter(function (id) { return id !== req.taskId; });
      if (req.done) checks.push(req.taskId);
      e.checks = active.filter(function (id) { return checks.indexOf(id) >= 0; });
    },
    // 「いまから やる」: その日に 自分から はじめた やること（e.starts）。きょうだけ。ポイントは かわらない・「みました」も とりけさない
    //   できたら「じぶんから はじめた」に なる（starts と result.done の 両方に ある もの）
    "/api/kid/start": function (data, req) {
      if (!knownKid(data, req.kid)) throw httpError(400, "unknown kid");
      if (req.date != null && req.date !== today()) throw httpError(400, "bad date");
      var active = kidTasks(data, req.kid, today()).map(function (t) { return t.id; });
      if (active.indexOf(req.taskId) < 0) throw httpError(400, "unknown task");
      var e = dayEntry(data, today(), req.kid);
      e.starts = (e.starts || []).filter(function (id) { return id !== req.taskId; }).concat([req.taskId]);
    },
    "/api/kid/count": function (data, req) {
      if (!knownKid(data, req.kid)) throw httpError(400, "unknown kid");
      var date = kidDate(data, req);
      var task = kidTasks(data, req.kid, date).filter(function (t) { return t.id === req.taskId; })[0];
      if (!task || task.kind !== "count") throw httpError(400, "not a count task");
      var e = unapprove(dayEntry(data, date, req.kid));
      var n = int(e.counts[task.id], 0) + (int(req.delta, 0) > 0 ? 1 : -1);
      e.counts[task.id] = Math.max(0, Math.min(MAX_COUNT, n));
    },
    "/api/board/settings": function (data, req) {
      var s = data.settings;
      function hhmm(v, d) { return typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : d; }
      if ("weekStart" in req) s.weekStart = req.weekStart === 1 ? 1 : 0;
      if ("lowPower" in req) s.lowPower = !!req.lowPower;
      // 時計の表示（デジタル24時間・12時間・アナログ）と、みんなで 見る ところの 文字（自動・ひらがな・漢字・ふりがな。3つ 同じ 値。sameWords）
      if ("clock" in req) s.clock = ["d24", "d12", "analog"].indexOf(req.clock) >= 0 ? req.clock : "d24";
      if (req.words && typeof req.words === "object") {
        s.words = {};
        ["clock", "weather", "schedule"].forEach(function (k) {
          s.words[k] = ["auto", "kana", "kanji", "ruby"].indexOf(req.words[k]) >= 0 ? req.words[k] : "auto";
        });
        sameWords(s);
      }
      // 服装の 目安の 気温（半そで・上着・コート）。コートは 上着より 寒い ときに する
      if (req.clothes && typeof req.clothes === "object") {
        var t = function (v, d) { return Math.max(-10, Math.min(40, int(v, d))); };
        s.clothes = { short: t(req.clothes.short, 25), jacket: t(req.clothes.jacket, 15), coat: t(req.clothes.coat, 8) };
        s.clothes.coat = Math.min(s.clothes.coat, s.clothes.jacket);
      }
      if ("timeSlots" in req) s.timeSlots = !!req.timeSlots;
      if ("showAdvice" in req) s.showAdvice = req.showAdvice !== false;
      // 予定の時刻（何時から何時まで）を出すか。既定は出さない（時刻を大まかに入れている家庭もあるので）
      if ("eventTime" in req) s.eventTime = !!req.eventTime;
      if ("usage" in req) s.usage = USAGES.indexOf(req.usage) >= 0 ? req.usage : "board1";
      if (req.parentLock) s.parentLock = parentLock(req.parentLock);
      if ("location" in req) s.location = place(req.location);
      if ("calendar" in req) s.calendar = calendar(req.calendar);
      if ("parentName" in req) s.parentName = plainText(String(req.parentName || "")).trim().slice(0, 10);
      if (req.display) {
        ["weekday", "holiday"].forEach(function (k) {
          if (req.display[k]) {
            s.display[k] = { from: hhmm(req.display[k].from, s.display[k].from), to: hhmm(req.display[k].to, s.display[k].to) };
          }
        });
        // 30秒（0.5）〜60分。設定の 一覧は 30分まで だが、前に えらんだ 長い 値も そのまま 受ける
        if ("idleMinutes" in req.display) s.display.idleMinutes = Math.max(0.5, Math.min(60, parseFloat(req.display.idleMinutes) || 1));
      }
    },
    "/api/board/kids": function (data, req) {
      var known = {}, kids = [];
      data.kids.forEach(function (k) { known[k.id] = k; });
      (req.kids || []).forEach(function (k) {
        var name = String(k.name || "").trim().slice(0, MAX_NAME);
        if (!name) return;
        kids.push({
          id: known[k.id] ? k.id : uid("k"),
          name: name,
          color: COLORS.indexOf(k.color) >= 0 ? k.color : COLORS[kids.length % COLORS.length],
          active: k.active !== false,
          level: LEVELS.indexOf(k.level) >= 0 ? k.level : "lower",
          honor: HONORS.indexOf(k.honor) >= 0 ? k.honor : "",
          wallet: "wallet" in k ? !!k.wallet : !!(known[k.id] && known[k.id].wallet),
          // 漢字に ふりがな（文の だんかい。年齢の めやすとは べつ。送らなければ 前の まま。2026-11-18）
          ruby: "ruby" in k ? !!k.ruby : !!(known[k.id] && known[k.id].ruby),
          // 前の 版の 1ポイント＝○円（2026-11-24 から ごほうびの yen に うつした。前の 版に もどしても 動くように のこす）
          walletRate: "walletRate" in k ? Math.max(0, Math.min(MAX_RATE, int(k.walletRate, 0))) : (known[k.id] && known[k.id].walletRate) || 0,
        });
        // もくひょうは /api/parent/goal で かえる。ここでは 前の 値を のこす
        if (known[k.id] && known[k.id].goal) kids[kids.length - 1].goal = known[k.id].goal;
        // かんたん設定の「もくひょうに とどいたら おさいふに ○円」は、いま えらんで いる ごほうびの 金額（2026-11-24）
        if ("goalYen" in k) {
          var gy = goalOf(known[k.id] ? Object.assign({}, known[k.id], { goal: kids[kids.length - 1].goal }) : null);
          goalPicked(gy).yen = Math.max(0, Math.min(MAX_YEN, int(k.goalYen, 0)));
          kids[kids.length - 1].goal = gy;
        }
      });
      Object.keys(known).forEach(function (id) {
        if (!kids.some(function (k) { return k.id === id; })) kids.push(Object.assign({}, known[id], { active: false }));
      });
      var shown = kids.filter(function (k) { return k.active; }).length;
      var before = data.kids.filter(function (k) { return k.active !== false; }).length;
      if (!shown) throw httpError(400, "表示する子どもが1人もいません");
      // ふやす ときだけ 止める（前の データで 多かった ときも いまの 子は けさない）
      if (shown > MAX_KIDS && shown > before) throw httpError(400, "表示できるのは " + MAX_KIDS + " 人までです");
      data.kids = kids;
    },
    // ボードの 親モードから「1回だけ」の やることを たす・なおす・けす（ふだんの やることは 管理ページで かえる）
    "/api/board/task": function (data, req) {
      if (req.remove) {
        data.tasks = data.tasks.filter(function (t) { return !(t.id === req.remove && t.repeat.type === "once"); });
        return;
      }
      // なおす: 名前・だれが・日にち・ポイント だけ。id は そのまま（その日の チェックは のこる）
      if (req.edit) {
        var e = req.edit, cur = data.tasks.filter(function (t) { return t.id === e.id && t.repeat.type === "once"; })[0];
        if (!cur) throw httpError(404, "みつかりません");
        if (!isDate(e.date)) throw httpError(400, "bad date");
        var n = normTask({ name: e.name, kids: e.kids, yen: e.yen, kind: "check", repeat: { type: "once", date: e.date } },
          data.kids.map(function (k) { return k.id; }));
        if (!n) throw httpError(400, "やることが まだ はいっていません");
        if (n.name !== cur.name) delete cur.kana;          // ひらがなは 前の 名前の もの
        if (cur.yenByKid && n.yen !== cur.yen) delete cur.yenByKid; // ポイントを かえたら 子どもごとの ポイントは やめる
        cur.name = n.name; cur.kids = n.kids; cur.yen = n.yen; cur.repeat = n.repeat;
        return;
      }
      var a = req.add || {};
      if (!isDate(a.date)) throw httpError(400, "bad date");
      var t = normTask({ name: a.name, kids: a.kids, yen: a.yen, kind: "check", repeat: { type: "once", date: a.date } },
        data.kids.map(function (k) { return k.id; }));
      if (!t) throw httpError(400, "やることが まだ はいっていません");
      data.tasks.push(t);
    },
    // がんばりチェック（おうちの人）。「みました」・取り消しは { date, kid, approved } だけ 送る: checks・counts が なければ いまの 記録の まま
    //   （2026-12-04。つないだ スマホの 古い 一覧を 送ると、あとから 子どもが つけた 分が 消えた。前の 版の スマホは いまも 丸ごと 送って くる）。
    //   task: { id, done } か { id, delta } は その 1つだけ かえる（みました は いまの まま）。いっしょに 来る checks・counts・approved は
    //   この 欄を 知らない 前の 版の 置いた端末の ための もので、見ない
    "/api/parent/day": function (data, req) {
      if (!isDate(req.date)) throw httpError(400, "bad date");
      if (!knownKid(data, req.kid)) throw httpError(400, "unknown kid");
      var e = dayEntry(data, req.date, req.kid), one = req.task;
      if (isObj(one)) {
        if (!okId(one.id)) throw httpError(400, "bad task");
        if ("delta" in one) e.counts[one.id] = Math.max(0, Math.min(MAX_COUNT, int(e.counts[one.id], 0) + (int(one.delta, 0) > 0 ? 1 : -1)));
        else e.checks = (e.checks || []).filter(function (id) { return id !== one.id; }).concat(one.done ? [one.id] : []);
      } else {
        if (Array.isArray(req.checks)) e.checks = req.checks.slice();
        if (isObj(req.counts)) {
          e.counts = {};
          Object.keys(req.counts).forEach(function (k) { e.counts[k] = Math.max(0, Math.min(MAX_COUNT, int(req.counts[k], 0))); });
        }
        e.approved = !!req.approved;
      }
      if (e.approved) snapshot(data, req.kid, e, req.date); else delete e.result;
    },
    // 家族の やることを まるごと おきかえる
    // まとめた しるし（grad）と 「もう できる」（bundle）は おくられた ものを つかわず、おなじ id の いまの やることから 引きつぐ
    //   （まとめる・もどすは 専用の ルートだけで かえる）。「もう できる」で かえられるのは 名前・ポイント・ごぜん/ごご・使う/使わない だけ。
    //   中身が のこって いる 「もう できる」は けさない（けすと まとめた やることが どこにも 出なく なる）
    // known: 送った 画面が 知って いた やることの id（2026-12-04）。知らない うちに 増えた もの（ボードで 足した 1回だけ など）は 消さない。
    //   知って いて 送って こない ものは 消した もの。known の ない 前の 版の スマホからは 今までどおり 送られた とおりに する
    "/api/parent/tasks": function (data, req) {
      var ids = data.kids.map(function (k) { return k.id; }), grads = {}, bundles = {};
      data.tasks.forEach(function (t) {
        if (t.grad) grads[t.id] = t.grad;
        if (t.bundle) bundles[t.id] = t;
      });
      var next = (req.tasks || []).map(function (t) {
        var n = normTask(t, ids);
        if (!n) return null;
        delete n.grad;
        if (grads[n.id]) n.grad = grads[n.id];
        if (bundles[n.id]) {
          Object.assign(n, { bundle: true, kids: bundles[n.id].kids, kind: "check", repeat: { type: "daily" } });
          delete n.yenByKid;
          delete n.important;
        }
        return n;
      }).filter(Boolean);
      Object.keys(bundles).forEach(function (id) {
        var b = bundles[id];
        if (next.some(function (t) { return t.id === id; })) return;
        if (data.tasks.some(function (t) { return !t.bundle && graduatedNow(t, b.kids[0]); })) next.push(b);
      });
      if (Array.isArray(req.known)) data.tasks.forEach(function (t) {
        if (req.known.indexOf(t.id) < 0 && !next.some(function (x) { return x.id === t.id; })) next.push(t);
      });
      data.tasks = next;
    },
    // もくひょうの 大きさ（子どもごと。1〜9999 ポイント）
    //   menu: ごほうびの メニューを まるごと かえる（1〜6つ。えらんで いた ものが なくなったら 1つめ）。
    //   size・yen: いま えらんで いる ごほうびの 大きさ・金額だけ かえる（前の 版の 設定画面・かんたん設定から）
    "/api/parent/goal": function (data, req) {
      var k = kidOf(data, req.kid), g = goalOf(k);
      function sizeOk(v) {
        var size = int(v, 0);
        if (size < 1 || size > MAX_GOAL) throw httpError(400, "もくひょうは 1〜" + MAX_GOAL + " の数字で入れてください");
        return size;
      }
      if (req.menu != null) {
        if (!Array.isArray(req.menu) || !req.menu.length || req.menu.length > MAX_MENU) throw httpError(400, "ごほうびは 1〜" + MAX_MENU + " つで入れてください");
        var seen = {};
        g.menu = req.menu.map(function (m) {
          sizeOk(m && m.size);
          var it = goalItem(m);
          if (seen[it.id]) it.id = uid("g");
          seen[it.id] = true;
          return it;
        });
        if (!g.menu.some(function (m) { return m.id === g.pick; })) g.pick = g.menu[0].id;
      }
      var cur = goalPicked(g);
      if (req.size != null) cur.size = sizeOk(req.size);
      if (req.yen != null) cur.yen = Math.max(0, Math.min(MAX_YEN, int(req.yen, 0)));
      g.size = cur.size;
      k.goal = g;
    },
    // どの ごほうびを めざすか（子ども。たまった ぶんは かわらない）
    "/api/kid/goal-pick": function (data, req) {
      var k = kidOf(data, req.kid), g = goalOf(k);
      if (!g.menu.some(function (m) { return m.id === req.pick; })) throw httpError(400, "unknown goal");
      g.pick = req.pick;
      g.size = goalPicked(g).size;
      k.goal = g;
    },
    // こうかんした（おうちの人）: とどいて いれば 1回分 へらす。取り消しは ない（2026-11-18。まぎらわしいので なくした。
    //   ずれたら おうちで おさいふの 記録などで 合わせる）。
    //   toWallet（円）が あれば おさいふにも 入れる（おさいふを 使う 子だけ。金額は 画面で ごほうびの yen から 出して、
    //   おうちの人が 直せる。入れない ことも できる。自動では 入れない。2026-11-18）
    "/api/parent/goal-exchange": function (data, req) {
      var k = kidOf(data, req.kid), g = goalOf(k);
      if (!goalInfo(data, k.id, today()).reached) throw httpError(409, "まだ もくひょうに とどいて いません");
      var entry = { date: today(), size: g.size, item: g.pick };
      if (req.toWallet != null) {
        if (!k.wallet) throw httpError(400, "おさいふを使っていません");
        entry.walletRow = addLog(walletOf(data, k.id), { amount: yenAmount(req.toWallet), pocket: "wallet", what: "ポイントの交換", by: "parent", goal: true }).id;
      }
      g.base += g.size;
      g.count += 1;
      g.log = g.log.concat([entry]).slice(-100);
      k.goal = g;
    },
  };
  // まとめる: ひとつずつの やることから はずして その子の 「もう できる」に 入れ、「できるようになったこと」に のこす（きめるのは おうちの人）。
  //   「もう できる」の ポイントは、まとめた やることの ぶんを たす（おうちの人が あとで かえられる）
  function gradTask(data, req) {
    if (!knownKid(data, req.kid)) throw httpError(400, "unknown kid");
    var t = data.tasks.filter(function (x) { return x.id === req.taskId; })[0];
    if (!t) throw httpError(400, "unknown task");
    return t;
  }
  routes["/api/parent/graduate"] = function (data, req) {
    var t = gradTask(data, req);
    if (t.bundle || !t.active || t.repeat.type === "once" || (t.kids && t.kids.indexOf(req.kid) < 0)) throw httpError(400, "まとめられない やることです");
    if (graduatedNow(t, req.kid)) throw httpError(409, "もう まとめています");
    var day = today();
    var period = { from: day };
    t.grad = t.grad || {};
    (t.grad[req.kid] = t.grad[req.kid] || []).push(period);
    var b = bundleOf(data.tasks, req.kid);
    if (!b) {
      b = { id: uid("t"), name: BUNDLE_NAME, kind: "check", yen: 0, kids: [req.kid], repeat: { type: "daily" }, slot: null, active: true, bundle: true };
      data.tasks.push(b);
    }
    b.active = true;
    b.yen += yenOf(t, req.kid);
    // きょう もう チェック して いたら、「もう できる」を チェック した ことに する（みました の あとの きろく（result）は そのまま）
    //   was: まとめる 前の きょうの チェック（t: この やること、b:「もう できる」）。きょうの うちに 戻した ときに 使う（ungraduate）
    var e = (data.days[day] || {})[req.kid];
    if (e) period.was = { t: (e.checks || []).indexOf(t.id) >= 0, b: (e.checks || []).indexOf(b.id) >= 0 };
    if (e && ((e.checks || []).indexOf(t.id) >= 0 || int((e.counts || {})[t.id], 0) > 0)) {
      e.checks = e.checks.filter(function (id) { return id !== t.id && id !== b.id; }).concat([b.id]);
    }
    var g = { id: uid("gr"), kid: req.kid, taskId: t.id, name: t.name, date: day };
    if (t.kana) g.kana = t.kana;
    data.graduations.push(g);
  };
  // まとめた 日の うちに 戻した（押しまちがい）ときは、きょうの チェックも 戻す（2026-12-04。戻すと その日の チェックが 消えた）。
  //   まとめた あとに「もう できる」を さわって いなければ まとめる 前の まま、さわって いれば「もう できる」と 同じに する
  function undoToday(data, kid, t, b, p, day) {
    var e = (data.days[day] || {})[kid];
    if (!e || !p || p.from !== day) return;
    var on = e.checks.indexOf(b.id) >= 0, was = p.was || { t: false, b: false };
    var untouched = p.was && on === (was.b || was.t || (t.kind === "count" && int((e.counts || {})[t.id], 0) > 0));
    if (t.kind !== "count" && (untouched ? was.t : on) && e.checks.indexOf(t.id) < 0) e.checks.push(t.id);
    // 中身が なくなった「もう できる」の チェックは 外す（また まとめた ときに はじめから ついて いない ように）
    if (!bundleItems(data.tasks, kid, day).length) e.checks = e.checks.filter(function (id) { return id !== b.id; });
  }
  // できなくなったら、やることに もどす（せめない。きろくは のこして 子どもの 画面には 出さない）
  routes["/api/parent/ungraduate"] = function (data, req) {
    var t = gradTask(data, req), day = today();
    var open = ((t.grad || {})[req.kid] || []).filter(function (p) { return !p.back; });
    if (!open.length) throw httpError(409, "まとめていません");
    open.forEach(function (p) { p.back = day; });
    var b = bundleOf(data.tasks, req.kid);
    if (b) undoToday(data, req.kid, t, b, open[0], day);
    open.forEach(function (p) { delete p.was; });
    if (b) b.yen = Math.max(0, b.yen - yenOf(t, req.kid));
    data.graduations.forEach(function (g) { if (g.kid === req.kid && g.taskId === t.id && !g.back) g.back = day; });
  };
  // おうちの人の コメント（Pro。あとから いつでも かえられる。子どもの 段の 地図に 出る）。
  //   note は 前の 版の 子どもの 感想（2026-11-05 から 聞かない。データには のこすが どこにも 出さない）
  var MAX_NOTE = 100;
  routes["/api/parent/graduation-comment"] = function (data, req) {
    var g = data.graduations.filter(function (x) { return x.id === req.id; })[0];
    if (!g) throw httpError(400, "unknown graduation");
    var c = String(req.comment || "").trim().slice(0, MAX_NOTE);
    if (c) g.comment = c;
    else delete g.comment;
  };
  // ---- おさいふ（2026-11-18）----
  //   入れる（おこづかい・お年玉・ポイントの こうかん など。おさいふか ちょきんに）・ちょきんから おさいふへ・行を けす は おうちの人（鍵の あと）。
  //   使った・ちょきんする（おさいふ → ちょきん）・ほしいもの は 本人。使った ときに 親の 承認は ない（見せ方は「ほしいもの の ために 計画して ためる」。監視に しない）。
  //   おさいふが マイナスに なっても とめない（入れわすれも ある。きびしく しない）
  var MAX_YEN = 999999, MAX_WHAT = 20, MAX_WANTS = 10, MAX_LOG = 5000, MAX_RATE = 10000;
  function walletOf(data, kid) {
    if (!knownKid(data, kid)) throw httpError(400, "unknown kid");
    data.wallets = data.wallets || {};
    var w = data.wallets[kid] = data.wallets[kid] || {};
    w.wants = Array.isArray(w.wants) ? w.wants : [];
    w.log = Array.isArray(w.log) ? w.log : [];
    return w;
  }
  function yenAmount(v) {
    var n = int(v, 0);
    if (n < 1 || n > MAX_YEN) throw httpError(400, "金額は 1〜" + MAX_YEN + " の数字で入れてください");
    return n;
  }
  function whatText(v) { return String(v || "").trim().slice(0, MAX_WHAT); }
  function addLog(w, row) {
    if (w.log.length >= MAX_LOG) throw httpError(400, "記録がいっぱいです");
    row.id = uid("w");
    row.date = today();
    w.log.push(row);
    return row;
  }
  // のこり（おさいふ・ちょきん）と ほしいもの・記録（あたらしい 順）
  function walletInfo(data, kid) {
    var w = (data.wallets || {})[kid] || {}, log = Array.isArray(w.log) ? w.log : [], sum = { wallet: 0, kept: 0 };
    log.forEach(function (r) { sum[r.pocket === "kept" ? "kept" : "wallet"] += int(r.amount, 0); });
    return { wallet: sum.wallet, kept: sum.kept, wants: Array.isArray(w.wants) ? w.wants : [], log: log.slice().reverse() };
  }
  // 本人: spend {amount, what}（使った）/ save {amount}（おさいふから ちょきんに うつす。おさいふより 多くは だめ）/
  //   want {id?, name, price}（ほしいものを 足す・直す）/ removeWant id / bought id（買えた: ほしいものを 外して、その 値段を「使った」に 書く）
  routes["/api/kid/wallet"] = function (data, req) {
    var w = walletOf(data, req.kid);
    if (req.spend) {
      addLog(w, { amount: -yenAmount(req.spend.amount), pocket: "wallet", what: whatText(req.spend.what), by: "kid" });
      return;
    }
    if (req.save) {
      var s = yenAmount(req.save.amount), have = walletInfo(data, req.kid).wallet, sp = uid("p");
      if (s > have) throw httpError(400, "おさいふの おかねより おおいよ");
      addLog(w, { amount: -s, pocket: "wallet", what: "ちょきん", by: "kid", pair: sp });
      addLog(w, { amount: s, pocket: "kept", what: "ちょきん", by: "kid", pair: sp });
      return;
    }
    if (req.want) {
      var name = whatText(req.want.name), price = yenAmount(req.want.price);
      if (!name) throw httpError(400, "ほしいものが まだ はいっていません");
      var cur = w.wants.filter(function (x) { return x.id === req.want.id; })[0];
      if (cur) { cur.name = name; cur.price = price; return; }
      if (w.wants.length >= MAX_WANTS) throw httpError(400, "ほしいものは " + MAX_WANTS + "こまでです");
      w.wants.push({ id: uid("h"), name: name, price: price });
      return;
    }
    var id = req.removeWant || req.bought, x = w.wants.filter(function (y) { return y.id === id; })[0];
    if (!x) throw httpError(404, "みつかりません");
    w.wants = w.wants.filter(function (y) { return y !== x; });
    if (req.bought) addLog(w, { amount: -x.price, pocket: "wallet", what: x.name, by: "kid" });
  };
  // おうちの人: add {amount, what, pocket}（おさいふか ちょきんに 入れる）/ give {amount}（ちょきんから おさいふへ）/ remove 行の id（けす）
  routes["/api/parent/wallet"] = function (data, req) {
    var w = walletOf(data, req.kid);
    if (req.add) {
      addLog(w, { amount: yenAmount(req.add.amount), pocket: req.add.pocket === "kept" ? "kept" : "wallet", what: whatText(req.add.what), by: "parent" });
      return;
    }
    if (req.give) {
      var n = yenAmount(req.give.amount), pair = uid("p");
      addLog(w, { amount: -n, pocket: "kept", what: whatText(req.give.what), by: "parent", pair: pair });
      addLog(w, { amount: n, pocket: "wallet", what: whatText(req.give.what), by: "parent", pair: pair });
      return;
    }
    var r = w.log.filter(function (x) { return x.id === req.remove; })[0];
    if (!r) throw httpError(404, "みつかりません");
    w.log = w.log.filter(function (x) { return x !== r && !(r.pair && x.pair === r.pair); });
  };

  // 書き出したファイルから まるごと戻す。戻す前の状態は バックアップに のこす。
  //   大きさは 5MB まで（datafile.js も 読む 前に 見る）。形と id は ととのえてから 入れる（tidyShape・tidyIds。2026-11-27）
  var MAX_IMPORT = 5 * 1024 * 1024;
  function adultText(key, text) { return window.Words ? window.Words.adult(key) : text; }
  routes["/api/parent/import"] = function (data, req) {
    var d = req.data;
    if (!isObj(d) || !Array.isArray(d.kids) || !isObj(d.days)) {
      throw httpError(400, adultText("importNotOurs", "はなまるボードのファイルではありません"));
    }
    if (JSON.stringify(d).length > MAX_IMPORT) throw httpError(400, adultText("importTooBig", "ファイルが大きすぎます（5MB まで）"));
    tidyShape(d);
    migrateTasks(d);
    tidyIds(d);
    var old = storageGet(KEY);
    if (old && !dailySnapshot(today() + "-import", old)) storeWithRoom(BACKUP_PREFIX + today() + "-import", old);
    var keep = data.settings && data.settings.started, keepPro = data.settings && data.settings.pro;
    Object.keys(data).forEach(function (k) { delete data[k]; });
    Object.keys(d).forEach(function (k) { if (k !== "exportedAt" && k !== "today") data[k] = d[k]; });
    if (!data.settings || typeof data.settings !== "object") data.settings = {};
    // 前から 使っている 人の 印は 古いほうを のこす（印の ない 前の ファイルを 読み込んでも、この 端末で 始めた 日が 消えない）。
    //   ファイルに 印が なければ、読み込んだ データの いちばん 古い 記録の 日（2026-11-27。前は 読み込む 前の 印＝きょう に なった）
    var got = data.settings.started;
    if (!got || !isDate(got.at)) got = data.settings.started = { at: oldestDate(data), v: window.APP_VERSION || "" };
    if (keep && isDate(keep.at) && keep.at <= got.at) data.settings.started = keep;
    // 招待コードで 開いた 印も のこす（印の ない 控えを 読み込んでも 閉じない。両方 あれば 早い 日付。2026-11-27）
    var gotPro = data.settings.pro;
    if (keepPro && keepPro.at && (!(gotPro && gotPro.at) || (isDate(keepPro.at) && isDate(gotPro.at) && keepPro.at < gotPro.at))) data.settings.pro = keepPro;
  };
  // 招待コードで Pro を 開く（2026-11-20）。正しければ ボードの データに 印（settings.pro = { at: 開いた 日 }。つないだ スマホも Pro、書き出しにも 乗る）。
  //   何度 まちがえても 待たせない（照合の 値が ソースに あるので、待たせても 守りに ならない）
  routes["/api/parent/pro-code"] = function (data, req) {
    var norm = proCodeNorm(req.code);
    if (!norm || sha256(norm) !== PRO_CODE_HASH) throw httpError(400, "招待コードが違うようです。もう一度確かめてください");
    if (!(data.settings.pro && data.settings.pro.at)) data.settings.pro = { at: today() };
  };
  // 入れた コードを そろえる: 全角を 半角に（NFKC）、ハイフン・空白などの 英数字 いがいを 取り、大文字に
  function proCodeNorm(code) {
    var s = typeof code === "string" ? code : "";
    if (s.normalize) s = s.normalize("NFKC");
    return s.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  }
  // SHA-256（16進）。ルートは 同期で、置いた 端末の api.js で 動く。QR で ひらいた スマホの ブラウザ（http の LAN）には crypto.subtle が ないので 自前で 持つ
  function sha256(text) {
    var bytes = unescape(encodeURIComponent(String(text))), n = bytes.length, words = [], i, j;
    for (i = 0; i < n; i++) words[i >> 2] |= bytes.charCodeAt(i) << (24 - (i % 4) * 8);
    words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
    var len = ((n + 8) >> 6) * 16 + 16;
    for (i = words.length; i < len; i++) words[i] = words[i] | 0;
    words[len - 1] = n * 8;
    var K = [], H = [], p = 2, c = 0;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (c < 64) {
      for (j = 2; j * j <= p; j++) if (p % j === 0) break;
      if (j * j > p) { if (c < 8) H[c] = frac(Math.pow(p, 1 / 2)); K[c++] = frac(Math.pow(p, 1 / 3)); }
      p++;
    }
    function rot(x, r) { return (x >>> r) | (x << (32 - r)); }
    var w = [];
    for (i = 0; i < len; i += 16) {
      var a = H[0], b = H[1], cc = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (j = 0; j < 64; j++) {
        if (j < 16) w[j] = words[i + j] | 0;
        else {
          var x = w[j - 15], y = w[j - 2];
          w[j] = ((rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[j - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10)) + w[j - 16]) | 0;
        }
        var t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0;
        var t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & cc) ^ (b & cc))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = cc; cc = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + cc) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(function (v) { return ("0000000" + (v >>> 0).toString(16)).slice(-8); }).join("");
  }
  routes["/api/parent/settings"] = routes["/api/board/settings"];
  routes["/api/parent/kids"] = routes["/api/board/kids"];

  // まとめて 保存（2026-11-20）: calls = [{ path, body }] を 順に 1つの データに 通し、1つでも だめなら なにも かえない
  //   （設定 → 子ども → もくひょう…を 1つずつ 送ると、とちゅうの 400 や 通信の 切れで 一部だけ 保存された）。
  //   中の ルートは ふだんと 同じ 決まり・同じ 窓口（2台連携の 番号も 同じ）。入れ子と ファイルからの 読みこみ（控えを のこす）は 受けない。
  //   古い 置いた端末には この ルートが なく 404 に なるので、画面は BoardApi.postAll で 1つずつの 保存に もどす
  var BATCH_MAX = 30, BATCH_NOT = ["/api/parent/batch", "/api/parent/import"];
  routes["/api/parent/batch"] = function (data, req) {
    var calls = Array.isArray(req.calls) ? req.calls : [];
    if (!calls.length || calls.length > BATCH_MAX) throw httpError(400, "bad batch");
    var work = copy(data);
    calls.forEach(function (c) {
      if (!c || !routes.hasOwnProperty(c.path) || BATCH_NOT.indexOf(c.path) >= 0) throw httpError(400, "bad batch path");
      routes[c.path](work, copy(c.body || {}));
    });
    Object.keys(data).forEach(function (k) { delete data[k]; });
    Object.keys(work).forEach(function (k) { data[k] = work[k]; });
  };

  // 天気の地域（気象庁の府県予報区と一次細分区域のコード）。null は「えらんでいない」
  function place(req) {
    if (!req || !/^\d{6}$/.test(req.office) || !/^\d{6}$/.test(req.area)) return null;
    var p = { office: req.office, area: req.area, name: String(req.name || "").slice(0, 20) };
    // 市区町村（雨の時刻を その あたりで みる）。位置は ボードが 国土地理院の住所検索で しらべる
    if (req.city && /^\d{7}$/.test(req.city.code)) {
      p.city = { code: req.city.code, name: String(req.city.name || "").slice(0, 20), kana: String(req.city.kana || "").slice(0, 30) };
    }
    return p;
  }

  // カレンダーの よみこみ先。type: "none"（つかわない）/ "device"（この端末の カレンダー。アプリ）/ "ical"（iCal の URL）/ "gas"（Apps Script の URL）
  // null は「えらんでいない」（config.js の値を使う）
  function calendar(req) {
    if (!req || ["none", "device", "ical", "gas"].indexOf(req.type) < 0) return null;
    var url = String(req.url || "").trim();
    // この端末の カレンダー: 端末の カレンダーの id（数字）を えらぶ。URL は のこす（iCal に もどした ときに 入れなおさなくて よいように）
    if (req.type === "device") {
      var ids = (Array.isArray(req.ids) ? req.ids : []).map(String).filter(function (id, i, a) {
        return /^[0-9]{1,12}$/.test(id) && a.indexOf(id) === i;
      }).slice(0, 30);
      if (!ids.length) throw httpError(400, "予定を出すカレンダーを選んでください");
      return { type: "device", ids: ids, url: calUrlOk(url) ? url : "" };
    }
    // 「使わない」でも URL は のこす（また 使うときに 入れなおさなくて よいように）
    if (req.type === "none") return { type: "none", url: calUrlOk(url) ? url : "" };
    if (!calUrlOk(url)) throw httpError(400, "カレンダーの URL は https:// で始まるものを入れてください");
    // iCal か Apps Script かは URL で きめる（画面では「URL を貼る」1つ。前は 2つ あって、取りちがえると 読めなかった。2026-11-21）
    return { type: gasUrl(url) ? "gas" : "ical", url: url };
  }
  function calUrlOk(url) { return /^(https|webcal):\/\/\S+$/i.test(url) && url.length <= 2000; }
  // Apps Script の ウェブアプリの URL（https://script.google.com/macros/s/…/exec。Workspace は /a/<ドメイン>/macros/…）
  function gasUrl(url) {
    return /^https:\/\/script\.google(usercontent)?\.com\/(a\/[^\/]+\/)?macros\//i.test(String(url || "").trim());
  }

  // 親モードの鍵。"none"（なし）/ "easy"（計算問題）/ "pin"（4桁の番号）。
  // resetAt: 番号を わすれて 入れなおしを はじめた 時刻（ミリ秒）。24時間 たつと 計算問題で ひらける（setup.js の ParentLock）。
  // 送られて こなければ 消す（番号で ひらけた・設定を 保存した）。番号の ない "pin"（前の データ）は 計算問題に する
  function parentLock(req) {
    if (req.type === "pin") {
      if (!/^\d{4}$/.test(String(req.pin || ""))) throw httpError(400, "鍵の4桁の番号を入れてください");
      var lock = { type: "pin", pin: String(req.pin) };
      if (typeof req.resetAt === "number" && isFinite(req.resetAt)) lock.resetAt = req.resetAt;
      return lock;
    }
    return { type: req.type === "easy" ? "easy" : "none" };
  }

  // ---- 2台連携 ----
  // ---- この端末の カレンダー（アプリの EchoBoard.listCalendars・calendarEvents。2026-11-21） ----
  function devCal() {
    var eb = hostWin().EchoBoard;
    return eb && typeof eb.listCalendars === "function" ? eb : null;
  }
  // { provider（カレンダーが ある 端末か）, permitted（読む 許可）, list: [{id, name, account, color, primary}] }
  function localCalList() {
    var eb = devCal(), st = {};
    if (!eb) return { provider: false, permitted: false, list: [] };
    try { st = JSON.parse(eb.calendarState()) || {}; } catch (e) { /* ふるい アプリ */ }
    var list = [];
    if (st.permitted) { try { list = JSON.parse(eb.listCalendars()) || []; } catch (e) { /* 空 */ } }
    return { provider: !!st.provider, permitted: !!st.permitted, list: list };
  }
  // きょうの 0時から days 日分の 予定 → [{title, start, end, allDay}]（start・end は ISO。ical.js と おなじ 形）
  function localCalEvents(ids, days) {
    var eb = devCal();
    if (!eb) throw httpError(503, "この端末ではカレンダーを読めません");
    var now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var raw = JSON.parse(eb.calendarEvents((ids || []).join(","), from, from + days * 24 * 60 * 60 * 1000)) || [];
    return raw.map(function (e) {
      return { title: String(e.title || ""), start: new Date(e.start).toISOString(), end: new Date(e.end).toISOString(), allDay: !!e.allDay };
    });
  }
  // つないだ スマホ（アプリ）・QR の ブラウザから 置いた端末に 読んで もらう
  function boardGet(path) {
    if (REMOTE) return remoteCall("GET", path);
    return fetch(path, { cache: "no-store", headers: authHeaders() }).then(function (r) {
      pairCheck(r);
      if (!r.ok) throw httpError(r.status, "HTTP " + r.status);
      return r.json();
    });
  }
  var CAL_DAYS = 7; // events.js と おなじ

  function remoteConf() {
    try { return JSON.parse(storageGet(REMOTE_KEY) || "null"); } catch (e) { return null; }
  }
  // がんばり項目（admin.html）は 設定画面の iframe の 中で うごくので、アプリの 窓口は 親の 画面の ものを つかう
  function hostWin() {
    try { if (!window.EchoBoard && window.parent !== window && window.parent.EchoBoard) return window.parent; } catch (e) { /* べつの 場所 */ }
    return window;
  }
  // 設定の 中の がんばり管理（iframe）では、Capacitor の 通信を 親の 画面の もので 呼ぶ。iframe の 中にも Capacitor は
  //   入るが、呼ぶと 返事が iframe に 戻って こない（11-18 に Xiaomi 13T の 実機で 確かめた: iframe からは 15秒 返事なし、
  //   親からは 94ms。テスターの 声「つないだ スマホで がんばりチェックが 空」の 原因）。親が なければ 自分の もの
  function nativeHttp() {
    var wins = [];
    try { if (window.top !== window) wins.push(window.top); } catch (e) { /* べつの 場所 */ }
    try { if (window.parent !== window && window.parent !== window.top) wins.push(window.parent); } catch (e) { /* べつの 場所 */ }
    wins.push(window);
    for (var i = 0; i < wins.length; i++) {
      try {
        var c = wins[i].Capacitor, h = c && c.Plugins && c.Plugins.CapacitorHttp;
        if (h && typeof h.request === "function") return h;
      } catch (e) { /* よめない */ }
    }
    return null;
  }
  function request(base, method, path, body, token) {
    var http = nativeHttp();
    if (!http) return Promise.reject(httpError(500, "アプリの中でだけ つなげます"));
    // 返事が 来ないまま 止まらない ように、20秒で あきらめる（理由を 画面に 出せる ように）。
    //   readTimeout は 置いた端末の アプリが 答えるのを まつ 10秒（LanServer の 504）より 長く する
    var call = http.request({
      url: base + path, method: method, data: body,
      headers: { "Content-Type": "application/json", "X-Board-Token": token || "" },
      connectTimeout: 4000, readTimeout: 15000,
    });
    var late = new Promise(function (resolve, reject) {
      setTimeout(function () { reject(httpError(504, "置いてある端末から返事がありません")); }, 20000);
    });
    return Promise.race([call, late]).then(function (r) {
      var d = r.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
      if (r.status >= 400) throw httpError(r.status, (d && d.error) || "HTTP " + r.status);
      return d;
    });
  }
  // 同じ Wi-Fi の 置いた端末を さがす（NSD。MainActivity.findBoards）→ [{name, host, port}]
  function findBoards(ms) {
    return new Promise(function (resolve) {
      var w = hostWin(), eb = w.EchoBoard;
      if (!eb || !eb.findBoards) return resolve([]);
      function done(ev) { w.removeEventListener("board:found-done", done); resolve(ev.detail || []); }
      w.addEventListener("board:found-done", done);
      eb.findBoards(ms || 6000);
    });
  }
  // つなぐ先。まえの 場所に つながらなければ（IP アドレスが かわった など）名前で さがしなおす。
  //   名前の ちがう 端末には かえない（前は 1台だけ 見つかると その 端末に つなぎ先を 書きかえて いた。11-18 に Xiaomi が
  //   止めて いた 置いた端末の かわりに 別の 家の 端末（.9）を つなぎ先に して、番号ちがいに なって いた）
  var remoteBase = null, resolving = null;
  function resolveRemote() {
    if (remoteBase) return Promise.resolve(remoteBase);
    if (resolving) return resolving;
    var c = remoteConf(), base = "http://" + c.host + ":" + c.port;
    resolving = request(base, "GET", "/ping").then(function () { return base; }, function () {
      return findBoards(8000).then(function (list) {
        var hit = list.filter(function (b) { return b.name === c.name; })[0];
        if (!hit) throw httpError(503, "置いてある端末が見つかりません");
        c.host = hit.host;
        c.port = hit.port;
        c.name = hit.name;
        storageSet(REMOTE_KEY, JSON.stringify(c));
        return "http://" + hit.host + ":" + hit.port;
      });
    }).then(function (b) { remoteBase = b; resolving = null; return b; }, function (e) { resolving = null; throw e; });
    return resolving;
  }
  function remoteCall(method, path, body) {
    var c = remoteConf();
    return resolveRemote().then(function (base) { return request(base, method, path, body, c.token); })
      .catch(function (e) {
        // つぎは さがしなおす: 見つからない（503）か 返事が ない（status なし）とき だけ。
        //   504 は 置いた端末は いるが アプリが 答えない（LanServer）ので さがしなおさない（遅い だけで さがしに 行かない）
        if (!e.status || e.status === 503) remoteBase = null;
        throw e;
      });
  }
  // ブラウザで 置いた端末に つながらない（番号が ない・ちがう）とき
  var PAIR_AGAIN = "置いてある端末の設定「この端末」の QR コードを、もう一度読み取ってください（つなぐための番号が合いません）";
  // 番号を 何回も まちがえて しばらく 断られて いる（LanServer の PairGuard。429）
  function waitError() { return httpError(429, window.Words ? window.Words.adult("connWait") : "しばらく待ってから、もう一度ためしてください"); }
  // ブラウザで 置いた端末に 断られた とき（番号ちがい 401・番号の まちがいが 多くて 待ち 429）
  function pairCheck(r) {
    if (r.status === 401) throw httpError(401, PAIR_AGAIN);
    if (r.status === 429) throw waitError();
  }
  // 置いた端末に おくる ときの ヘッダー（QR の 番号）
  function authHeaders(extra) {
    var h = extra || {}, t = urlToken() || storageGet(TOKEN_KEY);
    if (t) h["X-Board-Token"] = t;
    return h;
  }

  // ---- 外から使う窓口 ----
  window.BoardApi = {
    // データが この端末の 中に あるか（置いた端末・スマホだけ）。つないで いる スマホは false
    local: LOCAL && !REMOTE && !VIEW,
    // Web 版。予定は まだ よめない（ブラウザからは CORS で よめず、中継は クラウド版で 作る）
    web: WEB,
    remote: REMOTE && !VIEW,
    // 家の 外から 見る（見るだけ。view.js）
    view: VIEW,
    // 見るだけの 画面で 出す 写し（ドライブの 控えの 中身）を メモリに 入れる。localStorage には 書かない（閉じたら 消える）
    viewSet: function (data) {
      if (!VIEW) return false;
      if (!isObj(data) || !Array.isArray(data.kids) || !isObj(data.days)) return false;
      // 大きさは 読み込みと 同じ 5MB まで。形と id は fill の 中で ととのえる
      var raw = JSON.stringify(data);
      if (raw.length > MAX_IMPORT) return false;
      var d = JSON.parse(raw);
      if (!d.settings || typeof d.settings !== "object") d.settings = {};
      fill(d);
      viewData = d;
      return true;
    },
    remoteName: function () { var c = remoteConf(); return c ? c.name : ""; },
    // つないだ スマホで 置いた端末に つながらない 理由（番号ちがい・番号の まちがいが 多くて 待ち・見つからない・返事なし）。ほかの まちがいは null
    //   （つながらない とき「つながらない」しか 出ず、入れ直しに なった。11-18 テスターの 声）
    connWhy: function (e) {
      if (!REMOTE || !e) return null;
      var key = e.status === 401 ? "connPair" : e.status === 429 ? "connWait" : e.status === 503 ? "connMissing"
        : !e.status || e.status === 504 ? "connNoReply" : null;
      if (key && window.Trouble) window.Trouble.log("CONN-" + (e.status || 0), window.Words ? window.Words.adult(key) : key);   // 困りごとの 記録（trouble.js）
      return key && window.Words ? window.Words.adult(key) : null;
    },
    // ブラウザから 置いた端末の 番号つきで ひらいて いるか（おうちの人）
    paired: !LOCAL && !VIEW && !!(urlToken() || storageGet(TOKEN_KEY)),
    authHeaders: authHeaders,
    findBoards: findBoards,
    // つなぐ。置いた端末の 番号で ためして、よければ おぼえる
    connect: function (board, token) {
      var base = "http://" + board.host + ":" + board.port;
      return request(base, "GET", "/api/state", undefined, token).then(function () {
        storageSet(REMOTE_KEY, JSON.stringify({ name: board.name, host: board.host, port: board.port, token: token }));
      });
    },
    disconnect: function () { try { localStorage.removeItem(REMOTE_KEY); } catch (e) { /* のこっても よい */ } },
    // 置いた端末: LanServer（MainActivity）から たのまれた /api/... を ここで 処理して かえす
    lanServe: function (id, method, path, bodyText) {
      var eb = window.EchoBoard;
      function reply(status, body) { try { eb.lanReply(id, status, JSON.stringify(body)); } catch (e) { /* アプリでない */ } }
      try {
        if (!LOCAL || REMOTE) return reply(503, { error: "この端末には データが ありません" });
        if (method === "GET" && path === "/api/state") {
          var d = load();
          d.today = today();
          // 本体に 新しい 版が あるか（つないだ スマホに「本体で更新してください」を 出す。update.js。保存は しない）
          // version: 置いた端末の アプリの 版（つないだ スマホの アプリが 自分の 版と くらべる。0.1.20 から。ない のは それより 前）
          d.board = { update: !!(window.Update && window.Update.self()), version: window.APP_VERSION || "" };
          return reply(200, d);
        }
        // 予定: 置いた端末の カレンダーの 一覧と、えらんだ カレンダーの 予定（つないだ スマホの 設定・ボードの 予定に）
        if (method === "GET" && path === "/api/calendar/list") return reply(200, localCalList());
        if (method === "GET" && path === "/api/calendar/events") {
          var cal = load().settings.calendar;
          if (!cal || cal.type !== "device") return reply(200, { events: [] });
          return reply(200, { events: localCalEvents(cal.ids, CAL_DAYS) });
        }
        if (method !== "POST" || !routes[path]) return reply(404, { error: "not found" });
        var data = load();
        routes[path](data, JSON.parse(bodyText || "{}"));
        save(data);
        reply(200, { ok: true });
        window.dispatchEvent(new Event("board:reload")); // スマホで かえた ものを ボードにも
      } catch (e) {
        reply(e.status || 500, { error: e.message || "error" });
      }
    },
    // ママ・パパのページと ボード（どちらも dashboard/ の 中。置いた端末の LanServer も 同じ 名前で 配る）
    adminUrl: "admin.html",
    boardUrl: "index.html",
    // ローカル版で まだ はじめの せっていを していないか
    needsSetup: function () { if (VIEW) return false; restoreFromFile(); return LOCAL && !REMOTE && !storageGet(KEY); },
    // この端末の 中に 子ども・記録が あるか（置いた端末に つなぐ まえに「消えません」と しらせる）
    hasRecords: function () {
      if (!LOCAL || REMOTE || VIEW) return false;
      try { var d = JSON.parse(storageGet(KEY) || "null"); return !!d && ((d.kids || []).length > 0 || Object.keys(d.days || {}).length > 0); } catch (e) { return false; }
    },
    // その日に その子に 出る やること・その子の 金額
    tasksFor: tasksFor,
    // 週に何回: その週に（skip の 日を のぞいて）チェックした 日の 数 / その日の 数に 入れるか
    weekDone: weekDone,
    required: required,
    graduatedNow: graduatedNow,
    // 表示できる 子どもの 数（無料も Pro も おなじ）。画面で「＋ 追加」を 止めるのに つかう
    maxKids: MAX_KIDS,
    // Pro か（段の 地図・コメント・ふりかえり）。ビルドの -Pro か、招待コードで 開いた 印（state は /api/state の 中身。なければ ビルドの 印だけ）
    isPro: function (state) { return PRO || !!(state && state.settings && state.settings.pro && state.settings.pro.at); },
    // かんたん設定の やり直しで 金額の 欄を さわらなければ、この子の いまの ごほうびの 金額を そのまま に するか（setup.js の save）。
    //   前から おさいふを 使う 子（yen 0 は お金で ない ごほうび。ほかの 子の 金額で 埋めない。2026-11-27）と、金額の ある 子。
    //   はじめて おさいふを 使う 子（金額 0）は false（欄の 金額が 入る）
    keepGoalYen: function (state, kidId) {
      var k = ((state && state.kids) || []).filter(function (x) { return x.id && x.id === kidId; })[0];
      return !!k && (!!k.wallet || goalInfo(state, k.id, "").item.yen > 0);
    },
    // -Pro で 作った ビルドか（招待コードの 欄を 出さない）
    proBuild: PRO,
    // 招待コードの 照合に 使う 値（そろえてから SHA-256。テストで 使う）
    proCodeHash: function (code) { return sha256(proCodeNorm(code)); },
    bundleItems: bundleItems,
    gradStats: gradStats,
    weekDates: weekDates,
    // その日の 記録（読むだけ）・やった 回数・子どもが なおせる 日（先月1日〜きょう）
    entry: entryOf,
    taskCount: taskCount,
    editFrom: editFrom,
    kidEditable: kidEditable,
    // この端末の カレンダー。一覧 → Promise({ provider, permitted, list })。つないで いれば 置いた端末の もの
    //   （つないだ スマホでは 許可を 聞けない。許可は 置いた端末で）
    calendarList: function () {
      if (VIEW) return Promise.resolve({ provider: null, permitted: false, list: [] });
      if (LOCAL && !REMOTE) return Promise.resolve(localCalList());
      return boardGet("/api/calendar/list");
    },
    // カレンダーを 読む 許可を 聞く（この端末の アプリだけ。答えは "board:calendar" イベント）。聞けなければ false
    requestCalendar: function () {
      var eb = devCal();
      if (!eb || !LOCAL || REMOTE || typeof eb.requestCalendar !== "function") return false;
      eb.requestCalendar();
      return true;
    },
    // 予定 → Promise([{title, start, end, allDay}])。ids は この端末で 読む ときの カレンダー
    calendarEvents: function (ids, days) {
      if (VIEW) return Promise.resolve([]);
      if (LOCAL && !REMOTE) {
        try { return Promise.resolve(localCalEvents(ids, days || CAL_DAYS)); } catch (e) { return Promise.reject(e); }
      }
      return boardGet("/api/calendar/events").then(function (r) { return (r && r.events) || []; });
    },
    // 予定の URL の よくある まちがい。Google カレンダーの 共有リンク（…/calendar/u/0?cid=…）や 画面の URL は
    //   iCal では ないので 読めない（「予定が わからないよ」に なる）。"share" なら Words の calShareLink を 出す
    gasUrl: gasUrl,
    calUrlProblem: function (url) {
      url = String(url || "").trim();
      return /^https?:\/\/calendar\.google\.com\//i.test(url) && !/\/calendar\/ical\//i.test(url) ? "share" : "";
    },
    // 使い方（settings.usage）。決めていないときは、この端末の中なら board1、置いた端末を開いた ブラウザなら board2
    usage: function (s) {
      var u = s && s.usage;
      // 見るだけの 画面は スマホと 同じ（画面を 暗く しない・画面の 設定を 出さない）
      if (VIEW) return "phone";
      return USAGES.indexOf(u) >= 0 ? u : LOCAL ? "board1" : "board2";
    },
    yenOf: yenOf,
    // 子どもの もくひょうの すすみ（state は /api/state の 中身。date は きょう）
    goalInfo: goalInfo,
    goalSize: GOAL_SIZE,
    goalIcons: GOAL_ICONS,
    // 数の 上限（画面の 入力欄・FAQ の 数字と あうかを test-api.mjs で 確かめる）
    limits: { kids: MAX_KIDS, name: MAX_NAME, taskName: MAX_TASK_NAME, goalSize: GOAL_SIZE, goal: MAX_GOAL, menu: MAX_MENU, goalName: MAX_GOAL_NAME, yen: MAX_YEN, what: MAX_WHAT },
    // おさいふの のこりと 記録（state は /api/state の 中身）
    walletInfo: walletInfo,

    state: function () {
      // 見るだけの 画面は メモリの 写しを 出す
      if (VIEW) {
        if (!viewData) return Promise.reject(httpError(503, ""));
        var v = copy(viewData);
        v.today = today();
        return Promise.resolve(v);
      }
      // つないだ スマホ・QR の ブラウザは 置いた端末から 読む
      if (REMOTE || !LOCAL) return boardGet("/api/state").then(received);
      return new Promise(function (resolve) {
        var data = load();
        data.today = today();
        resolve(data);
      });
    },

    post: function (path, body) {
      if (VIEW) return Promise.reject(viewOnly());
      if (REMOTE) return remoteCall("POST", path, body || {}).then(function () { return undefined; });
      if (!LOCAL) {
        return fetch(path, {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(body),
        }).then(function (r) {
          if (r.ok) return;
          pairCheck(r);
          return r.json().catch(function () { return {}; }).then(function (e) {
            throw httpError(r.status, e.error || "HTTP " + r.status);
          });
        });
      }
      return new Promise(function (resolve) {
        var route = routes[path];
        if (!route) throw httpError(404, "not found");
        var data = load();
        route(data, copy(body || {}));
        save(data);
        resolve();
      });
    },

    // いくつかの 保存を まとめて 送る（全部 とおるか、どれか だめなら なにも かえない。/api/parent/batch）。calls = [{ path, body }]。
    //   古い 置いた端末（つないだ スマホ・ブラウザから 見て。ルートが なく 404 "not found"）なら、前の とおり 1つずつ 順に 送る
    postAll: function (calls) {
      var api = window.BoardApi;
      calls = (calls || []).filter(Boolean);
      if (!calls.length) return Promise.resolve();
      return api.post("/api/parent/batch", { calls: calls }).catch(function (e) {
        if (!e || e.status !== 404 || e.message !== "not found") throw e;
        return calls.reduce(function (p, c) { return p.then(function () { return api.post(c.path, c.body); }); }, Promise.resolve());
      });
    },
  };

  // 保存は すべて ここを 通る ので、できなかった とき・また できた ときの 記録を 1か所で（2026-12-12。前は 画面ごとで、かんたん設定・
  //   今日だけの やること・コメントなどが もれて いた。できた あとも 直った ことに ならなかった）。
  //   決まりで 断った もの（400・404・409 など）は 困りごとでは ない。e.logged は「ここで 見た」印（画面の 側で 二重に 書かない）
  var rawPost = window.BoardApi.post;
  window.BoardApi.post = function (path, body) {
    return rawPost(path, body).then(function (r) {
      var T = troubleBox();
      if (T) { T.clear("SAVE-"); T.clear("FULL-"); }
      return r;
    }, function (e) {
      var T = troubleBox(), s = (e && e.status) || 0;
      var rule = VIEW || (s >= 400 && s < 500 && s !== 401 && s !== 429);
      if (T && !rule && !(s === 507 && LOCAL && !REMOTE)) T.log(s === 507 ? "FULL-1" : "SAVE-1", (e && e.message) || "");
      if (e && typeof e === "object") e.logged = true;
      throw e;
    });
  };
})();
