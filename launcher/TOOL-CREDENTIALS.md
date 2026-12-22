# Tool credentials

Pinata gives the sandbox pi's own credentials and your git identity, and nothing for package managers or glab. A private npm, pip or Maven registry answers 401, and glab is not installed, until you add a rule to [your config](CONFIGURATION.md).

Each rule makes its host reachable and runs a `command` on your Mac that prints the secret; a `setup` or `env.set` line puts the rule's placeholder where the tool looks inside. Merge it with the keys you already have, replace the example host, and make your own placeholder: `pinata-` and the output of `openssl rand -hex 12`. Use the same placeholder in the rule and in the line.

What a rule does not do:

- It finds no host. Name each registry or GitLab host yourself.
- It allows only the rule's host. A registry that sends downloads to another host needs that host in `egress.allow`.
- Nothing is checked at launch. A command that fails on your Mac drops the header carrying the placeholder, the registry answers 401, and when pi exits pinata names the rule among the blocked hosts.
- A `command` secret runs the program you name. Give an absolute path outside every folder a sandbox can write; pinata does not check it.

## Package registries

Keep the token in your login keychain (`security add-generic-password -s npm-corp -a "$USER" -w`) and read it back with a command:

```json
{
  "credentials": { "rules": [
    { "id": "npm-corp", "host": "npm.example.internal", "placeholder": "pinata-3c9e5a1f0b7d4e2a6c8f1b09", "secret": { "command": ["/usr/bin/security", "find-generic-password", "-s", "npm-corp", "-w"] } }
  ] },
  "setup": [
    ["npm", "config", "set", "//npm.example.internal/:_authToken=pinata-3c9e5a1f0b7d4e2a6c8f1b09"],
    ["npm", "config", "set", "@corp:registry=https://npm.example.internal/"]
  ]
}
```

- npm: the `setup` key carries the registry path, as `//npm.example.internal/repo/:_authToken`. For a registry that takes `_auth`, the command prints the password and `_auth` inside is the base64 of `user:<placeholder>`. A project `.npmrc` that reads `${NPM_TOKEN}` needs `NPM_TOKEN` set to the placeholder in `env.set`.
- pip and uv: set `PIP_INDEX_URL` and `UV_DEFAULT_INDEX` to `https://me:<placeholder>@pypi.example.internal/simple/` in `env.set`; `me` is your user name on the index. Without `UV_DEFAULT_INDEX` uv resolves against public PyPI, a dependency-confusion path.
- Maven: a `setup` line adds `<server>` with the placeholder as its password to `~/.m2/settings.xml` inside, which holds only pinata's proxy; repositories and mirrors come from the project or are added the same way. The command prints the plain password, not one encrypted with `settings-security.xml`.
- The placeholder is also swapped inside `Basic` credentials, so a tool that sends a user and password works with the placeholder as the password.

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
