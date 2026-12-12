(function () {
  'use strict';
  var D = window.__DATA__;
  var $ = function (id) { return document.getElementById(id); };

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

  // ---------------- currency converter
  var amount = $('conv-amount'), from = $('conv-from'), to = $('conv-to'), out = $('conv-result');
  if (D && amount && from && to && out) {
    var onHome = !document.querySelector('.grid.one'); // currency pages keep their own preset
    if (onHome) {
      var sf = load('conv-from'), st = load('conv-to');
      if (sf && D.rates[sf]) from.value = sf;
      if (st && D.rates[st]) to.value = st;
    }
    var convert = function () {
      var a = parseNum(amount.value);
      if (isNaN(a)) { out.textContent = 'اكتب مبلغ صحيح'; return; }
      var r = (a * D.rates[from.value]) / D.rates[to.value];
      out.innerHTML = '<bdi>' + fmt(a, a % 1 ? 2 : 0) + '</bdi> ' + D.names[from.value] +
        ' = <strong><bdi>' + fmt(r, r > 0 && r < 0.01 ? 4 : 2) + '</bdi> ' + D.names[to.value] + '</strong>';
      if (onHome) { store('conv-from', from.value); store('conv-to', to.value); }
    };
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
  if (D && grams && karat && gout) {
    var calc = function () {
      var g = parseNum(grams.value);
      if (isNaN(g)) { gout.textContent = 'اكتب وزن صحيح'; return; }
      var k = +karat.value;
      var v = g * D.gold24 * k / 24;
      gout.innerHTML = 'قيمة <bdi>' + fmt(g, g % 1 ? 2 : 0) + '</bdi> جرام عيار ' + k + ' = <strong><bdi>' + fmt(v, 0) + '</bdi> جنيه</strong>';
    };
    grams.addEventListener('input', calc);
    karat.addEventListener('change', calc);
    calc();
  }

  // ---------------- "updated X minutes ago"
  var agoEls = document.querySelectorAll('[data-ago]');
  function ago() {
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
  if (agoEls.length) { ago(); setInterval(ago, 60000); }

  // ---------------- share
  var shareBtns = document.querySelectorAll('[data-share]');
  for (var j = 0; j < shareBtns.length; j++) {
    shareBtns[j].addEventListener('click', function () {
      var text = this.getAttribute('data-share');
      var url = location.href.replace(/index\.html$/, '');
      window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
    });
  }
})();
