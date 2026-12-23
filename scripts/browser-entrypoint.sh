#!/bin/bash
set -euo pipefail

Xvfb :99 -screen 0 1440x900x24 -nolisten tcp &
xvfb_pid=$!
vnc_pid=""
web_pid=""
browser_pid=""

cleanup() {
  trap - EXIT TERM INT
  if [[ -n "$browser_pid" ]]; then
    kill -TERM "$browser_pid" 2>/dev/null || true
    wait "$browser_pid" || true
  fi
  for pid in "$web_pid" "$vnc_pid" "$xvfb_pid"; do
    if [[ -n "$pid" ]]; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done
}
trap cleanup EXIT
trap 'exit 0' TERM INT

for attempt in {1..100}; do
  if [[ -S /tmp/.X11-unix/X99 ]]; then
    break
  fi
  sleep 0.1
done
test -S /tmp/.X11-unix/X99

x11vnc -display :99 -localhost -rfbport 5900 -forever -shared -nopw -quiet &
vnc_pid=$!
websockify --web=/usr/share/novnc 0.0.0.0:6080 127.0.0.1:5900 >/dev/null 2>&1 &
web_pid=$!
node /app/scripts/browser.ts &
browser_pid=$!
printf '%s\n' "$browser_pid" > /tmp/max26-browser.pid
wait -n "$xvfb_pid" "$vnc_pid" "$web_pid" "$browser_pid"
