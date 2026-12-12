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

- Press **MIC** for a single command, or turn **WAKE ON** on and say “Jarvis, …”. Voice input defaults to Telugu; choose **ENGLISH** in the Voice selector for English commands.
- The browser handles microphone recognition; its voice service may process audio outside the local model. Jarvis uses local speech synthesis for spoken replies when a matching system voice is installed.
- Press `V` or say “start vision” to start camera object detection. The browser will ask before using the camera; the model downloads on first use.
- Press `G` to enable hand gestures. Camera access is required.

## Local language model

Chat fallback uses Ollama locally at `127.0.0.1:11434`; the default model is `qwen3:4b-instruct`. Install/open the Ollama app, then run `ollama pull qwen3:4b-instruct` in PowerShell to download the model (about 2.5 GB). No sign-in or API key is needed for local use. Qwen3 supports Telugu among 100+ languages and dialects. Set `OLLAMA_MODEL` in `.env.local` if you use another installed model. Local Ollama is not exposed to the internet. If it is offline, Jarvis uses basic rule-based replies.

Google Gemini cloud chat is optional. Choose **GOOGLE · GEMINI** in Jarvis and accept the disclosure before any chat text is sent to Google. To configure it, create a Gemini API key in Google AI Studio, copy `.env.example` to `.env.local`, and set `GEMINI_API_KEY`; restart Jarvis afterward. Keep `.env.local` private. The default model is `gemini-3.8-flash`. Cloud mode can incur charges if your account exceeds its free quota. The LLMs have no tools and cannot run PC or phone commands; those commands stay on the local allowlisted server.

## Windows commands

Open approved apps and websites, search Google or YouTube, adjust volume/media, take screenshots, lock the PC, minimize windows, or read the battery. Shutdown and restart require a spoken confirmation and include a 15 second cancellation window. Commands are an allowlist in `lib/commands.ts`; there is no arbitrary shell command feature.

## Android setup

Android only. Install platform-tools and enable USB debugging on the phone, connect it by USB, and accept the debugging prompt. Check the connection with `adb devices`. Set `ADB_PATH` if ADB is not on `PATH`. Calls open the dialer; you press Call yourself. iPhones are not supported.

## Limits

Camera detection recognizes common objects, not faces or fine details. Device control only works when this server runs locally on the Windows PC; it cannot run from the public GitHub Pages host.

## Credits

The orb and hand gesture engine are based on the MIT licensed ULTRON Orb UI by Sagar Tamang. See `LICENSE`.

