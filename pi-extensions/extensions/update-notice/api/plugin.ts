import { parseJsonOrUndefined } from "../../../../shared/helpers/index.ts";
import type { Host } from "../../../platform/pi-adapter/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";
import { readSeen, saveSeen } from "../core/settings.ts";

export const NAMESPACE = "pi-update-notice";

interface SessionNotice {
  status: string;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

const TITLES: Record<string, string> = { available: "Update Available", required: "Update Required" };

const noticeOf = (text: string | undefined) => {
  const notice = parseJsonOrUndefined(text ?? "") as SessionNotice | null | undefined;

  return typeof notice?.status === "string" ? notice : undefined;
};

export const createUpdateNotice = (host: Host) => {
  host.onSessionStart((info) => {
    const notice = noticeOf(process.env.PI_UPDATE_NOTICE_JSON);

    if (info.mode !== "tui" || notice === undefined) {
      return;
    }

    if (notice.status === "required") {
      const [firstLine] = (notice.message ?? "").split("\n");

      host.ui.setNotice("update-notice", firstLine ? `Update required: ${firstLine}` : "Update required");
    }

    if (info.reason !== "startup") {
      return;
    }

    const title = TITLES[notice.status];

    if (title !== undefined) {
      host.ui.showBanner({ tone: "warning", title, markdown: notice.message });
    }

    const changelog = notice.changelog;

    if (changelog === undefined || changelog.id === readSeen(info)) {
      return;
    }

    host.ui.showBanner({
      tone: "plain",
      title: changelog.title ?? "Team Changelog",
      markdown: changelog.markdown,
    });

    const failure = saveSeen(info, changelog.id);

    if (failure !== undefined) {
      host.ui.notify(`${NAMESPACE}: ${failure}`, "warning");
    }
  });
};

export const updateNoticePlugin: Plugin<never, never, undefined> = {
  id: "update-notice",
  enable({ host }) {
    createUpdateNotice(host);
  },
};
