import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const packagePath = join(process.cwd(), "node_modules", "novel-lightweight", "package.json");
const version = JSON.parse(readFileSync(packagePath, "utf8")).version;
if (version !== "0.2.1") {
  console.log(`Skipping Novel SSR compatibility patch for version ${version}.`);
  process.exit(0);
}

const anchors = new Map([
  ["index.mjs", "const editor = useEditor({\n    extensions:"],
  ["index.js", "const editor = (0, import_react12.useEditor)({\n    extensions:"],
]);

const imageAnchors = new Map([
  ["index.mjs", "TiptapImage.extend({\n    addProseMirrorPlugins()"],
  ["index.js", "import_extension_image2.default.extend({\n    addProseMirrorPlugins()"],
]);
const slashMenuAnchor = `    {
      title: "Image",`;
const slashTableItem = `    {
      title: "Table",
      description: "Insert a table with a header row.",
      searchTerms: ["table", "grid", "rows", "columns"],
      icon: "▦",
      command: ({ editor, range }) => editor.chain().focus().deleteRange(range).insertContent({
        type: "table",
        content: [
          { type: "tableRow", content: [
            { type: "tableCell", attrs: { rowNumber: true }, content: [{ type: "paragraph" }] },
            ...Array.from({ length: 3 }, () => ({ type: "tableHeader", content: [{ type: "paragraph" }] })),
          ] },
          ...Array.from({ length: 2 }, () => ({ type: "tableRow", content: [
            { type: "tableCell", attrs: { rowNumber: true }, content: [{ type: "paragraph" }] },
            ...Array.from({ length: 3 }, () => ({ type: "tableCell", content: [{ type: "paragraph" }] })),
          ] })),
        ],
      }).run(),
    },
`;
const duplicateImageExtension = `  updated_image_default.configure({
    HTMLAttributes: {
      class: "novel-rounded-lg novel-border novel-border-stone-200"
    }
  }),
`;

for (const [file, anchor] of anchors) {
  const path = join(process.cwd(), "node_modules", "novel-lightweight", "dist", file);
  let source = readFileSync(path, "utf8");
  const patchedAnchor = anchor.replace("{\n    extensions:", "{\n    immediatelyRender: false,\n    extensions:");
  if (!source.includes(patchedAnchor)) {
    if (!source.includes(anchor)) {
      throw new Error(`Unexpected Novel ${file} contents; update the local Tiptap SSR compatibility patch.`);
    }
    source = source.replace(anchor, patchedAnchor);
  }

  const imageAnchor = imageAnchors.get(file);
  const patchedImageAnchor = imageAnchor.replace(".extend({\n    addProseMirrorPlugins()", ".extend({\n    addAttributes() {\n      return { ...this.parent?.(), width: { default: null }, height: { default: null } };\n    },\n    addProseMirrorPlugins()");
  if (!source.includes(patchedImageAnchor)) {
    if (!source.includes(imageAnchor)) {
      throw new Error(`Unexpected Novel ${file} image extension; update the local image extension patch.`);
    }
    source = source.replace(imageAnchor, patchedImageAnchor);
  }

  if (source.includes(duplicateImageExtension)) {
    source = source.replace(duplicateImageExtension, "");
  } else if (!source.includes("immediatelyRender: false") || !source.includes("addAttributes() {\n      return { ...this.parent?.(), width: { default: null }, height: { default: null } }")) {
    throw new Error(`Unexpected Novel ${file} contents; update the local Tiptap SSR compatibility patch.`);
  }

  if (!source.includes('title: "Table",\n      description: "Insert a table with a header row."')) {
    if (!source.includes(slashMenuAnchor)) {
      throw new Error(`Unexpected Novel ${file} slash menu; update the local table command patch.`);
    }
    source = source.replace(slashMenuAnchor, `${slashTableItem}${slashMenuAnchor}`);
  }
  const numberedHeaderRow = `          { type: "tableRow", content: [
            { type: "tableCell", attrs: { rowNumber: true }, content: [{ type: "paragraph" }] },
            ...Array.from({ length: 3 }, () => ({ type: "tableHeader", content: [{ type: "paragraph" }] })),
          ] },`;
  source = source
    .replace(
      '          { type: "tableRow", content: Array.from({ length: 3 }, (_, index) => ({ type: "tableHeader", content: [{ type: "paragraph" }] })) },',
      numberedHeaderRow,
    )
    .replace(
      '          { type: "tableRow", content: Array.from({ length: 3 }, () => ({ type: "tableHeader", content: [{ type: "paragraph" }] })) },',
      numberedHeaderRow,
    )
    .replace(
      '          ...Array.from({ length: 2 }, () => ({ type: "tableRow", content: Array.from({ length: 3 }, () => ({ type: "tableCell", content: [{ type: "paragraph" }] })) })),',
      `          ...Array.from({ length: 2 }, () => ({ type: "tableRow", content: [
            { type: "tableCell", attrs: { rowNumber: true }, content: [{ type: "paragraph" }] },
            ...Array.from({ length: 3 }, () => ({ type: "tableCell", content: [{ type: "paragraph" }] })),
          ] })),`,
    );
  source = source.replace(
    '{ type: "tableHeader", content: index === 0 ? [{ type: "text", text: "Column 1" }] : [] }',
    '{ type: "tableHeader", content: [{ type: "paragraph" }] }',
  ).replace(
    '{ type: "paragraph", content: index === 0 ? [{ type: "text", text: "Column 1" }] : [] }',
    '{ type: "paragraph" }',
  ).replace(
    '{ type: "tableCell" }',
    '{ type: "tableCell", content: [{ type: "paragraph" }] }',
  );
  const slashAllowPatch = `char: "/",
        allow: ({ state }) => !Array.from({ length: state.selection.$from.depth }, (_, index) => state.selection.$from.node(index + 1).type.name).some((name) => name === "tableCell" || name === "tableHeader"),
        command:`;
  const oldSlashAllow = 'allow: ({ state }) => state.selection.$from.parent.type.name !== "tableCell" && state.selection.$from.parent.type.name !== "tableHeader",';
  const tableAwareSlashAllow = 'allow: ({ state }) => !Array.from({ length: state.selection.$from.depth }, (_, index) => state.selection.$from.node(index + 1).type.name).some((name) => name === "tableCell" || name === "tableHeader"),';
  source = source.replace(oldSlashAllow, tableAwareSlashAllow);
  if (!source.includes(tableAwareSlashAllow)) {
    source = source.replace('char: "/",\n        command:', slashAllowPatch);
  }
  const oldCompletionGuard = 'if (lastTwo === "++" && !isLoading) {';
  const tableAwareCompletionGuard = 'if (lastTwo === "++" && !isLoading && !Array.from({ length: e.editor.state.selection.$from.depth }, (_, index) => e.editor.state.selection.$from.node(index + 1).type.name).some((name) => name === "tableCell" || name === "tableHeader")) {';
  source = source.replace(oldCompletionGuard, tableAwareCompletionGuard);
  source = source.replace('placeholder: ({ node }) => {', 'placeholder: ({ editor, node, pos }) => {');
  const oldCellPlaceholder = 'if (node.type.name === "tableCell" || node.type.name === "tableHeader") return "";';
  const tableAwareCellPlaceholder = 'const $pos = editor.state.doc.resolve(pos); for (let depth = $pos.depth; depth > 0; depth -= 1) { if ($pos.node(depth).type.name === "tableCell" || $pos.node(depth).type.name === "tableHeader") return ""; }';
  source = source.replace(oldCellPlaceholder, tableAwareCellPlaceholder);
  if (!source.includes(tableAwareCellPlaceholder)) {
    source = source.replace(
      'return "Press \'/\' for commands, or \'++\' for AI autocomplete...";',
      'const $pos = editor.state.doc.resolve(pos); for (let depth = $pos.depth; depth > 0; depth -= 1) { if ($pos.node(depth).type.name === "tableCell" || $pos.node(depth).type.name === "tableHeader") return ""; }\n      return "Press \'/\' for commands, or \'++\' for AI autocomplete...";',
    );
  }
  writeFileSync(path, source);
}
