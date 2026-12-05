# pinata

Run the pi coding agent on your Mac as you always do, with the agent kept in a sandbox.

Part of [pinata](../README.md).

## What it does

Pinata installs itself as `pi`. You keep typing `cd <folder> && pi`, and your providers, MCP servers, settings, packages and skills work as before, with the exceptions [below](#what-is-different-inside-the-sandbox).

Pi runs in a Linux container in a Colima VM. The container sees the [workspace root](CONFIGURATION.md#workspace-root), the folder that holds your projects, and nothing else of your home. It never holds your real keys: its only way out is a proxy on your Mac that lets through only allowed hosts and adds your credentials on the way out.

```mermaid
flowchart LR
  subgraph mac["Your Mac"]
    proxy["proxy: allow-list, adds credentials"]
    subgraph vm["Colima VM"]
      box["container: pi and its tools"]
    end
  end
  box -- "every request" --> proxy
  proxy -- "allowed hosts only" --> net["providers, registries, the web"]
```

## Install

You need pi on the host, macOS 13 or newer (Colima's `vz` VM), Node 22.19 or newer with npm, git, and [Homebrew](https://brew.sh) when Colima 0.9.0 or newer is missing, which `pinata install` then installs.

```bash
npm install -g --legacy-peer-deps @zharskiy/pinata@<version>
pinata install [--yes] [--no-mcp-import]
```

Pinata never installs, updates or removes pi. Install it with `curl -fsSL https://pi.dev/install.sh | sh` or `npm install -g @earendil-works/pi-coding-agent`. Pinata uses pi's managed install, else the pi of `npm install -g`, never a `pi` on `PATH` or in a project.

`pinata install` registers pinata's extensions with host pi, writes the `pi` script to `~/.local/bin`, adds marked blocks to your shell profile and global git config, raises `kern.maxfiles` with `sudo`, and runs `pinata init`. Open a new terminal afterwards.

Every install imports the user-scope MCP servers of Claude Code, Cursor and Codex into `~/.pi/agent/mcp.json` and moves a local `/sse` url to the `/mcp` or `/stream` url that answers. On a terminal it first asks which of the apps it found to import from, all ticked, or Nothing; `--yes`, `CI` or no terminal imports from all of them. A server you remove from pi's `mcp.json` comes back: set `"enabled": false` instead, untick its app, or pass `--no-mcp-import`.

`pinata update` installs the latest pinata and runs its `pinata install` without the import. Pi in the sandbox follows the host pi.

### Set up the sandbox

`pinata init` asks which folder holds your projects, the VM size and whether settings changed inside come back to your Mac, then shows a review; nothing is saved until you choose Apply. Run it again to change them. `PINATA_PLAIN=1` asks plain numbered questions, here and in `pinata install`. In a script, name the folder with `PINATA_ROOT`:

```bash
PINATA_ROOT="$HOME/Projects" pinata install
```

## Quick start

1. Start pi in a project: `cd ~/code/my-app && pi`. The first launch builds the image, which takes minutes; behind a TLS-inspecting proxy, set [`tls.extraCa`](CONFIGURATION.md#corporate-proxy-and-tls-inspection) first.
2. Work as usual. A request to a host that is not allowed gets an error page saying what to do.
3. Exit pi. Pinata names each host it blocked and the command that allows it.
4. Allow it for every session, at once: `pinata egress allow docs.example.com`.
5. If something does not work, run `pinata doctor`.

## Everyday use

| command | what it does |
| --- | --- |
| `pi [args...]` | run pi in the sandbox for this repository; pi's exit code is pinata's |
| `pi --no-sandbox [args...]` | run host pi, outside the sandbox |
| `pi install\|remove <source>`, `pi mcp add\|remove\|login\|logout ...`, `pi auth ...`, `pi update [target]`, `pi config`, `pi [command] --help`, `pi --list-models [search]`, `pi --export <file> [out]` | run host pi on your Mac |
| `pi --version` | the pi version the sandbox runs, without starting a sandbox |
| `pinata install [--yes] [--no-mcp-import]`, `pinata update`, `pinata uninstall [--sandbox]` | set up or repair the install, install the latest pinata, or remove it ([Uninstall](#uninstall)) |
| `pinata --version`, `pinata help` | version and usage |
| `pinata init [--yes]` | set up or change the folder that holds your projects, VM size and settings write-back, then apply them to the sandbox VM; --yes asks nothing and applies the current settings |
| `pinata status`, `pinata list` | the sandbox, its sessions, grants and volumes |
| `pinata config` | the effective config and whether each key comes from the config file or the default |
| `pinata egress allow <host[:port]>`, `pinata egress revoke <host[:port]>` | allow a host for every session until revoked, or remove the grant |
| `pinata egress list [--denied]` | the grants, or the hosts the proxy blocked |
| `pinata stop` | stop the services and the sandbox VM when no pi session runs |
| `pinata restart` | delete the sandbox VM with everything in it and create it again, once no pi session runs; the next pi rebuilds the image and reinstalls your extensions |
| `pinata doctor [--verbose]` | prepare the sandbox like pi and report what needs attention by area, with the fix for each problem; --verbose lists every check with its detail |

`pinata restart` also deletes your services' data, the sessions kept inside with `sessions.host` off, and the sandbox data of every other pinata install that shares the VM.

## What is different inside the sandbox

- **Log in on the host.** Provider `/login` does not work inside; run `pi auth login <provider>` or `pi --no-sandbox`.
- **Packages and MCP servers change on the host.** The sandbox picks up `pi install` and `pi mcp add` at its next launch, and installs the package versions your Mac has.
- **Skills come as copies.** Pi's skills, agents, prompts and themes are copied in at every launch, without secret-looking files or links into folders a sandbox can write.
- **Private registries and glab need a recipe.** Your Mac's `~/.npmrc`, `pip.conf` and `~/.m2/settings.xml` give the sandbox nothing, and glab is not installed; [TOOL-CREDENTIALS.md](TOOL-CREDENTIALS.md) has a recipe for each.
- **No Docker.** Declare a database in [`services`](CONFIGURATION.md#services) instead.
- **Only HTTPS leaves.** Your Mac's `localhost` is out of reach, except MCP servers named in `egress.hostMcp`. Raw-socket tools such as `ping` do not work.
- **Home lives in memory.** Keep caches in [`mounts.volumes`](CONFIGURATION.md#volumes); pi's own files live in one volume every folder shares.
- **Build output is shared with your Mac** and built for Linux.
- **Sessions are shared.** `/resume` on your Mac lists sandbox sessions, and a daily prune removes old ones by `/prune`'s days.
- **Clipboard and pasted images work.** Copy reaches the macOS clipboard, and pasted image paths and Ctrl+V images are copied in; `terminal.clipboard: false` turns this off.
- **Some settings come back.** Model, theme and similar preferences changed inside are copied to your Mac when pi exits ([Settings written back](CONFIGURATION.md#settings-written-back)).

### Where pi can start

Pi starts in a repository or plain folder inside the [workspace root](CONFIGURATION.md#workspace-root), and not at all while it is unset. Wherever it starts, the sandbox sees the whole root, read-write. A repository whose git data lies outside the root is refused, and so are your home, `/`, system folders and credential folders. If your home is a git repository, pi starts under it only inside a repository of its own.

## What it protects and what it does not

It protects your files outside the workspace root, your secrets, which inside are placeholders the proxy swaps only toward their own host, and your network.

It does not protect:

- **Use of your credentials.** The agent cannot read them but can use them, such as to push or publish.
- **The workspace root.** The agent can change any file of any project there, including `.git/hooks` and packages your Mac runs.
- **Data sent to allowed hosts.**
- **Sessions.** With `sessions.host` on, the default, the agent reads this folder's earlier sessions on your Mac. With it off, every folder's sessions live in the shared agent volume, where any session can read and change them.
- **Your clipboard**, which the agent can write.

The full model is in [THREAT-MODEL.md](THREAT-MODEL.md).

## Configuration

Your settings live in `~/.pi/agent/pinata/config.json`, one file for every folder; nothing in a project configures the sandbox. Every key and recipe is in [CONFIGURATION.md](CONFIGURATION.md).

## Rolling out to a team

[examples/company/](../examples/company/README.md) pins pinata and pi versions, installs and updates every machine, and merges company keys into each user's config. Set [`update.command`](CONFIGURATION.md#update) to run it from `pinata update`, and `update.check` to tell developers when the team moves.

## Troubleshooting

Start with `pinata doctor`.

| symptom | what to do |
| --- | --- |
| `MCP server <name> on your Mac: … did not answer` | Start the IDE's MCP server or fix its url. |
| `CERT_NOT_YET_VALID` | The VM's clock is behind: `pinata stop`, then `pinata doctor`. |
| A provider login is missing or expired | `pi --no-sandbox`, then `/login`. |
| `the sandbox VM does not exist` | Run `pinata init`. |
| `the sandbox VM is running but its engine … does not answer` | Run `pinata stop`, then `pi` again. |
| `the sandbox VM engine is unreachable` | Run `pi` again, else `pinata init`; never a bare `colima start`, which shares your home. |
| A folder is not shared with the VM | Exit your other pi sessions and run `pi` again. |
| `workspaceRoot: <root> does not exist` | Create or mount the folder, or run `pinata init`. |
| An HTTP 502 about a certificate, or `unable to get local issuer certificate` | Add the line `pinata doctor` prints to [`tls.extraCa`](CONFIGURATION.md#corporate-proxy-and-tls-inspection). |
| A command `is not in the sandbox image` | Add it to `image.packages` or `image.npmGlobal`. |
| `there is no root in the sandbox` | Install packages with `image.packages` and run servers as [services](CONFIGURATION.md#services). |
| `Setting locale failed` | Drop `LANG` from `env.allow`, or generate the locale in `image.dockerfile`. |
| `Too many open files in system` | Run `pinata install` at a terminal to raise `kern.maxfiles`; `pinata stop` frees the files at once. |
| A private npm, pip or Maven registry answers 401 | Add its [recipe](TOOL-CREDENTIALS.md). |
| The npm registry lacks your host pi version | Install a published pi version on your Mac. |
| A running session missed a config change | See [When changes apply](CONFIGURATION.md#when-changes-apply). |

## Uninstall

Exit every pi session, then run `pinata uninstall`. It removes the VM, pinata's state, the `pi` script, the shell and git blocks and the package; your repositories, sessions, config, pi and Colima stay. `pinata uninstall --sandbox` removes only the sandbox, so `pi` runs host pi until the next `pinata install`.

## Development

How it works: [ARCHITECTURE.md](ARCHITECTURE.md). Building and checks: the root [README](../README.md#development).
