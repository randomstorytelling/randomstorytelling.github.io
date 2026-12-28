// app.js — Swish orchestrator: camera, recording, analysis, review, progress, drills.
import * as pose from "./pose.js?v=12";
import { LM } from "./pose.js?v=12";
import { analyzeShot } from "./analyze.js?v=12";
import * as store from "./store.js?v=12";
import { drillsByStage, getDrill } from "./drills.js?v=12";
import { coachLine, speak, primeVoice } from "./ai.js?v=12";
import { PERSONAS, getPersona, coachCue, PRINCIPLES, LINEAGE } from "./coaches.js?v=12";
import { PLANS, TRIAL_DAYS, entitlement, keyLooksValid, formatKey, buyHref, SALES_EMAIL, BOOK_A_CALL,
         redeem as redeemKey, refresh as refreshLicense, claim, PLAYER_PLAN, playerPlanOn,
         MANAGE_URL, planName, hasPlan, playerAccess, countShot, askCover } from "./billing.js?v=12";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const state = {
  facing: "environment",
  stream: null,
  recorder: null,
  chunks: [],
  recording: false,
  recTimer: null,
  liveRAF: null,
  settings: store.getSettings(),
  frames: null,
  report: null,
  reviewURL: null,
  activeDrill: null,
  poseWarm: false,
  reviewRAF: null,
};

/* ----------------- elements ----------------- */
const el = {
  views: $$(".view"),
  tabs: $$(".tab"),
  camFeed: $("#camFeed"),
  overlay: $("#overlay"),
  camPlaceholder: $("#camPlaceholder"),
  enableCamBtn: $("#enableCamBtn"),
  shootControls: $("#shootControls"),
  recordBtn: $("#recordBtn"),
  flipCamBtn: $("#flipCamBtn"),
  uploadBtn: $("#uploadBtn"),
  fileInput: $("#fileInput"),
  liveHud: $("#liveHud"),
  liveStatus: $("#liveStatus"),
  liveDot: $("#liveDot"),
  recHud: $("#recHud"),
  recTimer: $("#recTimer"),
  poseStatus: $("#poseStatus"),
  frameGuide: $("#frameGuide"),
  zoomBtn: $("#zoomBtn"),
  analyzingBar: $("#analyzingBar"),
  analyzingFill: $("#analyzingFill"),
  analyzingText: $("#analyzingText"),
  // analysis
  analysisEmpty: $("#analysisEmpty"),
  analysisContent: $("#analysisContent"),
  ringFg: $("#ringFg"),
  scoreVal: $("#scoreVal"),
  scoreGrade: $("#scoreGrade"),
  scoreSummary: $("#scoreSummary"),
  reviewVideo: $("#reviewVideo"),
  reviewOverlay: $("#reviewOverlay"),
  phaseChips: $("#phaseChips"),
  playBtn: $("#playBtn"),
  scrubber: $("#scrubber"),
  slowBtn: $("#slowBtn"),
  coachText: $("#coachText"),
  metricsList: $("#metricsList"),
  saveSessionBtn: $("#saveSessionBtn"),
  // progress
  statRow: $("#statRow"),
  oneFix: $("#oneFix"),
  verdict: $("#verdict"),
  trendChart: $("#trendChart"),
  historyList: $("#historyList"),
  progressSub: $("#progressSub"),
  // drills
  drillList: $("#drillList"),
  // settings
  settingsBtn: $("#settingsBtn"),
  settingsSheet: $("#settingsSheet"),
  closeSettings: $("#closeSettings"),
  setHand: $("#setHand"),
  setAngle: $("#setAngle"),
  setVoice: $("#setVoice"),
  setLiveSkel: $("#setLiveSkel"),
  setModel: $("#setModel"),
  setCoach: $("#setCoach"),
  setSeat: $("#setSeat"),
  coachBlurb: $("#coachBlurb"),
  toast: $("#toast"),
  drillChip: $("#drillChip"),
  drillName: $("#drillName"),
  setCode: $("#setCode"),
  setCodeField: $("#setCodeField"),
  // seats + roster (v2)
  whoChip: $("#whoChip"),
  stage: $(".camera-stage"),
  guideSheet: $("#guideSheet"),
  autoBtn: $("#autoBtn"),
  dropShotBtn: $("#dropShotBtn"),
  guideAgain: $("#guideAgain"),
  nextShot: $("#nextShot"),
  nextShotText: $("#nextShotText"),
  whoName: $("#whoName"),
  tabRoster: $("#tabRoster"),
  rosterSub: $("#rosterSub"),
  rosterList: $("#rosterList"),
  trainerCodeVal: $("#trainerCodeVal"),
  copyCodeBtn: $("#copyCodeBtn"),
  addPlayerBtn: $("#addPlayerBtn"),
  importWeekBtn: $("#importWeekBtn"),
  onboardSheet: $("#onboardSheet"),
  onboardStep2: $("#onboardStep2"),
  onboardName: $("#onboardName"),
  onboardNameLbl: $("#onboardNameLbl"),
  onboardCode: $("#onboardCode"),
  onboardCodeField: $("#onboardCodeField"),
  onboardDone: $("#onboardDone"),
  handoffSheet: $("#handoffSheet"),
  handoffTitle: $("#handoffTitle"),
  handoffSub: $("#handoffSub"),
  handoffText: $("#handoffText"),
  handoffCopy: $("#handoffCopy"),
  handoffShare: $("#handoffShare"),
  handoffGo: $("#handoffGo"),
  planRow: $("#planRow"),
  planNote: $("#planNote"),
  freeLeft: $("#freeLeft"),
  planVal: $("#planVal"),
  planSheet: $("#planSheet"),
  planTitle: $("#planTitle"),
  planSub: $("#planSub"),
  planList: $("#planList"),
  licenseInput: $("#licenseInput"),
  licenseApply: $("#licenseApply"),
  planClose: $("#planClose"),
};

/* ----------------- nav ----------------- */
function switchView(name) {
  el.views.forEach(v => v.hidden = v.dataset.view !== name);
  el.tabs.forEach(t => t.classList.toggle("active", t.dataset.view === name));
  if (name === "shoot") {
    if (state.stream && !state.recording) { el.liveHud.hidden = state.analyzing; startLiveTracking(); }
    else if (state.cameraWasOn) relightCamera();      // it was on when the app was left from another tab
  } else {
    if (state.recording) { state.dropClip = true; stopRecord(); toast("Recording stopped because you left the Shoot tab."); }
    stopLiveTracking();
  }
  if (name !== "analysis") el.reviewVideo.pause();
  if (name === "progress") renderProgress();
  if (name === "roster") renderRoster();
  if (name === "drills") renderDrills();
  if (name === "analysis" && state.report) drawReviewAt(el.reviewVideo.currentTime || 0);
}
el.tabs.forEach(t => t.addEventListener("click", () => { stopAuto(); switchView(t.dataset.view); }));
$$("[data-goto]").forEach(b => b.addEventListener("click", () => { stopAuto(); switchView(b.dataset.goto); }));

/* ----------------- toast ----------------- */
let toastT;
function toast(msg, ms = 2600) {
  el.toast.textContent = msg; el.toast.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => el.toast.hidden = true, ms);
}

/* ----------------- camera ----------------- */
async function enableCamera() {
  if (outOfShots()) return;
  el.enableCamBtn.disabled = true;
  el.enableCamBtn.textContent = "Starting…";
  const ok = await startStream();
  el.enableCamBtn.disabled = false;
  el.enableCamBtn.textContent = "Turn on camera";
  if (!ok) return;
  el.camPlaceholder.hidden = true;
  document.querySelector(".camera-stage")?.classList.add("live");
  el.shootControls.hidden = false;
  el.frameGuide.hidden = false;
  el.liveHud.hidden = false;
  setLiveStatus("searching", "loading coach…");
  await warmPose();
  startLiveTracking();
}

/* ----------------- hands free -----------------
   The phone leans on a wall at floor level, screen out, front camera on, and the
   player stands about ten feet away. Nobody can tap from there, so Swish talks
   the player into place, records by itself, says the score, and gets ready again. */
const SESSION = 10;
const SAY = {
  find: "Step into the picture.",
  back: "Step back until I can see your feet.",
  head: "Step back so I can see your head.",
  room: "One more step back, so your hands fit when you shoot.",
  turn: "Turn sideways, shooting arm toward the phone.",
  set:  "Got you. Shoot when you're ready.",
  still: "Still watching. Shoot when you're ready.",
  lost: "I lost you. Step back into the picture.",
  load: "Getting ready. The first time takes a little while.",
  wait: "Still getting ready.",
  signal: "The signal is weak, so I am still getting ready.",
  pause: "I will stop here. Tap Hands free on the phone to go again.",
};
const auto = { on: false, shots: 0, empty: 0, step: "", since: 0, saidAt: 0, timer: 0, greet: "set", seenAt: 0, jump: 0 };

function openGuide() { el.guideSheet.hidden = false; }
el.enableCamBtn.addEventListener("click", () => {
  if (state.settings.guideSeen) { primeVoice(); startHandsFree(); } else openGuide();
});
el.guideAgain.addEventListener("click", openGuide);
el.guideSheet.addEventListener("click", (e) => { if (e.target === el.guideSheet) el.guideSheet.hidden = true; });
function closeGuide() {
  el.guideSheet.hidden = true; el.guideAgain.hidden = false;
  state.settings = store.setSettings({ guideSeen: true });
}
$("#guideStart").addEventListener("click", () => { primeVoice(); closeGuide(); startHandsFree(); });
$("#guideOther").addEventListener("click", () => { closeGuide(); stopAuto(); state.facing = "environment"; enableCamera(); });

async function startHandsFree() {
  if (outOfShots()) return;
  state.facing = "user";
  clearTimeout(auto.jump);
  Object.assign(auto, { on: true, shots: 0, empty: 0, step: "", since: 0, saidAt: 0, said: "", greet: "set" });
  el.stage.classList.add("auto");
  if (!state.poseWarm) sayLoading();
  clearInterval(auto.loading);           // on a clock of its own: nothing draws while the coach downloads
  auto.loading = setInterval(() => {
    if (!auto.on || state.poseWarm) { clearInterval(auto.loading); return; }
    if (performance.now() - auto.saidAt > 12000) { auto.saidAt = performance.now(); speak(state.poseError ? SAY.signal : SAY.wait); }
  }, 1000);
  await enableCamera();
  if (!state.stream) stopAuto();
}
// nobody can see a small "loading" line from ten feet, so the wait is spoken too
function sayLoading() {
  auto.saidAt = performance.now(); auto.said = "load"; speak(SAY.load);
}
function pauseAuto() {
  stopAuto(); speak(SAY.pause); toast("Hands free is paused. Tap Hands free to go again.", 5000);
}
el.autoBtn.addEventListener("click", () => {
  if (state.analyzing) { toast("Still reading your last shot. One second."); return; }
  if (state.recording) { state.dropClip = true; stopRecord(); }
  primeVoice(); startHandsFree();
});
function stopAuto() {
  clearInterval(auto.timer);
  clearTimeout(auto.jump);
  el.nextShot.hidden = true;
  if (!auto.on) return;
  auto.on = false;
  el.stage.classList.remove("auto");
  if (state.recording) { state.dropClip = true; stopRecord(); }
}
// Each frame: where is the player, and what should they hear next?
function coach(step) {
  const now = performance.now();
  if (step !== auto.step) { auto.step = step; auto.since = now; }
  const held = now - auto.since;
  setLiveStatus(step === "set" ? "ok" : step === "find" ? "searching" : "warn", SAY[step].replace(/\.$/, ""));
  // steady for a beat before speaking, and never repeat faster than a person can move
  if (step !== "set" && held > 900 && (now - auto.saidAt > 6000 || auto.said !== step) && now - auto.saidAt > 2600) {
    auto.saidAt = now; auto.said = step; speak(SAY[step]);
  }
  if (step === "find" && held > 60000) { pauseAuto(); return; }        // a minute with nobody there
  if (step === "set" && held > 1200 && !state.recording && !state.analyzing && !state.clipDue) {
    auto.said = "set"; auto.saidAt = now;
    if (auto.greet) speak(SAY[auto.greet]);
    auto.greet = ""; auto.seenAt = now;
    toggleRecord();
    if (state.recording) el.poseStatus.textContent = "Shoot when you're ready";
  }
}
// After a score: a few seconds to hear it, then straight back for the next one.
function queueNextShot() {
  auto.shots++; auto.empty = 0; auto.step = ""; auto.greet = "set";
  if (auto.shots >= SESSION) {
    stopAuto();
    // only if they are still standing there looking at the score
    auto.jump = setTimeout(() => {
      if ($('[data-view="analysis"]').hidden || document.hidden) return;
      switchView("progress"); speak("That's ten. " + $("h3", el.verdict).textContent + ".");
    }, 6000);
    return;
  }
  if (!mayShoot().allowed) {
    stopAuto();
    auto.jump = setTimeout(() => { if (!$('[data-view="analysis"]').hidden && !document.hidden) { speak("That was your last free shot."); openPlan(true); } }, 6000);
    return;
  }
  let left = 8;
  const show = () => { el.nextShotText.textContent = `Shot ${auto.shots} of ${SESSION} done. Next one in ${left}`; };
  show(); el.nextShot.hidden = false;
  clearInterval(auto.timer);
  auto.timer = setInterval(() => {
    if (--left > 0) { show(); return; }
    clearInterval(auto.timer); el.nextShot.hidden = true; switchView("shoot");
  }, 1000);
}
el.nextShot.addEventListener("click", stopAuto);

// a propped phone must not fall asleep between shots
async function keepAwake() {
  try { state.wake = await navigator.wakeLock?.request("screen"); } catch {}
}

// Find the back ultrawide lens by label (iOS: "Back Ultra Wide Camera"; some
// Androids expose "ultra"/"wide" in the label). Labels only exist after a grant.
async function findUltraWide() {
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const cams = devs.filter(d => d.kind === "videoinput");
    return cams.find(d => /ultra.?wide|0\.5x|wide angle/i.test(d.label) && !/front|user/i.test(d.label)) || null;
  } catch { return null; }
}

// Try the `zoom` capability (iOS 17+ / Chrome): a min below 1 means the
// virtual camera can step out to 0.5x without switching devices.
async function applyZoom(track, wantWide) {
  try {
    const caps = track.getCapabilities?.() || {};
    const z = caps.zoom;
    if (!z || typeof z.min !== "number") return false;
    if (z.min >= 1 && wantWide) return false;
    await track.applyConstraints({ advanced: [{ zoom: wantWide ? z.min : Math.max(1, z.min) }] });
    return true;
  } catch (e) { console.warn("[cam] zoom constraint failed", e); return false; }
}

if (state.wide === undefined) { state.wide = true; state.wideAvail = false; }   // prefer 0.5x on the back lens

async function startStream() {
  stopStream();
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
  const tryGet = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });
  let stream = null;
  try {
    stream = await tryGet({ facingMode: { ideal: state.facing }, ...base });
  } catch (e) {
    console.warn(e);
    try { stream = await tryGet({ facingMode: { ideal: state.facing } }); }   // no size hints at all
    catch (e2) {
      console.warn(e2);
      toast("Swish cannot see your camera. Allow it in your browser settings, or use a video you already have.");
      return false;
    }
  }

  // Back camera + wide preferred: swap to the ultrawide device if the phone has one,
  // else ask the current track to zoom out to its minimum (0.5x on recent iPhones).
  state.wideAvail = false;
  if (state.facing === "environment") {
    const uw = await findUltraWide();
    if (uw) {
      state.wideAvail = true;
      if (state.wide) {
        try {
          const s2 = await tryGet({ deviceId: { exact: uw.deviceId }, ...base });
          stream.getTracks().forEach(t => t.stop());
          stream = s2;
        } catch (e) { console.warn("[cam] ultrawide device open failed, keeping main lens", e); }
      }
    } else {
      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() || {};
      if (caps.zoom && typeof caps.zoom.min === "number" && caps.zoom.min < 1) {
        state.wideAvail = true;
        await applyZoom(track, state.wide);
      }
    }
  }
  if (el.zoomBtn) {
    el.zoomBtn.hidden = !state.wideAvail;
    el.zoomBtn.classList.toggle("on", state.wide && state.wideAvail);
    el.zoomBtn.textContent = state.wide ? "0.5×" : "1×";
  }

  state.stream = stream;
  stream.getVideoTracks()[0]?.addEventListener("ended", () => cameraLost(stream));   // only when something else ends it, not our own stop
  keepAwake();
  el.stage.classList.toggle("mirror", state.facing === "user");   // a screen you face should act like a mirror
  el.camFeed.srcObject = state.stream;
  el.camFeed.muted = true; el.camFeed.playsInline = true;
  try { await el.camFeed.play(); } catch {}
  return true;
}
el.zoomBtn?.addEventListener("click", async () => {
  if (state.recording || !state.stream) return;
  state.wide = !state.wide;
  await startStream();
  toast(state.wide ? "0.5× wide, fits more of you" : "1× lens", 1600);
});
function stopStream() {
  try { state.wake?.release(); } catch {}
  state.wake = null;
  if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
}
el.flipCamBtn.addEventListener("click", async () => {
  if (state.recording) return;
  state.facing = state.facing === "environment" ? "user" : "environment";
  await startStream();
});

// The first load is about 10 MB. On a bad signal it can stall without failing, so
// give up waiting after 45 seconds and say so, instead of a bar that never moves.
function loadCoach() {
  let timer;
  return Promise.race([
    pose.initPose({ runningMode: "VIDEO", model: state.settings.model }),
    new Promise((_, no) => { timer = setTimeout(() => no(new Error("slow")), 45000); }),
  ]).finally(() => clearTimeout(timer));
}

async function warmPose() {
  if (state.poseWarm) return true;
  clearTimeout(state.warmRetry);
  state.poseError = false;
  try {
    el.poseStatus.textContent = "loading coach…";
    await loadCoach();
    state.poseWarm = true;
    el.poseStatus.textContent = "ready";
    return true;
  } catch (e) {
    console.warn("pose warm failed", e);
    state.poseError = true;
    setLiveStatus("warn", "Weak signal, so the coach can't load yet. Trying again…");
    if (state.stream) state.warmRetry = setTimeout(warmPose, 6000);
    return false;
  }
}

// Start the one-time setup early, while the player reads the guide, so the first
// shot does not wait on it. Quiet: if it fails here, filming tries again and says so.
function warmEarly() {
  if (state.poseWarm) return;
  loadCoach().then(() => { state.poseWarm = true; }).catch(() => {});
}

/* ----------------- live tracking + framing assistant ----------------- */
function setLiveStatus(cls, txt) {
  el.liveStatus.textContent = txt;
  el.liveHud.className = "live-hud " + cls;
}
function startLiveTracking() {
  if (state.liveRAF || !state.stream || state.analyzing) return;
  const loop = () => {
    state.liveRAF = requestAnimationFrame(loop);
    const now = performance.now();
    const gap = state.recording ? 66 : 40;             // ~15fps while recording (encoder first), ~25fps framing
    if (now - (state._lastDet || 0) < gap) return;
    state._lastDet = now;
    if (!state.stream || el.camFeed.readyState < 2) return;
    let lm = null, world = null;
    if (state.poseWarm && !pose.ready()) { state.poseWarm = false; warmPose(); }   // lost its reader: build a new one, or it would look for them forever
    if (state.poseWarm) { try { const r = pose.detectVideo(el.camFeed, now); lm = r?.landmarks?.[0] || null; world = r?.worldLandmarks?.[0] || null; } catch {} }
    if (state.recording && !state.settings.liveSkel) clearCanvas(el.overlay);
    else drawSkeleton(el.overlay, el.camFeed, lm, "contain", state.liveHand);
    if (!state.recording) updateFraming(lm, world);
    else {
      if (lm) { auto.seenAt = now; feedShotDetector(lm); }
      else if (auto.on && !state.shotCaught && now - auto.seenAt > 2500) {      // walked off: say so, start over
        state.dropClip = true; stopRecord();
        auto.step = ""; auto.greet = "set"; auto.said = "find"; auto.saidAt = now; speak(SAY.lost);
      }
    }
  };
  state.liveRAF = requestAnimationFrame(loop);
}

// Real-time shot detector: watches a wrist go from loaded (below the shoulder)
// up past the head (release), then come back down → registers the shot and
// stops recording after a short follow-through tail.
//
// It watches BOTH wrists and latches onto whichever completes that move first.
// It used to read state.liveHand, which is only ever assigned by updateFraming,
// which only runs while NOT recording. So a left-handed player whose framing
// had not resolved before they pressed record was watched on the wrong wrist,
// no shot was ever caught, and the recording ran to its 30s cap every time.
// Handedness for SCORING is resolved separately and properly in analyze.js, so
// nothing here needs to know it.
function feedShotDetector(lm) {
  if (state.shotCaught || !state.shotDet) return;
  const sd = state.shotDet;
  const okv = (p) => p && (p.visibility == null || p.visibility >= 0.5);
  const nose = lm[0];
  const now = performance.now();

  // Candidate sides, or just the one already latched.
  const sides = sd.side ? [sd.side] : ["right", "left"];
  if (!sd.low) sd.low = { left: false, right: false };

  for (const side of sides) {
    const w = lm[side === "left" ? 15 : 16];
    const sh = lm[side === "left" ? 11 : 12];
    if (!okv(w) || !okv(sh)) continue;

    if (w.y > sh.y + 0.04) sd.low[side] = true;            // wrist loaded below the shoulder
    const headY = okv(nose) ? nose.y : sh.y - 0.12;

    if (sd.phase === "watch") {
      if (sd.low[side] && w.y < headY) {                   // came up over the head = release
        sd.side = side;                                    // latch: this is the shooting arm
        sd.phase = "up"; sd.peakT = now; sd.peakY = w.y;
        el.poseStatus.textContent = "shot captured";
      }
    } else if (sd.phase === "up" && sd.side === side) {
      if (w.y < sd.peakY) sd.peakY = w.y;
      if (w.y > sh.y || now - sd.peakT > 900) {            // hand back down, or a beat after the peak
        state.shotCaught = true;
        const offset = (sd.peakT - state.recordStartT) / 1000;
        state.take.win = { from: Math.max(0, offset - 1.7), to: offset + 1.1 };  // just the shot
        setTimeout(() => { if (state.recording) stopRecord(); }, 350);            // tail for follow-through
      }
    }
  }
}
function stopLiveTracking() {
  if (state.liveRAF) cancelAnimationFrame(state.liveRAF);
  state.liveRAF = null;
  clearCanvas(el.overlay);
}
function visOK(lm, i) { const p = lm[i]; return p && (p.visibility == null || p.visibility >= 0.35); }
function updateFraming(lm, world) {
  if (!state.poseWarm) {
    if (!state.poseError) setLiveStatus("searching", "Getting ready…");
    return;
  }
  if (auto.on && !lm) { coach("find"); return; }
  if (!lm) { setLiveStatus("searching", "Looking for you. Step into the picture, in good light"); return; }
  const head = visOK(lm, 0);
  const hips = visOK(lm, 23) || visOK(lm, 24);
  const feet = visOK(lm, 27) || visOK(lm, 28) || visOK(lm, 29) || visOK(lm, 30) || visOK(lm, 31) || visOK(lm, 32);
  const arm = (visOK(lm, 13) && visOK(lm, 15)) || (visOK(lm, 14) && visOK(lm, 16));
  const lw = lm[15], rw = lm[16];
  if (lw && rw && (lw.visibility ?? 1) > .3 && (rw.visibility ?? 1) > .3)
    state.liveHand = (rw.y < lw.y) ? "right" : "left";
  if (auto.on) {
    const L = world?.[11], R = world?.[12];
    const across = L && R ? Math.abs(R.x - L.x) / (Math.hypot(R.x - L.x, R.z - L.z) || 1) : 0;   // 1 = facing us, 0 = side-on
    coach(!head ? "head" : !(hips && feet) ? "back" : lm[0].y < 0.2 ? "room" : across > 0.72 ? "turn" : "set");
    return;
  }
  const hand = state.liveHand ? ` · ${state.liveHand}-handed` : "";
  if (head && hips && feet) setLiveStatus("ok", `Whole body in frame${hand} · record when ready`);
  else if ((arm || hips) && !feet) setLiveStatus("warn", "Back up so I can see your feet");
  else if (!head) setLiveStatus("warn", "Step back so I can see your head");
  else setLiveStatus("warn", "Get your whole body in the frame");
}

/* ----------------- record ----------------- */
// iOS says isTypeSupported("video/mp4;codecs=avc1") is true and then throws in the
// constructor on some builds, so we try each candidate IN the constructor and keep
// the first that actually builds. Last resort: no mimeType at all (browser default).
function buildRecorder(stream) {
  if (!("MediaRecorder" in window)) return null;
  const cands = ["video/mp4", "video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  let lastErr = null;
  for (const m of cands) {
    try { if (!MediaRecorder.isTypeSupported(m)) continue; } catch { continue; }
    try { return new MediaRecorder(stream, { mimeType: m, videoBitsPerSecond: 6_000_000 }); } catch (e) { lastErr = e; }
    try { return new MediaRecorder(stream, { mimeType: m }); } catch (e) { lastErr = e; }
  }
  try { return new MediaRecorder(stream); } catch (e) { lastErr = e; }
  throw lastErr || new Error("MediaRecorder unavailable");
}
el.recordBtn.addEventListener("click", () => { if (auto.on) { stopAuto(); toast("Hands free is off. Tap Hands free to go again.", 3600); } else toggleRecord(); });

async function toggleRecord() {
  if (!state.stream) { toast("Turn on the camera first."); return; }
  if (state.recording) { stopRecord(); return; }
  if (state.analyzing || state.clipDue) { toast("Still reading your last shot. One second."); return; }
  if (outOfShots()) { stopAuto(); return; }
  if (!state.poseWarm) { toast("The coach is still loading. Give it a second."); return; }
  primeVoice();

  if (el.camFeed.readyState < 2 || !state.stream.getVideoTracks().some(t => t.readyState === "live")) {
    toast("The camera is still starting. Give it a second and tap again."); return;
  }
  try {
    // Each recording keeps its own pieces, so a clip that comes back late can never be
    // mixed up with the next one.
    const take = state.take = { chunks: [], drop: false, done: false, rec: null, win: null };
    state.recorder = take.rec = buildRecorder(state.stream);
    if (!state.recorder) { toast("This browser can't record. Use the upload button with a video instead."); return; }
    state.recorder.ondataavailable = (e) => { if (e.data && e.data.size) take.chunks.push(e.data); };
    state.recorder.onstop = () => onRecordStop(take);
    state.recorder.onerror = (e) => {
      console.error("[rec] error", e?.error || e);
      toast("Recording hit an error: " + (e?.error?.name || "unknown") + ". Try again or use upload.", 4200);
      stopRecord();
    };
    state.recorder.start();
    console.log("[rec] started", state.recorder.mimeType);
  } catch (e) {
    console.error("[rec] start failed", e);
    toast(`Couldn't start recording (${e?.name || "error"}). Try the upload button instead.`, 4200);
    return;
  }

  state.recording = true;
  state.shotCaught = false;
  state.shotDet = { phase: "watch", side: null, low: { left: false, right: false }, peakT: 0, peakY: 1 };
  el.recordBtn.classList.add("recording");
  el.liveHud.hidden = true;            // recHud takes over while recording
  el.recHud.hidden = false;
  el.poseStatus.textContent = "watching for your shot…";
  startLiveTracking();                 // ensure the skeleton keeps drawing (idempotent)
  const t0 = performance.now();
  state.recordStartT = t0;
  el.recTimer.textContent = "0.0s";
  state.recTimer = setInterval(() => {
    const s = (performance.now() - t0) / 1000;
    el.recTimer.textContent = s.toFixed(1) + "s";
    if (s >= 30) {                      // hard safety cap if no shot is ever detected
      if (!state.shotCaught && auto.on) {     // nobody shot: wait again, but not forever
        state.dropClip = true; auto.step = ""; auto.greet = "still";
        if (++auto.empty >= 4) pauseAuto();
      }
      else if (!state.shotCaught) toast("I didn't see a shot. Make sure I can see all of you, then try again.", 3800);
      stopRecord();
    }
  }, 100);
}

function recordingOff() {
  state.recording = false;
  clearInterval(state.recTimer);
  el.recordBtn.classList.remove("recording");
  el.recHud.hidden = true;
}
function stopRecord() {
  if (!state.recording) return;
  recordingOff();
  // Some browsers now and then never hand the clip back. Do not leave a player waiting.
  // Nothing new is filmed until this one is back or given up on.
  const take = state.take;
  take.drop = !!state.dropClip; state.dropClip = false;
  state.clipDue = true;
  take.timer = setTimeout(() => { console.warn("[rec] the clip never came back"); onRecordStop(take); }, 6000);
  try { take.rec.stop(); } catch {}
}

async function onRecordStop(take) {
  if (take.done) return;               // given up on already: a very late clip is not a shot
  take.done = true; clearTimeout(take.timer);
  if (state.take === take) { if (state.recording) recordingOff(); state.clipDue = false; }
  if (take.drop) { if (state.stream && !$('[data-view="shoot"]').hidden) backToShootLive(); return; }
  if (!take.chunks.length) { missedOne(); toast("That clip came back empty. Try again."); el.liveHud.hidden = false; startLiveTracking(); return; }
  const blob = new Blob(take.chunks, { type: take.rec.mimeType || "video/mp4" });
  loadClipForReview(blob, take.win);
}

// hands free: say so out loud and go again
function missedOne() {
  if (auto.on) { auto.step = ""; auto.greet = ""; speak("I missed that one. Go again."); }
}

/* ----------------- upload ----------------- */
// the same picker from the home screen, so a player who says no to the camera is not stuck
$("#uploadHome").addEventListener("click", () => el.uploadBtn.click());
el.uploadBtn.addEventListener("click", () => {
  stopAuto();
  if (state.recording) return;
  if (state.analyzing || (state.clipDue && !state.take.drop)) { toast("Still reading your last shot. One second."); return; }   // a thrown-away clip is nothing to wait for
  if (outOfShots()) return;
  primeVoice(); el.fileInput.click();
});
el.fileInput.addEventListener("change", () => {
  const f = el.fileInput.files?.[0];
  if (f) loadClipForReview(f);
  el.fileInput.value = "";
});

/* ----------------- analysis pipeline ----------------- */
// win: the part of the clip with the shot in it. Only a recording has one; an upload is read whole.
async function loadClipForReview(blobOrFile, win = null) {
  if (state.analyzing) return;
  state.analyzing = true;
  clearAnalysis();                     // the old numbers must never sit beside the new clip
  stopLiveTracking();                  // free the landmarker for the clip analysis
  el.liveHud.hidden = true;
  state.reviewWindow = win;
  if (state.reviewURL) { URL.revokeObjectURL(state.reviewURL); state.reviewURL = null; }
  state.reviewURL = URL.createObjectURL(blobOrFile);
  el.reviewVideo.muted = true; el.reviewVideo.playsInline = true;
  el.reviewVideo.src = state.reviewURL;

  await new Promise((res, rej) => {
    el.reviewVideo.onloadedmetadata = () => res();
    el.reviewVideo.onerror = () => rej(new Error("decode"));
    setTimeout(res, 4000);
  }).catch(() => {});

  if (!(await pose.wakeVideo(el.reviewVideo)) && el.reviewVideo.videoWidth) {
    showAnalyzing(true, "Tap here to read your shot");     // Low Power Mode: the phone wants a tap first
    await new Promise(res => {
      el.analyzingBar.onclick = async () => { if (await pose.wakeVideo(el.reviewVideo)) { el.analyzingBar.onclick = null; res(); } };
      if (auto.on) { speak("Tap the phone so I can read your shot."); setTimeout(res, 20000); }   // nobody near the phone: do not wait forever
    });
    el.analyzingBar.onclick = null;
  }
  showAnalyzing(true, state.poseWarm ? "Reading your shot…" : "Getting the coach ready, first time only…");
  try {
    await loadCoach();
    state.poseWarm = true;
    el.analyzingText.textContent = "Reading your shot…";
    // Every picture read is a heartbeat. 20 seconds without one means the read is stuck.
    let beat = performance.now(), watch;
    const frames = await Promise.race([
      pose.analyzeClip(el.reviewVideo, {
        fps: 30, from: win?.from ?? 0, to: win?.to ?? null,
        onProgress: (p) => setAnalyzeProgress(p), onBeat: () => { beat = performance.now(); },
      }),
      new Promise((_, no) => { watch = setInterval(() => { if (performance.now() - beat > 20000) { pose.dispose(); no(new Error("stuck")); } }, 1000); }),
    ]).finally(() => clearInterval(watch));
    el.reviewVideo.currentTime = 0;
    const report = analyzeShot(frames, { view: state.settings.angle, hand: state.settings.hand, ...lastShot() });
    state.frames = frames;
    state.report = report;
    showAnalyzing(false);

    state.analyzing = false;
    if (!report.ok) {
      clearAnalysis(); toast(report.reason, 4600);
      missedOne();
      backToShootLive(); return;
    }
    // only persist a clip with a solid read, so the trend isn't polluted by junk
    state.currentSessionId = null;
    if (report.metrics.length >= 3 && report.frameCount >= 12) {
      const rec = store.saveSession(report, { drill: state.activeDrill?.id || null });
      state.currentSessionId = rec?.id || null;
      if (rec) countThisShot();
      if (!rec) toast(store.lastStorageError() || "Could not save that rep.", 4200);
      else if (store.lastStorageError()) toast(store.lastStorageError(), 4200);
    }
    renderAnalysis(report);
    // if they went to look at something else meanwhile, leave them there
    if (!$('[data-view="shoot"]').hidden || !$('[data-view="analysis"]').hidden) switchView("analysis");
    else toast(`Your shot is ready: ${report.overall}. It is in Analysis.`, 4200);
    const line = coachLine(report);
    speak(line);
    if (auto.on) queueNextShot();
    // Was: enhanceCoach(...).then(txt => scoreSummary.textContent = txt). With no
    // BYO key set (and no UI to set one) ai.js returns report.summary, which
    // carries **markdown bold** that textContent prints literally. It also
    // clobbered the hand/angle/dialed line. The coach card already shows this
    // text properly through mdBold, so there was nothing to gain.
  } catch (e) {
    console.error(e);
    showAnalyzing(false);
    state.analyzing = false;
    clearAnalysis();
    missedOne();
    toast(e?.message === "stuck" ? "That one got stuck. Shoot it again." : e?.message === "interrupted" ? "Swish was closed while reading that shot. Film it again."
      : e?.message === "slow" ? "The coach is slow to download on this signal. Give it a minute and try again."
      : !navigator.onLine ? "The coach needs a connection the first time. Get online and try again."
      : "Something went wrong reading that clip. Try a shorter clip in good light.", 4600);
    backToShootLive();
  }
}

// return to a live, retryable Shoot screen after a failed/rejected analysis
function backToShootLive() {
  if (!state.stream || $('[data-view="shoot"]').hidden) return;
  el.liveHud.hidden = false;
  startLiveTracking();
}

// no clip on screen: back to "No shot analyzed yet"
function clearAnalysis() {
  state.report = null; state.frames = null; state.currentSessionId = null;
  el.analysisEmpty.hidden = false; el.analysisContent.hidden = true;
}

function showAnalyzing(on, text) {
  el.analyzingBar.hidden = !on;
  if (on) { el.analyzingText.textContent = text || "Analyzing…"; el.analyzingFill.style.width = "0%"; }
}
function setAnalyzeProgress(p) { el.analyzingFill.style.width = Math.round(p * 100) + "%"; }

/* ----------------- render analysis ----------------- */
function statusColor() { return "var(--text)"; }      // the ring fills up; it does not need a color
const UNIT = { "°": "°", "%": "%", "×": "×", "t": " torso", "sw": " SW" };

function renderAnalysis(report) {
  el.analysisEmpty.hidden = true;
  el.analysisContent.hidden = false;

  // score ring
  const C = 2 * Math.PI * 52;
  el.ringFg.style.strokeDasharray = C;
  el.ringFg.style.strokeDashoffset = C * (1 - report.overall / 100);
  el.ringFg.style.stroke = statusColor(report.overall);
  el.scoreVal.textContent = report.overall;
  el.scoreGrade.textContent = report.grade;
  const dialed = report.metrics.filter(m => m.status === "good").length;
  const viewLabel = report.view === "45" ? "45°" : `${report.view}-on`;
  el.scoreSummary.textContent = `${report.hand} hand · ${viewLabel} · ${dialed} of ${report.metrics.length} parts look good`;

  // coach card — persona voice + an attributed cue from a world-class coach
  const persona = getPersona(state.settings.coach);
  const avatar = el.coachText.parentElement.querySelector(".coach-avatar");
  if (avatar) avatar.textContent = persona.name.replace(/^The\s+/, "").charAt(0);
  const top = report.topFixes[0];
  const ec = top ? coachCue(top.key, persona.id, top.dir) : null;
  el.oneFix.innerHTML = top
    ? `<span>Fix this one thing</span><b>${escapeHTML(top.label)}</b><p>${escapeHTML(top.cue)}</p>`
    : `<span>Nothing to fix</span><b>Do it again</b><p>Same shot, ten more times.</p>`;
  // a wave can sit just above a real shot, so ask instead of guessing
  if (report.unsure && state.currentSessionId) {
    const b = document.createElement("button");
    b.className = "not-shot"; b.textContent = "Not a shot? Take it out";
    b.addEventListener("click", () => { el.dropShotBtn.click(); });
    el.oneFix.appendChild(b);
  }
  let html = `<span class="coach-byline">${persona.name} · ${persona.role}</span>`;
  if (!report.legsSeen) html += `<span class="legs-note">I could only see your upper body, so I scored that. Step back next time to add your legs.</span>`;
  if (report.view === "side") html += `<span class="legs-note">Filmed from the side. From the front I can also read your elbow, balance and feet. Each angle keeps its own progress.</span>`;
  html += mdBold(report.summary);
  if (ec) html += `<span class="metric-attrib"><b>${ec.from}:</b> “${ec.cue}”</span>`;
  el.coachText.innerHTML = html;

  // phase chips
  const phases = [
    ["Knees bent", report.phaseTimes.dip], ["Ready", report.phaseTimes.set],
    ["Release", report.phaseTimes.release], ["Finish", report.phaseTimes.follow],
  ];
  el.phaseChips.innerHTML = "";
  phases.forEach(([name, t]) => {
    const c = document.createElement("button");
    c.className = "phase-chip"; c.textContent = name; c.dataset.t = t ?? 0;
    c.addEventListener("click", () => { el.reviewVideo.pause(); seekReview(t ?? 0); });
    el.phaseChips.appendChild(c);
  });

  // metrics
  el.metricsList.innerHTML = "";
  report.metrics.forEach(m => el.metricsList.appendChild(metricEl(m)));

  // save button reflects whether this shot is actually in history
  el.dropShotBtn.hidden = !state.currentSessionId;
  if (state.currentSessionId) { el.saveSessionBtn.textContent = "Saved to history"; el.saveSessionBtn.disabled = true; }
  else { el.saveSessionBtn.textContent = "Save to history"; el.saveSessionBtn.disabled = false; }

  // first skeleton frame (start of the focused shot window)
  seekReview(reviewBounds().from);
}

// Numbers only where a player can use them: "0.35 torso" helps nobody.
function metricEl(m) {
  const wrap = document.createElement("div");
  wrap.className = "metric";
  const unit = UNIT[m.unit] ?? m.unit;
  const plain = m.unit === "t" || m.unit === "sw";
  const idealTxt = plain ? "" : `good is ${m.ideal[0]} to ${m.ideal[1]}${unit}`;
  const conf = m.lowConf ? ` <span class="muted tiny">· reads better from a ${m.bestView} angle</span>` : "";
  const ec = m.status !== "good" ? coachCue(m.key, state.settings.coach, m.dir) : null;
  const attrib = ec ? `<div class="metric-attrib"><b>${ec.from}:</b> “${ec.cue}”</div>` : "";
  wrap.innerHTML = `
    <div class="metric-top">
      <span class="metric-name">${m.label}${conf}</span>
      <span class="metric-val">${plain ? "" : (m.unit === "×" ? m.value : Math.round(m.value)) + unit} <span class="pill ${m.status}">${m.status === "good" ? "good" : m.status === "warn" ? "close" : "fix"}</span></span>
    </div>
    <div class="metric-bar"><div class="metric-bar-fill bar-${m.status}" style="width:${m.score}%"></div></div>
    <div class="metric-cue">${mdBold(m.cue)} ${idealTxt ? `<span class="muted">(${idealTxt})</span>` : ""}</div>
    ${attrib}`;
  return wrap;
}
function mdBold(s) { return (s || "").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<b>$1</b>"); }

/* ----------------- review scrubbing + skeleton ----------------- */
function nearestFrame(t) {
  if (!state.frames) return null;
  let best = null, bd = Infinity;
  for (const f of state.frames) { const d = Math.abs(f.t - t); if (d < bd) { bd = d; best = f; } }
  return best;
}
function reviewBounds() {
  const dur = el.reviewVideo.duration || 1;
  const w = state.reviewWindow;
  let from = w ? Math.max(0, w.from) : 0;
  let to = w ? Math.min(dur, w.to) : dur;
  if (!(to > from)) { from = 0; to = dur; }
  return { from, to };
}
function seekReview(t) {
  if (!isFinite(t)) t = 0;
  // a video already sitting on that frame never says it moved, so draw it now
  if (Math.abs(el.reviewVideo.currentTime - t) < 1e-3) drawReviewAt(t);
  el.reviewVideo.currentTime = t;
}
function drawReviewAt(t) {
  const f = nearestFrame(t);
  drawSkeleton(el.reviewOverlay, el.reviewVideo, f?.lm || null, "contain", state.report?.hand);
  // active phase chip
  const pt = state.report?.phaseTimes;
  if (pt) {
    const names = [["Dip", pt.dip], ["Set point", pt.set], ["Release", pt.release], ["Follow-through", pt.follow]];
    let active = 0, bd = Infinity;
    names.forEach(([, tt], i) => { const d = Math.abs((tt ?? 0) - t); if (d < bd) { bd = d; active = i; } });
    $$(".phase-chip", el.phaseChips).forEach((c, i) => c.classList.toggle("active", i === active));
  }
  // scrubber position (mapped to the focused shot window if one is set)
  const { from, to } = reviewBounds();
  el.scrubber.value = Math.round(((t - from) / ((to - from) || 1)) * 1000);
}
el.reviewVideo.addEventListener("seeked", () => drawReviewAt(el.reviewVideo.currentTime));
el.reviewVideo.addEventListener("timeupdate", () => { if (!el.reviewVideo.paused) drawReviewAt(el.reviewVideo.currentTime); });
el.scrubber.addEventListener("input", () => {
  el.reviewVideo.pause();
  const { from, to } = reviewBounds();
  seekReview(from + (el.scrubber.value / 1000) * (to - from));
});
function setPlayIcon(playing) {
  el.playBtn.dataset.playing = playing ? "1" : "";
  el.playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
}
el.playBtn.addEventListener("click", () => {
  if (!el.reviewVideo.paused) { el.reviewVideo.pause(); return; }
  const { from, to } = reviewBounds(), t = el.reviewVideo.currentTime;
  if (t < from - 0.05 || t >= to - 0.05) el.reviewVideo.currentTime = from;
  el.reviewVideo.play().catch(() => {});
});
// the button follows the video, whoever started or stopped it
el.reviewVideo.addEventListener("play", () => { setPlayIcon(true); driveReview(); });
el.reviewVideo.addEventListener("pause", () => setPlayIcon(false));
el.reviewVideo.addEventListener("ended", () => setPlayIcon(false));
function driveReview() {
  const loop = () => {
    if (el.reviewVideo.paused) return;
    if (state.reviewWindow && el.reviewVideo.currentTime >= reviewBounds().to) el.reviewVideo.pause();   // just the shot
    drawReviewAt(el.reviewVideo.currentTime);
    state.reviewRAF = requestAnimationFrame(loop);
  };
  state.reviewRAF = requestAnimationFrame(loop);
}
let slow = false;
el.slowBtn.addEventListener("click", () => {
  slow = !slow;
  el.reviewVideo.defaultPlaybackRate = el.reviewVideo.playbackRate = slow ? 0.25 : 1;   // default too, or the next clip resets it
  el.slowBtn.classList.toggle("on", slow);
  el.slowBtn.textContent = slow ? "0.25x" : "1x";
});

el.saveSessionBtn.addEventListener("click", () => {
  if (!state.report?.ok || state.currentSessionId) return;
  const rec = store.saveSession(state.report, { drill: state.activeDrill?.id || null });
  if (!rec) { toast(store.lastStorageError() || "Could not save that rep.", 4200); return; }
  state.currentSessionId = rec.id;
  el.dropShotBtn.hidden = false;
  el.saveSessionBtn.textContent = "Saved to history";
  el.saveSessionBtn.disabled = true;
});

el.dropShotBtn.addEventListener("click", () => {
  if (!state.currentSessionId || !store.deleteSession(state.currentSessionId)) return;
  state.currentSessionId = null;
  $(".not-shot", el.oneFix)?.remove();
  el.dropShotBtn.hidden = true;
  el.saveSessionBtn.textContent = "Save to history"; el.saveSessionBtn.disabled = false;
  toast("Taken out of your progress. Tap Save to history to put it back.", 4200);
});

/* ----------------- skeleton drawing ----------------- */
const CONN = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
  [15, 19], [16, 20], // hands
];
function fitCanvas(canvas) {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { cw: canvas.width, ch: canvas.height };
}
function clearCanvas(canvas) { const c = canvas.getContext("2d"); c && c.clearRect(0, 0, canvas.width, canvas.height); }
function contentRect(video, cw, ch, fit) {
  const vw = video.videoWidth || cw, vh = video.videoHeight || ch;
  const ar = vw / vh, car = cw / ch;
  let dw, dh;
  if (fit === "cover") { if (ar > car) { dh = ch; dw = ch * ar; } else { dw = cw; dh = cw / ar; } }
  else { if (ar > car) { dw = cw; dh = cw / ar; } else { dh = ch; dw = ch * ar; } }
  return { dw, dh, ox: (cw - dw) / 2, oy: (ch - dh) / 2 };
}
function drawSkeleton(canvas, video, lm, fit, hand) {
  const ctx = canvas.getContext("2d");
  const { cw, ch } = fitCanvas(canvas);
  ctx.clearRect(0, 0, cw, ch);
  if (!lm) return;
  const { dw, dh, ox, oy } = contentRect(video, cw, ch, fit);
  const P = (i) => { const p = lm[i]; const v = p && (p.v != null ? p.v : p.visibility); return (p && (v == null || v >= 0.4)) ? { x: ox + p.x * dw, y: oy + p.y * dh } : null; };
  const shoot = hand === "left"
    ? new Set([11, 13, 15, 19]) : new Set([12, 14, 16, 20]);

  ctx.lineWidth = Math.max(2, cw / 160);
  ctx.lineCap = "round";
  for (const [a, b] of CONN) {
    const pa = P(a), pb = P(b); if (!pa || !pb) continue;
    const hot = shoot.has(a) && shoot.has(b);
    ctx.strokeStyle = hot ? "#000000" : "rgba(255,255,255,.75)";
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
  }
  for (let i = 0; i < lm.length; i++) {
    const p = P(i); if (!p) continue;
    if (![0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].includes(i)) continue;
    ctx.fillStyle = shoot.has(i) ? "#000000" : "#ffffff";
    ctx.beginPath(); ctx.arc(p.x, p.y, ctx.lineWidth * 1.3, 0, 7); ctx.fill();
  }
}

/* ----------------- progress ----------------- */
function renderProgress() {
  const s = store.stats();
  const who = seatIsTrainer() ? (store.activePlayer()?.name || "Me") : null;
  const lead = who ? `${who} · ` : "";
  el.progressSub.textContent = s.count
    ? `${lead}${s.count} shot${s.count > 1 ? "s" : ""} logged · keep stacking reps.`
    : `${lead}Film the first shot to start tracking.`;
  mountSendWeek();
  renderVerdict();
  const consistency = s.scored > 1 ? Math.max(0, 100 - s.std * 4) : null;
  const stats = [
    ["Best", s.best || "—"],
    ["Average", s.avg || "—"],
    ["Shots", s.count || 0],
    ["Consistency", consistency == null ? "—" : consistency],
  ];
  el.statRow.innerHTML = stats.map(([l, n]) =>
    `<div class="stat"><div class="num">${n}</div><div class="lbl">${l}</div></div>`).join("");

  // same rule as the answer above it: one camera angle per line
  const v = store.improvement(), mine = store.getSessions().filter(r => (r.ruler || 0) === v.ruler && (!v.view || r.view === v.view)).slice(-20);
  $("h3", el.trendChart.parentElement).textContent = !mine.length ? "Your score"
    : `Your score, last ${mine.length}${v.mixed && v.view ? " " + viewName(v.view) : ""} shot${mine.length > 1 ? "s" : ""}`;
  drawTrend(el.trendChart, mine.map(r => r.overall));

  const sessions = store.getSessions().slice().reverse();
  el.historyList.innerHTML = sessions.length ? "" : `<p class="muted" style="padding:0 4px">No shots yet.</p>`;
  sessions.forEach(rec => {
    const item = document.createElement("div");
    item.className = "history-item";
    item.innerHTML = `
      <div class="history-score">${Number(rec.overall) || 0}</div>
      <div class="history-meta">
        <div class="h-date">${fmtDate(rec.ts)} · ${escapeHTML(rec.grade || "")}</div>
        <div class="h-note">${rec.topFix ? "Work on: " + escapeHTML(rec.topFix) : "Clean stroke"}${rec.drill ? " · " + (getDrill(rec.drill)?.name || "") : ""}</div>
      </div>
      <button class="history-x" aria-label="Remove the shot from ${fmtDate(rec.ts)}">Remove</button>`;
    // two taps, so a thumb scrolling past cannot lose a shot
    const x = item.querySelector(".history-x");
    x.addEventListener("click", () => {
      if (x.dataset.sure) {
        if (store.deleteSession(rec.id)) { if (state.currentSessionId === rec.id) { state.currentSessionId = null; $(".not-shot", el.oneFix)?.remove(); if (state.report) { el.dropShotBtn.hidden = true; el.saveSessionBtn.textContent = "Save to history"; el.saveSessionBtn.disabled = false; } } renderProgress(); toast("Shot removed."); }
        return;
      }
      x.dataset.sure = "1"; x.textContent = "Tap again";
      setTimeout(() => { delete x.dataset.sure; x.textContent = "Remove"; }, 3000);
    });
    el.historyList.appendChild(item);
  });
}
const VERDICT = {
  better: ["Your shot is getting better", "up"],
  steady: ["Your shot is holding steady", ""],
  worse:  ["Your shot has slipped a little", "down"],
};
// What the shot before this one said, so one phone spot stays one angle and one fix stays
// the fix. `not` skips the shot being read again.
function lastShot(not) {
  const s = store.getSessions().filter(x => x.id !== not).at(-1);
  return { lastView: s?.view, lastFix: s?.topFix };
}
const olderNote = (v) => v.older ? `<p>Swish now measures more closely, so your line starts fresh. Your ${v.older} older shot${v.older === 1 ? " is" : "s are"} still in the list below.</p>` : "";
const viewName = (v) => v === "45" ? "angled" : v === "side" ? "side" : "front";
function renderVerdict() {
  const v = store.improvement();
  if (!v.ready) {
    const left = v.need - v.have;
    el.verdict.className = "verdict";
    const side = v.mixed && v.view ? ` ${viewName(v.view)}` : "";
    el.verdict.innerHTML = `<h3>${v.have ? `${left} more${side} shot${left === 1 ? "" : "s"} to go` : "Film 10 shots to find out"}</h3>
      <p>${v.mixed ? `You have ${v.total} shots, from different camera angles. Ten from one angle tells you if your shot is getting better, so keep the phone in the same spot.` : "At 10 shots, this tells you if your shot is getting better."}</p>
      ${olderNote(v)}<div class="verdict-bar"><i style="width:${v.have / v.need * 100}%"></i></div>`;
    return;
  }
  const [title, cls] = VERDICT[v.verdict], d = v.now - v.then;
  const from = v.view ? ` ${viewName(v.view)}` : "";
  el.verdict.className = "verdict " + cls;
  el.verdict.innerHTML = `<div class="verdict-top"><h3>${title}</h3><b>${d > 0 ? "+" : ""}${d}</b></div>
    <p>Your last ${v.n}${from} shots average <b>${v.now}</b>. The ${v.n} before averaged <b>${v.then}</b>.</p>
    ${v.up ? `<p class="verdict-row"><span>Most improved</span><b>${escapeHTML(v.up.label)}, ${v.up.then} to ${v.up.now}</b></p>` : ""}
    ${v.next ? `<p class="verdict-row"><span>Work on next</span><b>${escapeHTML(v.next.label)}, at ${v.next.now}</b></p>` : ""}`;
}
function drawTrend(canvas, scores) {
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.clearRect(0, 0, w, h);
  if (!scores || scores.length < 2) {
    const msg = scores?.length === 1 ? "One more shot and your line starts here." : "Two more shots and your line starts here.";
    const font = (px) => `${px * dpr}px Elza,-apple-system,sans-serif`;
    ctx.fillStyle = "#6E6E6E"; ctx.font = font(13);
    // a small phone is narrower than this line, so shrink it to fit
    const fit = (w - 20 * dpr) / ctx.measureText(msg).width;
    if (fit < 1) ctx.font = font(13 * fit);
    ctx.fillText(msg, 10 * dpr, h / 2);
    return;
  }
  const pad = 14 * dpr;
  const min = Math.min(...scores) - 5, max = Math.max(...scores) + 5;
  const xs = (i) => pad + (i / (scores.length - 1)) * (w - 2 * pad);
  const ys = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad);
  // area
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(0,0,0,.22)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.beginPath(); ctx.moveTo(xs(0), ys(scores[0]));
  scores.forEach((v, i) => ctx.lineTo(xs(i), ys(v)));
  ctx.lineTo(xs(scores.length - 1), h - pad); ctx.lineTo(xs(0), h - pad); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  // line
  ctx.beginPath(); ctx.moveTo(xs(0), ys(scores[0]));
  scores.forEach((v, i) => ctx.lineTo(xs(i), ys(v)));
  ctx.strokeStyle = "#000000"; ctx.lineWidth = 2.5 * dpr; ctx.lineJoin = "round"; ctx.stroke();
  // dots
  scores.forEach((v, i) => { ctx.beginPath(); ctx.arc(xs(i), ys(v), 3 * dpr, 0, 7); ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = "#000000"; ctx.lineWidth = 1.5 * dpr; ctx.fill(); ctx.stroke(); });
}

/* ----------------- drills ----------------- */
// A picked drill tags every rep until it is taken off, so it has to be visible.
function setDrill(d) {
  state.activeDrill = d;
  el.drillChip.hidden = !d;
  if (d) el.drillName.textContent = d.name;
}
el.drillChip.addEventListener("click", () => { setDrill(null); toast("Drill off. Reps are just reps."); });
function renderDrills() {
  if (el.drillList.dataset.built) return;
  el.drillList.dataset.built = "1";
  el.drillList.innerHTML = "";

  // "trained on the greats" knowledge card
  const brain = document.createElement("div");
  brain.className = "brain-card";
  brain.innerHTML = `
    <h3>What the greats agree on</h3>
    <ul>${PRINCIPLES.slice(0, 5).map(p => `<li>${p}</li>`).join("")}</ul>
    <div class="brain-credits">${LINEAGE}</div>`;
  el.drillList.appendChild(brain);

  drillsByStage().forEach(stage => {
    const head = document.createElement("div");
    head.className = "section-head";
    head.innerHTML = `<h3>Stage ${stage.n} · ${stage.title}</h3>`;
    el.drillList.appendChild(head);
    const sub = document.createElement("p");
    sub.className = "muted tiny"; sub.style.padding = "0 0 6px"; sub.textContent = stage.blurb;
    el.drillList.appendChild(sub);
    stage.drills.forEach((d, i) => {
      const card = document.createElement("div");
      card.className = "drill-card";
      card.innerHTML = `
        <div class="drill-index">${String(i + 1).padStart(2, "0")}</div>
        <div class="drill-info">
          <h3>${d.name}</h3>
          <p>${d.purpose}</p>
          <div class="drill-meta">
            <span class="drill-tag lvl">${d.level}</span>
            <span class="drill-tag">${d.reps}</span>
          </div>
          ${d.video ? `<a class="drill-watch" href="${d.video}" target="_blank" rel="noopener" title="${d.videoTitle || ""}">Watch the demo</a>` : ""}
        </div>`;
      card.addEventListener("click", (e) => {
        if (e.target.closest(".drill-watch")) return;   // watching the demo is not picking the drill
        setDrill(d);
        toast(`Drill set: ${d.name}. Look for: ${d.watch}`, 4200);
        switchView("shoot");
      });
      el.drillList.appendChild(card);
    });
  });
}

/* ----------------- settings ----------------- */
function populateCoachSelect() {
  if (el.setCoach.options.length) return;
  el.setCoach.innerHTML = PERSONAS.map(p => `<option value="${p.id}">${p.name}, ${p.role}</option>`).join("");
}
function syncSettingsUI() {
  const s = state.settings;
  populateCoachSelect();
  el.planVal.textContent = planLabel();
  el.setSeat.value = s.seat || "trainer";
  el.planRow.hidden = s.seat === "player" && !playerPlanOn() && !hasPlan(s);   // no player price to show until there is one
  el.setCodeField.hidden = s.seat !== "player";
  el.setCode.value = s.joinedCode || "";
  el.setCoach.value = s.coach;
  el.coachBlurb.textContent = getPersona(s.coach).style;
  el.setHand.value = s.hand; el.setAngle.value = s.angle;
  el.setVoice.checked = s.voice; el.setLiveSkel.checked = s.liveSkel; el.setModel.value = s.model;
}
el.settingsBtn.addEventListener("click", () => { syncSettingsUI(); el.settingsSheet.hidden = false; });
el.closeSettings.addEventListener("click", () => el.settingsSheet.hidden = true);
el.settingsSheet.addEventListener("click", (e) => { if (e.target === el.settingsSheet) el.settingsSheet.hidden = true; });

function bindSetting(elm, key, isCheck) {
  elm.addEventListener("change", () => {
    const val = isCheck ? elm.checked : elm.value;
    state.settings = store.setSettings({ [key]: val });
    if (key === "model") { state.poseWarm = false; toast("New model quality applies on your next shot."); }
    // hand/angle feed the engine directly — re-run analysis on the current shot
    if ((key === "hand" || key === "angle") && state.frames && state.report) {
      const report = analyzeShot(state.frames, { view: state.settings.angle, hand: state.settings.hand, ...lastShot(state.currentSessionId) });
      if (!report.ok) { toast(report.reason, 4200); return; }
      state.report = report;
      if (state.currentSessionId) store.updateSession(state.currentSessionId, report);
      renderAnalysis(report);
      toast(`Read again: ${report.hand} hand, ${report.view === "45" ? "45° angle" : report.view + "-on"}.`);
    }
  });
}
bindSetting(el.setHand, "hand");
bindSetting(el.setAngle, "angle");
bindSetting(el.setVoice, "voice", true);
bindSetting(el.setLiveSkel, "liveSkel", true);
bindSetting(el.setModel, "model");
bindSetting(el.setCoach, "coach");
el.setSeat.addEventListener("change", () => {
  state.settings = store.setSettings({ seat: el.setSeat.value });
  if (el.setSeat.value === "trainer") store.trainerCode();
  applySeat(); syncSettingsUI();
  syncFreeLeft(); checkCover();
  toast(el.setSeat.value === "trainer" ? "Trainer seat on. Your roster is in the Roster tab." : "Player seat on.");
});
el.setCoach.addEventListener("change", () => {
  el.coachBlurb.textContent = getPersona(el.setCoach.value).style;
  if (state.report) renderAnalysis(state.report);   // re-voice the open analysis
});

el.setCode.addEventListener("change", () => {
  const raw = el.setCode.value.trim(), code = store.normalizeCode(raw);
  if (raw && !code) { toast("A coach code has six letters and numbers, like ABC-234."); return; }
  state.settings = store.setSettings({ joinedCode: code });
  el.setCode.value = code;
  toast(code ? "Coach code saved." : "Coach code removed.");
  syncFreeLeft(); syncSettingsUI(); checkCover();
});

/* ----------------- lifecycle ----------------- */
function teardownForBackground() {
  stopAuto();
  if (state.recording) { state.dropClip = true; stopRecord(); }
  stopLiveTracking();
  clearTimeout(state.warmRetry);
  el.liveHud.hidden = true;
  try { window.speechSynthesis?.cancel(); } catch {}
  state.cameraWasOn ||= !!state.stream;   // leaving can fire twice, and the second time it is already off
  stopStream();
  document.querySelector(".camera-stage")?.classList.remove("live");
  if (el.camFeed) el.camFeed.srcObject = null;
  pose.dispose();                          // iOS kills the GPU context when backgrounded
  state.poseWarm = false;
}
function resumeFromForeground() {
  const onShoot = !$('[data-view="shoot"]').hidden;
  if (state.cameraWasOn && onShoot) relightCamera();   // otherwise it waits for the Shoot tab
}
async function relightCamera() {
  state.cameraWasOn = false;
  if (!(await startStream())) {                        // refused: give the button back, never a black box
    cameraOff();
    return;
  }
  document.querySelector(".camera-stage")?.classList.add("live");
  el.liveHud.hidden = state.analyzing;
  setLiveStatus("searching", "loading coach…");
  await warmPose();
  if (!$('[data-view="shoot"]').hidden) startLiveTracking();
}
// A call or another app can take the camera away. Get it back once. If it goes again right
// away, or is refused, say so: never leave a player shooting at a camera that is off.
let lostAt = -Infinity;
async function cameraLost(stream) {
  if (state.stream !== stream) return;
  const caught = state.recording && (state.shotDet.phase === "up" || !auto.on);   // a shot was on its way up or caught, or they pressed record themselves
  if (state.recording) { state.dropClip = true; stopRecord(); }
  stopLiveTracking(); stopStream();
  const again = performance.now() - lostAt < 10000; lostAt = performance.now();
  if (document.hidden || $('[data-view="shoot"]').hidden) { state.cameraWasOn = true; return; }   // it comes back with the Shoot tab
  if (!again) { auto.step = ""; await relightCamera(); }
  if (again) cameraOff();
  else if (state.stream && caught) { missedOne(); toast("The camera stopped, so I missed that one. Go again.", 4600); }
}
// The camera is off and will not come back by itself: button back on screen, and said out loud if they are across the court.
function cameraOff() {
  const far = auto.on;
  stopAuto();
  document.querySelector(".camera-stage")?.classList.remove("live");
  el.camPlaceholder.hidden = false; el.shootControls.hidden = true; el.frameGuide.hidden = true; el.liveHud.hidden = true;
  if (far) speak("The camera stopped. Come back to the phone and turn it on again.");
  toast("The camera stopped. Turn it on again.", 5000);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) teardownForBackground();
  else resumeFromForeground();
});
// iOS often uses pagehide (bfcache/app-switch) where visibilitychange is skipped
window.addEventListener("pagehide", teardownForBackground);
window.addEventListener("orientationchange", () => {
  if (state.report) setTimeout(() => drawReviewAt(el.reviewVideo.currentTime), 300);
});

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " +
      d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch { return ""; }
}


/* ============================================================
   SEATS · ROSTER · HAND-OFF  (v2)
   Swish is sold to the trainer. The trainer seat is a superset: it films the
   trainer's own reps exactly like the player seat, and adds a roster and a
   week log on top. The player seat is the free companion that sends a week
   back to the coach. There is no server, so a "code" is a handle and a
   hand-off, never a login — and the UI never claims otherwise.
   ============================================================ */

function seatIsTrainer() { return state.settings.seat === "trainer"; }

function applySeat() {
  const trainer = seatIsTrainer();
  syncFreeLeft();
  el.tabRoster.hidden = !trainer;
  el.whoChip.hidden = !trainer;
  if (trainer) el.whoName.textContent = store.activePlayer()?.name || "Me";
  // a player seat should never be parked on a roster view
  if (!trainer && !$('[data-view="roster"]').hidden) switchView("shoot");
  renderProgressSubtitle();
}

function renderProgressSubtitle() {
  const who = seatIsTrainer() ? (store.activePlayer()?.name || "Me") : null;
  el.progressSub.dataset.who = who || "";
}

/* ---------------- who is shooting ---------------- */
el.whoChip?.addEventListener("click", () => switchView("roster"));

/* ---------------- onboarding ---------------- */
let pendingSeat = "player";      // trainers switch over in Settings
function openOnboarding() {
  el.onboardStep2.hidden = false;
  $$(".seat-card").forEach(c => c.classList.remove("sel"));
  el.onboardSheet.hidden = false;
}
$$(".seat-card").forEach(card => card.addEventListener("click", () => {
  pendingSeat = card.dataset.seat;
  $$(".seat-card").forEach(c => c.classList.toggle("sel", c === card));
  el.onboardStep2.hidden = false;
  el.onboardCodeField.hidden = pendingSeat !== "player";
  el.onboardName.focus();
}));
el.onboardDone?.addEventListener("click", () => {
  const typed = (el.onboardName.value || "").trim();
  if (pendingSeat === "player" && !typed) {
    toast("Add your first name to start."); el.onboardName.focus(); return;
  }
  const rawCode = pendingSeat === "player" ? el.onboardCode.value.trim() : "";
  if (rawCode && !store.normalizeCode(rawCode)) {
    toast("A coach code has six letters and numbers, like ABC-234. Fix it, or clear it for now."); el.onboardCode.focus(); return;
  }
  const name = typed || "Me";
  const first = store.getPlayers()[0];
  if (first) store.renamePlayer(first.id, name);
  const patch = { seat: pendingSeat, onboarded: true, activePlayer: first?.id || "" };
  if (pendingSeat === "player") {
    const code = store.normalizeCode(el.onboardCode.value);
    if (code) patch.joinedCode = code;
  } else {
    store.trainerCode();
  }
  state.settings = store.setSettings(patch);
  el.onboardSheet.hidden = true;
  applySeat();
  warmEarly();
  checkCover();
  if (pendingSeat === "trainer") toast("Roster ready. Add your players from the Roster tab.", 3600);
});

/* ---------------- roster ---------------- */
function initials(name) {
  return (name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
}

function renderRoster() {
  el.trainerCodeVal.textContent = store.trainerCode();
  renderPaywall();
  const rows = store.weekLog(7);
  const active = store.activePlayerId();
  const totalShots = rows.reduce((a, r) => a + r.shots, 0);
  el.rosterSub.textContent = totalShots
    ? `${totalShots} shot${totalShots === 1 ? "" : "s"} logged across ${rows.filter(r => r.shots).length} of ${rows.length} players this week.`
    : "The week in one log. No film to watch.";

  el.rosterList.innerHTML = "";
  rows.forEach(r => {
    const card = document.createElement("div");
    card.className = "roster-card";
    card.dataset.id = r.id;
    const deltaChip = r.delta == null ? ""
      : `<span class="rchip ${r.delta > 0 ? "up" : r.delta < 0 ? "down" : ""}">${r.delta > 0 ? "+" : ""}${r.delta} vs last week</span>`;
    const quiet = r.shots === 0
      ? `<span class="rchip quiet">${r.total ? "nothing this week" : "no reps yet"}</span>` : "";
    card.innerHTML = `
      <div class="roster-top">
        <div class="roster-avatar">${initials(r.name)}</div>
        <div class="roster-name">${escapeHTML(r.name)}${r.id === active ? ' <span class="muted tiny">· shooting</span>' : ""}</div>
        <div class="roster-avg">${r.avg ?? "—"}<small>${r.avg != null ? " avg" : ""}</small></div>
      </div>
      <div class="roster-meta">
        <span class="rchip">${r.shots} shot${r.shots === 1 ? "" : "s"}</span>
        <span class="rchip">${r.days} day${r.days === 1 ? "" : "s"}</span>
        ${r.best != null ? `<span class="rchip">${r.best} best</span>` : ""}
        ${deltaChip}${quiet}
      </div>
      ${r.topFix ? `<div class="roster-fix">Work on: <b>${escapeHTML(r.topFix)}</b></div>` : ""}
      <div class="roster-btns">
        <button class="btn ghost" data-act="shoot">Film them</button>
        <button class="btn ghost" data-act="progress">Their trend</button>
        ${r.id === store.OWN_ROW ? "" : '<button class="btn ghost subtle" data-act="remove">Remove</button>'}
      </div>`;
    card.querySelector('[data-act="shoot"]').addEventListener("click", () => {
      store.setActivePlayer(r.id); state.settings = store.getSettings();
      applySeat(); toast(`Filming ${r.name}. Every rep lands on their log.`); switchView("shoot");
    });
    card.querySelector('[data-act="progress"]').addEventListener("click", () => {
      store.setActivePlayer(r.id); state.settings = store.getSettings();
      applySeat(); switchView("progress");
    });
    card.querySelector('[data-act="remove"]')?.addEventListener("click", () => {
      if (!confirm(`Remove ${r.name} and their ${r.total} saved rep${r.total === 1 ? "" : "s"}? This cannot be undone.`)) return;
      store.removePlayer(r.id); state.settings = store.getSettings(); applySeat(); renderRoster();
    });
    el.rosterList.appendChild(card);
  });
}
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

el.addPlayerBtn?.addEventListener("click", () => {
  const e = ent();
  if (store.rosterCount() >= e.players) { renderPaywall(); openPlan(); return; }
  const name = prompt("Player's name");
  if (name == null || !name.trim()) return;
  const p = store.addPlayer(name);
  store.setActivePlayer(p.id);
  state.settings = store.getSettings();
  applySeat(); renderRoster();
  toast(`${p.name} added. Reps land on their log until you switch.`);
});

el.copyCodeBtn?.addEventListener("click", async () => {
  const code = store.trainerCode();
  const ok = await copyText(`My Swish coach code is ${code}. Install Swish at ${location.origin}${location.pathname}, pick "I am the one shooting", and put my code in.`);
  toast(ok ? "Code copied. Send it to a player." : `Your code is ${code}`, 3600);
});

/* ---------------- hand-off ---------------- */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove(); return ok;
    } catch { return false; }
  }
}

let handoffMode = "send";
function openHandoffSend() {
  handoffMode = "send";
  const trainer = seatIsTrainer();
  const rep = store.weekReport(7, { toCoach: !trainer });
  if (!rep.count) { toast("No saved reps in the last 7 days yet."); return; }
  el.handoffTitle.textContent = trainer ? `Share ${store.activePlayer()?.name || "this player"}'s week` : "Share your week";
  el.handoffSub.textContent = `${rep.count} rep${rep.count === 1 ? "" : "s"} · ${rep.avg} average. Numbers only, no video.`;
  el.handoffText.value = rep.text;
  el.handoffText.readOnly = true;
  el.handoffShare.hidden = !navigator.share;
  el.handoffCopy.hidden = false;
  el.handoffGo.textContent = "Done";
  el.handoffSheet.hidden = false;
}
function openHandoffImport() {
  handoffMode = "import";
  el.handoffTitle.textContent = "Paste a player's week";
  el.handoffSub.textContent = "Paste the whole message they sent you. It merges into their row and never double-counts.";
  el.handoffText.value = "";
  el.handoffText.readOnly = false;
  el.handoffShare.hidden = true;
  el.handoffCopy.hidden = true;
  el.handoffGo.textContent = "Load it";
  el.handoffSheet.hidden = false;
  setTimeout(() => el.handoffText.focus(), 80);
}
el.importWeekBtn?.addEventListener("click", openHandoffImport);
el.handoffCopy?.addEventListener("click", async () => {
  toast(await copyText(el.handoffText.value) ? seatIsTrainer() ? "Copied. Paste it to a parent or the player." : "Copied. Send it to your coach." : "Select the text and copy it.", 3200);
});
el.handoffShare?.addEventListener("click", async () => {
  try { await navigator.share({ title: "My Swish week", text: el.handoffText.value }); } catch {}
});
el.handoffGo?.addEventListener("click", () => {
  if (handoffMode === "send") { el.handoffSheet.hidden = true; return; }
  const res = store.importHandoff(el.handoffText.value, { limit: ent().players });
  if (res.full) { el.handoffSheet.hidden = true; renderPaywall(); openPlan(); }
  if (!res.ok) { toast(res.reason, 4200); return; }
  el.handoffSheet.hidden = true;
  state.settings = store.getSettings();
  renderRoster(); applySeat();
  // straight to the week that just landed, however long the roster is
  const card = $(`.roster-card[data-id="${res.player.id}"]`, el.rosterList);
  if (card) { card.scrollIntoView({ block: "center" }); card.classList.add("landed"); }
  toast(res.renamed
    ? `You already had a player with that name, so this one is ${res.player.name}. ${res.added} rep${res.added === 1 ? "" : "s"} loaded.`
    : res.added
    ? `${res.player.name}: ${res.added} rep${res.added === 1 ? "" : "s"} loaded${res.skipped ? `, ${res.skipped} already here` : ""}.`
    : `${res.player.name}: nothing new in that one.`, 4200);
});
el.handoffSheet?.addEventListener("click", (e) => { if (e.target === el.handoffSheet) el.handoffSheet.hidden = true; });
el.onboardSheet?.addEventListener("click", (e) => { /* modal on purpose: no dismiss */ });

/* ---------------- the week, sent (the report that leaves the app) ----------------
   Numbers only: a readable week plus a paste-able payload. A player sends it to
   their coach; a trainer sends a parent the month their kid actually had. */
function mountSendWeek() {
  const host = $("#shareSlot");
  let btn = host.querySelector("#sendWeekBtn");
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "sendWeekBtn";
    btn.className = "btn ghost";
    btn.style.cssText = "margin:12px 18px 0;width:calc(100% - 36px)";
    btn.addEventListener("click", openHandoffSend);
    host.appendChild(btn);
  }
  const who = seatIsTrainer() ? (store.activePlayer()?.name || "this player") : null;
  btn.textContent = who ? `Share ${who}'s week` : "Share my week";
  btn.hidden = store.stats().count === 0;
}

/* ---------------- the plan: how a trainer actually buys this ----------------
   No card is handled in this app. The buy button opens a hosted checkout (or an
   email while that link is being set up), and the key that comes back unlocks
   the roster offline. Nothing here pretends a purchase happened. */
function ent() { return entitlement(state.settings); }

// Players pay for scoring their own shots; trainers pay for the roster.
// Someone who already pays keeps seeing their key, even if the plan is no longer sold.
const playerSheet = () => hasPlan(state.settings) && state.settings.license.plan === "player" || !seatIsTrainer() && (playerPlanOn() || hasPlan(state.settings));
const mayShoot = () => playerAccess(state.settings);
// Stops a new shot when there are none left, and says how to go on.
function outOfShots() {
  if (mayShoot().allowed) return false;
  if (state.settings.paidSession) {    // paid already, still waiting to unlock: never sell it twice
    toast(WAITING[claimWhy], 6000);
    finishPurchase();
    return true;
  }
  if (state.settings.license) {        // a plan we could not check for 30 days: never sell it twice
    toast("I need a signal for a moment to check your plan. Then every shot is open again.", 6000);
    refreshLicenseQuietly();
    return true;
  }
  openPlan(true);
  return true;
}
function countThisShot() {
  const used = countShot(state.settings);
  if (used) state.settings = store.setSettings(used);
  syncFreeLeft();
}
function syncFreeLeft() {
  const a = mayShoot();
  el.freeLeft.hidden = a.why !== "free" && a.why !== "daily";
  el.freeLeft.textContent = a.why === "daily" ? (a.allowed ? "1 free shot today." : "You have used today's free shot.")
    : a.shotsLeft === PLAYER_PLAN.freeShots ? `${a.shotsLeft} free shots, no card needed.`
    : `${a.shotsLeft} free shot${a.shotsLeft === 1 ? "" : "s"} left.`;
}

function planLabel() {
  if (playerSheet()) return mayShoot().why === "coach" ? "Your coach's" : hasPlan(state.settings) ? planName(state.settings.license.plan) : mayShoot().why === "daily" ? "1 shot a day" : `${mayShoot().shotsLeft} free left`;
  const e = ent();
  if (e.licensed) return e.name;
  if (e.plan === "trial") return `Trial · ${e.trialDaysLeft}d left`;
  return "Solo (free)";
}

function renderPlayerSheet() {
  const paid = hasPlan(state.settings), a = mayShoot(), P = PLAYER_PLAN;
  if (a.why === "coach") {
    el.planTitle.textContent = "Your coach has you covered";
    el.planSub.textContent = "Every shot is open. You pay nothing while your coach is on a plan.";
    el.planList.innerHTML = ""; el.planNote.hidden = true;
    return;
  }
  el.planTitle.textContent = paid ? "Every shot is open" : a.allowed ? "Your free shots" : state.settings.hadPlan ? "That is today's free shot" : "Keep going, free for 7 days";
  el.planSub.textContent = paid ? "Thank you. Film as many as you like."
    : `${a.why === "daily" ? "You get one a day." : a.shotsLeft ? `${a.shotsLeft} of ${P.freeShots} left.` : `That was all ${P.freeShots} free shots.`} The first ${P.trialDays} days of a plan are free, and your card is charged after that unless you cancel. Your history stays either way.`;
  el.planList.innerHTML = "";
  if (!paid && !state.settings.paidSession) for (const [title, offer] of [["Monthly", P.monthly], ["Yearly", P.yearly]]) {
    const card = document.createElement("div");
    card.className = "plan-card";
    card.innerHTML = `<div class="plan-info"><div class="plan-name">${title}</div><div class="plan-blurb">${offer.blurb}</div></div>
      <div class="plan-price">${offer.price}</div>
      <a class="plan-buy" href="${offer.url}">Try free</a>`;      // same window, so the phone comes back to this very app
    el.planList.appendChild(card);
  }
  el.planNote.hidden = false;
  el.planNote.innerHTML = state.settings.paidSession ? WAITING[claimWhy] : paid ? `Your key is <b>${formatKey(state.settings.licenseKey)}</b>. It opens Swish on your other devices, up to three. ${MANAGE_URL ? `<a href="${MANAGE_URL}" target="_blank" rel="noopener">Cancel or change card</a>` : `To cancel, write to ${SALES_EMAIL}.`}` : "Is your coach on a Swish plan? Put their code in Settings and you play free.";
}

function renderPlanSheet(forShots = false) {
  if (playerSheet() || forShots) { renderPlayerSheet(); return; }
  const e = ent();
  el.planNote.hidden = !e.licensed && !state.settings.paidSession;
  el.planNote.innerHTML = state.settings.paidSession ? WAITING[claimWhy] : e.licensed ? `Your key is <b>${formatKey(state.settings.licenseKey)}</b>. Keep it for your other devices, up to three.` : "";
  el.planTitle.textContent = e.licensed ? `${e.name} plan` : e.plan === "trial" ? "You are on the trial" : "Choose your plan";
  el.planSub.textContent = e.licensed
    ? `Up to ${e.players === Infinity ? "unlimited" : e.players} players. Thank you.`
    : e.plan === "trial"
      ? `${e.trialDaysLeft} day${e.trialDaysLeft === 1 ? "" : "s"} left of the full roster. After that Swish keeps working for you and three players.`
      : `Swish still works for you and ${PLANS.free.players} players. A plan opens the rest of the roster.`;

  el.planList.innerHTML = "";
  Object.entries(PLANS).forEach(([id, plan]) => {
    const card = document.createElement("div");
    const current = e.licensed ? e.plan === id : id === "free";
    card.className = "plan-card" + (current ? " current" : "");
    card.innerHTML = `
      <div class="plan-info">
        <div class="plan-name">${plan.name}${current ? ' <span class="muted tiny">· current</span>' : ""}</div>
        <div class="plan-blurb">${plan.blurb}</div>
      </div>
      <div class="plan-price">${plan.price}</div>`;
    if (id !== "free" && !state.settings.paidSession && !(e.licensed && e.plan === id)) {
      const buy = document.createElement("a");
      buy.className = "plan-buy";
      buy.href = buyHref(id);
      buy.target = "_blank"; buy.rel = "noopener";
      buy.textContent = "Get it";
      card.appendChild(buy);
    }
    el.planList.appendChild(card);
  });
}
function openPlan(forShots = false) {
  renderPlanSheet(forShots);
  if (BOOK_A_CALL && !playerSheet() && !forShots && !el.planList.querySelector(".plan-call")) {
    const call = document.createElement("a");
    call.className = "plan-call";
    call.href = BOOK_A_CALL; call.target = "_blank"; call.rel = "noopener";
    call.textContent = "Rather ask first? Fifteen minutes, free \u2192";
    el.planList.appendChild(call);
  }
  el.licenseInput.value = formatKey(state.settings.licenseKey);
  el.planSheet.hidden = false;
}
el.planRow?.addEventListener("click", () => openPlan());
el.planClose?.addEventListener("click", () => { el.planSheet.hidden = true; syncSettingsUI(); });
el.planSheet?.addEventListener("click", (e) => { if (e.target === el.planSheet) { el.planSheet.hidden = true; syncSettingsUI(); } });
el.licenseApply?.addEventListener("click", async () => {
  const raw = el.licenseInput.value;
  if (!keyLooksValid(raw)) {
    toast("That does not look like a Swish key. It reads SW-XXXXXX-XXXX.", 5200);
    return;
  }
  const btn = el.licenseApply;
  const was = btn.textContent;
  btn.disabled = true; btn.textContent = "Checking\u2026";
  const res = await redeemKey(raw, state.settings.coachName || "", store.trainerCode());
  btn.disabled = false; btn.textContent = was;

  if (!res.ok) { toast(res.message, 6000); return; }
  state.settings = store.setSettings({
    licenseKey: raw.toUpperCase().replace(/[^A-Z0-9]/g, ""),
    license: res.license, hadPlan: true, ended: false, ...seatFor(res.license.plan),
  });
  renderPlanSheet(); applySeat(); syncSettingsUI(); renderRoster();
  toast(unlockedLine(res.license.plan), 4200);
});

const unlockedLine = (plan) => plan === "player" ? "Unlocked. Every shot is open." : `${planName(plan)} unlocked. Full roster is open.`;

// Stripe sends a buyer back to ?paid=<checkout>. Keep it until it has been traded for
// a license, so a dropped signal in between loses nothing.
function noticePurchase() {
  const url = new URL(location.href), session = url.searchParams.get("paid");
  if (!session) return;
  url.searchParams.delete("paid");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
  state.settings = store.setSettings({ paidSession: session });
}
const WAITING = {
  signal: "You are paid up. I need a signal to unlock it, and I will keep trying.",
  server: "You are paid up. Unlocking is taking a moment, and I will keep trying.",
  bank: "Your bank is still sending the payment. Swish unlocks by itself when it arrives.",
};
// Someone with a trainer plan is a trainer, whatever this phone was set to. Setup may still
// be open behind this, so it learns that too.
function seatFor(plan) {
  if (plan === "player") return {};
  store.trainerCode(); pendingSeat = "trainer";
  return { seat: "trainer" };
}
let claimWhy = "server", claiming = false, claimTries = 0, claimTimer = 0;
async function finishPurchase() {
  const session = state.settings.paidSession;
  if (!session || claiming) return;
  claiming = true;
  clearTimeout(claimTimer);
  if (!claimTries) toast("Unlocking your plan…", 8000);
  const res = await claim(session, store.trainerCode());     // with the roster code, so a trainer's players are covered at once
  claiming = false;
  if (res.retry) {
    claimWhy = res.why;
    if (!claimTries++) toast(WAITING[res.why], 6000);
    claimTimer = setTimeout(finishPurchase, res.why === "bank" ? 3600000 : Math.min(300000, 4000 * 2 ** claimTries));
    return;
  }
  claimTries = 0;
  if (!res.ok) { state.settings = store.setSettings({ paidSession: "" }); toast(res.message, 8000); return; }
  const plan = res.license.plan;
  state.settings = store.setSettings({ paidSession: "", licenseKey: res.license.key, license: res.license, hadPlan: true, ended: false, ...seatFor(plan) });
  applySeat(); syncSettingsUI(); renderRoster();
  toast(unlockedLine(plan), 4200);
  openPlan();
}

// Players on a paying coach's roster are covered. Asked again at each start, and kept for
// 30 days without a signal, the same as a plan.
async function checkCover() {
  const code = state.settings.joinedCode;
  if (!playerSheet() || !code || hasPlan(state.settings)) return;
  const was = mayShoot().why, cover = await askCover(code);
  if (cover === null || state.settings.joinedCode !== code) return;
  state.settings = store.setSettings({ cover: cover || null });
  syncFreeLeft(); syncSettingsUI();
  if (cover && was !== "coach") toast("Your coach has you covered. Every shot is open.", 4200);
}

// Quiet license refresh: extends the offline window, and is the only way a
// revoked key ever stops working. Never blocks anything, never nags.
async function refreshLicenseQuietly() {
  // an ended plan is asked about too: a card that failed may have been fixed since
  const s = state.settings, lic = s.license || (s.ended && s.licenseKey ? { key: s.licenseKey } : null);
  if (!lic) return;
  const next = await refreshLicense(lic, seatIsTrainer() ? store.trainerCode() : "");
  if (!next) return;                                  // offline or a blip: leave it alone
  if (state.settings.license?.token !== lic.token) return;     // a newer plan arrived while we asked
  if (next.revoked) {
    if (s.ended) return;                              // already known
    state.settings = store.setSettings({ license: null, hadPlan: true, ended: !!next.ended });
    syncFreeLeft(); syncSettingsUI(); renderRoster();
    checkCover();                                     // their coach may be paying for them
    toast(next.ended ? "Your plan has ended. Everything you saved is still here." : "This license is no longer active. Write to " + SALES_EMAIL + " and we will sort it out.", 6000);
    return;
  }
  state.settings = store.setSettings({ license: next, hadPlan: true, ended: false });
  syncFreeLeft(); syncSettingsUI(); renderRoster();
}
// Checkout can finish in another tab: show what it saved, so nobody pays twice.
window.addEventListener("storage", (e) => {
  if (e.key !== store.K_SETTINGS) return;
  state.settings = store.getSettings();
  applySeat(); syncSettingsUI(); renderRoster();
  if (!el.planSheet.hidden) renderPlanSheet();
});
refreshLicenseQuietly();
window.addEventListener("online", () => { refreshLicenseQuietly(); finishPurchase(); checkCover(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) finishPurchase(); });

function renderPaywall() {
  const e = ent();
  const count = store.rosterCount();
  const host = el.rosterList.parentElement;
  let card = host.querySelector("#paywallCard");
  const needed = !e.licensed && e.plan !== "trial" && count >= PLANS.free.players;
  const soon = !e.licensed && e.plan === "trial" && e.trialDaysLeft <= 5;
  if (!needed && !soon) { card?.remove(); return; }
  if (!card) {
    card = document.createElement("div");
    card.id = "paywallCard";
    card.className = "paywall";
    host.insertBefore(card, el.rosterList);
  }
  card.innerHTML = needed
    ? `<h3>Your roster is full</h3>
       <p>The free seat holds you plus ${PLANS.free.players} players. ${PLANS.pro.name} opens ${PLANS.pro.players} of them and the full week log for ${PLANS.pro.price}.</p>
       <a class="btn primary" href="${buyHref("pro")}" target="_blank" rel="noopener">Get ${PLANS.pro.name} · ${PLANS.pro.price}</a>`
    : `<h3>${e.trialDaysLeft} day${e.trialDaysLeft === 1 ? "" : "s"} left on the trial</h3>
       <p>Keep the full roster and the week log for ${PLANS.pro.price}. Your players stay free.</p>
       <a class="btn primary" href="${buyHref("pro")}" target="_blank" rel="noopener">Keep the roster</a>`;
}

/* ---------------- a failure should say so, not go black ---------------- */
function reportFatal(err) {
  console.error("[Swish]", err);
  try { toast("Something broke on that step. Nothing was lost. Try again.", 5000); } catch {}
}
window.addEventListener("error", (e) => reportFatal(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => reportFatal(e.reason));

/* boot */
store.stampInstall();
noticePurchase();
const migration = store.migrate();
if (migration.moved) console.log(`[Swish] migrated ${migration.moved} shots into the roster`);
state.settings = store.getSettings();
syncSettingsUI();
applySeat();
switchView("shoot");
el.guideAgain.hidden = !state.settings.guideSeen;
if (state.settings.onboarded) setTimeout(warmEarly, 600);
if (!state.settings.onboarded) openOnboarding();
finishPurchase();
checkCover();
console.log("[Swish] ready · seat:", state.settings.seat || "unset");

/* dev-only hook for headless verification (no-op in normal use) */
if (["localhost", "127.0.0.1", "0.0.0.0"].includes(location.hostname)) {
  window.__swishDev = {
    render(report, frames = []) { state.frames = frames; state.report = report; renderAnalysis(report); switchView("analysis"); },
  };
}
