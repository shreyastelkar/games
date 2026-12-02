#!/bin/bash
# Puts Bloop on your desktop now and at every login (a per-user LaunchAgent; no sudo).
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLIST="$HOME/Library/LaunchAgents/com.bloop.desktop.plist"
ELECTRON="$DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
[ -x "$ELECTRON" ] || { echo "Electron missing: run npm install in $DIR"; exit 1; }
mkdir -p "$HOME/Library/LaunchAgents" "$DIR/data"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.bloop.desktop</string>
  <key>ProgramArguments</key><array><string>$ELECTRON</string><string>$DIR</string></array>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StandardOutPath</key><string>$DIR/data/bloop.log</string>
  <key>StandardErrorPath</key><string>$DIR/data/bloop.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/com.bloop.desktop" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

# A double-clickable Bloop.app (Spotlight: "Bloop") and a `bloop` command.
APP="$HOME/Applications/Bloop.app"
mkdir -p "$APP/Contents/MacOS" "$HOME/.local/bin"
cat > "$APP/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Bloop</string><key>CFBundleDisplayName</key><string>Bloop</string>
  <key>CFBundleIdentifier</key><string>com.bloop.launcher</string><key>CFBundleExecutable</key><string>Bloop</string>
  <key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>LSUIElement</key><true/>
</dict></plist>
PL
cat > "$APP/Contents/MacOS/Bloop" <<SH
#!/bin/bash
exec "$HOME/.local/bin/bloop" start
SH
cat > "$HOME/.local/bin/bloop" <<SH
#!/bin/bash
# bloop [start|stop|restart|status]  — start also brings Bloop to the front if it is already running
SVC="gui/\$(id -u)/com.bloop.desktop"
running() { pgrep -f "Electron $DIR\$" >/dev/null; }
case "\${1:-start}" in
  start)   if running; then "$ELECTRON" "$DIR" >/dev/null 2>&1 & else launchctl kickstart "\$SVC" 2>/dev/null || (nohup "$ELECTRON" "$DIR" >/dev/null 2>&1 &); fi; echo "Bloop is on your desktop (Ctrl+Option+B brings it to the front)." ;;
  stop)    launchctl kill TERM "\$SVC" 2>/dev/null; pkill -f "Electron $DIR\$"; echo "Bloop is off." ;;
  restart) launchctl kickstart -k "\$SVC" 2>/dev/null || { pkill -f "Electron $DIR\$"; sleep 1; (nohup "$ELECTRON" "$DIR" >/dev/null 2>&1 &); }; echo "Bloop restarted." ;;
  status)  running && echo "running" || echo "stopped" ;;
  *) echo "usage: bloop [start|stop|restart|status]" ;;
esac
SH
chmod +x "$APP/Contents/MacOS/Bloop" "$HOME/.local/bin/bloop"
echo "Bloop is on your desktop. Look for 🫧 in the menu bar. Summon: Ctrl+Option+B."
