# test/framework architecture

The fakes, harnesses and run helpers that unit tests, live tests and evals share. It is never published and no shipped code imports it. Its pi-free surface is `index.ts`; `pi/index.ts`, `pi/live/index.ts` and `eval-runs/index.ts` are the others.

## How it fits

| Part | References pi packages | Used by |
| --- | --- | --- |
| root modules | no | unit tests everywhere |
| `live/` | no | live tests and evals |
| `eval-runs/` | no | evals; how to run them is in [test/evals/README.md](../evals/README.md) |
| `pi/`, `pi/live/` | yes | adapter-close unit tests, live tests, evals |

## Invariants

- Only `pi/` references pi packages and adapter internals, the only test code besides `pi-extensions/platform/pi-adapter/tests/` that does, so the rest of the tests stay pi-free like the code they test. `test/architecture.test.ts` checks that, and `biome.json` keeps the pi-free modules from importing `pi/`.
- It reaches the platform layers only through their `index.ts`, never imports an extension or `pi-extensions/test/evals/`, and every file has a basename of its own (`test/architecture.test.ts`). Extension-specific helpers stay in that extension's `tests/support/`.
- Unit tests run on fakes with no network and no pi session; `pi/` helpers other than `pi/live/` also run offline under `npm run check`.
- Every unit test worker loads `test/setup/removal-guard-setup.ts`, which refuses any recursive `rm` or `rmdir` aimed outside the OS temp dir, so a test that builds its target from a mock's argument cannot remove the working copy. A path ending in a separator or `.` is judged by where its last link leads, because Node follows it there; an existing target that is not a link is judged by its real path, so another letter case on a case-insensitive volume still names it.
- Unit-test temp dirs carry `pi-test-`, or `pinata-test-` from `launcher/tests/support/temp-dir.ts`; tests that may not import this folder (`launcher/`, `shared/common/`, `shared/helpers/`) repeat the literal, and each unit run first deletes such dirs over a day old, because a worker killed by a signal never runs its cleanup. Other prefixes, the live suite's among them, are never swept.
- A test reaches a filesystem fault through a real condition in a temp dir or a seam the code already has; it mocks `node:fs` only for a fault no real condition produces, such as a race. Such a fake narrows by argument type, takes every path it acts on from the test's own variables and passes all other calls to the real function, because a mocked built-in reaches every caller in the module graph.
- Live tests and evals clean up under `~/.cache/pinata-live` and `pi-extensions/test/evals/.results/`, so they load `test/setup/working-copy-guard-setup.ts` instead: it refuses only the cwd, the repo root and the folders above them, which also wins in unit tests when the temp dir holds the repo.
- The fakes measure with the adapter's own code (`textMetrics` in the fake themes, `padEntry` in `FakeHost.renderEntry`), so fixtures are measured and padded as pi draws them.
- `catalogModel` builds catalogue entries with invented refs, so no fixture names a real model.
- `rendered-text.ts` is the one escape stripper, `pi/` included. No rendered line a test reads carries pi's APC markers, so none are stripped.
- `HANDOFF_SECTIONS` is frozen so no test can change it for the next.
- Live tests and evals fail, never skip, when `PI_LIVE_MODEL` or the credentials are missing. They run in a temporary agent dir (a link to the real `auth.json`, a copy of `models.json`) so the user's own instructions, skills, extensions and MCP config stay out, and restore `PI_CODING_AGENT_DIR` afterwards.
- `sessionEvents` (`pi/live/session-events.ts`) is the one walker of session messages; `live/session-reading.ts` and `sessionFacts` (`pi/session-files.ts`) derive from its `RunEvent`s.

## Depends on

- pi refreshes model availability in the background, so `startPiSession` returns only once pi lists every faux model of its `fake` provider as available; a model cycle before that sees one model.
- `FakeHost.duringSwitch` runs before a new session's fill, as pi's teardown does.

## Non-obvious files

- `valid-handoff.ts`: a handoff document that passes validation, and its sections for tests that vary one.
- `live/fixture-mcp-server.ts`: a stdio MCP server with one tool, spawned by path (`live/fixture-mcp-server-path.ts`).
- `pi/typed-keys.ts`: keys named by the adapter's `keyPress`, so a test can press a key as a Cyrillic layout sends it.
- `pi/index.ts` also re-exports the adapter's `formatRoutedMessage`, so extension tests build a routed message the way a child receives it.
