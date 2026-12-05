"use client";

import { Editor } from "novel-lightweight";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

type EditorComponentType = (props: Record<string, unknown>) => ReactNode;
const NovelEditor = Editor as unknown as EditorComponentType;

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
