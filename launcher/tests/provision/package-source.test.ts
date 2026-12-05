import { describe, expect, it } from "vitest";
import { isRemoteSource, withoutSourceCredential } from "../../provision/package-source.ts";

describe("withoutSourceCredential", () => {
  it("strips a password, or a web user, from a URL source and keeps a bare ssh user and the git: prefix", () => {
    const cases: Array<[string, { source: string; host: string } | undefined]> = [
      [
        "https://user:pass@example.test/path?q=1#f",
        { source: "https://example.test/path?q=1#f", host: "example.test" },
      ],
      ["https://user@example.test/", { source: "https://example.test/", host: "example.test" }],
      ["https://:pass@example.test", { source: "https://example.test/", host: "example.test" }],
      [
        "http://user:pa%40ss@example.test:8080/a/b",
        { source: "http://example.test:8080/a/b", host: "example.test:8080" },
      ],
      ["HTTPS://User:Pass@Example.TEST/A", { source: "https://example.test/A", host: "example.test" }],
      ["https://example.test/plain", undefined],
      ["ssh://git@example.test/owner/repo.git", undefined],
      [
        "ssh://git:secret@example.test/owner/repo.git",
        { source: "ssh://example.test/owner/repo.git", host: "example.test" },
      ],
      ["git+ssh://user:pw@example.test/r", { source: "git+ssh://example.test/r", host: "example.test" }],
      ["file:///tmp/x", undefined],
      ["mailto:user@example.test", undefined],
      ["https://user:pass@[::1]:8443/x", { source: "https://[::1]:8443/x", host: "[::1]:8443" }],
      ["not a url", undefined],
      ["", undefined],
      ["npm:@scope/pkg", undefined],
      ["git:github.com/owner/repo", undefined],
      [
        "git:https://user:token@github.com/owner/repo",
        { source: "git:https://github.com/owner/repo", host: "github.com" },
      ],
      ["git:ssh://git@github.com/owner/repo", undefined],
      [
        "git:ssh://git:token@github.com/owner/repo",
        { source: "git:ssh://github.com/owner/repo", host: "github.com" },
      ],
      ["GIT:https://u:p@example.test/r", { source: "GIT:https://example.test/r", host: "example.test" }],
      ["https://u:p@example.test/r@v1", { source: "https://example.test/r@v1", host: "example.test" }],
      ["https://exa mple.test/", undefined],
      ["custom+scheme://u:p@host/x", { source: "custom+scheme://host/x", host: "host" }],
      [" https://u:p@example.test/", undefined],
    ];

    expect(cases.map(([source]) => withoutSourceCredential(source))).toEqual(
      cases.map(([, stripped]) => stripped),
    );
  });
});

describe("isRemoteSource", () => {
  it("reads npm and git sources by the grammar pinata's host install uses", () => {
    const remote = [
      "npm:tool",
      "npm:@scope/tool@^1.2",
      "git:github.com/owner/repo@v1",
      "git:git@github.com:owner/repo",
      "https://github.com/owner/repo",
      "ssh://git@example.org/team/ext.git",
      "https://github.com/owner/repo/",
      "git:github.com/owner/repo#v1",
      "git:git@github.com:owner/repo#v1",
      "npm:tool@beta_1",
    ];
    const other = [
      "npm:foo bar",
      "npm:x@npm:other@2.0.0",
      "https://github.com/owner/repo?x=1",
      "https://example.org/repo",
      "HTTPS://github.com/owner/repo",
      "git:example.org/own er/repo",
      "./local/ext",
      "git:localhost/owner/repo",
      "git:github.com/owner/repo@v1+x",
      "git:github.com/owner/repo#v1~1",
      "https://github.com/owner/repo#v1:x",
    ];

    expect(remote.filter(isRemoteSource)).toEqual(remote);
    expect(other.filter(isRemoteSource)).toEqual([]);
  });
});
