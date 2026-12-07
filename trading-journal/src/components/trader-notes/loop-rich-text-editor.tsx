"use client";

import { Extension, Node } from "@tiptap/core";
import { Editor } from "novel-lightweight";
import { NodeSelection, Plugin, Selection } from "@tiptap/pm/state";
import { toggleMark } from "@tiptap/pm/commands";
import { DOMParser as ProseMirrorDOMParser, DOMSerializer, Fragment } from "@tiptap/pm/model";
import { type EditorProps } from "@tiptap/pm/view";
import { fixTables, tableNodes } from "prosemirror-tables";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Palette, Trash2 } from "lucide-react";

type EditorComponentType = (props: Record<string, unknown>) => ReactNode;
const NovelEditor = Editor as unknown as EditorComponentType;
const EMPTY_TABLE_HEADER_SENTINEL = "\u200B";
const NUMBERED_TABLE_HEADER_SENTINEL = "\u2060";
const tableSpecs = tableNodes({ tableGroup: "block", cellContent: "block+", cellAttributes: {} });
const ensureTableNumberColumns = (state: import("@tiptap/pm/state").EditorState) => {
  const transaction = state.tr;
  let changed = false;
  state.doc.descendants((table, position) => {
    if (table.type.name !== "table") return;
    const rows: import("@tiptap/pm/model").Node[] = [];
    table.forEach((row) => {
      const firstCell = row.firstChild;
      if (firstCell?.attrs.rowNumber === true) {
        rows.push(row);
        return;
      }
      const numberCell = state.schema.nodes.tableCell?.createAndFill({ rowNumber: true });
      if (!numberCell) {
        rows.push(row);
        return;
      }
      rows.push(row.copy(Fragment.fromArray([numberCell, ...row.content.content])));
      changed = true;
    });
    if (rows.some((row, index) => row !== table.child(index))) {
      const updatedTable = table.copy(Fragment.fromArray(rows));
      const from = transaction.mapping.map(position, 1);
      const to = transaction.mapping.map(position + table.nodeSize, -1);
      transaction.replaceWith(from, to, updatedTable);
    }
    return false;
  });
  return changed && transaction.docChanged ? transaction : null;
};
const TraderTable = Node.create({
  name: "table", group: "block", content: "tableRow+", isolating: true, tableRole: "table",
  extendNodeSchema(extension) { return extension.name === "table" ? { tableRole: "table" } : {}; },
  parseHTML() { return [{ tag: "table" }]; },
  renderHTML({ HTMLAttributes }) { return ["table", HTMLAttributes, ["tbody", 0]]; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const view = editor.view;
      const block = document.createElement("div");
      block.className = "tn-table-block";
      const header = document.createElement("div");
      header.className = "tn-table-block-header";
      header.contentEditable = "false";
      header.setAttribute("role", "toolbar");
      header.setAttribute("aria-label", "Table formatting");
      const title = document.createElement("span");
      title.className = "tn-table-block-label";
      title.textContent = "Table";
      header.append(title);
      const actions = document.createElement("div");
      actions.className = "tn-table-block-actions";
      const makeButton = (label: string, text: string, action: () => void) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "tn-table-format-button";
        button.textContent = text;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); action(); view.focus(); });
        actions.append(button);
      };
      const runAtTableEnd = (axis: "row" | "column") => {
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        const table = view.state.doc.nodeAt(pos);
        if (table?.type.name !== "table" || !table.childCount) return;
        if (axis === "row") {
          const lastRow = table.lastChild;
          const rowType = view.state.schema.nodes.tableRow;
          if (!lastRow || !rowType) return;
          const rows = Array.from({ length: table.childCount }, (_, index) => table.child(index));
          const columnCount = Math.max(...rows.map((row) => row.childCount));
          const cellType = view.state.schema.nodes.tableCell;
          const headerType = view.state.schema.nodes.tableHeader;
          if (!cellType || !headerType) return;
          const completeRows = rows.map((row, rowIndex) => {
            if (row.childCount >= columnCount) return row;
            const isHeader = rowIndex === 0 || row.content.content.some((cell) => cell.type.name === "tableHeader");
            const cells = [...row.content.content];
            while (cells.length < columnCount) {
              const isNumberCell = cells.length === 0;
              const type = isHeader && !isNumberCell ? headerType : cellType;
              const blankCell = type.createAndFill(isNumberCell ? { rowNumber: true } : null);
              if (!blankCell) return row;
              cells.push(blankCell);
            }
            return row.copy(Fragment.fromArray(cells));
          });
          const newRowCells = Array.from({ length: columnCount }, (_, index) =>
            cellType.createAndFill(index === 0 ? { rowNumber: true } : null),
          );
          if (newRowCells.some((cell) => !cell)) return;
          const newRow = rowType.createAndFill(lastRow.attrs, Fragment.fromArray(newRowCells as import("@tiptap/pm/model").Node[]));
          if (!newRow) return;
          const updatedTable = table.copy(Fragment.fromArray([...completeRows, newRow]));
          const transaction = view.state.tr.replaceWith(pos, pos + table.nodeSize, updatedTable);
          let firstCellPosition = pos + 2;
          for (let index = 0; index < completeRows.length; index += 1) firstCellPosition += completeRows[index].nodeSize;
          transaction.setSelection(Selection.near(transaction.doc.resolve(firstCellPosition + 2), 1));
          view.dispatch(transaction);
          view.focus();
          return;
        }

        const transaction = view.state.tr;
        let rowOffset = 0;
        let newHeaderCellPosition: number | null = null;
        table.forEach((row, _offset, rowIndex) => {
          const rowPosition = pos + 1 + rowOffset;
          const insertPosition = transaction.mapping.map(rowPosition + row.nodeSize - 1);
          const cellType = row.lastChild?.type;
          const newCell = cellType?.createAndFill();
          if (newCell) {
            transaction.insert(insertPosition, newCell);
            if (rowIndex === 0) newHeaderCellPosition = insertPosition;
          }
          rowOffset += row.nodeSize;
        });
        if (transaction.docChanged && newHeaderCellPosition !== null) {
          transaction.setSelection(Selection.near(transaction.doc.resolve(newHeaderCellPosition + 2), 1));
          view.dispatch(transaction);
          view.focus();
        }
      };
      makeButton("Bold selected text", "B", () => {
        const mark = view.state.schema.marks.bold;
        if (mark) toggleMark(mark)(view.state, view.dispatch);
      });
      makeButton("Italicize selected text", "I", () => {
        const mark = view.state.schema.marks.italic;
        if (mark) toggleMark(mark)(view.state, view.dispatch);
      });
      const alignCell = (align: "left" | "center" | "right") => {
        const { $from } = view.state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const current = $from.node(depth);
          if (current.type.name === "tableCell" || current.type.name === "tableHeader") {
            const pos = $from.before(depth);
            view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, align }));
            return;
          }
        }
      };
      makeButton("Align cell text left", "≡", () => alignCell("left"));
      makeButton("Center cell text", "☰", () => alignCell("center"));
      makeButton("Align cell text right", "≡", () => alignCell("right"));
      header.append(actions);
      const table = document.createElement("table");
      table.className = "tn-table-content";
      const tbody = document.createElement("tbody");
      table.append(tbody);
      const rowControl = document.createElement("button");
      rowControl.type = "button";
      rowControl.className = "tn-table-edge-control tn-table-row-control";
      rowControl.textContent = "+";
      rowControl.setAttribute("aria-label", "Add row");
      rowControl.title = "Add row";
      rowControl.addEventListener("mousedown", (event) => event.preventDefault());
      rowControl.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); runAtTableEnd("row"); });
      const columnControl = document.createElement("button");
      columnControl.type = "button";
      columnControl.className = "tn-table-edge-control tn-table-column-control";
      columnControl.textContent = "+";
      columnControl.setAttribute("aria-label", "Add column");
      columnControl.title = "Add column";
      columnControl.addEventListener("mousedown", (event) => event.preventDefault());
      columnControl.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); runAtTableEnd("column"); });
      const grid = document.createElement("div");
      grid.className = "tn-table-grid";
      grid.append(table, columnControl);
      block.append(header, grid, rowControl);
      return {
        dom: block,
        contentDOM: tbody,
        update(updatedNode) { return updatedNode.type === node.type; },
        ignoreMutation(mutation) { return mutation.type === "attributes" && mutation.target === block; },
      };
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: { out: string; write: (value: string) => void; renderInline: (node: import("@tiptap/pm/model").Node, fromBlockStart?: boolean) => void; ensureNewLine: () => void; closeBlock: (node: import("@tiptap/pm/model").Node) => void }, node: import("@tiptap/pm/model").Node) {
          node.forEach((row, _offset, rowIndex) => {
            const cells: string[] = [];
            row.forEach((cell) => {
              const blocks: string[] = [];
              cell.forEach((block) => {
                const start = state.out.length;
                state.renderInline(block, false);
                blocks.push(state.out.slice(start));
                state.out = state.out.slice(0, start);
              });
              cells.push(blocks.join("<br>").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>"));
            });
            // markdown-it requires a non-empty first heading cell to recognize
            // a table. Preserve an empty visible header with a stripped sentinel.
            if (rowIndex === 0 && cells.length && row.firstChild?.attrs.rowNumber === true) {
              cells[0] = NUMBERED_TABLE_HEADER_SENTINEL;
            } else if (rowIndex === 0 && cells.length && !cells[0].trim()) {
              cells[0] = EMPTY_TABLE_HEADER_SENTINEL;
            }
            state.write(`| ${cells.join(" | ")} |`);
            state.ensureNewLine();
            if (rowIndex === 0) {
              state.write(`| ${cells.map(() => "---").join(" | ")} |`);
              state.ensureNewLine();
            }
          });
          state.closeBlock(node);
        },
        parse: {
          updateDOM(element: HTMLElement) {
            const removeMarker = (cell: Element, marker: string) => {
              const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              let textNode: Text | null;
              while ((textNode = walker.nextNode() as Text | null)) {
                textNode.textContent = textNode.textContent?.replaceAll(marker, "") ?? "";
              }
            };
            element.querySelectorAll("table").forEach((table) => {
              const firstHeader = table.querySelector("thead tr, tbody tr");
              const firstCell = firstHeader?.firstElementChild;
              if (!firstCell) return;
              const hasNumberColumn = firstCell.textContent?.includes(NUMBERED_TABLE_HEADER_SENTINEL) ?? false;
              if (hasNumberColumn) {
                removeMarker(firstCell, NUMBERED_TABLE_HEADER_SENTINEL);
                const spacerCell = document.createElement("td");
                spacerCell.setAttribute("data-row-number", "true");
                spacerCell.setAttribute("contenteditable", "false");
                spacerCell.innerHTML = firstCell.innerHTML;
                firstCell.replaceWith(spacerCell);
                const rows = Array.from(table.querySelectorAll("tr"));
                rows.slice(1).forEach((row) => {
                  row.firstElementChild?.setAttribute("data-row-number", "true");
                  row.firstElementChild?.setAttribute("contenteditable", "false");
                });
              } else {
                element.querySelectorAll("th").forEach((cell) => removeMarker(cell, EMPTY_TABLE_HEADER_SENTINEL));
              }
            });
          },
        },
      },
    };
  },
  addProseMirrorPlugins() {
    type ResizeState =
      | { kind: "column"; table: HTMLTableElement; tablePos: number; column: number; startX: number; startWidth: number; currentWidth: number }
      | { kind: "row"; row: HTMLTableRowElement; rowPos: number; startY: number; startHeight: number };
    let resize: ResizeState | null = null;
    return [new Plugin({
      appendTransaction(transactions, oldState, newState) {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        return fixTables(newState, oldState) ?? ensureTableNumberColumns(newState);
      },
      props: {
        handleKeyDown(view, event) {
          if (event.key !== "Tab" || event.shiftKey) return false;
          const { $from } = view.state.selection;
          let tableDepth = -1;
          for (let depth = $from.depth; depth > 0; depth -= 1) {
            if ($from.node(depth).type.name === "table") { tableDepth = depth; break; }
          }
          if (tableDepth < 0 || $from.depth < tableDepth + 2) return false;
          const table = $from.node(tableDepth);
          const rowDepth = tableDepth + 1;
          if ($from.index(tableDepth) !== table.childCount - 1 || $from.index(rowDepth) !== $from.node(rowDepth).childCount - 1) return false;
          if (!addRowAfter(view.state, view.dispatch)) return false;
          event.preventDefault();
          return true;
        },
        handleDOMEvents: {
          pointerdown(view, event) {
            if (event.button !== 0 || (event.target as HTMLElement | null)?.closest(".tn-table-row-insert")) return false;
            const target = event.target as HTMLElement | null;
            const cell = target?.closest("td, th") as HTMLTableCellElement | null;
            const table = cell?.closest("table") as HTMLTableElement | null;
            const row = target?.closest("tr") as HTMLTableRowElement | null;
            const isLastColumn = cell && table && cell.cellIndex === (table.rows[0]?.cells.length ?? 0) - 1;
            if (cell && table && !isLastColumn && cell.getBoundingClientRect().right - event.clientX >= 0 && cell.getBoundingClientRect().right - event.clientX <= 4) {
              const startWidth = cell.getBoundingClientRect().width;
              resize = { kind: "column", table, tablePos: view.posAtDOM(table, 0), column: cell.cellIndex, startX: event.clientX, startWidth, currentWidth: startWidth };
              event.preventDefault();
              return true;
            }
            if (row && row.getBoundingClientRect().bottom - event.clientY <= 5) {
              resize = { kind: "row", row, rowPos: view.posAtDOM(row, 0), startY: event.clientY, startHeight: row.getBoundingClientRect().height };
              event.preventDefault();
              return true;
            }
            return false;
          },
        },
      },
      view(view) {
        queueMicrotask(() => {
          if (view.isDestroyed) return;
          const repair = fixTables(view.state);
          if (repair) view.dispatch(repair);
          const numbered = ensureTableNumberColumns(view.state);
          if (numbered) view.dispatch(numbered);
        });
        const onPointerMove = (event: PointerEvent) => {
          if (!resize) {
            view.dom.querySelectorAll(".tn-column-resize-active, .tn-row-resize-active, .tn-row-insert-active").forEach((element) => {
              element.classList.remove("tn-column-resize-active", "tn-row-resize-active", "tn-row-insert-active");
            });
            const target = event.target as HTMLElement | null;
            const cell = target?.closest("td, th") as HTMLTableCellElement | null;
            const row = target?.closest("tr") as HTMLTableRowElement | null;
            if (cell && view.dom.contains(cell) && Math.abs(cell.getBoundingClientRect().right - event.clientX) <= 5) cell.classList.add("tn-column-resize-active");
            if (row && view.dom.contains(row) && Math.abs(row.getBoundingClientRect().bottom - event.clientY) <= 5) row.classList.add("tn-row-resize-active");
            const table = row?.closest("table");
            if (table && row && event.clientX >= table.getBoundingClientRect().left && event.clientX <= table.getBoundingClientRect().left + 32 && Math.abs(row.getBoundingClientRect().top - event.clientY) <= 5 && row.cells.item(0)?.tagName !== "TH") {
              row.classList.add("tn-row-insert-active");
            }
            return;
          }
          if (resize.kind === "row") {
            resize.row.style.height = `${Math.max(34, resize.startHeight + event.clientY - resize.startY)}px`;
            return;
          }
          const currentResize = resize;
          const width = Math.max(72, currentResize.startWidth + event.clientX - currentResize.startX);
          currentResize.currentWidth = width;
          Array.from(currentResize.table.rows).forEach((row) => {
            const cell = row.cells.item(currentResize.column);
            if (cell) cell.style.width = `${width}px`;
          });
        };
        const onPointerUp = () => {
          if (!resize) return;
          const currentResize = resize;
          resize = null;
          if (currentResize.kind === "row") {
            const height = Math.max(34, Math.round(currentResize.row.getBoundingClientRect().height));
            const rowNode = view.state.doc.nodeAt(currentResize.rowPos);
            if (rowNode?.type.name === "tableRow") view.dispatch(view.state.tr.setNodeMarkup(currentResize.rowPos, undefined, { ...rowNode.attrs, height: `${height}px` }));
            return;
          }
          const width = Math.max(72, Math.round(currentResize.currentWidth));
          const tableNode = view.state.doc.nodeAt(currentResize.tablePos);
          if (!tableNode?.type || tableNode.type.name !== "table") return;
          const transaction = view.state.tr;
          let rowOffset = 0;
          tableNode.forEach((row) => {
            let cellOffset = 0;
            let cellIndex = 0;
            row.forEach((cell) => {
              if (cellIndex === currentResize.column) {
                const cellPosition = currentResize.tablePos + 1 + rowOffset + 1 + cellOffset;
                transaction.setNodeMarkup(cellPosition, undefined, { ...cell.attrs, colwidth: [width] });
              }
              cellIndex += 1;
              cellOffset += cell.nodeSize;
            });
            rowOffset += row.nodeSize;
          });
          if (transaction.docChanged) view.dispatch(transaction);
        };
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        return { destroy: () => { document.removeEventListener("pointermove", onPointerMove); document.removeEventListener("pointerup", onPointerUp); } };
      },
    })];
  },
});
const TraderTableRow = Node.create({ name: "tableRow", content: "(tableCell|tableHeader)+", tableRole: "row", extendNodeSchema(extension) { return extension.name === "tableRow" ? { tableRole: "row" } : {}; }, addAttributes() { return { height: { default: null, parseHTML: (element: HTMLElement) => element.style.height || null, renderHTML: (attrs: { height?: string | null }) => attrs.height ? { style: `height:${attrs.height}` } : {} } }; }, parseHTML() { return [{ tag: "tr" }]; }, renderHTML({ HTMLAttributes }) { return ["tr", HTMLAttributes, 0]; } });
const cellSpec = tableSpecs.table_cell;
const headerSpec = tableSpecs.table_header;
const cellAttributesWithWidth = (attributes: Record<string, unknown>) => ({
  ...attributes,
  colwidth: {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute("data-colwidth");
      return value ? value.split(",").map(Number) : null;
    },
    renderHTML: ({ colwidth }: { colwidth?: number[] | null }) => colwidth?.[0] ? { style: `width:${colwidth[0]}px`, "data-colwidth": colwidth.join(",") } : {},
  },
  align: {
    default: "left",
    parseHTML: (element: HTMLElement) => element.style.textAlign || "left",
    renderHTML: ({ align }: { align?: string }) => align && align !== "left" ? { style: `text-align:${align}` } : {},
  },
  rowNumber: {
    default: false,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-row-number") === "true",
    renderHTML: ({ rowNumber }: { rowNumber?: boolean }) => rowNumber ? { "data-row-number": "true", contenteditable: "false" } : {},
  },
});
const TraderTableCell = Node.create({ name: "tableCell", content: "paragraph+", isolating: true, tableRole: "cell", extendNodeSchema(extension) { return extension.name === "tableCell" ? { tableRole: "cell" } : {}; }, addAttributes() { return cellAttributesWithWidth(cellSpec.attrs ?? {}); }, parseHTML() { return [{ tag: "td" }]; }, renderHTML({ HTMLAttributes }) { return ["td", HTMLAttributes, 0]; } });
const TraderTableHeader = Node.create({ name: "tableHeader", content: "paragraph+", isolating: true, tableRole: "header_cell", extendNodeSchema(extension) { return extension.name === "tableHeader" ? { tableRole: "header_cell" } : {}; }, addAttributes() { return cellAttributesWithWidth(headerSpec.attrs ?? {}); }, parseHTML() { return [{ tag: "th" }]; }, renderHTML({ HTMLAttributes }) { return ["th", HTMLAttributes, 0]; } });
const BlockAppearance = Extension.create({
  name: "traderNotesBlockAppearance",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock"],
      attributes: {
        appearance: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const textColor = element.dataset.tnTextColor || element.style.color || null;
            const backgroundColor = element.dataset.tnBackgroundColor || element.style.backgroundColor || null;
            return textColor || backgroundColor ? { textColor, backgroundColor } : null;
          },
          renderHTML: (attributes: { appearance?: { textColor?: string | null; backgroundColor?: string | null } | null }) => {
            const appearance = attributes.appearance;
            if (!appearance) return {};
            const styles = [appearance.textColor ? `color:${appearance.textColor}` : "", appearance.backgroundColor ? `background-color:${appearance.backgroundColor}` : ""].filter(Boolean);
            return {
              ...(appearance.textColor ? { "data-tn-text-color": appearance.textColor } : {}),
              ...(appearance.backgroundColor ? { "data-tn-background-color": appearance.backgroundColor } : {}),
              ...(styles.length ? { style: styles.join(";") } : {}),
            };
          },
        },
      },
    }];
  },
});
const ImageAlignment = Extension.create({
  name: "traderImageAlignment",
  addGlobalAttributes() {
    return [{ types: ["image"], attributes: { align: { default: "left", parseHTML: (element: HTMLElement) => element.getAttribute("data-align") || "left", renderHTML: (attributes: { align?: string }) => ({ "data-align": attributes.align || "left" }) } } }];
  },
});
const looksLikeStoredHtml = (value: string) => /<(?:table|p|h[1-6]|ul|ol|blockquote|div|img|hr)\b/i.test(value);
const inlineMarkdown = (node: import("@tiptap/pm/model").Node): string => {
  if (node.isText) {
    let value = node.text ?? "";
    for (const mark of node.marks) {
      if (mark.type.name === "bold" || mark.type.name === "strong") value = `**${value}**`;
      else if (mark.type.name === "italic" || mark.type.name === "em") value = `*${value}*`;
      else if (mark.type.name === "strike") value = `~~${value}~~`;
      else if (mark.type.name === "code") value = `\`${value}\``;
      else if (mark.type.name === "link" && typeof mark.attrs.href === "string") value = `[${value}](${mark.attrs.href})`;
    }
    return value;
  }
  if (node.type.name === "hardBreak") return "  \n";
  if (node.type.name === "image") return `![${String(node.attrs.alt || "Image")}](${String(node.attrs.src || "")})`;
  let value = "";
  node.forEach((child) => { value += inlineMarkdown(child); });
  return value;
};
const TrailingParagraphExtension = Extension.create({
  name: "trailingEditableParagraph",
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction: (transactions, _oldState, newState) => {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        const countImages = (doc: typeof newState.doc) => {
          let count = 0;
          doc.descendants((node) => { if (node.type.name === "image") count += 1; });
          return count;
        };
        let transaction = newState.tr;
        const imageAdded = countImages(newState.doc) > countImages(_oldState.doc);
        if (imageAdded) {
          let previousPosition = 0;
          for (let index = 0; index < newState.doc.childCount; index += 1) {
            const node = newState.doc.child(index);
            const previous = index > 0 ? newState.doc.child(index - 1) : null;
            if (node.type.name === "image" && previous?.type.name === "paragraph" && previous.content.size === 0) {
              const emptyParagraphStart = previousPosition - previous.nodeSize;
              transaction.delete(emptyParagraphStart, emptyParagraphStart + previous.nodeSize);
              break;
            }
            previousPosition += node.nodeSize;
          }
        }
        const paragraph = newState.schema.nodes.paragraph;
        const last = transaction.doc.lastChild;
        if (paragraph && (last?.type.name !== "paragraph" || (last.content.size > 0 && !imageAdded))) {
          transaction.insert(transaction.doc.content.size, paragraph.create());
        }
        if (imageAdded && transaction.doc.lastChild?.type.name === "paragraph" && !transaction.doc.lastChild.textContent) {
          transaction = transaction.setSelection(Selection.near(transaction.doc.resolve(transaction.doc.content.size - 1), 1));
        }
        return transaction.docChanged ? transaction : null;
      },
    })];
  },
});

type NovelEditorInstance = {
  storage: { markdown: { getMarkdown: () => string } };
  commands: { setContent: (content: string) => void; insertContent: (content: unknown) => boolean; updateAttributes: (type: string, attrs: Record<string, unknown>) => boolean };
  state: { selection: { $from: { depth: number; node: (depth: number) => { type: { name: string }; childCount: number }; before: (depth: number) => number } }; tr: unknown };
  view: { state: import("@tiptap/pm/state").EditorState; dispatch: (transaction: import("@tiptap/pm/state").Transaction) => void; focus: () => void };
  getHTML: () => string;
};

export function LoopRichTextEditor({
  content,
  onChange,
  onImageUpload,
  pages = [],
  serializeAsHtml = false,
  className = "",
}: {
  content: string;
  onChange: (markdown: string) => void;
  onImageUpload: (file: File) => Promise<string>;
  pages?: Array<{ id: string; title: string }>;
  serializeAsHtml?: boolean;
  className?: string;
}) {
  const editorRef = useRef<NovelEditorInstance | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const blockMenuRef = useRef<HTMLDivElement>(null);
  const [blockMenu, setBlockMenu] = useState<{ left: number; top: number; anchorTop: number } | null>(null);
  const [menuPageOpen, setMenuPageOpen] = useState(false);
  const [menuTurnOpen, setMenuTurnOpen] = useState(false);
  const [menuColorOpen, setMenuColorOpen] = useState(false);
  const [menuNodePos, setMenuNodePos] = useState<number | null>(null);
  const [supportsTextActions, setSupportsTextActions] = useState(false);
  const [initialLegacyHtml] = useState(() => looksLikeStoredHtml(content) ? content : null);
  const [legacyHtmlHydrated, setLegacyHtmlHydrated] = useState(!initialLegacyHtml);
  const legacyHtmlExtension = useMemo(() => Extension.create({
    name: "traderNotesLegacyHtmlHydration",
    addProseMirrorPlugins() {
      if (!initialLegacyHtml) return [];
      return [new Plugin({
        view(view) {
          const html = initialLegacyHtml;
          queueMicrotask(() => {
            if (view.isDestroyed) return;
            const template = document.createElement("template");
            template.innerHTML = html;
            const parsed = ProseMirrorDOMParser.fromSchema(view.state.schema).parse(template.content);
            view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, parsed.content));
            setLegacyHtmlHydrated(true);
          });
          return {};
        },
      })];
    },
  }), [initialLegacyHtml, setLegacyHtmlHydrated]);
  const editorProps: EditorProps = {
    handleDrop(view, event, _slice, moved) {
      if (moved) return false;
      const file = Array.from(event.dataTransfer?.files ?? []).find((item) => item.type.startsWith("image/"));
      if (!file) return false;
      event.preventDefault();
      const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
      const position = coordinates?.pos ?? view.state.selection.from;
      void onImageUpload(file).then((src) => {
        if (view.isDestroyed) return;
        const safePosition = Math.max(0, Math.min(position, view.state.doc.content.size));
        const image = view.state.schema.nodes.image.create({ src });
        view.dispatch(view.state.tr.replaceRangeWith(safePosition, safePosition, image));
      }).catch((error: unknown) => console.error("Trader Notes image upload failed", error));
      return true;
    },
    handlePaste(view, event) {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith("image/"));
      if (!file) return false;
      event.preventDefault();
      const position = view.state.selection.from;
      void onImageUpload(file).then((src) => {
        if (view.isDestroyed) return;
        const safePosition = Math.max(0, Math.min(position, view.state.doc.content.size));
        const image = view.state.schema.nodes.image.create({ src });
        view.dispatch(view.state.tr.replaceRangeWith(safePosition, safePosition, image));
      }).catch((error: unknown) => console.error("Trader Notes image upload failed", error));
      return true;
    },
  };

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest("[data-drag-handle]")) return;
      const rect = target.getBoundingClientRect();
      requestAnimationFrame(() => {
        const editor = editorRef.current;
        if (!editor) return;
        const { state } = editor.view;
        // novel-lightweight positions the handle to the left of its block and
        // resolves clicks by probing 50px plus the 24px handle width to the right.
        // Its own handler rejects nodePos === 0, so resolve and select the block
        // here while treating zero as a valid document position.
        const hit = editor.view.posAtCoords({ left: event.clientX + 74, top: event.clientY });
        const pos = hit?.inside;
        if (typeof pos !== "number" || pos < 0) return;
        const selectedNode = state.doc.nodeAt(pos);
        if (!selectedNode || !NodeSelection.isSelectable(selectedNode)) return;
        editor.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
        setMenuNodePos(pos);
        setSupportsTextActions(Boolean(selectedNode.isTextblock || selectedNode.type.name === "bulletList" || selectedNode.type.name === "orderedList"));
        setBlockMenu({ left: Math.max(8, rect.left), top: rect.bottom + 6, anchorTop: rect.top });
        setMenuPageOpen(false); setMenuTurnOpen(false); setMenuColorOpen(false);
      });
    };
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  useLayoutEffect(() => {
    const menu = blockMenuRef.current;
    if (!menu || !blockMenu) return;
    const margin = 8;
    const rect = menu.getBoundingClientRect();
    let top = blockMenu.top;
    if (rect.bottom > window.innerHeight - margin) {
      const above = blockMenu.anchorTop - rect.height - 6;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - rect.height - margin);
    }
    const left = Math.min(Math.max(margin, blockMenu.left), window.innerWidth - rect.width - margin);
    if (Math.abs(left - blockMenu.left) > 1 || Math.abs(top - blockMenu.top) > 1) setBlockMenu({ ...blockMenu, left, top });
  }, [blockMenu, menuTurnOpen, menuPageOpen, menuColorOpen]);

  const runBlockAction = (action: "delete" | "duplicate" | "turn-text" | "turn-heading" | "turn-bullet" | "turn-numbered" | "color-text" | "color-bg", value?: string) => {
    const editor = editorRef.current;
    if (!editor || menuNodePos === null) return;
    const { state, dispatch } = editor.view;
    const node = state.doc.nodeAt(menuNodePos);
    if (!node) return;
    let tr = state.tr;
    if (action === "delete") tr = tr.delete(menuNodePos, menuNodePos + node.nodeSize);
    if (action === "duplicate") tr = tr.insert(menuNodePos + node.nodeSize, node.copy(node.content));
    if (action.startsWith("turn-")) {
      const typeName = action === "turn-text" ? "paragraph" : action === "turn-heading" ? "heading" : action === "turn-bullet" ? "bulletList" : "orderedList";
      const type = state.schema.nodes[typeName];
      const inlineContent = node.isTextblock ? node.content : node.textContent ? state.schema.text(node.textContent) : null;
      if (type) {
        let replacement;
        if (typeName === "bulletList" || typeName === "orderedList") {
          const item = state.schema.nodes.listItem?.create(null, state.schema.nodes.paragraph?.create(null, inlineContent));
          replacement = item ? type.create(null, item) : null;
        } else replacement = type.create(typeName === "heading" ? { level: 2 } : null, inlineContent);
        if (replacement) tr = tr.replaceWith(menuNodePos, menuNodePos + node.nodeSize, replacement);
      }
    }
    if (action === "color-text" || action === "color-bg") {
      const appearance = (node.attrs.appearance ?? {}) as { textColor?: string | null; backgroundColor?: string | null };
      const updatedAppearance = { ...appearance, [action === "color-text" ? "textColor" : "backgroundColor"]: value || null };
      if (!updatedAppearance.textColor && !updatedAppearance.backgroundColor) updatedAppearance.textColor = null;
      tr = tr.setNodeMarkup(menuNodePos, undefined, { ...node.attrs, appearance: updatedAppearance.textColor || updatedAppearance.backgroundColor ? updatedAppearance : null });
    }
    if (tr.docChanged) dispatch(tr);
    setBlockMenu(null);
  };

  const moveBlockToPage = async (pageId: string) => {
    const editor = editorRef.current;
    if (!editor || menuNodePos === null) return;
    const state = editor.view.state;
    const node = state.doc.nodeAt(menuNodePos);
    if (!node) return;
    const destination = pages.find((page) => page.id === pageId);
    if (!destination) return;
    try {
      const response = await fetch(`/api/notes/documents/${pageId}`);
      const result = await response.json();
      if (!response.ok || typeof result.document?.content !== "string") throw new Error("Could not load destination page.");
      const htmlBlock = DOMSerializer.fromSchema(state.schema).serializeNode(node) as HTMLElement;
      const inlineText = inlineMarkdown(node);
      const markdownBlock = node.type.name === "heading"
        ? `${"#".repeat(Math.max(1, Math.min(6, Number(node.attrs.level) || 2)))} ${inlineText}`
        : node.type.name === "bulletList"
          ? Array.from({ length: node.childCount }, (_, index) => `- ${inlineMarkdown(node.child(index))}`).join("\n")
          : node.type.name === "orderedList"
            ? Array.from({ length: node.childCount }, (_, index) => `${index + 1}. ${inlineMarkdown(node.child(index))}`).join("\n")
            : node.type.name === "image"
              ? `![${String(node.attrs.alt || "Image")}](${String(node.attrs.src || "")})`
              : node.type.name === "horizontalRule" ? "---" : inlineText;
      const separator = result.document.content ? (looksLikeStoredHtml(result.document.content) ? "" : "\n\n") : "";
      const movedBlock = looksLikeStoredHtml(result.document.content) ? htmlBlock.outerHTML : markdownBlock;
      const saved = await fetch(`/api/notes/documents/${pageId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: `${result.document.content}${separator}${movedBlock}` }) });
      if (!saved.ok) throw new Error("Could not move block to that page.");
      editor.view.dispatch(state.tr.delete(menuNodePos, menuNodePos + node.nodeSize));
      setBlockMenu(null);
    } catch (error) { window.alert(error instanceof Error ? error.message : "Could not move block."); }
  };
  useLayoutEffect(() => {
    // novel-lightweight appends its Tailwind preflight to <head> at module
    // load. Scope that reset to the editor: otherwise its unlayered rules
    // flatten headings, dialogs and buttons across the app after navigation.
    const libraryStyles = Array.from(document.head.querySelectorAll("style"))
      .filter((style) => {
        const css = style.textContent ?? "";
        return css.includes("--novel-black") || css.includes(".novel-prose-lg") || css.includes(".ProseMirror {");
      })
      .filter((style) => style.dataset.traderNotesNovelStyles !== "true");

    for (const style of libraryStyles) {
      style.dataset.traderNotesNovelStyles = "true";
      const css = style.textContent ?? "";
      const resetEnd = css.indexOf(".novel-prose-lg {");
      if (resetEnd < 0) continue;

      const scopeSelector = (selector: string) => {
        const value = selector.trim();
        if (value === "*") return ".tn-novel-editor, .tn-novel-editor *";
        if (value === "::before" || value === "::after") {
          return `.tn-novel-editor${value}, .tn-novel-editor *${value}`;
        }
        if (value === "html" || value === "body") return ".tn-novel-editor";
        return `.tn-novel-editor ${value}`;
      };
      const reset = css.slice(0, resetEnd).replace(/([^{}]+)\{/g, (rule, selectors: string) => {
        const scoped = selectors.split(",").map(scopeSelector).join(", ");
        return `${scoped} {`;
      });
      style.textContent = reset + css.slice(resetEnd);
    }
    for (const style of libraryStyles.reverse()) {
      document.head.insertBefore(style, document.head.firstChild);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const editor = editorRef.current;
      const editorContent = serializeAsHtml ? editor?.getHTML() : editor?.storage.markdown.getMarkdown();
      if (editor && !legacyHtmlHydrated && editorContent !== content) {
        editor.commands.setContent(content);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [content, legacyHtmlHydrated, serializeAsHtml]);

  return (
    <div ref={containerRef} className={`loop-rich-text-editor ${className}`}>
      <NovelEditor
        className="tn-novel-editor w-full"
        defaultValue={initialLegacyHtml ? "" : content}
        extensions={[TrailingParagraphExtension, TraderTable, TraderTableRow, TraderTableCell, TraderTableHeader, BlockAppearance, ImageAlignment, legacyHtmlExtension]}
        editorProps={editorProps}
        disableLocalStorage
        handleImageUpload={onImageUpload}
        debounceDuration={250}
        onUpdate={(editor: unknown) => {
          if (editor) editorRef.current = editor as unknown as NovelEditorInstance;
        }}
        onDebouncedUpdate={(editor: unknown) => {
          if (!editor) return;
          const instance = editor as unknown as NovelEditorInstance;
          editorRef.current = instance;
          try {
            onChange(serializeAsHtml ? instance.getHTML() : instance.storage.markdown.getMarkdown());
          } catch (error) {
            console.error("Trader Notes Markdown serialization failed; changes were not saved.", error);
          }
        }}
      />
      {blockMenu && <>
        <button type="button" aria-label="Close block menu" className="tn-block-menu-dismiss" onClick={() => setBlockMenu(null)} />
        <div ref={blockMenuRef} role="menu" aria-label="Block actions" className="tn-block-menu" style={{ left: blockMenu.left, top: blockMenu.top }}>
          <button type="button" role="menuitem" onClick={() => runBlockAction("duplicate")}><Copy size={14}/>Duplicate</button>
          <button type="button" role="menuitem" onClick={() => runBlockAction("delete")} className="tn-block-menu-danger"><Trash2 size={14}/>Delete</button>
          <div className="tn-block-menu-separator" />
          {supportsTextActions && <><button type="button" role="menuitem" onClick={() => { setMenuTurnOpen(!menuTurnOpen); setMenuColorOpen(false); setMenuPageOpen(false); }}>Turn into <span>›</span></button>
          {menuTurnOpen && <div className="tn-block-submenu">{[["turn-text", "Text"], ["turn-heading", "Heading 2"], ["turn-bullet", "Bulleted list"], ["turn-numbered", "Numbered list"]].map(([action, label]) => <button key={action} type="button" onClick={() => runBlockAction(action as "turn-text" | "turn-heading" | "turn-bullet" | "turn-numbered")}>{label}</button>)}</div>}</>}
          <button type="button" role="menuitem" onClick={() => { setMenuPageOpen(!menuPageOpen); setMenuTurnOpen(false); setMenuColorOpen(false); }}>Move to <span>›</span></button>
          {menuPageOpen && <div className="tn-block-submenu">{pages.length ? pages.map((page) => <button key={page.id} type="button" onClick={() => void moveBlockToPage(page.id)}>{page.title}</button>) : <span className="tn-block-menu-empty">No other pages</span>}</div>}
          {supportsTextActions && <><button type="button" role="menuitem" onClick={() => { setMenuColorOpen(!menuColorOpen); setMenuTurnOpen(false); setMenuPageOpen(false); }}><Palette size={14}/>Color <span>›</span></button>
          {menuColorOpen && <div className="tn-block-color-panel"><strong>Text</strong><div>{[["Default", ""], ["Red", "#e03e3e"], ["Orange", "#d9730d"], ["Yellow", "#dfab01"], ["Green", "#448361"], ["Blue", "#337ea9"], ["Purple", "#9065b0"], ["Pink", "#c14c8a"]].map(([label, color]) => <button key={`text-${label}`} type="button" title={`${label} text`} onClick={() => runBlockAction("color-text", color)}><span style={{ color: color || "var(--foreground)" }}>A</span></button>)}</div><strong>Background</strong><div>{[["Default", ""], ["Red", "#fbe4e4"], ["Orange", "#faebdd"], ["Yellow", "#fbf3db"], ["Green", "#ddedea"], ["Blue", "#ddecf5"], ["Purple", "#eae4f2"], ["Pink", "#f4dfeb"]].map(([label, color]) => <button key={`bg-${label}`} type="button" title={`${label} background`} onClick={() => runBlockAction("color-bg", color)}><span style={{ background: color || "transparent" }}>A</span></button>)}</div></div>}
          {menuColorOpen && <div className="tn-block-color-panel"><strong>Text</strong><div>{[["Default", ""], ["Red", "#e03e3e"], ["Orange", "#d9730d"], ["Yellow", "#dfab01"], ["Green", "#448361"], ["Blue", "#337ea9"], ["Purple", "#9065b0"], ["Pink", "#c14c8a"]].map(([label, color]) => <button key={`text-${label}`} type="button" title={`${label} text`} onClick={() => runBlockAction("color-text", color)}><span style={{ color: color || "var(--foreground)" }}>A</span></button>)}</div><strong>Background</strong><div>{[["Default", ""], ["Red", "#fbe4e4"], ["Orange", "#faebdd"], ["Yellow", "#fbf3db"], ["Green", "#ddedea"], ["Blue", "#ddecf5"], ["Purple", "#eae4f2"], ["Pink", "#f4dfeb"]].map(([label, color]) => <button key={`bg-${label}`} type="button" title={`${label} background`} onClick={() => runBlockAction("color-bg", color)}><span style={{ background: color || "transparent" }}>A</span></button>)}</div></div>}</>}
        </div>
      </>}
    </div>
  );
}
