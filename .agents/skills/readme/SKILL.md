---
name: readme
description: Write or revise a README in this repository, in the repo's fixed six-part shape (header with pitch and nav line, Why, What it looks like, Quick start, Development, Contributing), for a new extension, an existing extension, or the root. Use it whenever the user asks for a README, asks to document, describe or introduce an extension, adds, renames or removes an extension, or changes the code of an extension or of pinata's launcher (the docs-sync test fails until that unit's README changes too), even when the word README never comes up. Also use it to decide which docs a code change obliges you to touch.
---

# README

A README here answers two questions for a reader who has not opened the code: what is this unit for, and how do I start using it. Everything else has another home. ARCHITECTURE.md says how it works, STRUCTURE.md says where things are, and the README links to both from Contributing. A README that also explains internals, lists settings or catalogues commands forces every later change to be written twice and buries the pitch under reference material. Keep it to the two questions and it stays one screen long and true.

This skill holds the method only. Every fact you write comes from the repo at the time of writing: what the unit does from its code and its ARCHITECTURE.md, commands and their output from the code that registers them, the list of extensions from the folders under `extensions/`.

## The six parts, in order

Every extension README has exactly these parts and nothing else. Before writing, read two or three sibling READMEs that follow the shape and shape yours on them rather than on this description. The header's nav line, the install block, Development and Contributing are fixed text: copy them verbatim from a sibling and change only the name and paths.

1. **Header**. Inside `<div align="center">`: a `# <name>` heading with the folder name, one bold sentence that says what the unit does for the user, then the sibling's nav line. The pitch is the sentence the root README reuses in its list, so write it to stand alone.
2. **Why**. Two to five sentences on the gap in plain pi and what this unit puts there. Present tense, as the unit is today. No history, no roadmap.
3. **What it looks like**. One fenced block of what the user actually sees. Real output, captured or read from the code that renders it and trimmed, not a feature list and not a screenshot. Fence it with plain backticks, no language tag.
4. **Quick start**. The sibling's install block with this unit's path, then a one-line lead-in (usually `Start pi and try:`; name a precondition instead when there is one) and a `| Try | What you see |` table with two to four rows. Each row is one thing to do and the visible result. Commands belong here only as things to try; the moment the table lists every flag it has become a reference and belongs in ARCHITECTURE.md. A `<details>` block is fine for what the user needs before starting (something outside pi, or a step to take first), not for internals.
5. **Development**. The sibling's `bash` block and closing sentence, with this unit's test path.
6. **Contributing**. The sibling's paragraph. ARCHITECTURE.md and STRUCTURE.md must exist next to the README.

````markdown
<div align="center">

# <name>

**<one sentence: what it does for the user>**

<nav line, from a sibling>

</div>

## Why

<the gap in plain pi, and what this fills>

## What it looks like

```
<real output, trimmed>
```

## Quick start

<install block, from a sibling, with this unit's path>

Start pi and try:

| Try | What you see |
|---|---|
| <action> | <visible result> |

## Development

<from a sibling, with this unit's test path>

## Contributing

<from a sibling>
````

## What stays out, and where it goes

If a sentence answers "how does it work" or "where is it" instead of "what is it for" or "how do I start", it is in the wrong file.

| Leave out of the README | Put it in |
|---|---|
| How it works: hooks, events, state, algorithms, data flow | the unit's ARCHITECTURE.md |
| Folder layout, file lists, which file holds what | the unit's STRUCTURE.md |
| Settings, config keys, environment variables, defaults | the unit's ARCHITECTURE.md |
| Command, flag, tool or frontmatter reference tables | the unit's ARCHITECTURE.md |
| Version numbers, version history, release notes, "new in", "since" | nowhere, ever. A README describes the unit as it is now |
| Provider or model names | nowhere, in any doc or prompt (see AGENTS.md) |
| Extra headings beyond the six | nowhere; fold the content into one of the six or move it |

Links to ARCHITECTURE.md and STRUCTURE.md are the only trace of that material the README keeps.

## Other READMEs

The root `README.md` has the same parts and voice, adapted to the whole package: it pitches the package, lists every extension with its pitch, composes several units into one sample and carries the full Development commands. Read it for its differences rather than relying on a description here. A README outside `extensions/` with its own shape, such as pinata's under `launcher/`, keeps that shape: read it whole and follow it.

When an extension is added, removed or renamed, or its pitch changes, find every place the root README names or counts extensions (`grep` for the name and for the number spelled out) and change them with it.

## When a README must change

`test/docs-sync.test.ts` runs in `npm run check` and in CI. Read it for which paths it watches and which docs each one obliges; the rule in AGENTS.md states it too. It checks that each doc changed, not what changed.

So with every code change in a watched unit, reread its README against the new behaviour. If the pitch, Why, the sample or a try row no longer tells the truth, fix it. If the change is invisible to the user, the test still wants the file touched: make a real improvement a reader would benefit from (a truer sample, a sharper row, a clearer Why) rather than a whitespace or wording-only edit, because a cosmetic touch satisfies the test and leaves the README as stale as before. Do the same for the other docs; what to write in each is the author's call.

## Voice

Match the siblings you read. Short declarative sentences in the present tense. "You" for the reader, "pi" in lowercase, the unit named by its folder name. Inline code for commands, paths and keys. Relative links to files in the repo. No emoji, no exclamation marks, no marketing adjectives, no em dashes, no headings deeper than the six `##`. Keep it about as long as its siblings; if yours is much longer, something from the stays-out table has crept in.

## Before you finish

- The six headings are present, in order, with nothing before the header div and nothing after Contributing.
- The nav anchors, the install path and the test path all name this unit, and the fixed text matches a sibling's.
- Every command, output and try row matches what the code does now; you checked it there, not from memory.
- Every try row has an action and a visible outcome.
- Nothing from the stays-out table remains, and ARCHITECTURE.md and STRUCTURE.md exist beside the README.
- No version number and no history anywhere in the file.
- For a new, renamed or removed extension, every name and count in the root README is updated.
- `npm run check` passes, which includes the docs-sync rule.
