# Moving from pinata 1.6.0 or 1.7.0

<!-- @deprecated Remove after 2027-02-06: this file, its link in README.md and its entry in test/deprecations.test.ts. -->

Steps for a Mac on pinata 1.6.0 or 1.7.0; on 1.7.0 only step 6 and the `vm.releaseFileCache` and `sessions.host` parts of step 3 apply.

## 1. Before you update

1. Write down every private registry and GitLab host the sandbox uses: an npm registry in `~/.npmrc`, a pip index, a server in `~/.m2/settings.xml`, glab. 1.6.0 read these on your Mac. The new release does not: each answers 401, and glab is not installed, until you add its recipe from [TOOL-CREDENTIALS.md](launcher/TOOL-CREDENTIALS.md).
2. If `update.command` is set and its script runs `pinata install`, set `PINATA_NO_MCP_IMPORT=1` for that call, as [update.sh](examples/company/update.sh) does. 1.6.0's `pinata update` does not set it, so without it this update imports MCP servers again or asks which apps to import from.

## 2. Update

```bash
pinata update
```

If it stops with `config: <key> was removed`, pinata is already updated: do step 3, then run `pinata install`. This happens when the VM is missing or `workspaceRoot` is not set.

## 3. Fix the config

Run `pinata config`. A removed key stops it, and every launch, naming the key and its replacement. It names one key at a time: fix it and run again until the config shows.

| Remove | Write instead |
| --- | --- |
| `credentials.derive.enabled: true` | nothing |
| `credentials.derive.enabled: false` | `credentials.derive.hosts: []` |
| `resources.cpus` | nothing; `vm.cpus` sizes the VM |
| `resources.memoryGiB` | nothing; `vm.memoryGiB` sizes the VM |
| `vm.releaseFileCache` | nothing; the release is always on |
| `sessions.host` | nothing; sessions are on your Mac |
| `"pointer": "/a/b"` in a rule's `secret` | `"key": "/a/b"`; `format` defaults to `json` |
| `"urlPassword": true` in a rule's `secret` | `"url": "password"` |
| `"urlUsername": true` in a rule's `secret` | `"url": "username"` |

Before and after:

```json
{ "secret": { "file": "~/.config/corp/token.json", "pointer": "/token" } }
{ "secret": { "file": "~/.config/corp/token.json", "key": "/token" } }

{ "secret": { "env": "CORP_URL", "urlPassword": true } }
{ "secret": { "env": "CORP_URL", "url": "password" } }
```

Old `sessions.host: false` sessions leave `/resume` and stay in `~/.pi/agent/sessions/<slug>/` of volume `pinata-agent-<id>`, `pinata` VM.

Then add the recipe for each host from step 1.1. `GITLAB_TOKEN` and `GITLAB_HOST` from your shell no longer reach the sandbox; the glab recipe sets the token. `credentials.derive.hosts` now limits only pi's own credentials, so a registry or GitLab host listed there gets nothing from it.

## 4. Check agent files

Agent files in `~/.pi/agent/agents/` and in each project's `.pi/agents/` are read as YAML now. A file that is not valid YAML does not load, and pi warns `pi-subagents: invalid agent file <path>: <message>`; the other files load.

- Quote a value that holds `: `. Files `/agents create` wrote in 1.6.0 left the description unquoted, so check those first.
- A ` # text` after a value is a comment, no longer part of the value: quote such a value too.
- `null` and `~` read as no value. A key given twice, or text after a quoted value, is refused.

```yaml
description: Use when: reviewing a diff
description: "Use when: reviewing a diff"
```

## 5. After the update

- `/agents setup <agent> model=…` saves nothing now. Run `/agents setup` alone for its form, or edit `agents` in `~/.pi/agent/pi-subagents.json`.
- Start pi in a project that installs from a private registry. A 401 means its recipe is missing or the secret is not found on your Mac; when pi exits, pinata names the rule among the blocked hosts.
- A `pinata install` you run by hand asks which apps to import MCP servers from: those it found among Claude Code, Cursor and Codex, or Nothing. `--yes`, `CI` set or no terminal imports from every app found; `--no-mcp-import` imports nothing.

## 6. Remove the old boot job

`pinata install` of 1.3.0 to 1.7.0 raised `kern.maxfiles` and left a boot job, label `local.pinata.maxfiles`, that sets it at each startup. Pinata no longer raises it; leaving the job is harmless.

`ls /Library/LaunchDaemons/local.pinata.maxfiles.plist` shows whether a Mac has it. To remove it (the job may not be loaded):

```bash
sudo launchctl bootout system/local.pinata.maxfiles || true
sudo rm -f /Library/LaunchDaemons/local.pinata.maxfiles.plist
```

`kern.maxfiles` returns to the macOS default at the next restart.

## Changed, nothing to do

- `env.allow` defaults to `[]`, and the terminal variables (`TERM`, `COLORTERM`…) are always passed in. Listing them is harmless.
- Counts group thousands: `1,500 lines`, not `1500`.
- A clipboard image whose path holds a bidi control character is refused; Ctrl+V then sends a bare Ctrl+V.
- A VM that skipped a certificate of a `tls.extraCa` bundle installs it at the first launch and restarts its engine once.
