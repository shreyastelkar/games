# Bloop 🫧

A desktop made of soap bubbles that builds apps from wishes and talks back.

    npm install
    npm run desktop:install      # floats over your real desktop now and at every login (🫧 in the menu bar)
    npm run desktop:uninstall    # stop it and remove it from login
    npm run web                  # browser-tab version at http://localhost:4848

Start it any time: open **Bloop** from Spotlight/Launchpad, or run `bloop` (`bloop stop|restart|status`).

It lives on the desktop layer: above the wallpaper and icons, behind every app window.
**Ctrl+Option+B** brings it to the front over your apps; drag to select any region, then pick what appears there:
describe an app, drop in an instant tool (JSON Lens, Regex Lab, Epoch, Decoder, Port Radar, System Pulse, Git Radar),
or have the AI look at the pixels you selected (explain, copy text, build an app from it; needs Screen Recording permission).

On the desktop it is click-through except on pets, orbs, bubble windows and the prompt box.
**Ctrl+Option+B** summons it (aurora veil, draw bubbles, pop, settings); Esc goes back to work.
The prompt box at the bottom takes anything (build, pet, mood, reminder, question) and answers in tooltips.

- **Drag on empty space** to blow a bubble, then say what it should become. The AI streams a working app into it.
- **Click an orb** to inflate an app; `–` shrinks it back; `✨` reshapes it with words; right-click an orb to pop it forever.
- **🥚** hatches a pet from a description. Click a pet to talk, drag to carry, fling to toss, rub to pet.
- **/** opens the wish bar: apps, pets, or moods ("mood: neon tokyo night").
- The desktop starts conversations itself (greetings, reactions, build suggestions). Tune it in ⚙︎.

AI runs through the local `claude` CLI (no API key). Generated apps run in sandboxed iframes and talk to the desktop
through `bubble.save/load/say/setTitle/pop`. State lives in `data/state.json`.

Files: `server.js` (static + AI bridge + state), `public/js/scene.js` (3D), `apps.js` (windows, build, remix),
`pets.js`, `mind.js` (proactive voice), `main.js` (gestures, wishes).
