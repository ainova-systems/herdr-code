// A small stand-in for Herdr's tab row mod, written for these tests. The real one comes from
// the person's own Herdr and is never shipped. It keeps only what the Code button relies on:
// the right end of the row with its Files, Changes and window buttons.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, openOverlay, props, theme, window, shared } from "herdr";
import { railWidth } from "./sidebar.js";

export default class Tabs extends View {
  render() {
    const t = theme();
    const w = window();
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    const rowWidth = props()?.width ?? 1000;
    const captions = w?.buttons ? 100 : 0;
    const tabRoom = rowWidth - railWidth() - captions - 28;
    const panelWidths = (enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0);
    const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;
    const panelLabels = tabRoom >= 110 + panelWidths;
    const panelIcons = panelLabels || tabRoom >= 110 + iconWidths;
    const tabWidth = tabRoom - (panelLabels ? panelWidths : panelIcons ? iconWidths : 0);
    const panelButton = (id, label, icon) => h_flex().id(`panel-${id}`).h(28).px(9).gap(6).flex_none().items_center().rounded(7)
      .accessibility_label(label).when(!panelLabels, el => el.tooltip(label)).text_color(t.muted)
      .child(svg(icon).size(14)).when(panelLabels, el => el.child(label));
    const button = (id, label, action) => div().id(id).size(28).accessibility_label(label).on_click(action);
    return h_flex().id("sheet-tab-row").size_full()
      .child(div().id("more").on_click(() => openOverlay({ mod: "sheet-tabs", kind: "popup", width: 220 })))
      .child(div().flex_1())
      .child(h_flex().h(35).flex_none().items_center()
        .when(panelIcons && enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
        .when(w?.buttons, el => el.child(h_flex().gap(8)
          .child(button("minimize", "Minimize", () => run("window.minimize")))
          .child(button("close-window", "Close window", () => run("window.close"))))));
  }
}
