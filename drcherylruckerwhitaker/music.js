/* The floating player. Same idea as the one on vybrancelabs.co: a small pill that follows the reader from page to page.
   It opens in the small view and starts by itself. Browsers hold back sound until the reader touches the page, so then it plays
   silently, says "Tap for sound", and the first tap anywhere brings the sound in from where the song should be. Pausing or closing is remembered. YouTube's rules: its window stays visible while it plays, and at 200 by 200 at least. So the small view is a 200 by 200 square with the music still on, and closing pauses it.
   The set comes from set.json through the build. A track has either an id (YouTube) or a src (a file we are cleared to host). */
(function () {
  var data = document.getElementById('set'); if (!data) return;
  var T = JSON.parse(data.textContent), KEY = 'crw-music-2', S = { i: 0, t: 0, on: !matchMedia('(prefers-reduced-motion: reduce)').matches, shut: false, min: true };
  try { S = Object.assign(S, JSON.parse(sessionStorage.getItem(KEY)) || {}); } catch (x) {}
  if (!(S.i >= 0 && S.i < T.length)) S.i = 0;
  var yt = null, ready = false, loading = false, au = null, playing = false, misses = 0, wait = 0, hush = false, from = 0;
  var I = { play: '<polygon points="6,3 20,12 6,21"/>', pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>', next: '<polygon points="4,4 16,12 4,20"/><rect x="17.4" y="4" width="2.6" height="16"/>', small: '<rect x="4" y="17" width="16" height="3"/>', big: '<path d="M4 4h16v16H4zM7 9v8h10V9z" fill-rule="evenodd"/>' };
  function svg(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>'; }
  var box = document.createElement('section'); box.className = 'mu'; box.setAttribute('aria-label', 'Music player');
  box.innerHTML = '<div class="mu-deck"><div class="mu-rec" aria-hidden="true"><i></i></div><div class="mu-win" hidden><div id="mu-yt"></div></div></div><div class="mu-pill"><span class="mu-eq" aria-hidden="true"><i></i><i></i><i></i></span><a class="mu-t" href="' + data.getAttribute('data-page') + '"><b></b> <span></span></a><button type="button" class="mu-p"></button><button type="button" class="mu-n" aria-label="Next track">' + svg('next') + '</button><button type="button" class="mu-m" hidden></button><button type="button" class="mu-x" aria-label="Close the music player">&times;</button></div>';
  document.body.appendChild(box);
  var win = box.querySelector('.mu-win'), P = box.querySelector('.mu-p'), M = box.querySelector('.mu-m'), L = box.querySelector('.mu-rec i');
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (x) {} }
  function draw() {
    box.hidden = S.shut; document.documentElement.classList.toggle('has-mu', !S.shut);
    /* small view: the video square is the sleeve, and a record slides out beside it, never over it. Its label is the song's thumbnail. */
    var art = S.min && !win.hidden && T[S.i].id ? 'url(https://i.ytimg.com/vi/' + T[S.i].id + '/mqdefault.jpg)' : ''; if (L.style.backgroundImage.indexOf(T[S.i].id) < 0 || !art) L.style.backgroundImage = art;
    box.classList.toggle('out', !!art); box.classList.toggle('min', S.min); M.hidden = win.hidden; M.innerHTML = svg(S.min ? 'big' : 'small'); M.setAttribute('aria-label', S.min ? 'Make the video bigger' : 'Make the video small');
    box.classList.toggle('on', playing); P.innerHTML = svg(playing ? 'pause' : 'play'); P.setAttribute('aria-label', playing ? 'Pause' : 'Play the music');
    box.classList.toggle('hush', hush); P.setAttribute('aria-label', hush ? 'Turn the sound on' : playing ? 'Pause' : 'Play the music'); if (hush) P.innerHTML = svg('play');
    box.querySelector('.mu-t b').innerHTML = hush ? 'Tap for sound' : T[S.i].t; box.querySelector('.mu-t span').innerHTML = hush ? T[S.i].t : T[S.i].a;
    [].forEach.call(document.querySelectorAll('[data-track]'), function (a) { var me = +a.getAttribute('data-track') === S.i; a.classList.toggle('now', me && (playing || S.on)); if (me && playing) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  function state(p) { playing = p; if (p) { misses = 0; clearTimeout(wait); } draw(); save(); }
  function failed() { playing = false; if (++misses >= T.length) { misses = 0; S.on = false; draw(); save(); return; } step(); }
  function step() { S.i = (S.i + 1) % T.length; S.t = from = 0; start(); }
  function load() {
    if (loading) return; loading = true;
    window.onYouTubeIframeAPIReady = function () {
      yt = new YT.Player('mu-yt', { host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%', videoId: T[S.i].id, playerVars: { playsinline: 1, rel: 0, start: Math.floor(S.t) },
        events: { onReady: function () { ready = true; if (S.on && T[S.i].id) begin(); }, onError: failed,
          onStateChange: function (e) { if (e.data === 1) state(true); else if (e.data === 2) { state(false); setTimeout(function () { if (!playing && S.on && !hush) { S.on = false; save(); } }, 800); } /* a real pause outlives the page; leaving the page does not */ else if (e.data === 0) step(); } } });
    };
    var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = function () { loading = false; S.on = false; win.hidden = true; state(false); }; document.head.appendChild(s);
  }
  function begin() {
    yt.loadVideoById({ videoId: T[S.i].id, startSeconds: S.t });
    /* three seconds with no music means the browser is holding the sound back: go on silently */
    clearTimeout(wait); if (!hush) wait = setTimeout(function () { if (!playing && S.on) { hush = true; from = S.t; yt.mute(); yt.playVideo(); draw(); } }, 3000);
  }
  function sound() { hush = false; S.t = from; S.on = true; yt.unMute(); yt.seekTo(from, true); yt.playVideo(); draw(); save(); }
  function start() {
    var k = T[S.i]; S.on = true; S.shut = false; clearTimeout(wait);
    if (k.src) { if (ready) yt.pauseVideo(); win.hidden = true; if (!au) { au = new Audio(); au.onplay = function () { state(true); }; au.onpause = function () { if (!au.ended) state(false); }; au.onended = step; au.onerror = failed; }
      au.src = data.getAttribute('data-base') + k.src; au.currentTime = S.t; au.play().catch(function () { state(false); });
    } else { if (au) au.pause(); win.hidden = false; if (ready) begin(); else load(); }
    draw(); save();
  }
  function stop() { S.on = false; clearTimeout(wait); if (ready) yt.pauseVideo(); if (au) au.pause(); state(false); }
  function where() { var k = T[S.i]; try { S.t = k.src ? (au ? au.currentTime : S.t) : (ready && playing ? yt.getCurrentTime() : S.t); } catch (x) {} }
  P.addEventListener('click', function () {
    if (hush) { sound(); return; }
    if (playing) { where(); stop(); return; }
    start();
  });
  box.querySelector('.mu-n').addEventListener('click', step);
  M.addEventListener('click', function () { S.min = !S.min; draw(); save(); });
  box.querySelector('.mu-x').addEventListener('click', function () { where(); stop(); win.hidden = true; S.shut = true; draw(); save(); });
  /* the first tap anywhere brings the sound in, unless it closes the player, plays her talk or picks a song */
  function first(e) { if (!hush || e.target.closest('.mu-x,.mu-p,[data-film],[data-track],[data-set]')) return; if (e.type === 'keydown' && /^(Tab|Shift|Control|Alt|Meta|Escape|Arrow.*)$/.test(e.key)) return; sound(); }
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
  draw(); if (document.hidden) document.addEventListener('visibilitychange', function go() { if (!document.hidden) { document.removeEventListener('visibilitychange', go); open(); } }); else open();
})();
