#!/bin/bash
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd -P)"
if [ ! -d "$root/JARVIS AI.app" ]; then
  echo "Əvvəlcə install.command skriptini işə sal." >&2
  exit 1
fi
/usr/bin/open "$root/JARVIS AI.app"
