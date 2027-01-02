#!/bin/bash
set -euo pipefail

mkdir -p /tmp/.X11-unix
Xvfb :99 -screen 0 1440x900x24 -nolisten tcp -displayfd 3 3>/tmp/max26-display-ready &
xvfb_pid=$!
vnc_pid=""
web_pid=""
browser_pid=""
worker_pid=""
service_pid=""

cleanup() {
  trap - EXIT TERM INT
  if [[ -n "$worker_pid" ]]; then
    kill -TERM "$worker_pid" 2>/dev/null || true
  fi
  if [[ -n "$browser_pid" ]]; then
    kill -TERM "$browser_pid" 2>/dev/null || true
    for _ in {1..50}; do
      kill -0 "$browser_pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -KILL "$browser_pid" 2>/dev/null || true
    wait "$browser_pid" || true
  fi
  for pid in "$service_pid" "$web_pid" "$vnc_pid" "$xvfb_pid"; do
    if [[ -n "$pid" ]]; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done
}
trap cleanup EXIT
trap 'exit 0' TERM INT

for attempt in {1..100}; do
    if [[ -s /tmp/max26-display-ready ]] && kill -0 "$xvfb_pid" 2>/dev/null; then
    break
  fi
  sleep 0.1
done
test -s /tmp/max26-display-ready

if [[ -z "${MAX26_WORKSPACE:-}" ]]; then
  x11vnc -display :99 -localhost -rfbport 5900 -forever -shared -nopw -quiet &
  vnc_pid=$!
  websockify --web=/usr/share/novnc 0.0.0.0:6080 127.0.0.1:5900 >/dev/null 2>&1 &
  web_pid=$!
fi
rm -f /profile/SingletonLock /profile/SingletonCookie /profile/SingletonSocket
node /app/scripts/browser.ts &
browser_pid=$!
printf '%s\n' "$browser_pid" > /tmp/max26-browser.pid
node /app/scripts/server/browser-service.ts &
service_pid=$!
if [[ -z "${MAX26_WORKSPACE:-}" && -f /profile/max26-worker.json && ! -f /profile/max26-stop ]]; then
  node /app/scripts/worker.ts &
  worker_pid=$!
fi
wait -n "$xvfb_pid" "$browser_pid" "$service_pid" ${vnc_pid:+"$vnc_pid"} ${web_pid:+"$web_pid"}
