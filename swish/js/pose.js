// pose.js — MediaPipe Pose Landmarker wrapper (runs fully on-device)
// Pinned to 0.10.35: a version-mismatched WASM dir is the #1 silent slowdown.
//
// Loaded on first use, never at the top of the file: a top-level import from an
// outside host meant no button in the app worked until that host answered.
const BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MODELS = {
  lite:  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
  full:  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
  heavy: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task",
};

// 33-landmark indices we care about
export const LM = {
  NOSE:0,
  L_EYE:2, R_EYE:5,
  L_SHO:11, R_SHO:12,
  L_ELB:13, R_ELB:14,
  L_WRI:15, R_WRI:16,
  L_PINKY:17, R_PINKY:18,
  L_INDEX:19, R_INDEX:20,
  L_THUMB:21, R_THUMB:22,
  L_HIP:23, R_HIP:24,
  L_KNE:25, R_KNE:26,
  L_ANK:27, R_ANK:28,
  L_HEEL:29, R_HEEL:30,
  L_FOOT:31, R_FOOT:32,
};

let landmarker = null;
let curMode = null;
let curModel = null;
// One clock for the life of a landmarker, and it only ever goes forward.
// MediaPipe refuses a timestamp older than the last one it saw, and once it has
// refused, that instance stays broken. The clock used to be reset to 0 before
// each clip, so any clip read after the live camera (every recorded shot) failed.
let lastTs = 0;
function safeTs(ms) { const t = ms > lastTs ? ms : lastTs + 1; lastTs = t; return t; }
let initJob = Promise.resolve();             // one build at a time: camera and clip share an instance

export function initPose(opts) {
  const job = initJob.then(() => build(opts));
  initJob = job.catch(() => {});
  return job;
}
// Download one file, watching the bytes. On gym Wi-Fi a download can go quiet without
// ever failing, and everything behind it waits forever. Ten seconds with no new bytes
// means start that file again. A slow download that keeps moving is left alone.
async function pull(url, tries = 4) {
  for (let n = 1; ; n++) {
    const stop = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), 10000); };
    try {
      alive();
      const res = await fetch(url, { signal: stop.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const reader = res.body.getReader(), parts = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        alive(); parts.push(value); size += value.length;
      }
      const all = new Uint8Array(size);
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      return all;
    } catch (e) {
      if (n >= tries) throw e;
      await new Promise(r => setTimeout(r, 500 * n));
    } finally { clearTimeout(timer); }
  }
}

async function build({ model = "full", runningMode = "VIDEO" } = {}) {
  if (landmarker && curMode === runningMode && curModel === model) return landmarker;
  if (landmarker) dispose();

  await pull(BUNDLE);                        // once whole, the import below comes from the phone's own copy
  const { FilesetResolver, PoseLandmarker } = await import(BUNDLE);
  const vision = await FilesetResolver.forVisionTasks(WASM);
  const [modelAssetBuffer] = await Promise.all([
    pull(MODELS[model] ?? MODELS.full), pull(vision.wasmBinaryPath), pull(vision.wasmLoaderPath),
  ]);
  const make = (delegate) => PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate },
    runningMode,
    numPoses: 1,
    // 0.3 (was 0.5): a farther, smaller body (ultrawide / full court) still registers
    minPoseDetectionConfidence: 0.3,
    minPosePresenceConfidence: 0.3,
    minTrackingConfidence: 0.3,
    outputSegmentationMasks: false,
  });

  try {
    landmarker = await make("GPU");
  } catch (e) {
    console.warn("[pose] GPU delegate failed, falling back to CPU", e);
    landmarker = await make("CPU");
  }
  curMode = runningMode;
  curModel = model;
  return landmarker;
}

// Tear the landmarker down (iOS discards the GPU context on backgrounding;
// the next initPose rebuilds fresh from the CDN-cached model).
export function dispose() {
  if (landmarker) { try { landmarker.close(); } catch {} }
  landmarker = null; curMode = null; curModel = null; lastTs = 0;
}

// Is there a reader to look with? A stuck or failed read throws it away.
export const ready = () => !!landmarker;

// Live camera frame
export function detectVideo(video, tsMs) {
  if (!landmarker) return null;
  try { return landmarker.detectForVideo(video, safeTs(Math.round(tsMs))); }
  catch (e) { console.warn("[pose] live detect failed, rebuilding", e); dispose(); return null; }
}

// Run pose over a recorded clip and return the frames around ONE shot.
//
// The cost of this used to scale with the length of the clip: a fixed 1/fps
// step across the whole thing meant a 30s recording ran 900 seek-and-detect
// passes, and a clip picked from the camera roll had no ceiling at all. On a
// phone that is a freeze with a progress bar in front of it.
//
// It is now two passes and a hard budget, so cost is flat no matter how long
// the clip is:
//   1. LOCATE  a coarse scan (COARSE_FPS, at most COARSE_MAX frames) finds the
//              release, the frame where a wrist is highest above the head.
//   2. READ    a dense scan at `fps` over that release, plus/minus WINDOW_PAD.
// A caller that already knows the window (the live detector caught the shot)
// skips pass 1. Either way the dense pass is capped at DENSE_MAX frames.
//
// Returns [{ t, lm:[{x,y,z,visibility}], world:[{x,y,z}] }, ...]
// onProgress(0..1) for the UI bar.
const COARSE_FPS = 8;      // enough to see a wrist cross the head
const COARSE_MAX = 120;    // ~15s of coarse scan, whatever the clip's length
const DENSE_MAX  = 110;    // ~3.6s at 30fps, the most any one shot needs
// The promise is a score in under 30 seconds on any phone, so each pass also has a
// time budget. The phone is timed on a few frames first; a slow one reads fewer
// frames, evenly spaced, and never so few that the shot is lost between them.
const COARSE_MS = 5000, COARSE_MIN_FPS = 4;
const DENSE_MS  = 13000, DENSE_MIN_FPS = 12;
const WINDOW_PAD = { before: 1.7, after: 1.1 };   // matches the live detector

// A clip straight out of MediaRecorder can report an endless duration until the
// browser is made to look for its end.
async function realDuration(video) {
  if (isFinite(video.duration) && video.duration > 0) return video.duration;
  await new Promise((res) => {
    const done = () => { clearTimeout(timer); video.removeEventListener("durationchange", check); res(); };
    const check = () => { if (isFinite(video.duration) && video.duration > 0) done(); };
    const timer = setTimeout(done, 3000);
    video.addEventListener("durationchange", check);
    video.currentTime = 1e7;
  });
  return video.duration;
}

// iPhone Safari does not load a clip's pictures until the clip has been played. A
// paused, never-played video skips around "fine" and hands over blank frames, which
// reads as "no body". So play it silently for a moment first. Returns false when the
// phone refuses (Low Power Mode wants a tap for that).
export async function wakeVideo(video) {
  video.muted = true; video.playsInline = true; video.preload = "auto";
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  try { await Promise.race([video.play(), wait(2500)]); } catch {}
  video.pause();
  for (let i = 0; i < 30 && video.readyState < 2; i++) await wait(50);
  return video.readyState >= 2;
}

export async function analyzeClip(video, { fps = 30, onProgress, onBeat, from = 0, to = null } = {}) {
  const reader = await initPose({ runningMode: "VIDEO", model: curModel || "full" });
  const frames = [];
  let misses = 0;
  const duration = await realDuration(video);
  if (!isFinite(duration) || duration <= 0) throw new Error("Clip has no duration");

  // optional window — analyze only around the detected shot (keeps long clips fast)
  const start = Math.max(0, from);
  const end = (to != null && to > start) ? Math.min(to, duration) : duration;
  const span = (end - start) || 1;


  // Seek + wait. Short-circuits same-value seeks (a fresh <video> at 0 fires no
  // 'seeked' for seekTo(0) → would deadlock) and races a timeout so a missing
  // 'seeked' on iOS drops one frame instead of hanging the whole analysis.
  const seekTo = (t) => new Promise((res) => {
    const target = Math.min(t, duration - 0.001);
    if (Math.abs(video.currentTime - target) < 1e-3) { res(); return; }
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); video.removeEventListener("seeked", onSeek); res(); };
    const onSeek = () => finish();
    const timer = setTimeout(finish, 400);
    video.addEventListener("seeked", onSeek);
    video.currentTime = target;
  });

  video.pause();

  // Read from a small copy of each frame: a phone hands over a canvas several times
  // faster than a video, and the reader shrinks the picture far below this anyway.
  const shrink = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight, 1));
  const still = document.createElement("canvas");
  still.width = Math.max(1, Math.round(video.videoWidth * shrink));
  still.height = Math.max(1, Math.round(video.videoHeight * shrink));
  const brush = still.getContext("2d");

  // One sweep. `budget` caps the frame count, so the step widens on a long
  // span instead of the pass getting longer.
  const sweep = async (a, b, topFps, budget, report, perFrame = 0, ms = 0, minFps = 0) => {
    const wantFps = perFrame && ms ? Math.max(minFps, Math.min(topFps, ms / perFrame / Math.max(b - a, 0.1))) : topFps;
    const out = [];
    const base = lastTs + 1000 - Math.round(a * 1000);   // this pass starts a second after the last frame seen
    const width = Math.max(b - a, 1 / wantFps);
    const step = Math.max(1 / wantFps, width / budget);
    for (let t = a; t <= b; t += step) {
      await seekTo(t);
      if (landmarker !== reader) throw new Error("interrupted");   // app went to the background
      const tsMs = safeTs(base + Math.round(video.currentTime * 1000));

      let result = null;
      try { brush.drawImage(video, 0, 0, still.width, still.height); result = curMode === "IMAGE" ? landmarker.detect(still) : landmarker.detectForVideo(still, tsMs); } catch (e) { misses++; if (misses > 5) { dispose(); throw e; } }

      const lm = result?.landmarks?.[0] || null;
      const world = result?.worldLandmarks?.[0] || null;
      out.push({
        t: video.currentTime,
        lm: lm ? lm.map(p => ({ x: p.x, y: p.y, z: p.z, v: p.visibility })) : null,
        world: world ? world.map(p => ({ x: p.x, y: p.y, z: p.z })) : null,
      });
      if (onBeat) onBeat();                 // still alive, even when there is no bar to move
      if (report) report(Math.min(1, (t - a) / width));
    }
    return out;
  };

  // Facing the camera, the ball and body cover the hands at the start, and a reader that
  // follows a body from frame to frame then goes on not seeing them after they rise. If
  // the body was seen but the hands mostly were not, look again with every frame fresh.
  const handsSeen = (fr) => {
    const body = fr.filter(f => f.lm);
    return body.length ? body.filter(f => Math.max(f.lm[15].v ?? 1, f.lm[16].v ?? 1) >= 0.5).length / body.length : 1;
  };
  const look = async (a, b, topFps, budget, report, ms, minFps) => {
    const first = await sweep(a, b, topFps, budget, report, perFrame, ms, minFps);
    if (handsSeen(first) >= 0.5) return first;
    try {
      await landmarker.setOptions({ runningMode: "IMAGE" }); curMode = "IMAGE";
      const again = await sweep(a, b, topFps, budget, null, perFrame * 2, ms, minFps);
      return handsSeen(again) > handsSeen(first) ? again : first;
    } finally {
      if (landmarker === reader) { await landmarker.setOptions({ runningMode: "VIDEO" }); curMode = "VIDEO"; }
    }
  };

  // Where the ball leaves the hand: the frame whose higher wrist sits highest
  // on screen (smallest y), preferring frames where it is above the head. Both
  // wrists are considered, so handedness is never assumed here.
  const releaseTime = (fr) => {
    const seen = [];
    for (const f of fr) {
      const lm = f.lm;
      if (!lm) continue;
      const vis = (p) => p && (p.v == null || p.v >= 0.5);
      const wrists = [lm[15], lm[16]].filter(vis);
      if (!wrists.length) continue;
      const y = Math.min(...wrists.map(p => p.y));
      seen.push({ t: f.t, y, over: vis(lm[0]) && y < lm[0].y });
    }
    const pool = seen.some(s => s.over) ? seen.filter(s => s.over) : seen;
    if (!pool.length) return null;
    // A held follow-through keeps the hand at its peak for seconds. The release
    // is when it first got there, not whichever held frame happened to be highest.
    const peak = Math.min(...pool.map(s => s.y));
    return pool.find(s => s.y <= peak + 0.025).t;
  };

  // how long does one frame take here? The first is always slow, so it is not counted.
  await sweep(start, start + 0.001, fps, 1);
  const t0 = performance.now();
  const probe = await sweep(start + 0.05, start + 0.12, fps, 3);
  const perFrame = (performance.now() - t0) / (probe.length || 1);

  const windowGiven = to != null && to > start;
  let a = start, b = end;

  if (!windowGiven && span > 4) {
    // LOCATE. A fifth of the bar; the dense read is the part worth waiting on.
    const coarse = await look(start, end, COARSE_FPS, COARSE_MAX,
      onProgress ? (p) => onProgress(p * 0.2) : null, COARSE_MS, COARSE_MIN_FPS);
    const rel = releaseTime(coarse);
    if (rel != null) {
      a = Math.max(start, rel - WINDOW_PAD.before);
      b = Math.min(end, rel + WINDOW_PAD.after);
    } else {
      // No shot found anywhere. Read the tail rather than the whole clip: a
      // person filming themselves ends the recording after the shot.
      a = Math.max(start, end - (WINDOW_PAD.before + WINDOW_PAD.after));
      b = end;
    }
  }

  const dense = await look(a, b, fps, DENSE_MAX,
    onProgress ? (p) => onProgress((windowGiven || span <= 4) ? p : 0.2 + p * 0.8) : null, DENSE_MS, DENSE_MIN_FPS);
  frames.push(...dense);

  if (onProgress) onProgress(1);
  frames.aspect = (video.videoWidth / video.videoHeight) || 1;   // the scorer needs the picture's true shape
  return frames;
}
