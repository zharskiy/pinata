# Changelog

## [1.6.0](https://github.com/zharskiy/pinata/compare/v1.5.0...v1.6.0) (2026-12-02)


### Features

* **subagents:** run the implementer on the other leads' model ([1f13f74](https://github.com/zharskiy/pinata/commit/1f13f74a8c23edcac643035bd038bd123abc4257))
* **subagents:** run the implementer on the other leads' model ([846753d](https://github.com/zharskiy/pinata/commit/846753d81d3c32bdc6d011102993bde99db446a4))


### Bug Fixes

* **launcher:** keep extended attributes out of the image build context ([b17a5eb](https://github.com/zharskiy/pinata/commit/b17a5eba28e35829d30346e16ffb6003a1007e26))
* **launcher:** keep extended attributes out of the image build context ([a6fadf2](https://github.com/zharskiy/pinata/commit/a6fadf2bf17a7491cda57695c7940f97ab9cacdc))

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
