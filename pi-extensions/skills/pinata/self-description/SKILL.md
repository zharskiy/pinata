---
name: pinata-self-description
description: Docs for pinata, the pi package loaded in this session; pi's own docs do not cover it. Use when the user asks how to use, configure or troubleshoot one of its extensions (subagents and their agent files, session-limits, spending, context, style, prune, mcp-import, questionnaire, notifications, model-default, footer, transcript, composer, working-indicator, command-aliases, update-notice), one of their commands (/agents, /handoff, /context, /style, /prune, /mcp-import) or the pinata command and its sandbox (network access, blocked hosts, credentials, config, proxy, pinata doctor).
---

# pinata

Pinata's docs ship with it. Paths below are relative to the folder of this file.

Read only the part that covers the question and answer from it. Do not read every doc.

## An extension

`<name>` is one of the extension names in the description.

- `../../../extensions/<name>/README.md`: what it does, how to use it, and its settings with their defaults. Start here.
- `ARCHITECTURE.md` in the same folder, when it exists: internals and why it works as it does, for questions the README does not answer.

## The pinata command and its sandbox

These docs are long. List their headings first (`grep -n '^#' <file>`), then read only the matching section with an offset and a limit.

- `../../../../launcher/README.md`: install, everyday use, troubleshooting.
- `../../../../launcher/CONFIGURATION.md`: every setting, with recipes.
- `../../../../launcher/THREAT-MODEL.md`: what the sandbox does and does not guarantee.
- `../../../../launcher/ARCHITECTURE.md`: how it works.

## The package as a whole

- `../../../../README.md`: overview and install.
- `../../../../ARCHITECTURE.md`: how pinata is built, its parts and the files it writes.
