/* stories.js: row 01 tells one story at a time. The story and the place name in the top bar
   move together, always: every 8 s, and on Next, Play or a tick. Both hold while the block is pointed at, a finger is
   on it, or it is paused. Starts paused when the visitor asks for less motion. Lawrence, 2026-12-25. */
(function () {
  var b = document.querySelector('.st'); if (!b) return;
  var all = function (s) { return [].slice.call(b.querySelectorAll(s)); };
  var tales = all('.tale'), films = all('.hvid'), ticks = all('.ticks button'), hold = b.querySelector('.hold'), cnt = b.querySelector('.cnt');
  var i = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, forced = false, touched = false;
  /* When a story changes, its letters flutter into place exactly like the place names in the top bar: same beat, same
     left to right landing (flap() in localtime.js). The passing letters sit on a layer over the real words, placed where
     each letter really is, so nothing moves or re-wraps and screen readers only ever meet the real words.
     Less motion asked for: a plain swap. */
  var calm = matchMedia('(prefers-reduced-motion: reduce)'), stop = null;
  /* passing letters are the seven closest in width to the real one, so big type never piles up on itself */
  var pen = document.createElement('canvas').getContext('2d'), near = {};
  function letters(ch, font) {
    var set = /[0-9]/.test(ch) ? '0123456789' : /[A-Z]/.test(ch) ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : /[a-z]/.test(ch) ? 'abcdefghijklmnopqrstuvwxyz' : '';
    var key = font + ch;
    if (!set || near[key]) return near[key] || '';
    pen.font = font;
    var w = function (x) { return pen.measureText(x).width; }, goal = w(ch);
    return (near[key] = set.split('').sort(function (x, y) { return Math.abs(w(x) - goal) - Math.abs(w(y) - goal); }).slice(0, 7).join(''));
  }
  function flutter(lines) {
    if (calm.matches) return;
    var cells = [], undo = [], t0 = Date.now(), timer;
    lines.forEach(function (ln) {
      var walk = document.createTreeWalker(ln.el, NodeFilter.SHOW_TEXT), nodes = [], n, at = 0, range = document.createRange();
      while ((n = walk.nextNode())) nodes.push(n);
      nodes.map(function (node) {
        var host = node.parentNode, home = host.getBoundingClientRect(), layer = document.createElement('span'), cs = getComputedStyle(host), font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        layer.className = 'fls'; layer.setAttribute('aria-hidden', 'true');
        node.data.split('').forEach(function (ch, k) {
          var here = at++;
          if (!ch.trim()) return;
          range.setStart(node, k); range.setEnd(node, k + 1);
          var r = range.getBoundingClientRect(), c = document.createElement('b'), same = ln.was && ln.was.charAt(here) === ch;
          c.textContent = ch;
          c.style.cssText = 'left:' + (r.left - home.left) + 'px;top:' + (r.top - home.top) + 'px;width:' + r.width + 'px;height:' + r.height + 'px;line-height:' + r.height + 'px';
          layer.appendChild(c);
          var set = same ? '' : letters(ch, font);
          if (set) cells.push({ el: c, ch: ch, set: set, due: (4 + Math.min(here, 14)) * 55 });
        });
        return function () {
          host.appendChild(layer); host.classList.add('flu');
          undo.push(function () { host.classList.remove('flu'); layer.remove(); });
        };
      }).forEach(function (put) { put(); });
    });
    stop = function () { clearInterval(timer); undo.forEach(function (f) { f(); }); stop = null; };
    var odd = false;
    function step() {
      /* on the clock, not on a count: a slow phone still finishes on time */
      var past = Date.now() - t0, left = 0; odd = !odd;
      cells.forEach(function (c) {
        if (c.done) return;
        c.done = past >= c.due; left++;
        c.el.textContent = c.done ? c.ch : c.set.charAt(Math.floor(Math.random() * c.set.length));
        c.el.className = (c.done ? 'in ' : '') + (odd ? 'x' : 'y');
      });
      if (!left && past > 1150) stop();
    }
    step(); timer = setInterval(step, 55);
  }
  var EVERY = 8000, places = window.RS_PLACES, last = Date.now();
  if (places) places.follow();
  function show(n) {
    if (stop) stop();
    var was = i, count = cnt.textContent;
    last = Date.now();
    i = (n + tales.length) % tales.length;
    tales.forEach(function (x, k) { x.classList.toggle('is-cur', k === i); });
    films.forEach(function (x, k) { x.classList.toggle('is-cur', k === i); });
    ticks.forEach(function (x, k) { if (k === i) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
    cnt.textContent = (i + 1) + ' of ' + tales.length;
    if (i !== was) {
      if (places) places.next();
      flutter([].map.call(tales[i].querySelectorAll('.who,.line'), function (x) { return { el: x }; }).concat({ el: cnt, was: count }));
    }
    b.dispatchEvent(new Event('storychange', { bubbles: true }));
  }
  function pause(v) { paused = v; hold.textContent = v ? 'Play' : 'Pause'; }
  pause(paused);
  hold.addEventListener('click', function () { pause(!paused); forced = !paused; if (!paused) show(i + 1); });
  ticks.forEach(function (x, k) { x.addEventListener('click', function () { pause(true); forced = false; show(k); }); });
  b.querySelector('.next').addEventListener('click', function () { pause(true); forced = false; show(i + 1); });
  b.addEventListener('focusin', function (e) { if (e.target !== hold && e.target.matches(':focus-visible')) pause(true); });
  document.addEventListener('touchstart', function (e) { touched = b.contains(e.target); }, { passive: true });
  ['touchend', 'touchcancel'].forEach(function (t) { document.addEventListener(t, function (e) { if (!e.touches.length) touched = false; }, { passive: true }); });
  addEventListener('resize', function () { if (stop) stop(); });
  var mouse = matchMedia('(hover: hover)');
  setInterval(function () {
    if (paused || document.hidden || Date.now() - last < EVERY) return;
    if (forced || !(touched || (mouse.matches && b.matches(':hover')))) show(i + 1);
  }, 100);
})();
