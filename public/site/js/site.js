/* DariMax — comportements partagés du site institutionnel */
(function () {
  'use strict';
  try {
    /* Année */
    document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

    /* Header scroll */
    var header = document.querySelector('header');
    if (header) {
      var onScroll = function () { header.classList.toggle('scrolled', window.scrollY > 8); };
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    /* Menu mobile */
    var burger = document.getElementById('burger');
    var mnav = document.getElementById('mobile-nav');
    var closeBtn = document.getElementById('mnav-close');
    var openNav = function () { if (mnav) mnav.classList.add('open'); document.body.style.overflow = 'hidden'; };
    var closeNav = function () { if (mnav) mnav.classList.remove('open'); document.body.style.overflow = ''; };
    if (burger) burger.addEventListener('click', openNav);
    if (closeBtn) closeBtn.addEventListener('click', closeNav);
    if (mnav) {
      mnav.addEventListener('click', function (e) { if (e.target === mnav) closeNav(); });
      mnav.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeNav); });
    }

    /* Révélation au scroll + compteurs */
    var count = function (el) {
      var target = parseInt(el.getAttribute('data-count') || '0', 10);
      var pre = el.getAttribute('data-prefix') || '';
      var suf = el.getAttribute('data-suffix') || '';
      var t0 = null, dur = 1100;
      var step = function (ts) {
        if (!t0) t0 = ts;
        var p = Math.min((ts - t0) / dur, 1);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = pre + Math.round(target * eased).toLocaleString('fr-FR') + suf;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        if (en.target.classList.contains('n') && !en.target.getAttribute('data-counted')) {
          en.target.setAttribute('data-counted', '1');
          count(en.target);
        }
        en.target.classList.add('in');
        io.unobserve(en.target);
      });
    }, { threshold: 0.2 }) : null;

    document.querySelectorAll('.reveal, .stat .n').forEach(function (el) { io ? io.observe(el) : el.classList.add('in'); });

    /* Simulateur de financement */
    var sim = document.getElementById('sim');
    if (sim) {
      var run = function () {
        var price = parseFloat(sim.querySelector('[name=price]').value) || 0;
        var apport = parseFloat(sim.querySelector('[name=apport]').value) || 0;
        var taux = parseFloat(sim.querySelector('[name=taux]').value) || 4.5;
        var duree = parseInt(sim.querySelector('[name=duree]').value, 10) || 20;
        var base = Math.max(price - apport, 0);
        var r = taux / 100 / 12;
        var n = duree * 12;
        var mensualite = r > 0 ? base * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : base / n;
        var tva = price * 0.20;
        var droits = price * 0.04;
        var total = price + tva + droits + apport * 0.013;
        var out = sim.querySelectorAll('[data-out]');
        out.forEach(function (o) {
          var k = o.getAttribute('data-out');
          var v = 0;
          if (k === 'mensualite') v = mensualite;
          if (k === 'tva') v = tva;
          if (k === 'droits') v = droits;
          if (k === 'total') v = total;
          if (k === 'endettement') {
            var revenus = parseFloat(sim.querySelector('[name=revenus]').value) || 0;
            v = revenus > 0 ? (mensualite / revenus) * 100 : 0;
          }
          o.textContent = Math.round(v).toLocaleString('fr-FR') + (k === 'endettement' ? ' %' : ' DH');
        });
      };
      sim.querySelectorAll('input, select').forEach(function (i) { i.addEventListener('input', run); });
      run();
    }

    /* Copies interactives du "dashboard" statiques : rien d'autre à faire */
  } catch (e) { /* le rendu statique n'en dépend jamais */ }
})();