/**
 * Server-side command executor. Runs on YOUR machine (the one running `npm run dev`).
 *
 * Safety model:
 *  - Only a fixed allowlist of actions exists. There is no "run arbitrary shell" path.
 *  - Every child process is started with execFile + an argument array (no shell string
 *    building), and user-supplied values (phone numbers, search text) are validated/encoded.
 *  - Shutdown / restart need a spoken confirmation and run with a 15 s abort window.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const exec = promisify(execFile);

export type CommandResult = { handled: boolean; message: string; pending?: "shutdown" | "restart" };

const IS_WIN = process.platform === "win32";
const ADB = process.env.ADB_PATH || "adb";

/* ——— allowlists ——— */

const PC_APPS: Record<string, string> = {
  notepad: "notepad",
  calculator: "calc",
  calc: "calc",
  chrome: "chrome",
  "google chrome": "chrome",
  edge: "msedge",
  "microsoft edge": "msedge",
  "vs code": "code",
  "visual studio code": "code",
  explorer: "explorer",
  "file explorer": "explorer",
  files: "explorer",
  spotify: "spotify:",
  whatsapp: "whatsapp:",
  settings: "ms-settings:",
  "task manager": "taskmgr",
  paint: "mspaint",
  "command prompt": "cmd",
  terminal: "wt",
  word: "winword",
  excel: "excel",
  powerpoint: "powerpnt",
  camera: "microsoft.windows.camera:",
  "snipping tool": "snippingtool",
};

const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com",
  google: "https://www.google.com",
  gmail: "https://mail.google.com",
  github: "https://github.com",
  maps: "https://maps.google.com",
  netflix: "https://www.netflix.com",
  claude: "https://claude.ai",
  "whatsapp web": "https://web.whatsapp.com",
  linkedin: "https://www.linkedin.com",
  twitter: "https://x.com",
  instagram: "https://www.instagram.com",
};

const PHONE_APPS: Record<string, string> = {
  whatsapp: "com.whatsapp",
  youtube: "com.google.android.youtube",
  chrome: "com.android.chrome",
  instagram: "com.instagram.android",
  spotify: "com.spotify.music",
  maps: "com.google.android.apps.maps",
  gmail: "com.google.android.gm",
  telegram: "org.telegram.messenger",
  photos: "com.google.android.apps.photos",
  "play store": "com.android.vending",
};

/* ——— helpers ——— */

const ps = (script: string) =>
  exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 15000 });

/** Open a URL or URI with the default handler without any shell parsing. */
const openUri = (uri: string) => exec("rundll32.exe", ["url.dll,FileProtocolHandler", uri]);

const startApp = (target: string) =>
  exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Start-Process -FilePath '${target.replace(/'/g, "''")}'`,
    ],
    { timeout: 15000 },
  );

const adb = (...args: string[]) => exec(ADB, args, { timeout: 15000 });
const adbShell = (...args: string[]) => adb("shell", ...args);

async function phoneReady(): Promise<string | null> {
  try {
    const { stdout } = await adb("devices");
    const lines = stdout.split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
    if (lines.some((l) => l.endsWith("\tdevice"))) return null;
    if (lines.some((l) => l.endsWith("\tunauthorized")))
      return "Your phone is asking for USB debugging permission, sir. Please approve it on the screen.";
    return "I can't see your phone, sir. Connect it by USB with USB debugging enabled.";
  } catch {
    return "ADB isn't installed or isn't on the PATH, sir. Install Android platform-tools; the README explains how.";
  }
}

const safeQuery = (s: string) => encodeURIComponent(s.slice(0, 120));
const SAFE_URL = /^https?:\/\/[A-Za-z0-9._~:/?=%#+-]+$/;
const cleanNumber = (s: string) => {
  const n = s.replace(/[^\d+]/g, "");
  return /^\+?\d{5,15}$/.test(n) ? n : null;
};

function normalise(raw: string) {
  let t = raw.toLowerCase().trim();
  t = t.replace(/[.,!?]/g, " ");
  t = t.replace(/\b(hey |ok |okay )?jarvis\b/g, " ");
  t = t.replace(/\b(please|can you|could you|would you|will you|i want you to|i want to|kindly)\b/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

/* ——— main entry ——— */

export async function runCommand(raw: string, pending?: string): Promise<CommandResult> {
  const original = raw.trim().slice(0, 200);
  let t = normalise(original);

  // Confirmation flow for dangerous actions
  if (pending && /^(confirm|yes|do it|proceed|go ahead|affirmative)$/.test(t)) {
    if (!IS_WIN) return { handled: true, message: "That action is only available on Windows, sir." };
    if (pending === "shutdown") {
      await exec("shutdown.exe", ["/s", "/t", "15"]);
      return { handled: true, message: "Shutting down in fifteen seconds, sir. Say 'cancel shutdown' to abort." };
    }
    if (pending === "restart") {
      await exec("shutdown.exe", ["/r", "/t", "15"]);
      return { handled: true, message: "Restarting in fifteen seconds, sir. Say 'cancel shutdown' to abort." };
    }
  }
  if (/\bcancel (the )?(shutdown|restart)\b/.test(t)) {
    if (!IS_WIN) return { handled: true, message: "Nothing to cancel, sir." };
    try {
      await exec("shutdown.exe", ["/a"]);
      return { handled: true, message: "Shutdown aborted, sir." };
    } catch {
      return { handled: true, message: "There is no shutdown in progress, sir." };
    }
  }

  const toPhone = /\b(on |in )?(my |the )?(phone|mobile|android)\b/.test(t);
  if (toPhone) t = t.replace(/\b(on |in |to )?(my |the )?(phone|mobile|android)\b/g, " ").replace(/\s+/g, " ").trim();

  try {
    return toPhone ? await phoneCommand(t) : await pcCommand(t);
  } catch (err) {
    const msg = err instanceof Error ? err.message.split("\n")[0] : "unknown error";
    return { handled: true, message: `I ran into a problem, sir: ${msg.slice(0, 120)}` };
  }
}

/* ——— Windows ——— */

async function pcCommand(t: string): Promise<CommandResult> {
  const needWin = () => ({ handled: true, message: "PC control only works when this server runs on Windows, sir." });
  const m = (message: string): CommandResult => ({ handled: true, message });

  // search / media on the web
  let g: RegExpMatchArray | null;
  if ((g = t.match(/^(?:play|search youtube for|youtube search|search on youtube for) (.+?)(?: on youtube)?$/)) && !/^(music|song)$/.test(g[1])) {
    if (!IS_WIN) return needWin();
    await openUri(`https://www.youtube.com/results?search_query=${safeQuery(g[1])}`);
    return m(`Searching YouTube for ${g[1]}, sir.`);
  }
  if ((g = t.match(/^(?:search|google|look up|search for|search google for) (?:for )?(.+)$/))) {
    if (!IS_WIN) return needWin();
    await openUri(`https://www.google.com/search?q=${safeQuery(g[1])}`);
    return m(`Searching for ${g[1]}, sir.`);
  }

  // open <thing>
  if ((g = t.match(/^(?:open|launch|start|run) (?:the )?(.+?)(?: app| application)?$/))) {
    if (!IS_WIN) return needWin();
    const name = g[1].trim();
    if (PC_APPS[name]) {
      await startApp(PC_APPS[name]);
      return m(`Opening ${name}, sir.`);
    }
    if (SITES[name]) {
      await openUri(SITES[name]);
      return m(`Opening ${name}, sir.`);
    }
    return m(`I don't have "${name}" on my approved list, sir. You can add it in lib/commands.ts.`);
  }

  if (/\b(volume up|louder|turn (it )?up|increase (the )?volume)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`$w=New-Object -ComObject WScript.Shell; 1..5|%{$w.SendKeys([char]175)}`);
    return m("Volume increased, sir.");
  }
  if (/\b(volume down|quieter|turn (it )?down|decrease (the )?volume|lower (the )?volume)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`$w=New-Object -ComObject WScript.Shell; 1..5|%{$w.SendKeys([char]174)}`);
    return m("Volume lowered, sir.");
  }
  if (/\b(mute|unmute)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]173)`);
    return m("Done, sir.");
  }
  if (/\b(pause|resume|play) (the )?(music|media|song|video)\b|^(pause|resume)$/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]179)`);
    return m("Toggled playback, sir.");
  }
  if (/\bnext (track|song)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]176)`);
    return m("Skipping, sir.");
  }
  if (/\b(previous|last) (track|song)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject WScript.Shell).SendKeys([char]177)`);
    return m("Going back, sir.");
  }

  if (/\b(screenshot|screen shot|capture (the )?screen)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    const dir = path.join(os.homedir(), "Pictures", "Jarvis");
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `screen-${Date.now()}.png`);
    await ps(
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; ` +
        `$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); ` +
        `$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${file.replace(/'/g, "''")}')`,
    );
    return m("Screenshot saved to your Pictures, in the Jarvis folder, sir.");
  }

  if (/\block (the )?(screen|computer|pc|laptop|windows)?$|^lock$/.test(t)) {
    if (!IS_WIN) return needWin();
    await exec("rundll32.exe", ["user32.dll,LockWorkStation"]);
    return m("Locking the workstation, sir.");
  }
  if (/\b(minimi[sz]e (all|everything)|show (the )?desktop)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject Shell.Application).MinimizeAll()`);
    return m("Desktop cleared, sir.");
  }
  if (/\bclose (this |the )?(window|app)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    await ps(`(New-Object -ComObject WScript.Shell).SendKeys('%{F4}')`);
    return m("Closing the window, sir.");
  }
  if (/\b(battery)\b/.test(t)) {
    if (!IS_WIN) return needWin();
    const { stdout } = await ps(`(Get-CimInstance Win32_Battery | Select-Object -First 1).EstimatedChargeRemaining`);
    const pct = stdout.trim();
    return m(pct ? `Battery is at ${pct} percent, sir.` : "I can't find a battery, sir. This looks like a desktop.");
  }

  if (/\b(shut ?down|power off|turn off) (the )?(computer|pc|laptop|system|windows)\b|^shut ?down$/.test(t)) {
    if (!IS_WIN) return needWin();
    return { handled: true, pending: "shutdown", message: "You want me to shut down the computer, sir. Say 'confirm' to proceed." };
  }
  if (/\b(restart|reboot) (the )?(computer|pc|laptop|system|windows)?\b/.test(t) && /restart|reboot/.test(t) && !/app|window/.test(t)) {
    if (!IS_WIN) return needWin();
    return { handled: true, pending: "restart", message: "You want me to restart the computer, sir. Say 'confirm' to proceed." };
  }

  return { handled: false, message: "" };
}

/* ——— Android (via ADB) ——— */

async function phoneCommand(t: string): Promise<CommandResult> {
  const m = (message: string): CommandResult => ({ handled: true, message });
  const problem = await phoneReady();
  if (problem) return m(problem);

  const key = (code: number, times = 1) =>
    (async () => {
      for (let i = 0; i < times; i++) await adbShell("input", "keyevent", String(code));
    })();

  let g: RegExpMatchArray | null;

  if ((g = t.match(/^(?:call|dial|phone) ([\d\s+()-]+)$/))) {
    const n = cleanNumber(g[1]);
    if (!n) return m("That doesn't look like a valid number, sir.");
    await adbShell("am", "start", "-a", "android.intent.action.DIAL", "-d", `tel:${n}`);
    return m(`I've opened the dialer with ${n}, sir. Press call to connect.`);
  }
  if ((g = t.match(/^(?:search|google|look up|search for) (?:for )?(.+)$/))) {
    await adbShell("am", "start", "-a", "android.intent.action.VIEW", "-d", `https://www.google.com/search?q=${safeQuery(g[1])}`);
    return m(`Searching for ${g[1]} on your phone, sir.`);
  }
  if ((g = t.match(/^(?:play) (.+?)(?: on youtube)?$/))) {
    await adbShell("am", "start", "-a", "android.intent.action.VIEW", "-d", `https://www.youtube.com/results?search_query=${safeQuery(g[1])}`);
    return m(`Searching YouTube for ${g[1]} on your phone, sir.`);
  }
  if ((g = t.match(/^(?:open|launch|start) (?:the )?(.+?)(?: app)?$/))) {
    const name = g[1].trim();
    if (PHONE_APPS[name]) {
      await adbShell("monkey", "-p", PHONE_APPS[name], "-c", "android.intent.category.LAUNCHER", "1");
      return m(`Opening ${name} on your phone, sir.`);
    }
    if (name === "settings") {
      await adbShell("am", "start", "-a", "android.settings.SETTINGS");
      return m("Opening settings on your phone, sir.");
    }
    if (name === "camera") {
      await adbShell("am", "start", "-a", "android.media.action.STILL_IMAGE_CAMERA");
      return m("Opening the camera on your phone, sir.");
    }
    if (name === "dialer" || name === "phone") {
      await adbShell("am", "start", "-a", "android.intent.action.DIAL");
      return m("Opening the dialer, sir.");
    }
    if (SITES[name] && SAFE_URL.test(SITES[name])) {
      await adbShell("am", "start", "-a", "android.intent.action.VIEW", "-d", SITES[name]);
      return m(`Opening ${name} on your phone, sir.`);
    }
    return m(`I don't have "${name}" on my approved phone list, sir. You can add its package in lib/commands.ts.`);
  }

  if (/\bhome\b/.test(t)) { await key(3); return m("Going home, sir."); }
  if (/\bback\b/.test(t)) { await key(4); return m("Going back, sir."); }
  if (/\b(recent|recents|overview)\b/.test(t)) { await key(187); return m("Showing recent apps, sir."); }
  if (/\b(volume up|louder)\b/.test(t)) { await key(24, 3); return m("Phone volume up, sir."); }
  if (/\b(volume down|quieter)\b/.test(t)) { await key(25, 3); return m("Phone volume down, sir."); }
  if (/\bmute\b/.test(t)) { await key(164); return m("Phone muted, sir."); }
  if (/\b(pause|resume|play pause)\b/.test(t)) { await key(85); return m("Toggled playback on your phone, sir."); }
  if (/\b(next track|next song)\b/.test(t)) { await key(87); return m("Skipping, sir."); }
  if (/\block\b|\bsleep\b|\bscreen off\b/.test(t)) { await key(223); return m("Phone screen off, sir."); }
  if (/\b(wake|unlock|screen on)\b/.test(t)) {
    await key(224);
    await adbShell("input", "swipe", "540", "1800", "540", "600", "200");
    return m("Phone awake, sir. If it has a PIN, you'll need to enter it yourself.");
  }
  if (/\bscroll down\b/.test(t)) { await adbShell("input", "swipe", "540", "1500", "540", "600", "250"); return m("Scrolling down, sir."); }
  if (/\bscroll up\b/.test(t)) { await adbShell("input", "swipe", "540", "600", "540", "1500", "250"); return m("Scrolling up, sir."); }
  if (/\bwi-?fi\b/.test(t) && /\b(on|enable|off|disable)\b/.test(t)) {
    const on = /\b(on|enable)\b/.test(t);
    await adbShell("svc", "wifi", on ? "enable" : "disable");
    return m(`Wi-Fi ${on ? "enabled" : "disabled"}, sir.`);
  }
  if (/\bbattery\b/.test(t)) {
    const { stdout } = await adbShell("dumpsys", "battery");
    const lvl = stdout.match(/level:\s*(\d+)/)?.[1];
    return m(lvl ? `Your phone's battery is at ${lvl} percent, sir.` : "I couldn't read the phone battery, sir.");
  }
  if (/\b(screenshot|screen shot)\b/.test(t)) {
    const { stdout } = await exec(ADB, ["exec-out", "screencap", "-p"], { encoding: "buffer", maxBuffer: 40 * 1024 * 1024, timeout: 20000 });
    const dir = path.join(os.homedir(), "Pictures", "Jarvis");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `phone-${Date.now()}.png`), stdout);
    return m("Phone screenshot saved to your Pictures, in the Jarvis folder, sir.");
  }

  return m("I'm connected to your phone, sir, but I don't know that command yet.");
}

