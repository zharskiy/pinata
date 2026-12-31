# Changelog

## [1.10.2](https://github.com/zharskiy/pinata/compare/v1.10.1...v1.10.2) (2026-12-31)


### Bug Fixes

* **subagents:** keep agent model resolution within pi's enabled models ([2c32071](https://github.com/zharskiy/pinata/commit/2c320718b56d5e5babd40afd1d24a3d35f96a70b))
* **subagents:** keep agent model resolution within pi's enabled models ([6e394af](https://github.com/zharskiy/pinata/commit/6e394af524b50a61a1ec9c4448b739b036d65144))

## [1.10.1](https://github.com/zharskiy/pinata/compare/v1.10.0...v1.10.1) (2026-12-27)


### Features

* **questionnaire:** Terminals that show program status now see pi as waiting for you while a question is open, not as working ([dc9e607](https://github.com/zharskiy/pinata/commit/dc9e607350c39e45f288e3b35ebadfea95bc1a60))


### Bug Fixes

* **launcher:** Fields of `auth.json` named like a cookie or an authorization header, such as a custom provider's `sessionCookie`, are now masked in the sandbox ([b1fa5bd](https://github.com/zharskiy/pinata/commit/b1fa5bdadb4036f61e3ed0a50fc49a4bffb0172c))
* **launcher:** `pinata doctor` names each failing MCP server with its error, and fails instead of passing when it cannot read pi's server list ([01f18ba](https://github.com/zharskiy/pinata/commit/01f18ba65f79e86ef588fb5a85e5f6864563e985))

## [1.10.0](https://github.com/zharskiy/pinata/compare/v1.9.1...v1.10.0) (2026-12-26)


### Features

* **launcher:** Without a context file of your own, pi in the sandbox gets a default `AGENTS.md` that names the workspace root, so the agent reads the neighbouring project it needs instead of guessing ([464b940](https://github.com/zharskiy/pinata/commit/464b940700883e2db7e60db1a3e7ef36cea7babb), [39eec66](https://github.com/zharskiy/pinata/commit/39eec66dca185a7d33258572cc417298ff481a8d), [18a0619](https://github.com/zharskiy/pinata/commit/18a06191a7b813f78bc106099dd5715a2f0b89cc), [6195a02](https://github.com/zharskiy/pinata/commit/6195a02800d2a784f3846e35945f2294b53f0ea5), [513cb1f](https://github.com/zharskiy/pinata/commit/513cb1f7095ff6425b99cef2fd2858f31e331be5))
* **launcher:** Pi in the sandbox trusts every project under the workspace root, so their `.pi/` resources load without asking ([e1b4433](https://github.com/zharskiy/pinata/commit/e1b4433b8e90223b529be92f1c34509371ca4d36))
* **subagents:** `run_agent` takes a `cwd` per agent, so an agent can work in another project folder and read its `AGENTS.md` ([a601981](https://github.com/zharskiy/pinata/commit/a6019811a48ec82c5333b10667837d3d8782dd4b), [f7334c3](https://github.com/zharskiy/pinata/commit/f7334c3cdc005b9269a9a72a9e7916af443e3804))
* **subagents:** An agent in another folder loads that folder's `.pi/` extensions, MCP servers, prompt files and project skills when pi trusts both your project and that folder ([2971490](https://github.com/zharskiy/pinata/commit/2971490783ab1b7668c7f9722de118a2e3dc5f87), [74deec7](https://github.com/zharskiy/pinata/commit/74deec7f8cbf2aae0ddfb7c6f2b03db522e3b73c), [98a15b1](https://github.com/zharskiy/pinata/commit/98a15b107e39f4ab43985e8572042fdd4e34f2eb))


### Bug Fixes

* **subagents:** With a knowledge server configured, the main session asks it where to look before starting a `scout`, which cannot reach the server and used to search with no starting point ([9c6e8f3](https://github.com/zharskiy/pinata/commit/9c6e8f3a6a5d0e4276eedb59ba76d5a779cdf270))

## [1.9.1](https://github.com/zharskiy/pinata/compare/v1.9.0...v1.9.1) (2026-12-23)


### Bug Fixes

* **package:** The `implementer` and `reviewer` agents get their `pinata-tests` skill again; 1.9.0 was published without it, so pi warned that it was missing ([e80bf81](https://github.com/zharskiy/pinata/commit/e80bf814dcdb674d08e8aba937d0de435da87029))

## [1.9.0](https://github.com/zharskiy/pinata/compare/v1.8.0...v1.9.0) (2026-12-23)

On upgrade: your own agent files in `~/.pi/agent/agents/` and `.pi/agents/` stop loading, and launcher config keys that were removed are refused as unknown; `MIGRATION.md` lists what to write instead.

### Features

* **subagents:** `/agents suggest` has an agent read the project and propose skills per lead, pre-filling the setup form; `/agents setup` no longer proposes any itself ([118f6dc](https://github.com/zharskiy/pinata/commit/118f6dc10118186c13fddee1f28c5c87443b1871), [d3d2efe](https://github.com/zharskiy/pinata/commit/d3d2efe6febd187cf5b185b247412838e4cc00d1), [1913a6e](https://github.com/zharskiy/pinata/commit/1913a6ebef5750a6bf5f5b85ef95b6a1f42db873))
* **subagents:** `/agents reset-models` and `/agents reset-skills` remove your model, thinking or skill overrides from `pi-subagents.json` after you confirm ([118f6dc](https://github.com/zharskiy/pinata/commit/118f6dc10118186c13fddee1f28c5c87443b1871), [d3d2efe](https://github.com/zharskiy/pinata/commit/d3d2efe6febd187cf5b185b247412838e4cc00d1))
* **subagents:** `~/.pi/agent/pi-subagents-defaults.json` sets default agent models beneath your own picks, so a company can ship defaults without overwriting them ([3c0514d](https://github.com/zharskiy/pinata/commit/3c0514d7fc92d63ea055c2531abab1f4d66fe306))
* **subagents:** Shipped agents have new default models; without credentials for them, pick your own per agent with `/agents setup` ([eafed2b](https://github.com/zharskiy/pinata/commit/eafed2b46997880f55595e292d40f2283eaa9e25), [8c75c06](https://github.com/zharskiy/pinata/commit/8c75c063a1a7152f422526f5305c17542a7fac63))
* **subagents:** Only the shipped agents load: agent files in `~/.pi/agent/agents/` and `.pi/agents/` are no longer read; set model, thinking and skills with `/agents setup` ([13e1776](https://github.com/zharskiy/pinata/commit/13e1776b763730879e2261d4478c3e2016e238b7))
* **subagents:** `/agents create` is removed ([b01e386](https://github.com/zharskiy/pinata/commit/b01e38684654315167d7c416ec726d091cf891bd))
* **subagents:** Agents no longer run in their own git worktree; ask in chat for work to be done in one ([9426651](https://github.com/zharskiy/pinata/commit/942665159fcf0177ebd630d11908b8a952338c9f))
* **skills:** New `pinata-tests` skill guides the implementer and reviewer on which tests are worth writing ([bf03530](https://github.com/zharskiy/pinata/commit/bf03530a6b0deed2e137b55650cf086f976033eb), [9828ab8](https://github.com/zharskiy/pinata/commit/9828ab86fbf2a9e85f58284a534513d9d08215c6))
* **skills:** New `pinata-simplicity` skill has the reviewer check a change for over-engineering ([e192a3f](https://github.com/zharskiy/pinata/commit/e192a3f93cc76ec654975a1543892884a6d7b75e), [43f4edb](https://github.com/zharskiy/pinata/commit/43f4edbe55736012eabc699d37cead756011e562))

### Bug Fixes

* **launcher:** The user config accepts only the keys in use; a removed key such as `mounts.binds` or `egress.deny` now stops `pinata config` and every launch until it is fixed ([e78a8d5](https://github.com/zharskiy/pinata/commit/e78a8d51c6bb120487e843d81b3746c4d82b9065))

## [1.8.0](https://github.com/zharskiy/pinata/compare/v1.7.3...v1.8.0) (2026-12-22)

### Features

* **launcher:** A launch names each stdio MCP server that will likely fail in the sandbox because no credential rule covers its masked values ([22486ce](https://github.com/zharskiy/pinata/commit/22486ce198f5ea5d3c154c00f624db8290160782))

### Bug Fixes

* **launcher:** Secret-looking values in more fields of `models.json`, `mcp.json` and `auth.json`, such as headers of image and classifier model overrides, are now masked in the sandbox ([45f87a0](https://github.com/zharskiy/pinata/commit/45f87a0be87734c33e1c2324bdff4a30be29cf16), [8d88cc0](https://github.com/zharskiy/pinata/commit/8d88cc07e750ec427e28c537567a10b7f1ca9f64), [ff7c2ea](https://github.com/zharskiy/pinata/commit/ff7c2ea27680ad573da3251439a720a9ffa3ed97))
* **launcher:** An Anthropic subscription login is no longer sent as an API key from the sandbox ([a658b6b](https://github.com/zharskiy/pinata/commit/a658b6b9b236b8509961b0e13914d4bc47dcb3aa))
* **launcher:** Requests with an OpenAI API key no longer lose their output limit, temperature and prompt cache options in the sandbox ([2472524](https://github.com/zharskiy/pinata/commit/247252432e61b9d7258117f3d55b32e2b129d43e), [8623a0f](https://github.com/zharskiy/pinata/commit/8623a0fc5df0b43dcdbe2580689c81bc497a8153))
* **launcher:** Image and classifier providers can now reach their API from the sandbox ([e8169df](https://github.com/zharskiy/pinata/commit/e8169dfdf49ca58d2ccee1bd24ec662c1e6f66c0), [fe73c51](https://github.com/zharskiy/pinata/commit/fe73c518445e98060f08fa5b2b2db361013baf55))
* **launcher:** A `models.json` with comments or trailing commas, or a pi config file that starts with a byte order mark, is no longer ignored ([f79c407](https://github.com/zharskiy/pinata/commit/f79c4077f590152995dbea44443e80f1c575c564), [f1002b6](https://github.com/zharskiy/pinata/commit/f1002b64415e12e2066741ca1464696c9ef28b2a))
* **pi-adapter:** Quitting pi while a subagent's sign-in is being refreshed no longer loses the login ([3c952f5](https://github.com/zharskiy/pinata/commit/3c952f51f66f01de90a8f2c1664b2829b9575fa0))
* **pi-adapter:** On pi 1.11, the row for a skill read names the skill pi actually read when the path has a leading `@` or Unicode spaces ([6ae594a](https://github.com/zharskiy/pinata/commit/6ae594aac6a2aa5ed567ecdb050cea4af745d590))
* **subagents:** A crash while an agent's record is being saved no longer drops the agent from the list ([6ba7847](https://github.com/zharskiy/pinata/commit/6ba784794b34f9373e1bcbfb8b5d46817e097713))

## [1.7.3](https://github.com/zharskiy/pinata/compare/v1.7.2...v1.7.3) (2026-12-16)

Updating from 1.7.2 or older takes manual steps beyond the ones below; [MIGRATION.md](https://github.com/zharskiy/pinata/blob/main/MIGRATION.md) lists them.

### ⚠ BREAKING CHANGES

* `--yes`, `--no-mcp-import` and `/mcp-import` are removed: pinata asks only on a terminal without `CI`, and `pinata install` imports no MCP servers. `pinata update` from 1.7 or older ends with `unknown install option "--yes"` after the package is replaced; run `pinata install` afterwards ([90443f2](https://github.com/zharskiy/pinata/commit/90443f29bec3b7d6aee95075c0d9d31d28971fa6))
* **subagents:** Runs without a session now live in `<agentDir>/pi-agent-runs`, and those an older release left in `<agentDir>/pi-subagents/` are moved there on start. What remains in the old folder is no longer swept and can be deleted by hand ([62540a1](https://github.com/zharskiy/pinata/commit/62540a1c5b2b4234078a1e12f0ffe725a32083ea), [206b374](https://github.com/zharskiy/pinata/commit/206b37429b79b54ddc3a42b28976e57a58242deb))

### Features

* **launcher:** `pinata` and `pi` installed as dependencies of a project now run from its `node_modules` ([a15d86f](https://github.com/zharskiy/pinata/commit/a15d86fd89bb17656a587419a1eb9716b5ee3336), [35d902c](https://github.com/zharskiy/pinata/commit/35d902c30a4c8f817679abdb05018c0f3be350ba))
* **launcher:** `image.lockfile` in the config installs the sandbox's packages from a `pnpm-lock.yaml`, pnpm 11's included ([b104ecc](https://github.com/zharskiy/pinata/commit/b104ecc72ae73a1d6cf892e03bbfcf0c47303ed6), [d284ce0](https://github.com/zharskiy/pinata/commit/d284ce08f8096af00a1cd55d2ab9f35c5aa99ff2), [ec7557a](https://github.com/zharskiy/pinata/commit/ec7557a57e63a4807172b8cb1c0611b565bfb3ce), [c28596d](https://github.com/zharskiy/pinata/commit/c28596d3f6594ef63732ace5298b4331929a1f98), [23c4999](https://github.com/zharskiy/pinata/commit/23c4999d0fb0708b0cc99f6adebeb4e978587025), [b698d36](https://github.com/zharskiy/pinata/commit/b698d365fd9d4f9b1349484e9489549397aba67e))
* **prune:** Nothing younger than 30 days is swept, and a session left open in another pi is no longer kept just for being open ([7ddac40](https://github.com/zharskiy/pinata/commit/7ddac4048ec9ea74ee5fe076e5cd6309af765f08))

### Bug Fixes

* **launcher:** `pinata install` and `pinata update` install the `docker` CLI with Homebrew, so Colima no longer fails at the first VM start on a Mac without it ([d46f0c2](https://github.com/zharskiy/pinata/commit/d46f0c289b40afe4bf2059d8b067980fbe7c28e5))
* **transcript:** Codemode tool calls look like pi's own again on pi 1.9 and newer instead of generic JSON rows ([9c867d9](https://github.com/zharskiy/pinata/commit/9c867d9ffacf5e086635c70fc4013f98b9ab45b6))

## [1.7.2](https://github.com/zharskiy/pinata/compare/v1.7.1...v1.7.2) (2026-12-10)

Before you update, delete `sessions.host` from your config if you set it. [MIGRATION.md](https://github.com/zharskiy/pinata/blob/main/MIGRATION.md) tells where the sessions of a `sessions.host: false` setup are now.

### ⚠ BREAKING CHANGES

* **launcher:** `sessions.host` is removed: sessions are kept on your Mac. A config that still sets it is refused at start; delete the key. Sessions that a `sessions.host: false` setup kept inside the sandbox are not moved and no longer appear in `/resume` ([ac56da6](https://github.com/zharskiy/pinata/commit/ac56da6ed0fcefb0ff68a08b7b78d291f6629abf))

### Bug Fixes

* **launcher:** A session no longer stops being saved when the Mac runs out of open files; for this the sandbox now reaches every folder's sessions, not only its own ([7264e47](https://github.com/zharskiy/pinata/commit/7264e4777d6997b19f469ad9b60294d94eda8f0b))
* **launcher:** Tools in the sandbox no longer fail with "Too many open files in system" when many agents work at once: the VM's file cache is released every second ([e0acee0](https://github.com/zharskiy/pinata/commit/e0acee0290569a8ed23fad95f4e00edd0e1902fe))

## [1.7.1](https://github.com/zharskiy/pinata/compare/v1.7.0...v1.7.1) (2026-12-09)

Before you update, close running sessions and delete `vm.releaseFileCache` from your config if you set it. [MIGRATION.md](https://github.com/zharskiy/pinata/blob/main/MIGRATION.md) also tells how to remove the boot job an earlier `pinata install` left behind.

### ⚠ BREAKING CHANGES

* **launcher:** `vm.releaseFileCache` is removed. A config that still sets it stops pinata with "vm.releaseFileCache was removed"; delete the key.

### Features

* **launcher:** The VM's file cache is now released by a service inside the VM that is always on; `pinata doctor` says whether it runs ([161e9af](https://github.com/zharskiy/pinata/commit/161e9af1e54ee32cc55c0f06c6d9bc77d596b29f), [b8b61f4](https://github.com/zharskiy/pinata/commit/b8b61f4b407d8f4936518917174f179740ad1c8f))
* **launcher:** `pinata install` no longer asks for `sudo` and no longer raises `kern.maxfiles` ([af909d4](https://github.com/zharskiy/pinata/commit/af909d4af8d924b4412b39275dedbd0ea982ff36))
* **launcher:** `pinata doctor` names the config entry behind an unused volume, for volumes created from now on ([ad5a119](https://github.com/zharskiy/pinata/commit/ad5a11997d7fbbe35f5e445c5b2190ca067cdb50))

### Bug Fixes

* **launcher:** A session no longer stops being saved when several agents read a large project at once: the VM's file cache is released in time ([a823ce2](https://github.com/zharskiy/pinata/commit/a823ce24bbbff68e76b3af2de75c5b640bd15376), [1ba67b9](https://github.com/zharskiy/pinata/commit/1ba67b921dcac3b81550fec86bc05cf7a22a36e6))
* **launcher:** A time-zone change or a clock step no longer makes open sessions look dead, which let the next `pinata` command remove their containers ([f26c2c4](https://github.com/zharskiy/pinata/commit/f26c2c4b9a2bf25857cd75931c2638cea5c73474)), closes [#138](https://github.com/zharskiy/pinata/issues/138)
* **launcher:** Installing a `tls.extraCa` certificate right after the VM boots no longer fails and leaves Docker stopped ([a7e11d4](https://github.com/zharskiy/pinata/commit/a7e11d4c3276ce51807f683e11105b210ee3eda5)), closes [#139](https://github.com/zharskiy/pinata/issues/139)
* **launcher:** A sandbox image build pulls its base images again, so they get their security updates; an offline build still works ([ad5a119](https://github.com/zharskiy/pinata/commit/ad5a11997d7fbbe35f5e445c5b2190ca067cdb50))
* **launcher:** A `secret.command` that times out no longer leaves the processes of its pipeline running ([4c7ba3b](https://github.com/zharskiy/pinata/commit/4c7ba3b05b62ee55bc6505aa20a48631ff07a41d))
* **pi-adapter:** When the session folder becomes unreachable, pi shows one warning to restart it instead of a stack trace at every write ([aa45e3d](https://github.com/zharskiy/pinata/commit/aa45e3dc330b18ef9b7bb368f3d240dbfe0a8767), [ab32af7](https://github.com/zharskiy/pinata/commit/ab32af79a104187b1a819b976cb9ac8579f7d881), [74b1310](https://github.com/zharskiy/pinata/commit/74b1310c7405134164e49bd7f5925f695ef18bac))
* **subagents:** Quitting pi while a `worktree: true` agent's checkout is still being created no longer leaves the checkout and its branch behind ([ae0ad52](https://github.com/zharskiy/pinata/commit/ae0ad525f04b6f497570ff1b6af036da7863adf6), [19b7a39](https://github.com/zharskiy/pinata/commit/19b7a394d04ca5bc470aace2fca325dd2e2b62c8))

### Performance Improvements

* **pi-adapter:** Typing and scrolling stay fast in a session with a long history or several handoffs ([9ef86d0](https://github.com/zharskiy/pinata/commit/9ef86d035dae08fb337f74a70b90ca43f61fc0cb))

## [1.7.0](https://github.com/zharskiy/pinata/compare/v1.6.0...v1.7.0) (2026-12-06)

Updating from 1.6.0 takes a few steps by hand: follow [MIGRATION.md](https://github.com/zharskiy/pinata/blob/v1.7.0/MIGRATION.md) before and after `pinata update`.

### ⚠ BREAKING CHANGES

* **launcher:** The sandbox no longer reads `~/.npmrc`, `pip.conf`, `~/.m2/settings.xml` or glab's config on your Mac, and the image no longer ships `glab`: a private registry answers 401 until you add its recipe from [TOOL-CREDENTIALS.md](https://github.com/zharskiy/pinata/blob/v1.7.0/launcher/TOOL-CREDENTIALS.md) ([e25e292](https://github.com/zharskiy/pinata/commit/e25e292c4d1f1836d0d22e41742c0f9942938245), [914a491](https://github.com/zharskiy/pinata/commit/914a4912696939151167bb36058ccdd23fb6edb2))
* **launcher:** `GITLAB_TOKEN` and `GITLAB_HOST` from your shell no longer reach the sandbox; the glab recipe sets the token ([e25e292](https://github.com/zharskiy/pinata/commit/e25e292c4d1f1836d0d22e41742c0f9942938245))
* **launcher:** `credentials.derive.enabled` is removed and a config that still sets it is refused: delete it, or set `credentials.derive.hosts` to `[]` to derive nothing ([d2f14b8](https://github.com/zharskiy/pinata/commit/d2f14b8a7328d8d061876e7a16c570b654cce8a0))
* **launcher:** In a credential rule's `secret`, `pointer` is removed: write `key`, with `format` defaulting to `json`; `urlPassword` and `urlUsername` become `"url": "password"` and `"url": "username"` ([d2f14b8](https://github.com/zharskiy/pinata/commit/d2f14b8a7328d8d061876e7a16c570b654cce8a0), [364b3ce](https://github.com/zharskiy/pinata/commit/364b3ce7b29b8d7b78cc051d9b8ed5345496c75b))
* **launcher:** `resources.cpus` and `resources.memoryGiB` are removed: delete them, the agent's container may use the whole VM that `vm.cpus` and `vm.memoryGiB` size ([d2f14b8](https://github.com/zharskiy/pinata/commit/d2f14b8a7328d8d061876e7a16c570b654cce8a0))
* **launcher:** `env.allow` defaults to `[]`, and `TERM`, `COLORTERM` and the other terminal variables are always passed in; nothing to change ([d2f14b8](https://github.com/zharskiy/pinata/commit/d2f14b8a7328d8d061876e7a16c570b654cce8a0))
* **subagents:** Agent files are read as YAML, and one whose frontmatter is not valid YAML no longer loads: quote a value that holds `: ` or ` #`, as in `description: "Use when: reviewing a diff"` ([5dc3d18](https://github.com/zharskiy/pinata/commit/5dc3d1835c461e8d3e3825a2e7d6e859d4d351be), [a9f39e5](https://github.com/zharskiy/pinata/commit/a9f39e5f6c13facb1e0aeee82bbb1b4fa73f7781))
* **subagents:** `/agents setup <agent> model=… thinking=… skills=… scope=…` is gone: run `/agents setup` alone for its form, or edit `agents` in `pi-subagents.json` where there is no terminal UI ([c375296](https://github.com/zharskiy/pinata/commit/c375296596d9aa3125659187c93b8b49b06aa0dc), [a9f39e5](https://github.com/zharskiy/pinata/commit/a9f39e5f6c13facb1e0aeee82bbb1b4fa73f7781))

### Features

* **launcher:** `pinata install` asks which of Claude Code, Cursor and Codex to import MCP servers from; `--yes`, `CI` or no terminal imports from all, `--no-mcp-import` from none ([5c16ae3](https://github.com/zharskiy/pinata/commit/5c16ae3392d15b7a591df47b7c025f58805046ca), [f5774e2](https://github.com/zharskiy/pinata/commit/f5774e2022b8fda69ab6798629953c66db6b1546))
* **launcher:** `pinata doctor` lists the volumes no container uses and the config no longer names, with their size and the command that removes them ([5bc5d5d](https://github.com/zharskiy/pinata/commit/5bc5d5dede70f973e33b69aba953cf331279feb6))
* **spending:** Pi's own `/session` stats and footer cost now include what the session's agents spent ([f711272](https://github.com/zharskiy/pinata/commit/f71127288bcf2381eab213f6b6e857344f133356), [98a893c](https://github.com/zharskiy/pinata/commit/98a893c53abfe04388306a57b73bbacd11ceb22f), [4c6f557](https://github.com/zharskiy/pinata/commit/4c6f55779194ed248129e26b2825153df7c8dd11))

### Bug Fixes

* **launcher:** Pinata no longer uses on your Mac a host pi, an MCP config or an `update.check` program that lies in a folder the sandbox can write, such as pi's sessions folder ([0a1aaf1](https://github.com/zharskiy/pinata/commit/0a1aaf1d3f9af986e63c5fa1019756f1aca13be1))
* **launcher:** The proxy no longer passes `proxy-*` headers between the sandbox and a host it adds credentials for, WebSocket upgrades included ([8ee5960](https://github.com/zharskiy/pinata/commit/8ee5960692186406fd6944e46ff35b5a72e64efe), [f35d6d8](https://github.com/zharskiy/pinata/commit/f35d6d8f6483c2d2ce831c18f0440f07069f96c5))
* **launcher:** Ctrl-C while pinata prepares the sandbox stops the image build at once, and a second Ctrl-C ends pinata within 15 s instead of waiting for the running step ([b01318c](https://github.com/zharskiy/pinata/commit/b01318c9ae000828b523178633b6e05a10d48f06), [32a04b9](https://github.com/zharskiy/pinata/commit/32a04b9cb8c215160819cbdde5adf409eebf6f01), [c217fcc](https://github.com/zharskiy/pinata/commit/c217fccfff44a3862e8f24525f45de27511749b1), [2e269a3](https://github.com/zharskiy/pinata/commit/2e269a36be8a74f3f3ed313c26823bfe4593bb31))
* **launcher:** Two pinata commands can no longer work on the VM at once after the Mac slept, a command stalled or crashed, or a lock file could not be read ([476a7c4](https://github.com/zharskiy/pinata/commit/476a7c452591bed872cc12ab1380c12ff9ecf1e3), [13c6204](https://github.com/zharskiy/pinata/commit/13c62046872e064e68b75da3a1b5362fce9c0016), [452183e](https://github.com/zharskiy/pinata/commit/452183ea201dfe69161720b2740147e3a3b4fd5b), [fc5f52d](https://github.com/zharskiy/pinata/commit/fc5f52d3278a69f072d437e84d3305e0f7396acc), [9c74fbf](https://github.com/zharskiy/pinata/commit/9c74fbf7368bd6639e3606c493adc383e7551b0d))
* **launcher:** Files, sign-in folders and session markers that a killed launch left behind are removed by the daily collection, so its old sessions are pruned again ([d9015c2](https://github.com/zharskiy/pinata/commit/d9015c2173f2239283dbfd984fdce0c158b902e1))
* **launcher:** The daily collection removes old untagged images that failed or interrupted builds leave in the VM, and a failed image removal no longer keeps it from pruning old sessions ([ab7e701](https://github.com/zharskiy/pinata/commit/ab7e7014441ec42cc12750cc6376e4a3163aa3c8), [55c5ae2](https://github.com/zharskiy/pinata/commit/55c5ae2b0d17aa1452223c5fc964a70f5fc7fa6a))
* **launcher:** `pi install` and `pi remove` on the host read package sources as pi does: a git URL with a trailing slash or `#ref`, `github:user/repo` and an npm tag with `_` are no longer refused or taken for local paths ([cb73d42](https://github.com/zharskiy/pinata/commit/cb73d42e5ce32c53bd4e826c9fabc41e4a07806d), [2c689bb](https://github.com/zharskiy/pinata/commit/2c689bbc1d803a98eb46a313195ec676b1a3e752), [3567029](https://github.com/zharskiy/pinata/commit/35670290af2bd04617b5e877a640a9bf45321ed7), [43afa9c](https://github.com/zharskiy/pinata/commit/43afa9c14628a33ab3d201f5507b85905fa70efb))
* **launcher:** With `update.command` set, `pinata update` no longer imports MCP servers again; `PINATA_NO_MCP_IMPORT=1` turns the import off for a `pinata install` your script runs ([537c516](https://github.com/zharskiy/pinata/commit/537c5162cf828e8e30e481a18ae1130565603285))
* **launcher:** `pinata install` moves a local `/sse` MCP server to its `/mcp` or `/stream` url when that speaks only stateless MCP, instead of skipping it ([a04a3f3](https://github.com/zharskiy/pinata/commit/a04a3f3187c1c11d883eed85c9dc1acddd201d49))
* **launcher:** `TMUX` is passed into the sandbox, so pi 1.8.0 keeps truecolor when run in tmux ([698d390](https://github.com/zharskiy/pinata/commit/698d390db53648c79befb61e7ab6b9e822372f7e), [9a295b6](https://github.com/zharskiy/pinata/commit/9a295b66502a439e3091297df9b7ddaceb107695))
* **launcher:** `pinata doctor` says when it could not read a macOS keychain and asks you to unlock it, instead of reporting the root CA as missing ([f35d6d8](https://github.com/zharskiy/pinata/commit/f35d6d8f6483c2d2ce831c18f0440f07069f96c5))
* **launcher:** An `update.check` answer that arrives as pinata exits is saved instead of lost ([3a31fb1](https://github.com/zharskiy/pinata/commit/3a31fb11e94b8ce09ab902c32299284356a5fe8b))
* **launcher:** With `services` set, a port forwarder that fails to listen stops the launch with its error instead of passing for started ([e59d016](https://github.com/zharskiy/pinata/commit/e59d0162470881449116b5167ec8dab665548361))
* **vm:** The VM trusts every certificate of a `tls.extraCa` bundle; one it skipped before is installed at the next launch, which restarts the engine once ([679842e](https://github.com/zharskiy/pinata/commit/679842e542eecad92b217b5fe692cc8034a8031b))
* **container:** `Ctrl+V` on a clipboard image whose path holds a bidi control character sends a bare `Ctrl+V` instead of typing the path ([b99c694](https://github.com/zharskiy/pinata/commit/b99c694e176fbbefe5b41e9dac659a86dcfd2797))
* **pi-adapter:** In terminals that use the Kitty keyboard protocol or modifyOtherKeys, the `/agents setup` model search takes uppercase and non-Latin letters and `Shift+Backspace` deletes ([68443d3](https://github.com/zharskiy/pinata/commit/68443d384672c30a9c3bace2a4e81f99e6403760))
* **prune:** With pi 1.8.0, a session counts as open for pruning from its start, even before pi has created its session folder ([9489faa](https://github.com/zharskiy/pinata/commit/9489faa041304858029def9c61361c1facafe430))
* **questionnaire:** Questions the model asks through the form say what raised them and which files or settings they concern, so they can be answered without asking back ([ee6d5a1](https://github.com/zharskiy/pinata/commit/ee6d5a10b36022edc4722ce6369d2595ddd50ffa), [1405a0f](https://github.com/zharskiy/pinata/commit/1405a0fae31cd661674d6a74d9d93f35bb5a29ef))
* **subagents:** An agent told to hand over its results replies with them instead of calling `handoff` and losing a turn to `no handoff was requested` ([3e8c127](https://github.com/zharskiy/pinata/commit/3e8c1272c17457fe84cfecf9d779f1bd3888f4eb), [e8a0bcb](https://github.com/zharskiy/pinata/commit/e8a0bcb87c144141abb0f9b9510932c45a420ee8))
* **transcript:** Counts group thousands everywhere: `1,500 lines`, not `1500 lines` ([9440b06](https://github.com/zharskiy/pinata/commit/9440b0682a285c6c98f42100f67735caf920afa1), [e52de61](https://github.com/zharskiy/pinata/commit/e52de610fa911928fb170ffc2375aa8b3ebce4bb))
* A credential secret, a `knowledgeTool` server name or the company example's home path that holds `$&` or `$$` is used as written instead of mangled ([c9797e8](https://github.com/zharskiy/pinata/commit/c9797e8dcbf8b1cf11c1798882c7506678b61977), [197bf61](https://github.com/zharskiy/pinata/commit/197bf61bf8b08ddf8ffa721d6a160714c5500218))

### Performance Improvements

* **launcher:** A launch no longer waits while another session's end removes unused images ([f14356c](https://github.com/zharskiy/pinata/commit/f14356cb7efcea0d34d8b094e2759f3b13e17e6b))

## [1.6.0](https://github.com/zharskiy/pinata/compare/v1.5.0...v1.6.0) (2026-12-02)


### Features

* **subagents:** The shipped `implementer` agent now runs on the same model as `reviewer`, `planner` and `general`, at medium thinking ([846753d](https://github.com/zharskiy/pinata/commit/846753d81d3c32bdc6d011102993bde99db446a4))


### Bug Fixes

* **launcher:** The one-time sandbox image build no longer fails on some Macs with `lsetxattr /extra-ca: … operation not supported` ([a6fadf2](https://github.com/zharskiy/pinata/commit/a6fadf2bf17a7491cda57695c7940f97ab9cacdc))

## [1.5.0](https://github.com/zharskiy/pinata/compare/v1.4.0...v1.5.0) (2026-12-01)


### Features

* **launcher:** `egress.hostMcp` lets pi in the sandbox use the MCP servers you name on your Mac's `localhost`, such as a JetBrains IDE's; off by default, because it lets the sandbox act on your Mac ([fca82a1](https://github.com/zharskiy/pinata/commit/fca82a19aa056078bb612728d4fc6297fdf06ee1), [bcaa65d](https://github.com/zharskiy/pinata/commit/bcaa65d89c021259ca48104b288b02642db65ed3), [7e64b7d](https://github.com/zharskiy/pinata/commit/7e64b7d6c87db7ccffb5d00a21a3e2468949aac5), [d0b8af3](https://github.com/zharskiy/pinata/commit/d0b8af3c01431569a7c7e348bf96a3cb06fb326a))
* **launcher:** At a terminal the image build shows its steps on one line rewritten in place instead of a line per step ([638037f](https://github.com/zharskiy/pinata/commit/638037f2e4fd14ec170a9338ecb4cbc36ad9d17c))
* **mcp-import:** `pinata install` imports a local legacy SSE server, such as a JetBrains IDE's, at its working streamable HTTP URL and repairs an existing `/sse` entry ([54c205b](https://github.com/zharskiy/pinata/commit/54c205b119860187b1f7b8f2dfb6f2ef22d22cb1), [d6f3f67](https://github.com/zharskiy/pinata/commit/d6f3f67fa49dffb75bb3ac318b8c367fc7a54676), [fb91168](https://github.com/zharskiy/pinata/commit/fb911685e6e6baae59964e31754dce948567af3b))
* **subagents:** `knowledgeTool` in `~/.pi/agent/pi-subagents.json` names a company knowledge MCP server that the main session and agents search before the files ([9dd48bf](https://github.com/zharskiy/pinata/commit/9dd48bf0c664673a9e9c84a1666be8e343dce9c3), [ba23913](https://github.com/zharskiy/pinata/commit/ba2391302b3f4405df8c53701efd92912e1c5fcf))


### Bug Fixes

* **mcp-import:** The Codex app's own bundled servers are no longer imported; each is skipped with its reason ([88062c0](https://github.com/zharskiy/pinata/commit/88062c096c272306c0f988ebdec2113f79d6d826))

## [1.4.0](https://github.com/zharskiy/pinata/compare/v1.3.0...v1.4.0) (2026-11-30)

`image.reference` is gone from pinata's config, and a config that still has it stops the launch: see the breaking change below. The first launch after updating builds the sandbox image once in full.

### ⚠ BREAKING CHANGES

* **launcher:** `image.reference` is gone and a config that still has it stops the launch: delete the key; the sandbox image is always built on your machine ([e1b01c0](https://github.com/zharskiy/pinata/commit/e1b01c04547266211155ce7f76ecc5192189109a))

### Features

* **launcher:** The sandbox image is now a single image built in one build; the first launch after updating builds it in full and removes the old images once they are idle ([4506bf0](https://github.com/zharskiy/pinata/commit/4506bf08864d38cc73c0aff3286128a408b7de5b))
* **launcher:** With `update.check` set, pi in the sandbox no longer shows its own changelog after a pi update ([2e3fbeb](https://github.com/zharskiy/pinata/commit/2e3fbebd4419f8e695c6e2a00212d76aaa9c1823))

### Bug Fixes

* **launcher:** `pi` no longer starts without the sandbox after the Node version pinata was installed under is removed; it stops with a message naming the command to run ([c435134](https://github.com/zharskiy/pinata/commit/c4351342bb18a3c4040600760f80655469e3bdc0))
* **launcher:** Two sandboxes starting at the same moment no longer make one of them fail to start ([b6a3697](https://github.com/zharskiy/pinata/commit/b6a3697e6b851b2c0bca04bb5b29d15a4cdb12a8), [ca08061](https://github.com/zharskiy/pinata/commit/ca0806160c57bb1a0fe30fd093519a587b3759cd))
* **launcher:** pi's "What's New" block no longer shows on every new sandbox session after a pi update ([ec5dcce](https://github.com/zharskiy/pinata/commit/ec5dcce54208aef82e35937ff6197f6df2915742))
* **launcher:** Copying a large folder into a volume no longer prints `MaxListenersExceededWarning` ([132f021](https://github.com/zharskiy/pinata/commit/132f021c4cf6e688f4b71dd85c3fcc3be5018b60))

## [1.3.0](https://github.com/zharskiy/pinata/compare/v1.2.1...v1.3.0) (2026-11-29)

Two settings are gone from pinata's config, and a config that still has one stops the launch: see the breaking changes below. After updating, run `pinata install` once in a terminal, because raising the open-file limit needs `sudo`, which `pinata update` skips.

### ⚠ BREAKING CHANGES

* **launcher:** `mounts.autoOverlays` is gone and a config that still has it stops the launch: delete the key; `node_modules`, `.venv`, `target` and `.gradle` are now your Mac's own folders in the sandbox too ([451a084](https://github.com/zharskiy/pinata/commit/451a084c97dd25f119237cc36c10afbf7488be3a))
* **launcher:** `image.digest` is gone and a config that still has it stops the launch: write the digest into `image.reference` as `name@sha256:…` ([579f4d3](https://github.com/zharskiy/pinata/commit/579f4d314aa550931ec19112a25c61005ac6539c))

### Features

* **launcher:** `pinata install` copies your MCP servers from Claude Code, Cursor and Codex into pi's `mcp.json`, adding only the missing ones; `--no-mcp-import` skips it ([32c8ec8](https://github.com/zharskiy/pinata/commit/32c8ec8e0c91b9a7149582db2a19217148d39d3d), [2088893](https://github.com/zharskiy/pinata/commit/20888936070ae7a0e9a06cf1377737c121470d11))
* **launcher:** Once a day a launch removes sessions older than the `days` of `/prune` (180 by default) from every project folder on your Mac; `0` turns it off ([324426a](https://github.com/zharskiy/pinata/commit/324426a6f0642f88e63048b2a133b7a4422146a7))
* **launcher:** `pinata install` raises the Mac's open-file limit with `sudo` and keeps it across restarts, so large builds stop failing with "Too many open files in system" ([077fcc7](https://github.com/zharskiy/pinata/commit/077fcc77ea5ebab6c6a4cc1878a84553c59c41c7), [36b077c](https://github.com/zharskiy/pinata/commit/36b077c0a08dc5d76add079a90c59026d7447063))
* **launcher:** `pinata install` adds git settings that keep a `git status` on the Mac or in the sandbox from making the other side's git fail on `index.lock` ([eff0d29](https://github.com/zharskiy/pinata/commit/eff0d294595d7922ecd2c02ea69fbbbc01a72c60))
* **launcher:** A `mounts.volumes` entry can name a `source` folder on your Mac, which is copied into the volume once at launch ([72bde3a](https://github.com/zharskiy/pinata/commit/72bde3a514f8399abebebe9df0ca29eb4747adf5), [5a23011](https://github.com/zharskiy/pinata/commit/5a230116edadfb2da4251714867af6ad7123b84e))
* **launcher:** Skills symlinked into `~/.agents/skills` or `~/.pi/agent/skills` reach the sandbox, and a link that cannot be carried is named at launch ([d9fd16e](https://github.com/zharskiy/pinata/commit/d9fd16e227586cbbc942514d338c9b34846bcca4))
* **launcher:** The sandbox uses your Mac's time zone instead of UTC; `"TZ": "UTC"` in `env.set` brings UTC back ([7266b18](https://github.com/zharskiy/pinata/commit/7266b187f7800f17db9dbc8c07db959ac196e66c))
* **launcher:** `update.check` in the config runs a company's update check at each launch and shows its notice and team changelog in the session ([abfee9a](https://github.com/zharskiy/pinata/commit/abfee9ad69af3b58a3307958e6a0f75968f1f8e3), [bbe0142](https://github.com/zharskiy/pinata/commit/bbe01429adca568b68569bbf51649c6d5bb31a91), [ca15c36](https://github.com/zharskiy/pinata/commit/ca15c365a8d8c322361fdb0c644fb21abc116afb), [14d24c5](https://github.com/zharskiy/pinata/commit/14d24c5210f8b36c24a46f6f7ebea93fd73f5f7e))
* **launcher:** `update.command` in the config replaces what `pinata update` runs, so a company can update pinata its own way ([d8784f4](https://github.com/zharskiy/pinata/commit/d8784f466f3d8dd5a7bda742c220cbbc89b956ba), [14d24c5](https://github.com/zharskiy/pinata/commit/14d24c5210f8b36c24a46f6f7ebea93fd73f5f7e))
* **prune:** A pi on the Mac and a pi in the sandbox see each other's open sessions, and `/prune` in the sandbox also covers the session folder shared from the Mac ([7266b18](https://github.com/zharskiy/pinata/commit/7266b187f7800f17db9dbc8c07db959ac196e66c), [f65acc9](https://github.com/zharskiy/pinata/commit/f65acc978061fba9a2af8e210190e8cceb409283), [cbf1e46](https://github.com/zharskiy/pinata/commit/cbf1e4673cc5da19232b3fe15092bcbf2dfeb121))
* **prune:** `/prune` → `Prune now` lists old sessions that may still be open elsewhere apart and removes them only after a second confirm ([f30aff3](https://github.com/zharskiy/pinata/commit/f30aff361e02192846edfaf2b83789978fddaeff), [db1f50d](https://github.com/zharskiy/pinata/commit/db1f50df2516be0ca511bbd66104d8c08dab63f6))
* **mcp-import:** `/mcp-import codex` copies MCP servers from Codex's `config.toml` into pi's `mcp.json`, skipping Codex's own helper servers ([b34ae74](https://github.com/zharskiy/pinata/commit/b34ae7478c61d6b482f1bd4a7a5a7c4b6afe217c), [f39db11](https://github.com/zharskiy/pinata/commit/f39db11a798fc94d594e4fa1a4727da34e61de62))
* In pinata's sandbox, `/mcp-import` and `/agents create` work at project scope and say what to run on the Mac for user scope ([7266b18](https://github.com/zharskiy/pinata/commit/7266b187f7800f17db9dbc8c07db959ac196e66c))
* pi can answer questions about pinata's extensions, commands and sandbox from the shipped docs; `/skill:pinata-self-description <question>` makes it look ([ef894f6](https://github.com/zharskiy/pinata/commit/ef894f6564b2ff247599c6f73829ce381041f884), [42c6d9c](https://github.com/zharskiy/pinata/commit/42c6d9c6d47961860f3b0a8fb183632a2cba5e7c))
* **examples:** `examples/company/` is a template for a company rollout: pinned pinata and pi versions with install, update and uninstall scripts ([98db331](https://github.com/zharskiy/pinata/commit/98db3316ce2b714db1cfb06d8a867f1ba4b1fe5c), [be80bf9](https://github.com/zharskiy/pinata/commit/be80bf9cc9581d077d008fc16b02bb957863af9e), [3b98064](https://github.com/zharskiy/pinata/commit/3b98064444f5b5a7c0988d4fad8f0dc97b9d8310), [52f6be3](https://github.com/zharskiy/pinata/commit/52f6be311aee7b486395aa2dd442613d9cef51c1))

### Bug Fixes

* **launcher:** `pinata install` no longer mangles a home path with non-ASCII letters in the `PATH` line it adds to your shell profile ([cfa159e](https://github.com/zharskiy/pinata/commit/cfa159ee1d222bc4c394fa535570d1510ae9a851))
* **launcher:** `pinata install` and `pinata uninstall` keep your own git and shell settings intact around pinata's block, also in a symlinked file or one with CRLF line ends ([7684530](https://github.com/zharskiy/pinata/commit/7684530f0c047996ae551f42e17b70db273daad3))
* **mcp-import:** A broken JSON file is reported by line and column instead of a quote from the file, which could hold secrets ([6a1c995](https://github.com/zharskiy/pinata/commit/6a1c99505ed94b0d76aae882c4cd04167e33fcba))
* **mcp-import:** Reports no longer print the default of a `${VAR:-default}` value, which could be a secret, or a transport `type` that is not a string ([d31a88e](https://github.com/zharskiy/pinata/commit/d31a88ee1d56d0b983018a8f68de37174eadaf2c))
* **prune:** A handoff folder newer than the cutoff is no longer removed together with its old session ([907f58a](https://github.com/zharskiy/pinata/commit/907f58a922051bb8cc4ed098dff5e66c61c94ab2))

## [1.2.1](https://github.com/zharskiy/pinata/compare/v1.2.0...v1.2.1) (2026-11-26)


### Bug Fixes

* **subagents:** An agent that starts helpers now ends its turn and waits for their results instead of redoing their work ([e309cd9](https://github.com/zharskiy/pinata/commit/e309cd9e28b97727ff752e7ca04b53199a705ab0))
* **subagents:** A change is reviewed once per request instead of again after every fix; ask for another review when you want one ([9de622c](https://github.com/zharskiy/pinata/commit/9de622c9f63fce3fb0c3a5583b4b7b5d1152beb9))

## [1.2.0](https://github.com/zharskiy/pinata/compare/v1.1.0...v1.2.0) (2026-11-25)


### Features

* **subagents:** A change is now reviewed by one `reviewer` before a single `verifier` runs the project's checks at the end; the `implementer` no longer runs them ([91027ac](https://github.com/zharskiy/pinata/commit/91027ac7d578487063c756c963fbc63ca991af79), [fe42896](https://github.com/zharskiy/pinata/commit/fe42896f2fa27ed9abc1cb343972c7363717630c))
* **subagents:** The `planner` writes the plan to a file when you ask for the plan to be kept ([2304a8c](https://github.com/zharskiy/pinata/commit/2304a8c82049572943d3003b7fc7db3f47e97686))
* **subagents:** The `editor` agent is gone and its edits go to the `implementer`; remove `editor` from the `subagents` list of your own agent files, which do not load with it ([e590881](https://github.com/zharskiy/pinata/commit/e59088172466bf4a8aca4e9a8bee3b66202c5295))
* **subagents:** The main session and the agents that start helpers follow one shared delegation guide, so leads start their helpers sooner ([dc8b5ac](https://github.com/zharskiy/pinata/commit/dc8b5ac2d8f1befb46695d2cea2247c80e64e28a))
* **subagents:** The `pinata-code-style` skill ships with the package and the `implementer` writes code by it; a skill of the same name in your own folders replaces it ([5c4c628](https://github.com/zharskiy/pinata/commit/5c4c628889e54fbbc42985e07906fb5e276467f2))
* **subagents:** The shipped agents hand off later, between 80k and 150k tokens, so a `reviewer` no longer stops in the middle of a review ([140fed4](https://github.com/zharskiy/pinata/commit/140fed4f46b4635cdb6f6bbb95c5a887b81cf47c))

## [1.1.0](https://github.com/zharskiy/pinata/compare/v1.0.0...v1.1.0) (2026-11-24)

Everything is called pinata now, and an install made by 1.0.0 is not migrated. Before you update, run the old version's `pinata uninstall`, move `~/.pi/agent/pi-sandbox/config.json` to `~/.pi/agent/pinata/config.json`, rename any `PI_SANDBOX_*` variables to `PINATA_*`, make sure pi is installed on the host, then run `pinata install`.


### Features

* **launcher:** Every `pi sandbox <command>` is now `pinata <command>` (`pinata status`, `pinata doctor`, …), and `pi` only launches pi in the sandbox ([46d53c7](https://github.com/zharskiy/pinata/commit/46d53c73b1d0dbb20e59b384f2d3c142509c9b94), [147e3cb](https://github.com/zharskiy/pinata/commit/147e3cb93619aa2e05c8220e80ec32881cea0d63))
* **launcher:** Everything named `pi-sandbox` is now `pinata`: the config folder `<agentDir>/pinata/`, the `PINATA_*` variables and the VM, containers, volumes and images; the old names are no longer read ([afbcc06](https://github.com/zharskiy/pinata/commit/afbcc0619aad2953a7d409f3352b58d3461a4cc0))
* **launcher:** `pinata restart` replaces `pi sandbox reset`: it deletes the sandbox VM and creates it again, keeping your settings, grants, logins and pi sessions ([d6be435](https://github.com/zharskiy/pinata/commit/d6be43596075e9034737981cf954a217c072e130), [4e681cd](https://github.com/zharskiy/pinata/commit/4e681cda13edb5de9d8cbc0cf6165957e116c60e), [d882ff3](https://github.com/zharskiy/pinata/commit/d882ff32e719b459640a4e38da4cfa1b678bb82e), [bd0bde7](https://github.com/zharskiy/pinata/commit/bd0bde77762077f95ea89701e388fa4de7e709e1))
* **launcher:** `pinata uninstall --sandbox` removes only the sandbox, so `pi` runs on the host again; `pinata install` brings it back ([286d1cf](https://github.com/zharskiy/pinata/commit/286d1cf7eec81da25d75ce58b677037ae5bc698b), [adfe57e](https://github.com/zharskiy/pinata/commit/adfe57ea09c9cb93963b2e1efbd9298357e64376))
* **launcher:** Pinata no longer installs pi: install pi on the host first, or `pinata install`, `pinata update` and `pi` stop with an error; `--pi <version>` is gone ([235e026](https://github.com/zharskiy/pinata/commit/235e0268952498e989423ea1be0661dba10ca8e6), [4f8d972](https://github.com/zharskiy/pinata/commit/4f8d97295a68af929e8b381d78f875a59f8d3a10), [48a5221](https://github.com/zharskiy/pinata/commit/48a52215cefb90e091ef75c641b1edc2cfcf5369), [582b0fe](https://github.com/zharskiy/pinata/commit/582b0fe7eb9095a029684f2d56364a8ebc2add60))
* **launcher:** `pinata install`, `update`, `uninstall`, `stop` and the report commands print one line per step, and show the output of brew, npm, colima or pi only when it fails ([7a6f731](https://github.com/zharskiy/pinata/commit/7a6f7317c78f6c3f096300d1ced721ad56c3a703), [8dbec15](https://github.com/zharskiy/pinata/commit/8dbec15c66ce611df02097a5e6186966e29f1ee3), [8a8b3f7](https://github.com/zharskiy/pinata/commit/8a8b3f71d185efc3dacebaf4ea6a9e63c2add360))
* **launcher:** `-h` or `--help` after any `pinata` command prints the full help table ([3fd5a41](https://github.com/zharskiy/pinata/commit/3fd5a4143077730b8ebb61ccad881984d704bd35))
* **launcher:** `pinata install --config`, `pinata config --json` and `pinata update <version>` are gone: copy the settings file into place, read the JSON from `pinata config`, and install another version with npm ([c1cf199](https://github.com/zharskiy/pinata/commit/c1cf1994573e15594b94626e8af43cf634222b1e))


### Bug Fixes

* **launcher:** `pinata uninstall` no longer deletes the sandbox VM while another pinata command is starting it ([000adad](https://github.com/zharskiy/pinata/commit/000adad8d2b22e97fd0924278da03861384a9335))

## [1.0.0](https://github.com/zharskiy/pinata/compare/v0.4.0...v1.0.0) (2026-11-24)


### ⚠ BREAKING CHANGES

* **launcher:** The package is now `@zharskiy/pinata` (was `pi-extensions-mz`) and `launcher/install.sh` and `launcher/uninstall.sh` are gone: install with `npm install -g --legacy-peer-deps @zharskiy/pinata@<version>` and `pinata install`, remove with `pinata uninstall`; Colima 0.9.0 or newer is required, and the fish shell no longer gets a PATH block

### Features

* **launcher:** `pinata install`, `pinata update` and `pinata uninstall` set up, update and remove the sandbox, the `pi` link and the PATH block in one command each ([920ce1f](https://github.com/zharskiy/pinata/commit/920ce1ffd619315fd496ba74981d2dfa5aeb6090))
* **launcher:** `pi sandbox list` shows the sandbox VM and the pi sessions it runs, for every folder, without starting the VM ([86bfce3](https://github.com/zharskiy/pinata/commit/86bfce384623e18b50e9ec0e5b3050f7c8f28846))
