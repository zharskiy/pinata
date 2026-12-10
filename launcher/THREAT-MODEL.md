# pinata threat model

What the sandbox protects, what enforces it, what it accepts. Mechanics: [ARCHITECTURE.md](ARCHITECTURE.md); keys: [CONFIGURATION.md](CONFIGURATION.md). Sources under `launcher/`, tests under `launcher/tests/`.

## Assets and trust boundaries

The agent is assumed hostile: it runs anything, writes whatever it can reach and sends anything the proxy lets through. Assets:

- **Host credentials:** pi's `auth.json`, `models.json`, `mcp.json`, `mcp-auth.json`, environment variables, keychain items, files and commands that credential rules read, and parent-proxy passwords.
- **Host files:** the home outside the workspace root, `~/.pi`, and pinata's state and config under `<agent dir>/pinata/`, the proxy CA key included.
- **Host pi sessions** in `<agent dir>/sessions/`.
- **Host git** outside the workspace root: the hooks and config it runs.
- **The network:** hosts the developer can reach (internal services, cloud metadata, private ranges) and their identity toward them.

Boundaries:

- **Container**, one per launch: sees the workspace root read-write, the install's one agent volume, `mounts.volumes` read-write, binds read-only, `<agent dir>/sessions` (every folder's sessions) read-write and the render dir read-only. Its only way out is the relay; it holds no proxy token.
- **Proxy**, one host process per state dir shared by all sessions: holds secrets in memory, decides every connection, terminates TLS only for credential-rule hosts. It trusts pinata, never the container.
- **Host pi helper:** pi's managed install, else the `npm install -g` pi, run with the developer's rights. Nothing the sandbox can write may supply it; a git checkout elsewhere is fine, since Homebrew and nvm install npm inside one.
- **Colima VM:** shares the root and `<agent dir>/sessions` writable, `<state>/vm` and bind folders read-only. Root in the VM reaches exactly those, so the VM is no boundary for shared files, nor between two installs on it.

## Threats and mitigations

### Network egress

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Agent reaches arbitrary hosts | Only allowed, rule, derived and granted hosts pass, on their port; `egress.deny` always wins. | `proxy/policy.ts` | `proxy/policy.test.ts` |
| Tunnel to an allowed name carries another host | A ClientHello whose SNI differs from the CONNECT target, or has none, is refused. | `proxy/policy.ts` (`sniDenial`), `proxy/tunnel.ts` | `proxy/policy.test.ts` |
| Metadata, localhost or private ranges, incl. DNS rebinding | Private and reserved addresses are refused before the tunnel and again at dial time. | `proxy/policy.ts`, `proxy/dial.ts` | `proxy/dial.test.ts` |
| Plain HTTP skips the SNI check | Plain-HTTP requests and port-80 CONNECTs are refused, except host MCP routes. | `proxy/routes.ts` | `proxy/server.test.ts` |
| A VM or host process uses the proxy | The proxy requires the token preamble; only the relay holds the token and serves only its install's subnet. | `proxy/preamble.ts`, `engine/relay-script.ts` | `proxy/preamble.test.ts`, `engine/relay-script.test.ts` |
| Container routes around the relay | The install network is internal with an isolated gateway: no default route, no outside DNS. | `engine/networks.ts` | `engine/engine.test.ts` |
| Host config widens egress | Accepted; `credentials.derive` and `egress.deny` narrow it. | `hostpi/derive.ts` | `hostpi/derive.test.ts` |
| Grants widen egress at run time | Only the host CLI writes grants; deny and the private check still apply. | `grants/store.ts`, `proxy/policy.ts` | `proxy/policy.test.ts`, `proxy/server.test.ts` |
| Parent proxy leaks its credentials | They arrive on stdin and stay in memory; the proxy starts with a minimal environment. | `proxy/parent.ts`, `proxy/child-env.ts` | `proxy/child-env.test.ts` |

### Secrets and placeholders

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Agent reads a real credential | Rendered pi files hold placeholders; a JWT placeholder keeps only lasting claims. | `shared/placeholder.ts`, `provision/render.ts` | `shared/placeholder.test.ts`, `provision/render.test.ts` |
| Secret in a stdio MCP server's env or flags | Placeholder for a secret name (rule below) or a `${…}`, `!…`, bearer-style, JWT or userinfo value. | `hostpi/derive-mcp.ts` | `hostpi/derive.test.ts` |
| Secret in copied agent resources | `agentFiles` refuses credential, session and pinata entries; secret folders, files and keys are skipped; no link into a sandbox-writable folder is followed. | `config/agent-files.ts`, `provision/tree.ts`, `workspace/sandbox-reach.ts` | `config/validate.test.ts`, `provision/render.test.ts`, `workspace/sandbox-reach.test.ts` |
| Secret forwarded by `env.allow` | Pinata's own variables and secret-shaped values are refused. | `container/spec.ts` | `container/spec.test.ts` |
| Secret sent to the wrong place | Substituted only in the rule's or auth-like headers, never query or body; stripped elsewhere; response headers scrubbed. | `proxy/rules.ts`, `proxy/terminate.ts` | `proxy/rules.test.ts`, `proxy/terminate.test.ts` |
| Request escapes a rule's origin or path | Another origin or dot-segment paths get 400; `pathPrefix` matches the decoded path. | `proxy/request-target.ts` | `proxy/request-target.test.ts` |
| Pinata's CA signs any name | The key never leaves the host. Leaves are minted only to terminate rule hosts and, rate-capped, for the denial page below. | `proxy/tls-ca.ts` | `proxy/tls-ca.test.ts` |
| Denial page certificate | Accepted: a denied CONNECT gets a 403 page over TLS with a pinata-CA leaf for the denied name, so the container holds a pinata certificate for a host it may not reach. The host is never resolved or contacted; past the mint rate cap the answer is a plain 403. | `proxy/denial-page.ts`, `proxy/denials.ts` | `proxy/denial-page.test.ts` |
| MCP OAuth tokens leak | They stay in host `mcp-auth.json`; the proxy injects the access token. | `proxy/secrets/mcp-oauth.ts` | `proxy/mcp-oauth.test.ts` |
| Sandbox spams host sign-in tabs | Only a proxy-injected token that expired or was rejected starts `pi mcp login`, rate-limited per server. | `proxy/sign-in.ts` | `proxy/mcp-oauth.test.ts` |
| Extra CA widens trust | Accepted: `tls.extraCa` comes only from the user's config and must be a valid CA. | `proxy/trust.ts`, `vm/vm-trust.ts` | `proxy/trust.test.ts` |

MCP secret names (`isMcpSecretName`): split at camelCase and non-alphanumerics; never secret when the first or last segment is in `QUALIFIERS`; else secret when a segment is `pass`, `pat`, `jwt` or `dsn`, ends in a `SECRET_WORDS` word, or the last segment ends in `key`. Empty, boolean and numeric values are copied.

### Filesystem and mounts

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Launch folder exposes the home or credentials | Refused when it is, holds or lies in a path of `protectedPaths`. | `workspace/guard.ts`, `workspace/mounts.ts` | `workspace/guard.test.ts` |
| VM escape reaches files the host runs | The VM shares only the root, sessions, `<state>/vm` and bind folders; the root may not hold the home or overlap the protected lists. | `workspace/roots.ts`, `vm/shares.ts` | `workspace/roots.test.ts` |
| Privilege gain in the container | Unprivileged user, capabilities dropped but `CHOWN`, `no-new-privileges`, read-only root, pids limit. | `container/spec.ts` (`CHOWN`, read-only root, pids), `engine/container-body.ts` (drops the rest, `no-new-privileges`) | `engine/container-body.test.ts` |
| Loader variables hijack pinata's root exec | Root execs override `PATH` and glibc's unsafe loader variables. | `container/lifecycle.ts` | `container/lifecycle.test.ts` |
| A mount covers a credential store or a root-exec file | Targets may not cover system trees, `/home/pi`, `/tmp`, markers or `PRIVATE_HOME_PATHS`, nor nest. | `config/validate.ts` | `config/mounts.test.ts` |
| Bind exposes a writable or protected path | Sources pass the root guard, overlap no writable mount or share, and are rechecked before create. | `workspace/binds.ts` | `workspace/binds.test.ts` |
| Volume copy reads outside its source | Pinata archives it without following links in any path component. | `container/archive.ts` | `container/archive.test.ts` |
| Session dir mount points elsewhere | Used only as a real slug dir directly under the real sessions dir, which may not overlap pi's other folders. | `workspace/pi-session-dir.ts` | `workspace/pi-session-dir.test.ts` |
| Planted session misleads host pi | Outside-`cwd` sessions are renamed `.rejected-*`; links and special files are removed, not followed. | `provision/host-sessions.ts` | `provision/host-sessions.test.ts` |
| Git dir outside the root | Refused before VM work. | `workspace/roots.ts` | `workspace/roots.test.ts` |
| Service escapes confinement | No capabilities, read-only root, non-root uid, own `env`, egress only via the proxy. | `container/services.ts` | `container/services.test.ts` |

### Host commands and MCP

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Sandbox plants the host pi | Managed or npm global pi only; npm, package and entry outside sandbox-writable folders; links refused. | `hostpi/locate.ts`, `cli/core/host-pi.ts` | `cli/host-pi.test.ts` |
| Host-routed `pi` commands load sandbox code | Only exact command lines, run from an empty folder; on install, an `npm:` spec that is not a registry name, alias or remote address, and a git ref starting with `-`, refused. | `cli/host-routes.ts`, `cli/intercept.ts` | `cli/intercept.test.ts` |
| `!command` runs a planted value | Only host agent-dir files are read, never a project `.pi/`; `git` is never taken from a sandbox-writable folder. | `hostpi/files.ts`, `hostpi/path-search.ts` | `hostpi/git-identity.test.ts` |
| Host MCP route reaches more | Named host servers with loopback http URLs only; fixed target and path; no upgrade, redirect or inner CONNECT. | `proxy/host-mcp.ts`, `hostpi/host-mcp.ts` | `proxy/host-mcp.test.ts` |
| MCP import reads a planted source | Sandbox-writable sources are skipped; only loopback `/sse` URLs are probed. | `cli/pinata/import-mcp.ts` | `cli/pinata/import-mcp.test.ts` |
| `update.check`/`update.command` runs a planted program | An argv path in a sandbox-writable root is refused; output is filtered. | `cli/core/update-check.ts`, `cli/pinata/update.ts` | `cli/update-check.test.ts` |
| `daily` runs a planted program or stalls launches | User config only, like `update.*`; an argv path in a sandbox-writable root is refused at each run; no shell; killed after 5 minutes. | `cli/core/daily.ts`, `cli/core/daily-run.ts` | `cli/daily.test.ts` |
| Setup commands escape | They run in the agent container under its limits. | `cli/core/prepare.ts` | `cli/prepare.test.ts` |
| Root commands in the VM take sandbox input | The cache release service and the trust-store install are fixed text; the release limit is a number read on the Mac. | `vm/file-cache-service.ts`, `vm/vm-trust.ts` | `vm/colima-file-cache-service.test.ts`, `vm/colima-trust.test.ts` |
| Clipboard moves data | OSC 52 copy only; paste copies in only one image path the sandbox cannot see. | `cli/core/clipboard.ts`, `container/clipboard.ts` | `container/clipboard.test.ts` |
| `pi` runs unsandboxed | `~/.local/bin/pi` is a script that fails closed; doctor checks `PATH`. | `cli/pinata/shim.ts` | `cli/pinata/shim.test.ts` |

### Write-back

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| Sandbox writes host code, credentials or trust | Allowlisted keys within the ceiling (`withinCeiling`), typed checks, table fixed per launch; the host writes and prints each change. | `config/write-back-table.ts`, `provision/write-back.ts` | `provision/write-back.test.ts` |
| Volume settings reach the host | At launch the filtered host `settings.json` replaces the volume copy. | `provision/merge-settings.ts` | `provision/merge-settings.test.ts` |

### Lifecycle

| Threat | Mitigation | Enforced in | Test |
| --- | --- | --- | --- |
| One install touches another's objects | Only objects with its own install label are changed. | `engine/engine.ts`, `engine/networks.ts`, `engine/relay.ts`, `engine/volumes.ts` | `cli/installs.test.ts` |
| Teardown hits a live launch | Launches register first; teardown takes the ground lock and counts live sessions, then deletes the token. | `cli/core/ground.ts` | `cli/ground-lock.test.ts` |

## Accepted risks and known gaps

- **Writable workspace root.** Every container mounts the whole root read-write, so the agent can change hooks, `.git/config`, `.envrc`, package scripts and local pi packages of every project, and host tools run them as the developer. It can also read tokens in remote URLs of any `.git/config`. Accepted because the root holds only projects the user already trusts the agent with; keep anything else outside it.
- **`egress.hostMcp` blast radius.** Every process of every session can call the named server as the user. An IDE server with a terminal tool gives the sandbox arbitrary host commands: the CA key, `auth.json` and pinata's config are then reachable. Removing a name takes effect at the next launch; open streams run on. Hence off by default, user config only, and each launch prints every route.
- **Confused deputy.** The agent can make authenticated calls to every rule host with every right the secret carries; a GitLab token from a recipe can push, add deploy keys and change CI variables.
- **Echo.** Response bodies are not scrubbed, so a rule host that echoes headers returns the secret; allow only rule hosts that do not echo.
- **Exfiltration and domain fronting** through any allowed host, a CDN fronting sites behind it.
- **Write-back ceiling is a deny list** of what host pi trusts today: a key a later pi or extension treats as a command, path or URL is not on it, and a loosely checked added key hands the agent that lever. An added `pi-*.json` is readable inside, and a write can race host pi. `add` can return an extension's key it trusts only from the host, such as subagents' `knowledgeTool`.
- **Shared agent volume.** A planted extension, package or setting loads in every later session of every folder. With a custom host session dir, or a host agent dir at the sandbox's own path, the volume holds every folder's sessions, open to every session.
- **`mounts.volumes`** are each one volume, read-write in every session of every folder, so one repository's sandbox can plant a poisoned package or build output that another repository's sandbox then runs.
- **Sessions share** one network (every port of every session and service), one proxy (latest egress rules, grants, denial log), volumes and service data.
- **Host sessions.** The agent reads and changes every folder's sessions (old secrets included) and can keep any from prune. Pinata sweeps a folder's sessions only when it starts pi there, so host pi's `/resume` across folders can list a session the sandbox planted; the `cwd` check is lexical; a slug collision renames the other folder's sessions.
- **Planted session folders.** The agent can swap any folder's session directory for a symlink: pinata then refuses to launch there, but host pi follows the link and writes that folder's new sessions at the target the agent chose. Host pi trusts the subagent run manifests it restores, so one planted in any folder sets the agent folder, session file, handoff path and worktree that host pi shows, and the agent view reads that session file.
- **`egress.privateHosts`** names skip the private-address check, so a rebinding answer for them reaches an internal address; with a parent proxy, names local DNS cannot resolve are resolved by the parent.
- **Service on an agent-shared volume** runs what the agent wrote there, with the service's `env`; keep secrets out of such a service's `env`.
- **Relay traffic is clear text** on the VM bridge, where networked image builds have `NET_RAW`. Accepted: pinata starts builds, and their inputs are trusted as far as the config author.
- **Image builds and service pulls bypass the proxy**; `FROM` is pinned by tag.
- **Proxy port takeover:** if the proxy dies, a process binding its port gets the token.
- **Late changes:** credential changes wait for the last session, egress changes for the next launch.
- **No proxy connection rate limit**, so one sandbox can slow all; uncapped so parallel builds are not throttled.
- **Leak gaps:** doctor skips `env.set`; a service `command` is shown; numeric MCP secrets are copied; gateway hostnames, JWT claims and `TZ` show.
- **Registry passwords** are matched by key or index, so a mid-session host edit can misroute one; env-var tokens get no placeholder.
- **Races:** a bind source swapped before create (read-only, already shared), a volume folder swapped during a copy, a prune folder swapped before removal.
- **Host `PATH`:** `colima`, `openssl`, `security` and `tar` run by name; a later `pi` runs unsandboxed.
- **Git include** comes from pinata's package, so a checkout install in the root lets the sandbox change every host git.
- **Clipboard:** the sandbox can always set it; paste triggers are matched without parsing.
- **Presence-only loader variables** reach root execs; none loads code. `env.set` stays open because tools need `LD_LIBRARY_PATH`.
- **Mount targets** are checked as text; an image symlink redirects a mount; only the user's config and image add those.
- **Pid-based liveness:** a mark is a pid and start time, which macOS `ps` reports to the second and Linux counts in ticks since boot, so a pid reused by a process started in the same second, or after a reboot at the same tick, counts as live, as does a running pid when `ps` cannot run or `/proc` fails unexpectedly. A running pid whose start time they do not give counts as dead. A hung pinata holds its locks.
- **Preparing launches of another install:** `pinata restart`, `stop`, `uninstall` and the `init` apply count another install's sessions by its running containers, so a launch of it still preparing is not counted and can lose the VM under it.

## Out of scope

- The user who runs pinata: they own the config (no administrator layer), the grants and the host.
- A compromised host, VM kernel or container engine.
- Denial of service on the VM's CPU, memory or disk.
- What the user's own `image.dockerfile`, packages, service images and setup commands do.
- Code run outside the sandbox, including a session resumed with `--no-sandbox`.
