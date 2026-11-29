# Acme pinata

The company's internal repo for rolling out pinata: one manifest of versions, one script that installs and updates, and one that uninstalls. A draft for [../README.md](../README.md); only `lib/merge-config.mjs` and `check-update.mjs` have been run, on temp files; the shell scripts have not.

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
| `check-update.mjs` | The `update.check` program: fetches at every run (the last fetched manifest when the fetch fails), reads `versions.json` from the upstream branch, prints the envelope |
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
8. Merges the company config. It removes a key it set before that the fragment no longer has, unless you changed its value, and it has the pinata just installed validate the result (`PINATA_USER_CONFIG=<draft> pinata config`) before it replaces your file. When pinata rejects it, your file is unchanged and the script stops with pinata's message.
9. Runs `pinata install --yes` when the config has a `workspaceRoot` or you set `PINATA_ROOT`. Otherwise it runs `pinata install` in a terminal so pinata asks for the root, and fails without one. `pinata install` also registers pinata's extensions with the host pi: it runs `pi install npm:@zharskiy/pinata@<installed version>`, and pi replaces an older pinata entry, so the script needs no `pi install` of its own.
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
3. Merge to the default branch. Pinata starts the check in the background at every interactive launch and the check fetches each time, so a developer sees the release in the session of the first launch whose check finishes before pi starts, or else in the next session: the check that finished late is stored for the next launch. On a warm launch expect it one launch late. To make fewer network calls, throttle the fetch in `check-update.mjs`; pinata does not.

## When pinata's config changes

Pinata migrates no config keys. It reads `config.json` at every launch, and an unknown key or a value of the wrong type stops the launch with a message that names the key (`pinata: config: mounts.autoOverlays is not a known key`, `hint: fix <file>`). A release that renames or removes a key therefore breaks every config that still sets it; main already has two such changes after 1.2.1 (`mounts.autoOverlays` and `image.digest` are gone).

How that reaches this repo, and how to handle it:

- `config.fragment.json` lives beside `versions.json`. Change the pin and the fragment in one commit: read pinata's `CHANGELOG.md` for the new version, and rename or drop the keys the fragment sets.
- `install.sh` installs the pinned pinata first and merges after, so the merge sees the version the developer will launch. A key the old fragment set and the new one lacks is removed, as long as the developer has not changed it. A renamed key is thus swapped on the next update.
- Before it replaces `config.json`, the script has the new pinata validate the result. When something is still wrong, whether a company key you missed or a key of the developer's own, `config.json` stays as it was and the script stops with pinata's message. The new pinata is installed by then, so the developer's launches stop with the same message until the file is fixed. Fix the fragment, or the developer fixes their key, and run `update.sh` again.
- `update` is written only when the installed pinata's schema has it, so a pin to an older pinata drops it instead of breaking the launch.
- Validation checks what a launch checks: names, types and allowed values. A key that keeps its name and shape but changes meaning passes; only the changelog tells you.

## Uninstall

```sh
~/.acme-pinata/uninstall.sh
```

It runs `pinata uninstall` first, which deletes the sandbox VM with its data, pinata's state (the stored last check result with it) and the npm pinata. Then it removes `update` and what `.state/merged.json` records the company set, the values and the array items it added, where your value still equals it (a host you listed before the company added it stays). It also removes `~/.local/bin/pi` when pinata restored a link to a managed pi that is gone. It keeps pi, its settings (company defaults included) and sessions, your own config keys, colima and Node. Delete the clone yourself.
