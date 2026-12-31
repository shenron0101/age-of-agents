// Compact pane controls: four buttons at the pane's upper right, drawn only while the
// pointer is over their own corner. The rest of the header strip draws nothing and has
// no handlers, so the terminal below keeps its clicks and text selection.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme } from "herdr";

export default class PaneControls extends View {
  init() { this.over = false; }

  button(t, id, icon, label, command, args) {
    return h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5)
      .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .accessibility_label(label).tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const pane = props()?.pane;
    const p = panes().find(p => p.pane === pane);
    if (!p) return div();
    const t = theme();
    return h_flex().size_full().justify_end().items_start().child(
      h_flex().id(`ws-controls-${pane}`).flex_none().h(28).w(104).mr(10).mt(2).px(3).gap(2).items_center().justify_center().rounded(7)
        .on_hover((over, cx) => { this.over = over; cx.notify(); })
        .when(this.over, el => el.bg(t.popover).border_1().border_color(t.border)
          .child(this.button(t, `ws-r-${pane}`, "split-right", "Split right", "pane.split", { direction: "right", pane }))
          .child(this.button(t, `ws-d-${pane}`, "split-down", "Split down", "pane.split", { direction: "down", pane }))
          .child(this.button(t, `ws-z-${pane}`, p.zoomed ? "unzoom" : "zoom", p.zoomed ? "Unzoom" : "Zoom", "pane.zoom", { pane }))
          .child(this.button(t, `ws-x-${pane}`, "close", "Close pane", "pane.close", { pane }))));
  }
}
