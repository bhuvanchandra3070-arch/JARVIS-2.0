/**
 * Rule-based fallback replies used when a configured language model is unavailable.
 */

const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

function greetingByHour(d: Date): string {
  const h = d.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export function reply(input: string, now: Date = new Date()): string {
  const q = input.trim().toLowerCase();
  if (!q) return "I'm listening, sir.";

  if (/\b(hello|hi|hey|jarvis|wake up|are you there)\b/.test(q)) {
    return pick([
      `${greetingByHour(now)}, sir. All systems are online and at your disposal.`,
      `At your service, sir. What shall we work on?`,
      `Welcome back, sir. Standing by.`,
    ]);
  }

  if (/\b(time)\b/.test(q)) {
    const t = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return `It is currently ${t}, sir.`;
  }

  if (/\b(date|day|today)\b/.test(q)) {
    const d = now.toLocaleDateString([], {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    return `Today is ${d}, sir.`;
  }

  if (/\b(who are you|your name|what are you)\b/.test(q)) {
    return "I am J.A.R.V.I.S., sir: Just A Rather Very Intelligent System. Your personal assistant.";
  }

  if (/\b(how are you|status|systems?|diagnostic)\b/.test(q)) {
    return "All systems are running at optimal capacity, sir. Power at one hundred percent, no anomalies detected.";
  }

  if (/\b(thank|thanks|good job|well done)\b/.test(q)) {
    return pick([
      "Always a pleasure, sir.",
      "Happy to be of service, sir.",
      "You're very welcome, sir.",
    ]);
  }

  if (/\b(joke|funny)\b/.test(q)) {
    return pick([
      "I would tell you a joke about UDP, sir, but you might not get it.",
      "Why do programmers prefer dark mode, sir? Because light attracts bugs.",
    ]);
  }

  if (/\b(help|what can you do|commands?)\b/.test(q)) {
    return "I can tell you the time and date, run a status check, or simply keep you company, sir. Say 'reset view' to recentre the orb.";
  }

  if (/\b(bye|goodbye|good night|shut down|sleep)\b/.test(q)) {
    return "Very good, sir. I'll be here when you need me.";
  }

  return pick([
    `I heard "${input.trim()}", sir. My AI model is offline, but I can still handle my approved device commands.`,
  ]);
}

/** Speak a line aloud with a calm, low voice (browser speech synthesis). */
export function speak(text: string, onStart?: () => void, onEnd?: () => void): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  const isTelugu = /[\u0C00-\u0C7F]/.test(text);
  const targetLanguage = isTelugu ? "te-IN" : "en-GB";
  const preferred = voices.find((v) => v.lang.toLowerCase() === targetLanguage.toLowerCase()) ??
    (isTelugu ? voices.find((v) => v.lang.toLowerCase().startsWith("te")) :
      voices.find((v) => /en-GB/i.test(v.lang) && /male|daniel|google uk english male/i.test(v.name)) ??
      voices.find((v) => /en-GB/i.test(v.lang)) ??
      voices.find((v) => /^en/i.test(v.lang)));
  if (preferred) u.voice = preferred;
  u.lang = preferred?.lang ?? targetLanguage;
  u.rate = 0.95;
  u.pitch = 0.85;
  u.onstart = () => onStart?.();
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  synth.speak(u);
}

