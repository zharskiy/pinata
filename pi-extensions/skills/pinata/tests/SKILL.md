---
name: pinata-tests
description: Use before writing, changing, reviewing or deleting any test, and whenever you fix a bug or add or change behaviour, because that is when tests get written, even when nobody says "test". Decides whether a test earns its place, which unit owns the case and what it may assert.
---

# Tests

The project's own test instructions and conventions win where they exist; find its test layout, naming and parametrisation idiom before you write.

A test earns its place only when it catches a fault that harms someone, no other test catches it, it asserts behaviour rather than implementation, and it covers its own unit's responsibility.

## Before you write

1. State the unit's responsibility in one sentence. Whatever falls outside it is another unit's test.
2. Name what it catches, as "catches <fault> → <harm>": the production line you would break and the assertion that would then fail. If you cannot, write no test.
3. Search the existing tests for the function, the scenario's input and the expected output. When one covers the scenario, add a row or an assertion to it instead of a new test; check too whether a test of the whole output already holds the line.
4. Make title and body agree: the title names a behaviour someone cares about, and the assertion fails when that behaviour breaks.

## Coverage by harm

The worse the harm, the more coverage. Irreversible or security harm (data loss, a leaked secret, a permission bypass, unbounded cost) gets every case plus a wiring test on every path that reaches it. Core behaviour, where the product fails or silently does the wrong thing, gets one test per fault a real user would hit; a silent failure needs more than a loud one. Cosmetic output gets one smoke test. Unsure whether it is critical, treat it as critical; unsure between core and cosmetic, cosmetic.

## Which unit owns a case

The unit that makes a decision keeps the full case table: every branch, boundary and error. A caller gets one wiring case per branch it handles, never the table again.
A wiring case needs an input that would fail if the call were removed: a denied request, not only an allowed one.
Do not test dependencies, the framework or the language; test the choice your code makes on top of them.

## What counts as behaviour

Assert what crosses a boundary: a return value, a network request, subprocess arguments, a file, a database write, rendered output, an exit code, a published event.
Expected values are literals, never computed by the code under test.
Ask: would a refactor that keeps every output identical break this test? Then it pins implementation.
No call counts, no spies on the project's own modules, no private helpers; they change with every refactor.
A fake at a real boundary records what it was given and never makes the decision the code under test should make; assert the record, not the fake's state.

## Bad tests that keep coming back

- Parametrised rows that take the same branch; instead one row per branch or real boundary (empty input, the limit, the only row of its form), each titled by what it covers.
- Asserting a constant equals itself or that something is defined; instead assert behaviour that uses it.
- Identity assertions; instead assert the output or the state left behind.

## New or changed behaviour

Leave every behaviour you add or change with a test that fails when it breaks, even when the task never says "test": rows in the deciding unit's table, and one wiring case in each caller that handles the new branch.
Update the tests your change makes stale; a behaviour change that leaves old expectations behind breaks the suite.

## Bug fixes

First find out why the existing test passed: a missing row, a missing assertion, a fake that covered for the code. Fix that test or row when it should have caught the bug; add a test only for a scenario none covers.
A test that would pass without the fix proves nothing; when you can run tests, confirm it fails with the fix reverted.

## Deleting

Delete or merge a test only when you can name a surviving test that fails for the same fault; unsure, keep it.
