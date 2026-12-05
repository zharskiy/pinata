# Tool credentials

Pinata gives the sandbox pi's own credentials and your git identity, and nothing for package managers or glab. A private npm, pip or Maven registry answers 401, and glab is not installed, until you add the recipe below to [your config](CONFIGURATION.md).

Each recipe has the rule that makes the host reachable and reads the secret on your Mac, and the line that puts a placeholder where the tool looks inside. Merge it with the keys you already have, replace the example host, and make your own placeholder: `pinata-` and the output of `openssl rand -hex 12`. Use the same placeholder in the rule and in the line.

What a recipe does not do:

- It finds no host. Name each registry or GitLab host yourself.
- It allows only the rule's host. A registry that sends downloads to another host needs that host in `egress.allow`.
- Nothing is checked at launch. A missing file or key on your Mac drops the header carrying the placeholder, the registry answers 401, and when pi exits pinata names the rule among the blocked hosts.
- A `command` secret runs the program you name. Give an absolute path outside every folder a sandbox can write; pinata does not check it.

## npm

```json
{
  "credentials": { "rules": [
    { "id": "npm-corp", "host": "npm.example.internal", "placeholder": "pinata-3c9e5a1f0b7d4e2a6c8f1b09", "secret": { "file": "~/.npmrc", "format": "npmrc", "key": "//npm.example.internal/:_authToken" } }
  ] },
  "setup": [
    ["npm", "config", "set", "//npm.example.internal/:_authToken=pinata-3c9e5a1f0b7d4e2a6c8f1b09"],
    ["npm", "config", "set", "@corp:registry=https://npm.example.internal/"]
  ]
}
```

- `key` is the line's key in `~/.npmrc` on your Mac, path included, as in `//npm.example.internal/repo/:_authToken`.
- For a registry that takes `_auth`, the key ends in `:_auth` and the secret is the password in it. Inside, set `_auth` to the base64 of `user:<placeholder>`.
- A token your `~/.npmrc` reads from a variable, as `${NPM_TOKEN}`, is not in the file: use `{ "env": "NPM_TOKEN" }`.

## pip

```json
{
  "credentials": { "rules": [
    { "id": "pypi-corp", "host": "pypi.example.internal", "placeholder": "pinata-7d2a9c4e1f6b3a805e9c2d17", "secret": { "file": "~/.config/pip/pip.conf", "format": "ini", "key": "global.index-url", "url": "password" } }
  ] },
  "env": { "set": {
    "PIP_INDEX_URL": "https://me:pinata-7d2a9c4e1f6b3a805e9c2d17@pypi.example.internal/simple/",
    "UV_DEFAULT_INDEX": "https://me:pinata-7d2a9c4e1f6b3a805e9c2d17@pypi.example.internal/simple/"
  } }
}
```

- `me` is your user name on the index; only the password is swapped.
- On macOS pip may read `~/Library/Application Support/pip/pip.conf`; name the file yours is in. `global.extra-index-url[1]` takes the second URL of a list.
- uv ignores pip's settings. Without `UV_DEFAULT_INDEX` it resolves against public PyPI, a dependency-confusion path.

## Maven

```json
{
  "credentials": { "rules": [
    { "id": "maven-corp", "host": "maven.example.internal", "placeholder": "pinata-1b8f3e6a9c2d5f704a1e8b36", "secret": { "file": "~/.m2/settings.xml", "format": "maven-servers", "key": "corp" } }
  ] },
  "setup": [
    ["sh", "-c", "f=\"$HOME/.m2/settings.xml\"; sed 's#</settings>#<servers><server><id>corp</id><username>me</username><password>pinata-1b8f3e6a9c2d5f704a1e8b36</password></server></servers></settings>#' \"$f\" > \"$f.new\" && mv \"$f.new\" \"$f\""]
  ]
}
```

- `key` is the server's `id` in `~/.m2/settings.xml` on your Mac; `corp/httpHeaders/Private-Token` takes a header value instead.
- `~/.m2/settings.xml` inside holds only pinata's proxy, and the line adds your server to a copy of it. Repositories and mirrors come from the project, or add them the same way.
- A password encrypted with `settings-security.xml` cannot be read; use a `command` secret that prints it.

## glab

The image has no glab. Put its install in a file and name it in `image.dockerfile`; a new version needs its checksums from the release page:

```dockerfile
ARG GLAB_VERSION=1.128.0
RUN arch="$(dpkg --print-architecture)" \
 && case "$arch" in \
      amd64) sum=b42db1c339cb66df2dbdaf190b8c4e359cb2ea3f7ac53e46302b04777f2cf405 ;; \
      arm64) sum=88e68a179fc25c3751e7950aa4b1b47b184cade590b70d9ca4aafff6648c655e ;; \
    esac \
 && curl -fsSL -o /tmp/glab.deb "https://gitlab.com/gitlab-org/cli/-/releases/v${GLAB_VERSION}/downloads/glab_${GLAB_VERSION}_linux_${arch}.deb" \
 && echo "$sum  /tmp/glab.deb" | sha256sum -c - \
 && dpkg -i /tmp/glab.deb && rm -f /tmp/glab.deb
```

Replace `/opt/homebrew/bin/glab` with `command -v glab` on your Mac. The command gets `XDG_CONFIG_HOME` but not `GLAB_CONFIG_DIR`, so a config moved by the latter needs `/usr/bin/env GLAB_CONFIG_DIR=… glab` as the command. The token reaches everything it can on its host: the agent can push, add deploy keys and change CI variables.

### gitlab.com

```json
{
  "image": { "dockerfile": "/Users/me/.config/pinata/glab.Dockerfile" },
  "env": { "set": { "GITLAB_TOKEN": "pinata-5e0c7a2d9f4b1e836c3a7f52" } },
  "credentials": { "rules": [
    { "id": "gitlab", "host": "gitlab.com", "placeholder": "pinata-5e0c7a2d9f4b1e836c3a7f52", "secret": { "command": ["/opt/homebrew/bin/glab", "config", "get", "token", "--host", "gitlab.com"] } }
  ] },
  "setup": [
    ["git", "config", "--global", "credential.https://gitlab.com.helper", "!glab auth git-credential"],
    ["git", "config", "--global", "--add", "url.https://gitlab.com/.insteadOf", "git@gitlab.com:"],
    ["git", "config", "--global", "--add", "url.https://gitlab.com/.insteadOf", "ssh://git@gitlab.com/"]
  ]
}
```

### A self-managed host

```json
{
  "image": { "dockerfile": "/Users/me/.config/pinata/glab.Dockerfile" },
  "credentials": { "rules": [
    { "id": "gitlab-corp", "host": "gitlab.example.internal", "placeholder": "pinata-9a4d1f7c3e8b2a605d9f1c48", "secret": { "command": ["/opt/homebrew/bin/glab", "config", "get", "token", "--host", "gitlab.example.internal"] } }
  ] },
  "setup": [
    ["sh", "-c", "mkdir -p \"$HOME/.config/glab-cli\" && umask 077 && printf 'hosts:\\n    gitlab.example.internal:\\n        token: pinata-9a4d1f7c3e8b2a605d9f1c48\\n        api_host: gitlab.example.internal\\n        git_protocol: https\\n' > \"$HOME/.config/glab-cli/config.yml\""],
    ["git", "config", "--global", "credential.https://gitlab.example.internal.helper", "!glab auth git-credential"],
    ["git", "config", "--global", "--add", "url.https://gitlab.example.internal/.insteadOf", "git@gitlab.example.internal:"],
    ["git", "config", "--global", "--add", "url.https://gitlab.example.internal/.insteadOf", "ssh://git@gitlab.example.internal/"]
  ]
}
```

A host whose API lies on another host needs a second rule for that host and its name in `api_host`. Add the hosts to `egress.privateHosts` when they resolve to internal addresses.
