/* pulse.js: play counter and feedback box for the experiments.
   Sends: which experiment, "play" or "stop", seconds played, the id of the last control touched, and any note the player chooses to write.
   Never sends or stores: cookies, local storage, names, IP addresses, device ids, or anything typed or loaded into the game.
   Use: <script src="/brand/pulse.js" data-exp="dj" defer></script>, and put data-pulse-feedback on any button that should open the note box.
   Backend and readout: ~/.claude/tools/pulse/ */
(function () {
  var tag = document.currentScript; if (!tag || !tag.dataset.exp) return;
  var exp = tag.dataset.exp;
  var api = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "http://localhost:8787" : "https://rst-pulse.vybrance.workers.dev";
  var playing = false, step = "", secs = 0, mark = 0;
  function beacon(path, body) {
    try {
      var d = JSON.stringify(body);
      if (navigator.sendBeacon) navigator.sendBeacon(api + path, new Blob([d], { type: "text/plain" }));
      else fetch(api + path, { method: "POST", body: d, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  /* one sitting = first touch until the page is hidden; coming back and touching again is a new sitting */
  function touch(e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (t && t.closest("#pulse-note,[data-pulse-feedback]")) return; /* writing a note is not playing */
    var el = t ? t.closest("[data-step],[id]") : null;
    if (el) step = el.dataset.step || el.id || step;
    if (!playing) { playing = true; secs = 0; mark = Date.now(); beacon("/e", { exp: exp, ev: "play" }); }
  }
  function stop() {
    if (!playing) return;
    playing = false; secs += (Date.now() - mark) / 1000;
    beacon("/e", { exp: exp, ev: "stop", t: Math.round(secs), step: step });
  }
  addEventListener("pointerdown", touch, true);
  addEventListener("keydown", touch, true);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") stop(); });
  addEventListener("pagehide", stop);

  var box;
  function note() {
    if (!box) {
      box = document.createElement("dialog"); box.id = "pulse-note";
      /* wear the game's own colours and type so the box belongs to whichever experiment opened it */
      var cs = getComputedStyle(document.body), bg = cs.backgroundColor, ink = cs.color;
      if (!bg || bg === "transparent" || /^rgba\(.*,\s*0\)$/.test(bg)) { bg = "#fff"; ink = "#000"; }
      var fld = "font:inherit;font-size:16px;padding:10px;border:1px solid " + ink + ";border-radius:0;width:100%;box-sizing:border-box;background:transparent;color:" + ink + ";text-transform:none;letter-spacing:normal";
      var btn = "font:inherit;font-size:16px;padding:10px 16px;border:1px solid " + ink + ";border-radius:0;cursor:pointer;width:auto;min-height:0;box-shadow:none;clip-path:none;margin:0;";
      box.style.cssText = "max-width:420px;width:calc(100% - 32px);height:fit-content;min-height:0;max-height:calc(100% - 32px);inset:0;margin:auto;padding:20px;border:1px solid " + ink + ";border-radius:0;background:" + bg + ";color:" + ink + ";font-size:16px;line-height:1.4;overflow:auto";
      box.innerHTML = '<form method="dialog" style="display:grid;gap:12px;margin:0">' +
        '<label for="pulse-msg" style="font-weight:700">What did you think?</label>' +
        '<textarea id="pulse-msg" rows="5" maxlength="2000" required style="' + fld + '"></textarea>' +
        '<label for="pulse-who" style="font-size:14px">Your name or email, only if you want a reply</label>' +
        '<input id="pulse-who" maxlength="120" autocomplete="off" style="' + fld + '">' +
        '<p id="pulse-say" aria-live="polite" style="margin:0;font-size:14px;min-height:1.4em"></p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end">' +
        '<button type="button" id="pulse-x" style="' + btn + 'background:transparent;color:' + ink + '">Close</button>' +
        '<button type="submit" id="pulse-go" style="' + btn + 'font-weight:700;background:' + ink + ';color:' + bg + '">Send</button></div></form>';
      document.body.appendChild(box);
      var msg = box.querySelector("#pulse-msg"), who = box.querySelector("#pulse-who"), say = box.querySelector("#pulse-say"), go = box.querySelector("#pulse-go");
      box.querySelector("#pulse-x").onclick = function () { box.close(); };
      box.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault(); if (!msg.value.trim()) return;
        go.disabled = true; say.textContent = "Sending…";
        fetch(api + "/f", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ exp: exp, msg: msg.value, contact: who.value }) })
          .then(function (r) { if (!r.ok) throw 0; msg.value = ""; who.value = ""; say.textContent = "Sent. Thank you."; setTimeout(function () { box.close(); say.textContent = ""; }, 1400); })
          .catch(function () { say.textContent = "That did not send. Your note is still here. Try again."; })
          .then(function () { go.disabled = false; });
      });
      /* keys typed here must not play the game underneath */
      ["keydown", "keyup", "keypress"].forEach(function (k) { box.addEventListener(k, function (e) { e.stopPropagation(); }); });
    }
    box.showModal(); box.querySelector("#pulse-msg").focus();
  }
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-pulse-feedback]"); if (b) { e.preventDefault(); note(); } });
  window.pulse = { feedback: note };
})();
