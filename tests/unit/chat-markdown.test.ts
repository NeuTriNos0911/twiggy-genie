import { describe, expect, it } from "vitest";
import {
  parseChatMarkdownBlocks,
  parseInlineMarkdown,
  parseNestedInlineCode,
} from "@/components/SafeChatMarkdown";

describe("SafeChatMarkdown parser", () => {
  it("parses numbered restaurant recommendations with nested dish bullets and inline styles", () => {
    const sample = [
      "Taking into account that you need **vegetarian**, **zero-spice (no chili)**, and must **exclude both rice and peanuts**:",
      "",
      "1. **Chaat Hub 1** (South Indian)",
      "   - **Idli Sambar (Regular)** (D0013) — ₹286 | ETA ~38 mins *(Made with lentils/rice batter)*",
      "",
      "2. **Dessert Options**:",
      "   - **Rasmalai (Special)** at *Biryani Express 31* (`D0762`) — ₹124 *(Contains dairy & tree_nut)*",
      "",
      "Would you like to add **Rasmalai**?",
    ].join("\n");

    const blocks = parseChatMarkdownBlocks(sample);
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "ol", "paragraph"]);

    const ol = blocks[1];
    expect(ol?.type).toBe("ol");
    if (ol?.type === "ol") {
      expect(ol.items).toHaveLength(2);
      expect(ol.items[0]?.index).toBe(1);
      expect(ol.items[0]?.children).toHaveLength(1);
      expect(ol.items[1]?.index).toBe(2);
      expect(ol.items[1]?.children).toHaveLength(1);

      const headingTokens = parseInlineMarkdown(ol.items[0]!.text);
      expect(headingTokens).toEqual([
        { type: "bold", value: "Chaat Hub 1" },
        { type: "text", value: " (South Indian)" },
      ]);

      const dessertTokens = parseInlineMarkdown(ol.items[1]!.children[0]!);
      expect(dessertTokens).toEqual([
        { type: "bold", value: "Rasmalai (Special)" },
        { type: "text", value: " at " },
        { type: "italic", value: "Biryani Express 31" },
        { type: "text", value: " (" },
        { type: "code", value: "D0762" },
        { type: "text", value: ") — ₹124 " },
        { type: "italic", value: "(Contains dairy & tree_nut)" },
      ]);
    }
  });

  it("preserves snake_case identifiers like tree_nut without mangling underscores", () => {
    const tokens = parseInlineMarkdown("Tracked tags: peanut, tree_nut, dairy, order_id");
    expect(tokens).toEqual([
      { type: "text", value: "Tracked tags: peanut, tree_nut, dairy, order_id" },
    ]);
  });

  it("neutralizes untrusted HTML and markdown links to plain text", () => {
    const tokens = parseInlineMarkdown(
      "<script>alert(1)</script> [click here](javascript:alert(1)) **Safe**",
    );
    expect(tokens).toEqual([
      { type: "text", value: "<script>alert(1)</script> " },
      { type: "text", value: "click here" },
      { type: "text", value: " " },
      { type: "bold", value: "Safe" },
    ]);
  });

  it("parses nested inline code spans inside italics or bold without stray backticks", () => {
    expect(parseNestedInlineCode("(Ref: `D0762`)")).toEqual([
      { type: "text", value: "(Ref: " },
      { type: "code", value: "D0762" },
      { type: "text", value: ")" },
    ]);
  });
});
