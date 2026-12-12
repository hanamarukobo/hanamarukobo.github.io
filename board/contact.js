// 設定の「ヘルプ」タブ。スマホの カメラで 読み取れる QR コードを 出す（qrcode.js）
(function () {
  "use strict";

  // 要望・問い合わせの Google フォーム。url は「…/viewform」。
  // version・device は フォームの「事前入力した URL を取得」で わかる 項目の 名前（entry.数字）。空なら 入れない
  // サイト（docs/site/）の「要望・お問い合わせ」も 同じ フォーム（https://forms.gle/N1bPRj8BhCanZp8CA）
  var FORM = {
    url: "https://docs.google.com/forms/d/e/1FAIpQLSckGxGhniiOAm04s2GQuvKQMHUQ6MoPbl58_BTOzwtBI-kRtQ/viewform",
    version: "entry.485428648",
    device: "entry.879531967",
    // 「エラーの状態」の 欄（2026-12-11 ユーザーが 足した 段落の 欄）。空なら バージョンの 欄の 後ろに 付け足す
    state: "entry.467094992",
  };
  // プライバシーポリシー（docs/site/privacy.html を 公開した ところ）
  var PRIVACY_URL = "https://hanamarukobo.github.io/privacy.html";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  function qrSvg(text) {
    var qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
  }

  // アプリの バージョン（version.js）と 機種。機種は アプリなら 端末から、ブラウザなら User-Agent から
  function appInfo() {
    var api = window.BoardApi, kind = api.local ? "端末に保存" : "置いた端末につなぐ";
    var ver = window.APP_VERSION || "?", echo = window.EchoBoard;
    if (echo && echo.getAppInfo) {
      try {
        var i = JSON.parse(echo.getAppInfo());
        return { version: ver + "（アプリ・" + kind + "）", device: i.model + " / Android " + i.android };
      } catch (e) { /* ふるい アプリ */ }
    }
    var m = /\(([^)]*)\)/.exec(navigator.userAgent);
    return { version: ver + "（ブラウザ・" + kind + "）", device: m ? m[1] : navigator.userAgent.slice(0, 60) };
  }

  // 置いた端末の つながりの ようす（settings.js の LanNotice.state。2台連携の とき だけ）と 困りごとの 記録（trouble.js）。
  //   「QR が 出ない」などの 問い合わせで、原因を 聞き返さなくて よいように（2026-12-11）。
  //   short: QR に する とき（長いと 読み取れない ので 番号と 時刻 だけ）。そうで なければ 短い 文も 付ける
  function stateText(short) {
    var s = [];
    try { if (window.LanNotice && window.LanNotice.state) s.push(window.LanNotice.state()); } catch (e) { /* 出さない */ }
    // 自動の 控えが 止まって いる わけ（full・held-other など。画面では「おうちの人」に 出て いる。2026-12-12）
    try { var D = window.Drive; if (D && D.client().linked() && D.auto().status()) s.push("ドライブの控え: " + D.auto().status()); } catch (e) { /* 出さない */ }
    if (window.Trouble) s.push(short ? window.Trouble.summary() : window.Trouble.detail());
    return s.filter(Boolean).join(short ? "／" : "\n");
  }

  function formUrl(info, short) {
    var p = ["usp=pp_url"], st = stateText(short || !FORM.state);
    // 欄が あれば そこへ。なければ バージョンの 欄の 後ろに 付け足す
    var ver = st && !FORM.state ? info.version + "／" + st : info.version;
    if (FORM.version) p.push(FORM.version + "=" + encodeURIComponent(ver));
    if (FORM.device) p.push(FORM.device + "=" + encodeURIComponent(info.device));
    if (FORM.state && st) p.push(FORM.state + "=" + encodeURIComponent(st));
    return FORM.url + (FORM.url.indexOf("?") < 0 ? "?" : "&") + p.join("&");
  }

  function renderContact() {
    var info = appInfo();
    $("s-contact-info").innerHTML = "<div>バージョン：" + esc(info.version) + "</div><div>機種：" + esc(info.device) + "</div>";
    if (!FORM.url) {
      $("s-contact-qr").innerHTML = "";
      $("s-contact-text").textContent = "受付フォームは準備中です。";
      return;
    }
    var url = formUrl(info);
    $("s-contact-qr").innerHTML = qrSvg(formUrl(info, true));   // QR は 短い 形（長いと 読み取れない）
    // ブラウザで 開いて いる ときと、ブラウザの ある 端末の アプリでは「この端末で開く」か「QR を ほかの スマホで 読み取る」かを えらぶ
    // （同じ スマホでは QR を 読み取れない）。置いて つかう 端末（Echo など）は ブラウザが ない ことも あるので QR だけ。
    // どちらでも バージョンと 機種は 入って いる（11-18 に 文を 短く した）
    if (Device.canOpenLink()) {
      $("s-contact-text").innerHTML = "この端末で開くか、別のスマホで QR コードを読み取ってください。バージョンと機種は入力済みです。<br>" +
        '<a href="' + esc(url) + '"' + (window.Capacitor ? "" : ' target="_blank" rel="noopener"') + ">この端末で開く</a>";
    } else {
      $("s-contact-text").textContent = "スマホのカメラで QR コードを読み取ると、受付フォームが開きます。バージョンと機種は入力済みです。";
    }
  }


  // ブラウザの ない 端末では、リンクに せず QR と URL を 出す
  function renderPrivacy() {
    $("s-privacy-qr").innerHTML = qrSvg(PRIVACY_URL);
    $("s-privacy-text").textContent = window.Words.t("privacyNote", "upper");
    $("s-privacy-url").innerHTML = !Device.canOpenLink() ? esc(PRIVACY_URL)
      : '<a href="' + esc(PRIVACY_URL) + '"' + (window.Capacitor ? "" : ' target="_blank" rel="noopener"') + ">" + esc(PRIVACY_URL) + "</a>";
  }

  renderContact();
  renderPrivacy();
  // 設定の「この端末」（2台連携の ブラウザ用の QR）でも つかう
  window.makeQr = qrSvg;
  // つながりの ようすが かわったら 書き直す・同じ フォームを ほかの 場所から 開く（settings.js。2026-12-11）
  window.Contact = {
    render: function () { if (FORM.url) renderContact(); },
    url: function () { return FORM.url ? formUrl(appInfo()) : ""; },
  };
})();
