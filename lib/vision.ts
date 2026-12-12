import { FilesetResolver, ObjectDetector, type Detection } from "@mediapipe/tasks-vision";

const WASM_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";

export type Seen = { label: string; score: number };

/** Live object detection on the webcam ("what does Jarvis see"). Runs fully in the browser. */
export class VisionSystem {
  private detector: ObjectDetector | null = null;
  private stream: MediaStream | null = null;
  private raf = 0;
  private lastRun = 0;
  private lastDetections: Detection[] = [];
  private running = false;

  constructor(
    private video: HTMLVideoElement,
    private overlay: HTMLCanvasElement,
    private onSeen?: (seen: Seen[]) => void,
  ) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();

    const fileset = await FilesetResolver.forVisionTasks(WASM_CDN);
    const make = (delegate: "GPU" | "CPU") =>
      ObjectDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        scoreThreshold: 0.45,
        maxResults: 8,
      });
    try {
      this.detector = await make("GPU");
    } catch {
      this.detector = await make("CPU");
    }

    this.running = true;
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (!this.detector || this.video.readyState < 2) return;
      if (now - this.lastRun < 160) return; // ~6 fps keeps the orb smooth
      this.lastRun = now;
      const res = this.detector.detectForVideo(this.video, now);
      this.lastDetections = res.detections;
      this.draw();
      this.onSeen?.(this.current());
    };
    this.raf = requestAnimationFrame(loop);
  }

  private draw() {
    const c = this.overlay;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2;
    ctx.font = "11px 'Courier New', monospace";
    for (const d of this.lastDetections) {
      const b = d.boundingBox;
      const cat = d.categories[0];
      if (!b || !cat) continue;
      // The preview is mirrored by CSS, so mirror boxes the same way for natural feel.
      const x = (1 - (b.originX + b.width) / vw) * c.width;
      const y = (b.originY / vh) * c.height;
      const w = (b.width / vw) * c.width;
      const h = (b.height / vh) * c.height;
      ctx.strokeStyle = "#ffaa30";
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "rgba(20,10,0,0.75)";
      const label = `${cat.categoryName} ${Math.round(cat.score * 100)}%`;
      const tw = ctx.measureText(label).width + 6;
      ctx.fillRect(x, Math.max(0, y - 14), tw, 14);
      ctx.fillStyle = "#ffcc66";
      ctx.fillText(label, x + 3, Math.max(10, y - 3));
    }
  }

  current(): Seen[] {
    return this.lastDetections
      .map((d) => d.categories[0])
      .filter(Boolean)
      .map((c) => ({ label: c.categoryName, score: c.score }));
  }

  /** Natural-language description of what the camera currently sees. */
  describe(): string {
    const seen = this.current();
    if (seen.length === 0) return "I don't see anything distinct in view right now, sir.";
    const counts = new Map<string, number>();
    for (const s of seen) counts.set(s.label, (counts.get(s.label) ?? 0) + 1);
    const parts = [...counts.entries()].map(([label, n]) => {
      if (n === 1) return `a ${label}`;
      return `${n} ${label}${label.endsWith("s") ? "" : "s"}`;
    });
    const list =
      parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
    const people = counts.get("person");
    const extra = people ? (people > 1 ? " There is company, sir." : " I can see you, sir.") : "";
    return `I can see ${list}.${extra}`;
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.detector?.close();
    this.detector = null;
    this.lastDetections = [];
    this.overlay.getContext("2d")?.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }
}

