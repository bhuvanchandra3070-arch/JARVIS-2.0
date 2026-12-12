"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { HandTracker, type TrackerStatus } from "@/lib/handTracker";
import { VisionSystem } from "@/lib/vision";
import { reply as jarvisReply, speak } from "@/lib/jarvis";

type CameraState = "off" | "starting" | "on" | "error";
type Pending = "shutdown" | "restart" | undefined;

const MODE_LABEL: Record<TrackerStatus["mode"], string> = {
  idle: "STANDBY",
  spin: "SPIN",
  zoom: "ZOOM",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getRecognition = (): any => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition;
};

function normalizeVoiceCommand(input: string, pending?: Pending): string {
  const q = input.trim().toLowerCase();
  if (pending && /^(అవును|సరే|చేయి)$/.test(q)) return "confirm";
  if (pending && /^(వద్దు|రద్దు|ఆపు)$/.test(q)) return "cancel shutdown";
  const aliases: [RegExp, string][] = [
    [/\b(?:volume|sound) penchu\b/i, "volume up"],
    [/\b(?:volume|sound) tagginchu\b/i, "volume down"],
    [/\b(?:computer|laptop|pc) lock che(?:y|yyi|yy)\b/i, "lock computer"],
    [/\b(youtube|google|notepad) open che(?:y|yyi|yy)\b/i, "open $1"],
    [/\b(?:screen ?shot|screenshot) teesuko\b/i, "take screenshot"],
    [/\b(restart|shutdown) che(?:y|yyi|yy)\b/i, "$1"],
    [/(?:వాల్యూమ్|సౌండ్).*(?:పెంచు|పెంచండి)/, "volume up"],
    [/(?:వాల్యూమ్|సౌండ్).*(?:తగ్గించు|తగ్గించండి)/, "volume down"],
    [/రీస్టార్ట్.*(?:చేయి|చేయండి|చెయ్యి)/, "restart"],
    [/షట్.?డౌన్.*(?:చేయి|చేయండి|చెయ్యి)/, "shutdown"],
    [/స్క్రీన్\s?షాట్.*(?:తీయి|తీసుకో|తీయండి)/, "take screenshot"],
    [/యూట్యూబ్.*(?:ఓపెన్|తెరువు)/, "open youtube"],
    [/(?:నోట్.?ప్యాడ్|నోట్స్).*(?:ఓపెన్|తెరువు)/, "open notepad"],
    [/(?:ల్యాప్‌టాప్|కంప్యూటర్|పీసీ).*(?:లాక్|లాక్ చేయి)/, "lock computer"],
    [/మినిమైజ్.*(?:అన్నీ|అల్)/, "minimize all"],
    [/బ్యాటరీ.*(?:చెప్పు|చెక్|స్థాయి)/, "battery"],
  ];
  for (const [pattern, replacement] of aliases) {
    if (pattern.test(q)) return q.replace(pattern, replacement);
  }
  return input;
}

export default function JarvisOrb() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const visionVideoRef = useRef<HTMLVideoElement>(null);
  const visionOverlayRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<OrbSceneApi | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const visionRef = useRef<VisionSystem | null>(null);
  const pendingRef = useRef<Pending>(undefined);
  const speakingRef = useRef(false);
  const wakeRef = useRef(false);

  const [camera, setCamera] = useState<CameraState>("off");
  const [status, setStatus] = useState<TrackerStatus>({ hands: 0, mode: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [vision, setVision] = useState<CameraState>("off");
  const [wake, setWake] = useState(false);
  const [chatProvider, setChatProvider] = useState<"ollama" | "gemini">("ollama");
  const [voiceLanguage, setVoiceLanguage] = useState("te-IN");

  const [jState, setJState] = useState<"standby" | "listening" | "speaking">("standby");
  const [jInput, setJInput] = useState("");
  const [jLog, setJLog] = useState<{ who: "you" | "jarvis"; text: string }[]>([
    { who: "jarvis", text: "Good day, sir. J.A.R.V.I.S. online. Type, tap MIC, or enable WAKE and say 'Jarvis'." },
  ]);

  /* ——— vision (camera object detection) ——— */

  const stopVision = useCallback(() => {
    visionRef.current?.stop();
    visionRef.current = null;
    setVision("off");
  }, []);

  const startVision = useCallback(async (): Promise<boolean> => {
    const video = visionVideoRef.current;
    const overlay = visionOverlayRef.current;
    if (!video || !overlay || visionRef.current) return !!visionRef.current;
    setVision("starting");
    const v = new VisionSystem(video, overlay);
    visionRef.current = v;
    try {
      await v.start();
      setVision("on");
      return true;
    } catch {
      v.stop();
      visionRef.current = null;
      setVision("error");
      return false;
    }
  }, []);

  /* ——— the brain: local commands → PC/phone server → chat fallback ——— */

  const ask = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const q = text.toLowerCase();
      setJLog((l) => [...l.slice(-5), { who: "you", text }]);

      let answer: string | null = null;

      if (/\breset (the )?view\b/.test(q)) {
        sceneRef.current?.resetView();
        answer = "View reset, sir.";
      } else if (/\bzoom in\b/.test(q)) {
        sceneRef.current?.zoomIn();
        answer = "Zooming in, sir.";
      } else if (/\bzoom out\b/.test(q)) {
        sceneRef.current?.zoomOut();
        answer = "Zooming out, sir.";
      } else if (/\b(start|enable|turn on|activate) (the )?(vision|eyes|camera view)\b/.test(q)) {
        answer = (await startVision()) ? "Vision online, sir." : "I couldn't start the camera, sir. Please allow access.";
      } else if (/\b(stop|disable|turn off|deactivate) (the )?(vision|eyes|camera view)\b/.test(q)) {
        stopVision();
        answer = "Vision offline, sir.";
      } else if (
        /\b(what|who)( do| can| am)? (you|i) (see|looking at|holding)\b|what('s| is) (in )?(front of|around)|describe (the |my )?(view|scene|room|surroundings)|look around/.test(
          q,
        )
      ) {
        if (visionRef.current) {
          answer = visionRef.current.describe();
        } else if (await startVision()) {
          await new Promise((r) => setTimeout(r, 1500)); // let the detector see a few frames
          const v = visionRef.current as VisionSystem | null;
          answer = v ? v.describe() : "Vision came online, but I lost it again, sir.";
        } else {
          answer = "My vision is offline and the camera wouldn't start, sir.";
        }
      } else {
        try {
          const res = await fetch("/api/command", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: normalizeVoiceCommand(text, pendingRef.current), pending: pendingRef.current }),
          });
          if (res.ok) {
            const data = (await res.json()) as { handled: boolean; message: string; pending?: Pending };
            pendingRef.current = data.pending;
            if (data.handled) answer = data.message;
          }
        } catch {
          /* server unreachable: fall through to chat */
        }
        if (answer === null) {
          try {
            const res = await fetch("/api/chat", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ text, provider: chatProvider }),
            });
            const data = (await res.json()) as { reply?: unknown; error?: unknown };
            if (res.ok && typeof data.reply === "string") {
              answer = data.reply;
            } else if (typeof data.error === "string") {
              answer = data.error;
            } else {
              answer = `${jarvisReply(text)} ${chatProvider === "ollama" ? "Ollama is offline; start the Ollama app for local AI replies." : "Cloud reply failed; check Jarvis settings."}`;
            }
          } catch {
            answer = `${jarvisReply(text)} ${chatProvider === "ollama" ? "Ollama is offline; start the Ollama app for local AI replies." : "Cloud reply failed; check Jarvis settings."}`;
          }
        }
      }

      const finalAnswer: string = answer ?? jarvisReply(text);
      setJLog((l) => [...l.slice(-5), { who: "jarvis", text: finalAnswer }]);
      speak(
        finalAnswer,
        () => {
          speakingRef.current = true;
          setJState("speaking");
        },
        () => {
          speakingRef.current = false;
          setJState(wakeRef.current ? "listening" : "standby");
        },
      );
    },
    [chatProvider, startVision, stopVision],
  );

  /* ——— one-shot mic ——— */

  const listen = useCallback(() => {
    const Rec = getRecognition();
    if (!Rec) {
      setJLog((l) => [
        ...l.slice(-5),
        { who: "jarvis", text: "Voice input isn't supported in this browser, sir. Chrome or Edge will work." },
      ]);
      return;
    }
    const r = new Rec();
    r.lang = voiceLanguage;
    r.onstart = () => setJState("listening");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => void ask(e.results[0][0].transcript);
    r.onerror = () => setJState("standby");
    r.onend = () => setJState((s) => (s === "listening" ? "standby" : s));
    r.start();
  }, [ask, voiceLanguage]);

  /* ——— always-listening wake word ("Jarvis, ...") ——— */

  useEffect(() => {
    wakeRef.current = wake;
    if (!wake) return;
    const Rec = getRecognition();
    if (!Rec) {
      setWake(false);
      return;
    }
    const r = new Rec();
    r.lang = voiceLanguage;
    r.continuous = true;
    r.interimResults = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => {
      if (speakingRef.current) return; // don't react to Jarvis's own voice
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const t: string = e.results[i][0].transcript.trim();
        // Needs the wake word, except when a shutdown/restart confirmation is waiting.
        if (/\bjarvis\b|\bjervis\b|\bservice\b|జార్విస్/i.test(t) || pendingRef.current) {
          void ask(t.replace(/\b(hey |ok |okay )?(jarvis|jervis)\b[,]?/i, ""));
        }
      }
    };
    r.onend = () => {
      if (wakeRef.current) {
        try {
          r.start();
        } catch {
          /* already started */
        }
      }
    };
    r.onerror = () => {};
    try {
      r.start();
      setJState("listening");
    } catch {
      /* ignore */
    }
    return () => {
      wakeRef.current = false;
      r.onend = null;
      try {
        r.stop();
      } catch {
        /* ignore */
      }
      setJState("standby");
    };
  }, [wake, ask, voiceLanguage]);

  /* ——— orb scene + gestures ——— */

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = createOrbScene(container);
    sceneRef.current = scene;
    return () => {
      trackerRef.current?.stop();
      trackerRef.current = null;
      visionRef.current?.stop();
      visionRef.current = null;
      window.speechSynthesis?.cancel();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  const stopGestures = useCallback(() => {
    trackerRef.current?.stop();
    trackerRef.current = null;
    setCamera("off");
    setStatus({ hands: 0, mode: "idle" });
  }, []);

  const startGestures = useCallback(async () => {
    const video = videoRef.current;
    const overlay = overlayRef.current;
    if (!video || !overlay || trackerRef.current) return;

    setCamera("starting");
    setError(null);

    const tracker = new HandTracker(video, overlay, {
      onRotate: (dt, dp) => sceneRef.current?.rotateBy(dt, dp),
      onZoom: (factor) => sceneRef.current?.zoomBy(factor),
      onStatus: setStatus,
    });
    trackerRef.current = tracker;

    try {
      await tracker.start();
      setCamera("on");
    } catch (err) {
      trackerRef.current = null;
      tracker.stop();
      setCamera("error");
      setError(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "CAMERA ACCESS DENIED"
          : "TRACKING INIT FAILED",
      );
    }
  }, []);

  const toggleGestures = useCallback(() => {
    if (trackerRef.current) stopGestures();
    else void startGestures();
  }, [startGestures, stopGestures]);

  const toggleVision = useCallback(() => {
    if (visionRef.current) stopVision();
    else void startVision();
  }, [startVision, stopVision]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      switch (e.key) {
        case "+":
        case "=":
          sceneRef.current?.zoomIn();
          break;
        case "-":
        case "_":
          sceneRef.current?.zoomOut();
          break;
        case "r":
        case "R":
          sceneRef.current?.resetView();
          break;
        case "g":
        case "G":
          toggleGestures();
          break;
        case "v":
        case "V":
          toggleVision();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleGestures, toggleVision]);

  const cameraOn = camera === "on";
  const visionOn = vision === "on";

  return (
    <>
      <div ref={containerRef} className="orb-root" />

      <div className="overlay-vignette" />
      <div className="overlay-grain" />
      <div className="overlay-scanlines" />

      <div className="hud hud-title">J.A.R.V.I.S.</div>

      <div className={`hud hud-jarvis ${jState}`}>
        <div className="jarvis-state">
          {jState === "listening" ? "LISTENING" : jState === "speaking" ? "SPEAKING" : "STANDBY"}
          {wake ? " · WAKE WORD ON" : ""}
        </div>
        <div className="jarvis-log">
          {jLog.map((m, i) => (
            <div key={i} className={`jarvis-msg ${m.who}`}>
              <span className="who">{m.who === "you" ? "YOU" : "JARVIS"}</span> {m.text}
            </div>
          ))}
        </div>
        <form
          className="jarvis-form"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(jInput);
            setJInput("");
          }}
        >
          <input
            value={jInput}
            onChange={(e) => setJInput(e.target.value)}
            placeholder="Ask Jarvis…"
            aria-label="Ask Jarvis"
          />
          <button type="submit" className="hud-btn">SEND</button>
          <button type="button" className="hud-btn" onClick={listen} aria-label="Speak to Jarvis">
            MIC
          </button>
        </form>
        <div className="jarvis-form jarvis-provider" aria-label="Chat model">
          <span>MODEL</span>
          <button type="button" className="hud-btn" aria-pressed={chatProvider === "ollama"} onClick={() => setChatProvider("ollama")}>
            LOCAL · OLLAMA
          </button>
          <button
            type="button"
            className="hud-btn"
            aria-pressed={chatProvider === "gemini"}
            onClick={() => {
              if (chatProvider === "gemini") return;
              const confirmed = window.confirm("Enable Google Gemini cloud chat? Your chat messages will be sent to Google. Free-tier data may be used to improve Google products. PC and phone commands remain local. Continue?");
              if (confirmed) setChatProvider("gemini");
            }}
          >
            GOOGLE · GEMINI
          </button>
        </div>
        <div className="jarvis-form jarvis-provider">
          <label htmlFor="jarvis-voice-language">VOICE</label>
          <select id="jarvis-voice-language" className="hud-select" value={voiceLanguage} onChange={(e) => setVoiceLanguage(e.target.value)}>
            <option value="te-IN">TELUGU</option>
            <option value="en-US">ENGLISH</option>
          </select>
        </div>
        <div className="jarvis-form">
          <button type="button" className="hud-btn" aria-pressed={wake} onClick={() => setWake((w) => !w)}>
            {wake ? "WAKE ON" : "WAKE OFF"}
          </button>
        </div>
      </div>

      <div className="hud hud-hint">
        <div>
          <span className="key">DRAG</span> spin&nbsp;&nbsp;
          <span className="key">SCROLL</span> zoom
        </div>
        {cameraOn ? (
          <div>
            <span className="key">PINCH + MOVE</span> spin&nbsp;&nbsp;
            <span className="key">PINCH BOTH HANDS ± SPREAD</span> zoom
          </div>
        ) : (
          <div>
            <span className="key">G</span> gestures&nbsp;&nbsp;
            <span className="key">V</span> vision&nbsp;&nbsp;
            <span className="key">R</span> reset&nbsp;&nbsp;
            <span className="key">+/−</span> zoom
          </div>
        )}
      </div>

      <div className="hud hud-controls">
        <div className={`camera-panel${visionOn ? " visible" : ""}`}>
          <video ref={visionVideoRef} muted playsInline className="camera-video" />
          <canvas ref={visionOverlayRef} width={208} height={156} className="camera-overlay" />
          <div className="camera-status">VISION · OBJECT DETECTION</div>
        </div>

        <div className={`camera-panel${cameraOn ? " visible" : ""}`}>
          {/* Mirrored preview so it behaves like a mirror */}
          <video ref={videoRef} muted playsInline className="camera-video" />
          <canvas ref={overlayRef} width={208} height={156} className="camera-overlay" />
          <div className="camera-status">
            {status.hands > 0
              ? `${status.hands} HAND${status.hands > 1 ? "S" : ""} · ${MODE_LABEL[status.mode]}`
              : "SHOW HANDS"}
          </div>
        </div>

        {error && <div className="hud-error">{error}</div>}
        {vision === "error" && <div className="hud-error">VISION CAMERA FAILED</div>}

        <div className="hud-row">
          <button
            type="button"
            className="hud-btn"
            aria-pressed={visionOn}
            onClick={toggleVision}
            disabled={vision === "starting"}
          >
            {vision === "starting" ? "STARTING…" : visionOn ? "VISION ON" : "VISION OFF"}
          </button>
          <button
            type="button"
            className="hud-btn"
            aria-pressed={cameraOn}
            onClick={toggleGestures}
            disabled={camera === "starting"}
          >
            {camera === "starting" ? "INITIALIZING…" : cameraOn ? "GESTURES ON" : "GESTURES OFF"}
          </button>
        </div>
        <div className="hud-row">
          <button type="button" className="hud-btn" onClick={() => sceneRef.current?.zoomIn()} aria-label="Zoom in">
            +
          </button>
          <button type="button" className="hud-btn" onClick={() => sceneRef.current?.zoomOut()} aria-label="Zoom out">
            −
          </button>
          <button type="button" className="hud-btn" onClick={() => sceneRef.current?.resetView()}>
            RESET
          </button>
        </div>
      </div>
    </>
  );
}

