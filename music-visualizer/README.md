# Pulse — a music visualizer

Colorful, bouncy, beat-reactive visuals for whatever you're playing. Four visual
modes (radiating bars, bursting particles, a wobbling orb, a beat tunnel), all
built with nothing but Canvas 2D and the Web Audio API — no build step, no
dependencies.

## Play

Open `index.html` in a browser (double-click it, or `open index.html`), or —
better, especially for the Spotify source below — serve the folder over
`http://localhost` and open it there. Any static file server works, e.g.:

```
cd music-visualizer
python3 -m http.server 8080
# then open http://localhost:8080
```

## Sound sources

Pick one from the sidebar:

1. **Demo** — three built-in generative tracks (Neon Pulse / Chill Wave /
   Retro Arcade), synthesized live in the browser from oscillators and noise.
   Real audio, real FFT analysis, zero setup. Start here.
2. **Your File** — pick any local audio file. Plays through real-time
   frequency analysis, same as the demo tracks.
3. **Mic / System Audio** — visualize *anything* playing through your
   speakers, including the Spotify desktop app: either let the page listen
   through your microphone, or (Chrome, most reliably) share a browser tab
   with the "share tab audio" box checked.
4. **Spotify** — shows what's currently playing in your Spotify account and
   syncs the visuals to it. See the honest caveat and setup steps below.

## About the Spotify integration

Spotify does not let any third-party web app read the actual audio stream a
user is playing — there's no API for that, by design (DRM). So "Spotify mode"
isn't literal audio analysis; it's real "now playing" data (track, artist,
album art, playback progress, and — when available — tempo/energy) driving a
simulated beat clock. It still feels genuinely connected: the visuals recolor
to match the album art and pulse in time with the track. For a true
audio-reactive visualization *of* your Spotify playback, use the **Mic /
System Audio** source instead while Spotify plays through your speakers.

### One-time setup (~2 minutes)

Spotify requires every app to register its own credentials — there's no way
around this without running a backend, which this project intentionally
doesn't have.

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
   and log in with your Spotify account.
2. Click **Create app**. Any name/description is fine.
3. Under **Redirect URIs**, add the exact URL you'll open this page from —
   e.g. `http://localhost:8080/` for local testing, or your GitHub Pages URL
   (e.g. `https://<you>.github.io/games/music-visualizer/`) once it's
   published. It must match exactly, including the trailing slash.
4. Save, then open the app and copy its **Client ID**.
5. In the app's UI here, click the **Spotify** source, paste the Client ID,
   and click **Connect to Spotify**. It's saved in this browser only —
   nothing is sent anywhere except Spotify's own servers.

Note: Spotify restricted a few endpoints (including audio tempo/energy data)
to apps with extended API access as of late 2024. If your app doesn't have
that access, tempo-synced beats gracefully fall back to a fixed, pleasant
pulse — the track info, album art, and color palette still work regardless.

## Controls

| Input | Action |
|---|---|
| `1` `2` `3` `4` | Switch visual mode (Bars / Particles / Orb / Tunnel) |
| `Space` | Play/pause (Demo and File sources) |
| `H` | Hide/show the UI for a clean screen |
| `F` | Fullscreen |

## How it works

- **Real audio sources** (Demo, Your File, Mic/System) run through a Web
  Audio `AnalyserNode`. Frequency bins are grouped into bands for the bar/orb
  shapes, and a simple adaptive-threshold onset detector on the bass band
  drives the "beat" pulses and particle bursts.
- **Demo tracks** are generated entirely in-browser: a look-ahead scheduler
  triggers synthesized kicks, snares, hi-hats, a filtered bassline, and an
  arpeggiated lead — real sound, so the analyser sees a real signal.
- **Spotify mode** polls `/me/player/currently-playing` every ~2.5s, derives
  a beat clock from the track's tempo (or a default) plus elapsed playback
  time, and samples the album art's dominant colors for the palette.

## Debug

Everything is plain global-scope JS across `js/spotify.js`, `js/synth.js`,
`js/visualizer.js`, and `js/main.js` — open devtools and poke at `App`,
`App.visualizer`, or `App.currentDriver` directly.
