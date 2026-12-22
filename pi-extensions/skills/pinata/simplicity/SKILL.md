---
name: pinata-simplicity
description: Use when reviewing a diff, plan, spec, doc or test suite, and before handing off your own, to push back on over-engineering. Holds every element to the requirements (what it serves, evidence that the cases it handles occur, the simplest form that still meets them) without dropping anything that was asked for.
---

# Simplicity

The simplest artifact that fully meets the requirements wins. An element is anything a reader must hold in mind: a function, a parameter, an option, a branch, a plan step, a phase, a doc section, a test.

## First, the requirements

List what was asked: the task, the plan or spec it implements, and the contracts the artifact must keep (a public interface, stored data, a framework's rules, the project's own instructions). Silence in the request is not permission to drop what a reasonable user would expect. Judge everything below against this list.

## Four questions per element

1. Which requirement does it serve? Quote it, or write "none found".
2. If it were deleted, what breaks, and for whom? Name the caller, input, test or reader that needs it.
3. Is there a simpler form that meets the same requirement? Reuse what the project or platform already has; design the case out instead of handling it.
4. For each handled case (guard, fallback, retry, validation, branch): what produces it? Name the caller, input source or contract. Validate at system boundaries such as user input, files, the network and other processes; trust internal code and what the language or framework guarantees.

## When an unrequested mechanism may stay

An option, mode, guard, layer, phase or compatibility path the request did not ask for stays only when one of these holds:
- a contract or the project's instructions require it;
- the failure it prevents can occur here (trace it) and would harm someone without being noticed in time;
- adding it later would be expensive: stored data or its format, a public or shared interface, money, security.

"Kept for safety", "for the future" and "might be needed" are claims, not evidence. So is "cheap to write": every addition is also read, reviewed and changed later.

## It cuts both ways

- A requested behaviour that is missing, narrowed or quietly changed is a finding too, and ranks with correctness. So is expected work the project's instructions demand, such as docs for a user-visible change. Never trade correctness or clarity for fewer elements.
- Count concepts a reader must hold, not lines. A dense one-liner that hides a branch is not simpler than two plain lines.
- Before proposing to remove something that existed before the change, or that the requirements record as deliberate, show that nothing depends on it: search callers, tests, docs, config and history. Without that evidence, ask why it exists instead of saying delete.
- Your own suggestions face the same bar. Do not ask for more guards, tests, options or abstractions unless they would pass it.
- Taste is not a finding. Naming, wording, ordering and style stay out unless an element can be removed or simplified.

## Where it hides

- Code: unused parameters, options and exports; wrappers and interfaces with one user; branches for cases no caller produces; flags added so shared code behaves differently per caller; a new dependency for a few lines.
- Plans and specs: steps or phases that serve no stated goal; back-compat, migration or deprecation for data or users that do not exist yet; flags and rollout stages beyond what the change needs; "a system for X" when the goal is to do X once.
- Docs: sections that restate the code or each other, summaries of summaries, history.
- Tests: tests of language or framework guarantees, several tests for the same fault, fixtures or helpers built for one test.

## Findings

Each finding is one line someone can check and refute: the element, the requirement it serves or "none found", the evidence you checked, the simpler alternative (often "delete"), and what is lost if applied ("nothing", or the behaviour). In a review: `[severity] path:line - <element>: serves <requirement | none found>, <evidence> - <simpler alternative>; loses <nothing | what>`.
Rank a dropped requirement high; an unneeded element that people outside the change will come to depend on (a user-facing option or flag, a published interface, a stored format, a plan phase) medium; anything local low. Report every element in scope that fails the questions: for a change, what it adds or alters; for an area or a document, all of it. An element that passes is not a finding.

## Checking your own work

Before handing off, put each element you added through the four questions and delete what fails. In the hand-off, name what you removed and any case you chose not to handle, so the reviewer can disagree; for anything you kept beyond the request, say which rule above lets it stay.
