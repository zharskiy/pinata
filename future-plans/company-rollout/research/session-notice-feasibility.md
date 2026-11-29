# Session "update required" notice: feasibility

Paths: PI = /Volumes/Projects/pinata/node_modules/@earendil-works/pi-coding-agent/dist ; IM = PI/modes/interactive/interactive-mode.js ; SM = PI/core/session-manager.js ; AS = PI/core/agent-session.js ; A = /Volumes/Projects/pinata/platform/pi-adapter. Builds on `pi-update-and-changelog.md` (not repeated here). pi 1.7.0.

## Startup sequence (the spine for every answer)

`init()` IM:758-912, interactive mode only:
1. IM:763-764 `getChangelogForDisplay()` / `getExtensionChangelogUpdates()` are computed **before any extension runs**; both skip only when `session.state.messages.length > 0` (IM:1078, IM:1103).
2. IM:805 `ui.start()`; IM:813 wait for terminal colours; IM:815-872 logo header built into `headerContainer`.
3. IM:889 `rebindCurrentSession()` (IM:1748-1769, no `renderBeforeBind` at startup): `bindCurrentSessionExtensions()` IM:1621 -> `session.bindExtensions` AS:2765 -> **`session_start` emitted AS:2786** -> back in IM: `showLoadedResources` IM:1693 (into `loadedResourcesContainer`) -> **`showStartupNoticesIfNeeded` IM:1694** ("What's New" / "Extension Updates" box into `chatContainer`, IM:642-687). Only then **`subscribeToAgent()` IM:1763-1765**.
4. IM:891 `renderInitialMessages()` IM:3603: `renderSessionEntries(buildContextEntries())`, then project-trust warning IM:3609, then "Session compacted" status.
5. `run()` IM:930: version check async IM:941-945 -> `showNewVersionNotification` IM:4003-4025 appended to the end of `chatContainer` whenever the HTTP call returns (skipped in the sandbox: `PI_SKIP_VERSION_CHECK=1`).

Document layout IM:466-472: `documentContainer` = [`headerContainer`, `loadedResourcesContainer`, `chatContainer`]; so loaded resources always sit above chat regardless of call order. Mounted tree IM:788-796: document, pending, status, widgetsAbove, editor, widgetsBelow, footer.

Session switches (/new, /resume, /fork): `setRebindSession` IM:449-453 calls `rebindCurrentSession({ renderBeforeBind: true })`: `renderCurrentSessionState` IM:1850-1860 clears chat and draws the entries, subscribes IM:1757, then binds (session_start with reason new/resume/fork, agent-session-runtime.js:160,184,230,248,265,318). `showStartupNoticesIfNeeded` never repeats (`startupNoticesShown`, IM:643-646).

/reload: IM:5601 `rebuildChatFromMessages()` (IM:3639: `chatContainer.clear()` + redraw persisted entries) then `session.reload` emits `session_start` reason `reload` (AS:3137). Ephemeral chat components (notify output, pi's own update notice) are wiped by /reload and by every session switch; persisted custom entries are redrawn.

## 1. Candidate mechanisms

(a) `pi.appendEntry` + `pi.registerEntryRenderer`
- `appendEntry` AS:2889-2895 -> `sessionManager.appendCustomEntry` SM:926-937 -> `_emit({type:"entry_appended"})`. UI handler IM:2945-2951 -> `addCustomEntryToChat` IM:3304-3322 -> `CustomEntryComponent` (components/custom-entry.js): `Spacer(1)` + the renderer's component; if the renderer returns `undefined` nothing is added at all (`hasContent()` false, IM:3311). `invalidate()` rebuilds by calling the renderer again with the current `theme` (custom-entry.js `invalidate`/`rebuild`), and the theme watcher calls `ui.invalidate()` (IM:893-897), so colours follow theme changes.
- Placement at startup: the `entry_appended` event fired inside `session_start` is **not seen** by the UI (subscription comes after binding, IM:1763-1765); the entry is drawn once by `renderInitialMessages` IM:891 -> `renderSessionItems` IM:3416-3418. So it lands **after** the "What's New"/"Extension Updates" box, before the project-trust warning. No double draw.
- Placement on /new, /fork, /resume: subscribed before binding (IM:1757), so drawn live at the end of the freshly rendered chat (top of an empty /new chat).
- Scrolls as transcript content. Closeness: full. Border = one line of `"─".repeat(width)` in a colour (dynamic-border.js `render`), trivially reproduced as a line; title/command lines; Markdown and OSC 8 link need pi-tui `Markdown`/`hyperlink`, which only the adapter may import.
- The pinata adapter's entry bridge (A/tools/entry-renderers.ts:101-121) always returns a component (`paddedComponent`) of `string[]` lines, re-invoking `render(data, width, expanded, themeLike(theme), pad)` on every render; `flush: true` gives column 0 (needed for full-width borders). It can never return `undefined`, so "draw nothing" still leaves pi's blank line (noted in extensions/transcript/ARCHITECTURE.md).

(b) `ctx.ui.notify` with pre-styled multi-line text
- IM:2461-2471: `info` -> `showStatus` IM:3285-3303 = `Spacer` + `ThemedText(theme.fg("dim", msg))` (whole message forced dim; consecutive statuses overwrite each other, IM:3289-3293); `warning` -> `showWarning` IM:3998-4002 prefixes `"Warning: "` in warning colour; `error` -> `"Error: "`. Embedded ANSI would be wrapped by the outer dim/warning; no border component, no Markdown, prefix cannot be removed. Placement at startup: inside `session_start`, so **above** the What's New box (chat is empty then; box adds a Spacer after it, IM:650-652). Ephemeral; wiped by /reload and session switches. Pre-styled text is baked: does not follow theme changes. Rejected: cannot look like the built-in block.

(c) `setWidget` above the editor
- IM:2022-2055: array content -> `Text` lines capped at 10 (IM:2040-2045); factory content -> any component, no cap. Lives in `widgetContainerAbove` between transcript and editor (IM:2103-2124): **pinned**, never scrolls into history, stays until cleared, cleared by `resetExtensionUI` (IM:2080-2082) on every session switch/reload. Can match the look exactly (factory gets `(tui, theme)`), but a 6-10 line box permanently eats viewport above the editor, and it is not where pi's notice lives. Adapter: `HostUi.setWidget(key, RowLines, {above})` (A/types/host-ui.ts:31-32). Usable as an "until first prompt" banner (clear on `onInput`), but then it vanishes rather than staying in scrollback.

(d) `setHeader`
- IM:2149-2186: replaces the built-in logo/key-hint header component in `headerContainer` (no-op before the header exists, IM:2151; it exists by session_start, IM:859-866). Top of the document, above loaded resources and What's New; scrolls away. Side effect: pi's logo and key hints are gone (an extension cannot get at `BuiltInHeader` to wrap it); reset by `resetExtensionUI` IM:2081. Rejected.

(e) Others
- `pi.sendMessage({display:true})` without `triggerTurn`: stored as a `custom_message` entry that **enters LLM context** (SM:179-183 `sessionEntryToContextMessages`); drawn by `CustomMessageComponent` (IM:3335-3342). There is no "exclude from context" flag for custom messages (`excludeFromContext` exists only for bash executions, AS:3263,3304). The adapter's `sendMessage`/`sendHiddenMessage` also trigger a turn (A/runtime/host.ts:269-276). Rejected.
- `ctx.ui.custom(factory, {overlay})` IM:2473ff: takes the editor slot or an overlay with focus, must be dismissed. A dialog, not a notice. Rejected.
- No public ephemeral "add component to transcript" API exists (`createExtensionUIContext` IM:2223-2280 lists everything). The only ephemeral route would be the adapter reaching through the widget-factory `tui` (as `captureTui` does, A/editor/input.ts:15-26) into `tui.children[0]` (documentContainer) `.children[2]` (chatContainer) and inserting pi components. Private layout; and inserting during `session_start` lands **above** What's New like (b), so it would need a deferred timer to land below. Fragile; not recommended.

## 2. Side effects of (a) on a fresh session

- File creation: `_persist` SM:808-828 writes nothing until `_hasConversation()` (a user or assistant message, SM:805-807). The custom entry sits in memory; when the first user message is appended, the whole `fileEntries` is flushed, the notice entry included. Quitting without chatting leaves **no file**. With an existing file (`pi -c`, `--session`, resume) it is appended to the file immediately (flushed already) and bumps its mtime.
- `state.messages`: custom entries project to `[]` (SM:166-192 returns `[]` for `type:"custom"`), so they are never in `buildSessionContext` messages, never in the model context, never in compaction input, and cannot make `messages.length > 0`. Also the changelog check runs before extensions (IM:763-764), so even in theory it could not suppress "What's New"/"Extension Updates" on that start.
- Resume: drawn again (it is in `buildContextEntries`, rendered via IM:3416-3418), at its position (top of that session's transcript), stale, unless the renderer returns `undefined`. Fork: entries on the copied path come along. /reload: redrawn (IM:5601). Compaction: entries before `firstKeptEntryId` drop out of `buildContextEntries` (SM:201-231), so after compaction the old notice is no longer drawn.
- Session list: `messageCount`/`firstMessage` count only `type:"message"` entries (SM:527-545); empty sessions are never written, so nothing piles up. `/tree` hides custom entries by default (stated in extensions/transcript/ARCHITECTURE.md; not re-traced).
- Pinata `extensions/prune`: works on headers, mtimes, `parentSession` chains, run folders and handoff folders (extensions/prune/ARCHITECTURE.md:24-31); it never reads entry types, so a notice entry changes nothing except that appending to an existing file (resume path) refreshes its mtime. `extensions/transcript`: renders only its own `pi-transcript:answer` entry and writes entries only in tui sessions; an unrelated custom type draws nothing there. The adapter's previous-session view (`previousEntryComponent`, A/tools/entry-renderers.ts:65-82) draws other extensions' entries when `previousSession` is true (default), so the notice renderer must register with `previousSession: false`.

## 3. Ordering

- `session_start` (AS:2786) fires inside binding, **before** `showLoadedResources` (IM:1693) and `showStartupNoticesIfNeeded` (IM:1694), and long before the async version notice (IM:941).
- Direct chat writes in `session_start` (notify, any ephemeral insertion) land **above** the What's New/Extension Updates box.
- An entry appended in `session_start` at startup lands **below** that box (drawn by `renderInitialMessages`, IM:891), i.e. the position closest to pi's own update notice (which is appended at the end of chat when the network call returns). There is no later extension hook at startup: after IM:891 nothing is emitted to extensions until user input (`run()` IM:930 only starts checks). A `setTimeout`/`queueMicrotask` from session_start would also work for an ephemeral insert, but that needs the private-tree route.

## 4. Reason, adapter session start and setNotice

- Pi level: `session_start` carries `reason: "startup" | "reload" | "new" | "resume" | "fork"` (PI/core/extensions/types.d.ts:603; default `"startup"` AS:230; reload AS:3137). The initial runtime is `"startup"` even when the CLI resumes a session (`pi -c`): main.js:663-664 passes no event for the initial runtime.
- Adapter: `pi.on("session_start")` A/runtime/host.ts:306-331 reads `event.reason` (editor sync, kept selection) but passes handlers only `SessionInfo` (A/types/session.ts:9-19), where `created = reason === "new" || reason === "fork"` (host.ts:323). startup, reload and resume all give `created: false`, so an extension cannot tell startup from reload. Needed: `SessionInfo.reason: StartReason` (`"startup" | "reload" | "new" | "resume" | "fork"`, alongside the existing `ShutdownReason`), and, to mirror pi's "skip for resumed sessions", `SessionInfo.conversation: boolean` (any user/assistant message in `ctx.sessionManager.getEntries()`, same rule as SM:805-807). Show the block when `mode === "tui" && (reason === "startup" || reason === "new") && !conversation`.
- `setNotice` (A/ui/notices.ts): keyed one-line texts shared across hosts, drawn as `PAD + text` lines (notices.ts:16-19) in a `belowEditor` widget `pi-notices` (notices.ts:21-41) or inside pinata's footer when the footer claims them (`drawNoticesIn`, notices.ts:63-73); truncated to width (`fitLines`); outside tui it falls back to `ctx.ui.setStatus` (notices.ts:91-101); cleared on session shutdown (`release`, notices.ts:120-131, called host.ts:360) and so must be set again at each session_start. Yes, it can carry a persistent one-line reminder, e.g. `host.ui.style("warning", "Pinata update required") + host.ui.style("muted", " · run ") + host.ui.style("accent", cmd)`; session-limits already does this. The text is baked at set time, so it does not recolour on a theme change until set again.

## 5. Modes and subagents

- UI exists only in `tui` (interactive). `rpc` has a JSON-RPC UI context (`hasUI` true; notify/setWidget forwarded as RPC events, PI/modes/rpc/rpc-mode.js:92-145; `setHeader` no-op :145). `print`/`json` get `noOpUIContext` (PI/core/extensions/runner.js:133-209, `hasUI()` false :410-412). `appendEntry` is session-level and works in every mode, so an ungated append would write the notice into rpc/print session files.
- Subagents are not child processes: `createAgentSession` in-process (A/child/child-runtime.ts:199-231), bound with `mode: "print"` inside `childScope`; every pinata extension returns early inside a child (`insideChildSession()`, A/runtime/extension.ts:42-44). So pinata code never runs in subagent sessions at all.
- Existing gating: `tuiContext(state)` = ctx only when `ctx.mode === "tui"` (A/ui/tui-context.ts:6), used by notices and session start; extensions read `SessionInfo.mode` (`host.session().mode !== "tui"` in extensions/working-indicator/api/plugin.ts:75, extensions/style/api/plugin.ts:48; `info.mode === "tui"` in extensions/session-limits/core/limits.ts:565; transcript writes its entry only in tui). The new adapter call should itself no-op outside tui, like `setNotice`.

## 6. Recommendation

Mechanism: (a), a custom session entry appended at `session_start` (startup/new, empty session, tui), drawn by an adapter-owned entry renderer that reproduces pi's block, and that draws **nothing** (renderer returns `undefined`) unless the entry was appended by this process. That gives: transcript content in scrollback, below What's New/Extension Updates, theme-following colours, Markdown body and OSC 8 link; no LLM context, no file until the first prompt, no session-list noise, no stale block on a later resume (and no stray blank line, since pi skips a component-less entry, IM:3311).

Adapter surface (only `platform/pi-adapter/` imports pi; tests in `platform/pi-adapter/tests/`):

```ts
// types/session.ts
export type StartReason = "startup" | "reload" | "new" | "resume" | "fork";
export type SessionInfo = { ...; reason: StartReason; conversation: boolean };

// types/host-ui.ts
export type BannerSpan = { text: string; tone?: ThemeToken };
export type Banner = {
  tone: "warning" | "plain";   // warning: borders + bold title in warning (Update Available); plain: borders in pi's `border`, bold accent title (What's New)
  title: string;
  lines?: BannerSpan[][];      // e.g. [[{text:"Pinata 2.1 is required. Run ", tone:"muted"}, {text:"pinata update", tone:"accent"}]]
  markdown?: string;           // body; muted in the warning tone, default text in plain
  link?: { label: string; url: string };  // "label" muted + url accent, OSC 8 when the terminal supports it
};
export type NoticeUi = { ...; showBanner(banner: Banner): void };
```

`showBanner` (new `ui/banner.ts`): no-op unless `tuiContext(state)`; `pi.appendEntry("pi-adapter:banner", { banner, nonce })` with a process-local `Set` of nonces; one `pi.registerEntryRenderer("pi-adapter:banner", ...)` registered by the adapter (raw pi renderer, not the `string[]` bridge, so it can return `undefined`, and `previousSession` off) that returns `undefined` for unknown nonces and otherwise a component of: border line (`theme.fg(tone==="warning" ? "warning" : "border", "─".repeat(width))`), bold title, wrapped span lines at pad 1, `Spacer` + pi-tui `Markdown(text, 1, 0, { ...getMarkdownTheme(), codeBlockIndent }, muted?)` + `Spacer`, link line via `hyperlink` when `getCapabilities().hyperlinks`, closing border. Everything built inside `render` from the passed `Theme`, so it recolours on rebuild. Plus `SessionInfo.reason`/`conversation` in host.ts:323-326. Conformance tests to add: custom entry not in `buildSessionContext`; entry appended at startup `session_start` drawn once, after the startup notices; renderer returning `undefined` adds no row/blank line; `DynamicBorder` still `"─"`.

The same `Banner` with `tone: "plain"` renders a "What's New"-style changelog block (default `border` colour, bold accent title, Markdown body). Differences from pi's: pi's changelog Markdown runs the `"changelog"` markdown transformers other extensions register (IM:1875-1878) and pi's collapsed `collapseChangelog` variant is not reproduced; title text and position (below pi's own box) differ.

Residual differences for the update block:
- One `custom` JSONL line in the session file once the user prompts (pi's notice is never stored); harmless to prune/transcript/LLM.
- Survives /reload (pi's notice is wiped by `rebuildChatFromMessages`); shown again on /resume of that session in the same process.
- Lands right after the startup box instead of whenever pi.dev answers.
- No markdown transformers; codeBlockIndent must be read from settings to match.
- `pi -c` / resumed startup: by the rule above no block (only the `setNotice` line); showing it there would append to the existing file immediately and bump mtime.
- Persistent reminder: `setNotice("pinata-update", …)` one line below the editor/in the footer, re-set every session_start.

Check in a real terminal before trusting: (1) order header -> resources -> What's New -> banner -> trust warning on a pi upgrade start; (2) blank-line spacing and full-width borders identical to a real "Update Available" (temporarily unset `PI_SKIP_VERSION_CHECK` on a host with an outdated pi); (3) theme switch via /settings recolours border/title/body; (4) OSC 8 link clickable, and plain fallback inside tmux; (5) fullscreen tuiMode (`TuiAltScreen`) and regular mode both; (6) /new shows it at top, /reload keeps it, quitting without a prompt leaves no session file, later `pi -r` of a chatted session shows no block and no stray blank line; (7) narrow terminal wrapping of span lines and Markdown; (8) no output in `pi -p`, `--mode json`, rpc, or subagent sessions.

## Not verified

- Nothing was run: no pi, no tests; all from reading dist JS 1.7.0.
- `/tree` hiding custom entries by default: taken from transcript docs, not traced.
- Fork copying the entry with the same nonce (so it shows in a same-process fork): inferred, not traced in agent-session-runtime fork code.
- rpc client behaviour for widgets/notify beyond the forwarding lines.
- Whether a pi-tui `Markdown` built per render is cheap enough (it caches internally; not measured).
- Fullscreen-mode chat ordering (assumed same containers; `createChatViewport` IM:774-787 wraps the same `documentContainer`).
