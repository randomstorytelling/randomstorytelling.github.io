/* The floating player. Same idea as the one on vybrancelabs.co: a small glass card that follows the reader from page to page.
   It stays out of the way until the reader presses Play the set or picks a song; from then on it follows them, until they close it. Nothing is asked of YouTube before that.
   If the browser still holds the sound back, it plays silently, says "Tap for sound", and the first tap anywhere brings the sound in from where the song should be. Pausing or closing is remembered. YouTube's rules: its window stays visible while it plays, and at 200 by 200 at least. So the cover is 200 by 200, it folds to the pill when paused, and closing pauses it.
   The set comes from set.json through the build. A track has either an id (YouTube) or a src (a file we are cleared to host). */
(function () {
  var data = document.getElementById('set'); if (!data) return;
  var T = JSON.parse(data.textContent), KEY = 'crw-music-3', S = { i: 0, t: 0, on: false, shut: true };
  try { S = Object.assign(S, JSON.parse(sessionStorage.getItem(KEY)) || {}); } catch (x) {}
  if (!(S.i >= 0 && S.i < T.length)) S.i = 0;
  var yt = null, ready = false, loading = false, au = null, playing = false, misses = 0, wait = 0, hush = false, from = 0, rest = 0, turning = false, asked = 0, no = false, quiet = 0, held = false;
  var I = { play: '<polygon points="6,3 20,12 6,21"/>', pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>', next: '<polygon points="4,4 16,12 4,20"/><rect x="17.4" y="4" width="2.6" height="16"/>' };
  function svg(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>'; }
  var box = document.createElement('section'); box.className = 'mu'; box.setAttribute('aria-label', 'Music player');
  box.innerHTML = '<div class="mu-win" hidden><div id="mu-yt"></div></div><div class="mu-pill"><span class="mu-eq" aria-hidden="true"><i></i><i></i><i></i></span><a class="mu-t" draggable="false" href="' + data.getAttribute('data-page') + '"><b></b> <span></span></a><button type="button" class="mu-p"></button><button type="button" class="mu-n" aria-label="Next track">' + svg('next') + '</button><button type="button" class="mu-x" aria-label="Close the music player">&times;</button></div>';
  document.body.appendChild(box);
  var win = box.querySelector('.mu-win'), P = box.querySelector('.mu-p');
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (x) {} }
  /* The card can be moved. Drag it by the glass (touches on the cover belong to YouTube), or use the arrow keys while it has the focus.
     S.r and S.b are its distance from the right and bottom edges. It always stays whole on the screen, and it is remembered from page to page. */
  function place() {
    if (S.r == null || box.hidden) return; var m = 8, W = document.documentElement.clientWidth, H = window.innerHeight;
    box.style.right = Math.max(m, Math.min(S.r, W - box.offsetWidth - m)) + 'px'; box.style.bottom = Math.max(m, Math.min(S.b, H - box.offsetHeight - m)) + 'px';
  }
  function spot() { var r = box.getBoundingClientRect(); return { r: document.documentElement.clientWidth - r.right, b: window.innerHeight - r.bottom }; }
  var drag = null, moved = false;
  box.addEventListener('pointerdown', function (e) { moved = false; if (e.button || !e.isPrimary) return; var p = spot(); drag = { id: e.pointerId, x: e.clientX, y: e.clientY, r: p.r, b: p.b }; box.classList.add('held'); });
  addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return; var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 7) return; moved = true; box.classList.add('drag'); try { box.setPointerCapture(e.pointerId); } catch (x) {} }
    S.r = drag.r - dx; S.b = drag.b - dy; place();
  });
  function drop(e) { if (!drag || e.pointerId !== drag.id) return; drag = null; box.classList.remove('held', 'drag'); if (moved) { var p = spot(); S.r = p.r; S.b = p.b; save(); setTimeout(function () { moved = false; }, 60); } }
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
  document.addEventListener('dragstart', function (e) { if (drag) e.preventDefault(); });
  /* letting go after a move is not a tap on whatever is under the finger */
  box.addEventListener('click', function (e) { if (moved) { moved = false; e.preventDefault(); e.stopPropagation(); } }, true);
  box.addEventListener('keydown', function (e) { var d = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key]; if (!d) return; e.preventDefault(); var p = spot(); S.r = p.r + d[0]; S.b = p.b + d[1]; place(); p = spot(); S.r = p.r; S.b = p.b; save(); });
  addEventListener('resize', place);
  function draw() {
    box.hidden = S.shut; document.documentElement.classList.toggle('has-mu', !S.shut); document.documentElement.classList.toggle('has-card', !S.shut && !win.hidden);
    box.classList.toggle('win', !win.hidden);
    box.classList.toggle('on', playing); P.innerHTML = svg(playing ? 'pause' : 'play'); P.setAttribute('aria-label', playing ? 'Pause' : 'Play the music');
    box.classList.toggle('hush', hush || no); P.setAttribute('aria-label', hush ? 'Turn the sound on' : playing ? 'Pause' : 'Play the music'); if (hush) P.innerHTML = svg('play');
    box.querySelector('.mu-t b').innerHTML = no ? 'Tap the cover' : hush ? 'Tap for sound' : T[S.i].t; box.querySelector('.mu-t span').innerHTML = hush || no ? T[S.i].t : T[S.i].a;
    [].forEach.call(document.querySelectorAll('[data-track]'), function (a) { var me = +a.getAttribute('data-track') === S.i; a.classList.toggle('now', me && (playing || S.on)); if (me && playing) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    place();
  }
  function state(p) { playing = p; if (p) { misses = 0; clearTimeout(wait); } draw(); save(); }
  function failed() { playing = false; if (++misses >= T.length) { misses = 0; S.on = false; draw(); save(); return; } step(); }
  function step() { S.i = (S.i + 1) % T.length; S.t = from = 0; start(); }
  function load() {
    if (loading) return; loading = true;
    window.onYouTubeIframeAPIReady = function () {
      yt = new YT.Player('mu-yt', { host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%', videoId: T[S.i].id, playerVars: { playsinline: 1, rel: 0, start: Math.floor(S.t) },
        events: { onReady: function () { ready = true; if (S.on && T[S.i].id) begin(); }, onError: failed,
          onStateChange: function (e) { if (e.data === 1) sounding(); else if (e.data === 2) resting(); else if (e.data === 0) step(); } } });
    };
    var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = function () { loading = false; S.on = false; win.hidden = true; state(false); }; document.head.appendChild(s);
  }
  /* turning = a song is being put on; pauses YouTube reports during that are not the reader's */
  function sounding() {
    if (held) { yt.pauseVideo(); return; }
    clearTimeout(rest); clearTimeout(quiet); quiet = 0; no = false; if (!S.on && (turning || win.hidden)) { turning = false; yt.pauseVideo(); return; }
    turning = false; S.on = true; win.hidden = false; state(true);
  }
  /* a real pause outlives the page; leaving the page does not, so wait a moment before remembering it */
  function resting() {
    if (turning || quiet) return;
    /* some phones stop the video the moment sound is asked for from outside it. That is not the reader pausing: keep the video in view, a tap on it always works */
    if (S.on && Date.now() - asked < 2500) { no = true; state(false); return; }
    state(false); clearTimeout(rest); rest = setTimeout(function () { if (!playing && !turning && S.on && !hush) { S.on = false; fold(); } }, 800); }
  function begin() {
    turning = true; clearTimeout(rest);
    yt.loadVideoById({ videoId: T[S.i].id, startSeconds: S.t });
    /* three seconds with no music means the browser is holding the sound back: go on silently */
    clearTimeout(wait); if (!hush) wait = setTimeout(function () { if (!playing && S.on) { hush = true; from = S.t; yt.mute(); yt.playVideo(); draw(); } }, 3000);
  }
  function sound() { hush = false; asked = Date.now(); S.t = from; S.on = true; yt.unMute(); yt.seekTo(from, true); yt.playVideo(); draw(); save(); }
  function start() {
    var k = T[S.i]; clearTimeout(quiet); quiet = 0; held = false; S.on = true; S.shut = false; no = false; clearTimeout(wait);
    if (k.src) { if (ready) yt.pauseVideo(); win.hidden = true; if (!au) { au = new Audio(); au.onplay = function () { state(true); }; au.onpause = function () { if (!au.ended) state(false); }; au.onended = step; au.onerror = failed; }
      au.src = data.getAttribute('data-base') + k.src; au.currentTime = S.t; au.play().catch(function () { state(false); });
    } else { if (au) au.pause(); win.hidden = false; if (ready) begin(); else load(); }
    draw(); save();
  }
  function stop() { clearTimeout(quiet); quiet = 0; held = false; S.on = false; no = false; clearTimeout(wait); if (ready) yt.pauseVideo(); if (au) au.pause(); playing = false; fold(); }
  /* once the music is paused the video folds away and only the pill stays */
  function fold() { win.hidden = true; state(false); }
  function where() { var k = T[S.i]; try { S.t = k.src ? (au ? au.currentTime : S.t) : (ready && playing ? yt.getCurrentTime() : S.t); } catch (x) {} }
  P.addEventListener('click', function () {
    if (hush) { sound(); return; }
    if (playing) { where(); stop(); return; }
    start();
  });
  box.querySelector('.mu-n').addEventListener('click', step);
  box.querySelector('.mu-x').addEventListener('click', function () { where(); stop(); win.hidden = true; S.shut = true; draw(); save(); });
  /* the first tap anywhere brings the sound in, unless it closes the player, plays her talk or picks a song */
  function first(e) { if (!hush || e.target.closest('.mu-x,.mu-p,.key,.sharp,[data-film],[data-track],[data-set]')) return; if (e.type === 'keydown' && /^(Tab|Shift|Control|Alt|Meta|Escape|Arrow.*)$/.test(e.key)) return; sound(); }
  document.addEventListener('click', first, true); document.addEventListener('keydown', first, true);
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-track],[data-set]');
    if (a) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); var n = a.getAttribute('data-track');
      if (hush) { hush = false; yt.unMute(); if (n === null || +n === S.i) { S.t = from; start(); return; } }
      if (n !== null && +n === S.i && playing) { where(); stop(); return; }
      if (n !== null && +n !== S.i) { S.i = +n; S.t = 0; } start(); return; }
    if (e.target.closest('[data-film]')) { where(); stop(); }
  });
  setInterval(function () { if (playing) { where(); save(); } }, 1000);
  addEventListener('pagehide', function () { where(); if (hush) S.t = from; save(); });
  function open() { if (S.on && !S.shut) start(); }
  document.addEventListener('newpage', draw);
  /* when someone plays the piano keys in the footer, the song waits, then comes back where it was */
  document.addEventListener('pianokey', function () {
    if (!playing || hush || turning || !ready || !T[S.i].id) return;
    if (!quiet) where(); held = true; yt.pauseVideo(); clearTimeout(quiet);
    quiet = setTimeout(function () {
      held = false; yt.playVideo();
      /* a browser that will not start it again by itself: say so, a tap on the cover works */
      quiet = setTimeout(function () { quiet = 0; if (S.on && yt.getPlayerState() !== 1) { no = true; state(false); } }, 2500);
    }, 2500);
  });
  draw(); if (document.hidden) document.addEventListener('visibilitychange', function go() { if (!document.hidden) { document.removeEventListener('visibilitychange', go); open(); } }); else open();
})();
