// analyze.js — the shooting-form engine.
// Input: frames from pose.analyzeClip(). Output: a structured coaching report.
// Joint (interior) angles use 3D worldLandmarks for off-axis robustness;
// view-dependent geometry (arc, flare, balance, drift) uses 2D image landmarks.
import { LM } from "./pose.js?v=12";

const VIS = 0.5; // landmark visibility threshold before we trust a point

/* ---------------- landmark accessors ---------------- */
function ipt(frame, i) {                    // image-space (normalized), gated by visibility
  const p = frame?.lm?.[i];
  if (!p) return null;
  if (p.v != null && p.v < VIS) return null;
  return p;
}
function wpt(frame, i) {                     // 3D world-space (meters), gated by image visibility
  const w = frame?.world?.[i];
  const v = frame?.lm?.[i]?.v;
  if (!w) return null;
  if (v != null && v < VIS) return null;
  return w;
}

/* ---------------- geometry ---------------- */
function angle3(a, b, c) {
  if (!a || !b || !c) return null;
  const ab = [a.x - b.x, a.y - b.y, a.z - b.z];
  const cb = [c.x - b.x, c.y - b.y, c.z - b.z];
  const dot = ab[0] * cb[0] + ab[1] * cb[1] + ab[2] * cb[2];
  const m1 = Math.hypot(...ab), m2 = Math.hypot(...cb);
  if (!m1 || !m2) return null;
  return Math.acos(Math.max(-1, Math.min(1, dot / (m1 * m2)))) * 180 / Math.PI;
}
function angle2(a, b, c) {
  if (!a || !b || !c) return null;
  const ab = [a.x - b.x, a.y - b.y], cb = [c.x - b.x, c.y - b.y];
  const dot = ab[0] * cb[0] + ab[1] * cb[1];
  const m1 = Math.hypot(...ab), m2 = Math.hypot(...cb);
  if (!m1 || !m2) return null;
  return Math.acos(Math.max(-1, Math.min(1, dot / (m1 * m2)))) * 180 / Math.PI;
}
// interior joint angle: prefer 3D world, fall back to 2D image
function jointAngle(f, a, b, c) {
  const w = angle3(wpt(f, a), wpt(f, b), wpt(f, c));
  if (w != null) return w;
  return angle2(ipt(f, a), ipt(f, b), ipt(f, c));
}
// elevation of vector b->a above horizontal (image space; + = up the screen)
function elevation(b, a) {
  if (!a || !b) return null;
  return Math.atan2(b.y - a.y, Math.abs(a.x - b.x)) * 180 / Math.PI;
}
function dist(a, b) { return (a && b) ? Math.hypot(a.x - b.x, a.y - b.y) : null; }
function mid(a, b) { return (a && b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : (a || b || null); }

// Landmarks arrive as fractions of the frame, so on a tall clip a step sideways
// counts for less than the same step up, and every angle comes out wrong by an
// amount that depends on how the phone was held. Put x on the same scale as y.
function squareUp(frames, aspect) {
  if (!aspect || !isFinite(aspect) || aspect === 1) return frames;
  return frames.map(f => f.lm ? { ...f, lm: f.lm.map(p => ({ ...p, x: p.x * aspect })) } : f);
}

const median = (a) => { const s = a.filter(v => v != null && !isNaN(v)).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const atPart = (a, q) => { const s = a.filter(v => v != null && !isNaN(v)).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };

// Side-on, the whole shot happens in the flat of the picture, so the picture gives the
// truer joint angle. The 3D body is a guess about depth: it read a straight arm (170)
// as 125 and moved around between two films of the same shot. Each point is first
// steadied against its neighbours within 0.07 s, so one bad frame cannot set a score.
function steady(frames, reach = 0.07) {
  return frames.map((f, i) => {
    if (!f.lm) return f;
    const near = [];
    for (let j = i; j >= 0 && f.t - frames[j].t <= reach; j--) if (frames[j].lm) near.push(frames[j].lm);
    for (let j = i + 1; j < frames.length && frames[j].t - f.t <= reach; j++) if (frames[j].lm) near.push(frames[j].lm);
    return { ...f, lm: f.lm.map((q, k) => ({ ...q, x: median(near.map(l => l[k].x)), y: median(near.map(l => l[k].y)) })) };
  });
}

// The same idea for one number per picture: each one becomes the middle of its neighbours.
function steadyLine(frames, vals, reach = 0.07) {
  return vals.map((v, i) => {
    if (v == null) return v;
    const near = [v];
    for (let j = i - 1; j >= 0 && frames[i].t - frames[j].t <= reach; j--) near.push(vals[j]);
    for (let j = i + 1; j < vals.length && frames[j].t - frames[i].t <= reach; j++) near.push(vals[j]);
    return median(near);
  });
}

// How wide the shoulders really are, in image units, whatever way the shooter
// faces. Seen from the side the two shoulders overlap, and dividing by that gap
// turned a half-inch wobble into "you are drifting". The torso gives the scale.
function trueShoulderWidth(f) {
  const L = wpt(f, LM.L_SHO), R = wpt(f, LM.R_SHO), LH = wpt(f, LM.L_HIP), RH = wpt(f, LM.R_HIP);
  const sm = mid(ipt(f, LM.L_SHO), ipt(f, LM.R_SHO)), hm = mid(ipt(f, LM.L_HIP), ipt(f, LM.R_HIP));
  if (!L || !R || !LH || !RH || !sm || !hm) return null;
  const real = Math.hypot(L.x - R.x, L.y - R.y, L.z - R.z);
  const torsoReal = Math.hypot((L.x + R.x - LH.x - RH.x) / 2, (L.y + R.y - LH.y - RH.y) / 2);
  const torsoSeen = Math.hypot(sm.x - hm.x, sm.y - hm.y);
  return (real > 0 && torsoReal > 0 && torsoSeen > 0) ? real * torsoSeen / torsoReal : null;
}

function smooth(arr, k = 2) {
  const out = arr.slice();
  for (let i = 0; i < arr.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(arr.length - 1, i + k); j++)
      if (arr[j] != null) { s += arr[j]; n++; }
    out[i] = n ? s / n : null;
  }
  return out;
}

/* ---------------- handedness ---------------- */
function detectHand(frames, setting) {
  if (setting === "right" || setting === "left") return setting;
  // Integrate over time: count frames where each wrist is the higher one, so a
  // single noisy off-hand frame can't flip the read. Low margin → peak height.
  let rCount = 0, lCount = 0, lMin = 1, rMin = 1;
  for (const f of frames) {
    const lw = ipt(f, LM.L_WRI), rw = ipt(f, LM.R_WRI);
    if (lw) lMin = Math.min(lMin, lw.y);
    if (rw) rMin = Math.min(rMin, rw.y);
    if (lw && rw) { if (rw.y < lw.y) rCount++; else lCount++; }   // smaller y = higher
  }
  // The hand that clearly ends up highest took the shot. While the ball is held both hands
  // sit together, so counting frames alone can pick the wrong one. Third best, not best,
  // so a flicker cannot decide it.
  const top = (i) => frames.map(f => ipt(f, i)?.y).filter(y => y != null).sort((a, b) => a - b)[2] ?? 1;
  const lTop = top(LM.L_WRI), rTop = top(LM.R_WRI);
  if (Math.abs(lTop - rTop) > 0.05) return rTop < lTop ? "right" : "left";
  if (Math.abs(rCount - lCount) >= 3) return rCount > lCount ? "right" : "left";
  return rMin <= lMin ? "right" : "left";
}

/* ---------------- camera-angle auto-detect (3D shoulder line) ---------------- */
// front-on: shoulders spread horizontally (world x); side-on: spread in depth (world z).
function detectView(frames, last) {
  let sx = 0, sz = 0, n = 0;
  for (const f of frames) {
    const L = f.world?.[LM.L_SHO], R = f.world?.[LM.R_SHO];
    const lv = f.lm?.[LM.L_SHO]?.v, rv = f.lm?.[LM.R_SHO]?.v;
    if (L && R && (lv == null || lv >= VIS) && (rv == null || rv >= VIS)) {
      sx += Math.abs(R.x - L.x); sz += Math.abs(R.z - L.z); n++;
    }
  }
  if (n < 3) return null;
  const ax = sx / n, az = sz / n;
  const ratio = ax / (Math.hypot(ax, az) || 1e-6);   // ~1 = front, ~0 = side
  // Near a border, stay with the angle of the last shot, so one phone spot is one angle.
  const NEAR = 0.07;
  if (last === "front" && ratio > 0.72 - NEAR) return "front";
  if (last === "side" && ratio < 0.40 + NEAR) return "side";
  if (last === "45" && ratio > 0.40 - NEAR && ratio < 0.72 + NEAR) return "45";
  if (ratio > 0.72) return "front";
  if (ratio < 0.40) return "side";
  return "45";
}

/* ================= THE RUBRIC =================
   Research-backed bands. tol = units beyond a band edge that map to score 0.
   views = reliability weight by camera angle (honest confidence). */
const RUBRIC = {
  kneeLoad: {
    label: "Knee bend", unit: "°", phase: "dip", ideal: [105, 124], tol: 30, weight: 1.1,
    views: { side: 1, "45": .8, front: .5 },
    cueGood: "Strong legs. The power comes from the floor up.",
    cueBelow: "You sink too deep. A quick, small bend is enough.",
    cueAbove: "Your legs stay stiff, so your arm does all the work. Bend your knees before you shoot.",
  },
  elbowSet: {
    label: "Elbow bend", unit: "°", phase: "set point", ideal: [82, 102], tol: 30, weight: 1.0,
    views: { side: 1, "45": .85, front: .9 },
    cueGood: "Your elbow makes a clean L before you shoot.",
    cueBelow: "Your elbow folds up too tight. Open it to an L shape before you shoot.",
    cueAbove: "Your elbow is too open before you shoot. Bend it to an L shape so you have some spring.",
  },
  elbowFlare: {
    label: "Elbow under the ball", unit: "%", phase: "set point", ideal: [0, 11], tol: 18, weight: 1.15,
    views: { side: .35, "45": .7, front: 1 },
    cueGood: "Your elbow is right under the ball.",
    cueBelow: "Your elbow is right under the ball.",
    cueAbove: "Your elbow sticks out to the side. Tuck it under the ball, pointed at the rim.",
  },
  setHeight: {
    label: "Starting height", unit: "t", phase: "set point", ideal: [-0.02, 0.7], tol: 0.45, weight: 0.85,
    goodAbove: true,   // higher than the band is GOOD, not a flaw
    views: { side: 1, "45": .8, front: .55 },
    cueGood: "You start the shot up by your forehead. Quick and hard to block.",
    cueBelow: "You start the shot too low. Bring the ball up to your forehead first.",
    cueAbove: "You start the shot nice and high.",
  },
  releaseArc: {
    // The forearm's angle, which is what a camera on the body can see (not the ball).
    // 46 to 56 was tuned on tall clips before the frame's shape was corrected for;
    // 61 to 70 is that same forearm measured in true degrees.
    label: "Shot arc", unit: "°", phase: "release", ideal: [61, 70], tol: 16, weight: 1.2,
    views: { side: 1, "45": .7, front: .3 },
    cueGood: "Great arc. High and soft.",
    cueBelow: "Your shot is flat. Shoot up, not out, so the ball drops into the rim.",
    cueAbove: "Your shot goes up too steep. Aim a little more toward the rim.",
  },
  followThru: {
    label: "Follow-through", unit: "°", phase: "follow-through", ideal: [156, 178], tol: 36, weight: 1.0,
    views: { side: 1, "45": .85, front: .8 },
    cueGood: "Your arm finishes long and stays up. Do that every time.",
    cueBelow: "You pull your arm back too soon. Reach for the rim and hold it until the ball lands.",
    cueAbove: "Your arm finishes long and straight.",
  },
  balance: {
    label: "Balance (shoulders level)", unit: "°", phase: "release", ideal: [0, 6], tol: 14, weight: 0.95,
    views: { side: .6, "45": .85, front: 1 },
    cueGood: "Your shoulders stay level.",
    cueBelow: "Your shoulders stay level.",
    cueAbove: "You lean as you shoot. Keep your shoulders level.",
  },
  base: {
    label: "Stance width", unit: "×", phase: "dip", ideal: [0.9, 1.4], tol: 0.6, weight: 0.7,
    views: { side: .5, "45": .8, front: 1 },
    cueGood: "Your feet are about shoulder width. Good base.",
    cueBelow: "Your feet are too close together. Set them about as wide as your shoulders.",
    cueAbove: "Your feet are too far apart. Bring them in to about shoulder width.",
  },
  drift: {
    label: "Straight up & down", unit: "sw", phase: "landing", ideal: [0, 0.35], tol: 0.6, weight: 0.85,
    views: { side: 1, "45": .8, front: .8 },
    cueGood: "You land where you started. Good balance.",
    cueBelow: "You land where you started.",
    cueAbove: "You drift as you shoot. Jump straight up and land in the same spot.",
  },
};

function bandScore(v, [lo, hi], tol) {
  if (v == null) return null;
  if (v >= lo && v <= hi) return 100;
  const d = v < lo ? lo - v : v - hi;
  return Math.max(0, Math.round(100 * (1 - d / tol)));
}
const ARC_WIN = 0.1;   // seconds after the hand reaches the top
const statusOf = (s) => s >= 80 ? "good" : s >= 55 ? "warn" : "bad";

/* ---------------- phase detection ---------------- */
function detectPhases(frames, hand) {
  const S = hand === "right"
    ? { SHO: LM.R_SHO, ELB: LM.R_ELB, WRI: LM.R_WRI, HIP: LM.R_HIP, KNE: LM.R_KNE, ANK: LM.R_ANK, IDX: LM.R_INDEX, EYE: LM.R_EYE }
    : { SHO: LM.L_SHO, ELB: LM.L_ELB, WRI: LM.L_WRI, HIP: LM.L_HIP, KNE: LM.L_KNE, ANK: LM.L_ANK, IDX: LM.L_INDEX, EYE: LM.L_EYE };

  const wristY = smooth(frames.map(f => { const w = ipt(f, S.WRI); return w ? w.y : null; }));
  // Steadied against the pictures within 0.07 s, so one bad picture cannot move the dip or the set.
  const elbowAng = steadyLine(frames, frames.map(f => jointAngle(f, S.SHO, S.ELB, S.WRI)));
  const kneeAng = steadyLine(frames, frames.map(f => jointAngle(f, S.HIP, S.KNE, S.ANK)));

  // release ≈ highest wrist (min screen y)
  let releaseIdx = 0, minY = Infinity;
  wristY.forEach((y, i) => { if (y != null && y < minY) { minY = y; releaseIdx = i; } });

  // dip ≈ most-bent knee before release (fallback: lowest wrist before release)
  let dipIdx = 0, best = Infinity;
  for (let i = 0; i < releaseIdx; i++) { const k = kneeAng[i]; if (k != null && k < best) { best = k; dipIdx = i; } }
  if (best === Infinity) { let mY = -Infinity; for (let i = 0; i < releaseIdx; i++) if (wristY[i] != null && wristY[i] > mY) { mY = wristY[i]; dipIdx = i; } }

  // set ≈ most-flexed elbow between dip and release
  let setIdx = Math.round((dipIdx + releaseIdx) / 2), eb = Infinity;
  for (let i = dipIdx; i <= releaseIdx; i++) { const e = elbowAng[i]; if (e != null && e < eb) { eb = e; setIdx = i; } }

  // follow ≈ most-extended elbow shortly after release
  let followIdx = Math.min(frames.length - 1, releaseIdx + 3), ee = -Infinity;
  for (let i = releaseIdx; i <= Math.min(frames.length - 1, releaseIdx + 8); i++) { const e = elbowAng[i]; if (e != null && e > ee) { ee = e; followIdx = i; } }

  // plausibility: a real shot has the wrist below at the dip, then rising clearly
  // to a release after it. Non-shots collapse all phases to frame 0.
  // Rise is measured from the lowest the hand was before the release, not from the
  // knee bend: a one-motion shooter's hand is already on its way up by then.
  const before = wristY.slice(0, releaseIdx).filter(y => y != null);
  const rose = before.length ? Math.max(...before) - wristY[releaseIdx] : 0;
  const wristFrames = wristY.filter(y => y != null).length;
  const plausible = releaseIdx > dipIdx + 1 && rose > 0.12 && wristFrames >= 6;

  return { S, dipIdx, setIdx, releaseIdx, followIdx, plausible };
}

/* ================= main ================= */
export function analyzeShot(rawFrames, opts = {}) {
  const frames = squareUp(rawFrames, opts.aspect ?? rawFrames.aspect);
  let view = opts.view || "side";
  if (view === "auto") view = detectView(frames, opts.lastView) || "side";
  const valid = frames.filter(f => f.lm);
  if (valid.length < 6)
    return { ok: false, reason: "I couldn't see a full body clearly. Get your whole body in frame, well lit, and try again." };

  const hand = detectHand(frames, opts.hand || "auto");
  const ph = detectPhases(frames, hand);
  // Seen, but the hands were not: say that, it is something the player can fix.
  const hands = valid.filter(f => ipt(f, LM.L_WRI) || ipt(f, LM.R_WRI)).length / valid.length;
  if (!ph.plausible && hands < 0.5)
    return { ok: false, reason: "I could see you, but not your hands. Film from the side, with your shooting arm toward the phone." };
  if (!ph.plausible)
    return { ok: false, reason: "I tracked your body but couldn't read a clean shooting motion. Go side-on with your whole body in frame, nobody else in the picture, and take one shot per clip." };
  const { S, dipIdx, setIdx, releaseIdx, followIdx } = ph;
  const F = (i) => frames[i] || {};
  const dip = F(dipIdx), set = F(setIdx), rel = F(releaseIdx), fol = F(followIdx);

  // normalizers (image space)
  const seenSep = (f) => dist(ipt(f, LM.L_SHO), ipt(f, LM.R_SHO));
  const shoulderSep = trueShoulderWidth(set) || trueShoulderWidth(rel) || trueShoulderWidth(dip)
    || Math.max(seenSep(rel) || 0, seenSep(set) || 0, 0.12);
  // Side to side things (elbow flare, level shoulders, stance width) cannot be
  // seen from straight side-on. Leave them out rather than score a guess.
  const sideOn = view === "side";
  const torso = (() => {
    const sm = mid(ipt(set, LM.L_SHO), ipt(set, LM.R_SHO));
    const hm = mid(ipt(set, LM.L_HIP), ipt(set, LM.R_HIP));
    return (sm && hm) ? Math.abs(sm.y - hm.y) || 0.25 : 0.25;
  })();

  const raw = {};

  // 1 knee load, 2 elbow set, and further down 5 arc and 6 follow-through
  // Only when the player really stands side-on: "Side-on" picked in Settings while the
  // phone sits at an angle would squash every flat angle.
  const flat = sideOn && (detectView(frames, "side") || "side") === "side" ? steady(frames) : null;
  const bend = (a, b, c) => flat.map(f => angle2(ipt(f, a), ipt(f, b), ipt(f, c)));
  const knees = flat && bend(S.HIP, S.KNE, S.ANK), elbows = flat && bend(S.SHO, S.ELB, S.WRI);
  // A shot folds the elbow, then straightens it. Going up for a rebound does not: the arm
  // stays long all the way. Real shots fold to about 100 degrees or tighter, so only a
  // clear reach (over 125) is refused. A wave can sit just above a real shot, and losing a
  // real shot is worse than one extra row, so that one is scored with a way to remove it.
  // Judged over the second before the hand first got to the top, not before its highest
  // moment: a held follow-through creeps up a little, and that is only a straight arm.
  // And only with enough pictures: on a slow phone the fold can fall between two of them,
  // and then nothing is refused.
  let fold = null, top = releaseIdx;
  if (flat) {
    const ys = flat.slice(0, releaseIdx + 1).map(f => ipt(f, S.WRI)?.y ?? null);   // steadied: one bad picture must not end the hold
    const seen = ys.filter(y => y != null);           // the hand can be hidden at the very top, or all the way up
    const peak = ys[releaseIdx] ?? Math.min(...seen), low = Math.max(...seen);
    const topLine = peak + (low - peak) * 0.12;
    let up = releaseIdx, first = releaseIdx;   // up: start of this hold. first: the first time up there, in case the hand sagged and rose again
    for (let i = releaseIdx, held = true; i >= 0; i--) {
      if (ys[i] == null) continue;
      if (ys[i] > topLine) { held = false; continue; }
      first = i; if (held) up = i;
    }
    const t1 = frames[up].t, near = [];
    // the held finish is left out of the bends too, or its straight arm waters them down
    while (up < top && frames[top].t - t1 > 0.1) top--;
    // Slow motion stretches that second, so the look back goes on for as long as the hand
    // is still up above the shoulder.
    const raised = (i) => { const w = ipt(flat[i], S.WRI), s = ipt(flat[i], S.SHO); return !!(w && s && w.y < s.y); };
    for (let i = releaseIdx, rising = true; i >= 0; i--) {
      const soon = frames[first].t - frames[i].t <= 1;
      rising = rising && (soon || raised(i));
      if (!soon && !rising) break;
      if (elbows[i] != null) near.push(elbows[i]);
    }
    if (near.length >= 18) fold = Math.min(...near);
    if (fold > 125)
      return { ok: false, reason: "That looked like a reach, not a shot. Take a shot and I will score it." };
  }
  raw.kneeLoad = (flat && atPart(knees.slice(0, top), 0.05)) ?? jointAngle(dip, S.HIP, S.KNE, S.ANK);
  raw.elbowSet = (flat && atPart(elbows.slice(Math.min(dipIdx, top), top + 1), 0.1)) ?? jointAngle(set, S.SHO, S.ELB, S.WRI);
  // 3 elbow flare: how far the elbow sits outside the shoulder→wrist line, % of shoulder width.
  // Turned 45°, a good elbow is in FRONT of that line, so measure along the shoulders in 3D.
  const L3 = wpt(set, LM.L_SHO), R3 = wpt(set, LM.R_SHO);
  if (!sideOn && L3 && R3) {
    const sh = wpt(set, S.SHO), wr = wpt(set, S.WRI), el = wpt(set, S.ELB);
    const L = L3, R = R3;
    const w = (L && R) ? Math.hypot(R.x - L.x, R.z - L.z) : 0;
    if (sh && wr && el && w > 0.05) {
      const across = (p) => ((p.x - sh.x) * (R.x - L.x) + (p.z - sh.z) * (R.z - L.z)) / w;
      const denom = wr.y - sh.y;
      const k = Math.abs(denom) > 0.02 ? Math.max(-1, Math.min(1, (el.y - sh.y) / denom)) : 0;
      raw.elbowFlare = Math.abs(across(el) - across(wr) * k) / w * 100;
    }
  } else if (!sideOn) {
    const sh = ipt(set, S.SHO), wr = ipt(set, S.WRI), el = ipt(set, S.ELB);
    if (sh && wr && el) {
      const denom = (wr.y - sh.y);
      const interpX = Math.abs(denom) > 1e-4 ? sh.x + (wr.x - sh.x) * ((el.y - sh.y) / denom) : sh.x;
      raw.elbowFlare = Math.abs(el.x - interpX) / shoulderSep * 100;
    }
  }
  // 4 set-point height (side): wrist above eye line, in torso-lengths
  {
    const eye = ipt(set, S.EYE) || ipt(set, LM.NOSE), wr = ipt(set, S.WRI);
    if (eye && wr) raw.setHeight = (eye.y - wr.y) / torso;
  }
  // 5 release arc (forearm elevation, averaged ±1 frame around release)
  {
    let s = 0, n = 0;
    for (let i = releaseIdx - 1; i <= releaseIdx + 1; i++) {
      const we = wpt(F(i), S.ELB), ww = wpt(F(i), S.WRI);
      const e = (!sideOn && we && ww)      // turned toward the camera: use depth too
        ? Math.atan2(we.y - ww.y, Math.hypot(ww.x - we.x, ww.z - we.z)) * 180 / Math.PI
        : elevation(ipt(F(i), S.ELB), ipt(F(i), S.WRI));
      if (e != null) { s += e; n++; }
    }
    if (n) raw.releaseArc = s / n;
  }
  // 6 follow-through extension
  raw.followThru = jointAngle(fol, S.SHO, S.ELB, S.WRI);
  if (flat) {
    // Both are read over the time the hand is up, not in one frame.
    const up = [], top = ipt(flat[releaseIdx], S.WRI), t0 = frames[releaseIdx].t;
    for (let i = releaseIdx; i < flat.length && frames[i].t - t0 <= 0.5; i++) {
      const w = ipt(flat[i], S.WRI);
      if (w && top && w.y < top.y + torso * 0.4) up.push(i);
    }
    const long = atPart(up.map(i => elbows[i]), 0.75);
    if (long != null) raw.followThru = long;
    // The whole arm, shoulder to hand, is a longer line than the forearm, so it wobbles
    // less. In a finished shot the forearm sits about 5 degrees above it.
    const line = median(up.filter(i => frames[i].t - t0 <= ARC_WIN).map(i => elevation(ipt(flat[i], S.SHO), ipt(flat[i], S.WRI))));
    if (line != null) raw.releaseArc = line + 5;
  }
  // 7 balance — shoulder tilt at release
  if (!sideOn) {
    const ls = ipt(rel, LM.L_SHO), rs = ipt(rel, LM.R_SHO);
    if (ls && rs) raw.balance = Math.asin(Math.min(1, Math.abs(rs.y - ls.y) / shoulderSep)) * 180 / Math.PI;
  }
  // 8 stance width
  if (!sideOn) {
    const aw = dist(ipt(dip, LM.L_ANK), ipt(dip, LM.R_ANK));
    const sw = seenSep(dip);      // both foreshorten together, so the ratio holds when turned
    if (aw && sw) raw.base = aw / sw;
  }
  // 9 drift — ankle-midpoint move from dip to LANDING, in shoulder-widths.
  // Landing is searched only within a window after release, so end-of-clip
  // walk-off (rebounding, lowering the phone) isn't mislabeled as a fade.
  {
    const aDip = mid(ipt(dip, LM.L_ANK), ipt(dip, LM.R_ANK));
    const landWin = Math.min(frames.length - 1, releaseIdx + 24);
    let aEnd = null;
    for (let i = landWin; i >= releaseIdx; i--) {
      const a = mid(ipt(F(i), LM.L_ANK), ipt(F(i), LM.R_ANK));
      if (a) { aEnd = a; break; }
    }
    if (aDip && aEnd) raw.drift = Math.abs(aEnd.x - aDip.x) / shoulderSep;
  }

  /* ---- score ---- */
  const metrics = [];
  let wSum = 0, wScore = 0;
  for (const key of Object.keys(RUBRIC)) {
    const r = RUBRIC[key];
    const v = raw[key];
    let score = v == null ? null : bandScore(v, r.ideal, r.tol);
    if (score == null) continue;
    if (r.goodAbove && v > r.ideal[1]) score = 100;   // above-band is good for this metric
    const status = statusOf(score);
    const below = v < r.ideal[0], above = v > r.ideal[1];
    const cue = status === "good" ? r.cueGood : (below ? r.cueBelow : r.cueAbove);
    const conf = r.views[view] ?? 0.6;
    metrics.push({
      key, label: r.label, unit: r.unit, phase: r.phase,
      value: Math.round(v * 100) / 100, ideal: r.ideal, score, status, cue, dir: below ? "below" : above ? "above" : "",
      confidence: conf, lowConf: conf < 0.55, bestView: r.views.side >= r.views.front ? "side-on" : "front-on",
    });
    const w = r.weight * conf;
    wSum += w; wScore += w * score;
  }
  if (metrics.length < 3)
    return { ok: false, reason: "Not enough of your shooting motion was visible to score it. Get your whole body in frame, in good light, and try again." };

  const overall = Math.round(wScore / wSum);
  const ranked = [...metrics].sort((a, b) => (a.score - b.score) || (b.confidence - a.confidence));
  // Coach one thing at a time: keep the last shot's fix until it is good, or until
  // something else is clearly worse.
  const fixes = ranked.filter(m => m.status !== "good" && !m.lowConf);
  const kept = fixes.find(m => m.label === opts.lastFix);
  if (kept && kept.score - fixes[0].score <= 25) { fixes.splice(fixes.indexOf(kept), 1); fixes.unshift(kept); }
  const topFixes = fixes.slice(0, 3);
  const grade = overall >= 90 ? "Elite stroke" : overall >= 80 ? "Smooth shot"
    : overall >= 68 ? "Solid base" : overall >= 55 ? "Coming along" : "Let's build it";

  const legsSeen = metrics.some(m => m.key === "kneeLoad" || m.key === "base");
  return {
    ok: true, overall, grade, hand, view, legsSeen, unsure: (fold > 100 && overall < 75) || overall < 40,
    summary: buildSummary(overall, topFixes, metrics),
    phases: { dipIdx, setIdx, releaseIdx, followIdx },
    phaseTimes: { dip: dip.t, set: set.t, release: rel.t, follow: fol.t },
    metrics, topFixes, raw, frameCount: valid.length,
  };
}

function buildSummary(overall, topFixes, metrics) {
  const strong = metrics.filter(m => m.status === "good").sort((a, b) => b.score - a.score)[0];
  let s = overall >= 80 ? "That is a clean shot. "
    : overall >= 68 ? "Good base to build on. "
    : "There is a lot to gain here. ";
  if (strong) s += `Best part: **${strong.label.charAt(0).toLowerCase() + strong.label.slice(1)}**. `;
  s += topFixes.length ? "Work on this next: " + topFixes[0].cue : "Do the same thing again.";
  return s;
}

export { RUBRIC };
