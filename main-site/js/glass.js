// This app's liquid glass: which panels are glass, what stacks over what,
// and the scene they bend. The glass itself is js/liquid-glass.js.
//
// High graphics only. Low keeps the plain frosted CSS glass.

import { startBlobs } from "./glass-blobs.js";
import { createLiquidGlass } from "./liquid-glass.js";
import { getSettings, onSettings } from "./settings.js";

const MODALS = ["boardModal", "settingsModal", "themeModal"];

export function initGlass(stage) {
  const glass = createLiquidGlass({
    source: () => stage,
    layers: [
      {
        host: "body",
        z: 1,
        select: ".brand, .hud-card, .hud-chips .chip, .race-list, .tap-hint, .tray-tab, .tray .glass-btn, .round-btn, .sheet",
      },
      // Chat can open over a sheet, so it has a layer above them.
      { host: "body", z: 29, select: ".chat-btn, .chat-panel" },
      // Inside each backdrop, over its dimming and under its panel.
      ...MODALS.map((id) => ({ host: `#${id}`, z: -1, select: ".modal", blocks: true })),
    ],
    merge: [".tray", ".hud-cards", ".play-controls"],
    governor: true,
  });
  const follow = (s) => glass.setEnabled(s.quality !== "low");
  onSettings(follow);
  follow(getSettings());
  startBlobs();
  return glass;
}
