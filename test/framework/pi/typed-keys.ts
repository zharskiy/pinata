import { KeybindingsManager, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import type { KeyPress } from "../../../platform/pi-adapter/index.ts";
import { keyPress } from "../../../platform/pi-adapter/ui/key-events.ts";

export const typed = (data: string): KeyPress => keyPress(data, { matches: () => false });

export const typedWithPiKeys = (data: string): KeyPress =>
  keyPress(data, new KeybindingsManager(TUI_KEYBINDINGS));
