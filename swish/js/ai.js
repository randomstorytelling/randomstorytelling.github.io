// ai.js — the coach voice. Local-first (zero setup), with optional BYO Gemini.
// Feedback science: external/outcome cues, ONE highest-leverage cue at a time,
// silent when in-band, summarize at the end — never beep at every rep.
import { getSettings } from "./store.js?v=11";
import { getPersona, PRINCIPLES } from "./coaches.js?v=11";

/* The single most important thing to say right now (bandwidth feedback). */
export function primaryCue(report) {
  if (!report?.ok) return null;
  return report.topFixes[0]?.cue || "Nothing to fix. Do it again.";
}

/* The spoken line: the score, then the same fix the screen shows, word for word.
   A hands-free player only hears this, so it must never come from anywhere else. */
export function coachLine(report) {
  if (!report?.ok) return report?.reason || "";
  const fix = report.topFixes[0];
  return fix ? `${report.overall}. ${fix.cue}` : `${report.overall}. Nothing to fix. Do it again.`;
}

/* Optional: enrich with a conversational LLM line using a BYO Gemini key
   (browser-direct, free tier, never hits a server). Falls back to local. */
export async function enhanceCoach(report) {
  const { geminiKey, coach } = getSettings();
  if (!geminiKey || !report?.ok) return report.summary;

  const persona = getPersona(coach);
  const payload = {
    overall: report.overall,
    grade: report.grade,
    fixes: report.topFixes.map(f => ({ what: f.label, value: f.value + f.unit, cue: f.cue })),
    strengths: report.metrics.filter(m => m.status === "good").map(m => m.label),
  };
  const prompt =
`You are "${persona.name}", an elite basketball shooting coach archetype (${persona.role}). Coaching voice: ${persona.style}
Non-negotiables you believe: ${PRINCIPLES.slice(0, 4).join(" ")}
Given this shot-analysis JSON, write 2 short sentences in that archetype's voice.
Rules: praise one real strength, then give ONE external/outcome cue (talk about the rim and the ball flight, never anatomy jargon or degrees). Encouraging, specific, no lists, no emojis. Never name or imitate a real coach, player or brand.
JSON: ${JSON.stringify(payload)}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) });
    if (!res.ok) return report.summary;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || report.summary;
  } catch { return report.summary; }
}

/* Voice via Web Speech (no network). */
// iPhones only let a page talk after it has spoken once inside a tap, and the
// score arrives long after the tap. So the tap says nothing, quietly, first.
let primed = false;
export function primeVoice() {
  if (primed || !getSettings().voice || !("speechSynthesis" in window)) return;
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; window.speechSynthesis.speak(u); primed = true; } catch {}
}
export function speak(text) {
  if (!getSettings().voice) return;
  if (!("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.0; u.pitch = 1.0; u.volume = 1.0;
    window.speechSynthesis.speak(u);
  } catch {}
}
