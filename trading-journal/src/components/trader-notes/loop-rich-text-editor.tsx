"use client";

import { Extension, Node } from "@tiptap/core";
import { Editor } from "novel-lightweight";
import { NodeSelection, Plugin, Selection } from "@tiptap/pm/state";
import { toggleMark } from "@tiptap/pm/commands";
import { DOMParser as ProseMirrorDOMParser, DOMSerializer, Fragment } from "@tiptap/pm/model";
import { type EditorProps } from "@tiptap/pm/view";
import { addRowAfter, fixTables, tableNodes } from "prosemirror-tables";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Palette, Trash2 } from "lucide-react";

type EditorComponentType = (props: Record<string, unknown>) => ReactNode;
const NovelEditor = Editor as unknown as EditorComponentType;
const EMPTY_TABLE_HEADER_SENTINEL = "\u200B";
const NUMBERED_TABLE_HEADER_SENTINEL = "\u2060";
const COLUMN_TYPE_MARKER = "\u2063tn-col:";
type TableColumnType = "text" | "number" | "date" | "labels";
type TableLabelOption = { id: string; label: string; color: string };
const DEFAULT_TABLE_LABELS: TableLabelOption[] = [
  { id: "todo", label: "To do", color: "#e7a23b" },
  { id: "progress", label: "In progress", color: "#4d8bd6" },
  { id: "done", label: "Done", color: "#4d9a70" },
];
const tableSpecs = tableNodes({ tableGroup: "block", cellContent: "block+", cellAttributes: {} });
const getTableColumnTypeAt = (state: import("@tiptap/pm/state").EditorState, position: number): TableColumnType => {
  const $position = state.doc.resolve(position);
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.name !== "table") continue;
    const rowIndex = $position.index(depth);
    const columnIndex = $position.index(depth + 1);
    if (rowIndex === 0) return "text";
    const header = $position.node(depth).firstChild?.child(columnIndex);
    return (header?.attrs.columnType as TableColumnType | undefined) ?? "text";
  }
  return "text";
};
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
      const insertRowAt = (requestedIndex: number) => {
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        const currentTable = view.state.doc.nodeAt(pos);
        const rowType = view.state.schema.nodes.tableRow;
        const cellType = view.state.schema.nodes.tableCell;
        const headerType = view.state.schema.nodes.tableHeader;
        if (currentTable?.type.name !== "table" || !currentTable.childCount || !rowType || !cellType || !headerType) return;
        const rows = Array.from({ length: currentTable.childCount }, (_, index) => currentTable.child(index));
        const columnCount = Math.max(...rows.map((row) => row.childCount));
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
        if (completeRows.some((row) => row.childCount !== columnCount)) return;
        const insertionIndex = Math.max(0, Math.min(requestedIndex, completeRows.length));
        const templateRow = completeRows[Math.max(0, insertionIndex - 1)] ?? completeRows[0];
        if (!templateRow) return;
        const templateCells = templateRow.content.content;
        const newRowCells = Array.from({ length: columnCount }, (_, index) => {
          const templateCell = templateCells[index];
          return cellType.createAndFill({ ...(templateCell?.attrs ?? {}), rowNumber: index === 0, selectedLabels: [] });
        });
        if (newRowCells.some((cell) => !cell)) return;
        const newRow = rowType.createAndFill(templateRow.attrs, Fragment.fromArray(newRowCells as import("@tiptap/pm/model").Node[]));
        if (!newRow) return;
        const updatedRows = [...completeRows];
        updatedRows.splice(insertionIndex, 0, newRow);
        const updatedTable = currentTable.copy(Fragment.fromArray(updatedRows));
        const transaction = view.state.tr.replaceWith(pos, pos + currentTable.nodeSize, updatedTable);
        let firstCellPosition = pos + 2;
        for (let index = 0; index < insertionIndex; index += 1) firstCellPosition += completeRows[index].nodeSize;
        transaction.setSelection(Selection.near(transaction.doc.resolve(firstCellPosition + 2), 1));
        view.dispatch(transaction);
        view.focus();
      };
      const insertColumnAt = (requestedIndex: number) => {
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        const currentTable = view.state.doc.nodeAt(pos);
        if (currentTable?.type.name !== "table" || !currentTable.childCount) return;
        const rows: import("@tiptap/pm/model").Node[] = [];
        let headerCellPosition: number | null = null;
        for (let rowIndex = 0; rowIndex < currentTable.childCount; rowIndex += 1) {
          const row = currentTable.child(rowIndex);
          const cells = [...row.content.content];
          const insertionIndex = Math.max(1, Math.min(requestedIndex, cells.length));
          const templateCell = cells[Math.max(0, insertionIndex - 1)] ?? cells[cells.length - 1];
          if (!templateCell) return;
          const isHeader = rowIndex === 0 || cells.some((cell) => cell.type.name === "tableHeader");
          const cellType = isHeader ? view.state.schema.nodes.tableHeader : view.state.schema.nodes.tableCell;
          if (!cellType) return;
          const newCell = cellType.createAndFill({ ...templateCell.attrs, colwidth: null, rowNumber: false, columnType: "text", columnLabels: [], selectedLabels: [] });
          if (!newCell) return;
          cells.splice(insertionIndex, 0, newCell);
          const updatedRow = row.copy(Fragment.fromArray(cells));
          if (rowIndex === 0) {
            let newHeaderCellOffset = 0;
            for (let index = 0; index < insertionIndex; index += 1) newHeaderCellOffset += row.child(index).nodeSize;
            headerCellPosition = pos + 2 + newHeaderCellOffset;
          }
          rows.push(updatedRow);
        }
        if (rows.length !== currentTable.childCount || headerCellPosition === null) return;
        const updatedTable = currentTable.copy(Fragment.fromArray(rows));
        const transaction = view.state.tr.replaceWith(pos, pos + currentTable.nodeSize, updatedTable);
        transaction.setSelection(Selection.near(transaction.doc.resolve(headerCellPosition + 2), 1));
        view.dispatch(transaction);
        view.focus();
      };
      const runAtTableEnd = (axis: "row" | "column") => {
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        const table = view.state.doc.nodeAt(pos);
        if (table?.type.name !== "table" || !table.childCount) return;
        if (axis === "row") {
          insertRowAt(table.childCount);
          return;
        }
        insertColumnAt((table.firstChild?.childCount ?? 0));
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
      const syncCellMetadata = (updatedTable: import("@tiptap/pm/model").Node) => {
        updatedTable.forEach((row, _offset, rowIndex) => {
          const domRow = tbody.rows.item(rowIndex);
          row.forEach((cell, _cellOffset, cellIndex) => {
            const domCell = domRow?.cells.item(cellIndex);
            if (!domCell) return;
            const header = updatedTable.firstChild?.child(cellIndex);
            const columnType = (header?.attrs.columnType as TableColumnType | undefined) ?? "text";
            domCell.dataset.columnType = columnType;
            if (columnType === "number") domCell.setAttribute("inputmode", "decimal");
            else domCell.removeAttribute("inputmode");
            const tagList = domCell.querySelector(".tn-label-cell-tags");
            if (!tagList) return;
            const selected = (cell.attrs.selectedLabels as string[] | undefined) ?? [];
            const labels = (header?.attrs.columnLabels as TableLabelOption[] | undefined) ?? [];
            domCell.dataset.hasSelectedLabels = String(columnType === "labels" && selected.length > 0);
            tagList.replaceChildren();
            if (columnType !== "labels") return;
            selected.forEach((id) => {
              const label = labels.find((option) => option.id === id);
              if (!label) return;
              const tag = document.createElement("span");
              tag.className = "tn-label-cell-tag";
              tag.textContent = label.label;
              tag.style.setProperty("--tn-label-color", label.color);
              tagList.append(tag);
            });
          });
        });
      };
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
      const addPlusIcon = (button: HTMLButtonElement) => {
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 16 16");
        icon.setAttribute("width", "12");
        icon.setAttribute("height", "12");
        icon.setAttribute("aria-hidden", "true");
        icon.classList.add("tn-table-insert-icon");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M8 3v10M3 8h10");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "currentColor");
        path.setAttribute("stroke-width", "1.8");
        path.setAttribute("stroke-linecap", "round");
        icon.append(path);
        button.replaceChildren(icon);
      };
      const grid = document.createElement("div");
      grid.className = "tn-table-grid";
      const columnResizeGuide = document.createElement("div");
      columnResizeGuide.className = "tn-table-column-resize-guide";
      columnResizeGuide.hidden = true;
      const rowInsertControl = document.createElement("button");
      rowInsertControl.type = "button";
      rowInsertControl.className = "tn-table-row-insert";
      addPlusIcon(rowInsertControl);
      rowInsertControl.setAttribute("aria-label", "Insert row here");
      rowInsertControl.title = "Insert row here";
      rowInsertControl.hidden = true;
      let insertionIndex: number | null = null;
      rowInsertControl.addEventListener("mousedown", (event) => event.preventDefault());
      rowInsertControl.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (insertionIndex !== null) insertRowAt(insertionIndex);
      });
      const rowInsertGuide = document.createElement("div");
      rowInsertGuide.className = "tn-table-row-insert-guide";
      rowInsertGuide.hidden = true;
      const updateRowInsertControl = (event: PointerEvent) => {
        if ((event.target as HTMLElement | null)?.closest(".tn-table-row-insert")) return;
        const firstCell = (event.target as HTMLElement | null)?.closest("td[data-row-number='true']") as HTMLTableCellElement | null;
        const currentTable = firstCell?.closest("table") as HTMLTableElement | null;
        const row = firstCell?.closest("tr") as HTMLTableRowElement | null;
        if (!firstCell || !currentTable || !row || !grid.contains(currentTable)) {
          rowInsertControl.hidden = true;
          insertionIndex = null;
          return;
        }
        const rowIndex = row.rowIndex;
        const rowRect = row.getBoundingClientRect();
        const cellRect = firstCell.getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        const overNumberCell = event.clientX >= cellRect.left && event.clientX <= cellRect.right;
        const isTopBoundary = rowIndex > 0 && Math.abs(event.clientY - rowRect.top) <= 5;
        const isBottomBoundary = rowIndex < currentTable.rows.length - 1 && Math.abs(event.clientY - rowRect.bottom) <= 5;
        if (!overNumberCell || (!isTopBoundary && !isBottomBoundary)) {
          rowInsertControl.hidden = true;
          insertionIndex = null;
          return;
        }
        insertionIndex = isTopBoundary ? rowIndex : rowIndex + 1;
        rowInsertControl.hidden = false;
        rowInsertGuide.hidden = false;
        rowInsertControl.style.left = `${cellRect.left - gridRect.left + cellRect.width / 2}px`;
        const boundaryY = isTopBoundary ? rowRect.top : rowRect.bottom;
        rowInsertControl.style.top = `${boundaryY - gridRect.top}px`;
        rowInsertGuide.style.left = `${table.getBoundingClientRect().left - gridRect.left}px`;
        rowInsertGuide.style.top = `${boundaryY - gridRect.top}px`;
        rowInsertGuide.style.width = `${table.getBoundingClientRect().width}px`;
      };
      const columnInsertControl = document.createElement("button");
      columnInsertControl.type = "button";
      columnInsertControl.className = "tn-table-column-insert";
      addPlusIcon(columnInsertControl);
      columnInsertControl.setAttribute("aria-label", "Insert column here");
      columnInsertControl.title = "Insert column here";
      columnInsertControl.hidden = true;
      let columnInsertionIndex: number | null = null;
      columnInsertControl.addEventListener("mousedown", (event) => event.preventDefault());
      columnInsertControl.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (columnInsertionIndex !== null) insertColumnAt(columnInsertionIndex);
      });
      const columnInsertGuide = document.createElement("div");
      columnInsertGuide.className = "tn-table-column-insert-guide";
      columnInsertGuide.hidden = true;
      let activeColumnTypeIndex: number | null = null;
      const columnTypeTrigger = document.createElement("button");
      columnTypeTrigger.type = "button";
      columnTypeTrigger.className = "tn-column-type-trigger";
      columnTypeTrigger.setAttribute("aria-label", "Change column data type");
      columnTypeTrigger.setAttribute("aria-haspopup", "menu");
      columnTypeTrigger.setAttribute("aria-expanded", "false");
      columnTypeTrigger.title = "Change column data type";
      columnTypeTrigger.hidden = true;
      const typeChevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      typeChevron.setAttribute("viewBox", "0 0 16 16");
      typeChevron.setAttribute("width", "12");
      typeChevron.setAttribute("height", "12");
      typeChevron.setAttribute("aria-hidden", "true");
      const typeChevronPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      typeChevronPath.setAttribute("d", "m4 6 4 4 4-4");
      typeChevronPath.setAttribute("fill", "none");
      typeChevronPath.setAttribute("stroke", "currentColor");
      typeChevronPath.setAttribute("stroke-width", "1.6");
      typeChevronPath.setAttribute("stroke-linecap", "round");
      typeChevronPath.setAttribute("stroke-linejoin", "round");
      typeChevron.append(typeChevronPath);
      columnTypeTrigger.append(typeChevron);
      columnTypeTrigger.addEventListener("mousedown", (event) => event.preventDefault());
      const columnTypeMenu = document.createElement("div");
      columnTypeMenu.className = "tn-column-type-menu";
      columnTypeMenu.setAttribute("role", "menu");
      columnTypeMenu.setAttribute("aria-label", "Column data type");
      columnTypeMenu.hidden = true;
      columnTypeMenu.addEventListener("pointermove", (event) => event.stopPropagation());
      columnTypeMenu.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        columnTypeMenu.hidden = true;
        columnTypeTrigger.setAttribute("aria-expanded", "false");
        columnTypeTrigger.focus();
      });
      const getActiveHeaderCell = () => {
        if (activeColumnTypeIndex === null) return;
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        const currentTable = view.state.doc.nodeAt(pos);
        const firstRow = currentTable?.type.name === "table" ? currentTable.firstChild : null;
        if (!firstRow || activeColumnTypeIndex >= firstRow.childCount) return;
        let cellPosition = pos + 2;
        for (let index = 0; index < activeColumnTypeIndex; index += 1) cellPosition += firstRow.child(index).nodeSize;
        const cell = firstRow.child(activeColumnTypeIndex);
        if (cell.type.name !== "tableHeader") return;
        return { cellPosition, cell };
      };
      const saveColumnLabels = (labels: TableLabelOption[]) => {
        const active = getActiveHeaderCell();
        if (!active) return;
        const pos = typeof getPos === "function" ? getPos() : false;
        const currentTable = typeof pos === "number" ? view.state.doc.nodeAt(pos) : null;
        if (typeof pos !== "number" || currentTable?.type.name !== "table") return;
        const retainedIds = new Set(labels.map((label) => label.id));
        const transaction = view.state.tr.setNodeMarkup(active.cellPosition, undefined, { ...active.cell.attrs, columnType: "labels", columnLabels: labels });
        let rowOffset = 0;
        currentTable.forEach((row, _offset, rowIndex) => {
          if (rowIndex > 0 && activeColumnTypeIndex !== null && activeColumnTypeIndex < row.childCount) {
            const cell = row.child(activeColumnTypeIndex);
            const current = (cell.attrs.selectedLabels as string[] | undefined) ?? [];
            const next = current.filter((id) => retainedIds.has(id));
            if (next.length !== current.length) {
              let cellOffset = 0;
              for (let index = 0; index < activeColumnTypeIndex; index += 1) cellOffset += row.child(index).nodeSize;
              const cellPos = pos + 1 + rowOffset + 1 + cellOffset;
              transaction.setNodeMarkup(cellPos, undefined, { ...cell.attrs, selectedLabels: next });
            }
          }
          rowOffset += row.nodeSize;
        });
        view.dispatch(transaction);
      };
      const setColumnType = (columnType: TableColumnType) => {
        const active = getActiveHeaderCell();
        if (!active) return;
        const columnLabels = (active.cell.attrs.columnLabels as TableLabelOption[] | undefined) ?? [];
        const nextLabels = columnType === "labels" && !columnLabels.length ? DEFAULT_TABLE_LABELS : columnLabels;
        view.dispatch(view.state.tr.setNodeMarkup(active.cellPosition, undefined, { ...active.cell.attrs, columnType, columnLabels: nextLabels }));
        labelEditor.hidden = columnType !== "labels";
        if (columnType === "labels") {
          columnTypeMenu.hidden = false;
          columnTypeTrigger.setAttribute("aria-expanded", "true");
          renderLabelEditor();
        } else {
          columnTypeMenu.hidden = true;
          columnTypeTrigger.setAttribute("aria-expanded", "false");
        }
      };
      const typeChoices: Array<{ type: TableColumnType; icon: string; label: string }> = [
        { type: "text", icon: "T", label: "Text" },
        { type: "number", icon: "#", label: "Number" },
        { type: "date", icon: "▦", label: "Date" },
        { type: "labels", icon: "●", label: "Labels" },
      ];
      typeChoices.forEach(({ type, icon, label }) => {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "tn-column-type-option";
        option.setAttribute("role", "menuitemradio");
        option.dataset.columnType = type;
        const typeIcon = document.createElement("span");
        typeIcon.className = "tn-column-type-option-icon";
        typeIcon.textContent = icon;
        const typeLabel = document.createElement("span");
        typeLabel.textContent = label;
        option.append(typeIcon, typeLabel);
        option.addEventListener("mousedown", (event) => event.preventDefault());
        option.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          setColumnType(type);
        });
        columnTypeMenu.append(option);
      });
      const labelEditor = document.createElement("div");
      labelEditor.className = "tn-column-label-editor";
      labelEditor.hidden = true;
      const renderLabelEditor = () => {
        labelEditor.replaceChildren();
        const active = getActiveHeaderCell();
        const labels = (active?.cell.attrs.columnLabels as TableLabelOption[] | undefined) ?? [];
        const heading = document.createElement("div");
        heading.className = "tn-column-label-editor-heading";
        heading.textContent = "Selectable labels";
        labelEditor.append(heading);
        labels.forEach((label, index) => {
          const row = document.createElement("div");
          row.className = "tn-column-label-editor-row";
          const color = document.createElement("input");
          color.type = "color";
          color.value = label.color;
          color.setAttribute("aria-label", `Color for ${label.label}`);
          color.addEventListener("change", () => {
            const next = [...labels];
            next[index] = { ...label, color: color.value };
            saveColumnLabels(next);
            renderLabelEditor();
          });
          const name = document.createElement("input");
          name.type = "text";
          name.value = label.label;
          name.maxLength = 32;
          name.setAttribute("aria-label", "Label name");
          name.addEventListener("change", () => {
            const next = [...labels];
            next[index] = { ...label, label: name.value.trim() || label.label };
            saveColumnLabels(next);
            renderLabelEditor();
          });
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "tn-column-label-remove";
          remove.textContent = "×";
          remove.setAttribute("aria-label", `Remove ${label.label}`);
          remove.addEventListener("click", () => {
            saveColumnLabels(labels.filter((_, labelIndex) => labelIndex !== index));
            renderLabelEditor();
          });
          row.append(color, name, remove);
          labelEditor.append(row);
        });
        const addRow = document.createElement("div");
        addRow.className = "tn-column-label-add-row";
        const newName = document.createElement("input");
        newName.type = "text";
        newName.placeholder = "Add a label";
        newName.maxLength = 32;
        newName.setAttribute("aria-label", "New label name");
        const newColor = document.createElement("input");
        newColor.type = "color";
        newColor.value = "#8b78c6";
        newColor.setAttribute("aria-label", "New label color");
        const add = document.createElement("button");
        add.type = "button";
        add.className = "tn-column-label-add";
        add.textContent = "Add";
        add.addEventListener("click", () => {
          const label = newName.value.trim();
          if (!label || labels.length >= 20) return;
          saveColumnLabels([...labels, { id: crypto.randomUUID(), label, color: newColor.value }]);
          renderLabelEditor();
        });
        addRow.append(newName, newColor, add);
        labelEditor.append(addRow);
      };
      columnTypeMenu.append(labelEditor);
      columnTypeTrigger.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (activeColumnTypeIndex === null) return;
        columnTypeMenu.hidden = !columnTypeMenu.hidden;
        columnTypeTrigger.setAttribute("aria-expanded", String(!columnTypeMenu.hidden));
        if (!columnTypeMenu.hidden) {
          const triggerRect = columnTypeTrigger.getBoundingClientRect();
          const gridRect = grid.getBoundingClientRect();
          const pos = typeof getPos === "function" ? getPos() : false;
          const currentTable = typeof pos === "number" ? view.state.doc.nodeAt(pos) : null;
          const headerCell = currentTable?.type.name === "table" ? currentTable.firstChild?.child(activeColumnTypeIndex) : null;
          const currentType = (headerCell?.attrs.columnType ?? "text") as TableColumnType;
          const menuWidth = currentType === "labels" ? 250 : 180;
          const fittedMenuWidth = Math.max(160, Math.min(menuWidth, gridRect.width - 8));
          columnTypeMenu.style.width = `${fittedMenuWidth}px`;
          const triggerLeft = triggerRect.right - gridRect.left - fittedMenuWidth;
          columnTypeMenu.style.left = `${Math.max(4, Math.min(triggerLeft, gridRect.width - fittedMenuWidth - 4))}px`;
          columnTypeMenu.style.top = `${triggerRect.bottom - gridRect.top + 4}px`;
          columnTypeMenu.querySelectorAll<HTMLButtonElement>(".tn-column-type-option").forEach((option) => {
            option.setAttribute("aria-checked", String(option.dataset.columnType === currentType));
          });
          labelEditor.hidden = currentType !== "labels";
          if (currentType === "labels") renderLabelEditor();
        }
      });
      const updateColumnTypeControl = (event: PointerEvent) => {
        if ((event.target as HTMLElement | null)?.closest(".tn-column-type-trigger, .tn-column-type-menu")) return;
        if (!columnTypeMenu.hidden) return;
        const headerCell = (event.target as HTMLElement | null)?.closest("tr:first-child th") as HTMLTableCellElement | null;
        const currentTable = headerCell?.closest("table") as HTMLTableElement | null;
        if (!headerCell || !currentTable || !grid.contains(currentTable) || headerCell.cellIndex === 0) {
          columnTypeTrigger.hidden = true;
          if (!columnTypeMenu.hidden) columnTypeMenu.hidden = true;
          activeColumnTypeIndex = null;
          return;
        }
        const headerRow = currentTable.rows.item(0);
        const gridRect = grid.getBoundingClientRect();
        const cellRect = headerCell.getBoundingClientRect();
        if (!headerRow) return;
        const nearColumnBoundary = Array.from(headerRow.cells).some((cell, index) =>
          index > 0 && index < headerRow.cells.length - 1 && Math.abs(cell.getBoundingClientRect().right - event.clientX) <= 6,
        );
        if (nearColumnBoundary) {
          columnTypeTrigger.hidden = true;
          if (!columnTypeMenu.hidden) columnTypeMenu.hidden = true;
          return;
        }
        activeColumnTypeIndex = headerCell.cellIndex;
        columnTypeTrigger.hidden = false;
        columnTypeTrigger.style.left = `${cellRect.right - gridRect.left - 16}px`;
        columnTypeTrigger.style.top = `${cellRect.top - gridRect.top + cellRect.height / 2}px`;
      };
      const labelPicker = document.createElement("div");
      labelPicker.className = "tn-label-picker";
      labelPicker.setAttribute("role", "listbox");
      labelPicker.setAttribute("aria-multiselectable", "true");
      labelPicker.hidden = true;
      let activeLabelCellPos: number | null = null;
      const closeLabelPicker = document.createElement("button");
      closeLabelPicker.type = "button";
      closeLabelPicker.className = "tn-label-picker-close";
      closeLabelPicker.textContent = "×";
      closeLabelPicker.setAttribute("aria-label", "Close label choices");
      closeLabelPicker.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        labelPicker.hidden = true;
        activeLabelCellPos = null;
      });
      const renderLabelPicker = () => {
        if (activeLabelCellPos === null) return;
        const cell = view.state.doc.nodeAt(activeLabelCellPos);
        const $cell = view.state.doc.resolve(activeLabelCellPos);
        let tableDepth = -1;
        for (let depth = $cell.depth; depth > 0; depth -= 1) {
          if ($cell.node(depth).type.name === "table") { tableDepth = depth; break; }
        }
        if (!cell || tableDepth < 0) return;
        const columnIndex = $cell.index(tableDepth + 1);
        const headerCell = $cell.node(tableDepth).firstChild?.child(columnIndex);
        const options = (headerCell?.attrs.columnLabels as TableLabelOption[] | undefined) ?? [];
        const selected = (cell.attrs.selectedLabels as string[] | undefined) ?? [];
        labelPicker.replaceChildren();
        const heading = document.createElement("div");
        heading.className = "tn-label-picker-heading";
        heading.textContent = "Choose labels";
        labelPicker.append(heading, closeLabelPicker);
        options.forEach((option) => {
          const choice = document.createElement("button");
          choice.type = "button";
          choice.className = "tn-label-picker-option";
          choice.setAttribute("role", "option");
          choice.setAttribute("aria-selected", String(selected.includes(option.id)));
          const chip = document.createElement("span");
          chip.className = "tn-label-picker-chip";
          chip.textContent = option.label;
          chip.style.setProperty("--tn-label-color", option.color);
          const check = document.createElement("span");
          check.className = "tn-label-picker-check";
          check.textContent = selected.includes(option.id) ? "✓" : "";
          choice.append(chip, check);
          choice.addEventListener("mousedown", (event) => event.preventDefault());
          choice.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (activeLabelCellPos === null) return;
            const current = view.state.doc.nodeAt(activeLabelCellPos);
            if (!current) return;
            const values = (current.attrs.selectedLabels as string[] | undefined) ?? [];
            const next = values.includes(option.id) ? values.filter((value) => value !== option.id) : [...values, option.id];
            view.dispatch(view.state.tr.setNodeMarkup(activeLabelCellPos, undefined, { ...current.attrs, selectedLabels: next }));
            renderLabelPicker();
          });
          labelPicker.append(choice);
        });
      };
      const openLabelPicker = (event: Event) => {
        const detail = (event as CustomEvent<{ cellPos?: number }>).detail;
        if (typeof detail?.cellPos !== "number") return;
        activeLabelCellPos = detail.cellPos;
        const cellElement = view.nodeDOM(activeLabelCellPos) as HTMLTableCellElement | null;
        if (!cellElement) return;
        const cellRect = cellElement.getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        labelPicker.style.left = `${Math.max(4, Math.min(cellRect.left - gridRect.left, gridRect.width - 220 - 4))}px`;
        labelPicker.style.top = `${cellRect.bottom - gridRect.top + 4}px`;
        labelPicker.hidden = false;
        renderLabelPicker();
      };
      grid.addEventListener("tn-open-label-picker", openLabelPicker);
      const datePicker = document.createElement("input");
      datePicker.type = "date";
      datePicker.className = "tn-date-cell-picker";
      datePicker.setAttribute("aria-label", "Choose date");
      datePicker.hidden = true;
      let activeDateCellPos: number | null = null;
      const findCellPosition = (position: number) => {
        const $position = view.state.doc.resolve(position);
        for (let depth = $position.depth; depth > 0; depth -= 1) {
          if (["tableCell", "tableHeader"].includes($position.node(depth).type.name)) return $position.before(depth);
        }
        return null;
      };
      const openDatePicker = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        const cell = target?.closest("td[data-column-type='date']") as HTMLTableCellElement | null;
        const row = cell?.closest("tr");
        if (!cell || !row || row.rowIndex === 0 || !grid.contains(cell)) return;
        const domPosition = view.posAtDOM(cell, 0);
        const cellPos = findCellPosition(domPosition);
        if (cellPos === null) return;
        const cellNode = view.state.doc.nodeAt(cellPos);
        if (!cellNode) return;
        event.preventDefault();
        event.stopPropagation();
        activeDateCellPos = cellPos;
        datePicker.value = /^\d{4}-\d{2}-\d{2}$/.test(cellNode.textContent.trim()) ? cellNode.textContent.trim() : "";
        const cellRect = cell.getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        datePicker.style.left = `${Math.max(4, cellRect.left - gridRect.left)}px`;
        datePicker.style.top = `${cellRect.top - gridRect.top}px`;
        datePicker.hidden = false;
        try { datePicker.showPicker(); } catch { datePicker.focus(); datePicker.click(); }
      };
      datePicker.addEventListener("click", (event) => event.stopPropagation());
      datePicker.addEventListener("change", () => {
        if (activeDateCellPos === null) return;
        const cellNode = view.state.doc.nodeAt(activeDateCellPos);
        const paragraph = view.state.schema.nodes.paragraph;
        if (!cellNode || !paragraph) return;
        const text = datePicker.value ? view.state.schema.text(datePicker.value) : null;
        const nextContent = paragraph.create(null, text);
        view.dispatch(view.state.tr.replaceWith(activeDateCellPos + 1, activeDateCellPos + cellNode.nodeSize - 1, nextContent));
        datePicker.hidden = true;
        activeDateCellPos = null;
      });
      datePicker.addEventListener("blur", () => { datePicker.hidden = true; activeDateCellPos = null; });
      const updateColumnInsertControl = (event: PointerEvent) => {
        if ((event.target as HTMLElement | null)?.closest(".tn-table-column-insert")) return;
        const currentTable = (event.target as HTMLElement | null)?.closest("table") as HTMLTableElement | null;
        const headerRow = currentTable?.rows.item(0);
        const gridRect = grid.getBoundingClientRect();
        const tableRect = currentTable?.getBoundingClientRect();
        if (!currentTable || !headerRow || !tableRect || !grid.contains(currentTable) || event.clientY < tableRect.top || event.clientY > tableRect.bottom) {
          columnInsertControl.hidden = true;
          columnInsertGuide.hidden = true;
          columnInsertionIndex = null;
          return;
        }
        let boundaryX: number | null = null;
        let insertIndex: number | null = null;
        for (let index = 1; index < headerRow.cells.length - 1; index += 1) {
          const cell = headerRow.cells.item(index);
          if (!cell) continue;
          const right = cell.getBoundingClientRect().right;
          if (Math.abs(event.clientX - right) <= 5) {
            boundaryX = right;
            insertIndex = index + 1;
            break;
          }
        }
        if (boundaryX === null || insertIndex === null) {
          columnInsertControl.hidden = true;
          columnInsertGuide.hidden = true;
          columnInsertionIndex = null;
          return;
        }
        columnInsertionIndex = insertIndex;
        columnInsertControl.hidden = false;
        columnInsertGuide.hidden = false;
        columnInsertControl.style.left = `${boundaryX - gridRect.left}px`;
        columnInsertControl.style.top = `${tableRect.top - gridRect.top + headerRow.getBoundingClientRect().height / 2}px`;
        columnInsertGuide.style.left = `${boundaryX - gridRect.left}px`;
        columnInsertGuide.style.top = `${tableRect.top - gridRect.top}px`;
        columnInsertGuide.style.height = `${tableRect.height}px`;
      };
      grid.addEventListener("pointermove", updateRowInsertControl);
      grid.addEventListener("pointermove", updateColumnInsertControl);
      grid.addEventListener("pointermove", updateColumnTypeControl);
      grid.addEventListener("pointerdown", (event) => {
        const target = event.target as HTMLElement;
        if (!columnTypeMenu.hidden && !target.closest(".tn-column-type-menu, .tn-column-type-trigger")) {
          columnTypeMenu.hidden = true;
          columnTypeTrigger.setAttribute("aria-expanded", "false");
        }
        if (!labelPicker.hidden && !target.closest(".tn-label-picker, td[data-column-type='labels']")) {
          labelPicker.hidden = true;
          activeLabelCellPos = null;
        }
      });
      grid.addEventListener("pointerleave", () => {
        rowInsertControl.hidden = true;
        rowInsertGuide.hidden = true;
        insertionIndex = null;
        columnInsertControl.hidden = true;
        columnInsertGuide.hidden = true;
        columnInsertionIndex = null;
        columnTypeTrigger.hidden = true;
        columnTypeMenu.hidden = true;
        columnTypeTrigger.setAttribute("aria-expanded", "false");
        activeColumnTypeIndex = null;
        labelPicker.hidden = true;
        activeLabelCellPos = null;
      });
      grid.addEventListener("click", openDatePicker);
      grid.append(table, columnControl, columnResizeGuide, rowInsertGuide, rowInsertControl, columnInsertGuide, columnInsertControl, columnTypeTrigger, columnTypeMenu, labelPicker, datePicker);
      block.append(header, grid, rowControl);
      return {
        dom: block,
        contentDOM: tbody,
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false;
          syncCellMetadata(updatedNode);
          return true;
        },
        ignoreMutation(mutation) {
          const target = mutation.target as globalThis.Node;
          return labelPicker.contains(target) || columnTypeMenu.contains(target) || target === datePicker ||
            (mutation.type === "attributes" && (
            mutation.target === block || mutation.target === rowInsertControl || mutation.target === rowInsertGuide ||
            mutation.target === columnInsertControl || mutation.target === columnInsertGuide || mutation.target === columnResizeGuide ||
            mutation.target === columnTypeTrigger
          ));
        },
      };
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: { out: string; write: (value: string) => void; renderInline: (node: import("@tiptap/pm/model").Node, fromBlockStart?: boolean) => void; ensureNewLine: () => void; closeBlock: (node: import("@tiptap/pm/model").Node) => void }, node: import("@tiptap/pm/model").Node) {
          node.forEach((row, _offset, rowIndex) => {
            const cells: string[] = [];
            row.forEach((cell, _cellOffset, cellIndex) => {
              const blocks: string[] = [];
              cell.forEach((block) => {
                const start = state.out.length;
                state.renderInline(block, false);
                blocks.push(state.out.slice(start));
                state.out = state.out.slice(0, start);
              });
              const content = blocks.join("<br>").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
              const columnType = cell.attrs.columnType as TableColumnType | undefined;
              const columnLabels = cell.attrs.columnLabels as TableLabelOption[] | undefined;
              const selectedLabels = cell.attrs.selectedLabels as string[] | undefined;
              if (rowIndex === 0 && cellIndex > 0 && columnType && columnType !== "text") {
                const columnMetadata = encodeURIComponent(JSON.stringify({ type: columnType, labels: columnLabels ?? [] }));
                cells.push(`${COLUMN_TYPE_MARKER}${columnMetadata}\u2063${content}`);
              } else if (cellIndex > 0 && selectedLabels?.length) {
                const selectedMetadata = encodeURIComponent(JSON.stringify(selectedLabels));
                cells.push(`\u2063tn-tags:${selectedMetadata}\u2063${content}`);
              } else cells.push(content);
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
              const headerRow = table.querySelector("thead tr, tbody tr");
              headerRow?.querySelectorAll("th").forEach((cell) => {
                const markerPattern = /\u2063tn-col:([^\u2063]+)\u2063/;
                const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
                let textNode: Text | null;
                while ((textNode = walker.nextNode() as Text | null)) {
                  const match = textNode.textContent?.match(markerPattern);
                  if (!match) continue;
                  try {
                    const metadata = JSON.parse(decodeURIComponent(match[1])) as { type?: TableColumnType; labels?: TableLabelOption[] };
                    if (["text", "number", "date", "labels"].includes(metadata.type ?? "")) cell.setAttribute("data-column-type", metadata.type ?? "text");
                    if (metadata.labels?.length) cell.setAttribute("data-column-labels", JSON.stringify(metadata.labels));
                  } catch { /* Ignore malformed optional column metadata. */ }
                  textNode.textContent = textNode.textContent?.replace(markerPattern, "") ?? "";
                }
              });
              table.querySelectorAll("td:not([data-row-number='true'])").forEach((cell) => {
                const markerPattern = /\u2063tn-tags:([^\u2063]+)\u2063/;
                const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
                let textNode: Text | null;
                while ((textNode = walker.nextNode() as Text | null)) {
                  const match = textNode.textContent?.match(markerPattern);
                  if (!match) continue;
                  try { cell.setAttribute("data-selected-labels", JSON.stringify(JSON.parse(decodeURIComponent(match[1])))); } catch { /* Ignore malformed optional label metadata. */ }
                  textNode.textContent = textNode.textContent?.replace(markerPattern, "") ?? "";
                }
              });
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
      | { kind: "column"; table: HTMLTableElement; tablePos: number; column: number; startX: number; startWidth: number; currentWidth: number; guide: HTMLElement | null }
      | { kind: "row"; row: HTMLTableRowElement; rowPos: number; startY: number; startHeight: number };
    let resize: ResizeState | null = null;
    return [new Plugin({
      appendTransaction(transactions, oldState, newState) {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        return fixTables(newState, oldState) ?? ensureTableNumberColumns(newState);
      },
      props: {
        handleTextInput(view, from, to, text) {
          const columnType = getTableColumnTypeAt(view.state, from);
          if (columnType === "text") return false;
          if (columnType !== "number") return true;
          const $from = view.state.doc.resolve(from);
          const paragraphStart = $from.start($from.depth);
          const paragraphText = $from.parent.textContent;
          const start = Math.max(0, from - paragraphStart);
          const end = Math.max(start, to - paragraphStart);
          const nextValue = `${paragraphText.slice(0, start)}${text}${paragraphText.slice(end)}`;
          return !/^-?(?:\d+)?(?:\.\d*)?$/.test(nextValue);
        },
        handlePaste(view, event) {
          const from = view.state.selection.from;
          const columnType = getTableColumnTypeAt(view.state, from);
          if (columnType === "text") return false;
          const pastedText = event.clipboardData?.getData("text/plain") ?? "";
          if (columnType !== "number") {
            event.preventDefault();
            return true;
          }
          const $from = view.state.doc.resolve(from);
          const paragraphStart = $from.start($from.depth);
          const paragraphText = $from.parent.textContent;
          const start = Math.max(0, from - paragraphStart);
          const end = Math.max(start, view.state.selection.to - paragraphStart);
          const nextValue = `${paragraphText.slice(0, start)}${pastedText}${paragraphText.slice(end)}`;
          if (!/^-?(?:\d+)?(?:\.\d*)?$/.test(nextValue)) {
            event.preventDefault();
            return true;
          }
          return false;
        },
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
            if (event.button !== 0 || (event.target as HTMLElement | null)?.closest(".tn-table-row-insert, .tn-table-column-insert")) return false;
            const target = event.target as HTMLElement | null;
            const cell = target?.closest("td, th") as HTMLTableCellElement | null;
            const table = cell?.closest("table") as HTMLTableElement | null;
            const row = target?.closest("tr") as HTMLTableRowElement | null;
            let boundaryCell: HTMLTableCellElement | null = null;
            let boundaryColumn = -1;
            let boundaryDistance = 6;
            if (row && table) {
              for (let index = 0; index < row.cells.length; index += 1) {
                const rowCell = row.cells.item(index);
                if (!rowCell) continue;
                const distance = Math.abs(rowCell.getBoundingClientRect().right - event.clientX);
                if (distance <= boundaryDistance) {
                  boundaryCell = rowCell;
                  boundaryColumn = index;
                  boundaryDistance = distance;
                }
              }
            }
            if (cell && table && boundaryCell && boundaryColumn >= 0) {
              const cellPosition = view.posAtDOM(boundaryCell, 0);
              const $cell = view.state.doc.resolve(cellPosition);
              let tablePos: number | null = null;
              for (let depth = $cell.depth; depth > 0; depth -= 1) {
                if ($cell.node(depth).type.name === "table") { tablePos = $cell.before(depth); break; }
              }
              const startWidth = boundaryCell.getBoundingClientRect().width;
              if (tablePos === null) return false;
              const guide = table.closest(".tn-table-grid")?.querySelector(".tn-table-column-resize-guide") as HTMLElement | null;
              if (guide) guide.hidden = false;
              resize = { kind: "column", table, tablePos, column: boundaryColumn, startX: event.clientX, startWidth, currentWidth: startWidth, guide };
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
            view.dom.querySelectorAll(".tn-column-resize-active, .tn-row-resize-active").forEach((element) => {
              element.classList.remove("tn-column-resize-active", "tn-row-resize-active");
            });
            const target = event.target as HTMLElement | null;
            const cell = target?.closest("td, th") as HTMLTableCellElement | null;
            const row = target?.closest("tr") as HTMLTableRowElement | null;
            if (cell && row && view.dom.contains(cell)) {
              let nearestBoundary: HTMLTableCellElement | null = null;
              let nearestDistance = 6;
              for (const rowCell of Array.from(row.cells)) {
                const distance = Math.abs(rowCell.getBoundingClientRect().right - event.clientX);
                if (distance <= nearestDistance) {
                  nearestBoundary = rowCell;
                  nearestDistance = distance;
                }
              }
              nearestBoundary?.classList.add("tn-column-resize-active");
            }
            if (row && view.dom.contains(row) && Math.abs(row.getBoundingClientRect().bottom - event.clientY) <= 5) row.classList.add("tn-row-resize-active");
            return;
          }
          if (resize.kind === "row") {
            resize.row.style.height = `${Math.max(34, resize.startHeight + event.clientY - resize.startY)}px`;
            return;
          }
          const currentResize = resize;
          const minWidth = currentResize.column === 0 ? 30 : 72;
          const width = Math.max(minWidth, currentResize.startWidth + event.clientX - currentResize.startX);
          currentResize.currentWidth = width;
          Array.from(currentResize.table.rows).forEach((row) => {
            const cell = row.cells.item(currentResize.column);
            if (cell) {
              cell.style.width = `${width}px`;
              cell.style.minWidth = `${width}px`;
            }
          });
          if (currentResize.guide) {
            const grid = currentResize.table.closest(".tn-table-grid") as HTMLElement | null;
            const tableRect = currentResize.table.getBoundingClientRect();
            const gridRect = grid?.getBoundingClientRect();
            if (gridRect) {
              currentResize.guide.style.left = `${event.clientX - gridRect.left}px`;
              currentResize.guide.style.top = `${tableRect.top - gridRect.top}px`;
              currentResize.guide.style.height = `${tableRect.height}px`;
            }
          }
        };
        const onPointerUp = () => {
          if (!resize) return;
          const currentResize = resize;
          resize = null;
          if (currentResize.kind === "column" && currentResize.guide) currentResize.guide.hidden = true;
          if (currentResize.kind === "row") {
            const height = Math.max(34, Math.round(currentResize.row.getBoundingClientRect().height));
            const rowNode = view.state.doc.nodeAt(currentResize.rowPos);
            if (rowNode?.type.name === "tableRow") view.dispatch(view.state.tr.setNodeMarkup(currentResize.rowPos, undefined, { ...rowNode.attrs, height: `${height}px` }));
            return;
          }
          const minWidth = currentResize.column === 0 ? 30 : 72;
          const width = Math.max(minWidth, Math.round(currentResize.currentWidth));
          Array.from(currentResize.table.rows).forEach((row) => {
            const cell = row.cells.item(currentResize.column);
            if (cell) cell.style.minWidth = "";
          });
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
        const onPointerCancel = () => {
          if (!resize) return;
          const currentResize = resize;
          resize = null;
          if (currentResize.kind === "row") {
            currentResize.row.style.height = `${currentResize.startHeight}px`;
            return;
          }
          if (currentResize.guide) currentResize.guide.hidden = true;
          Array.from(currentResize.table.rows).forEach((row) => {
            const cell = row.cells.item(currentResize.column);
            if (cell) {
              cell.style.width = "";
              cell.style.minWidth = "";
            }
          });
        };
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        document.addEventListener("pointercancel", onPointerCancel);
        return { destroy: () => { document.removeEventListener("pointermove", onPointerMove); document.removeEventListener("pointerup", onPointerUp); document.removeEventListener("pointercancel", onPointerCancel); } };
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
const TraderTableCell = Node.create({
  name: "tableCell", content: "paragraph+", isolating: true, tableRole: "cell",
  extendNodeSchema(extension) { return extension.name === "tableCell" ? { tableRole: "cell" } : {}; },
  addAttributes() {
    return {
      ...cellAttributesWithWidth(cellSpec.attrs ?? {}),
      selectedLabels: {
        default: [],
        parseHTML: (element: HTMLElement) => { try { return JSON.parse(element.getAttribute("data-selected-labels") || "[]") as string[]; } catch { return []; } },
        renderHTML: (attrs: { selectedLabels?: string[] }) => attrs.selectedLabels?.length ? { "data-selected-labels": JSON.stringify(attrs.selectedLabels) } : {},
      },
    };
  },
  parseHTML() { return [{ tag: "td" }]; },
  renderHTML({ HTMLAttributes }) { return ["td", HTMLAttributes, 0]; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement("td");
      const contentDOM = document.createElement("div");
      contentDOM.className = "tn-label-cell-content";
      const tagList = document.createElement("div");
      tagList.className = "tn-label-cell-tags";
      dom.append(contentDOM, tagList);
      const render = (current: import("@tiptap/pm/model").Node) => {
        const attrs = current.attrs as { rowNumber?: boolean; selectedLabels?: string[]; colwidth?: number[] | null; align?: string };
        if (attrs.rowNumber) dom.setAttribute("data-row-number", "true");
        else dom.removeAttribute("data-row-number");
        if (attrs.colwidth?.[0]) dom.style.width = `${attrs.colwidth[0]}px`;
        else dom.style.removeProperty("width");
        if (attrs.align) dom.style.textAlign = attrs.align;
        const selected = Array.isArray(attrs.selectedLabels) ? attrs.selectedLabels : [];
        const pos = typeof getPos === "function" ? getPos() : false;
        let columnType: TableColumnType = "text";
        let labels: TableLabelOption[] = [];
        if (typeof pos === "number") {
          const $cell = editor.view.state.doc.resolve(pos);
          for (let depth = $cell.depth; depth > 0; depth -= 1) {
            if ($cell.node(depth).type.name !== "table") continue;
            const columnIndex = $cell.index(depth + 1);
            const header = $cell.node(depth).firstChild?.child(columnIndex);
            columnType = (header?.attrs.columnType as TableColumnType | undefined) ?? "text";
            labels = (header?.attrs.columnLabels as TableLabelOption[] | undefined) ?? [];
            break;
          }
        }
        dom.dataset.columnType = columnType;
        if (columnType === "number") dom.setAttribute("inputmode", "decimal");
        else dom.removeAttribute("inputmode");
        dom.dataset.hasSelectedLabels = String(columnType === "labels" && selected.length > 0);
        tagList.replaceChildren();
        if (columnType === "labels") selected.forEach((id) => {
          const option = labels.find((label) => label.id === id);
          if (!option) return;
          const tag = document.createElement("span");
          tag.className = "tn-label-cell-tag";
          tag.textContent = option.label;
          tag.style.setProperty("--tn-label-color", option.color);
          tagList.append(tag);
        });
      };
      render(node);
      const isLabelsColumn = () => {
        const pos = typeof getPos === "function" ? getPos() : false;
        return typeof pos === "number" && getTableColumnTypeAt(editor.view.state, pos) === "labels";
      };
      const openPicker = (event: MouseEvent) => {
        const pos = typeof getPos === "function" ? getPos() : false;
        if (typeof pos !== "number") return;
        if (!isLabelsColumn()) return;
        event.preventDefault();
        event.stopPropagation();
        const grid = dom.closest(".tn-table-grid");
        grid?.dispatchEvent(new CustomEvent("tn-open-label-picker", { bubbles: true, detail: { cellPos: pos } }));
      };
      dom.addEventListener("mousedown", (event) => {
        if (isLabelsColumn()) {
          event.preventDefault();
          event.stopPropagation();
        }
      });
      dom.addEventListener("click", openPicker);
      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false;
          render(updatedNode);
          return true;
        },
        ignoreMutation(mutation) { return mutation.target === dom || tagList.contains(mutation.target as globalThis.Node); },
      };
    };
  },
});
const TraderTableHeader = Node.create({ name: "tableHeader", content: "paragraph+", isolating: true, tableRole: "header_cell", extendNodeSchema(extension) { return extension.name === "tableHeader" ? { tableRole: "header_cell" } : {}; }, addAttributes() { return { ...cellAttributesWithWidth(headerSpec.attrs ?? {}), columnType: { default: "text", parseHTML: (element: HTMLElement) => element.getAttribute("data-column-type") || "text", renderHTML: (attrs: { columnType?: string }) => ({ "data-column-type": attrs.columnType || "text" }) }, columnLabels: { default: [], parseHTML: (element: HTMLElement) => { try { return JSON.parse(element.getAttribute("data-column-labels") || "[]") as TableLabelOption[]; } catch { return []; } }, renderHTML: (attrs: { columnLabels?: TableLabelOption[] }) => attrs.columnLabels?.length ? { "data-column-labels": JSON.stringify(attrs.columnLabels) } : {} } }; }, parseHTML() { return [{ tag: "th" }]; }, renderHTML({ HTMLAttributes }) { return ["th", HTMLAttributes, 0]; } });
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
  view: {
    state: import("@tiptap/pm/state").EditorState;
    dispatch: (transaction: import("@tiptap/pm/state").Transaction) => void;
    focus: () => void;
    posAtCoords: (coords: { left: number; top: number }) => { pos: number; inside: number } | null;
  };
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
