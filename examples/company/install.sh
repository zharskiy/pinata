#!/usr/bin/env bash
set -euo pipefail

repo="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
agent_dir="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
agent_dir="${agent_dir/#\~/$HOME}"
config="${PINATA_USER_CONFIG:-$agent_dir/pinata/config.json}"

say() {
  printf 'acme-pinata: %s\n' "$*"
}

fail() {
  printf 'acme-pinata: %s\n' "$*" >&2

  exit 1
}

manifest() {
  node -e 'process.stdout.write(String(require(process.argv[1])[process.argv[2]]))' "$repo/versions.json" "$1"
}

workspace_root() {
  node -e 'const fs = require("fs"); const c = fs.existsSync(process.argv[1]) ? JSON.parse(fs.readFileSync(process.argv[1], "utf8")) : {}; process.stdout.write(String(c.workspaceRoot ?? "").replace(/^~(?=\/|$)/, () => require("os").homedir()))' "$config"
}

is_inside() {
  node -e 'const fs = require("fs"), p = require("path"); const real = (x) => { try { return fs.realpathSync(x); } catch { return p.resolve(x); } }; const rel = p.relative(real(process.argv[2]), real(process.argv[1])); process.exit(rel === "" || (!rel.startsWith("..") && !p.isAbsolute(rel)) ? 0 : 1)' "$1" "$2"
}

require_clone_outside_sandbox() {
  local root

  while read -r root; do
    if [[ -n "$root" ]] && is_inside "$repo" "$root"; then
      fail "$repo lies in $root, which a sandbox can write; pinata runs this clone's scripts on the Mac, so clone it outside (for example ~/.acme-pinata)"
    fi
  done < <(printf '%s\n' "$(workspace_root)" "${PINATA_ROOT:-}" "$agent_dir")
}

refuse_busy() {
  local launches

  launches="$( (cd "$HOME" && pinata status 2>/dev/null) | sed -n 's/^ *Launches: *//p' || true)"

  if [[ -n "$launches" && "$launches" != none ]]; then
    fail "pinata sessions are running ($launches); exit them, then run this again"
  fi
}

refuse_managed_pi() {
  if [[ ! -e "$agent_dir/install/managed-install.json" ]]; then
    return
  fi

  fail "pi's managed install wins over the pinned npm pi. Remove it, then run this again:
  rm -rf '$agent_dir/install' '$agent_dir/bin/pi'
  [ \"\$(readlink ~/.local/bin/pi)\" = '$agent_dir/bin/pi' ] && rm ~/.local/bin/pi"
}

company_auth_placeholder() {
  say "PLACEHOLDER company_auth_placeholder: replace this step with your registry or SSO login; never put a secret in this repo"
}

main() {
  local pinata pi

  require_clone_outside_sandbox

  refuse_busy

  company_auth_placeholder

  refuse_managed_pi

  npm install -g --legacy-peer-deps "@zharskiy/pinata@$(manifest pinata)"

  npm install -g "@earendil-works/pi-coding-agent@$(manifest pi)"

  pinata="$(npm prefix -g)/bin/pinata"
  pi="$(npm prefix -g)/bin/pi"

  (cd "$HOME" && "$pi" install "npm:@zharskiy/pinata@$(manifest extensions)")

  node "$repo/lib/merge-config.mjs" apply "$config" "$repo/config.fragment.json" "$repo/config.removed-keys.json" "$repo" "$(node -p process.execPath)" "$pinata"

  if [[ -n "$(workspace_root)" || -n "${PINATA_ROOT:-}" ]]; then
    "$pinata" install --yes
  else
    "$pinata" install
  fi

  node "$repo/lib/merge-config.mjs" defaults "$agent_dir/settings.json" "$repo/settings.fragment.json"

  say "pinata $(manifest pinata), pi $(manifest pi) and the extensions $(manifest extensions) are installed"
}

main "$@"
