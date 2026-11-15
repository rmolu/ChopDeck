#!/bin/bash
# Double-click to open ChopDeck. Closing this Terminal window stops it.
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
URL="http://localhost:5173"

if ! command -v node >/dev/null 2>&1; then
  echo "ChopDeck needs Node.js. Install the LTS version from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close." _
  exit 1
fi

# Already running (for example Claude's dev server)? Just open it.
if curl -s -o /dev/null --max-time 2 "$URL"; then
  echo "ChopDeck is already running. Opening $URL"
  open "$URL"
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "First run: installing ChopDeck's building blocks (needs the internet once)..."
  npm install || { read -r -p "Install failed. Press Return to close." _; exit 1; }
fi

echo "Building ChopDeck..."
npm run build || { read -r -p "Build failed. Press Return to close." _; exit 1; }

echo "Starting ChopDeck at $URL  (close this window to stop it)"
( for _ in $(seq 1 40); do
    if curl -s -o /dev/null --max-time 1 "$URL"; then open "$URL"; break; fi
    sleep 0.25
  done ) &
exec npm run preview
