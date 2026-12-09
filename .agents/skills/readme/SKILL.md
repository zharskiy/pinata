---
name: readme
description: Write or revise a README in this repository, in the repo's fixed shape (header with pitch and nav line, Why, What it looks like, Quick start, Settings when the unit has settings, Development), for a new extension, an existing extension, or the root. Use it whenever the user asks for a README, asks to document, describe or introduce an extension, adds, renames or removes an extension, or changes what an extension or pinata's launcher does for users or which settings it reads, even when the word README never comes up. Also use it to decide whether a code change obliges you to touch any doc.
---

# README

A README here answers three questions for a reader who has not opened the code: what is this unit for, how do I start using it, and which settings can I change. Internals belong in the unit's `ARCHITECTURE.md`, and only when the code cannot say them. A README that explains internals or catalogues every flag forces every later change to be written twice and buries the pitch.

This skill holds the method only. Every fact you write comes from the repo at the time of writing: behaviour from the code, commands and their output from the code that registers and renders them, settings and defaults from the unit's settings schema.

## The shape, in order

Before writing, read two or three sibling READMEs under `pi-extensions/extensions/` and shape yours on them. The header's nav line, the install block and Development are fixed text: copy them from a sibling and change only the name and paths.

1. **Header**. Inside `<div align="center">`: a `# <name>` heading with the folder name, one bold sentence that says what the unit does for the user, then the sibling's nav line. The root README reuses the pitch in its list, so write it to stand alone.
2. **Why**. Two to five sentences on the gap in plain pi and what this unit puts there. Present tense, as the unit is today.
3. **What it looks like**. One fenced block, no language tag, of what the user actually sees: real output read from the code that renders it and trimmed.
4. **Quick start**. The sibling's install block with this unit's path, a one-line lead-in and a `| Try | What you see |` table with two to four rows. A `<details>` block is fine for a precondition outside pi.
5. **Settings**, only when the unit reads settings. Which file, then a `| Key | Default | Meaning |` table. This is the only settings reference; no other doc repeats it. The root README states once, for every unit, where the files live and that an invalid value is dropped and reported while the other keys still apply; link there rather than repeat it.
6. **Development**. One fixed line, the same in every extension README: `Commands and contribution rules are in the root README's [Development](../../README.md#development) and [Contributing](../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).` Drop the last clause when the unit has no `ARCHITECTURE.md`.

Add a section only when a user needs it to rely on the unit safely, such as prune's "What it removes and keeps" and "Before you rely on it".

## What stays out

| Leave out of the README | Put it in |
|---|---|
| How it works: hooks, events, state, data flow | the unit's `ARCHITECTURE.md`, if the code cannot say it |
| Folder layout, file lists | nowhere; `ls` shows them |
| Version history, "new in", "since", migration notes | nowhere; `CHANGELOG.md` has it |
| Provider or model names | nowhere, in any doc or prompt (see `AGENTS.md`) |
| Install or contributing boilerplate | the root README, linked from Development |

## Other READMEs

The root `README.md` pitches the package, lists every extension with its pitch and carries the full development commands; read it for its differences. A README outside `pi-extensions/extensions/` with its own shape, such as pinata's under `launcher/`, keeps that shape.

When an extension is added, removed or renamed, or its pitch changes, update its line in the root README's list and in the codemap of the root `ARCHITECTURE.md`.

## When a README must change

Docs change only when a fact they hold changes. Change a unit's README when what the user sees, does or can configure changes: a pitch, a sample, a try row, a setting or its default. A refactor, a fix invisible to the user or a new internal file changes no doc. Never touch a doc only to show it was considered.

`test/docs.test.ts` caps each README's size and checks its links. Over the cap, cut what belongs elsewhere; do not raise the cap.

## Voice

Short declarative sentences in the present tense. "You" for the reader, "pi" in lowercase, the unit named by its folder name. Inline code for commands, paths and keys. Relative links. No emoji, no exclamation marks, no marketing adjectives, no em dashes, no line over 500 characters.

## Before you finish

- The headings are present, in order, with nothing before the header div and nothing after Development.
- The nav anchors and the install path name this unit, and the fixed text matches a sibling's.
- Every command, output, try row and default matches the code now; you checked it there.
- For a new, renamed or removed extension, the root README and the root `ARCHITECTURE.md` codemap are updated.
- `npx vitest run --project unit test/docs.test.ts` passes.
