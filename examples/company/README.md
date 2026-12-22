# Acme pinata

The company's internal repo for rolling out pinata.

| File | Purpose |
|---|---|
| `versions.json` | The team's exact pinata, pi and extensions versions, and whether the update is `required` |
| `install.sh` | Converges the machine on the manifest; safe to rerun |
| `update.sh` | `git pull --ff-only`, then `install.sh` |
| `uninstall.sh` | Removes pinata and the extensions; keeps pi |
| `config.fragment.json` | The company's pinata config keys, merged into the user's file |
| `config.removed-keys.json` | Config keys to delete from every user's file |
| `settings.fragment.json` | Company defaults for pi's `settings.json`, set only where the user has no value |
| `lib/merge-config.mjs` | `apply` for the config fragment, `defaults` for the settings fragment |
| `lib/import-mcp.mjs` | [Optional MCP import](#import-mcp-servers) |
| `check-update.mjs` | The `update.check` program: prints the status and the top `CHANGELOG.md` entry |
| `CHANGELOG.md` | The team changelog, newest entry first under a `## ` heading |

## Where the clone lives

Clone it **outside** the workspace root, `PINATA_ROOT` and the pi agent dir. Pinata runs this clone's scripts on the Mac, and a sandbox can write everything under the workspace root, so a clone there lets a sandboxed agent change what runs outside it. Pinata's own guard refuses `update.*` paths there too, but it cannot see what a script sources or the clone's `.git/config`, so the clone's location is what protects you.

## Install

```sh
git clone git@git.acme.example:dev/acme-pinata.git ~/.acme-pinata
~/.acme-pinata/install.sh
```

What `install.sh` does, in order:

1. Refuses a clone where a sandbox can write (above).
2. Stops when `pinata status` lists running launches. This reads human text, so it is best effort; `pinata install` refuses again, but only after npm has replaced the packages.
3. Runs the auth placeholder, `company_auth_placeholder`. Replace it with your registry or SSO login. Never commit a secret here.
4. Stops when pi's managed install is present, since pinata would use it instead of the pinned npm pi. It prints the commands that remove it.
5. Installs the exact pinata, pi and extensions from `versions.json`. Pinata installs no extensions itself.
6. Merges the company config (below).
7. Runs `pinata install`. When neither the config's `workspaceRoot` nor `PINATA_ROOT` names the root, pinata asks for it on a terminal with `CI` unset and fails elsewhere. It also checks root, Node and colima.
8. Sets the company's pi settings where you have none.

## The config merge

`lib/merge-config.mjs apply` merges `config.fragment.json` into `<agent dir>/pinata/config.json`:

- Objects merge key by key; a scalar takes the company's value.
- Arrays are unioned. An item with an `id` (a `credentials.rules` entry) replaces the user's item with that id.
- `update` and a write-back check (an object with a `type`) are replaced whole.
- Every key in `config.removed-keys.json` is deleted, whoever set it. Pinata refuses an unknown key and migrates nothing, so a key the pinned pinata dropped must go from every file. When you bump the pin, read pinata's changelog and add the keys it removed. Write `["writeBack", "add", "pi-style.json"]` for a name with a dot. An array item cannot be listed: list its whole key and set it again in the fragment.
- The result is written to a draft beside the config and checked with `PINATA_USER_CONFIG=<draft> pinata config` using the pinata just installed. On failure your file is unchanged and the script stops with pinata's message; on success the draft replaces it. When the merge changes nothing, the file itself is checked, so a pin bump alone also stops on a key the new pinata refuses.

The fragment's `egress.allow` starts with `registry.npmjs.org` because pi in the sandbox installs `npm:@zharskiy/pinata` from it at launch; without that host the proxy answers 403 and the extensions do not load.
With a company mirror, set `env.set` `NPM_CONFIG_REGISTRY` to it ([a private HTTPS package server](../../launcher/CONFIGURATION.md#a-private-https-package-server)), allow the mirror's host instead and drop `registry.npmjs.org`. A registry that needs a login takes a [recipe](../../launcher/TOOL-CREDENTIALS.md) instead of the `egress.allow` entry.

A key the company stops setting stays in each user's file until it is listed in `config.removed-keys.json`.

A key that keeps its name but changes meaning passes validation; only pinata's changelog tells you.

## The extensions' config

Pinata knows no extension, so the fragment declares what they need:

- `writeBack.add` lists each settings file to copy in and the keys that come back. `pi-subagents.json` leaves out `disabledPlugins` and `knowledgeTool`, which the extension trusts only from the Mac; `pi-prune.json` `days` is an enum because it drives deletions on the Mac. `pi-subagents-defaults.json`, which the company puts in the Mac's agent dir, lists none.
- `agentFiles` copies in the user agents and the subagents' knowledge file.
- `env.set` makes the subagents' user scope read-only, and maps `$PINATA_SESSION_NOTICE` to update-notice's variable.
- `daily` runs prune's sweep on the Mac once a day.

The 1.2.1 pin knows neither `agentFiles`, `daily` nor `$PINATA_…` values, so the merge stops until you bump.

## The `update` block

Add this to `config.fragment.json` once the pinned pinata knows the `update` key; 1.2.1 does not, so the merge would stop.

```json
"update": {
  "check": ["{{node}}", "{{repo}}/check-update.mjs"],
  "command": ["/bin/bash", "{{repo}}/update.sh"]
}
```

`{{repo}}` and `{{node}}` are filled in at install; `{{node}}` is `node -p process.execPath`, since the check runs without your shell. That path names the Node version in use, so rerun `install.sh` (or `update.sh`) after you upgrade Node.

## Company knowledge

To have the main session and the agents search the company knowledge base, add its MCP server to `~/.pi/agent/mcp.json` and name it in `~/.pi/agent/pi-subagents.json`:

```json
{
  "mcpServers": {
    "acme-kb": {
      "command": "npx",
      "args": ["-y", "@acme/kb-mcp"],
      "description": "Acme's internal knowledge base: products, services, owners, decisions."
    }
  }
}
```

```json
{ "knowledgeTool": "acme-kb" }
```

The `description` is the line the model sees for the server; leave `exposure` at its default. Sign-in and tokens follow the server's own documentation. `knowledgeTool` is read from the user file only, and only its form is checked, so a typo leaves the model told about a server that does not exist.

To tell the agents more about what Acme's knowledge base holds, write your own text to `~/.pi/agent/pi-subagents-knowledge.md`; it replaces the shipped section, and `{{server}}` in it becomes the server's tool prefix. The install scripts leave this file alone.

## Import MCP servers

Off by default, `lib/import-mcp.mjs` copies Claude Code's and Cursor's user-scope MCP servers into pi's `mcp.json`. To turn it on, add this to `main` in `install.sh`, after `pinata install`:

```sh
  node "$repo/lib/import-mcp.mjs" "$agent_dir/mcp.json"
```

Append `claude` or `cursor` for one app only. It only adds servers, moves a local `/sse` url to the `/mcp` or `/stream` one that answers (pi has no legacy SSE) and never fails the install. Codex is not covered: its TOML config needs a parser package. It skips a symlinked source file or `~/.cursor`, which may lie where a sandbox can write.

## Update

```sh
~/.acme-pinata/update.sh
```

With `update.command` set, `pinata update` runs `update.sh` too.

## Release a new version to the team

1. Change `versions.json`; set `required` to `true` when the old versions must go.
2. Add an entry at the top of `CHANGELOG.md` under a new `## ` heading. The heading is the entry's id: a developer sees each id once, so never reuse one, and keep it well under 512 characters, or pinata drops the changelog. The block's title is the `title` that `check-update.mjs` sends.
3. Merge to the default branch.

The check runs in the background at each interactive launch. A developer sees the notice in the first session whose check finishes before pi starts, else in the next one. The changelog block shows what is installed, so it appears after the developer has updated. A check should bound its own time, as `check-update.mjs` does with a 3 s timeout per git call: pinata's 30 s limit ends with the launcher, so closing the terminal mid-check leaves it running.

## Uninstall

```sh
~/.acme-pinata/uninstall.sh
```

`pinata uninstall` refuses while sessions run, and deletes the sandbox VM with its data, pinata's state and the npm pinata. The script skips it when pinata is already gone, then removes the extensions with `pi remove` and `~/.local/bin/pi` when it is left pointing at a managed pi that is gone, because `pinata install` refuses such a link later. It keeps pi, your config, pi's settings and your sessions, and prints how to remove pi. Delete the clone yourself.
