# Acme pinata

The company's internal repo for rolling out pinata: one manifest of versions, one script that installs and updates, and one that uninstalls. A draft for [../README.md](../README.md); none of these scripts has been run.

**What works with today's pinata:** `versions.json`, `install.sh`, `update.sh`, `uninstall.sh`, `config.fragment.json` without its `update` key, `settings.fragment.json` and `lib/merge-config.mjs`. **What needs the proposed `update.*` keys:** `check-update.mjs` (`update.check`), `CHANGELOG.md` as a notice (`update.changelog`), and `pinata update` running `update.sh` (`update.command`). `install.sh` writes the `update` key only when the installed pinata's config schema has it, because pinata stops the launch on an unknown key.

| File | Purpose |
|---|---|
| `versions.json` | The team's pinata and pi versions, and the `required` floor |
| `install.sh` | Converges the machine on the manifest; safe to rerun |
| `update.sh` | `git pull --ff-only`, then `install.sh` |
| `uninstall.sh` | Runs `pinata uninstall`, then removes the company's config keys; `--remove-pi` also removes the npm pi |
| `config.fragment.json` | The company's pinata config keys; `{{repo}}` and `{{node}}` are filled in at install |
| `settings.fragment.json` | Company defaults for pi's `settings.json`, set only where the user has no value |
| `lib/merge-config.mjs` | Merges the fragments into, or removes the config fragment from, the user's files without `jq` |
| `check-update.mjs` | The `update.check` program: fetches at most every 15 minutes, reads `versions.json` from the upstream branch, prints the envelope |
| `CHANGELOG.md` | The team changelog for `update.changelog`, one `## [x.y.z]` heading per change, newest first |

## Where the clone lives

Clone it **outside** the workspace root and outside the pi agent dir. Pinata runs this clone's scripts on the Mac (`update.check`, `update.command`), while a sandbox can write everything under the workspace root. A clone there would let a sandboxed agent change a script that the next launch runs outside the sandbox. `install.sh` refuses such a clone. Pinata's own guard would also refuse the `update.*` paths there, but it cannot see what a script sources or the clone's `.git/config`, so the clone's location is what protects you.

## Install

```sh
git clone git@git.acme.example:dev/acme-pinata.git ~/.acme-pinata
~/.acme-pinata/install.sh
```

What `install.sh` does, in order:

1. Refuses root. Needs node, npm, git and colima, and Node 22.19 or newer.
2. Refuses a clone under the workspace root, `PINATA_ROOT` or the agent dir.
3. Refuses while pinata sessions run. It reads the `Launches` row of `pinata status`, which is text, not a contract; `pinata install` refuses again later.
4. Refuses an npm prefix it cannot write (never `sudo npm`). Notes a Node change.
5. Runs the auth placeholder.
6. Stops when pi's managed install is present, since it would win over the pinned npm pi. With `--remove-managed-pi` it removes the install, and `~/.local/bin/pi` when that link points at the managed pi.
7. Installs the exact pinata and pi from `versions.json`.
8. Merges the company config.
9. Runs `pinata install --yes` when the config has a `workspaceRoot` or you set `PINATA_ROOT`. Otherwise it runs `pinata install` in a terminal so pinata asks for the root, and fails without one.
10. Sets the company's pi settings where you have none, and records what is installed.

The auth step is `company_auth_placeholder` in `install.sh`. Replace it with your registry or SSO login. Never commit a secret here.

## Update

```sh
~/.acme-pinata/update.sh
```

With `update.command` set, `pinata update` runs the same script.

## Release a new version to the team

1. Change `versions.json` (and `required` when the old version must go).
2. Add a `## [x.y.z]` entry at the top of `CHANGELOG.md`. The example uses the date, `## [2026.11.20]`. Headings must be three numbers and must grow.
3. Merge to the default branch. A developer's next interactive launch sees it once both waits are over: the check fetches at most every 15 minutes, and pinata reuses a check result for its `ttlSeconds` (3600 when current). So the worst case is about 75 minutes.

## Uninstall

```sh
~/.acme-pinata/uninstall.sh
```

It runs `pinata uninstall` first, which deletes the sandbox VM with its data and the npm pinata. Then it removes the company's config keys and the array items it added (recorded in `.state/merged.json`; a host you listed before the company added it stays). It also removes `~/.local/bin/pi` when pinata restored a link to a managed pi that is gone. It keeps pi, its settings (company defaults included) and sessions, your own config keys, colima and Node. Delete the clone yourself.
