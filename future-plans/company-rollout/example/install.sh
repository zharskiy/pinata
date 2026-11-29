#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
agent_dir="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
agent_dir="${agent_dir/#\~/$HOME}"
config="${PINATA_USER_CONFIG:-$agent_dir/pinata/config.json}"
remove_managed_pi=false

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
      --remove-managed-pi) remove_managed_pi=true ;;
      *) fail "unknown flag $1 (known: --remove-managed-pi)" ;;
    esac

    shift
  done
}

manifest() {
  node -e 'process.stdout.write(String(require(process.argv[1])[process.argv[2]]))' "$repo/versions.json" "$1"
}

refuse_root() {
  if [[ "$(id -u)" == 0 ]]; then
    fail "run this as yourself, not as root"
  fi
}

require_tools() {
  local missing

  missing="$(printf '%s\n' node npm git colima | while read -r tool; do command -v "$tool" >/dev/null || printf '%s ' "$tool"; done)"

  if [[ -n "$missing" ]]; then
    fail "missing: ${missing}(colima: brew install colima)"
  fi

  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' ||
    fail "Node 22.19.0 or newer is needed; this is $(node --version)"
}

node_path() {
  node -p process.execPath
}

npm_prefix() {
  npm config get prefix
}

pinata_bin() {
  printf '%s/bin/pinata' "$(npm_prefix)"
}

workspace_root() {
  node -e 'const fs = require("fs"); const c = fs.existsSync(process.argv[1]) ? JSON.parse(fs.readFileSync(process.argv[1], "utf8")) : {}; process.stdout.write(String(c.workspaceRoot ?? "").replace(/^~(?=\/|$)/, require("os").homedir()))' "$config"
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

  if [[ ! -x "$(pinata_bin)" ]]; then
    return
  fi

  launches="$(cd "$HOME" && "$(pinata_bin)" status 2>/dev/null | sed -n 's/^ *Launches: *//p' || true)"

  if [[ -z "$launches" ]]; then
    say "could not read the running launches from pinata status; pinata install refuses later if sessions run"

    return
  fi

  if [[ "$launches" != none ]]; then
    fail "pinata sessions are running ($launches); exit them, then run this again"
  fi
}

require_writable_prefix() {
  local prefix

  prefix="$(npm_prefix)"

  if [[ ! -w "$prefix" ]]; then
    fail "npm's global prefix $prefix is not writable. Do not use sudo; set a user prefix: npm config set prefix ~/.npm-global, and put ~/.npm-global/bin on PATH"
  fi
}

note_node_change() {
  local node_now recorded

  mkdir -p "$repo/.state"

  node_now="$(node_path)"
  recorded="$(cat "$repo/.state/node" 2>/dev/null || true)"

  if [[ -n "$recorded" && "$recorded" != "$node_now" ]]; then
    say "Node moved from $recorded to $node_now; global packages are per Node under a version manager, so they are installed again"
  fi

  printf '%s\n' "$node_now" >"$repo/.state/node"
}

installed_version() {
  npm ls -g --depth=0 --json "$1" 2>/dev/null |
    node -e 'let t = ""; process.stdin.on("data", (d) => (t += d)).on("end", () => process.stdout.write(JSON.parse(t || "{}").dependencies?.[process.argv[1]]?.version ?? ""))' "$1"
}

pin() {
  local package="$1" version="$2"

  shift 2

  if [[ "$(installed_version "$package")" == "$version" ]]; then
    say "$package $version is installed"

    return
  fi

  say "installing $package@$version"

  npm install -g "$@" "$package@$version"
}

remove_managed_link() {
  local link="$HOME/.local/bin/pi"

  if [[ "$(readlink "$link" 2>/dev/null || true)" != "$agent_dir/bin/pi" ]]; then
    return
  fi

  rm "$link"

  say "removed $link, which pointed at the managed pi"
}

handle_managed_pi() {
  if [[ ! -e "$agent_dir/install/managed-install.json" && ! -e "$agent_dir/bin/pi" ]]; then
    return
  fi

  if [[ "$remove_managed_pi" != true ]]; then
    fail "pi's managed install in $agent_dir/install wins over the pinned npm pi. Rerun with --remove-managed-pi to remove $agent_dir/install, $agent_dir/bin/pi and a ~/.local/bin/pi link to it"
  fi

  say "removing pi's managed install"

  rm -rf "$agent_dir/install" "$agent_dir/bin/pi"

  remove_managed_link
}

company_auth_placeholder() {
  say "PLACEHOLDER company_auth_placeholder: replace this step with your registry or SSO login; never put a secret in this repo"
}

merge_config() {
  local schema

  schema="$(npm_prefix)/lib/node_modules/@zharskiy/pinata/launcher/schema/sandbox-config.schema.json"

  node "$repo/lib/merge-config.mjs" apply "$config" "$repo/config.fragment.json" "$schema" "$repo" "$(node_path)" "$(pinata_bin)"
}

run_pinata_install() {
  if [[ -n "$(workspace_root)" || -n "${PINATA_ROOT:-}" ]]; then
    "$(pinata_bin)" install --yes

    return
  fi

  if [[ -t 0 && -t 1 ]]; then
    "$(pinata_bin)" install

    return
  fi

  fail "the config has no workspaceRoot and PINATA_ROOT is not set; run this in a terminal so pinata asks, or set PINATA_ROOT to the folder pinata may mount"
}

merge_settings() {
  node "$repo/lib/merge-config.mjs" defaults "$agent_dir/settings.json" "$repo/settings.fragment.json"
}

record_installed() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ pinata: process.argv[2], pi: process.argv[3], at: new Date().toISOString() }) + "\n")' \
    "$repo/.state/installed.json" "$(installed_version @zharskiy/pinata)" "$(installed_version @earendil-works/pi-coding-agent)"
}

main() {
  parse_flags "$@"

  refuse_root

  require_tools

  require_clone_outside_sandbox

  refuse_busy

  require_writable_prefix

  note_node_change

  company_auth_placeholder

  handle_managed_pi

  pin @zharskiy/pinata "$(manifest pinata)" --legacy-peer-deps

  pin @earendil-works/pi-coding-agent "$(manifest pi)"

  merge_config

  run_pinata_install

  merge_settings

  record_installed

  say "installed: $(cat "$repo/.state/installed.json")"
}

main "$@"
