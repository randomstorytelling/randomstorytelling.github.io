/* Her layer: slips tear off the pad as they reach the screen, tallies draw themselves, and Print turns the record into a one-page CV. */
document.documentElement.classList.add('js');
(function () {
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var els = [].slice.call(document.querySelectorAll('.slip, .tally'));
  function show(e) { e.classList.add(e.classList.contains('tally') ? 'on' : 'torn'); }
  if (calm || !('IntersectionObserver' in window)) els.forEach(show);
  else { var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { show(x.target); io.unobserve(x.target); } }); }, { rootMargin: '0px 0px -12% 0px' }); els.forEach(function (e) { io.observe(e); }); }
  if (location.hash && location.hash !== '#print') { var t = document.querySelector(location.hash); if (t && t.classList.contains('slip')) show(t); }
  function cv() { [].slice.call(document.querySelectorAll('details')).forEach(function (d) { d.open = true; }); els.forEach(show); window.print(); }
  window.addEventListener('beforeprint', function () { [].slice.call(document.querySelectorAll('details')).forEach(function (d) { d.open = true; }); els.forEach(show); });
  [].slice.call(document.querySelectorAll('[data-print]')).forEach(function (b) { b.addEventListener('click', cv); });
  if (location.hash === '#print') setTimeout(cv, 700);
})();
/* The hour on her route: each place she trained or worked, with its own local time, one every 8 seconds. Same idea as the clock on Lawrence's sites. */
(function () {
  var C = 'America/Chicago', E = 'America/New_York';
  var R = [[C, 'Cook County, Illinois'], [E, 'Emory, Atlanta'], [C, 'Washington University, St. Louis'], [E, 'Harvard, Boston'], ['America/Los_Angeles', 'San Francisco General'], [C, 'Northwestern, Chicago'], [C, 'Rush, Chicago'], [C, 'South Side, Chicago'], [C, 'The TEDx stage, Nashville']];
  /* a clock with data-at stays on one place (the footer: where she was born); the rest travel the route */
  [].slice.call(document.querySelectorAll('[data-clock][data-at]')).forEach(function (e) {
    var at = e.getAttribute('data-at').split('|');
    function tick() { try { e.firstChild.textContent = new Date().toLocaleTimeString('en-US', { timeZone: at[0], hour: '2-digit', minute: '2-digit' }); e.lastChild.textContent = at[1]; e.classList.add('on'); } catch (x) {} }
    tick(); setInterval(tick, 15000);
  });
  var els = [].slice.call(document.querySelectorAll('[data-clock]:not([data-at])')), i = 0, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function now(z) { return new Date().toLocaleTimeString('en-US', { timeZone: z, hour: '2-digit', minute: '2-digit' }); }
  function draw(turn) {
    try {
      els.forEach(function (e) {
        e.firstChild.textContent = now(R[i][0]);
        if (turn) {
          var p = e.lastChild, old = p.textContent; p.textContent = '';
          if (calm) p.textContent = R[i][1];
          else R[i][1].split('').forEach(function (ch, n) { var s = document.createElement('span'); s.textContent = ch; if (ch !== old[n]) { s.className = 'flap'; s.style.animationDelay = n * 18 + 'ms'; } p.appendChild(s); });
        }
        e.classList.add('on');
      });
    } catch (x) {}
  }
  draw(true); setInterval(function () { if (document.hidden) return; i = (i + 1) % R.length; draw(true); }, 8000);
})();
/* Photos page. Reads photos.json, draws one figure per line, opens real photos larger. No library. */
(function () {
  var wall = document.getElementById('wall'); if (!wall) return;
  var box = document.getElementById('big');
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; }
  fetch('photos.json').then(function (r) { if (!r.ok) throw r.status; return r.json(); }).then(function (d) {
    d.photos.forEach(function (p) {
      var f = el('figure'), cap = el('figcaption'), when = [p.year, p.place].filter(Boolean).join(' · ');
      if (p.file) {
        var b = el('button'), i = el('img'); b.type = 'button'; b.setAttribute('aria-label', 'Open larger: ' + p.alt);
        i.src = p.file; i.alt = p.alt; i.loading = 'lazy'; i.decoding = 'async'; if (p.w && p.h) { i.width = p.w; i.height = p.h; }
        b.appendChild(i); f.appendChild(b);
        b.onclick = function () { var g = box.querySelector('img'); g.src = p.file; g.alt = p.alt; box.querySelector('p').textContent = [when, p.caption].filter(Boolean).join('. '); box.showModal(); };
      } else {
        var s = el('div', 'slot'), t = el('span'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Photo to come: ' + p.caption);
        s.style.aspectRatio = p.shape || '4/3'; t.appendChild(el('b', '', 'Photo to come')); s.appendChild(t); f.appendChild(s);
      }
      if (when) { cap.appendChild(el('b', '', when)); cap.appendChild(el('br')); }
      cap.appendChild(document.createTextNode(p.caption)); f.appendChild(cap); wall.appendChild(f);
    });
  }).catch(function () { wall.textContent = 'The photos did not load. Please refresh the page.'; });
  box.addEventListener('click', function (e) { if (e.target === box || e.target.tagName === 'BUTTON') box.close(); });
})();
