"use client";

import type { ReactNode } from "react";

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "code"; value: string };

export type MarkdownBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "hr" }
  | { type: "paragraph"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: Array<{ index: number; text: string; children: string[] }> };

const INLINE_PATTERN =
  /(\[[^\]]+\]\((?:[^()]+|\([^()]*\))*\)|`[^`]+`|\*\*[^*\n]+?\*\*|(?<!\*)\*[^*\n]+?\*(?!\*))/g;

/**
 * Tokenizes safe inline Markdown (`**bold**`, `*italic*`, `` `code` ``) while neutralizing
 * Markdown links to plain labels and preserving underscores inside identifiers like `tree_nut`.
 */
export function parseInlineMarkdown(input: string): InlineToken[] {
  if (!input) {
    return [];
  }

  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    const raw = match[0];

    if (start > lastIndex) {
      tokens.push({ type: "text", value: input.slice(lastIndex, start) });
    }

    if (raw.startsWith("[") && raw.includes("](") && raw.endsWith(")")) {
      // Neutralize untrusted links to plain label text (blocks phishing and javascript: URLs).
      const label = raw.slice(1, raw.indexOf("]("));
      tokens.push({ type: "text", value: label });
    } else if (raw.startsWith("`") && raw.endsWith("`") && raw.length >= 2) {
      tokens.push({ type: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("**") && raw.endsWith("**") && raw.length >= 4) {
      tokens.push({ type: "bold", value: raw.slice(2, -2) });
    } else if (raw.startsWith("*") && raw.endsWith("*") && raw.length >= 2) {
      tokens.push({ type: "italic", value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: "text", value: raw });
    }

    lastIndex = start + raw.length;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: "text", value: input.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Parses a restricted subset of Markdown into structured blocks suitable for XSS-safe
 * React rendering (zero `dangerouslySetInnerHTML`, zero raw HTML execution).
 */
export function parseChatMarkdownBlocks(content: string): MarkdownBlock[] {
  const rawLines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^(?:---+|\*\*\*+)$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch?.[1] && headingMatch[2]) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    const olMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (olMatch?.[1] && olMatch[2]) {
      const items: Array<{ index: number; text: string; children: string[] }> = [];
      while (i < rawLines.length) {
        const cur = rawLines[i] ?? "";
        const curTrim = cur.trim();
        if (!curTrim) {
          // Peek ahead: if next non-empty line is another numbered item, keep list grouped
          let peek = i + 1;
          while (peek < rawLines.length && !(rawLines[peek] ?? "").trim()) {
            peek += 1;
          }
          if (peek < rawLines.length && /^\s*\d+\.\s+/.test(rawLines[peek] ?? "")) {
            i = peek;
            continue;
          }
          break;
        }
        const itemMatch = cur.match(/^\s*(\d+)\.\s+(.+)$/);
        if (itemMatch?.[1] && itemMatch[2]) {
          items.push({
            index: Number.parseInt(itemMatch[1], 10),
            text: itemMatch[2].trim(),
            children: [],
          });
          i += 1;
          continue;
        }
        const childBulletMatch = cur.match(/^\s+[-*•]\s+(.+)$/);
        if (childBulletMatch?.[1] && items.length > 0) {
          items[items.length - 1]!.children.push(childBulletMatch[1].trim());
          i += 1;
          continue;
        }
        const flatBulletMatch = cur.match(/^[-*•]\s+(.+)$/);
        if (flatBulletMatch?.[1] && items.length > 0) {
          items[items.length - 1]!.children.push(flatBulletMatch[1].trim());
          i += 1;
          continue;
        }
        break;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    const ulMatch = line.match(/^\s*[-*•]\s+(.+)$/);
    if (ulMatch?.[1]) {
      const items: string[] = [];
      while (i < rawLines.length) {
        const cur = rawLines[i] ?? "";
        const match = cur.match(/^\s*[-*•]\s+(.+)$/);
        if (!match?.[1]) {
          break;
        }
        items.push(match[1].trim());
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < rawLines.length) {
      const cur = rawLines[i] ?? "";
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^(?:---+|\*\*\*+)$/.test(curTrim) ||
        /^#{1,3}\s+/.test(curTrim) ||
        /^\s*\d+\.\s+/.test(cur) ||
        /^\s*[-*•]\s+/.test(cur)
      ) {
        break;
      }
      paragraphLines.push(curTrim);
      i += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({ type: "paragraph", lines: paragraphLines });
    }
  }

  return blocks;
}

export function parseNestedInlineCode(
  input: string,
): Array<{ type: "text" | "code"; value: string }> {
  const segments: Array<{ type: "text" | "code"; value: string }> = [];
  const codePattern = /`([^`]+)`/g;
  let lastIndex = 0;

  for (const match of input.matchAll(codePattern)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const value = match[1] ?? "";
    if (start > lastIndex) {
      segments.push({ type: "text", value: input.slice(lastIndex, start) });
    }
    segments.push({ type: "code", value });
    lastIndex = start + raw.length;
  }

  if (lastIndex < input.length) {
    segments.push({ type: "text", value: input.slice(lastIndex) });
  }
  return segments;
}

function renderInlineCodeNodes(text: string, keyPrefix: string): ReactNode[] {
  return parseNestedInlineCode(text).map((seg, idx) => {
    const key = `${keyPrefix}-c-${idx}`;
    if (seg.type === "code") {
      return (
        <code
          key={key}
          className="rounded-md bg-[#F5EFE3] px-1.5 py-0.5 font-mono text-[12px] font-medium text-[#C2410C] not-italic"
        >
          {seg.value}
        </code>
      );
    }
    return <span key={key}>{seg.value}</span>;
  });
}

function renderInlineNodes(text: string, keyPrefix: string): ReactNode[] {
  return parseInlineMarkdown(text).map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case "bold":
        return (
          <strong key={key} className="font-semibold text-[#1C1917]">
            {token.value.includes("`") ? renderInlineCodeNodes(token.value, key) : token.value}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="text-[#57534E] italic">
            {token.value.includes("`") ? renderInlineCodeNodes(token.value, key) : token.value}
          </em>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded-md bg-[#F5EFE3] px-1.5 py-0.5 font-mono text-[12px] font-medium text-[#C2410C]"
          >
            {token.value}
          </code>
        );
      case "text":
        return <span key={key}>{token.value}</span>;
    }
  });
}

export function SafeChatMarkdown({ content }: { content: string }) {
  const blocks = parseChatMarkdownBlocks(content);

  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-[#292524]">
      {blocks.map((block, bIdx) => {
        const key = `b-${bIdx}`;
        if (block.type === "hr") {
          return <hr key={key} className="my-2 border-[#E6DCCB]" />;
        }
        if (block.type === "heading") {
          return (
            <h3 key={key} className="pt-1 text-sm font-bold text-[#1C1917]">
              {renderInlineNodes(block.text, key)}
            </h3>
          );
        }
        if (block.type === "paragraph") {
          return (
            <p key={key} className="leading-6">
              {block.lines.map((line, lIdx) => (
                <span key={`${key}-l-${lIdx}`}>
                  {lIdx > 0 && <br />}
                  {renderInlineNodes(line, `${key}-l-${lIdx}`)}
                </span>
              ))}
            </p>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={key} className="space-y-1.5 pl-1">
              {block.items.map((item, idx) => (
                <li key={`${key}-li-${idx}`} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#EA580C]"
                  />
                  <span className="min-w-0 flex-1">{renderInlineNodes(item, `${key}-${idx}`)}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <ol key={key} className="space-y-2.5">
            {block.items.map((item, idx) => {
              const hasChildren = item.children.length > 0;
              return (
                <li
                  key={`${key}-ol-${idx}`}
                  className={
                    hasChildren
                      ? "rounded-xl border border-[#ECE4D6] bg-[#FCF9F2]/80 px-3.5 py-2.5"
                      : "flex items-start gap-2.5"
                  }
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EA580C]/12 text-[11px] font-bold text-[#C2410C]"
                    >
                      {item.index}
                    </span>
                    <div className="min-w-0 flex-1 font-medium text-[#1C1917]">
                      {renderInlineNodes(item.text, `${key}-h-${idx}`)}
                    </div>
                  </div>
                  {hasChildren && (
                    <ul className="mt-2 space-y-1.5 pl-7 text-[13px] text-[#44403C]">
                      {item.children.map((child, cIdx) => (
                        <li key={`${key}-ol-${idx}-c-${cIdx}`} className="flex items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#A8A29E]"
                          />
                          <span className="min-w-0 flex-1">
                            {renderInlineNodes(child, `${key}-ol-${idx}-c-${cIdx}`)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        );
      })}
    </div>
  );
}
