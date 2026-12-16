/* Her layer: slips tear off the pad as they reach the screen, tallies draw themselves, and Print turns the record into a one-page CV.
   Moving between her pages changes only the page, not the window, so the music never stops. Everything that belongs to one page is in page(), which runs again for each one. */
document.documentElement.classList.add('js');
(function () {
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches, sees = 'IntersectionObserver' in window, watch = [];
  function all(q) { return [].slice.call(document.querySelectorAll(q)); }
  function show(e) { e.classList.add(e.classList.contains('tally') ? 'on' : 'torn'); }
  function ready() { all('details').forEach(function (d) { d.open = true; }); all('.slip, .tally').forEach(show); }
  function cv() { ready(); window.print(); }
  window.addEventListener('beforeprint', ready);
  function page() {
    watch.forEach(function (o) { o.disconnect(); }); watch = [];
    var els = all('.slip, .tally');
    if (calm || !sees) els.forEach(show);
    else { var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { show(x.target); io.unobserve(x.target); } }); }, { rootMargin: '0px 0px -12% 0px' }); watch.push(io); els.forEach(function (e) { io.observe(e); }); }
    if (location.hash && location.hash !== '#print') { var t = document.getElementById(location.hash.slice(1)); if (t && t.classList.contains('slip')) show(t); }
    /* Photos page: any picture opens larger. Without script the page still shows every photo. */
    var box = document.getElementById('big');
    if (box && box.showModal) {
      all('[data-big]').forEach(function (b) {
        b.addEventListener('click', function () {
          var i = b.querySelector('img'), g = box.querySelector('img'), c = b.parentNode.querySelector('figcaption');
          g.src = i.src; g.alt = i.alt; box.querySelector('p').textContent = c ? c.textContent : ''; box.showModal();
        });
      });
      box.addEventListener('click', function (e) { if (e.target === box || e.target.tagName === 'BUTTON') box.close(); });
    }
    /* The talk: thumbnail first, then YouTube's player in the same place. If the script fails, the thumbnail is a link to YouTube. */
    all('[data-film]').forEach(function (a) {
      a.removeAttribute('target'); a.setAttribute('role', 'button');
      function play(e) {
        if (e.metaKey || e.ctrlKey) return; e.preventDefault();
        var f = document.createElement('iframe');
        f.src = 'https://www.youtube-nocookie.com/embed/' + a.getAttribute('data-film') + '?autoplay=1&rel=0&playsinline=1';
        f.title = a.getAttribute('data-title'); f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        f.referrerPolicy = 'strict-origin-when-cross-origin'; f.allowFullscreen = true;
        a.parentNode.replaceChild(f, a); f.focus();
      }
      a.addEventListener('click', play);
      a.addEventListener('keydown', function (e) { if (e.key === ' ') play(e); });
    });
    /* Gentle fade-ins. Only parts below the first screen wait their turn; with reduced motion nothing moves. */
    if (calm || !sees) return;
    /* the footer stays in place between pages, so it starts fresh each time */
    all('footer .rise').forEach(function (e) { e.classList.remove('rise', 'in'); });
    /* first the parts that rise as a group, then every piece of text or picture no group covers, all the way down to the last line */
    var low = function (e) { return e.getBoundingClientRect().top > innerHeight && !e.closest('.cvsheet, dialog'); };
    var up = all('main .say, main .film, main .facts, main .rows > li, main .rec, main .nums > li, main .cards, main .quote, main .list > li, main .cols > div, main .gl > div, main .split > div, main details, main .roles > li, main .portrait, main .lede').filter(function (e) { return !(e.parentNode.closest('.rec')) && low(e); });
    all('main figure, main blockquote, main p, main h2, main h3, main li, main dd, main dt, main figcaption, main .k, main .cta, main .src, main .tr > *, main .voice, footer .piano, footer .by').forEach(function (e) {
      if (low(e) && !up.some(function (u) { return u === e || u.contains(e) || e.contains(u); })) up.push(e);
    });
    /* the area counted as seen reaches far above the screen, so a fast scroll or a jump link can never leave a part hidden */
    function seen(edge) { var o = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); o.unobserve(x.target); } }); }, { rootMargin: '100000px 0px ' + edge + ' 0px' }); watch.push(o); return o; }
    /* the footer sits at the very end, so it may not wait for a spot higher up the screen */
    var ro = seen('-6%'), end = seen('0px');
    up.forEach(function (e) { e.classList.add('rise'); (e.closest('footer') ? end : ro).observe(e); });
  }
  /* The piano in the footer. A Steinway D concert grand, recorded at Princeton from the audience's seat (sound/CREDIT.txt). Five recordings cover the
     octave: every key is one of them or a half step away. Every finger is followed on its own, so chords work. A mouse plays at once; a finger plays
     after it has rested a moment or on the lift, whichever is first, so scrolling past the keys stays quiet. */
  var ac = null, room = null, last = 0, TAPE = [], ringing = [], held = {}, newest = {}, TOGETHER = 150, HALF = Math.pow(2, 1 / 12);
  /* from C up to B: which recording, and how many half steps to move it */
  var KEYS = [[0, 0], [0, 1], [1, -1], [1, 0], [1, 1], [2, -1], [2, 0], [2, 1], [3, -1], [3, 0], [3, 1], [4, -1]];
  /* fetched as the reader nears the footer, so the first note is there when a key goes down */
  function tape(i) {
    if (!TAPE[i]) TAPE[i] = fetch(base + 'sound/' + 'steinway-' + ['c4', 'ds4', 'fs4', 'a4', 'c5'][i] + '.m4a').then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(function (d) {
      var O = window.OfflineAudioContext || window.webkitOfflineAudioContext; return new Promise(function (y, n) { new O(2, 1, 44100).decodeAudioData(d, y, n); });
    }).then(function (b) {
      /* some browsers leave a sliver of silence in front: find where the hammer lands */
      var x = b.getChannelData(0), k = 0; while (k < x.length && Math.abs(x[k]) < .012) k++; return { b: b, from: Math.max(0, k / b.sampleRate - .004) };
    });
    TAPE[i].catch(function () { TAPE[i] = null; }); return TAPE[i];
  }
  function strike(i) {
    var A = window.AudioContext || window.webkitAudioContext, n = KEYS[i]; if (!A || !window.fetch) return;
    if (!ac) { ac = new A(); room = ac.createDynamicsCompressor(); room.threshold.value = -10; room.ratio.value = 4; room.connect(ac.destination); }
    wake(); var at = last = newest[i] = performance.now();
    tape(n[0]).then(function (t) {
      /* while a recording is still on its way, only the newest press or chord counts, each key once, and not if it was long ago */
      if (newest[i] !== at || last - at > TOGETHER || performance.now() - at > 1500) return;
      var now = ac.currentTime, s = ac.createBufferSource(), g = ac.createGain();
      /* keys held down, or pressed together, ring together. A key already let go stops when the next one is played, the way a damper falls back on the string */
      ringing = ringing.filter(function (o) { if (o.i !== i && (held[o.i] || at - o.at < TOGETHER)) return true; o.g.gain.setTargetAtTime(0, now, o.i === i ? .04 : .22); o.s.stop(now + 2); return false; });
      ringing.push({ i: i, at: at, g: g, s: s });
      s.buffer = t.b; s.playbackRate.value = Math.pow(HALF, n[1]); g.gain.value = .9; s.connect(g); g.connect(room); s.start(now, t.from);
    }).catch(function () {});
  }
  function wake() { if (ac && ac.state !== 'running') ac.resume(); }
  function play(k) {
    var i = +k.getAttribute('data-n'); held[i] = true; strike(i); document.dispatchEvent(new Event('pianokey'));
    k.classList.add('down'); k.since = performance.now();
  }
  function lift(k) { held[k.getAttribute('data-n')] = false; clearTimeout(k.up); k.up = setTimeout(function () { if (!held[k.getAttribute('data-n')]) k.classList.remove('down'); }, Math.max(0, 150 - (performance.now() - k.since))); }
  var hands = {};  /* one entry for each finger, mouse or number key that is down */
  function begin(id, k) { end(id); hands[id] = { k: k }; play(k); }
  function end(id) { var h = hands[id]; if (!h) return; delete hands[id]; clearTimeout(h.wait); if (h.wait && !h.on) return; for (var o in hands) if (hands[o].k === h.k) return; lift(h.k); }
  document.addEventListener('pointerdown', function (e) {
    var k = e.target.closest && e.target.closest('.key, .sharp'); if (!k || e.button || e.target.closest('a')) return;
    if (e.pointerType !== 'touch') { begin('m', k); return; }
    var h = hands[e.pointerId] = { k: k, x: e.clientX, y: e.clientY, on: false }; h.wait = setTimeout(function () { if (ac && ac.state === 'running') { h.on = true; play(k); } }, 50);
  });
  document.addEventListener('pointermove', function (e) { var h = hands[e.pointerId]; if (h && h.wait && !h.on && Math.abs(e.clientX - h.x) + Math.abs(e.clientY - h.y) > 8) end(e.pointerId); });
  document.addEventListener('pointerup', function (e) { var id = e.pointerType === 'touch' ? e.pointerId : 'm', h = hands[id]; if (h && h.wait && !h.on) { clearTimeout(h.wait); h.on = true; play(h.k); } end(id); });
  document.addEventListener('pointercancel', function (e) { end(e.pointerType === 'touch' ? e.pointerId : 'm'); });
  /* iPhones let sound begin only as a finger lifts, so until it is running each key waits for the lift */
  document.addEventListener('touchend', wake, { passive: true });
  /* from a keyboard: Tab to the piano, then 1 to 7 play the white keys, several at once too. Delegated, because pages swap in place */
  document.addEventListener('keydown', function (e) {
    var p = e.target.closest && e.target.closest('.keys'); if (!p || e.target !== p || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !/^[1-7]$/.test(e.key)) return; begin('k' + e.key, p.querySelectorAll('.key')[e.key - 1]);
  });
  document.addEventListener('keyup', function (e) { end('k' + e.key); });
  addEventListener('blur', function () { Object.keys(hands).forEach(end); });
  var keys = document.querySelector('.piano'); if (keys && sees) { var near = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { near.disconnect(); [0, 1, 2, 3, 4].forEach(tape); } }, { rootMargin: '700px 0px' }); near.observe(keys); }
  page(); if (location.hash === '#print') setTimeout(cv, 700);

  /* From page to page. The next page is fetched and put in place of this one; the menu, the footer and the player stay. If anything fails, the link opens the ordinary way. */
  var set = document.getElementById('set'), base = set && set.getAttribute('data-base'), turn = 0, busy = false, late = 0, here = location.pathname;
  function print(a) { return /\/story\/#print$/.test(a.getAttribute('href') || ''); }
  function to(y) { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); }
  function keep() { clearTimeout(late); if (!busy) history.replaceState({ y: window.pageYOffset }, ''); }
  function files(d) { return [].slice.call(d.querySelectorAll('link[rel="stylesheet"], script[src]')).map(function (e) { return e.getAttribute('href') || e.getAttribute('src'); }).filter(function (u) { return u.indexOf(base) === 0; }).join(); }
  function go(url, how) {
    var n = ++turn, path = url.pathname, hash = url.hash; if (how === 'new') keep(); busy = true; clearTimeout(late);
    fetch(path, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (t) {
      if (n !== turn) return;
      var d = new DOMParser().parseFromString(t, 'text/html'), main = d.querySelector('main'); if (!main || !d.getElementById('set')) throw 0;
      /* the site was updated while this tab was open: load the page the ordinary way, so the new design comes with it */
      if (files(d) !== files(document)) throw 0;
      if (how === 'new') history.pushState({ y: 0 }, '', path);
      document.querySelector('main').replaceWith(document.adoptNode(main)); document.title = d.title; here = path;
      ['link[rel="canonical"]', 'meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:url"]'].forEach(function (q) { var a = document.querySelector(q), b = d.querySelector(q); if (a && b) a.replaceWith(document.adoptNode(b)); });
      all('.head nav a').forEach(function (a) { if (a.pathname === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
      main.setAttribute('tabindex', '-1'); main.style.outline = 'none'; main.focus({ preventScroll: true });
      to(how === 'new' ? 0 : how); busy = false;
      if (how === 'new' && hash && hash !== '#print') location.replace(hash);
      page(); document.dispatchEvent(new Event('newpage'));
      if (how === 'new' && hash === '#print') setTimeout(cv, 300);
    }).catch(function () { if (n === turn) { if (how === 'new') location.href = url.href; else location.reload(); } });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-print]')) { cv(); return; }
    var a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    /* on the page that holds the CV, its link prints right away (the address would not change, so nothing would load) */
    if (print(a) && document.querySelector('.cvsheet')) { e.preventDefault(); cv(); return; }
    if (!base || !window.fetch || !window.DOMParser || a.target || a.hasAttribute('download') || a.origin !== location.origin || a.pathname.indexOf(base) !== 0 || !/\/$/.test(a.pathname)) return;
    if (a.pathname === here && !busy) { if (!a.hash) { e.preventDefault(); to(0); } return; }
    e.preventDefault(); go(new URL(a.href), 'new');
  });
  if (!base) return;
  function own() { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; }
  own(); if (history.state && history.state.y) to(history.state.y);
  addEventListener('pagehide', function () { history.scrollRestoration = 'auto'; }); addEventListener('pageshow', own);
  addEventListener('scroll', function () { clearTimeout(late); if (!busy) late = setTimeout(keep, 150); }, { passive: true });
  addEventListener('popstate', function (e) {
    var y = e.state && e.state.y || 0; clearTimeout(late);
    if (location.pathname === here) { turn++; busy = false; if (e.state) to(y); return; }
    go(new URL(location.href), y);
  });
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
