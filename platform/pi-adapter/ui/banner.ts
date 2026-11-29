import { randomUUID } from "node:crypto";
import {
  DynamicBorder,
  type EntryRenderer,
  type ExtensionAPI,
  getMarkdownTheme,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@earendil-works/pi-tui";
import { globalRecord } from "../runtime/global-record.ts";
import type { Banner } from "../types/host-ui.ts";
import { type HostState, tuiContext } from "./tui-context.ts";

export const BANNER_TYPE = "pi-adapter:banner";

type BannerEntry = Banner & { nonce: string };

const nonce = () => globalRecord("banner", () => ({ nonce: randomUUID() })).nonce;

const render: EntryRenderer<BannerEntry> = (entry, _options, theme) => {
  const banner = entry.data;

  if (banner?.nonce !== nonce()) {
    return undefined;
  }

  const warning = banner.tone === "warning";
  const paint = (text: string) => theme.fg(warning ? "warning" : "border", text);
  const block = new Container();

  block.addChild(new DynamicBorder(paint));
  block.addChild(new Text(theme.bold(theme.fg(warning ? "warning" : "accent", banner.title)), 1, 0));

  if (banner.markdown) {
    const style = warning ? { color: (text: string) => theme.fg("muted", text) } : undefined;

    block.addChild(new Spacer(1));
    block.addChild(new Markdown(banner.markdown, 1, 0, getMarkdownTheme(), style));
  }

  if (banner.markdown && !warning) {
    block.addChild(new Spacer(1));
  }

  block.addChild(new DynamicBorder(paint));

  return block;
};

export const createBanner = (pi: ExtensionAPI, state: HostState) => {
  pi.registerEntryRenderer(BANNER_TYPE, render);

  return {
    show: (banner: Banner) => {
      if (!tuiContext(state)) {
        return;
      }

      pi.appendEntry(BANNER_TYPE, { nonce: nonce(), ...banner });
    },
  };
};
