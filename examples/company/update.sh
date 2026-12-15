#!/usr/bin/env bash
set -euo pipefail

repo="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

git -C "$repo" pull --ff-only --quiet

exec "$repo/install.sh"
