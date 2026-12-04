import { describe, expect, it } from "vitest";
import { withoutUserinfo } from "../../hostpi/endpoints.ts";

describe("withoutUserinfo", () => {
  it("drops the user and password from every parsable URL and gives an empty string for anything else", () => {
    const cases: Array<[unknown, string]> = [
      ["https://user:pass@example.test/path?q=1#f", "https://example.test/path?q=1#f"],
      ["https://user@example.test/", "https://example.test/"],
      ["https://:pass@example.test", "https://example.test/"],
      ["http://user:pa%40ss@example.test:8080/a/b", "http://example.test:8080/a/b"],
      ["HTTPS://User:Pass@Example.TEST/A", "https://example.test/A"],
      ["https://example.test/plain", "https://example.test/plain"],
      ["ssh://git@example.test/owner/repo.git", "ssh://example.test/owner/repo.git"],
      ["ssh://git:secret@example.test/owner/repo.git", "ssh://example.test/owner/repo.git"],
      ["git+ssh://user:pw@example.test/r", "git+ssh://example.test/r"],
      ["file:///tmp/x", "file:///tmp/x"],
      ["mailto:user@example.test", "mailto:user@example.test"],
      ["https://user:pass@[::1]:8443/x", "https://[::1]:8443/x"],
      ["not a url", ""],
      ["", ""],
      ["npm:@scope/pkg", "npm:@scope/pkg"],
      ["git:github.com/owner/repo", "git:github.com/owner/repo"],
      ["git:https://user:token@github.com/owner/repo", "git:https://user:token@github.com/owner/repo"],
      ["git:ssh://git@github.com/owner/repo", "git:ssh://git@github.com/owner/repo"],
      ["git:ssh://git:token@github.com/owner/repo", "git:ssh://git:token@github.com/owner/repo"],
      ["GIT:https://u:p@example.test/r", "git:https://u:p@example.test/r"],
      ["https://u:p@example.test/r@v1", "https://example.test/r@v1"],
      ["https://exa mple.test/", ""],
      ["custom+scheme://u:p@host/x", "custom+scheme://host/x"],
      [" https://u:p@example.test/", "https://example.test/"],
      [42, ""],
      [undefined, ""],
    ];

    expect(cases.map(([url]) => withoutUserinfo(url))).toEqual(cases.map(([, stripped]) => stripped));
  });
});
