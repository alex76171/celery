#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 22+ is needed: https://nodejs.org"; exit 1; }
exec node server/server.js
