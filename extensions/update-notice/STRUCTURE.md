# update-notice structure

```
extensions/update-notice/
├── index.ts                    # pi entry: re-exports the default of api/extension.ts
├── api/
│   ├── extension.ts            # createManagedExtension (namespace pi-update-notice, one plugin)
│   └── plugin.ts               # NAMESPACE, createUpdateNotice (reads PINATA_SESSION_NOTICE at session start: the required line (the message's first line), the update and changelog banners), updateNoticePlugin
├── core/
│   └── settings.ts             # readSeen and saveSeen: changelogSeen in <agentDir>/pi-update-notice.json
├── tests/
│   └── update-notice.test.ts   # empty, available, required across restarts, the changelog once and stored, a stored id, not tui, a malformed variable or seen file
├── README.md
├── ARCHITECTURE.md
└── STRUCTURE.md
```

There is no `ui/`: the adapter draws the banners.
