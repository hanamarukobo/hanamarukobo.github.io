// 設定の 画面（おうちの人）。日付の 長押し・歯車・キーボードの S で ひらく。中身を 入れる・タブ・タブごとの 保存・鍵・
// 使い方の カードと 2台連携の 置く がわ・こどもの 設定・電池。保存したら applySettings（board.js）で ボードに 当てる
(function () {
  "use strict";

  var B = window.Board;
  var $ = B.$, W = B.W, setText = B.setText, storageGet = B.storageGet, storageSet = B.storageSet, escapeHtml = B.escapeHtml;
  var kidsEdit = [];

  function post(url, body) { return window.BoardApi.post(url, body); }

  // ---- せってい がめん ----
  function fillSettings(s) {
    $("s-weekday-from").value = s.display.weekday.from;
    $("s-weekday-to").value = s.display.weekday.to;
    $("s-holiday-from").value = s.display.holiday.from;
    $("s-holiday-to").value = s.display.holiday.to;
    // 画面オフまで（30秒〜30分）。前に えらんだ 一覧に ない 値（31分以上 など）は 消さずに 足して えらべる まま
    var idle = String(s.display.idleMinutes);
    if (!$("s-idle").querySelector('option[value="' + idle + '"]')) {
      var opt = document.createElement("option");
      opt.value = idle;
      opt.textContent = idle + "分";
      $("s-idle").appendChild(opt);
    }
    $("s-idle").value = idle;
    $("s-week-mon").checked = s.weekStart === 1;
    $("s-week-sun").checked = s.weekStart !== 1;
    $("s-lowpower").checked = !!s.lowPower;
    fillLock(s.parentLock || { type: "none" });
    // 鍵は 置いた 端末で 聞く（つないだ スマホ・ブラウザでは 聞かない。setup.js の ParentLock）。2台で 使う ときだけ 一言
    $("s-lock-remote").hidden = !(window.BoardApi.remote || window.BoardApi.paired || window.BoardApi.usage(s) === "board2");
    $("s-parent-name").value = s.parentName || "";
    setText("s-export-result", "");
    renderDrive("");
    renderView();
    fillUsage(window.BoardApi.usage(s));
    window.AreaSelect.fill($("s-office"), $("s-area"), s.location || B.place());
    var clock = s.clock || "d24";
    Array.prototype.forEach.call(document.getElementsByName("s-clock"), function (r) { r.checked = r.value === clock; });
    fillWords(s.words);
    // 服装と傘の目安を ボードに 出すか（既定は 出す）
    $("s-advice").checked = s.showAdvice !== false;
    adviceChanged();
    var cl = s.clothes || B.CLOTHES;
    $("s-cl-short").value = cl.short;
    $("s-cl-jacket").value = cl.jacket;
    $("s-cl-coat").value = cl.coat;
    var pm = B.powerMode();
    Array.prototype.forEach.call(document.getElementsByName("s-power"), function (r) {
      r.checked = r.value === pm;
      r.disabled = r.value === "sleep" && !Device.canSleep();
    });
    $("s-power-note").hidden = Device.canSleep();
    $("s-front-group").hidden = !Device.canFront();
    if (Device.canFront()) $("s-front").checked = window.EchoBoard.getFront();
    renderFront();
    // 毎日の お知らせ（アプリだけ。この端末の 設定。保存は 下の saveBoard）
    $("s-notice-group").hidden = !Device.canNotice();
    if (Device.canNotice()) {
      var nt = Device.notice();
      $("s-notice").checked = !!nt.on;
      $("s-notice-time").value = B.pad(Math.floor(nt.minutes / 60)) + ":" + B.pad(nt.minutes % 60);
    }
    renderNotice();
    // 自動更新（Play から 入れた アプリだけ。この端末の 設定。update.js）
    renderAutoGroup();
    var au = window.Update ? window.Update.auto() : { on: true, from: "04:00", to: "05:00" };
    $("s-auto").checked = au.on;
    $("s-auto-from").value = au.from;
    $("s-auto-to").value = au.to;
    renderAuto();
    $("s-cal-help").hidden = true;
    // 画面の向きは この端末だけの せってい（アプリのときだけ だす）
    $("s-orient-row").hidden = !Device.canOrient();
    var orient = storageGet(B.ORIENT_KEY) || B.defaultOrient();
    Array.prototype.forEach.call(document.getElementsByName("s-orient"), function (r) { r.checked = r.value === orient; });
    renderBrightness();
    // 「使わない」でも URL は のこして おく（また 使うときに 入れなおさなくて よいように）
    var cal = (s.calendar && (s.calendar.type === "none" || s.calendar.type === "device") ? s.calendar : B.calSource()) || { type: "none", url: "" };
    // iCal と Apps Script は「URL を貼る」1つ（どちらかは URL から 見分ける。api.js の gasUrl）
    $("s-cal-type").value = cal.type === "gas" ? "ical" : cal.type;
    $("s-cal-url").value = cal.url || "";
    $("s-event-time").checked = !!s.eventTime;
    calDeviceOption(cal.type === "device");
    calTypeChanged(cal.type === "device" ? cal.ids || [] : []);
    // 「この端末のカレンダー」は 端末に カレンダーが ある ときだけ 出す（つないだ スマホは 置いた端末に 聞く）
    window.CalPick.available().then(function (ok) { if (ok) calDeviceOption(true); });
    setText("s-error", "");
  }

  // 待機中に バックライトを 下げるには「システム設定の変更」の許可が いる（アプリのときだけ）
  function renderBrightness() {
    var eb = window.EchoBoard, can = eb && typeof eb.canWriteSettings === "function";
    var dim = !document.querySelector('input[name=s-power][value=sleep]:checked');
    $("s-bright-row").hidden = !can;
    if (!can) return;
    var ok = eb.canWriteSettings();
    // 暗くするだけ: 明るさを 下げるのに / スリープ: 画面オフまでの 時間を 端末に 設定するのに いる
    setText("s-bright-status", dim
      ? (ok ? "暗くできます" : "画面は黒くなりますが、明るさは下がりません")
      : (ok ? "画面オフまでの時間を端末に設定できます" : "許可がないと、端末の設定の時間でスリープします"));
    $("s-bright-allow").hidden = ok;
  }
  $("s-bright-allow").addEventListener("click", function () {
    window.EchoBoard.requestWriteSettings();
  });
  // 「ボードを前に出す」には「ほかのアプリの上に重ねて表示」の許可が いる。オンに したときだけ 状態を 出す
  function renderFront() {
    if (!Device.canFront()) return;
    var ok = window.EchoBoard.canDrawOverlays();
    $("s-front-perm").hidden = !$("s-front").checked;
    setText("s-front-status", ok ? "許可されています" : "許可がないと、ボードを前に出せません");
    $("s-front-allow").hidden = ok;
  }
  $("s-front").addEventListener("change", renderFront);
  // 毎日の お知らせ: オンの ときだけ 時刻を 出す。端末の 設定で 通知が 止まって いれば その ことを 書く
  function renderNotice() {
    if (!Device.canNotice()) return;
    $("s-notice-row").hidden = !$("s-notice").checked;
    var nt = Device.notice();
    $("s-notice-off").hidden = !(nt.on && $("s-notice").checked && !nt.permitted);
  }
  $("s-notice").addEventListener("change", renderNotice);
  function renderAuto() { $("s-auto-row").hidden = !$("s-auto").checked; }
  // 夜の 入れ替えは 置いて 使う 端末だけ（update.js の nightOk）。つないだ スマホ・スマホだけでは 出さない
  function renderAutoGroup() {
    $("s-auto-group").hidden = !(window.EchoBoard && window.EchoBoard.startUpdate) ||
      window.BoardApi.remote || pickedUsage() === "phone";
  }
  $("s-auto").addEventListener("change", renderAuto);
  // 通知の 許可を 聞いた 結果（MainActivity が 知らせる）
  window.addEventListener("board:notice", function () { if (!$("settings").hidden) renderNotice(); });
  $("s-front-allow").addEventListener("click", function () {
    window.EchoBoard.requestOverlay();
  });
  // 許可の画面から もどってきたら 表示を なおす
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && !$("settings").hidden) { renderBrightness(); renderFront(); renderNotice(); }
  });

  // 「この端末のカレンダー」は 端末に カレンダーが ある ときだけ 出す（出せない ときは「URL を貼る」だけ）
  function calDeviceOption(on) {
    $("s-cal-type").querySelector('option[value=device]').hidden = !on;
  }
  // ids: 設定を 開いた ときに えらんで いた カレンダー（それ 以外は 画面の 印の まま）
  function calTypeChanged(ids, ask) {
    var dev = $("s-cal-type").value === "device";
    $("s-cal-url").disabled = $("s-cal-type").value === "none";
    $("s-cal-url").hidden = dev;
    $("s-cal-note").hidden = dev;
    if (dev) window.CalPick.show($("s-cal-device"), Array.isArray(ids) ? ids : null, ask);
    else $("s-cal-device").hidden = true;
    $("s-cal-clear").hidden = dev || !$("s-cal-url").value;
    // 共有リンクなど 読めない URL を 貼ったら、その場で 正しい URL の 出し方を 出す
    var bad = $("s-cal-type").value === "ical" && window.BoardApi.calUrlProblem($("s-cal-url").value);
    $("s-cal-warn").hidden = !bad;
    $("s-cal-warn").textContent = bad ? window.Words.t("calShareLink", "upper") : "";
  }
  $("s-cal-type").addEventListener("change", function () { calTypeChanged(null, true); });
  $("s-cal-url").addEventListener("input", function () { calTypeChanged(); });
  $("s-cal-clear").addEventListener("click", function () {
    if (!confirm("予定の URL を消去しますか？（保存すると元に戻せません）")) return;
    $("s-cal-url").value = "";
    $("s-cal-type").value = "none";
    calTypeChanged();
  });
  // 予定の 読み込み先の せつめい
  $("s-cal-help-btn").addEventListener("click", function () { $("s-cal-help").hidden = !$("s-cal-help").hidden; });
  // 「スリープ」の ときは 明るさの 許可は いらない
  Array.prototype.forEach.call(document.getElementsByName("s-power"), function (r) {
    r.addEventListener("change", renderBrightness);
  });

  // 4つめの「置いてある端末につなぐ」（join）は 使い方の 値では なく、この端末を ほかの 置いた端末に つなぐ 入口。
  // アプリで データが この端末に ある ときと、もう つないで いる ときに 出す（つないで いれば えらばれた 状態）
  // 使い方の カードは 3枚: この端末だけ（solo。置く board1 か 手に もつ phone かは 下の「置き方」）・board2・join
  function fillUsage(u) {
    var remote = window.BoardApi.remote, ph = Device.phone(), solo = $("u-card-solo");
    // ブラウザ（アプリでない）では 2台の カードも 隠さず 出す（usage-cards.js。かんたん設定と おなじ）
    var browser = Device.browser() && !remote;
    $("u-card-join").hidden = !(Device.canJoin() || remote || browser);
    if (browser) window.UsageCards.markBrowser($("u-card-board2"), $("u-card-join"));
    $("u-qr-guide").hidden = true;
    $("s-system-usage").classList.toggle("two", $("u-card-join").hidden);
    solo.querySelector("img").src = ph ? "img/usage-phone.webp" : "img/usage-board.webp";
    Array.prototype.forEach.call(document.getElementsByName("s-usage"), function (r) {
      r.checked = remote ? r.value === "join" : r.value === (u === "board2" ? "board2" : "solo");
      // つないで いる スマホでは かえない（置いた端末で かえる）。2台連携の 置く がわは アプリの ときだけ
      r.disabled = remote ? true : r.value === "join" ? !Device.canJoin() :
        window.BoardApi.local ? r.value === "board2" && !Device.canHost() : r.value !== "board2";
    });
    // 置き方: いま「この端末だけ」なら その 値、ちがえば 端末で きめる（スマホは 手に もつ）
    var hold = u === "board1" || u === "phone" ? u : ph ? "phone" : "board1";
    Array.prototype.forEach.call(document.getElementsByName("s-hold"), function (r) { r.checked = r.value === hold; });
    usageChanged();
  }
  // 保存する 使い方（「つなぐ」を えらんで いる ときは いまの まま）
  function pickedUsage() {
    var r = document.querySelector("input[name=s-usage]:checked");
    if (!r || r.value === "join") return window.BoardApi.usage(B.settings);
    if (r.value === "board2") return "board2";
    var h = document.querySelector("input[name=s-hold]:checked");
    return h ? h.value : "board1";
  }
  // 手に もつ ときは 画面を つけておく 時間・画面オフの 設定を 出さない
  function usageChanged() {
    var r = document.querySelector("input[name=s-usage]:checked");
    // Web 版は 置いても 画面の つけ消しは 端末に まかせるので、置き方は 聞かない
    $("s-hold-row").hidden = !r || r.value !== "solo" || r.disabled || window.BoardApi.web;
    $("s-screen-group").hidden = pickedUsage() === "phone" || window.BoardApi.remote || window.BoardApi.web;
    renderAutoGroup();
    renderLanGroup();
  }
  Array.prototype.forEach.call(document.getElementsByName("s-hold"), function (r) {
    r.addEventListener("change", usageChanged);
  });

  // ---- 2台連携（置いた端末）: アプリの 中で サーバーを うごかし、同じ Wi-Fi に 知らせる（MainActivity・LanServer）----
  var LAN_CODE_KEY = "lan:code", lanStarted = "";
  function lanCode(renew) {
    var c = storageGet(LAN_CODE_KEY);
    if (!c || renew) {
      // 番号は 当てられにくい 乱数で（Math.random は 予測できる ことが ある。2026-11-27）。
      //   900000 の 倍数に おさまる 値だけ つかい、かたよりを なくす
      var buf = new Uint32Array(1), lim = 4294967296 - (4294967296 % 900000), n;
      do { window.crypto.getRandomValues(buf); n = buf[0]; } while (n >= lim);
      c = String(100000 + (n % 900000));
      storageSet(LAN_CODE_KEY, c);
    }
    return c;
  }
  function updateLan() {
    if (!Device.canHost()) return;
    // 保存した 使い方か、設定を 開いて「この端末を置いて…」を 選んで いる あいだ（保存の 前から QR を 出す。11-18）
    if (window.BoardApi.usage(B.settings) === "board2" || (!$("settings").hidden && pickedUsage() === "board2")) {
      var c = lanCode(false);
      // 始めた つもりでも サーバーが 止まって いたら（アプリが 裏で 作り直された など）もう一度 始める（2026-12-11。
      //   前は 覚えた 番号が 同じなら 呼ばず、QR が 出ないままに なり得た）
      if (lanStarted !== c || !lanRunning()) { window.EchoBoard.startLan(c); lanStarted = c; }
    } else if (lanStarted) {
      window.EchoBoard.stopLan();
      lanStarted = "";
    }
    checkIp();
  }
  // 置いた端末の アドレス（IP）が かわったか（2026-11-18）。ルーターが DHCP で かえると、ブラウザ（QR）で 開いた ページは
  //   つながらなく なり、ページも この端末から 来るので 自分では 直せない。かわったら 画面の 下に 小さく 出し、
  //   設定の「この端末」を 開いたら（QR を 見せたら）新しい アドレスを おぼえて けす。アプリで つないだ スマホは 名前で さがしなおす
  var IP_KEY = "lan:ip";
  function lanInfo() {
    var info = {};
    try { info = JSON.parse(window.EchoBoard.lanInfo()) || {}; } catch (e) { /* ふるい アプリ */ }
    return info;
  }
  function lanRunning() { return !!lanInfo().running; }
  function lanIps() {
    var info = lanInfo();
    return info.running ? info.ips || [] : [];
  }
  // QR が 出ない わけ（2026-12-11。使って いる 人が「保存しても QR が 出ない」で 止まった。聞き返さなくて よいよう、
  //   アプリが 自分で 調べて 画面に 出し、問い合わせの フォームにも そえる）。nets が ない ふるい アプリでは 出さない
  function lanWhy(info) {
    if (!info.nets) return "";
    if (info.running && (info.ips || []).length) return "";
    if (!info.running) return "lanWhyError";
    // Wi-Fi に いても アドレスを もらえて いない とき（169.254.…。nets の auto）も「つながって いない」で 同じ 文に する
    //   （使う 人から 見れば 同じ こと。2026-12-12 ユーザー）。こちらで 見分けるのは 問い合わせに 入る 回線の 種類（lanBase）で
    return info.nets.indexOf("mobile") >= 0 ? "lanWhyMobile" : "lanWhyNoNet";
  }
  // 問い合わせに そえる 短い ようす（家族の 記録・アドレスは 入れない。2台連携を 選んで いる とき だけ）
  function lanState() {
    var base = lanBase();
    return base && lanCheckText ? base + "・" + lanCheckText : base;   // つながりの チェックを した ときは その 結果も（runLanCheck）
  }
  function lanBase() {
    if (!Device.canHost()) return "";
    var r = document.querySelector("input[name=s-usage]:checked");
    if (window.BoardApi.usage(B.settings) !== "board2" && !(r && r.value === "board2")) return "";
    var info = lanInfo(), nets = info.nets || [];
    var kinds = ["home", "other", "auto", "mobile"].filter(function (k) { return nets.indexOf(k) >= 0; });
    return "2台: サーバー" + (info.running ? "○" : "×") + "・アドレス" + ((info.ips || []).length ? "○" : "×") +
      "・回線 " + (info.nets ? kinds.join("+") || "なし" : "?") + (info.error ? "・" + String(info.error).slice(0, 80) : "");
  }
  function ipChanged() {
    if (!Device.canHost() || window.BoardApi.usage(B.settings) !== "board2") return false;
    var ips = lanIps(), known = storageGet(IP_KEY);
    if (!ips.length) return false;
    if (!known) { storageSet(IP_KEY, ips[0]); return false; }
    return ips.indexOf(known) < 0;
  }
  // 知らせは 歯車（update.js の render。おうちの人に して ほしい ことは 歯車に まとめる。11-18 ユーザー）
  function checkIp() { if (window.Update) window.Update.render(); }
  function ackIp() {
    var ips = lanIps();
    if (ips.length && ipChanged()) storageSet(IP_KEY, ips[0]);
    checkIp();
  }
  window.LanNotice = { changed: ipChanged, state: lanState };
  function renderLanGroup() {
    var r = document.querySelector("input[name=s-usage]:checked");
    var show = Device.canHost() && !!r && r.value === "board2";
    $("s-lan-group").hidden = !show;
    $("s-remote-group").hidden = !window.BoardApi.remote;
    // ほかの 置いた端末に つなぐ ボタン（「置いてある端末につなぐ」を えらんだ とき）
    $("s-join-group").hidden = !(r && r.value === "join" && Device.canJoin());
    if (window.BoardApi.remote) $("s-remote-name").textContent = "「" + window.BoardApi.remoteName() + "」につないでいます。設定や「みました」は、その端末のデータを変えます。";
    clearTimeout(lanPoll);
    if (!show) {
      if (B.settings && window.BoardApi.usage(B.settings) !== "board2") syncLanTrouble("");   // 置いて つかうのを やめたら 消す
      return;
    }
    // 選んだ ときから サーバーを 動かして QR を 出す（前は 保存を 押すまで 出ず、とまどった。11-18 ユーザー）。
    //   保存しないで 閉じたら closeSettings の updateLan で 止まる
    updateLan();
    var code = lanCode(false), info = lanInfo();
    $("s-lan-code").textContent = code;
    $("s-ip-changed").hidden = !ipChanged();
    $("s-lan-status").textContent = info.running && !(info.nets && !(info.ips || []).length)
      ? "スマホから見つけられる状態です（" + (info.name || "はなまるボード") + "）。"
      : info.nets ? "まだスマホから見つけられません。" : "保存すると、スマホから見つけられるようになります。";   // 新しい アプリは 選んだ ときに 始めるので「保存すると」は うそに なる
    var ip = (info.ips || [])[0];
    var url = info.running && ip ? "http://" + ip + ":" + info.port + "/?pair=" + code + "#settings" : "";
    var why = lanWhy(info);
    $("s-lan-url").textContent = url || (why ? "" : "（保存すると、ここに QR コードが出ます）");
    // 同じ URL なら QR を 書き直さない（3秒ごとの 見直しで ちらつかない）。中身が 空の ときは 書き直す（初めて 開いた とき）
    if (url !== lanQrUrl || !$("s-lan-qr").firstChild) $("s-lan-qr").innerHTML = url && window.makeQr ? window.makeQr(url) : "";
    lanQrUrl = url;
    renderLanWhy(why, info);
    // Wi-Fi を つないだ・切れた などを 3秒ごとに 見直す（設定を 開いて いる 間だけ。開く とちゅうで 呼ばれる ことも
    //   あるので、時間が きた ときに 開いて いるかを 見る）
    lanPoll = setTimeout(function () { if (!$("settings").hidden) renderLanGroup(); }, 3000);
  }
  var lanPoll = 0, lanWhyShown = "", lanQrUrl = "";
  // QR が 出ない わけを 困りごとの 記録に（続いて いる 間だけ。直ったら 消す）
  var LAN_CODES = { lanWhyNoNet: "LAN-1", lanWhyMobile: "LAN-2", lanWhyError: "LAN-3" };
  function syncLanTrouble(why, info) {
    if (!window.Trouble) return;
    Object.keys(LAN_CODES).forEach(function (k) {
      if (k === why) window.Trouble.set(LAN_CODES[k], k === "lanWhyError" && info && info.error ? String(info.error) : window.Words.adult(k));
      else window.Trouble.clear(LAN_CODES[k]);
    });
  }
  // 設定を 閉じて いても、置いた 端末（2台連携）は 1分ごとに 見る（歯車の 印の ため）
  setInterval(function () {
    if (!Device.canHost() || !B.settings) return;
    syncLanTrouble(window.BoardApi.usage(B.settings) === "board2" ? lanWhy(lanInfo()) : "", lanInfo());
  }, 60000);
  function renderLanWhy(why, info) {
    var box = $("s-lan-why"), W = window.Words;
    syncLanTrouble(why, info);
    box.hidden = !why;
    var key = why + "|" + lanBase();
    if (key === lanWhyShown) return;   // 同じ なら 書き直さない（3秒ごとの 見直しで ちらつかない）
    // ようすが 変わったら、前の チェックの 結果は 古いので 閉じる（Wi-Fi を 戻した あとに × が 残らない ように）
    if (lanWhyShown && lanCheckText) { $("s-lan-check").hidden = true; lanCheckText = ""; }
    lanWhyShown = key;
    if (window.Contact) window.Contact.render();   // ヘルプの フォームにも いまの ようすを
    if (!why) { box.innerHTML = ""; return; }
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var url = window.Contact ? window.Contact.url() : "";
    var html = '<p class="s-lan-why-msg">' + esc(W.adult(why)) + (why === "lanWhyError" && info.error ? '<br><small>' + esc(String(info.error).slice(0, 80)) + "</small>" : "") + "</p>" +
      '<p class="note">' + esc(W.adult("lanWhyReport")) + "</p>";
    html += url && Device.canOpenLink()
      ? '<a class="ghost small s-lan-report" href="' + esc(url) + '"' + (window.Capacitor ? "" : ' target="_blank" rel="noopener"') + ">" + esc(W.adult("lanWhyReportBtn")) + "</a>"
      : '<p class="note">' + esc(W.adult("lanWhyReportHelp")) + "</p>";
    html += '<p class="note">' + esc(W.adult("troubleDraft")) + "</p>";
    box.innerHTML = html;
  }
  // つながりの チェック（2026-12-12 ユーザー）。「アプリが 悪いのか、家の 環境なのか」を 利用者が 見て わかるように、
  //   この 端末で 調べられる 4つに ○×を 付け、その 先（家の Wi-Fi・スマホ）は 確かめる ことを 並べる。
  //   4つめは 自分の 家の中の アドレスの /ping を 開いて みる（サーバーが その 道で 返事を するか）。
  //   結果は 問い合わせの「エラーの状態」にも 入る（lanState）。アプリの 側の × は 困りごとの 記録（LAN-4）にも
  var lanCheckText = "";
  function selfPing(ip, port) {
    return new Promise(function (res) {
      var done = false, t = setTimeout(function () { done = true; res(false); }, 4000);
      fetch("http://" + ip + ":" + port + "/ping", { mode: "no-cors", cache: "no-store" }).then(
        function () { if (!done) { done = true; clearTimeout(t); res(true); } },
        function () { if (!done) { done = true; clearTimeout(t); res(false); } });
    });
  }
  function runLanCheck() {
    var box = $("s-lan-check"), W = window.Words, btn = $("s-lan-check-btn");
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    box.hidden = false;
    box.innerHTML = '<p class="note">' + esc(W.adult("lanCheckRunning")) + "</p>";
    btn.disabled = true;
    var info = lanInfo(), nets = info.nets || [], ip = (info.ips || [])[0];
    var wifi = nets.indexOf("home") >= 0 || nets.indexOf("other") >= 0;
    var rows = [
      ["lanCheckWifi", wifi, wifi ? "つながっています" : nets.indexOf("mobile") >= 0 ? "モバイルデータで動いています" : "つながっていません"],
      ["lanCheckReady", !!info.running, info.running ? "できています" : "できていません"],
      // アドレスは そのまま 出す（家の 中だけの もの。2026-12-12 ユーザー）。Wi-Fi が ない ときの × は 1つだけに する（わけは 同じ）
      ["lanCheckAddr", ip ? true : null, ip || "（Wi-Fi につながると出ます）"],
    ];
    var pre = wifi && info.running && ip;
    (pre ? selfPing(ip, info.port) : Promise.resolve(null)).then(function (self) {
      rows.push(["lanCheckSelf", self, self === null ? "（上に × があるので調べていません）" : self ? "開けました" : "開けませんでした"]);
      var html = "<h4>" + esc(W.adult("lanCheckTitle")) + "</h4><ul>" + rows.map(function (r) {
        var mark = r[1] === null ? "－" : r[1] ? "○" : "×";
        return '<li class="' + (r[1] === null ? "skip" : r[1] ? "ok" : "ng") + '"><b>' + mark + "</b>" + esc(W.adult(r[0])) + "<span>" + esc(r[2]) + "</span></li>";
      }).join("") + "</ul>";
      // まとめの 一言: Wi-Fi が ない → 直し方（事実だけ）／アプリの 中 → こちらの 非／全部 ○ → 家の Wi-Fi と スマホの 側
      //   上に QR が 出ない わけ（renderLanWhy）が 出て いる ときは、同じ 文と ボタンを くり返さない（○× だけ）
      var shown = !!lanWhy(info);
      var msg = self ? "lanCheckOkAll" : "lanCheckNgApp";
      if (!shown) html += '<p class="s-lan-check-msg' + (msg === "lanCheckOkAll" ? " ok" : "") + '">' + esc(W.adult(msg)) + "</p>";
      if (self) html += '<p class="s-lan-check-side">' + esc(W.adult("lanCheckSideTitle")) + "</p><ul class=\"side\">" +
        ["lanCheckSide0", "lanCheckSide1", "lanCheckSide2", "lanCheckSide3"].map(function (k) { return "<li>" + esc(W.adult(k)) + "</li>"; }).join("") + "</ul>";
      var t = new Date();
      lanCheckText = "チェック " + rows.map(function (r) { return r[1] === null ? "－" : r[1] ? "○" : "×"; }).join("") + " " +
        t.getHours() + ":" + (t.getMinutes() < 10 ? "0" : "") + t.getMinutes();
      // ほかの × は 上の わけ（syncLanTrouble）が 記録して いる
      if (pre && window.Trouble) { if (self) window.Trouble.clear("LAN-4"); else window.Trouble.log("LAN-4", W.adult("lanCheckNgApp")); }
      if (window.Contact) window.Contact.render();
      var url = window.Contact ? window.Contact.url() : "";
      // 上の わけの 箱の「不具合を知らせる」にも チェックの 結果を 入れ直す（同じ ようすでも 書き直させる）
      if (shown) { lanWhyShown = ""; renderLanWhy(lanWhy(info), info); }
      html += shown ? "" : url && Device.canOpenLink()
        ? '<a class="ghost small s-lan-report" href="' + esc(url) + '"' + (window.Capacitor ? "" : ' target="_blank" rel="noopener"') + ">" + esc(W.adult("troubleSend")) + "</a>" +
          '<p class="note">' + esc(W.adult("troubleDraft")) + "</p>"
        : '<p class="note">' + esc(W.adult("lanWhyReportHelp")) + "</p>";
      box.innerHTML = html;
      btn.disabled = false;
    });
  }
  $("s-lan-check-btn").addEventListener("click", runLanCheck);
  $("s-lan-new").addEventListener("click", function () {
    if (!confirm("つなぐための番号を変えますか？（つないでいるスマホは、新しい番号でつなぎ直しが必要です）")) return;
    var c = lanCode(true);
    if (lanStarted) { window.EchoBoard.startLan(c); lanStarted = c; }
    renderLanGroup();
  });
  $("s-join").addEventListener("click", function () {
    closeSettings();
    window.Remote.open();
  });
  // つなぎ直す（番号が かわった・つながらなく なった とき。いまの 端末を えらんだ 状態で 探す 画面を 開く。11-18）
  $("s-remote-again").addEventListener("click", function () {
    closeSettings();
    window.Remote.open();
  });
  $("s-remote-off").addEventListener("click", function () {
    if (!confirm("つなぐのをやめますか？（置いてある端末のデータは、そのまま残ります）")) return;
    window.BoardApi.disconnect();
    location.reload();
  });
  // ブラウザで「つなぐ」を 押したら、QR で つなぐ 手順（usage-cards.js）
  $("u-card-join").addEventListener("click", function () {
    if (!Device.browser() || window.BoardApi.remote) return;
    window.UsageCards.showQrGuide($("u-qr-guide"));
  });
  Array.prototype.forEach.call(document.getElementsByName("s-usage"), function (r) {
    r.addEventListener("change", function () {
      usageChanged();
      // 「つなぐ」を えらんだら、下の ボタンが 見える ところまで うごかす
      if (r.value === "join" && r.checked) $("s-join-group").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  // みんなで 見る ところ（時計・天気・よてい）の 文字。1か所で 選び、3つに 同じ 値を 入れる（2026-11-18。前は タブごと）
  var WORD_SECS = ["clock", "weather", "schedule"];
  var WORD_MODES = [["auto", "自動（いちばん小さい子に合わせる）"], ["kana", "ひらがな"], ["kanji", "漢字"], ["ruby", "漢字＋ふりがな"]];
  function fillWords(w) {
    Array.prototype.forEach.call(document.querySelectorAll("#settings .s-words"), function (box) {
      var cur = (w || {}).weather || "auto";
      box.innerHTML = WORD_MODES.map(function (m) {
        return '<label><input type="radio" name="s-words" value="' + m[0] + '"' + (m[0] === cur ? " checked" : "") + '> ' + m[1] + '</label>';
      }).join("");
    });
  }
  function readClothes() {
    function v(id, d) { var n = parseInt($(id).value, 10); return isNaN(n) ? d : Math.max(-10, Math.min(40, n)); }
    var c = { short: v("s-cl-short", B.CLOTHES.short), jacket: v("s-cl-jacket", B.CLOTHES.jacket), coat: v("s-cl-coat", B.CLOTHES.coat) };
    c.coat = Math.min(c.coat, c.jacket);
    return c;
  }
  function readWords() {
    var w = {}, r = document.querySelector('input[name="s-words"]:checked');
    WORD_SECS.forEach(function (sec) { w[sec] = r ? r.value : "auto"; });
    return w;
  }

  function adviceChanged() { $("s-advice-group").classList.toggle("off", !$("s-advice").checked); }
  $("s-advice").addEventListener("change", adviceChanged);

  // ---- こどもの せってい（なまえ・いろ・ひょうじ・ならび） ----
  var COLOR_KEYS = Object.keys(window.KID_PALETTE);

  function renderKidsEdit() {
    $("s-kids").innerHTML = kidsEdit.map(function (k, i) {
      var c = window.KID_PALETTE[k.color] || window.KID_PALETTE.purple;
      return '<li data-i="' + i + '">' +
        '<button class="swatch" data-act="color" style="background:' + c.main + '" aria-label="色"></button>' +
        '<input type="text" maxlength="12" data-act="name" placeholder="名前" value="' + escapeHtml(k.name) + '">' +
        '<select data-act="honor" aria-label="名前のあと">' + [["", "なし"], ["ちゃん", "ちゃん"], ["くん", "くん"]].map(function (h) {
          return '<option value="' + h[0] + '"' + ((k.honor || "") === h[0] ? " selected" : "") + '>' + h[1] + '</option>';
        }).join("") + '</select>' +
        '<select data-act="level" aria-label="年齢の目安">' + window.Words.levelOptions(k) + '</select>' +
        '<label><input type="checkbox" data-act="active"' + (k.active !== false ? " checked" : "") + '> 表示</label>' +
        '<span class="k-moves"><button class="ghost small" data-act="up" aria-label="上へ">↑</button>' +
        '<button class="ghost small" data-act="down" aria-label="下へ">↓</button></span>' +
        '</li>';
    }).join("");
    renderGoals();
    renderFeatures();
    maxKidsNote();
    fitKidNames();
  }
  // 名前が 欄に 入りきらない ときだけ、字を 少し 小さく して 全部 見せる（12字。スマホの 縦で 8字ほどしか 入らなかった。かんたん設定の fitName と 同じ。2026-11-29）
  //   タブが 隠れて いる 間は 幅が 0 なので 何も しない。「子ども」を ひらいた ときに もう一度 合わせる
  function fitKidName(el) {
    el.style.fontSize = "";
    var base = parseFloat(getComputedStyle(el).fontSize);
    for (var f = 0.95; el.scrollWidth > el.clientWidth && f > 0.5; f -= 0.05) el.style.fontSize = (base * f).toFixed(1) + "px";
  }
  function fitKidNames() { Array.prototype.forEach.call($("s-kids").querySelectorAll("input[data-act=name]"), fitKidName); }
  // 使う機能（子どもごと）。がんばりカレンダーは いつも 使う。おさいふは 印を つけた 子だけ（kid.wallet。2026-11-18）
  function renderFeatures() {
    $("s-features").innerHTML = kidsEdit.map(function (k, i) {
      if (!k.name.trim() || k.active === false) return "";
      return '<li data-i="' + i + '"><span class="g-name">' + escapeHtml(k.name) + '</span>' +
        '<label class="off"><input type="checkbox" checked disabled> がんばりカレンダー</label>' +
        '<label><input type="checkbox" data-act="wallet"' + (k.wallet ? " checked" : "") + '> おさいふ</label></li>';
    }).join("");
  }
  $("s-features").addEventListener("change", function (ev) {
    var li = ev.target.closest("li"), k = li && kidsEdit[+li.dataset.i];
    if (!k) return;
    // おさいふを 使う 子だけ、もくひょうの ごほうびに「おさいふに ○円」の 欄を 出す
    if (ev.target.dataset.act === "wallet") { k.wallet = ev.target.checked; renderGoals(); }
  });
  // もくひょう（子どもごと。保存して ある 子だけ。新しい 子は はじめ 50 で、保存の あとに かえられる）
  //   ごほうびの メニュー（2026-11-24。api.js の goalOf）: 1つの 子に 6つまで。絵・名前・ポイント・（おさいふを 使う 子は）おさいふに 入れる 金額。
  //   どれを めざすかは 子どもが がんばりカレンダーで えらぶ。goalsEdit = { 子の id: さわった メニュー }
  var goalsEdit = {};
  function goalSize(k) { return (k.goal && k.goal.size) || window.BoardApi.goalSize; }
  function menuOf(k) {
    if (goalsEdit[k.id]) return goalsEdit[k.id];
    var m = k.goal && Array.isArray(k.goal.menu) && k.goal.menu.length ? k.goal.menu
      : [{ id: "g1", icon: "goal-flag", name: "", size: goalSize(k), yen: k.walletRate > 0 ? goalSize(k) * k.walletRate : 0 }];
    return JSON.parse(JSON.stringify(m));
  }
  function goalKids() { return kidsEdit.filter(function (k) { return k.id && k.name.trim() && k.active !== false; }); }
  function renderGoals() {
    var ks = goalKids(), L = window.BoardApi.limits;
    $("s-goals").innerHTML = ks.map(function (k) {
      var menu = menuOf(k);
      return '<li class="g-kid" data-kid="' + escapeHtml(k.id) + '"><div class="g-head"><span class="g-name">' + escapeHtml(k.name) + '</span>' +
        (ks.length > 1 ? '<button class="ghost small" data-act="gcopy">ほかの子にも同じにする</button>' : "") + '</div>' +
        '<ul class="g-menu">' + menu.map(function (m, j) {
          return '<li data-j="' + j + '"><button type="button" class="g-icon" data-act="gicon" aria-label="絵を変える">' + window.Words.icon(m.icon || "goal-flag") + '</button>' +
            '<input type="text" class="g-text" maxlength="' + L.goalName + '" data-act="gname" placeholder="もくひょう" aria-label="ごほうびの名前" value="' + escapeHtml(m.name || "") + '">' +
            '<label class="g-pt"><input type="number" min="1" max="9999" inputmode="numeric" data-act="gsize" data-goal="' + escapeHtml(k.id) + '" value="' + escapeHtml(String(m.size)) + '"> ポイント</label>' +
            (k.wallet ? '<label class="g-yen">おさいふに<input type="number" min="0" max="' + L.yen + '" inputmode="numeric" data-act="gyen" value="' + (m.yen > 0 ? m.yen : "") + '">円</label>' : "") +
            '<button type="button" class="ghost small g-del" data-act="gdel" aria-label="消す"' + (menu.length > 1 ? "" : " disabled") + '>×</button></li>';
        }).join("") + '</ul>' +
        '<button class="ghost small" data-act="gadd"' + (menu.length < L.menu ? "" : " disabled") + '>＋ ごほうびを足す</button></li>';
    }).join("");
  }
  function goalTouch(el) {
    var li = el.closest(".g-kid"), k = li && goalKids().filter(function (x) { return x.id === li.dataset.kid; })[0];
    if (!k) return null;
    goalsEdit[k.id] = menuOf(k);
    return { kid: k, menu: goalsEdit[k.id], row: el.closest("[data-j]") ? +el.closest("[data-j]").dataset.j : -1 };
  }
  $("s-goals").addEventListener("input", function (ev) {
    var t = goalTouch(ev.target), a = ev.target.dataset.act;
    if (!t || t.row < 0) return;
    var m = t.menu[t.row];
    if (a === "gname") m.name = ev.target.value;
    if (a === "gsize") m.size = ev.target.value;
    if (a === "gyen") m.yen = ev.target.value;
  });
  $("s-goals").addEventListener("click", function (ev) {
    var b = ev.target.closest("button[data-act]"), t = b && goalTouch(b);
    if (!t) return;
    var icons = window.BoardApi.goalIcons, a = b.dataset.act;
    if (a === "gicon") { var m = t.menu[t.row]; m.icon = icons[(icons.indexOf(m.icon) + 1) % icons.length]; }
    if (a === "gdel" && t.menu.length > 1) t.menu.splice(t.row, 1);
    if (a === "gadd" && t.menu.length < window.BoardApi.limits.menu) t.menu.push({ id: "g" + Date.now().toString(36), icon: "gift", name: "", size: goalSize(t.kid) * 2, yen: 0 });
    // ほかの 子にも 同じ メニュー（えらんで いた ものが なくなった 子は 1つめを めざす）
    if (a === "gcopy") goalKids().forEach(function (o) { if (o.id !== t.kid.id) goalsEdit[o.id] = JSON.parse(JSON.stringify(t.menu)); });
    renderGoals();
  });
  // 表示できる 子どもの 数（4人。無料も Pro も おなじ。2026-11-19 に 無料の 2人の 上限を なくした）まで いたら「＋ 子どもを追加」を 押せなく する
  function maxKidsNote() {
    var max = window.BoardApi.maxKids || 4;
    var full = kidsEdit.filter(function (k) { return k.active !== false; }).length >= max;
    $("s-add-kid").disabled = full;
    $("s-max-kids").hidden = !full;
    if (full) $("s-max-kids").textContent = W("maxKids", { n: max });
  }

  $("s-kids").addEventListener("click", function (ev) {
    var btn = ev.target.closest("button");
    if (!btn) return;
    var i = +btn.closest("li").dataset.i, k = kidsEdit[i], j = i;
    if (btn.dataset.act === "color") k.color = COLOR_KEYS[(COLOR_KEYS.indexOf(k.color) + 1) % COLOR_KEYS.length];
    else if (btn.dataset.act === "up") j = i - 1;
    else if (btn.dataset.act === "down") j = i + 1;
    if (j !== i) {
      if (j < 0 || j >= kidsEdit.length) return;
      kidsEdit[i] = kidsEdit[j];
      kidsEdit[j] = k;
    }
    renderKidsEdit();
  });
  $("s-kids").addEventListener("input", function (ev) {
    var k = kidsEdit[+ev.target.closest("li").dataset.i];
    if (ev.target.dataset.act === "name") { k.name = ev.target.value; fitKidName(ev.target); renderGoals(); renderFeatures(); }
    if (ev.target.dataset.act === "active") { k.active = ev.target.checked; maxKidsNote(); renderGoals(); renderFeatures(); }
    if (ev.target.dataset.act === "level") { var pl = window.Words.parseLevel(ev.target.value); k.level = pl.level; k.ruby = pl.ruby; }
    if (ev.target.dataset.act === "honor") k.honor = ev.target.value;
  });
  $("s-add-kid").addEventListener("click", function () {
    // まだ つかっていない いろを えらぶ
    var used = kidsEdit.map(function (k) { return k.color; });
    var color = COLOR_KEYS.filter(function (c) { return used.indexOf(c) < 0; })[0] || COLOR_KEYS[0];
    kidsEdit.push({ id: "", name: "", color: color, active: true, level: "lower", honor: "" });
    renderKidsEdit();
    var inputs = $("s-kids").querySelectorAll("input[type=text]");
    inputs[inputs.length - 1].focus();
  });

  // やること・がんばりチェックの 中（admin.html の iframe）
  var FRAMES = { tasks: ["s-admin-frame", "only=tasks"], day: ["s-day-frame", "only=day"] };
  //   ほかの タブで 保存した あと、先に 開いて いた 中は 古い まま だった（足した 子・やることが 出ない。2026-12-04）。
  //   印（stale）を 付けて おき、その タブを 出す ときに 読みなおす。中に 書きかけが あれば 読みなおさない（次に 出す ときに また 見る）
  var stale = {};
  function frameWin(id) { return $(id).getAttribute("src") ? $(id).contentWindow : null; }
  // 文字の 欄に 書きかけが あるか（保存した 値・はじめの 値と ちがう）
  function typedIn(root) {
    return Array.prototype.some.call(root.querySelectorAll("textarea, input[type=text]"), function (i) { return i.value !== i.defaultValue; });
  }
  function frameEditing(id) {
    try {
      var w = frameWin(id);
      return !!w && ((w.unsavedSections ? w.unsavedSections() : []).length > 0 || typedIn(w.document));
    } catch (e) { return false; }
  }
  function markStale(skip) { for (var p in FRAMES) if (FRAMES[p][0] !== skip) stale[FRAMES[p][0]] = true; }
  Object.keys(FRAMES).forEach(function (p) {
    var id = FRAMES[p][0];
    $(id).addEventListener("load", function () {
      var w = frameWin(id);
      if (!w) return;
      try {
        // 中を さわって いる 間も「さわった」に 数える（iframe の 中の 操作は 親の 画面に 届かない。sleep.js）
        ["pointerdown", "input", "keydown"].forEach(function (t) { w.document.addEventListener(t, function () { B.lastTouch = Date.now(); }, true); });
        // 中で 保存したら、もう 一方の タブを 読みなおす（つないだ スマホは 保存の 知らせが ないので、押したら）
        w.addEventListener("board:saved", function () { markStale(id); });
        if (!window.BoardApi.local) w.document.addEventListener("click", function () { markStale(id); }, true);
      } catch (e) { /* べつの 場所から ひらいた */ }
    });
  });

  // 左の 項目を えらぶと 右に その なかみ
  function showTab(page) {
    Array.prototype.forEach.call($("s-nav").children, function (b) { b.classList.toggle("on", b.dataset.page === page); });
    Array.prototype.forEach.call(document.querySelectorAll("#settings .s-page"), function (p) { p.hidden = p.id !== "s-page-" + page; });
    $("settings").querySelector(".s-pages").scrollTop = 0;
    // 「この端末」で QR を 見せたら、かわった アドレスを おぼえて 下の 札を けす（QR の 上の 知らせは この 画面の あいだ のこす）
    if (page === "system") ackIp();
    // ヘルプを 開いたら「いまの状態」を 出し、まだ 見て いない 印を 消す（trouble.js。2026-12-11）
    if (page === "contact") { renderTrouble(); if (window.Trouble) window.Trouble.seen(); }
    // Google の 窓口（gsi）は「おうちの人」を ひらいた ときに 読んで おく（押してから 読むと、iPhone の Safari が Google の 画面を 止める ことが ある）
    if (page === "parent" && driveOn()) window.Drive.client().prepare();
    // 保存は 子ども・おうちの人・ボードの表示・この端末 の ときだけ（やること・がんばりチェックは 中に 保存が ある）
    $("s-save").hidden = SAVE_PAGES.indexOf(page) < 0;
    $("s-saved").textContent = "";
    // やること・がんばりチェック（admin.html）は はじめて ひらいた ときに よむ。中で かえた ものは とじる ときに ボードへ
    if (page === "pro" && window.ProPage) window.ProPage.render();
    if (page === "kids") fitKidNames();
    var frame = FRAMES[page];
    if (frame && stale[frame[0]] && !frameEditing(frame[0])) $(frame[0]).removeAttribute("src");
    if (frame && !$(frame[0]).getAttribute("src")) {
      stale[frame[0]] = false;
      var url = window.BoardApi.adminUrl;
      $(frame[0]).src = url + (url.indexOf("?") < 0 ? "?" : "&") + "embed=1&" + frame[1];
    }
  }
  // 「がんばりチェック」（「みました」・すぎた日を 直す）は いちばん よく 使うので、どの 端末でも いちばん 左に して、ひらいたら まず そこを 見せる
  // Web 版では 予定を まだ よめないので、ボードの表示の 予定の 欄を 出さない
  //   かわりに「まだ 出せません」と 書く（FAQ の「予定」も。2026-12-03）
  if (window.BoardApi.web) {
    $("s-cal-group").hidden = $("faq-cal").hidden = true;
    $("s-cal-web").hidden = $("faq-cal-web").hidden = false;
  }
  $("s-nav").addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (b && b.dataset.page) showTab(b.dataset.page);
  });

  // ---- 電池（アプリの ときだけ。MainActivity.getBattery）----
  // 熱い（45℃ いじょう・overheat）・弱って いる（dead など）と 端末が 知らせて いる ときに、おうちの人に 知らせる。
  // 10分ごとに Android の さいごの 値を よむだけ（軽い）。つないだ スマホでは 出さない（その スマホの 電池なので）
  var BAD_HEALTH = { overheat: "熱くなっている", dead: "劣化している", over_voltage: "電圧が高すぎる", failure: "異常がある" };
  function battery() {
    var eb = window.EchoBoard;
    if (window.BoardApi.remote || !eb || typeof eb.getBattery !== "function") return null;
    try { return JSON.parse(eb.getBattery()); } catch (e) { return null; }
  }
  // 電池の ない 端末でも「電池あり・電圧 0・温度 0」と 出る ことが ある
  function noBattery(b) { return !b.present || (b.voltage === 0 && b.temp === 0); }
  // 温度を 知らせない 端末は とても 小さい 数（MainActivity の 既定値）に なる。ありえない 値は「わからない」（null）
  function battTemp(b) { return typeof b.temp === "number" && b.temp > -40 && b.temp < 120 ? b.temp : null; }
  function batteryWarn(b) {
    if (!b || noBattery(b)) return "";
    if (BAD_HEALTH[b.health]) return "端末が「電池が" + BAD_HEALTH[b.health] + "」と知らせています";
    var t = battTemp(b);
    if (t !== null && t >= 45) return "端末の電池が熱くなっています（" + Math.round(t) + "℃）";
    return "";
  }
  function renderBattery() {
    var b = battery(), warn = batteryWarn(b);
    $("batt-chip").hidden = !warn;
    $("s-battery-warn").hidden = !warn;
    $("s-battery-warn").textContent = warn ? warn + "。押すと詳しく見られます" : "";
    $("s-battery-group").hidden = !b;
    if (!b) return;
    var t = battTemp(b);
    setText("s-battery-status", noBattery(b) ? "電池は見つかりませんでした（電源につないで動いています）。" :
      "いまの電池：" + (b.level >= 0 ? "残り " + b.level + "%・" : "") + (b.charging ? "充電中" : b.plugged ? "電源につないでいます" : "電池で動いています") +
      "・温度 " + (t === null ? "不明" : Math.round(t) + "℃") + (warn ? "（注意が必要です）" : "（いまは問題は見つかりません）"));
  }
  $("s-battery-warn").addEventListener("click", function () {
    showTab("system");
    $("s-battery-group").scrollIntoView({ block: "nearest" });
  });
  renderBattery();
  setInterval(renderBattery, 10 * 60 * 1000);

  function openSettings() {
    // Web 版で ドライブに つないで いて 通行証が 切れて いたら、開いた ついでに 取りなおす（鍵の あとの 押した 処理の 中で 同期で。drive.js の nudge）
    if (driveOn()) window.Drive.auto().nudge();
    renderBattery();
    fillSettings(B.settings);
    kidsEdit = JSON.parse(JSON.stringify(B.kids));
    goalsEdit = {};
    renderKidsEdit();
    showTab("day");
    $("settings").hidden = false;
    renderLockHint();
    // つないで いる 間は 設定を 開いた ときにも Google の 窓口を 読んで おく（帯の「つなぎ直す」の ため）
    if (driveOn() && window.Drive.client().linked()) window.Drive.client().prepare();
    setText("s-procode-msg", "");
    renderPro();
    renderPhoto();
    fitTabs();
    resetDirty();
  }
  // 鍵が「なし」の あいだは「おうちの人」の タブに 小さな しるし（保存して いない ● とは 別の 見た目。2026-11-19 ユーザー）。
  //   鍵が あると 気づかず「みました を 子どもが 押せてしまう」と 言われた（11-18）
  //   Web 版で Google ドライブに 控えてから 7日を すぎた ときも 同じ しるし（中に 一言。drive.js の stale）
  //   つないで いる 人は 7日の 代わりに「止まって いる」とき（切れた・前の 控えが ある・空きが ない）
  function driveHint() {
    if (!driveOn()) return false;
    var c = window.Drive.client(), a = window.Drive.auto();
    return c.linked() ? a.needsReconnect() || /^(held-|full)/.test(a.status()) : c.stale();
  }
  function renderLockHint() {
    var lock = B.settings.parentLock || {}, b = document.querySelector('#s-nav [data-page="parent"]');
    if (b) b.classList.toggle("hint", !lock.type || lock.type === "none" || driveHint());
  }
  // ---- 困りごとの「いまの状態」（設定の「ヘルプ」の いちばん 上。trouble.js。2026-12-11 ユーザーと 決めた 案 B）----
  //   続いて いる ことと 最近の エラーを 番号と 短い 文で 出し、「この状態のまま知らせる」で フォームに 入れて 開く。
  //   何も なければ 出さない。ヘルプの タブには 印（見て いない 記録・続いて いる 困りごと）
  function troubleName(code, text) {
    var AW = window.Words.adult, names = AW("troubleNames") || {};
    if (names[code]) return names[code];
    if (/^DRIVE-/.test(code)) return AW("troubleDrive") + (text ? "（" + text + "）" : "");
    if (/^CONN-/.test(code)) return AW("troubleConn");
    return text || code;
  }
  function renderTrouble() {
    var T = window.Trouble, box = $("s-trouble"), tab = document.querySelector('#s-nav [data-page="contact"]');
    if (!T || !box) return;
    if (tab) tab.classList.toggle("hint", T.mark());
    // 直った もの（r）は 1日だけ「直りました」と 出す。続いて いる もの・直ったか わからない ものが なければ「問題ありません」と
    //   言い切り、「知らせる」の 大きい ボタンは 出さない（2026-12-12 ユーザー。Wi-Fi を 戻しても エラーに 見えた）。フォームには 記録が 入る
    var AW = window.Words.adult, now = T.active();
    var going = now.map(function (x) { return x.c; });   // 上の「いま続いていること」に ある ものは くり返さない
    var DAY = 24 * 60 * 60 * 1000;
    var past = T.recent().filter(function (x) { return !x.r ? going.indexOf(x.c) < 0 && Date.now() - x.n < 7 * DAY : Date.now() - x.r < DAY; }).slice(0, 5);
    // 「23:07 に直りました」。日が ちがえば 日付も。保存は「直った」だと できなかった 分も 入った ように 読めるので「保存できました」
    function fixed(x) {
      if (x.r <= x.n) return AW("troubleFixed");
      var t = T.stamp(x.r), same = t.split(" ")[0] === T.stamp(x.n).split(" ")[0];
      return AW(/^(SAVE|FULL)-/.test(x.c) ? "troubleSavedAt" : "troubleFixedAt").replace("{t}", same ? t.split(" ")[1] : t);
    }
    var fine = !now.length && past.every(function (x) { return x.r; });
    box.hidden = !now.length && !past.length;
    box.classList.toggle("fine", fine);
    if (box.hidden) { box.innerHTML = ""; return; }
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var html = "<h3>" + esc(AW("troubleTitle")) + "</h3>";
    if (now.length) html += "<h4>" + esc(AW("troubleNow")) + "</h4><ul>" + now.map(function (x) {
      return "<li><b>" + esc(x.c) + "</b>" + esc(troubleName(x.c, x.m)) + "</li>"; }).join("") + "</ul>";
    if (fine) html += '<p class="s-trouble-fine">' + esc(AW("troubleFine")) + "</p>";
    if (past.length) html += "<h4>" + esc(AW(fine ? "troublePast" : "troubleRecent")) + "</h4><ul>" + past.map(function (x) {
      return "<li" + (x.r ? ' class="fixed"' : "") + "><small>" + esc(T.stamp(x.n)) + "</small><b>" + esc(x.c) + "</b>" + esc(troubleName(x.c, x.m)) + (x.k > 1 ? "（" + x.k + "回）" : "") +
        (x.r ? " → <em>" + esc(fixed(x)) + "</em>" : "") + "</li>"; }).join("") + "</ul>";
    if (fine) { box.innerHTML = html; return; }
    var url = window.Contact ? window.Contact.url() : "";
    html += url && Device.canOpenLink()
      ? '<a class="s-trouble-send" href="' + esc(url) + '"' + (window.Capacitor ? "" : ' target="_blank" rel="noopener"') + ">" + esc(AW("troubleSend")) + "</a>" +
        '<span class="note">' + esc(AW("troubleSendNote")) + "</span>"
      : '<p class="note">' + esc(AW("troubleSendQr")) + " " + esc(AW("troubleSendNote")) + "</p>";
    html += '<p class="note s-trouble-draft">' + esc(AW("troubleDraft")) + "</p>";
    html += '<p class="note">' + esc(AW("troublePrivacy")) + "</p>";
    box.innerHTML = html;
  }
  if (window.Trouble) window.Trouble.on(function () {
    renderTrouble();
    // ヘルプを 開いて 見て いる 間に 出た ものは、もう 見た ことに する（印が 残らない）
    if (!$("settings").hidden && !$("s-page-contact").hidden) window.Trouble.seen();
    if (window.Contact) window.Contact.render();   // ヘルプの フォームの QR にも いまの 並びを
    if (window.Update) window.Update.render();     // 歯車の 印
  });
  // 横で タブが 1行に 入らない ときは 字を 小さく（端末の 字の 形で 幅が かわる。iPlay などは 字の 幅が 広い）。
  // 2だんかいまで 小さく して、それでも 入らなければ 2行に。縦は もとから 2行
  function fitTabs() {
    var nav = $("s-nav"), tabs = Array.prototype.filter.call(nav.children, function (b) { return !b.hidden; });
    function wrapped() { return tabs.length > 1 && tabs[tabs.length - 1].offsetTop > tabs[0].offsetTop + 4; }
    nav.classList.remove("tight", "tight2");
    if (document.body.classList.contains("portrait")) return;
    if (wrapped()) nav.classList.add("tight");
    if (wrapped()) nav.classList.add("tight2");
  }
  // 画面を 回した ときは、盤面の 向き（app.js の fit が body に つける portrait）が かわって から 決める
  //   （resize で 決めると fit より 先に 動き、古い 向きの まま 字の 大きさを 決めて いた）
  window.addEventListener("board:fit", function () { if (!$("settings").hidden) { fitTabs(); fitKidNames(); } });

  // ---- 保存は タブごと（子ども・おうちの人・ボードの表示・この端末。どの タブの「保存」も、それらを まとめて 保存する）----
  // 保存して いない 変更が ある タブには ●。閉じる ときは、やること（admin.html）の 中の 欄も あわせて きく
  var SAVE_PAGES = ["kids", "parent", "board", "system"], baseline = {};
  function pageState(page) {
    // ファイルを えらぶ 欄（データの 読み込み）は 保存とは 関係ない
    //   予定の カレンダーの 一覧（calpick.js）は あとから 描くので、印 そのものでは なく えらんだ id で くらべる
    var v = Array.prototype.map.call($("s-page-" + page).querySelectorAll("input:not([type=file]):not([data-id]), select, textarea"), function (i) {
      return i.type === "checkbox" || i.type === "radio" ? (i.checked ? "1" : "0") : i.value;
    }).join("|");
    if (page === "board") v += "|" + window.CalPick.picked($("s-cal-device")).join(",");
    // ごほうびの 絵は 欄が ないので 別に 見る（絵だけ 変えると 保存できなかった。2026-12-04）
    return page === "kids" ? v + JSON.stringify(kidsEdit) + goalKids().map(function (k) {
      return menuOf(k).map(function (m) { return m.icon; }).join(",");
    }).join("|") : v;
  }
  function dirtyPages() { return SAVE_PAGES.filter(function (p) { return pageState(p) !== baseline[p]; }); }
  function refreshDirty() {
    var d = dirtyPages();
    SAVE_PAGES.forEach(function (p) {
      var b = document.querySelector('#s-nav [data-page="' + p + '"]');
      if (b) b.classList.toggle("dirty", d.indexOf(p) >= 0);
    });
    $("s-save").disabled = !d.length;
  }
  function resetDirty() {
    SAVE_PAGES.forEach(function (p) { baseline[p] = pageState(p); });
    refreshDirty();
  }
  ["input", "change", "click"].forEach(function (type) {
    $("settings").addEventListener(type, function () { setTimeout(refreshDirty, 0); });
  });
  // がんばり項目の 中で 保存して いない 欄（admin.html の unsavedSections）
  function frameUnsaved() {
    try { return ($("s-admin-frame").contentWindow.unsavedSections || function () { return []; })(); } catch (e) { return []; }
  }
  // 保存して いない 変更が あれば「保存しないで閉じますか？」と きいてから
  function confirmClose(then) {
    var names = dirtyPages().map(function (p) { return document.querySelector('#s-nav [data-page="' + p + '"]').textContent.replace(" ●", ""); })
      .concat(frameUnsaved().map(function (n) { return "やることの「" + n + "」"; }));
    if (!names.length || window.confirm("保存していない変更があります（" + names.join("・") + "）。" + String.fromCharCode(10) + "保存しないで閉じますか？")) then();
  }

  // ブラウザで「…/#settings」を ひらくと 設定画面から はじめる（おうちの人が スマホや PC の ブラウザから 設定するとき）
  // おうちの人の べつの 端末（つないだ スマホの アプリ）も、ひらいたら まず 設定（がんばりチェック）
  var settingsFromHash = location.hash === "#settings" || window.BoardApi.remote;
  window.addEventListener("board:state", function () {
    if (!settingsFromHash) return;
    settingsFromHash = false;
    // 鍵（setup.js）は あとから よまれるので、ページを よみおえてから
    function go() { window.ParentLock.ask(openSettings); }
    if (document.readyState === "complete") go(); else window.addEventListener("load", go);
  });

  // 10分 さわらなければ 閉じる（sleep.js が 呼ぶ。置いた 端末だけ。2026-12-04 ユーザーが 決めた。鍵を 開けた 設定が 出た ままに なって いた）。
  //   保存して いない 変更・書きかけ・控えの 途中が あれば 閉じない
  function idleClose() {
    var DS = window.DriveStart;
    if ($("settings").hidden || driveBusy || (DS && DS.busy()) || dirtyPages().length) return;
    if (Object.keys(FRAMES).some(function (p) { return frameEditing(FRAMES[p][0]); }) || $("s-procode").value || typedIn($("s-page-pro"))) return;
    if (DS) DS.close();
    $("upd").hidden = true;
    window.ParentLock.close();
    closeSettings();
  }
  function closeSettings() {
    $("settings").hidden = true;
    updateLan();   // 保存しないで 閉じたら、選んだ だけの「置いて…」の サーバーを 止める
    B.lastTouch = Date.now();
    // がんばり項目を ひらいて いたら、つぎは よみなおす（ほかの タブで かえた 設定と ずれない ように）
    var reload = false;
    ["s-admin-frame", "s-day-frame"].forEach(function (id) {
      if (!$(id).getAttribute("src")) return;
      $(id).removeAttribute("src");
      reload = true;
    });
    stale = {};
    if (reload) window.dispatchEvent(new Event("board:reload"));
  }

  // 鍵（setup.js の ParentLock）。番号は 入れた ときだけ かえる（空なら いまの 番号の まま）
  function fillLock(lock) {
    var type = lock.type === "pin" && !/^\d{4}$/.test(lock.pin || "") ? "easy" : lock.type || "none";
    Array.prototype.forEach.call(document.getElementsByName("s-lock"), function (r) { r.checked = r.value === type; });
    $("s-pin").value = "";
    $("s-pin-keep").hidden = type !== "pin";
    lockChanged();
  }
  function lockChanged() {
    var r = document.querySelector("input[name=s-lock]:checked");
    $("s-pin-row").hidden = !r || r.value !== "pin";
  }
  Array.prototype.forEach.call(document.getElementsByName("s-lock"), function (r) {
    r.addEventListener("change", lockChanged);
  });
  $("s-pin").addEventListener("input", function () { this.value = this.value.replace(/\D/g, "").slice(0, 4); });
  function readLock() {
    var type = (document.querySelector("input[name=s-lock]:checked") || {}).value || "none";
    if (type !== "pin") return { type: type };
    var cur = B.settings.parentLock || {}, pin = $("s-pin").value;
    if (!pin && cur.type === "pin" && /^\d{4}$/.test(cur.pin || "")) pin = cur.pin;
    return /^\d{4}$/.test(pin) ? { type: "pin", pin: pin } : null;
  }

  $("s-save").addEventListener("click", saveBoard);
  function saveBoard() {
    var lock = readLock();
    if (!lock) {
      showTab("parent");
      return setText("s-error", "鍵の4桁の番号を入れてください");
    }
    var calReq = { type: $("s-cal-type").value, url: $("s-cal-url").value.trim() };
    if (calReq.type === "device") {
      calReq.ids = window.CalPick.picked($("s-cal-device"));
      if (!calReq.ids.length) { showTab("board"); return setText("s-error", window.Words.adult("calPickNone")); }
    }
    var next = {
      parentLock: lock,
      parentName: $("s-parent-name").value.trim(),
      location: window.AreaSelect.value($("s-office"), $("s-area")),
      calendar: calReq,
      weekStart: $("s-week-mon").checked ? 1 : 0,
      lowPower: $("s-lowpower").checked,
      usage: pickedUsage(),
      clock: (document.querySelector("input[name=s-clock]:checked") || {}).value || "d24",
      words: readWords(),
      clothes: readClothes(),
      showAdvice: $("s-advice").checked,
      eventTime: $("s-event-time").checked,
      display: {
        weekday: { from: $("s-weekday-from").value || B.display.weekday.from, to: $("s-weekday-to").value || B.display.weekday.to },
        holiday: { from: $("s-holiday-from").value || B.display.holiday.from, to: $("s-holiday-to").value || B.display.holiday.to },
        idleMinutes: Math.max(0.5, Math.min(60, parseFloat($("s-idle").value) || 1)),
      },
    };
    var named = kidsEdit.filter(function (k) { return k.name.trim(); });
    if (!named.some(function (k) { return k.active !== false; })) {
      showTab("kids");
      return setText("s-error", "表示する子どもを1人以上入れてください");
    }
    // もくひょう（ごほうびの メニュー）は 変えた 子だけ 送る（たまった ぶんは そのまま）
    var goals = [];
    for (var gid in goalsEdit) {
      var gk = kidsEdit.filter(function (k) { return k.id === gid; })[0];
      if (!gk) continue;
      var menu = [];
      for (var j = 0; j < goalsEdit[gid].length; j++) {
        var m = goalsEdit[gid][j], gv = parseInt(m.size, 10), yv = String(m.yen == null ? "" : m.yen).trim();
        if (!(String(gv) === String(m.size).trim() && gv >= 1 && gv <= 9999)) { showTab("kids"); return setText("s-error", "もくひょうは 1〜9999 の数字で入れてください"); }
        if (yv !== "" && !/^\d{1,6}$/.test(yv)) { showTab("kids"); return setText("s-error", "おさいふに入れる金額は数字で入れてください"); }
        menu.push({ id: m.id, icon: m.icon, name: String(m.name || "").trim(), size: gv, yen: parseInt(yv, 10) || 0 });
      }
      var was = JSON.parse(JSON.stringify(menuOf(Object.assign({}, gk, { id: "" }))));
      if (JSON.stringify(menu) === JSON.stringify(was.map(function (x) { return { id: x.id, icon: x.icon, name: x.name || "", size: x.size, yen: x.yen || 0 }; }))) continue;
      goals.push({ kid: gid, menu: menu });
    }
    // 設定 → 子ども → もくひょう を まとめて 保存（どれか だめなら なにも かえない。古い 置いた端末には 1つずつ）
    window.BoardApi.postAll([{ path: "/api/board/settings", body: next }, { path: "/api/board/kids", body: { kids: named } }]
      .concat(goals.map(function (g) { return { path: "/api/parent/goal", body: g }; }))).then(function () {
      goalsEdit = {};
      var o = document.querySelector("input[name=s-orient]:checked");
      if (o && !$("s-orient-row").hidden) { storageSet(B.ORIENT_KEY, o.value); B.applyOrientation(); }
      var pw = document.querySelector("input[name=s-power]:checked");
      if (pw) storageSet(B.POWER_KEY, pw.value);
      if (Device.canFront()) window.EchoBoard.setFront($("s-front").checked);
      if (Device.canNotice()) {
        if (!$("s-auto-group").hidden) {
          storageSet("autoUpdate", { on: $("s-auto").checked, from: $("s-auto-from").value || "04:00", to: $("s-auto-to").value || "05:00" });
        }
        var tm = $("s-notice-time").value || "07:00";
        Device.setNotice($("s-notice").checked, +tm.slice(0, 2) * 60 + +tm.slice(3, 5));
        renderNotice();
      }
      if (B.settings.pro) next.pro = B.settings.pro;   // 招待コードで 開いた 印（保存する 欄には ない）を のこす
      B.applySettings(next);
      renderLockHint();
      // 置いた端末: 保存で サーバーを はじめたら、その場で QR を 出す（前は 設定を 開きなおすまで「保存すると…」の まま。11-18 テスターの 声）
      renderLanGroup();
      markStale();
      refillKids(named);
      window.dispatchEvent(new Event("board:reload")); // カレンダーの週の始まり などを かきなおす
      setText("s-error", "");
      resetDirty();
      // 押した ボタンの となりに「保存しました」（しばらくして けす）
      var note = $("s-saved");
      note.textContent = "✓ 保存しました";
      clearTimeout(note._t);
      note._t = setTimeout(function () { note.textContent = ""; }, 2500);
    }).catch(function (e) {
      var why = window.BoardApi.connWhy(e);
      setText("s-error", why ? "保存できませんでした。" + why : "保存できませんでした（" + (e.message || "サーバーにつながりません") + "）");
      if (window.Trouble && !e.logged) window.Trouble.log("SAVE-1", "設定: " + (e.message || ""));   // 保存の 失敗は api.js の post が 書く
    });
  }
  // 保存した あと、子どもの 欄を 保存した データで 作りなおす（2026-12-04）。前は 開いた ときの まま で、足した 子は 続けて 保存すると
  //   もう 1人 ふえ、ごほうびは 次に 触ると 保存する 前の 中身に もどって いた。続けて 直して いたら（●）作りなおさない
  function refillKids(named) {
    function fill() {
      var got = named.every(function (k) { return B.kids.some(function (b) { return b.name === k.name.trim(); }); });
      if (!got && !$("settings").hidden) return;   // 保存の 前に 読んだ 分
      window.removeEventListener("board:state", fill);
      if ($("settings").hidden || pageState("kids") !== baseline.kids) return;
      kidsEdit = JSON.parse(JSON.stringify(B.kids));
      renderKidsEdit();
      baseline.kids = pageState("kids");
      refreshDirty();
    }
    window.addEventListener("board:state", fill);
  }
  $("s-cancel").addEventListener("click", function () { confirmClose(closeSettings); });

  // データの 書き出し・読み込み（datafile.js。がんばり管理の ページと おなじ）。戻したら ボードと 設定の 欄を よみなおす
  $("s-export").addEventListener("click", function () {
    window.DataFile.save().then(function (msg) { setText("s-export-result", msg); },
      function (e) { setText("s-export-result", "保存できませんでした（" + (e.message || "") + "）"); });
  });
  $("s-import").addEventListener("change", function (ev) {
    var file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    window.DataFile.load(file).then(function (done) {
      if (done) afterRestore(function () { setText("s-export-result", "戻しました"); });
    }, function (e) { setText("s-export-result", e.message); });
  });
  // 戻したら ボードと 設定の 欄を よみなおす（ファイル・Google ドライブ）
  function afterRestore(then) {
    window.addEventListener("board:state", function refill() {
      window.removeEventListener("board:state", refill);
      fillSettings(B.settings);
      kidsEdit = JSON.parse(JSON.stringify(B.kids));
      goalsEdit = {};
      renderKidsEdit();
      renderLockHint();
      resetDirty();
      then();
    });
    // 中に 出して いる admin.html も 読みなおす
    ["s-admin-frame", "s-day-frame"].forEach(function (id) {
      var src = $(id).getAttribute("src");
      if (src) { $(id).removeAttribute("src"); $(id).setAttribute("src", src); }
    });
    window.dispatchEvent(new Event("board:reload"));
  }

  // ---- Google ドライブの 控え（Web 版。drive.js。2026-11-20。Android の アプリにも 2026-11-27 に 足した）----
  //   1台で つかう ブラウザの Web 版で クライアント ID が ある とき・アプリで Google の 仕組みが ある とき だけ 出す。
  //   つないだ スマホ・ID が ない・Google の 仕組みが ない 端末では 何も 出さない
  function driveOn() { return !!(window.Drive && window.Drive.on()); }
  var AW = window.Words.adult;
  // 日時を「11月20日 9:05」に
  function driveWhen(iso) {
    var d = new Date(iso);
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function driveErr(e) { return window.Drive.errText(e); }
  var driveBusy = false;
  // 止まって いる わけ（held・full）の 文。日時は 見つけた 控えの 日時（読みなおした あとは 分からないので 日時なしの 文）
  function driveHeldText(st) {
    if (st === "full") return AW("driveHeldFull");
    var at = window.Drive.auto().heldAt(), d = at ? driveWhen(at) : "";
    return AW("driveHeldOther").replace(d ? "{d}" : / ?\{d\} ?に?/, d);
  }
  // msg: 結果の 文（"" なら 消す。null なら そのまま）
  function renderDrive(msg) {
    var on = driveOn();
    var app = !!window.Drive && window.Drive.native();
    $("s-drive-group").hidden = !on;
    // FAQ の「iPhone・iPad で使いたい」は ブラウザ版だけ（アプリで ブラウザ版の 話は 探しても 見つからない）
    $("faq-web-drive").hidden = !on || app;
    $("s-drive-band").hidden = true;
    if (!on) return;
    var c = window.Drive.client(), a = window.Drive.auto(), last = c.last(), linked = c.linked(), st = a.status();
    var held = /^(held-|full)/.test(st), reconnect = a.needsReconnect();
    $("s-drive-title").textContent = AW("driveTitle");
    $("s-drive-save").textContent = AW("driveSave");
    $("s-drive-restore").textContent = AW("driveRestore");
    $("s-drive-note").textContent = AW(app ? "driveNoteApp" : "driveNote") + AW("driveEachDevice");
    $("faq-drive-each").textContent = AW("driveEachDevice") + AW("driveMove");
    // この 端末が どの 控えに つながって いるか（アカウント・端末の 名前・最後に 控えた・中身）。控えが まだ なければ「まだ控えていません」
    var who = c.account ? c.account() : "", mine = !!c.mine() && !!last, sum = mine ? c.mineSum() : null;
    $("s-drive-who-k").textContent = AW("driveInfoWho");
    $("s-drive-who").textContent = who;
    $("s-drive-who-row").hidden = !who;
    $("s-drive-dev-k").textContent = AW("driveInfoDev");
    $("s-drive-dev").textContent = c.device() || window.Drive.here();
    $("s-drive-at-k").textContent = AW("driveInfoAt");
    $("s-drive-last").textContent = mine ? driveWhen(last) : AW("driveNever");
    $("s-drive-sum-k").textContent = AW("driveInfoSum");
    $("s-drive-sum").textContent = sum ? AW("driveInfoSumText").replace("{k}", sum.kn).replace("{n}", sum.days) : "";
    $("s-drive-sum-row").hidden = !sum;
    // 7日の 一言は つながずに 手で 控える 人だけ（つないで いる 人には 止まった ときの 帯）
    $("s-drive-stale").textContent = AW("driveStale");
    $("s-drive-stale").hidden = linked || !c.stale();
    // つないで いる 間の 状態。止まって いる ときは 先頭に ボタン（つなぎ直す・この内容で上書き）
    $("s-drive-state").hidden = !linked;
    $("s-drive-state").textContent = held ? driveHeldText(st) : reconnect ? AW("driveStopped") : AW(app ? "driveLinkedApp" : "driveLinked");
    $("s-drive-state").classList.toggle("warn", held || reconnect);
    // 止まった ときの ボタンは「つなぎ直す」だけ（held-other は「いま控える」で 別の ファイルに 控える）
    $("s-drive-fix").hidden = !(linked && reconnect);
    $("s-drive-reconnect").textContent = AW("driveReconnect");
    $("s-drive-reconnect").hidden = !reconnect;
    $("s-drive-unlink").textContent = AW("driveUnlink");
    $("s-drive-unlink").hidden = !linked;
    // 設定の タブの 上の 細い 帯（つないで いる・切れた・控えて いない 変更が ある ときだけ）
    $("s-drive-band").hidden = !reconnect;
    $("s-drive-band-text").textContent = AW("driveStopped");
    $("s-drive-band-btn").textContent = AW("driveReconnect");
    $("s-drive-save").disabled = $("s-drive-restore").disabled = $("s-drive-reconnect").disabled =
      $("s-drive-unlink").disabled = $("s-drive-band-btn").disabled = driveBusy;
    // 止まった ときは 前の「控えました」を 残さない（「止まって います」と 食い違って 見える）
    if (msg === null && (held || reconnect)) msg = "";
    if (msg !== null) $("s-drive-result").textContent = msg || "";
  }
  // 押して いる 間は ボタンを 押せなく して、いま している ことを 出す
  function driveRun(doing, work) {
    if (driveBusy) return;
    driveBusy = true;
    renderDrive(doing);
    work().then(function (msg) {
      driveBusy = false;
      renderDrive(msg === null ? "" : msg);
      renderLockHint();
    }, function (e) {
      driveBusy = false;
      renderDrive(driveErr(e));
    });
  }
  // はじめて つなぐ 前は、鍵が「なし」の 家だけ 計算問題（setup.js の first。2026-12-04）。つないだ あとは そのまま
  function driveFirst(go) {
    if (driveBusy) return;
    if (window.Drive.client().linked()) go(); else window.ParentLock.first(go);
  }
  // Google の 許可。押した 処理の 中で そのまま 窓を 開く（gsi は「おうちの人」を 開いた ときに 読んで ある。まだなら 読んでから）
  function driveToken(c) { return (c.tokenNow && c.tokenNow()) || c.token(); }
  $("s-drive-save").addEventListener("click", function () { driveFirst(driveSave); });
  function driveSave() {
    var c = window.Drive.client(), since = 0;
    driveRun(AW("driveSaving"), function () {
      // 先に Google の 許可（押した すぐ あとで ないと Safari が 画面を 止める）
      // この 端末の ファイルだけを 書きかえる（ほかの 端末の 控えは 上書きしない。drive.js の backup）
      return driveToken(c).then(function () { since = window.Drive.auto().rev(); return window.DataFile.text(); }).then(function (f) {
        return c.backup(f.text);
      }).then(function (r) {
        if (!r) return null;
        // 手で 控えたら つないだ ことに する（つぎからは 自動で 控える）
        c.setLinked(true);
        window.Drive.auto().clearHeld();
        window.Drive.auto().clearDirty(since);   // 控えて いる 途中に 変わった 分は、あとで もう 1回
        return AW("driveSaved");
      });
    });
  }
  // ほかの 控えから 戻す: 一覧（drive-start.js の pick。見本の ①）→ 選ぶ → この 端末に 記録が あれば 並べて 確かめ（②）→
  //   先に この 端末の データを 控えて から 読みこむ（drive.js の useFile）
  $("s-drive-restore").addEventListener("click", function () { driveFirst(driveRestore); });
  function driveRestore() {
    var c = window.Drive.client();
    driveRun(AW("driveFinding"), function () {
      return driveToken(c).then(function () { c.setLinked(true); return c.list(); }).then(function (list) {
        if (!list.length) return AW("driveNone");
        window.DriveStart.pick(list, function (text) {
          afterRestore(function () { renderDrive(text); renderLockHint(); });
        });
        return "";
      });
    });
  }
  // つなぎ直す（帯・ドライブの 欄）: 押した その場で Google の 窓 → 止まって いた 控えを すぐ 送る
  function driveReconnect() {
    var c = window.Drive.client();
    driveRun(AW("driveSaving"), function () {
      return c.token().then(function () { return window.Drive.auto().run(true); }).then(function (st) {
        return st === "" ? AW("driveSaved") : /^(held-|full)/.test(st) ? null : driveErr({ code: st });
      });
    });
  }
  $("s-drive-reconnect").addEventListener("click", driveReconnect);
  $("s-drive-band-btn").addEventListener("click", driveReconnect);
  // つなぐのを やめる（ドライブの 控えは 残る。7日の 一言に もどる）
  $("s-drive-unlink").addEventListener("click", function () {
    if (driveBusy || !confirm(AW("driveUnlinkAsk"))) return;
    window.Drive.client().unlink();
    window.Drive.auto().clearHeld();
    window.Drive.auto().clearDirty();
    renderDrive(AW("driveUnlinked"));
    renderLockHint();
  });
  // 自動で 控える（つないで いる 間）。保存の たび（admin.html の 中の 保存も 親に 知らせが 来る）・隠れた とき・つながった とき。
  //   アプリは Google の 仕組みが あると 分かってから（drive.js の check → "drive:native"）
  var driveWired = false;
  function wireDrive() {
    if (driveWired || !driveOn()) return;
    driveWired = true;
    var auto = window.Drive.auto();
    window.addEventListener("board:saved", function () { auto.changed(); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) auto.run(); });
    window.addEventListener("online", function () { auto.run(); });
    auto.onChange(function () {
      if ($("settings").hidden || driveBusy) return;
      renderDrive(null);
      renderLockHint();
    });
    // つないで いる 間は 起動した ときにも Google の 窓口を 読んで おく（つなぎ直すを 押した すぐ あとに 窓を 出せる ように）
    if (window.Drive.client().linked()) window.Drive.client().prepare();
    // 前に 控えきれなかった 変更が あれば（読みなおした あと）、状態を 決めて おく（トークンが ないので 送らずに 帯。アプリは 窓なしで 送る）
    auto.run();
  }
  wireDrive();
  // アプリ: Google の 仕組みが あると 分かったら（起動の すぐ あと）つなぐ・設定が 開いて いれば 欄を 出す
  window.addEventListener("drive:native", function () {
    wireDrive();
    if (!$("settings").hidden) { renderDrive(null); renderView(); renderLockHint(); }
  });

  // ---- 家の 外から 見る（見るだけ。view.js。2026-11-27）----
  //   設定の「この端末」に 入口。Web 版で ID が ある・アプリで Google の 仕組みが ある ときだけ（Drive.canView）。FAQ も 同じ とき だけ
  function renderView() {
    var on = !!window.Drive && window.Drive.canView() && !window.BoardApi.view;
    $("s-view-group").hidden = !on;
    $("faq-view").hidden = !on;
    if (!on) return;
    $("s-view-title").textContent = AW("viewTitle");
    $("s-view-note").textContent = AW("viewEntryNote");
    $("s-view-open").textContent = AW("viewOpen");
  }
  // 開く: 設定を 閉じずに この ページを 見るだけの 画面で 開きなおす（保存して いない 変更が あれば 先に 聞く）
  //   開いた 先に Google の 許可が あるので、まだ つないで いない（見た ことも ない）ときは 先に 計算問題（driveFirst と 同じ）
  $("s-view-open").addEventListener("click", function () {
    var known = false;
    try { known = !!localStorage.getItem("view:file"); } catch (e) { /* 分からなければ 聞く */ }
    function go() { confirmClose(function () { window.Drive.openView(); }); }
    if (known) go(); else driveFirst(go);
  });

  // 説明は 設定の 上に ひらく（とじると 設定に もどる。はじめての ときの 説明は 設定を とおらないので、とじると そのまま ボード）
  $("s-help").addEventListener("click", function () { window.Tutorial.open(); });

  // ---- Pro と 招待コード（2026-11-20）----
  //   Pro（ビルドの -Pro か 招待コードで 開いた 家。BoardApi.isPro）の ときだけ「Pro」タブを 出す。
  //   招待コードの 欄は ヘルプの いちばん 下。-Pro の ビルドでは 出さない。開いた あとは 一言だけ
  $("s-procode-title").textContent = AW("proCodeTitle");
  $("s-procode-btn").textContent = AW("proCodeOpen");
  function renderPro() {
    var on = window.BoardApi.isPro({ settings: B.settings }), tab = document.querySelector('#s-nav [data-page="pro"]');
    if (tab) tab.hidden = !on;
    $("s-procode-group").hidden = window.BoardApi.proBuild;
    $("s-procode-row").hidden = on;
    if (on && !$("s-procode-msg").textContent) setText("s-procode-msg", AW("proCodeOn"));
  }
  window.addEventListener("board:state", function () {
    var tab = document.querySelector('#s-nav [data-page="pro"]'), was = !!tab && !tab.hidden;
    renderPro();
    if (tab && was !== !tab.hidden && !$("settings").hidden) fitTabs();
  });
  $("s-procode").addEventListener("keydown", function (ev) { if (ev.key === "Enter") $("s-procode-btn").click(); });
  $("s-procode-btn").addEventListener("click", function () {
    var code = $("s-procode").value.trim(), btn = $("s-procode-btn");
    if (!code) {
      setText("s-procode-msg", AW("proCodeEmpty"));
      return $("s-procode-msg").scrollIntoView({ block: "nearest" });
    }
    btn.disabled = true;
    setText("s-procode-msg", "");
    window.BoardApi.post("/api/parent/pro-code", { code: code }).then(function () {
      return window.BoardApi.state();
    }).then(function (s) {
      $("s-procode").value = "";
      B.applySettings(s.settings);
      setText("s-procode-msg", AW("proCodeDone"));
      renderPro();
      fitTabs();
      window.dispatchEvent(new Event("board:reload"));   // 子どもの 画面の 段の 地図なども Pro に
    }).catch(function (e) {
      var why = window.BoardApi.connWhy(e);
      setText("s-procode-msg", e && e.status === 400 ? AW("proCodeWrong") : AW("proCodeFail") + (why ? "。" + why : "（" + ((e && e.message) || "") + "）"));
    }).then(function () {
      btn.disabled = false;
      $("s-procode-msg").scrollIntoView({ block: "nearest" });   // ヘルプの いちばん 下なので、一言が 見切れない ように
    });
  });
  renderPro();
  // ---- 撮影用に 一部の 文字を 隠す（2026-11-26。photo.js）----
  //   見せて よいものは いま ある 項目から えらぶだけ（あとから 足した ものは 隠れる。注意書きに 時刻）
  function renderPhoto() {
    var on = window.Photo.on(), box = $("s-photo-allow");
    $("s-photo").checked = on;
    if (on) $("s-photo-box").open = true;   // ふだんは 閉じて おく（あまり 使わない）。オンの 間は 開いて 見せる
    box.hidden = !on;
    if (!on) { box.innerHTML = ""; return; }
    var s = (window.KidView && window.KidView.raw()) || { kids: B.kids }, g = window.Photo.candidates(s, B.calTitles ? B.calTitles() : []);
    var allow = window.Photo.allowList(), now = new Date();
    var at = (now.getMonth() + 1) + "/" + now.getDate() + " " + now.getHours() + ":" + B.pad(now.getMinutes());
    var groups = [["tasks", "やること"], ["goals", "ごほうび"], ["wallet", "おさいふ（ほしいもの・記録）"], ["events", "予定"]];
    box.innerHTML = '<p class="note">気温は少しずらして表示します。見せてもよいものに印を付けてください（' + at + ' 時点の項目です。あとから足したものは隠れます）。</p>' +
      groups.map(function (gr) {
        var list = g[gr[0]];
        if (!list.length) return "";
        return '<h4>' + gr[1] + '</h4><div class="s-photo-list">' + list.map(function (v) {
          return '<label><input type="checkbox" data-photo="' + B.escapeHtml(v) + '"' + (allow.indexOf(v) >= 0 ? " checked" : "") + '> ' + B.escapeHtml(v) + '</label>';
        }).join("") + '</div>';
      }).join("");
  }
  // ヘルプの いちばん 下なので、開いたら 中身が 見える ところまで 送る
  $("s-photo-box").addEventListener("toggle", function () { if ($("s-photo-box").open) $("s-photo-box").scrollIntoView({ block: "nearest", behavior: "smooth" }); });
  $("s-photo").addEventListener("change", function () {
    window.Photo.set($("s-photo").checked);
    renderPhoto();
  });
  $("s-photo-allow").addEventListener("change", function (ev) {
    var i = ev.target.closest("[data-photo]");
    if (i) window.Photo.allow(i.dataset.photo, i.checked);
  });
  // 押して 覚える ガイド（guide.js）。置いた 端末は 設定を 閉じて ホームから、つないだ スマホ・ブラウザは 設定の まま
  $("s-guide").addEventListener("click", function () {
    if (window.BoardApi.remote || window.BoardApi.paired) return window.Guide.open();
    confirmClose(function () {
      closeSettings();
      setTimeout(window.Guide.open, 300);
    });
  });
  // かんたん設定（setup.js）を やりなおす。置いた端末と、つないだ スマホ（アプリ）・ブラウザ
  $("s-easy").addEventListener("click", function () {
    confirmClose(function () {
      closeSettings();
      window.EasySetup.open();
    });
  });

  // 子どもが うっかり開かないよう、日付を2秒長押ししたときだけ開く
  (function () {
    var timer = null;
    function cancel() { clearTimeout(timer); timer = null; }
    var el = $("today");
    el.addEventListener("pointerdown", function () {
      cancel();
      // 親モードの鍵（setup.js）を かけているときは 先に たしかめる
      timer = setTimeout(function () { window.ParentLock.ask(openSettings); }, 2000);
    });
    el.addEventListener("pointerup", cancel);
    el.addEventListener("pointerleave", cancel);
    // 歯車（すぐ ひらく）。長押しの タイマーに とられないように
    $("gear-btn").addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
    // 新しい版が あるときは、鍵の あとに 先に おしらせ（update.js。「設定を開く」で 設定へ）
    $("gear-btn").addEventListener("click", function () {
      if ($("settings").hidden && $("lock").hidden) window.ParentLock.ask(function () {
        // アドレスが かわった ときは「この端末」（QR）を 開く
        //   困りごとが ある ときは「ヘルプ」（いちばん 上に いまの 状態。trouble.js。2026-12-11）
        var next = ipChanged() ? function () { openSettings(); showTab("system"); }
          : window.Trouble && window.Trouble.mark() ? function () { openSettings(); showTab("contact"); } : openSettings;
        if (!(window.Update && window.Update.popup(next))) next();
      });
    });
    el.addEventListener("pointercancel", cancel);
    // タッチの PC などで 長押しが 右クリック（メニュー）に とられないように
    el.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    // PC で ためすとき: キーボードの S でも ひらける（Echo には キーボードが ないので 子どもは つかえない）
    document.addEventListener("keydown", function (ev) {
      var tag = (ev.target && ev.target.tagName) || "";
      if (ev.key.toLowerCase() !== "s" || ev.ctrlKey || ev.metaKey || ev.altKey || /INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if ($("settings").hidden && $("lock").hidden) window.ParentLock.ask(openSettings);
    });
  })();

  B.updateLan = updateLan;
  B.idleSettings = idleClose;
})();
