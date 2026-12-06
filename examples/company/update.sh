#!/usr/bin/env bash
set -euo pipefail

repo="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

git -C "$repo" pull --ff-only --quiet

PINATA_NO_MCP_IMPORT=1 exec "$repo/install.sh"
