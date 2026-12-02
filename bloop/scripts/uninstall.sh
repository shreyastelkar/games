#!/bin/bash
launchctl bootout "gui/$(id -u)/com.bloop.desktop" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/com.bloop.desktop.plist"
rm -rf "$HOME/Applications/Bloop.app" "$HOME/.local/bin/bloop"
echo "Bloop removed from login and stopped. Your apps and pets are still in data/state.json."
