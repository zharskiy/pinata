---
name: tests
description: Decide whether a test earns its place in this repository, which layer it belongs to and what it may assert, before writing, changing, moving, reviewing or deleting any test. Use it whenever you touch a `*.test.ts` file, and also whenever you fix a bug or add or change a feature, command, setting, rule or prompt, because that is when tests get written, even when nobody says "test". Use it too when reviewing a diff that adds tests, when pruning, merging or deduplicating tests, and when a test breaks after a refactor that kept behaviour (that test probably pins implementation). The outcome is the fewest tests that each catch a fault in their unit's own responsibility that no other test catches, at the layer that owns the case, with critical behaviour covered most and wired at each layer that reaches it.
---

# Tests

Every test here must earn its place: it catches a fault that harms someone (§1), duplicates no other test, checks behaviour, not implementation, and covers its unit's own responsibility and nothing beside it. A duplicate doubles every later change to its rule; an implementation pin fails a correct refactor and teaches people to update tests blindly; a side check fails for someone else's bug, so its name lies.

## 1. Before you write a test

Answer four questions, in this order.

1. **What is this unit responsible for?** One sentence, from its source and its `ARCHITECTURE.md`; for the launcher, the "Code goes here when it decides" column of the Blocks table in [launcher/ARCHITECTURE.md](../../../launcher/ARCHITECTURE.md#blocks). What falls outside that sentence is another unit's test.
2. **Which fault in that responsibility does this test catch that no existing test catches?** Name the production line you would break and the assertion that would then fail, then finish "catches <fault> → <who is harmed and how>": how badly, and how soon would anyone notice? If you cannot, do not write or keep the test.
3. **How critical is that behaviour?** That decides how much coverage it gets.
   - Critical, irreversible or security harm: user data or work deleted, a secret leaked, the sandbox boundary crossed, the proxy letting a denied request through, files or credentials written where they must not be, spend or depth caps not enforced, typed text or held agent results lost. The full case table plus a wiring test at every layer that reaches it (§6).
   - Core, the product fails or silently does the wrong thing: one test per fault a real user hits; a loud failure the user sees at once needs less than a silent one.
   - Peripheral, rendering, layout, wording, help, diagnostics, rare flags: one smoke test per user-visible feature.
   - Unsure whether it is critical: treat it as critical. Unsure between core and peripheral: peripheral.
4. **Where is the existing test?** Search before writing, because the commonest bad test here is a correct test of something already tested. Tests mirror source: `launcher/<block>/` is tested in `launcher/tests/<block>/`, a platform layer or extension in its own `tests/`, `shared/helpers/` in `shared/helpers/tests/`.
   Grep the unit's folder and the owner's for the function or command name, the text the test would assert and the scenario's distinctive input (`git grep -n "<string>" -- '*.test.ts'`). Check whether a full-output test (a whole report or object) already holds the line.

If a test of the scenario exists, extend it: one more assertion, or one row that takes a branch no row takes yet.
The test must make sense as written: its title names a behaviour somebody cares about, its scenario happens in real use, its assertion fails when that behaviour breaks, and title and body agree.

## 2. Which layer owns a case

The unit that makes a decision keeps the case table: every branch, boundary and error of that decision. A layer that calls it gets one wiring case per branch it handles (it calls the rule, and it acts on each kind of result), never the table again. The table at two layers doubles every change and runs the full stack for nothing; no wiring case at all lets the caller drop the rule unnoticed.
A wiring case needs an input that a caller who skipped the rule would get wrong, or it passes with the call deleted: a denied request, not only a granted one; a reused pid, not a dead one; an exit code other than 0 or 1 for passthrough.
A generic test covers a rule only where no per-entry data feeds it: a per-entry table (a command's options, a per-key write-back spec, a list this unit owns) keeps one row per entry that guards user data or a destructive action.

- **Launcher.** Lower rows of the Blocks table own their decisions: `config/` validation, defaults and unknown keys (once, not per feature); `workspace/` roots and the mount guard; `vm/` sizing and Colima argv; `engine/` request bodies, with behaviour that the real client and the fake share stated once in `launcher/tests/engine/conformance.ts`; in `proxy/`, policy, preamble, request target and rules each own their cases.
  `cli/` tests are wiring: the route, the order of steps, what is printed from a decision's result (notices a block returns included), the exit code. `--help` is one shared check, tested once; options are refused only for a command whose own table entry lists them, so each such command keeps one refusal row.
- **pi-extensions.** The [layers](../../../ARCHITECTURE.md#layers) are pi-adapter, shared, ui-kit, extension-manager, extensions. The adapter owns key handling (non-Latin layouts included), phase, overlays and tool rows; ui-kit owns painting, wrapping, list keys and the colours it picks; platform `shared` owns formats, the handoff prompt template and settings file parsing; extension-manager owns the settings merge, warn-once, dropping invalid keys and `disabledPlugins`.
  An extension asserts its own parsers, the text it adds and its effects, with one wiring case per platform channel or parser it uses, and one bad-value test of its own settings schema (its bounds and choices). Above the adapter, tests press keys with `char()`, plus one `typed()` layout case per key-handling site: `char()` passes even when the site reads `key.char`.
- **Sideways.** When several entry points reach one rule (a tool and the runner, the main session and a child), one test file owns the rule and the others assert once that they reach it.
- **Not ours.** Node, pi, pi-tui, vitest and the language (an `Error` subclass's fields, pi-tui's width maths) are tested by their authors: test the choice our code makes on top. The exception is pi behaviour the adapter relies on at runtime and the type checker cannot see: it is pinned once in `pi-extensions/platform/pi-adapter/tests/conformance.test.ts` and listed under "Depends on" in the adapter's `ARCHITECTURE.md`.

## 3. What counts as behaviour

Behaviour is what crosses a real boundary: a Docker Engine API request, a spawned process's argv, a file written (with its mode where that matters), a call into pi through the host, a bus message another extension reads, text shown to the user, an exit code. For a unit whose job is to produce one of these, asserting it exactly is the behaviour, not a detail.

Implementation is everything a refactor that keeps those outputs identical could change: call counts and order of internal collaborators, spies on our own modules or on prototypes, private fields, internal data shapes (a state file only the unit reads back), object identity, memoisation, a helper reached around the public entry or exported only for a test, wording that is not a contract. Ask: would a refactor with identical boundary output break this test? Then it pins implementation.
Expected values are literals, never computed with the code under test or `Math`.

The fakes (`pi-extensions/test/framework/index.ts`, `launcher/tests/support/`) record what crossed the boundary; assert those records, not the fake's internals. Some fakes decide things themselves: the fake backend refuses to remove an image in use. A test meant to pin the unit's own guard then passes with the guard deleted, so give it a fake that would let the wrong thing through.

## 4. The bad tests that recur here

- **`it.each` rows that take one branch** (`rpc` and `print` where the code checks only `mode === "tui"`). Instead: one row per branch of the unit under test plus real boundaries, each row's title naming its branch. A one-row `it.each` is an `it`.
- **The same scenario rebuilt under a new title** with one assertion changed, or a focused test that repeats one line of a full-output test. Instead: add the assertion to the existing test.
- **A constant compared with its own literal, or a presence check the type checker makes** (a script pasted back, a list copied by hand, export-name lists; lint flags the plain forms). Instead: assert behaviour that uses it, and pin a list against its real producer. A name that crosses a process or release boundary is a contract its owner pins once; pi reached through a cast, a string key or a private field is pinned once in the conformance test.
- **Spies, call counts and identity** (`toBe(state)` on a reducer's output, `node:fs` mocked to count reads). Instead: the view, the files left on disk, a fresh output after the input changed.
- **Another unit's wording** (a platform prompt template, a core's error message, phrases of a shipped prompt). Instead: assert the text this unit adds, or that the section is included; prompt quality belongs to the evals.
- **Side checks appended to a behaviour test** (a file mode inside a path test, a second scenario tacked onto the end). Instead: one reason to fail per test.

## 5. Regression tests

A bug fix needs a test only when no existing test fails on the bug. First find the test of that scenario and see why it passed: a missing row, a missing assertion, a fake that covered for the code. Usually the fix is that row or assertion. Add a new test only when the scenario itself is new, and confirm it fails with the fix reverted. Name it after the scenario, so the next writer finds it by grep.

## 6. Critical tests are the exception

Critical behaviours (§1) include what prune may delete (the Safety section of [prune's sweep](../../../pi-extensions/extensions/prune/core/sweep/ARCHITECTURE.md#safety)), placeholders, what is shared into the VM and what flows back, and the removal guard.
Here wiring redundancy is wanted: keep a test at each layer and for each path that reaches the rule (each list a validator checks, each way a request enters the proxy, each refusal kind at launch), one row per address form (IPv4 and IPv6 loopback, private ranges, IPv4-mapped), and the assertion that a secret stays out of argv. Delete only exact duplicates, and name the survivor.

## 7. Pruning or reviewing tests

- Find the survivor by its title in the file as it is now, never by a line number from a report or an older diff. When two deletions cite each other as cover, keep one.
- The survivor must fail for the same production fault, for every input shape and path the deleted test exercised, and assert all it did: a text-only survivor misses an error flag or state. Open it, break the line and name the failing assertion: a claimed survivor often lacks the rows or returns before the branch. Trace the path the survivor runs: a sibling production path is not cover. In a merge, each input class dropped from the merged input is lost cover.
- A row that is the only one of its form (IPv6, an address family, a port other than 443, the home dir beside a path outside the root) is a boundary, not a duplicate, even on the same code.
- A test added by a fix commit (`git log -S "<title>"` finds it) stays unless the survivor provably fails on that bug.
- "The type checker covers it", "no such branch exists" and "this could never fail" are claims: open the use site or grep the code before acting on them.
- A test that pins implementation but is the only cover of a behaviour is rewritten to assert the boundary when that is small, and kept otherwise.
- Unsure whether the survivor covers it: keep it. A wrongly deleted test costs more than a kept one. Delete the helpers and exports a deletion leaves unused; knip names them.

## Before you finish

- Each new or changed test has its line "catches <fault> → <harm>", coverage that fits its tier, and you searched for that test first.
- Each deleted test has a survivor you found by title in the current tree that fails for the same fault.
- `npx vitest run --project unit <files>` and `npx biome check <files>` pass.
