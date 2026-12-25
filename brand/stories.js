/* stories.js: row 01 tells one story at a time. Moves on every 5 s; holds while the block is pointed at, touched,
   out of sight or paused. Starts paused when the visitor asks for less motion. */
(function () {
  var b = document.querySelector('.st'); if (!b) return;
  var all = function (s) { return [].slice.call(b.querySelectorAll(s)); };
  var tales = all('.tale'), films = all('.hvid'), ticks = all('.ticks button'), hold = b.querySelector('.hold'), cnt = b.querySelector('.cnt');
  var i = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, seen = true, forced = false, touched = false;
  function show(n) {
    i = (n + tales.length) % tales.length;
    tales.forEach(function (x, k) { x.classList.toggle('is-cur', k === i); });
    films.forEach(function (x, k) { x.classList.toggle('is-cur', k === i); });
    ticks.forEach(function (x, k) { if (k === i) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
    cnt.textContent = (i + 1) + ' of ' + tales.length;
    b.dispatchEvent(new Event('storychange', { bubbles: true }));
  }
  function pause(v) { paused = v; hold.textContent = v ? 'Play' : 'Pause'; }
  pause(paused);
  hold.addEventListener('click', function () { pause(!paused); forced = !paused; if (!paused) show(i + 1); });
  ticks.forEach(function (x, k) { x.addEventListener('click', function () { pause(true); forced = false; show(k); }); });
  b.querySelector('.next').addEventListener('click', function () { pause(true); forced = false; show(i + 1); });
  b.addEventListener('focusin', function (e) { if (e.target !== hold && e.target.matches(':focus-visible')) pause(true); });
  document.addEventListener('touchstart', function (e) { touched = b.contains(e.target); }, { passive: true });
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; }).observe(b);
  setInterval(function () { if (!paused && seen && !document.hidden && (forced || !(touched || b.matches(':hover')))) show(i + 1); }, 5000);
})();
