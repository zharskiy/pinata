# Moving from pinata 1.6.0 or 1.7

<!-- @deprecated Remove after 2027-02-06: this file, its link in README.md and its entry in test/deprecations.test.ts. -->

For a Mac on pinata 1.6.0 or 1.7; on 1.7 only steps 2 and 6, the rows `pinata config` names and the prune note apply.

## 1. Before you update

1. Write down every private registry and GitLab host the sandbox uses: an npm registry in `~/.npmrc`, a pip index, a server in `~/.m2/settings.xml`, glab. 1.6.0 read these on your Mac; now each answers 401, and glab is not installed, until you add its recipe from [TOOL-CREDENTIALS.md](launcher/TOOL-CREDENTIALS.md).
2. If `update.command` is set and its script runs `pinata install`, set `PINATA_NO_MCP_IMPORT=1` for it, as [update.sh](examples/company/update.sh) does. Without it this update imports MCP servers again or asks which apps to import from.

## 2. Update

```bash
pinata update
```

If it stops with `config: <key> was removed`, pinata is updated: do step 3, then `pinata install`. This happens when the VM is missing or `workspaceRoot` is not set.

Pinata no longer installs, updates or knows the extensions: run `pi install npm:@zharskiy/pinata@<version>` or `pi update`. Without the kit, merge `env`, `agentFiles`, `writeBack.add` and `daily` of [config.fragment.json](examples/company/config.fragment.json) into your config, or the sandbox loses the extensions' settings and write-back, subagents' user agents and user scope, and update notices, and your Mac the daily prune.

## 3. Fix the config

Run `pinata config`. A removed key stops it and every launch, naming one key and its replacement at a time: fix it and run again until the config shows.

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
| a `pi-<name>.json` file in `writeBack.exclude` (`is not a file of the built-in write-back list`) | that file in `writeBack.add` with only the keys to copy back |

Old `sessions.host: false` sessions leave `/resume` and stay in `~/.pi/agent/sessions/<slug>/` of volume `pinata-agent-<id>`, `pinata` VM.

Then add the recipe for each host from step 1.1. `GITLAB_TOKEN` and `GITLAB_HOST` from your shell no longer reach the sandbox; the glab recipe sets the token. `credentials.derive.hosts` now limits only pi's own credentials, not a registry's or GitLab's.

## 4. Check agent files

Agent files in `~/.pi/agent/agents/` and in each project's `.pi/agents/` are read as YAML now. A file that is not valid YAML does not load, and pi warns `pi-subagents: invalid agent file <path>: <message>`; the other files load.

- Quote a value that holds `: `. Files `/agents create` wrote in 1.6.0 left the description unquoted, so check those first.
- A ` # text` after a value is a comment, no longer part of the value: quote such a value too.
- `null` and `~` read as no value. A key given twice, or text after a quoted value, is refused.

## 5. After the update

- `/agents setup <agent> model=…` saves nothing now. Run `/agents setup` alone for its form, or edit `agents` in `~/.pi/agent/pi-subagents.json`.
- Start pi in a project that installs from a private registry. A 401 means its recipe is missing or the secret is not found on your Mac; when pi exits, pinata names the rule among the blocked hosts.
- A `pinata install` you run by hand asks which apps to import MCP servers from ([how](launcher/README.md)).

## 6. Remove the old boot job

`pinata install` of 1.3.0 to 1.7.0 left a boot job `local.pinata.maxfiles` that raises `kern.maxfiles` at each startup. Leaving it is harmless.

To remove it (the job may not be loaded):

```bash
sudo launchctl bootout system/local.pinata.maxfiles || true
sudo rm -f /Library/LaunchDaemons/local.pinata.maxfiles.plist
```

`kern.maxfiles` returns to the macOS default at the next restart.

## Changed, nothing to do

- `env.allow` defaults to `[]`, and the terminal variables (`TERM`, `COLORTERM`…) are always passed in, listed or not.
- Prune keeps sessions a running pi holds by their recent file times, not marker files; the `.pi-prune/` folders and `~/.pi/agent/pi-prune/live/` older releases wrote can be deleted. The sweep removes nothing younger than 7 days.
- Counts group thousands: `1,500 lines`, not `1500`.
- A clipboard image whose path holds a bidi control character is refused; Ctrl+V then sends a bare Ctrl+V.
- A VM that skipped a certificate of a `tls.extraCa` bundle installs it at the first launch and restarts its engine once.
