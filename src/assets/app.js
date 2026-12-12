(function () {
  'use strict';
  var D = window.__DATA__;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel) { return document.querySelectorAll(sel); };

  // Accept Arabic-Indic digits and separators typed on Arabic keyboards.
  function parseNum(s) {
    s = String(s || '')
      .replace(/[٠-٩]/g, function (d) { return d.charCodeAt(0) - 0x0660; })
      .replace(/[۰-۹]/g, function (d) { return d.charCodeAt(0) - 0x06f0; })
      .replace(/[٫]/g, '.')
      .replace(/[,٬\s]/g, '');
    var n = parseFloat(s);
    return isFinite(n) && n >= 0 ? n : NaN;
  }
  function fmt(n, d) {
    return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  // ---------------- top menu: show a fade + arrow when items are hidden, and keep the current tab visible
  var navEl = document.querySelector('.nav'), navWrap = document.querySelector('.nav-wrap');
  function navFade() {
    if (!navEl || !navWrap) return;
    var hidden = navEl.scrollWidth - navEl.clientWidth;
    var scrolled = Math.abs(navEl.scrollLeft); // right-to-left pages scroll with negative values in most browsers
    navWrap.classList.toggle('more-end', hidden > 2 && scrolled < hidden - 2);
    navWrap.classList.toggle('more-start', hidden > 2 && scrolled > 2);
  }
  if (navEl) {
    var cur = navEl.querySelector('[aria-current="page"]');
    if (cur && navEl.scrollWidth > navEl.clientWidth) {
      var nb = navEl.getBoundingClientRect(), cb = cur.getBoundingClientRect();
      if (cb.left < nb.left || cb.right > nb.right) navEl.scrollLeft += (cb.left + cb.width / 2) - (nb.left + nb.width / 2);
    }
    navEl.addEventListener('scroll', navFade, { passive: true });
    window.addEventListener('resize', navFade);
    window.addEventListener('load', navFade);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(navFade);
    navFade();
  }

  // ---------------- number inputs: the first tap puts the cursor after the number,
  // so typing 0 next to the default "1" gives "10" (not "01"), wherever in the box the tap lands.
  function caretToEnd(el) {
    var n = el.value.length;
    try {
      if (el.selectionStart !== el.selectionEnd) return; // keep a selection the user made on purpose
      el.setSelectionRange(n, n);
    } catch (e) {}
  }
  var numInputs = $$('input[inputmode="decimal"]');
  for (var ni = 0; ni < numInputs.length; ni++) {
    (function (el) {
      var fresh = false;
      el.addEventListener('focus', function () {
        fresh = true;
        setTimeout(function () { caretToEnd(el); }, 0);
        setTimeout(function () { fresh = false; }, 500);
      });
      var settle = function () { if (fresh) { fresh = false; caretToEnd(el); } };
      el.addEventListener('pointerup', settle);
      el.addEventListener('mouseup', settle);
      el.addEventListener('click', settle);
    })(numInputs[ni]);
  }

  // ---------------- values bound to the page (refreshed live)
  function valueOf(snap, kind, key, mult) {
    if (!snap) return null;
    if (kind === 'r') return snap.rates[key] * mult;
    if (kind === 'ri') return mult / snap.rates[key];
    return snap.gold[key] * mult;
  }
  function chipHTML(spec) {
    var p = spec.split(':'), kind = p[0], key = p[1], d = +p[2], mult = +p[3], mode = p[4];
    var c = valueOf(D, kind, key, mult), pv = valueOf(D.prev, kind, key, mult);
    if (pv == null || !isFinite(pv) || pv === 0) return { cls: 'chg flat', html: mode === 'mini' ? '—' : '&nbsp;' };
    var diff = c - pv, pct = diff / pv * 100;
    var label = mode === 'full' ? ' ' + D.prevLabel : '';
    if (Math.abs(pct) < 0.005) return { cls: 'chg flat', html: mode === 'mini' ? '0.00%' : 'ثابت' + label };
    var up = diff > 0, verb = up ? 'ارتفع' : 'انخفض';
    var arrow = '<span aria-hidden="true">' + (up ? '▲' : '▼') + '</span>';
    var html = mode === 'mini'
      ? arrow + ' <span class="sr-only">' + verb + '</span><bdi>' + fmt(Math.abs(pct), 2) + '%</bdi>'
      : arrow + ' ' + (mode === 'full' ? verb : '<span class="sr-only">' + verb + '</span>') + ' <bdi>' + fmt(Math.abs(diff), d) + '</bdi> <bdi>(' + fmt(Math.abs(pct), 2) + '%)</bdi>' + label;
    return { cls: 'chg ' + (up ? 'up' : 'down'), html: html };
  }
  // How the Egyptian gold price compares with the international one (same wording as premLine() in build.mjs)
  function premLine(g) {
    var p = g.premiumPct, a = Math.abs(p);
    if (a < 0.5) return 'سعر الذهب في مصر <strong>قريب من السعر العالمي</strong> (الفرق <bdi>' + fmt(a, 1) + '%</bdi>).';
    return 'سعر الذهب في مصر <strong>' + (p > 0 ? 'أعلى' : 'أقل') + ' من السعر العالمي <span class="nw">بـ <bdi>' + fmt(a, 1) + '%</bdi></span></strong>، يعني <bdi>' +
      fmt(Math.abs(g.premiumEgp), 0) + '</bdi> جنيه ' + (p > 0 ? 'زيادة' : 'أقل') + ' في جرام عيار 21.';
  }
  function premDiff(g) {
    return '<bdi>' + (g.premiumEgp >= 0 ? '+' : '−') + fmt(Math.abs(g.premiumEgp), 0) + '</bdi> جنيه <bdi>(' + (g.premiumPct >= 0 ? '+' : '−') + fmt(Math.abs(g.premiumPct), 1) + '%)</bdi>';
  }
  function paintPrem() {
    if (!D || !D.gold || D.gold.premiumPct == null) return;
    var els = $$('[data-prem]');
    for (var i = 0; i < els.length; i++) els[i].innerHTML = els[i].getAttribute('data-prem') === 'diff' ? premDiff(D.gold) : premLine(D.gold);
  }
  function paint() {
    var els = $$('[data-b]');
    for (var i = 0; i < els.length; i++) {
      var p = els[i].getAttribute('data-b').split(':');
      var v = valueOf(D, p[0], p[1], +p[3]);
      if (v != null && isFinite(v)) els[i].textContent = fmt(v, +p[2]);
    }
    var chips = $$('[data-c]');
    for (var j = 0; j < chips.length; j++) {
      var r = chipHTML(chips[j].getAttribute('data-c'));
      chips[j].className = r.cls;
      chips[j].innerHTML = r.html;
    }
    var ts = $$('[data-ts]');
    for (var k = 0; k < ts.length; k++) {
      try {
        ts[k].textContent = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
          timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit'
        }).format(new Date(D.fetchedAt));
      } catch (e) {}
      ts[k].setAttribute('datetime', D.fetchedAt);
    }
    var agoEls = $$('[data-ago]');
    for (var a = 0; a < agoEls.length; a++) agoEls[a].setAttribute('data-ago', D.fetchedAt);
    ago();
    convert();
    calcGold();
    calcShop();
    paintBanks();
    paintPrem();
    if (D.banks) paintBest();
    updateShare();
  }

  // ---------------- currency converter (+ gold equivalent hint)
  var amount = $('conv-amount'), from = $('conv-from'), to = $('conv-to'), out = $('conv-result'), hint = $('conv-gold');
  var onHome = !document.querySelector('.grid.one'); // currency pages keep their own preset
  function convert() {
    if (!D || !amount || !from || !to || !out) return;
    var a = parseNum(amount.value);
    if (isNaN(a)) { out.textContent = 'اكتب مبلغ صحيح'; if (hint) hint.textContent = ''; return; }
    var r = (a * D.rates[from.value]) / D.rates[to.value];
    out.innerHTML = '<bdi>' + fmt(a, a % 1 ? 2 : 0) + '</bdi> ' + D.names[from.value] +
      ' = <strong><bdi>' + fmt(r, r > 0 && r < 0.01 ? 4 : 2) + '</bdi> ' + D.names[to.value] + '</strong>';
    if (hint && D.gold && D.gold[21]) {
      var g = (a * D.rates[from.value]) / D.gold[21];
      if (g >= 1) {
        hint.innerHTML = 'يعادل تقريبًا <strong><bdi>' + fmt(g, g < 10 ? 2 : 1) + '</bdi> جرام ذهب عيار 21</strong>';
      } else {
        var gp = D.gold[21] / D.rates[from.value];
        hint.innerHTML = 'جرام الذهب عيار 21 = <strong><bdi>' + fmt(gp, gp >= 1000 ? 0 : 2) + '</bdi> ' + D.names[from.value] + '</strong>';
      }
    }
    if (onHome) { store('conv-from', from.value); store('conv-to', to.value); }
  }
  if (D && amount && from && to && out) {
    if (onHome) {
      var sf = load('conv-from'), st = load('conv-to');
      if (sf && D.rates[sf]) from.value = sf;
      if (st && D.rates[st]) to.value = st;
    }
    amount.addEventListener('input', convert);
    from.addEventListener('change', convert);
    to.addEventListener('change', convert);
    $('conv-swap').addEventListener('click', function () {
      var t = from.value; from.value = to.value; to.value = t; convert();
    });
    convert();
  }

  // ---------------- gold calculator
  var grams = $('gold-grams'), karat = $('gold-karat'), gout = $('gold-result');
  function calcGold() {
    if (!D || !grams || !karat || !gout) return;
    var g = parseNum(grams.value);
    if (isNaN(g)) { gout.textContent = 'اكتب وزن صحيح'; return; }
    var k = +karat.value;
    var v = g * D.gold[24] * k / 24;
    gout.innerHTML = 'قيمة <bdi>' + fmt(g, g % 1 ? 2 : 0) + '</bdi> جرام عيار ' + k + ' = <strong><bdi>' + fmt(v, 0) + '</bdi> جنيه</strong>';
  }
  if (grams && karat) {
    grams.addEventListener('input', calcGold);
    karat.addEventListener('change', calcGold);
    calcGold();
  }

  // ---------------- bank tables
  function escH(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function bankRowsHTML(code) {
    if (!D || !D.banks) return null;
    var list = [];
    for (var id in D.banks) if (D.banks[id].rates && D.banks[id].rates[code]) list.push(D.banks[id]);
    var trade = list.filter(function (b) { return !b.ref; }).sort(function (a, b) { return b.rates[code].buy - a.rates[code].buy; });
    var ref = list.filter(function (b) { return b.ref; });
    var buys = trade.map(function (b) { return b.rates[code].buy; }), sells = trade.map(function (b) { return b.rates[code].sell; });
    var bestBuy = trade.length > 1 && Math.max.apply(null, buys) !== Math.min.apply(null, buys) ? Math.max.apply(null, buys) : null;
    var bestSell = trade.length > 1 && Math.max.apply(null, sells) !== Math.min.apply(null, sells) ? Math.min.apply(null, sells) : null;
    return trade.concat(ref).map(function (b) {
      var r = b.rates[code];
      var tags = (r.buy === bestBuy ? '<span class="badge b-buy">أعلى شراء</span>' : '') + (r.sell === bestSell ? '<span class="badge b-sell">أرخص بيع</span>' : '');
      return '<tr' + (b.ref ? ' class="ref"' : '') + '><td>' + escH(b.name) + (b.ref ? ' <small>(للمقارنة)</small>' : '') + (tags ? '<div class="tags">' + tags + '</div>' : '') +
        '</td><td class="num"><bdi>' + fmt(r.buy, 2) + '</bdi></td><td class="num"><bdi>' + fmt(r.sell, 2) + '</bdi></td></tr>';
    }).join('');
  }
  function paintBanks() {
    var tables = $$('[data-bank-table]');
    for (var i = 0; i < tables.length; i++) {
      var html = bankRowsHTML(tables[i].getAttribute('data-bank-table'));
      if (html) tables[i].querySelector('tbody').innerHTML = html;
    }
  }
  function paintBest() {
    var boxes = $$('[data-bank-best]');
    for (var i = 0; i < boxes.length; i++) {
      var code = boxes[i].getAttribute('data-bank-best'), trade = [];
      for (var id in D.banks) if (!D.banks[id].ref && D.banks[id].rates && D.banks[id].rates[code]) trade.push(D.banks[id]);
      if (trade.length < 2) continue;
      var bb = trade[0], bs = trade[0];
      trade.forEach(function (b) { if (b.rates[code].buy > bb.rates[code].buy) bb = b; if (b.rates[code].sell < bs.rates[code].sell) bs = b; });
      var t = boxes[i].querySelectorAll('.best');
      t[0].querySelector('strong').innerHTML = '<bdi>' + fmt(bb.rates[code].buy, 2) + '</bdi>';
      t[0].querySelector('small').textContent = 'أعلى سعر شراء · ' + bb.name;
      t[1].querySelector('strong').innerHTML = '<bdi>' + fmt(bs.rates[code].sell, 2) + '</bdi>';
      t[1].querySelector('small').textContent = 'أرخص سعر بيع · ' + bs.name;
    }
  }
  var expanders = $$('[data-expand]');
  for (var ex = 0; ex < expanders.length; ex++) {
    expanders[ex].addEventListener('click', function () {
      var tbl = $(this.getAttribute('data-expand'));
      var open = tbl.classList.toggle('collapsed') === false;
      this.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.textContent = open ? this.getAttribute('data-less') : this.getAttribute('data-more');
    });
  }
  var ccyPick = $('bank-ccy');
  if (ccyPick) {
    ccyPick.addEventListener('change', function () {
      var panes = $$('[data-pane]');
      for (var i = 0; i < panes.length; i++) panes[i].hidden = panes[i].getAttribute('data-pane') !== ccyPick.value;
    });
  }

  // ---------------- gold-shop calculator (what you pay above the gold value)
  var gsW = $('gs-weight'), gsV = $('gs-value');
  var GS_MODES = {
    total: { hint: 'السعر الإجمالي اللي قاله الصايغ للقطعة كلها', ph: 'مثلًا 62,000' },
    gram: { hint: 'سعر الجرام بالمصنعية اللي قاله الصايغ', ph: 'مثلًا 6,200' },
    fee: { hint: 'المصنعية للجرام بس، من غير سعر الذهب', ph: 'مثلًا 300' }
  };
  function radioVal(name, def) { var r = document.querySelector('input[name="' + name + '"]:checked'); return r ? r.value : def; }
  function calcShop() {
    if (!D || !gsW || !gsV) return;
    var w = parseNum(gsW.value), k = +radioVal('gs-karat', 21), mode = radioVal('gs-mode', 'total'), v = parseNum(gsV.value);
    var gram = D.gold[24] * k / 24;
    $('gs-k-now').textContent = k;
    $('gs-gram').textContent = fmt(gram, 0);
    var details = $('gs-details'), prompt = $('gs-prompt');
    if (isNaN(w) || w <= 0) { $('gs-gold').textContent = '—'; details.hidden = true; prompt.hidden = false; prompt.textContent = 'اكتب وزن القطعة بالجرام.'; return; }
    var gold = w * gram;
    $('gs-gold').textContent = fmt(gold, 0);
    if (gsV.value.trim() === '' || isNaN(v) || v <= 0) { details.hidden = true; prompt.hidden = false; prompt.textContent = 'اكتب الرقم اللي قاله الصايغ، وهنقولك بتدفع كام فوق سعر الذهب.'; return; }
    var total = mode === 'total' ? v : mode === 'gram' ? v * w : w * (gram + v);
    var extra = total - gold;
    prompt.hidden = true; details.hidden = false;
    var ex = Math.max(extra, 0);
    $('gs-extra').textContent = fmt(ex, 0);
    $('gs-extra-pct').textContent = '+' + fmt(ex / gold * 100, 1) + '%';
    $('gs-gold2').textContent = fmt(gold, 0);
    $('gs-extra2').textContent = fmt(ex, 0);
    $('gs-total').textContent = fmt(total, 0);
    var gp = Math.min(100, gold / Math.max(total, gold) * 100);
    $('gs-bar-gold').style.width = gp + '%';
    $('gs-bar-extra').style.width = (100 - gp) + '%';
    $('gs-per-gram').innerHTML = 'للجرام: <bdi>' + fmt(gram, 0) + '</bdi> ذهب + <bdi>' + fmt(ex / w, 0) + '</bdi> زيادة = <strong><bdi>' + fmt(total / w, 0) + '</bdi> جنيه</strong>';
    var resale = D.gold.local && D.gold['b' + k] ? w * D.gold['b' + k] : 0;
    $('gs-resale').innerHTML = extra < 0
      ? 'الرقم ده أقل من قيمة الذهب الخام النهارده، اتأكد من الوزن والعيار ونوع السعر.'
      : resale
        ? 'لو بعت القطعة دي النهارده هتاخد تقريبًا <strong><bdi>' + fmt(resale, 0) + '</bdi> جنيه</strong> (سعر شراء الصايغ للذهب)، والمصنعية والزيادة مش بترجع.'
        : 'لو بعت القطعة النهارده هتاخد تقريبًا قيمة الذهب الخام بس، والزيادة مش بترجع.';
  }
  if (gsW && gsV) {
    gsW.addEventListener('input', calcShop);
    gsV.addEventListener('input', calcShop);
    var gsk = document.querySelectorAll('input[name="gs-karat"]');
    for (var ki = 0; ki < gsk.length; ki++) gsk[ki].addEventListener('change', calcShop);
    var gsm = document.querySelectorAll('input[name="gs-mode"]');
    for (var mi = 0; mi < gsm.length; mi++) gsm[mi].addEventListener('change', function () {
      var m = GS_MODES[radioVal('gs-mode', 'total')];
      $('gs-hint').textContent = m.hint; gsV.placeholder = m.ph;
      gsV.value = ''; calcShop(); gsV.focus();
    });
    calcShop();
  }

  // ---------------- fuel cost calculator
  var liters = $('fuel-liters'), ftype = $('fuel-type'), fout = $('fuel-result');
  function calcFuel() {
    var l = parseNum(liters.value);
    if (isNaN(l)) { fout.textContent = 'اكتب عدد لترات صحيح'; return; }
    var name = ftype.options[ftype.selectedIndex].text;
    fout.innerHTML = '<bdi>' + fmt(l, l % 1 ? 1 : 0) + '</bdi> لتر ' + name + ' = <strong><bdi>' + fmt(l * +ftype.value, 0) + '</bdi> جنيه</strong>';
  }
  if (liters && ftype && fout) {
    liters.addEventListener('input', calcFuel);
    ftype.addEventListener('change', calcFuel);
    calcFuel();
  }

  // ---------------- "updated X minutes ago"
  function ago() {
    var agoEls = $$('[data-ago]');
    for (var i = 0; i < agoEls.length; i++) {
      var mins = Math.round((Date.now() - new Date(agoEls[i].getAttribute('data-ago')).getTime()) / 60000);
      var txt;
      if (mins < 1) txt = '(الآن)';
      else if (mins < 60) txt = '(منذ ' + mins + ' دقيقة)';
      else if (mins < 60 * 48) txt = '(منذ ' + Math.round(mins / 60) + ' ساعة)';
      else txt = '(منذ ' + Math.round(mins / 1440) + ' يوم)';
      agoEls[i].textContent = txt;
    }
  }
  if ($$('[data-ago]').length) { ago(); setInterval(ago, 60000); }

  // ---------------- live refresh: fetch the latest numbers and update them in place.
  // (No page reload: reloading pages to show new ads isn't allowed by Google AdSense.)
  var POLL_MS = 5 * 60 * 1000, lastPoll = 0, polling = false;
  function poll() {
    if (!D || !D.dataUrl || polling || document.visibilityState === 'hidden' || !window.fetch) return;
    polling = true; lastPoll = Date.now();
    fetch(D.dataUrl + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (nd) {
        if (nd && nd.fetchedAt && nd.rates && new Date(nd.fetchedAt) > new Date(D.fetchedAt)) {
          D.fetchedAt = nd.fetchedAt; D.rates = nd.rates; D.gold = nd.gold; D.prev = nd.prev; D.prevLabel = nd.prevLabel; if (nd.banks) D.banks = nd.banks;
          paint();
        }
      })
      .catch(function () {})
      .then(function () { polling = false; });
  }
  if (D && D.dataUrl) {
    setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && Date.now() - lastPoll > 60000) poll();
    });
  }

  // ---------------- share (WhatsApp / Facebook / copy / phone share menu)
  var CAIRO_FMT = null;
  try {
    CAIRO_FMT = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  } catch (e) {}
  function shareMessage(sec) {
    var tpl = sec.getAttribute('data-share-tpl') || '';
    var text = tpl.replace(/\{(r|ri|g):([^:}]+):(\d+):([\d.]+)\}/g, function (_, k, key, d, m) {
      var v = valueOf(D, k, key, +m);
      return v == null || !isFinite(v) ? '' : fmt(v, +d);
    });
    if (D && CAIRO_FMT) text = text.replace('{date}', CAIRO_FMT.format(new Date(D.fetchedAt)));
    return { text: text, url: sec.getAttribute('data-share-url') || location.href };
  }
  function updateShare() {
    var secs = $$('[data-share-tpl]');
    for (var i = 0; i < secs.length; i++) {
      if (!D) continue; // pages without live prices keep the message built on the server
      var m = shareMessage(secs[i]);
      var wa = secs[i].querySelector('[data-sh="wa"]');
      if (wa) wa.href = 'https://api.whatsapp.com/send?text=' + encodeURIComponent(m.text + '\n' + m.url);
    }
  }
  function flash(btn, label) {
    var span = btn.querySelector('.sh-label') || btn;
    if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', span.textContent);
    span.textContent = label;
    btn.classList.add('ok');
    clearTimeout(btn._t);
    btn._t = setTimeout(function () { span.textContent = btn.getAttribute('data-label'); btn.classList.remove('ok'); }, 2000);
  }
  function copyText(text, btn) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      flash(btn, ok ? 'اتنسخ ✓' : 'تعذّر النسخ');
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { flash(btn, 'اتنسخ ✓'); }, fallback);
    } else fallback();
  }
  var secs = $$('[data-share-tpl]');
  for (var s = 0; s < secs.length; s++) {
    (function (sec) {
      var waLink = sec.querySelector('[data-sh="wa"]');
      // On phones, open the WhatsApp app directly with the message (the web link can lose the text on iOS);
      // if WhatsApp isn't installed, fall back to the web link.
      if (waLink && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
        waLink.addEventListener('click', function (e) {
          e.preventDefault();
          var m = shareMessage(sec);
          var text = encodeURIComponent(m.text + '\n' + m.url);
          var left = false;
          var onHide = function () { left = true; };
          document.addEventListener('visibilitychange', onHide, { once: true });
          window.location.href = 'whatsapp://send?text=' + text;
          setTimeout(function () {
            document.removeEventListener('visibilitychange', onHide);
            if (!left && document.visibilityState === 'visible') window.location.href = 'https://api.whatsapp.com/send?text=' + text;
          }, 1600);
        });
      }
      var copyBtn = sec.querySelector('[data-sh="copy"]');
      var nativeBtn = sec.querySelector('[data-sh="native"]');
      if (copyBtn) copyBtn.addEventListener('click', function () {
        var m = shareMessage(sec);
        copyText(m.text.replace(/\*/g, '') + '\n' + m.url, copyBtn);
      });
      if (nativeBtn && navigator.share) {
        nativeBtn.hidden = false;
        nativeBtn.addEventListener('click', function () {
          var m = shareMessage(sec);
          navigator.share({ text: m.text.replace(/\*/g, ''), url: m.url }).catch(function () {});
        });
      }
    })(secs[s]);
  }
  updateShare();
})();
