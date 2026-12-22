# Moving from pinata 1.6.0 or 1.7

<!-- @deprecated Remove after 2027-02-06: this file, its link in README.md and its entry in test/deprecations.test.ts. -->

For a Mac on pinata 1.6.0 or 1.7; on 1.7 only steps 1.2, 2 and 6, the MCP note of step 5, the rows `pinata config` names and the prune note apply.

## 1. Before you update

1. Write down every private registry and GitLab host the sandbox uses: an npm registry in `~/.npmrc`, a pip index, a server in `~/.m2/settings.xml`, glab. 1.6.0 read these on your Mac; now each answers 401, and glab is not installed, until you add its recipe from [TOOL-CREDENTIALS.md](launcher/TOOL-CREDENTIALS.md).
2. Drop `--yes` and `--no-mcp-import` from scripts: they are unknown options. Pinata asks only on a terminal without `CI`. A script's `pinata init` run from a terminal still asks via `/dev/tty`: set `CI=1`.

## 2. Update

```bash
pinata update
```

Without `update.command` it ends with `unknown install option "--yes"`, which the old updater passes to the new `pinata install`. Pinata is updated: do step 3, then `pinata install`.

Pinata no longer installs, updates or knows the extensions: run `pi install npm:@zharskiy/pinata@<version>` or `pi update`. Merge `env`, `agentFiles`, `writeBack.add` and `daily` of [config.fragment.json](examples/company/config.fragment.json) into your config, or the sandbox loses the extensions' settings and write-back, subagents' user agents and user scope, and update notices, and your Mac the daily prune.

## 3. Fix the config

Run `pinata config`; a removed key stops it and every launch, one at a time: fix each until the config shows.

| Remove | Write instead |
| --- | --- |
| `credentials.derive` | nothing; host pi's hosts are all derived |
| `resources.cpus`, `resources.memoryGiB` | nothing; `vm.cpus`, `vm.memoryGiB` size the VM |
| `vm.releaseFileCache` | nothing; the release is always on |
| `sessions.host` | nothing; sessions are on your Mac |
| a rule's `port`, `pathPrefix`, `header`, `template`, a non-`command` `secret` | a `placeholder` and a `command` secret ([rules](launcher/CONFIGURATION.md#rules-you-write)) |
| a `file` in `tls.extraCa` | the CA in your login keychain, its `sha256` from `pinata doctor` |
| `mounts.binds`, `terminal`, `egress.deny`, `writeBack.exclude` | nothing |
| a volume's `name`, or only its `target` | the target as a string; a named one starts empty |
| a service's `image`, `user`, `env`, `tmpfs`, `shmMiB` | its server in `image.packages` |
| `env.allow`, `image.npmGlobal` | `env.set`, `image.lockfile` |
| `*.` or `:port` in `egress.allow` or `privateHosts` | plain names; a grant for a port |
| in `writeBack.add`, `settings.json` or a `type` but `string`, `enum`, `json` | nothing, or `json` |

Old `sessions.host: false` sessions leave `/resume` and stay in `~/.pi/agent/sessions/<slug>/` of volume `pinata-agent-<id>`, `pinata` VM.

Then add the recipe for each host from step 1.1. `GITLAB_TOKEN` and `GITLAB_HOST` from your shell no longer reach the sandbox; the glab recipe sets the token.

## 4. Check agent files

Agent files in `~/.pi/agent/agents/` and in each project's `.pi/agents/` are read as YAML now. A file that is not valid YAML does not load, and pi warns `pi-subagents: invalid agent file <path>: <message>`; the other files load.

- Quote a value that holds `: `. Files `/agents create` wrote in 1.6.0 left the description unquoted, so check those first.
- A ` # text` after a value is a comment, no longer part of the value: quote such a value too.
- `null` and `~` read as no value. A key given twice, or text after a quoted value, is refused.

## 5. After the update

- `/agents setup <agent> model=…` saves nothing now. Run `/agents setup` alone for its form, or edit `agents` in `~/.pi/agent/pi-subagents.json`.
- Start pi in a project that installs from a private registry. A 401 means its recipe is missing or the secret is not found on your Mac; when pi exits, pinata names the rule among the blocked hosts.
- `pinata install` imports no MCP servers and `/mcp-import` is gone; [import-mcp.mjs](examples/company/lib/import-mcp.mjs) is an example to copy.

## 6. Remove the old boot job

`pinata install` of 1.3.0 to 1.7.0 left a boot job `local.pinata.maxfiles` that raises `kern.maxfiles` at each startup. Leaving it is harmless.

To remove it (the job may not be loaded):

```bash
sudo launchctl bootout system/local.pinata.maxfiles || true
sudo rm -f /Library/LaunchDaemons/local.pinata.maxfiles.plist
```

`kern.maxfiles` returns to the macOS default at the next restart.

## Changed, nothing to do

- Prune uses no marker files; the `.pi-prune/` folders and `~/.pi/agent/pi-prune/live/` older releases wrote can be deleted. The sweep removes nothing younger than 30 days.
- Counts group thousands: `1,500 lines`, not `1500`.
- Ctrl+V sends a bare Ctrl+V for a clipboard image path with a bidi control character.
- A VM that skipped a `tls.extraCa` certificate installs it at first launch and restarts its engine once.
