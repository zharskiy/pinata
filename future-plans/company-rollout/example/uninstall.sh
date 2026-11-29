#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
agent_dir="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
agent_dir="${agent_dir/#\~/$HOME}"
remove_pi=false

say() {
  printf 'acme-pinata: %s\n' "$*"
}

fail() {
  printf 'acme-pinata: %s\n' "$*" >&2

  exit 1
}

parse_flags() {
  while (($# > 0)); do
    case "$1" in
      --remove-pi) remove_pi=true ;;
      *) fail "unknown flag $1 (known: --remove-pi)" ;;
    esac

    shift
  done
}

run_pinata_uninstall() {
  if ! command -v pinata >/dev/null; then
    say "pinata is not installed"

    return
  fi

  say "pinata uninstall deletes the sandbox VM with its data, and the npm pinata"

  pinata uninstall
}

remove_company_keys() {
  local config="${PINATA_USER_CONFIG:-$agent_dir/pinata/config.json}"

  node "$repo/lib/merge-config.mjs" remove "$config" "$repo/config.fragment.json" "$repo"

  say "removed the company's keys from $config; your own keys stay"
}

remove_dangling_link() {
  local link="$HOME/.local/bin/pi"

  if [[ ! -L "$link" || -e "$link" || "$(readlink "$link")" != "$agent_dir/bin/pi" ]]; then
    return
  fi

  rm "$link"

  say "removed $link: pinata restored pi's old link, and the managed pi it points at is gone"
}

remove_pi_if_asked() {
  if [[ "$remove_pi" != true ]]; then
    say "pi stays; rerun with --remove-pi to remove the npm pi"

    return
  fi

  npm uninstall -g @earendil-works/pi-coding-agent
}

main() {
  parse_flags "$@"

  run_pinata_uninstall

  remove_company_keys

  remove_dangling_link

  remove_pi_if_asked

  say "done. Delete $repo yourself when you no longer need it"
}

main "$@"
