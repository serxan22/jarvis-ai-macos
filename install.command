#!/bin/bash
set -euo pipefail
source_dir="$(cd "$(dirname "$0")" && pwd -P)"
exec /bin/bash "$source_dir/update.command" --install
