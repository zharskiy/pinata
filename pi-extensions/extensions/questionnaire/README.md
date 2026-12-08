<div align="center">

# questionnaire

**A `questionnaire` tool for the main session's model: a batch of multiple-choice questions in one inline form, your answers in one tool result.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Development](#development)

</div>

## Why

Some decisions come down to a few concrete options. This extension gives the main session's model a `questionnaire` tool for them. It asks a batch of independent multiple-choice questions in one form, drawn inline where the editor is. Your answers go back in one tool result.

## What it looks like

```
──────────────────────────────────────────────────────────────
 Which part should change?

 › 1. Frontend only
   2. Backend only
   3. Type something.

 ↑↓ to select · 1-9 to pick · enter to submit · esc to cancel
──────────────────────────────────────────────────────────────
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/questionnaire/index.ts   # this extension alone, from a checkout
```

The model opens the form; you answer it with the keyboard:

| Try | What you see |
|---|---|
| Ask the model to decide something with you | The form in place of the editor, one tab per question when there are several. |
| Pick an answer per question and submit | `✓ questionnaire · 2 questions` in the transcript, your answers under it. |
| Press `Enter` on the Submit tab before every question is answered | Nothing: it submits only once all questions are answered. |
| Pick `Type something.` | A text field for your own answer. `Enter` saves it. |
| Several questions | `Tab` and arrow keys move between question tabs and a Submit tab; digits pick an option. |
| Press `Esc` | `⊘ questionnaire · cancelled`. The model picks a sensible default or stops. |

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
