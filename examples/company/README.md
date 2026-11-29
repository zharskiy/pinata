# Acme pinata

The company's internal repo for rolling out pinata: one manifest of versions, one script that installs and updates, one that uninstalls. A draft for [the company rollout plan](../../future-plans/company-rollout/README.md).

| File | Purpose | Needs |
|---|---|---|
| `versions.json` | The team's exact pinata and pi versions, and whether the update is `required` | today |
| `install.sh` | Converges the machine on the manifest; safe to rerun | today |
| `update.sh` | `git pull --ff-only`, then `install.sh` | today |
| `uninstall.sh` | `pinata uninstall`, then removes a dangling `~/.local/bin/pi` link | today |
| `config.fragment.json` | The company's pinata config keys, merged into the user's file | today |
| `config.removed-keys.json` | Dotted config keys to delete from every user's file, for keys the pinned pinata no longer knows | today |
| `settings.fragment.json` | Company defaults for pi's `settings.json`, set only where the user has no value | today |
| `lib/merge-config.mjs` | `apply` for the config fragment, `defaults` for the settings fragment | today |
| `check-update.mjs` | The `update.check` program: prints the status and the top `CHANGELOG.md` entry | plan step 3 |
| `CHANGELOG.md` | The team changelog, newest entry first under a `## ` heading | plan step 3 |

## Where the clone lives

Clone it **outside** the workspace root, `PINATA_ROOT` and the pi agent dir. Pinata runs this clone's scripts on the Mac, while a sandbox can write everything under the workspace root. A clone there would let a sandboxed agent change a script that the next launch runs outside the sandbox. `install.sh` refuses such a clone. Pinata's own guard refuses `update.*` paths there too, but it cannot see what a script sources or the clone's `.git/config`, so the clone's location is what protects you.

## Install

```sh
git clone git@git.acme.example:dev/acme-pinata.git ~/.acme-pinata
~/.acme-pinata/install.sh
```

What `install.sh` does, in order:

1. Refuses a clone under the workspace root, `PINATA_ROOT` or the agent dir.
2. Stops when `pinata status` lists running launches. This reads human text, so it is best effort; `pinata install` refuses again, but only after npm has replaced the packages.
3. Runs the auth placeholder, `company_auth_placeholder`. Replace it with your registry or SSO login. Never commit a secret here.
4. Stops when pi's managed install is present, since pinata would use it instead of the pinned npm pi. It prints the commands that remove it.
5. Installs the exact pinata and pi from `versions.json` with `npm install -g`.
6. Merges the company config (below).
7. Runs `pinata install`, with `--yes` when the config has a `workspaceRoot` or `PINATA_ROOT` is set. Otherwise pinata asks for the root in a terminal and fails without one. `pinata install` also checks root, Node and colima, and registers pinata's extensions with pi.
8. Sets the company's pi settings where you have none.

## The config merge

`lib/merge-config.mjs apply` merges `config.fragment.json` into `<agent dir>/pinata/config.json`:

- Objects merge key by key; a scalar takes the company's value.
- Arrays are unioned. An item with an `id` (a `credentials.rules` entry) replaces the user's item with that id.
- `update` is replaced whole.
- Every key in `config.removed-keys.json` is deleted, whoever set it. Pinata refuses an unknown key at every launch and migrates nothing, so a key the pinned pinata dropped must go from every file. When you bump the pin, read pinata's changelog and add the keys it removed.
- The result is written to a draft beside the config and checked with `PINATA_USER_CONFIG=<draft> pinata config` using the pinata just installed. On failure your file is unchanged and the script stops with pinata's message. On success the draft replaces the file.

The script does not track which keys the company set. A key the company stops setting stays in each user's file until it is listed in `config.removed-keys.json`.

Validation checks names, types and allowed values. A key that keeps its name but changes meaning passes; only pinata's changelog tells you.

## The `update` block

Add this to `config.fragment.json` only once the pinned pinata knows the `update` key (plan step 3 for `check`, step 4 for `command`). Before that, pinata refuses it and the merge stops.

```json
"update": {
  "check": ["{{node}}", "{{repo}}/check-update.mjs"],
  "command": ["/bin/bash", "{{repo}}/update.sh"]
}
```

`{{repo}}` and `{{node}}` are filled in at install; `{{node}}` is `node -p process.execPath`, since the check runs without your shell. That path names the Node version in use, so rerun `install.sh` (or `update.sh`) after you upgrade Node.

## Update

```sh
~/.acme-pinata/update.sh
```

With `update.command` set, `pinata update` runs `update.sh` too.

## Release a new version to the team

1. Change `versions.json`; set `required` to `true` when the old versions must go.
2. Add an entry at the top of `CHANGELOG.md` under a new `## ` heading. The heading is the entry's id: a developer sees each id once, so never reuse one, and keep it well under 512 characters, or pinata drops the changelog. The block's title is the `title` that `check-update.mjs` sends.
3. Merge to the default branch.

The check runs in the background at each interactive launch. A developer sees the notice in the first session whose check finishes before pi starts, else in the next one. The changelog block shows what is installed, so it appears after the developer has updated.

## Uninstall

```sh
~/.acme-pinata/uninstall.sh
```

`pinata uninstall` refuses while sessions run. It deletes the sandbox VM with its data, pinata's state and the npm pinata. The script then removes `~/.local/bin/pi` when it is left pointing at a managed pi that is gone, because `pinata install` refuses such a link later. It keeps pi, your config, pi's settings and your sessions, and prints how to remove pi. Delete the clone yourself.
