// The pop-up at a settlement's campfire or hall: its ordinary terminals.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, agents, run, props, closeOverlay, home } from "herdr";

const PAGE = "#0d0a07", CARD = "#1d1711", EDGE = "#a08552", INK = "#fff6df", FAINT = "#d3c5a3", GOLD = "#ffcc5e";
const ROW = 50, GAP = 6;
export const HALL = { width: 330, height: 44 + 5 * ROW + 6 * GAP + 4 }; // five rows; the rest scroll

// Terminals of a space that no agent runs in.
export function plainTerminals(space) {
  if (!space) return [];
  const tabs = new Set(space.tabs.map((t) => t.id)), busy = new Set(agents().map((a) => a.address));
  return panes().filter((p) => p.terminal && tabs.has(p.tab) && !p.status && !busy.has(p.terminal));
}
const short = (folder) => { const h = home(); return !folder ? "" : folder === h ? "~" : folder.startsWith(`${h}/`) ? `~${folder.slice(h.length)}` : folder; };

export class Hall {
  init() {}
  render() {
    const s = spaces().find((x) => x.id === props().space), list = plainTerminals(s);
    const row = (p, i) => {
      const shell = p.program?.shell, name = p.name || p.program?.name || p.title || "Terminal";
      return v_flex().id(`term-${p.pane}`).flex_none().w_full().h(ROW).px(10).justify_center().gap(2).rounded(6).bg(CARD).border(1).border_color("#5c4b2e").cursor_pointer().hover((x) => x.bg("#33271a").border_color(GOLD))
        .on_click(() => { run("space.select", { id: s.id }); run("pane.focus", { terminal: p.terminal }); closeOverlay(props().overlay); })
        .child(h_flex().w_full().justify_between().gap(8)
          .child(div().min_w(0).truncate().text_size(12.5).font_semibold().text_color(INK).child(`${i + 1}. ${name}`))
          .child(div().flex_none().max_w(140).truncate().text_size(11).text_color(shell ? FAINT : GOLD).child(shell ? "at the prompt" : `running${p.program?.name && p.name ? ` ${p.program.name}` : ""}`)))
        .child(div().w_full().truncate().text_size(11).text_color(FAINT).child([short(p.cwd), p.branch].filter(Boolean).join("  ·  ") || p.title || ""));
    };
    return v_flex().id("aoa-hall").size_full().bg(PAGE).border(1).border_color(EDGE).rounded(8).overflow_hidden()
      .child(h_flex().flex_none().w_full().h(40).px(12).items_center().justify_between().border_b(1).border_color(EDGE)
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(INK).child(`${s?.name ?? ""}: ${list.length} terminal${list.length === 1 ? "" : "s"}`))
        .child(div().id("hall-close").cursor_pointer().text_size(16).text_color(INK).on_click(() => closeOverlay(props().overlay)).child("×")))
      .child(list.length ? v_flex().id("hall-list").flex_1().min_h(0).overflow_y_scrollbar().p(GAP).gap(GAP).children(list.map(row))
        : div().p(16).text_size(12).text_color(FAINT).child("No ordinary terminals here. Agents have their own creatures on the map."));
  }
}
