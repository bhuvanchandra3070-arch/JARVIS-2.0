# J.A.R.V.I.S. Orb

A voice controlled Jarvis interface with a 3D orb, Windows commands, optional Android ADB control, camera object detection, and hand gestures.

## Run on Windows

Install a current Node.js LTS version (includes npm), open PowerShell in this folder, then run:

```powershell
npm install
npm run dev
```

Open `http://localhost:3000` in Chrome or Edge. The server binds to `127.0.0.1` so the command API stays on this PC. The public GitHub Pages address is a static preview; use the local server for Windows and Android controls.

## Voice and vision

- Press **MIC** for a single command, or turn **WAKE ON** on and say “Jarvis, …”.
- Press `V` or say “start vision” to start camera object detection. The browser will ask before using the camera; the model downloads on first use.
- Press `G` to enable hand gestures. Camera access is required.

## Windows commands

Open approved apps and websites, search Google or YouTube, adjust volume/media, take screenshots, lock the PC, minimize windows, or read the battery. Shutdown and restart require a spoken confirmation and include a 15 second cancellation window. Commands are an allowlist in `lib/commands.ts`; there is no arbitrary shell command feature.

## Android setup

Android only. Install platform-tools and enable USB debugging on the phone, connect it by USB, and accept the debugging prompt. Check the connection with `adb devices`. Set `ADB_PATH` if ADB is not on `PATH`. Calls open the dialer; you press Call yourself. iPhones are not supported.

## Limits

The assistant's chat responses are rule based until an LLM backend is connected. Camera detection recognizes common objects, not faces or fine details. Device control only works when this server runs locally on the Windows PC; it cannot run from the public GitHub Pages host.

## Credits

The orb and hand gesture engine are based on the MIT licensed ULTRON Orb UI by Sagar Tamang. See `LICENSE`.

