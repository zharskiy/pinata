# pinata configuration

Every setting of the sandbox. For installing and everyday use, see [README.md](README.md); for what each setting weakens, [THREAT-MODEL.md](THREAT-MODEL.md). The full reference, with bounds and validation rules, is [schema/sandbox-config.schema.json](schema/sandbox-config.schema.json).

## Where the config lives

One JSON file, `~/.pi/agent/pinata/config.json` (under `PI_CODING_AGENT_DIR` when set, or where `PINATA_USER_CONFIG` points). It belongs to the user who runs pinata, and nothing in a project folder adds to it.

- A key you set replaces its default.
- `pinata init` is the only writer, and changes only `workspaceRoot`, the `vm` sizes and `writeBack.enabled`.
- An invalid value or unknown key stops the launch and names the key. `pinata config` shows the result and each key's source.

## When changes apply

Most changes apply at the next `pi`. Some live in the proxy on your Mac that serves every session of a pinata state folder:

| change | applies |
| --- | --- |
| grants (`pinata egress allow`, `revoke`) | at once, also to running sessions |
| `egress.allow`, `egress.deny`, `egress.privateHosts` | to every running session at the next `pi`, in any folder |
| credential rules, `env` secrets, the parent proxy, `tls.extraCa` | once every pi of the state folder has exited |
| `vm` size and the VM's shares (`workspaceRoot`, a new `mounts.binds` source) | at the next launch with no other session running, which restarts the VM |
| `services` | at the next launch with no other session running |
| `writeBack` | from the next launch |
| `image`, `env.set`, `resources`, `mounts`, `setup` | the next launch's container |

The latest launch sets the network settings for every session, so two folders cannot run different `egress` lists at once.

## One config for every session

There are no profiles and no per-project config, so:

- `setup` and `services` run in every repository pi starts in. Write each `setup` command to do nothing, quickly, where it does not apply.
- A `mounts.volumes` entry is one volume shared by every repository.
- `egress`, `credentials`, `tls`, `env`, `resources`, the image and your grants are the same in every folder.

## All keys

| key | default | meaning |
| --- | --- | --- |
| `workspaceRoot` | not set: pi does not start | the folder that holds your projects |
| `egress.allow` | `[]` | hosts the sandbox may reach |
| `egress.deny` | `[]` | hosts never reachable |
| `egress.privateHosts` | `[]` | hosts that may resolve to private addresses |
| `egress.hostMcp` | `[]` | MCP servers on your Mac's `localhost` |
| `image.packages` | none | Debian packages added to the image |
| `image.npmGlobal` | none | global npm packages, `name@version` |
| `image.dockerfile` | none | a file of Dockerfile lines, run as root |
| `image.lockfile` | none | a `pnpm-lock.yaml` the image installs |
| `credentials.derive.hosts` | every host | derive credentials from host pi files only for these hosts; `[]` for none |
| `credentials.rules` | `[]` | credentials you define |
| `tls.extraCa` | `[]` | extra CA certificates to trust |
| `mounts.volumes` | `[]` | folders kept in shared volumes |
| `mounts.binds` | `[]` | host paths mounted read-only |
| `setup` | `[]` | commands run before pi at every launch |
| `services` | `[]` | long-running processes reached on `localhost` |
| `env.allow` | `[]` | shell variables passed in besides the terminal ones |
| `env.set` | none | variables with a fixed value |
| `resources.pids` | `4096` | processes and threads of each container |
| `resources.openFiles` | engine default | open files of each process |
| `resources.shmMiB` | engine default, 64 | size of `/dev/shm` |
| `vm.cpus`, `vm.memoryGiB`, `vm.diskGiB` | the VM's size at creation | the size of the VM all containers share |
| `writeBack.enabled` | `true` | copy listed settings changed inside back to your Mac |
| `writeBack.exclude`, `writeBack.add` | none | change that list |
| `agentFiles` | `[]` | more entries of pi's agent folder copied in read-only |
| `terminal.clipboard` | `true` | bridge copy, pasted image paths and Ctrl+V images |
| `update.check` | none | host program that reports available updates |
| `update.command` | none | host program `pinata update` runs instead of npm |
| `daily` | none | host commands run once a day |

## Network access

The sandbox reaches a host only when `egress.allow`, a credential or a grant names it, or it is `pi.dev`, pi's model list. `egress.deny` wins over all of them. No package registry is allowed by default:

| Registry | Hosts |
| --- | --- |
| npm | `registry.npmjs.org`, `registry.yarnpkg.com`, `repo.yarnpkg.com` |
| PyPI | `pypi.org`, `files.pythonhosted.org` |
| GitHub | `github.com`, `codeload.github.com`, `objects.githubusercontent.com`, `raw.githubusercontent.com`, `release-assets.githubusercontent.com` |
| Maven | `repo.maven.apache.org`, `repo1.maven.org` |
| Gradle | `plugins.gradle.org`, `plugins-artifacts.gradle.org`, `services.gradle.org`, `downloads.gradle.org` |
| Go | `proxy.golang.org`, `sum.golang.org` |
| Cargo | `crates.io`, `index.crates.io`, `static.crates.io` |

### Allow, deny and private hosts

- `egress.allow` takes `host` (port 443), `host:port`, or `*.corp.example`, exactly one label deeper. Plain HTTP never leaves.
- `egress.deny` takes `paste.example.com`, which also denies every name under it, or `*.example.com`.
- The proxy refuses a name that resolves to private or loopback addresses, so a DNS answer someone else controls cannot reach your network. `egress.privateHosts` lets reachable names resolve there; it makes nothing reachable on its own.

### MCP servers on your Mac

An MCP server on your Mac's `localhost`, such as an IDE's, is out of reach unless `egress.hostMcp` names it:

```json
{ "egress": { "hostMcp": ["jetbrains"] } }
```

The server's url in `~/.pi/agent/mcp.json` must be plain `http` on loopback. Inside it reads `http://jetbrains.mcp.pinata.internal/<same path>`, and only that path is forwarded, without credential headers. A disabled server gets no route. Pi drops a stream that sends nothing for 5 minutes and opens it again; pi's `httpIdleTimeoutMs` setting lifts that. This lets the sandbox act on your Mac through that server; read [THREAT-MODEL.md](THREAT-MODEL.md) first.

### Grants

A grant allows a host from the command line, for every session, at once and until revoked:

```console
$ pinata egress allow git.example.com:8443
$ pinata egress revoke git.example.com
$ pinata egress list --denied
```

A grant cannot override `egress.deny`. `list --denied` shows what the proxy blocked.

### Blocked hosts

A blocked request gets a 403 page, and when pi exits pinata prints one line per blocked host, from any session, with the fix.

## Image

Debian bookworm with Node 24, git, ripgrep, curl, jq, python3 and your host pi's version of pi. There is no `gh` ([recipe](#the-github-cli)) and no `glab` ([recipe](TOOL-CREDENTIALS.md#glab)).

```json
{ "image": { "packages": ["openjdk-17-jdk-headless"], "npmGlobal": ["typescript@5.6.3"] } }
```

`image.lockfile` names a `pnpm-lock.yaml` of registry sha512 packages locking the host's pi, installed with its `package.json` and `pnpm-workspace.yaml`, no scripts or `.npmrc`. `packageManager` must be `pnpm@x.y.z+sha512.<hash>` of a self-contained pnpm such as pnpm 11; that pnpm stays on `PATH`, and `npmGlobal` is refused.

`image.dockerfile` names a file whose lines, without `FROM`, run as root after pinata's steps, so treat the file as code you run. The image is rebuilt when pi, these keys or the CAs change. Image builds reach the network from the VM directly, outside the allow-list.

## Build output and caches

### Build output

Build output such as `node_modules` is shared with your Mac, built for Linux.

### Volumes

Your home inside lives in memory. `mounts.volumes` keeps chosen folders in volumes that every sandbox of yours mounts, whatever the folder, until `pinata restart`:

```json
{ "mounts": { "volumes": ["~/.npm", { "target": "~/.m2/repository", "name": "maven", "source": "~/.m2/repository" }] } }
```

`~/` is the sandbox home. Name `~/.m2/repository`, not `~/.m2`, so `settings.xml` and its credentials stay on your Mac. A `name` equal to a [service volume](#services) mounts that volume. Every sandbox can write every volume, so use them for caches.

A volume stays when you drop its entry, so it keeps its files if you add the entry back. `pinata doctor` lists the volumes that no container uses and the config no longer names, with their size, the entry each was created for where known, and the command that removes them.

#### Copy a folder into a volume

With a `source`, a folder of your Mac, the volume gets a copy once, at the first launch that finds none, before `setup`. Links are copied as links, files already there stay, and a failed copy warns and retries next launch. Delete `.pinata-seeded` at the top of the volume inside the sandbox to copy again. Nothing flows back.

### Read-only binds

```json
{ "mounts": { "binds": [{ "source": "~/reference/schemas", "target": "/etc/schemas" }] } }
```

The source must exist, and may not be your home or above it, a credential folder, pinata's or pi's folders, or overlap the workspace root. A file source shares its parent folder with the VM read-only, sibling files included. A new source adds a VM share, which restarts the VM at a launch with no other session.

### Mount targets

Targets are absolute or start with `~/`. The schema lists the refused ones: the home and `/tmp`, where the sandbox mounts its own; system folders the image and pinata's root commands need; files such as `/etc/passwd` that steer every program; and credential folders. A symbolic link in the image at or above a target leads the mount where it points.

## Setup commands

```json
{ "setup": [["npm", "ci", "--prefer-offline"], ["sh", "-c", "test -e .venv/.done || (uv sync && touch .venv/.done)"]] }
```

Commands run in order at every launch, before pi, in the repository root, without a shell; a non-zero exit stops the launch. Make each fast when there is nothing to do: check a marker first, write it last. A background process holding the output keeps the launch waiting, so start servers as [services](#services).

## Services

Processes such as a database, in containers of their own. Every session of a state folder shares one set and its data, from the first session to the last; the agent reaches each port on `localhost`:

```json
{
  "services": [
    {
      "name": "db",
      "image": "registry.example.com/db:16",
      "command": ["db-server", "--listen", "0.0.0.0:5432", "--data", "/data"],
      "ports": [5432],
      "volumes": [{ "name": "db-data", "target": "/data" }],
      "ready": { "command": ["db-ready", "--port", "5432"], "timeoutSeconds": 60 }
    }
  ]
}
```

- Listen on `0.0.0.0`: a forwarder in the agent's container passes `localhost:<port>` on to the services.
- A service gets only its `env`, no workspace, home or credentials, and leaves only through the proxy (`HTTPS_PROXY=http://pinata-proxy:3128`).
- `command` is visible to the agent, so pass secrets in `env`. Keep data in `volumes`; an image `VOLUME` is lost with the container.
- To let the agent read a service's files, such as its logs, add a `mounts.volumes` entry with the service volume's `name`; every service that mounts it then runs as `1000:1000`.
- A service without `memoryGiB` can use the whole VM, and none has a CPU limit.

## VM size

```json
{ "vm": { "cpus": 4, "memoryGiB": 8, "diskGiB": 80 } }
```

`pinata init` sets these for Custom and removes them for Automatic, which sizes the VM from this Mac. A size this Mac cannot give is refused at launch. A disk never shrinks. The agent's container may use the whole VM; services' `memoryGiB` together above `vm.memoryGiB` is an error.

### Container limits

```json
{ "resources": { "pids": 8192, "openFiles": 65536, "shmMiB": 1024 } }
```

Raise `pids` for builds with many workers or JVM threads. Raise `shmMiB` for browsers and some test runners; it counts against the container's memory.

### File cache

The VM holds an open file on your Mac per file it cached, so a very large build can exhaust the Mac's limit. A service in the VM drops that cache when the count nears a limit computed from your Mac's limits; it goes away with the VM, and `pinata doctor` says whether it runs. Nothing turns it off.

Pinata never raises `kern.maxfiles` or `kern.maxfilesperproc`: macOS frees the VM's files only near the latter, so raising it only delays a harder failure.

## Settings written back

Listed settings pi changes inside are copied to your Mac when pi exits; your Mac wins a conflict. The built-in list holds the model, thinking level, theme and display preferences of `settings.json`. Each `pi-<name>.json` in `add` is copied whole into the sandbox at every launch, even with no keys or write-back off. [The rollout example's fragment](../examples/company/config.fragment.json) configures pinata's extensions.

```json
{ "writeBack": { "exclude": { "settings.json": ["theme"] }, "add": { "settings.json": { "editorPaddingX": { "type": "integer", "min": 0, "max": 8 } } } } }
```

`exclude` stops built-in keys and `add` names keys with the check their value must pass. Never add a file that holds secrets. No config can add credentials, commands, paths or package keys, since your Mac would run or trust them; the agent can set an added key to anything its check allows, so give it the narrowest check.

## Agent files

`agentFiles` names entries of pi's agent folder copied in read-only at each launch like its prompts, skills, themes and extensions, minus secret-looking names. A secret-looking name, credential files, `sessions`, `bin` and pinata's folder are refused; settings files go in `writeBack.add`.

## Workspace root

```json
{ "workspaceRoot": "~/work" }
```

Required; `pinata init` sets it. Pi starts only inside it and refuses a repository whose git dir lies outside. The sandbox sees the whole root read-write, so keep only your own projects there. The VM shares the root, never your whole home, so the root may not be your home, hold it, or be a system or credential folder.

## Variables passed into the sandbox

`TERM`, `COLORTERM`, `TERM_PROGRAM`, `TERM_PROGRAM_VERSION`, `LC_TERMINAL`, `LC_TERMINAL_VERSION`, `COLORFGBG` and `TMUX` are always passed in, and `env.allow` adds shell variables to them. Names that look like secrets, proxy variables and names pinata sets are refused, and a value that looks like a credential stays on your Mac. The image's only locale is `C.UTF-8`, so a forwarded `LANG` needs its locale generated in `image.dockerfile`.

Inside, `PINATA=1` marks the sandbox, `PINATA_STATUS` names a JSON file of what the config gives the agent, without tokens or host paths, the proxy variables point at `http://pinata-proxy:3128` with `localhost` excluded, and `TZ` is your Mac's.

### Fixed variables

```json
{ "env": { "set": { "CI": "1", "GRADLE_OPTS": "-Xmx2g" } } }
```

Values are taken as written and win over `env.allow`. The agent sees every value, so secrets belong in [credentials](#credentials).

A whole value `$PINATA`, `$PINATA_LAUNCH_ID` or `$PINATA_SESSION_NOTICE` copies that variable wherever pinata sets it, the notice also for `pi --no-sandbox`; any other `$PINATA…` is refused.

## Git settings

Git on both sides shares `.git`, and a `git status` that rewrites `.git/index` makes the other side fail on `index.lock`. So `pinata install` sets `GIT_OPTIONAL_LOCKS=0`, `core.checkStat=minimal` and `core.trustctime=false` on your Mac, in marked blocks of your shell profile and global git config, and in the sandbox.

## Credentials

### Derived credentials

Every launch reads host pi's `auth.json`, provider API keys in your shell, `models.json`, `mcp.json` HTTP servers and your git identity. Inside they hold placeholders the proxy replaces. Package registries and glab get nothing: add their [recipes](TOOL-CREDENTIALS.md).

- An HTTP MCP server with a secret-like url query is left out; use a header.
- Headers of a provider, model or override get a rule. Other `models.json` and `mcp.json` fields follow the [name and value rules](#secrets-of-stdio-mcp-servers), request-body ones only the value rule, plus header names in `headers`; a plain value in `secrets: { … }` stays.

### Rules you write

```json
{ "credentials": { "rules": [{ "id": "llm-gateway", "host": "gateway.example.internal", "header": "authorization", "template": "Bearer {secret}", "secret": { "command": ["/usr/local/bin/example-sso", "token"] } }] } }
```

A rule makes its `host` (and optional `port`, `pathPrefix`) reachable and sets `header` from `template` or swaps a `placeholder` (`pinata-…` or `sk-pinata-…`) you put in a tool's config for the secret. Your rules win over derived ones.

| `secret` | the secret is |
| --- | --- |
| `{ "env": "NAME" }` | a variable of the shell that runs `pi` |
| `{ "file": "/path", "key": "/a/b" }` | a value at a JSON pointer in a host file |
| `{ "file": "/path", "format": "npmrc", "key": "…" }` | a value in an `npmrc`, `ini` or `maven-servers` file |
| `{ "command": ["cmd", "arg"] }` | a host command's output, or `{ "token", "expiresAt" }` |
| `{ "piAuth": "<provider>" }` | host pi's credential; `"bearer": true` for its bearer token |
| `{ "mcpOAuth": { "server": "<name>", "url": "https://…" } }` | the token of an MCP server signed in with `pi mcp login` |

`env` and `file` take `"url": "password"` or `"url": "username"` for part of a URL. A command is first checked when the proxy needs it and runs with a minimal environment, so give an absolute path; a password-manager CLI that needs a session variable fails. Its result is kept for 300 s, or until 30 s before its `expiresAt`.

### Secrets of stdio MCP servers

A stdio server's env and flag values become placeholders when:

- the name, split into words (`camelCase` too), has a word ending in `token`, `secret`, `password`, `passwd`, `passphrase`, `authorization`, `cookie`, `credential`, `apikey` or `privatekey`, the word `pass`, `pat`, `jwt` or `dsn`, or ends in `key`, and does not start or end with a qualifier such as `file`, `path`, `url`, `max` or `timeout`;
- an env value contains `${` or starts with `!`;
- the value is a `Bearer`, `Basic` or `Token` value, a JWT or a URL with a user, password or secret-like query.

Empty values, `true`, `false`, `yes`, `no`, `on`, `off` and numbers stay. A placeholder needs a rule for the host the server calls.

### MCP sign-in

MCP servers sign in on your Mac: a launch runs `pi mcp login <name>` when a token is missing, and the proxy opens a browser sign-in when one expires. Ctrl-C at the paste prompt skips it and the launch goes on without that token; a skipped or failed sign-in is not retried at launch for 24 h. A server only in a project's `.pi/mcp.json` gets no token; add it with `pi mcp add`.

## Corporate proxy and TLS inspection

### Parent proxy

The proxy forwards through `HTTPS_PROXY` and `NO_PROXY` of the shell that runs `pi`, not the macOS system proxy or a PAC file. Only an `http://` URL works; NTLM and Kerberos need a relay such as `px` or `cntlm`. Image builds skip a proxy with a user or password, since it would be written into the image, so build once on a network that needs none.

### Extra CA certificates

```json
{ "tls": { "extraCa": [{ "sha256": "3F:A1:...:9C" }, { "file": "~/corp-ca.pem" }] } }
```

`sha256` names a CA in the macOS System or login keychain and is the same on every Mac; elsewhere use `file`, a PEM. The proxy, image builds, the container, every JDK in the image and the VM's engine trust them. A self-signed v1 root without the CA flag is accepted, and a CA you remove stays trusted in containers of the old image until the rebuild ([THREAT-MODEL.md](THREAT-MODEL.md)).

Behind Zscaler or another inspecting proxy:

1. Run `pinata doctor`. Its `tls inspection` check prints `{ "sha256": "<fp>" }`, or, when the root CA is in no keychain, the issuer: get it as PEM from IT and use `{ "file": "<path>" }`.
2. Add that line to `tls.extraCa`.
3. Quit every sandboxed pi and launch again.

## Databases and other services

No container engine runs inside, so `docker compose` and Testcontainers fail. Use [`services`](#services), or install the server with `image.packages` and run it inside with its output redirected.

## Update

`update.check` runs on your Mac at every interactive launch, with `PINATA_VERSION` and `PINATA_PI_VERSION` set, and prints one JSON object; pi does not wait for it:

```json
{ "status": "required", "message": "Run `pinata update`.", "changelog": { "id": "2026-11-20", "title": "Acme Changelog", "markdown": "- pinata 1.2.1" } }
```

`status` is `current`, `available` or `required`. Pinata hands it over in `PINATA_SESSION_NOTICE`; [update-notice](../pi-extensions/extensions/update-notice/README.md) shows it once `env.set` maps it, the changelog once per `id`. In the sandbox the changelog needs write-back on, and shows every launch unless `add` lists its seen key.

The check also runs on `pi --no-sandbox`; one not answered when pi starts falls back to the last answer for the same pinata and pi versions. With `update.check` set, pi in the sandbox hides its own changelog block after a pi update; host pi still shows it once.

`update.command` replaces `pinata update` and runs `pinata install` itself. Give both programs an absolute path outside every folder a sandbox can write, so no sandbox can change them.

## Daily commands

```json
{ "daily": [["$PINATA_PI", "--no-session", "-p", "/prune sweep"]] }
```

Run on your Mac once a day, started by the first launch, `pinata stop` or session end once the daily sweep is due and the engine is up. They run in order in the background, without a shell, from your home folder, with your shell's environment plus `PINATA_VERSION` and `PI_CODING_AGENT_DIR`. A first item `$PINATA_PI` runs pinata's host pi, not the sandboxing `pi` on your `PATH`; without one the command is skipped.

One running over 5 minutes is killed; a failure does not stop the next. Up to 1 MiB of output a day goes to `daily/daily.log` in the state folder, and the next launch shows each failure once. Pinata skips, with a warning, a command with an absolute item in a folder a sandbox can write.

## Sharing one config across a team

Copy the same file to each Mac. Start from [examples/config.json](examples/config.json); [examples/company/](../examples/company/README.md) shows a rollout.

## Recipes

Merge each with the keys you already have. npm, pip, Maven and glab are in [TOOL-CREDENTIALS.md](TOOL-CREDENTIALS.md).

### The GitHub CLI

```json
{
  "image": { "packages": ["gh"] },
  "env": { "set": { "GH_TOKEN": "pinata-6a1f0c2e9b7d4a3851e0f2c4" } },
  "credentials": {
    "rules": [
      { "id": "github", "host": "github.com", "placeholder": "pinata-6a1f0c2e9b7d4a3851e0f2c4", "secret": { "command": ["/opt/homebrew/bin/gh", "auth", "token", "--hostname", "github.com"] } },
      { "id": "github-api", "host": "api.github.com", "placeholder": "pinata-6a1f0c2e9b7d4a3851e0f2c4", "secret": { "command": ["/opt/homebrew/bin/gh", "auth", "token", "--hostname", "github.com"] } },
      { "id": "github-uploads", "host": "uploads.github.com", "placeholder": "pinata-6a1f0c2e9b7d4a3851e0f2c4", "secret": { "command": ["/opt/homebrew/bin/gh", "auth", "token", "--hostname", "github.com"] } }
    ]
  },
  "setup": [
    ["git", "config", "--global", "credential.https://github.com.helper", "!gh auth git-credential"],
    ["git", "config", "--global", "--add", "url.https://github.com/.insteadOf", "git@github.com:"],
    ["git", "config", "--global", "--add", "url.https://github.com/.insteadOf", "ssh://git@github.com/"]
  ]
}
```

1. Make your own placeholder: `pinata-` and the output of `openssl rand -hex 12`.
2. Replace `/opt/homebrew/bin/gh` with `command -v gh` on your Mac.
3. For git alone, drop `gh` and `GH_TOKEN` and use the helper `!f() { echo username=x-access-token; echo password=<placeholder>; }; f`.
4. For downloads, allow `codeload.github.com` and `objects.githubusercontent.com`.
5. For GitHub Enterprise, repeat the rules and `setup` lines for its host and set `GH_HOST` or `GH_ENTERPRISE_TOKEN`. That token is one value for every enterprise host, so two hosts with different tokens need a `~/.config/gh/hosts.yml` written from `setup`, with each host's placeholder.

### Git remotes with SSH URLs

The sandbox has no SSH keys. For a host without a [glab](TOOL-CREDENTIALS.md#glab) or [GitHub](#the-github-cli) recipe:

```json
{
  "env": { "set": {
    "GIT_CONFIG_COUNT": "2",
    "GIT_CONFIG_KEY_0": "url.https://git.example.internal/.insteadOf", "GIT_CONFIG_VALUE_0": "git@git.example.internal:",
    "GIT_CONFIG_KEY_1": "url.https://git.example.internal/.insteadOf", "GIT_CONFIG_VALUE_1": "ssh://git@git.example.internal/"
  } },
  "credentials": { "rules": [{
    "id": "git-example", "host": "git.example.internal", "header": "authorization", "template": "Basic {secret}",
    "secret": { "command": ["/bin/sh", "-c", "printf '%s' \"git:$(/usr/bin/security find-generic-password -s git-example -w)\" | /usr/bin/base64"] }
  }] }
}
```

The command prints `user:token` in base64. Add the host to `egress.privateHosts` when it resolves to an internal address.

### A JDK in a volume

A JDK installed after the image build gets the sandbox CAs and proxy from `trust-jdk.sh`, safe to rerun:

```json
{
  "mounts": { "volumes": ["/opt/jdks"] },
  "setup": [["sh", "-c", "for home in /opt/jdks/*/; do [ -d \"$home\" ] || continue; /usr/local/lib/pinata/trust-jdk.sh \"$home\"; done"]]
}
```

A folder that is not a JDK stops the launch, so keep only JDKs there.

### A private HTTPS package server

```json
{
  "egress": { "allow": ["packages.example.internal"], "privateHosts": ["packages.example.internal"] },
  "env": { "set": { "PIP_INDEX_URL": "https://packages.example.internal/pypi/simple/", "NPM_CONFIG_REGISTRY": "https://packages.example.internal/npm/" } }
}
```

Use `https://` and keep credentials out of the URL; a [credential rule](#rules-you-write) for the host replaces the `egress.allow` entry.

### Several toolchain versions and a headless browser

Add `chromium` with `image.packages`, keep a version manager's folder such as `~/.local/share/mise` in a volume, and raise `resources.shmMiB` for the browser.

## Known limits

- Provider `/login` fails inside; log in on the host.
- Plain HTTP and model servers on your Mac's `localhost` are unreachable, except `egress.hostMcp` servers.
- DNS inside resolves no outside name, so a tool must send its request to the proxy by name rather than resolve the host first.
- A provider whose client reads the API host from the token may refuse a placeholder; the doctor shows a 401 or 403.
- Image pulls send no registry credentials, so a service image must be pullable anonymously.
- A custom host session dir (`PI_CODING_AGENT_SESSION_DIR`, `sessionDir`, `--session-dir`), or a host agent dir at the sandbox's own `/home/pi/.pi/agent`, is not shared: sandbox sessions then stay in the shared agent volume, where any session can read and change them, and `pinata restart` deletes them. Host sessions started in a subfolder are not visible inside.
- Handoff documents of sandboxed sessions live in the container's `/tmp` and are gone when it exits.

## Environment variables pinata reads

| variable | effect |
| --- | --- |
| `PINATA_USER_CONFIG` | path of the config file |
| `PINATA_STATE_DIR` | state folder, default `pinata/state` in the agent folder |
| `PI_CODING_AGENT_DIR` | host pi's agent folder; config and state follow it |
| `PINATA_ROOT` | projects folder when the config names none; `pinata install` then asks nothing |
| `PINATA_PLAIN` | `pinata init` and `pinata install` ask plain numbered questions |
| `CI` | `pinata init` and `pinata install` ask nothing and apply the current settings |
| `COLIMA_HOME` | ignored; pinata uses `~/.colima/pinata` |
