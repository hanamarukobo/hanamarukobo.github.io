// 家の 外から 見る（見るだけ。…/index.html?view=1。2026-11-27 社長の 決定: 遠隔の 段1。docs/remote-concept.md）。
//   ボード（Android の アプリ・ブラウザ版）が Google ドライブに 置いた 写し（drive.js の 控え。端末ごとに 1つの ファイル）を、
//   ボードと 同じ Google アカウントで つないで 見る。ホーム・がんばりカレンダー・おさいふを いつもの 画面で 出す。
//   - 書く 操作は 出さない か、押したら「見るだけの画面です」と 一言（クリックを 先に 受けて 止める）。鍵の あとの 操作
//     （設定・みました・こうかんした・おさいふに 入れる）は ParentLock ごと 断る。戻す・置きかえるは 出さない（家の ボードと ずれる）
//   - 写しは api.js の viewSet で メモリだけに 持つ。この 端末の localStorage に 家族の 記録は 書かない（閉じたら 消える）。
//     覚えるのは 選んだ 写しの ファイルの id（view:file）だけ（次に 開いた ときに 同じ ボードを すぐ 開く ため。記録では ない）
//   - 入口: 設定の「この端末」→「家の外から見る」・ブラウザ版の はじめの 入口の「家の外から見るだけ」（Drive.openView）
//   - ドライブを 読むのは 開いた とき・［読み直す］・［ほかの写し］を 押した ときだけ（自動では 読みなおさない。2026-11-28 社長）
(function () {
  "use strict";

  var Api = window.BoardApi;
  if (!Api || !Api.view) return;
  var D = window.Drive, AW = window.Words.adult, B = window.Board;
  var FILE_KEY = "view:file";
  var cur = null, busy = false, toastTimer = null, files = [];

  function $(id) { return document.getElementById(id); }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 覚えられなくても 選びなおせば よい */ } }
  // 「11月27日 9:05」
  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  document.body.classList.add("view-mode");

  // ---- 書く 操作を 断る ----
  function toast(text) {
    var el = $("view-toast");
    el.textContent = text || AW("viewOnlyTap");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2500);
  }
  if (window.ParentLock) window.ParentLock.ask = function () { toast(); };
  // 見るだけで 使う もの（開く・閉じる・月や 日を えらぶ・タブ・「もう できる」の 中身・できるようになったこと）
  var ALLOW = ["#kv-close", "#kv-tab-cal", "#kv-wallet", "#kv-prev", "#kv-next", "#kv-more-up", "#kv-more-down", "#kv-grid",
    "#kv-back-today", "#kv-grad", "#kv-list li.bundle", "#grv-close", "#bdv-close", "#wl-pop-close", "#wl-ask-no"].join(",");
  // 書く もの（チェック・かいすう・いまから やる・みました・もくひょう・1回だけの やること・おさいふ・ぜんぶ できた・コメント・設定）
  var BLOCK = ["#kid-view button", "#kid-view li[data-task]", "#kv-total", "#wl-body", "#bundle-view .bdv-act", "#quick", "#wl-pop",
    "#wl-ask", "#gear-btn", "#grad-view textarea", "#grad-view button:not(#grv-close)"].join(",");
  function blocked(t) {
    if (!t || !t.closest) return false;
    if (t.closest(ALLOW)) return false;
    return !!t.closest(BLOCK);
  }
  document.addEventListener("click", function (ev) {
    if (!blocked(ev.target)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    toast();
  }, true);
  document.addEventListener("keydown", function (ev) {
    if ((ev.key === "Enter" || ev.key === " ") && blocked(ev.target)) { ev.preventDefault(); ev.stopImmediatePropagation(); toast(); }
  }, true);

  // ---- 上の 帯（見るだけ・○月○日 ○時○分の写し［読み直す］［ほかの写し］［閉じる］）----
  $("vb-tag").textContent = AW("viewTag");
  $("vb-reload").textContent = AW("viewReload");
  $("vb-pick").textContent = AW("viewPick");
  $("vb-close").textContent = AW("viewClose");
  $("view-bar").hidden = false;
  function barHeight() { return Math.round($("view-bar").getBoundingClientRect().height) || 0; }
  function fitBar() { if (B && B.setTopBar) B.setTopBar(barHeight()); }
  fitBar();
  window.addEventListener("resize", function () { setTimeout(fitBar, 50); });
  // 何日 前の 写しか（0: 今日）
  function daysAgo(iso) {
    var d = new Date(iso), n = new Date();
    return Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  }
  function renderBar() {
    var iso = cur ? (when(cur.exportedAt) ? cur.exportedAt : cur.at) : "", at = when(iso), ago = at ? daysAgo(iso) : 0;
    // 今日の 写しで なければ、何日 前かを 先に 書いて 帯の 色を 変える（「きょう: まだだよ」が 今日の 様子に 見えた。2026-12-04）
    $("vb-at").textContent = at ? "・" + AW(ago > 1 ? "viewAgo" : ago === 1 ? "viewYesterday" : "viewAt").replace("{n}", ago).replace("{d}", at) : "";
    $("vb-at").style.fontWeight = ago > 0 ? "700" : "";
    $("view-bar").style.background = ago > 0 ? "#a8400f" : "";
    $("vb-reload").hidden = !cur;
    // ほかの 写しは ドライブに 2つ 以上 ある ときだけ。もっと 新しい 写しが あれば ボタンに 書く
    var newer = !!cur && D.viewNewer(files, cur.id, ago > 0);
    $("vb-pick").hidden = !cur || files.length < 2;
    $("vb-pick").textContent = AW(newer ? "viewPickNew" : "viewPick");
    $("vb-pick").style.background = newer ? "#fff" : "";
    $("vb-pick").style.color = newer ? "#5a4a6e" : "";
    fitBar();
  }
  // 開いた まま 日が 変わった とき
  var shownDay = new Date().getDate();
  setInterval(function () {
    if (new Date().getDate() === shownDay) return;
    shownDay = new Date().getDate();
    renderBar();
  }, 60 * 1000);

  // ---- はじめの 画面（Google で つなぐ → 写しの 一覧 → 見る）----
  $("vs-title").textContent = AW("viewTitle");
  $("vs-lead").textContent = AW("viewLead");
  $("vs-link").querySelector("b").textContent = AW("viewLink");
  $("vs-link").querySelector("small").textContent = AW("viewLinkNote");
  $("vs-note").textContent = AW("viewStartNote");
  function msg(t) { $("vs-msg").textContent = t || ""; }
  function lock(on) { busy = on; $("vs-link").disabled = on; $("vb-reload").disabled = $("vb-pick").disabled = on; }
  function showStart() { $("view-start").hidden = false; }
  function hideStart() { $("view-start").hidden = true; msg(""); }

  // 写しを 読んで 出す（f: drive.js の list() の 1つ）
  function open(f) {
    lock(true);
    msg(AW("driveLoading"));
    return D.client().read(f.id).then(function (data) {
      lock(false);
      if (!Api.viewSet(data)) throw Object.assign(new Error("broken"), { code: "broken" });
      cur = { id: f.id, at: f.at, exportedAt: data.exportedAt };
      put(FILE_KEY, f.id);
      hideStart();
      renderBar();
      window.dispatchEvent(new Event("board:reload"));
      return true;
    }, function (e) {
      lock(false);
      throw e;
    });
  }
  // 一覧（ブラウザは 押した すぐ あとに Google の 窓）。前に 見た 写しが あれば それを すぐ 開く
  function listAndOpen(pickAgain) {
    var c = D.client();
    // ブラウザは 押した 処理の 中で そのまま 窓を 開く（Safari が 止めない ように。gsi は はじめに 読んで おく）
    var t = (c.tokenNow && c.tokenNow()) || c.token();
    lock(true);
    msg(AW("driveStartWait"));
    return t.then(function () { return c.list(); }).then(function (list) {
      lock(false);
      msg("");
      files = list;
      if (!list.length) {
        if (cur) return toast(AW("viewNone"));
        msg(AW("viewNone"));
        showStart();
        return;
      }
      // 前に 選んだ 写しを すぐ 開く（消えて いれば 一覧）。1つだけなら それ。一覧は 新しい 順で「いちばん新しい」の 印（drive.js）
      var ch = D.viewChoice(list, get(FILE_KEY), pickAgain);
      if (ch.open) return open(ch.open);
      hideStart();
      window.DriveStart.choose(ch.choose, function (f) {
        open(f).catch(function (e) { showStart(); msg(D.errText(e)); });
      }, function () { if (!cur) showStart(); });
    }).catch(function (e) {
      lock(false);
      // もう 写しを 見て いる（帯の「ほかの写し」）ときは 一言だけ（いまの 写しは そのまま）
      if (cur) { msg(""); return toast(D.errText(e)); }
      showStart();
      msg(D.errText(e));
    });
  }

  $("vs-link").addEventListener("click", function () { if (!busy) listAndOpen(false); });
  $("vb-pick").addEventListener("click", function () { if (!busy) listAndOpen(true); });
  // 読み直す: 同じ 写しを 読みなおす（ボードが 新しい 写しを 置いて いれば 新しく なる）
  $("vb-reload").addEventListener("click", function () {
    if (busy || !cur) return;
    lock(true);
    D.client().read(cur.id).then(function (data) {
      lock(false);
      if (!Api.viewSet(data)) return toast(AW("driveErrBroken"));
      cur.exportedAt = data.exportedAt;
      cur.at = new Date().toISOString();
      renderBar();
      window.dispatchEvent(new Event("board:reload"));
      toast(AW("viewReloaded"));
      // ボードが 別の ファイルに 控えはじめて いないか
      D.client().list().then(function (l) { files = l; renderBar(); }, function () { /* 一覧は 次に 押した ときに */ });
    }, function (e) {
      lock(false);
      toast(e && e.status === 404 ? AW("viewNone") : D.errText(e));
    });
  });
  // 閉じる: いつもの ページへ（写しは メモリだけなので 何も 残らない）
  $("vb-close").addEventListener("click", function () { location.replace(location.pathname); });

  // はじめ: 使えない 端末なら 一言だけ。アプリは 窓なしで トークンが 取れれば そのまま 前の 写しを 開く
  showStart();
  $("vs-link").hidden = true;
  D.check().then(function () {
    if (!D.canView()) { msg(AW("viewUnavailable")); return; }
    $("vs-link").hidden = false;
    D.client().prepare();
    if (!D.native() || !get(FILE_KEY)) return;
    D.client().token({ silent: true }).then(function () { return listAndOpen(false); }, function () { /* 押して もらう */ });
  });

  window.ViewMode = { toast: toast, current: function () { return cur; } };
})();
