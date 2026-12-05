"use client";

import { Editor } from "novel-lightweight";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import type { EditorProps } from "@tiptap/pm/view";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

type EditorComponentType = (props: Record<string, unknown>) => ReactNode;
const NovelEditor = Editor as unknown as EditorComponentType;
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
        const transaction = newState.tr;
        if (countImages(newState.doc) > countImages(_oldState.doc)) {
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
        if (paragraph && transaction.doc.lastChild?.type.name !== "paragraph") {
          transaction.insert(transaction.doc.content.size, paragraph.create());
        }
        return transaction.docChanged ? transaction : null;
      },
    })];
  },
});

type NovelEditorInstance = {
  storage: { markdown: { getMarkdown: () => string } };
  commands: { setContent: (content: string) => void };
};

export function LoopRichTextEditor({
  content,
  onChange,
  onImageUpload,
  className = "",
}: {
  content: string;
  onChange: (markdown: string) => void;
  onImageUpload: (file: File) => Promise<string>;
  className?: string;
}) {
  const editorRef = useRef<NovelEditorInstance | null>(null);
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
      if (editor && editor.storage.markdown.getMarkdown() !== content) {
        editor.commands.setContent(content);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [content]);

  return (
    <div className={`loop-rich-text-editor ${className}`}>
      <NovelEditor
        className="tn-novel-editor w-full"
        defaultValue={content}
        extensions={[TrailingParagraphExtension]}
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
          onChange(instance.storage.markdown.getMarkdown());
        }}
      />
    </div>
  );
}
