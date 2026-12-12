// 困りごとの 記録（2026-12-11。不具合を 知らせる 仕組みの 案 B）。
//   - 画面に 出した エラーを、直近 10件まで この 端末の 中だけに 残す（いつ・番号・短い 文）。外には 自動で 送らない
//   - 続いて いる 困りごと（Wi-Fi に つながって いない など）は active に 置き、直ったら 消す。記録には 直った 時刻（r）を 書き、
//     歯車の 印も 消す（2026-12-12 ユーザー。Wi-Fi を 戻しても「お知らせ」と エラーの 行が 残り、まだ 続いて いる ように 見えた）
//   - 歯車と 設定の「ヘルプ」の タブに 印を 付け、ヘルプの いちばん 上の「いまの状態」に 出す。
//     「この状態のまま知らせる」で、問い合わせの フォームに 番号の 並びを 入れて 開く（contact.js）
//   - 家族の 名前・記録・アドレス（IP）・URL は 入れない（clean で 消す）。子どもの 画面には 出さない
//   番号: LAN-1 Wi-Fi なし／LAN-2 モバイルデータ／LAN-3 つなぐ 準備が できない／LAN-4 この端末の 中から 開けない／SAVE-1 保存できない／FULL-1 保存の 場所が いっぱい／
//         DRIVE-<わけ> Google ドライブ／CONN-<わけ> 置いた 端末に つながらない（つないだ スマホ）／JS-1 画面の エラー／
//         WX-1 天気を 読めない／CAL-1 予定を 読めない（この 2つは 続いた とき だけ。印は 付けない）
//   直った と する とき（2026-12-12）: LAN は つながった・SAVE と FULL は 次の 保存が できた（api.js の post）・DRIVE は ドライブと やりとり できた
//     （drive.js の call）・CONN は 置いた 端末を 読めた（kids.js の load）・WX と CAL は 読めた。JS は わからない ので 7日で 画面に 出さなく する
(function () {
  "use strict";

  var KEY = "trouble:log", UNSEEN = "trouble:unseen", MAX = 10;
  // 印を 付ける もの（使えなくて 困って いる もの だけ。画面の エラー JS は 記録 だけ）
  var MARK = /^(LAN|SAVE|FULL|DRIVE|CONN)-/;
  var active = {}, listeners = [];

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* 書けなくても 画面は 止めない */ } }
  function read() {
    try { var a = JSON.parse(get(KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function clean(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ")
      .replace(/https?:\/\/\S+/g, "(URL)").replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "(IP)").slice(0, 80);
  }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function stamp(n) { var d = new Date(n); return (d.getMonth() + 1) + "/" + d.getDate() + " " + two(d.getHours()) + ":" + two(d.getMinutes()); }
  function fire() { listeners.forEach(function (f) { try { f(); } catch (e) { /* ほかの 画面の まちがいで 止めない */ } }); }

  // 記録する。同じ 番号が 1分の うちに 続いたら 1つに まとめて 回数を 数える（3秒ごとの 見直し・描き直しで 増えない）
  function log(code, msg, going) {
    var a = read(), last = a[a.length - 1], now = Date.now();
    if (last && last.c === code && !last.r && now - last.n < 60000) { last.n = now; last.k = (last.k || 1) + 1; }
    else a.push(going ? { n: now, c: code, m: clean(msg), s: 1 } : { n: now, c: code, m: clean(msg) });
    put(KEY, JSON.stringify(a.slice(-MAX)));
    if (MARK.test(code) && !get(UNSEEN)) put(UNSEEN, String(now));
    fire();
  }
  // 続いて いる 困りごと。同じ ままなら 何も しない
  function set(code, text) {
    if (active[code] === text) return;
    active[code] = text;
    log(code, text, true);
  }
  // 直った とき。記録に 直った 時刻を 書き、ほかに まだ 見て いない 困りごとが なければ 印も 消す。
  //   アプリを 開きなおした あと（active は 空）でも、前の 記録を 直った ことに する。いつ 直ったかは わからないので r = n（時刻を 出さない）
  //   code の 終わりが「-」なら その 種類の 全部（"SAVE-"）。but に あう 番号は 直った ことに しない
  function clear(code, but) {
    function same(c) { return (c === code || (/-$/.test(code) && c.indexOf(code) === 0)) && !(but && but.test(c)); }
    var was = false, a = read(), now = Date.now(), hit = false;
    Object.keys(active).forEach(function (c) { if (same(c)) { was = true; delete active[c]; } });
    for (var i = a.length - 1; i >= 0; i--) {
      if (!same(a[i].c) || a[i].r) continue;
      a[i].r = !a[i].s || (was && !hit) ? Math.max(now, a[i].n + 1) : a[i].n;
      hit = true;
    }
    if (hit) put(KEY, JSON.stringify(a));
    if (!was && !hit) return;
    var un = +get(UNSEEN) || 0;
    if (un && !a.some(function (x) { return MARK.test(x.c) && !x.r && x.n >= un; })) put(UNSEEN, null);
    fire();
  }
  function list() { return Object.keys(active).map(function (c) { return { c: c, m: active[c] }; }); }
  // 印: 続いて いる 困りごとが ある か、まだ ヘルプで 見て いない 記録が ある
  function mark() { return list().some(function (x) { return MARK.test(x.c); }) || !!get(UNSEEN); }
  function seen() { if (get(UNSEEN)) { put(UNSEEN, null); fire(); } }
  function clock(n) { var d = new Date(n); return two(d.getHours()) + ":" + two(d.getMinutes()); }
  // 問い合わせに そえる 短い 並び（新しい 順に 5つ まで。いま 続いて いる ものを 先に）
  function summary() {
    var now = list().map(function (x) { return "いま " + x.c; });
    var past = read().slice(-5).reverse().map(function (x) { return stamp(x.n) + " " + x.c + (x.k > 1 ? "×" + x.k : "") + (x.r ? "→" + (x.r > x.n ? clock(x.r) : "") + "直った" : ""); });
    return now.concat(past).join("・");
  }

  // 問い合わせの「エラーの状態」の 欄に 入れる くわしい 形（1行に 1つ。短い 文 つき）
  function detail() {
    var now = list().map(function (x) { return "いま " + x.c + " " + clean(x.m); });
    var past = read().slice(-MAX).reverse().map(function (x) { return stamp(x.n) + " " + x.c + (x.k > 1 ? "×" + x.k : "") + " " + x.m + (x.r ? "（" + (x.r > x.n ? stamp(x.r) + " " : "") + "直った）" : ""); });
    return now.concat(past).join("\n");
  }

  // 拾えて いない 画面の エラーも 記録する（中身の 文は 短く。ファイルの 名前と 行だけ）
  window.addEventListener("error", function (e) {
    if (!e || !e.message) return;
    log("JS-1", e.message + " @" + String(e.filename || "").split("/").pop() + ":" + (e.lineno || 0));
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    log("JS-1", "rej " + (r && r.message ? r.message : r));
  });

  window.Trouble = {
    log: log, set: set, clear: clear, active: list, mark: mark, seen: seen, summary: summary, detail: detail, stamp: stamp,
    recent: function () { return read().slice().reverse(); },
    on: function (f) { listeners.push(f); },
  };
})();
