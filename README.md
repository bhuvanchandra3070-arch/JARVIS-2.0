# JARVIS 2.0

A single-page Jarvis assistant interface prototype. It has no external dependencies and runs as a static website.

## Run locally

Open `index.html` in a browser, or start a local web server from this folder:

```powershell
py -m http.server 8000
```

Then open `http://localhost:8000`.

## Current behavior

- Responsive one-screen dashboard
- Typed demo commands (`hello`, `what time is it?`)
- Optional browser speech recognition when the browser supports it
- No real assistant backend is connected yet; other commands are echoed as demo responses

## Publish with GitHub Pages

After the files are in a GitHub repository, enable GitHub Pages for the `main` branch and `/ (root)` in the repository's Pages settings. GitHub will provide the hosted URL.

