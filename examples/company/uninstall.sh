#!/usr/bin/env bash
set -euo pipefail

agent_dir="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
agent_dir="${agent_dir/#\~/$HOME}"
link="$HOME/.local/bin/pi"
pi="$(npm prefix -g)/bin/pi"

if command -v pinata >/dev/null; then
  printf 'acme-pinata: pinata uninstall deletes the sandbox VM with its data, then the npm pinata\n'

  pinata uninstall
else
  printf 'acme-pinata: pinata is not installed\n'
fi

if [[ -x "$pi" ]]; then
  status=0
  removed="$(cd "$HOME" && "$pi" remove npm:@zharskiy/pinata 2>&1)" || status=$?
  printf '%s\n' "$removed"

  if [[ $status -ne 0 && "$removed" != *"No matching package found"* ]]; then
    exit "$status"
  fi
fi

if [[ -L "$link" && ! -e "$link" && "$(readlink "$link")" == "$agent_dir/bin/pi" ]]; then
  rm "$link"
fi

printf 'acme-pinata: your config stays in %s; delete its "update" block if you delete this clone.\n' "${PINATA_USER_CONFIG:-$agent_dir/pinata/config.json}"
printf 'acme-pinata: pi stays; remove it with npm uninstall -g @earendil-works/pi-coding-agent\n'
