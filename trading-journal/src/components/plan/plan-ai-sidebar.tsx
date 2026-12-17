"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Sparkles,
  ArrowUp,
  RotateCcw,
  Check,
  Copy,
  FileText,
  Clock,
  Cpu,
  Target,
  ArrowRight,
  Bold as BoldIcon,
  Italic as ItalicIcon,
  Code as CodeIcon,
  List as ListIcon,
  CheckSquare,
  History,
  Plus,
  Search,
  Trash2,
  ArrowLeft,
  MessageSquare,
  Edit2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { TradingPlanItem } from "@/components/plan/plan-sidebar";
import { RichChatMessage } from "@/components/plan/rich-chat-message";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  createdPlan?: TradingPlanItem;
  isError?: boolean;
}

const AI_CLIENT_TIMEOUT_MS = 20_000;

export interface ChatSessionSummary {
  id: string;
  title: string;
  planId?: string | null;
  messageCount: number;
  lastMessageSnippet: string;
  updatedAt: string;
  createdAt: string;
}

const frameworkPrompts = [
  {
    icon: Clock,
    label: "5-Min Time Blocks",
    prompt: "Structure my trading session into 5-minute time-blocked intervals from pre-market to hard cutoff.",
  },
  {
    icon: Cpu,
    label: "5-Step Algorithm",
    prompt: "Apply the 5-Step Engineering Algorithm to optimize my entry rules and eliminate indicator clutter.",
  },
  {
    icon: Target,
    label: "First Principles",
    prompt: "Deconstruct today's trade thesis to first principles: liquidity pools, trapped traders, and R:R math.",
  },
];

interface PlanAiSidebarProps {
  activePlan?: TradingPlanItem;
  onPlanCreated?: (plan: TradingPlanItem) => void;
  className?: string;
}

export function PlanAiSidebar({ activePlan, onPlanCreated, className }: PlanAiSidebarProps) {
  const { confirmAction, showFeedback } = useOperationFeedback();
  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isResponding, setIsResponding] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sessions and History state
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [activeSessionTitle, setActiveSessionTitle] = useState<string>("New Conversation");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState("");
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editingTitleText, setEditingTitleText] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isResponding]);

  // Load chat sessions list on mount
  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/plans/copilot/chats");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.chats)) {
        setSessions(data.chats);
      }
    } catch (err) {
      console.error("Failed to fetch chat sessions:", err);
    }
  }, []);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  // Load a specific chat session with its messages
  const loadSession = useCallback(async (sessionId: string) => {
    setIsLoadingSession(true);
    try {
      const res = await fetch(`/api/plans/copilot/chats/${sessionId}`);
      if (!res.ok) throw new Error("Failed to load chat session");
      const data = await res.json();

      if (data.session) {
        setCurrentSessionId(data.session.id);
        setActiveSessionTitle(data.session.title || "Conversation");
      }

      if (Array.isArray(data.messages)) {
        const formatted: ChatMessage[] = data.messages.map((m: {
          id: string;
          role: "user" | "assistant";
          content: string;
          createdAt: string;
          createdPlan?: TradingPlanItem;
        }) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt,
          createdPlan: m.createdPlan || undefined,
        }));
        setMessages(formatted);
      }
      setIsHistoryOpen(false);
    } catch (err) {
      console.error("Error loading chat session:", err);
    } finally {
      setIsLoadingSession(false);
    }
  }, []);

  // Create a brand new chat session
  const handleNewChat = () => {
    setCurrentSessionId(null);
    setMessages([]);
    setActiveSessionTitle("New Conversation");
    setIsHistoryOpen(false);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.focus();
    }
  };

  // Delete a chat session
  const handleDeleteSession = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    const confirmed = await confirmAction({
      title: "Delete conversation?",
      description: "This conversation history will be permanently deleted.",
      confirmLabel: "Delete chat",
    });
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/plans/copilot/chats/${sessionId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete chat session");

      setSessions((prev) => prev.filter((s) => s.id !== sessionId));

      // If the currently open session was deleted, start fresh
      if (currentSessionId === sessionId) {
        handleNewChat();
      }

      showFeedback({
        kind: "success",
        title: "Chat deleted",
        description: "Conversation history was successfully removed.",
      });
    } catch (err) {
      console.error("Error deleting chat session:", err);
      showFeedback({
        kind: "failure",
        title: "Failed to delete chat",
        description: "Unable to delete conversation. Please try again.",
      });
    }
  };

  // Rename the active session title
  const handleSaveTitle = async () => {
    const trimmed = editingTitleText.trim();
    if (!trimmed || !currentSessionId) {
      setIsEditingTitle(false);
      return;
    }

    try {
      await fetch(`/api/plans/copilot/chats/${currentSessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      setActiveSessionTitle(trimmed);
      setSessions((prev) =>
        prev.map((s) => (s.id === currentSessionId ? { ...s, title: trimmed } : s))
      );
    } catch (err) {
      console.error("Failed to rename chat session:", err);
    } finally {
      setIsEditingTitle(false);
    }
  };

  const handleSend = async (textToSend?: string, mode: "chat" | "create_plan" = "chat") => {
    const content = (textToSend ?? input).trim();
    if (!content || isResponding) return;

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content,
      createdAt: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsResponding(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, AI_CLIENT_TIMEOUT_MS);

    try {
      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const response = await fetch("/api/plans/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: content,
          planTitle: activePlan?.title,
          planContent: activePlan?.content,
          sessionTag: activePlan?.sessionTag,
          planId: activePlan?.id,
          mode,
          sessionId: currentSessionId || undefined,
          conversationHistory: historyPayload,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = (await response.json().catch(() => null)) as { error?: unknown } | null;
        throw new Error(
          typeof errorData?.error === "string" && errorData.error
            ? errorData.error
            : "Copilot request failed. Please try again.",
        );
      }

      const data = await response.json();

      const assistantMessage: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: data.response || "I have analyzed your request.",
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        createdPlan: data.createdPlan || undefined,
      };

      setMessages((prev) => [...prev, assistantMessage]);

      // If backend returned or created a sessionId, update our state
      if (data.sessionId && data.sessionId !== currentSessionId) {
        setCurrentSessionId(data.sessionId);
        // Refresh sessions list in background
        void fetchSessions();
      } else {
        // Update snippet for the active session
        void fetchSessions();
      }

      // If a plan was created, immediately sync to parent state
      if (data.createdPlan && onPlanCreated) {
        onPlanCreated(data.createdPlan);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.name === "AbortError"
          ? timedOut
            ? "Copilot took too long to respond. Please try again."
            : "Copilot request was cancelled."
          : err instanceof Error && err.message
            ? err.message
            : "Copilot is temporarily unavailable. Please try again.";
      const errorMessage: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: message,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        isError: true,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      clearTimeout(timeoutId);
      setIsResponding(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInputResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const insertFormatting = (prefix: string, suffix: string = "") => {
    if (!textareaRef.current) return;
    const el = textareaRef.current;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = input.substring(start, end);
    const replacement = `${prefix}${selected || "text"}${suffix}`;
    const updated = input.substring(0, start) + replacement + input.substring(end);
    setInput(updated);
    setTimeout(() => {
      el.focus();
      const newCursor = start + prefix.length + (selected ? selected.length : 4);
      el.setSelectionRange(newCursor, newCursor);
    }, 0);
  };

  const copyMessage = (id: string, text: string) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleClearChat = () => {
    if (isResponding) return;
    handleNewChat();
  };

  const handleGenerateFullPlanDoc = () => {
    const sessionPrefix = activePlan?.sessionTag
      ? `for my ${activePlan.sessionTag} session`
      : "for my trading plan";
    const prompt = `Please engineer and create a full trading plan document ${sessionPrefix}. Synthesize our conversation and enforce 5-minute time blocking, the 5-step engineering algorithm, and first principles strategy.`;
    void handleSend(prompt, "create_plan");
  };

  const filteredSessions = sessions.filter(
    (s) =>
      s.title.toLowerCase().includes(historySearchQuery.toLowerCase()) ||
      s.lastMessageSnippet.toLowerCase().includes(historySearchQuery.toLowerCase())
  );

  return (
    <aside
      className={cn(
        "relative flex flex-col h-full w-full lg:w-80 xl:w-96 shrink-0 rounded-xl border border-border bg-card p-3.5 shadow-xs overflow-hidden",
        className
      )}
    >
      {/* ─── Header: Navigation & Actions ─── */}
      <div className="flex items-center justify-between pb-2.5 border-b border-border/70 shrink-0">
        {isHistoryOpen ? (
          /* History View Header */
          <div className="flex items-center justify-between w-full">
            <button
              type="button"
              onClick={() => setIsHistoryOpen(false)}
              className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to Chat</span>
            </button>
            <button
              type="button"
              onClick={handleNewChat}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-medium transition-colors cursor-pointer shadow-2xs"
            >
              <Plus size={12} />
              <span>New Chat</span>
            </button>
          </div>
        ) : (
          /* Active Chat View Header */
          <>
            <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
              <div className="size-6 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                <Sparkles size={13} />
              </div>
              <div className="min-w-0 flex-1">
                {isEditingTitle ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveTitle();
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={editingTitleText}
                      onChange={(e) => setEditingTitleText(e.target.value)}
                      onBlur={() => void handleSaveTitle()}
                      autoFocus
                      className="h-6 w-full text-xs font-semibold bg-muted/60 text-foreground px-1.5 rounded border border-primary/50 outline-hidden"
                    />
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5 group">
                    <span
                      onClick={() => {
                        if (currentSessionId) {
                          setEditingTitleText(activeSessionTitle);
                          setIsEditingTitle(true);
                        }
                      }}
                      className="text-xs font-semibold tracking-tight text-foreground truncate cursor-pointer hover:text-primary transition-colors"
                      title="Click to rename conversation"
                    >
                      {activeSessionTitle}
                    </span>
                    {currentSessionId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTitleText(activeSessionTitle);
                          setIsEditingTitle(true);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-muted-foreground hover:text-foreground transition-opacity cursor-pointer"
                        title="Rename"
                      >
                        <Edit2 size={10} />
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      "size-1.5 rounded-full inline-block",
                      isResponding ? "bg-primary motion-safe:animate-ping" : "bg-success motion-safe:animate-pulse"
                    )}
                  />
                  <span className="font-mono text-xs ">
                    {isResponding ? "Generating..." : "Ready"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* New Chat Button */}
              <button
                type="button"
                onClick={handleNewChat}
                className="size-7 rounded-lg flex items-center justify-center bg-primary/20 text-primary hover:bg-primary/90 hover:text-primary-foreground transition-colors cursor-pointer"
                title="Start a new chat conversation"
              >
                <Plus size={13} />
              </button>

              {/* Chat History Drawer Toggle Button */}
              <button
                type="button"
                onClick={() => setIsHistoryOpen(true)}
                className="h-7 px-2 rounded-lg flex items-center gap-1.5 bg-muted/40 hover:bg-muted/70 text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-xs"
                title="View past chat history"
              >
                <History size={13} className="text-primary" />
                <span className="font-mono text-xs">{sessions.length}</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* ─── BODY: Chat History View OR Active Conversation View ─── */}
      {isHistoryOpen ? (
        /* History Sidebar View */
        <div className="flex-1 min-h-0 flex flex-col py-2.5 overflow-hidden">
          {/* Search History */}
          <div className="relative flex items-center mb-2.5 shrink-0">
            <Search size={12} className="absolute left-2.5 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={historySearchQuery}
              onChange={(e) => setHistorySearchQuery(e.target.value)}
              placeholder="Search chat history..."
              className="w-full h-7 pl-7 pr-2.5 text-xs rounded-lg border border-border/60 bg-muted/30 text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:border-primary/50 transition-colors"
            />
          </div>

          {/* History List */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5 overscroll-contain">
            {filteredSessions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-4 text-center text-muted-foreground">
                <MessageSquare size={20} className="mb-2 opacity-40 text-primary" />
                <p className="text-xs font-medium">No chat history yet</p>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="mt-2 text-xs text-primary hover:underline cursor-pointer"
                >
                  + Start your first conversation
                </button>
              </div>
            ) : (
              filteredSessions.map((s) => {
                const isActive = s.id === currentSessionId;
                return (
                  <div
                    key={s.id}
                    onClick={() => void loadSession(s.id)}
                    className={cn(
                      "group relative p-2.5 rounded-xl border transition-all cursor-pointer select-none",
                      isActive
                        ? "border-primary/70 bg-primary/15 dark:bg-primary/25 shadow-xs ring-1 ring-primary/30"
                        : "border-transparent hover:border-border/60 hover:bg-muted/40"
                    )}
                  >
                    <div className="flex items-start justify-between gap-1.5 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {isActive && (
                          <span className="size-1.5 rounded-full bg-primary dark:bg-primary shrink-0" />
                        )}
                        <h4
                          className={cn(
                            "text-xs font-semibold tracking-tight truncate flex-1",
                            isActive ? "text-primary dark:text-foreground" : "text-foreground"
                          )}
                        >
                          {s.title}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteSession(e, s.id)}
                        className={cn(
                          "opacity-0 group-hover:opacity-100 p-0.5 rounded transition-colors cursor-pointer shrink-0",
                          isActive
                            ? "text-muted-foreground hover:text-destructive dark:text-foreground dark:hover:text-destructive"
                            : "text-muted-foreground hover:text-destructive"
                        )}
                        title="Delete chat"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    {s.lastMessageSnippet && (
                      <p
                        className={cn(
                          "text-xs line-clamp-1 leading-snug",
                          isActive ? "text-foreground dark:text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {s.lastMessageSnippet}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 mt-2 text-xs font-mono">
                      <span className={isActive ? "text-muted-foreground dark:text-foreground" : "text-muted-foreground"}>
                        {s.updatedAt}
                      </span>
                      <span
                        className={cn(
                          "px-1.5 py-0.2 rounded font-sans",
                          isActive
                            ? "bg-primary/20 text-primary dark:bg-primary/30 dark:text-primary border border-primary/30 dark:border-primary/40 font-medium"
                            : "bg-muted/60 text-muted-foreground"
                        )}
                      >
                        {s.messageCount} msgs
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="pt-2 border-t border-border/70 shrink-0 flex items-center justify-between text-xs text-muted-foreground">
            <span>Click to switch chat</span>
            <span className="font-mono">{sessions.length} saved</span>
          </div>
        </div>
      ) : (
        /* Active Conversation View */
        <>
          {/* Quick Action: Generate Full Plan Document Banner */}
          <div className="pt-2 pb-1 shrink-0">
            <button
              type="button"
              onClick={handleGenerateFullPlanDoc}
              disabled={isResponding}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary hover:text-primary transition-all cursor-pointer shadow-2xs group disabled:opacity-50"
              title="Create a complete plan doc with Time Blocking, 5-Step Algorithm & First Principles"
            >
              <div className="flex items-center gap-1.5 text-left">
                <Sparkles size={12} className="text-primary group-hover:rotate-12 transition-transform" />
                <span className="text-xs font-semibold tracking-tight">Generate Full Plan Doc</span>
              </div>
              <ArrowRight size={12} className="opacity-70 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>

          {/* Messages Stream & Scroll Area */}
          <div className="flex-1 min-h-0 overflow-y-auto py-2 space-y-3 pr-1 text-xs overscroll-contain">
            {isLoadingSession ? (
              <div className="h-full flex flex-col items-center justify-center p-4 text-muted-foreground text-xs">
                <Sparkles size={16} className="motion-safe:animate-spin text-primary mb-2" />
                <span>Loading conversation...</span>
              </div>
            ) : messages.length === 0 ? (
              /* Empty State: Mentor introduction & 3 framework cards */
              <div className="h-full flex flex-col items-center justify-center p-3 text-center">
                <div className="size-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-2">
                  <Sparkles size={17} />
                </div>
                <p className="text-[13px] font-semibold text-foreground">Your Plan Mentor</p>
                <p className="text-xs text-muted-foreground mt-0.5 max-w-[240px] leading-relaxed">
                  Hey! What session are we prepping for? Chat with me about your setups or generate a full disciplined plan doc.
                </p>

                {/* Framework Action Buttons */}
                <div className="mt-3.5 w-full space-y-1.5 text-left">
                  <span className="text-xs font-semibold text-muted-foreground  block px-1">
                    Core Philosophies
                  </span>
                  {frameworkPrompts.map((fp) => {
                    const Icon = fp.icon;
                    return (
                      <button
                        key={fp.label}
                        type="button"
                        onClick={() => handleSend(fp.prompt)}
                        className="w-full flex items-center gap-2 p-2 rounded-xl border border-border/60 hover:border-primary/40 bg-muted/20 hover:bg-muted/40 text-left transition-all cursor-pointer group"
                      >
                        <div className="size-5 rounded-md bg-primary/10 flex items-center justify-center text-primary shrink-0">
                          <Icon size={11} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-foreground group-hover:text-primary truncate">
                            {fp.label}
                          </p>
                          <p className="text-xs text-muted-foreground truncate leading-tight">
                            {fp.prompt}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Conversation Thread */
              <>
                {messages.map((message) => {
                  const isUser = message.role === "user";

                  if (isUser) {
                    return (
                      <div key={message.id} className="flex flex-col items-end gap-1">
                        <div className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
                          <span>You</span>
                          <span>•</span>
                          <span className="font-mono">{message.createdAt}</span>
                        </div>
                        <div className="relative max-w-[85%] rounded-xl rounded-tr-xs border border-border bg-secondary p-2.5 text-sm leading-relaxed text-foreground shadow-xs select-text">
                          <RichChatMessage content={message.content} isUser />
                        </div>
                      </div>
                    );
                  }

                  // AI response with Rich Text
                  return (
                    <div key={message.id} className="group w-full flex flex-col gap-1.5 py-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="flex items-center gap-1 text-primary font-medium">
                          <Sparkles size={11} /> Copilot
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono">{message.createdAt}</span>
                          <button
                            type="button"
                            onClick={() => copyMessage(message.id, message.content)}
                            className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                            title="Copy response"
                          >
                            {copiedId === message.id ? (
                              <Check size={11} className="text-success" />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Rich Text Rendered Content */}
                      {message.isError ? (
                        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                          {message.content}
                        </div>
                      ) : (
                        <RichChatMessage content={message.content} />
                      )}

                      {/* Render Created Plan Card if this message created a DB plan */}
                      {message.createdPlan && (
                        <div className="mt-2 p-3 rounded-xl border border-primary/35 bg-primary/10 backdrop-blur-xs flex flex-col gap-2 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="flex size-5 items-center justify-center rounded-full bg-success/15 text-success">
                                <Check size={11} />
                              </span>
                              <span className="text-xs font-semibold text-primary">
                                Saved to Database
                              </span>
                            </div>
                            {message.createdPlan.sessionTag ? (
                              <span className="rounded bg-primary/20 px-1.5 py-0.5 text-xs font-mono text-primary  truncate max-w-[120px]">
                                {message.createdPlan.sessionTag}
                              </span>
                            ) : null}
                          </div>

                          <div>
                            <h5 className="text-xs font-semibold text-foreground">
                              {message.createdPlan.title}
                            </h5>
                            {message.createdPlan.summary && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5 leading-tight">
                                {message.createdPlan.summary}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onPlanCreated?.(message.createdPlan!)}
                            className="mt-0.5 flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-medium transition-colors shadow-2xs cursor-pointer"
                          >
                            <FileText size={12} />
                            <span>Open &amp; Edit Plan Document</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Responding / Thinking State */}
                {isResponding && (
                  <div className="w-full flex flex-col items-start gap-1 py-1">
                    <div className="flex items-center gap-1 text-xs text-primary font-medium">
                      <Sparkles size={10} className="motion-safe:animate-spin" /> Copilot is typing...
                    </div>
                    <div className="flex items-center gap-1.5 py-1 text-muted-foreground">
                      <span className="size-1.5 rounded-full bg-primary motion-safe:animate-bounce [animation-delay:-0.2s]" />
                      <span className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-bounce [animation-delay:-0.1s]" />
                      <span className="size-1.5 rounded-full bg-primary/40 motion-safe:animate-bounce" />
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {/* Floating Prompt Input Bar with Rich Text Formatting Toolbar */}
          <div className="pt-2 border-t border-border/70 mt-auto shrink-0 flex flex-col gap-1.5">
            {/* Quick formatting ribbon */}
            <div className="flex items-center justify-between px-1 text-muted-foreground">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => insertFormatting("**", "**")}
                  className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Bold (**text**)"
                >
                  <BoldIcon size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("*", "*")}
                  className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Italic (*text*)"
                >
                  <ItalicIcon size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("`", "`")}
                  className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Inline Code (`code`)"
                >
                  <CodeIcon size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("• ")}
                  className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Bullet list (• )"
                >
                  <ListIcon size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("- [ ] ")}
                  className="p-1 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Checklist task (- [ ] )"
                >
                  <CheckSquare size={12} />
                </button>
              </div>

              {/* Quick asset tags */}
              <div className="flex items-center gap-1">
                {["NQ", "ES", "EUR/USD"].map((ticker) => (
                  <button
                    key={ticker}
                    type="button"
                    onClick={() => insertFormatting(`${ticker} `)}
                    className="px-1.5 py-0.5 rounded bg-muted/40 hover:bg-primary/20 hover:text-primary text-xs font-mono text-muted-foreground transition-colors cursor-pointer"
                    title={`Insert ${ticker}`}
                  >
                    {ticker}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="relative flex items-end rounded-xl border border-border/70 bg-muted/30 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/30 transition-all p-1"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={handleInputResize}
                onKeyDown={handleKeyDown}
                disabled={isResponding}
                placeholder="Chat with mentor or format setups..."
                className="w-full resize-none bg-transparent px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden max-h-28 overflow-y-auto leading-relaxed"
              />
              <button
                type="submit"
                disabled={!input.trim() || isResponding}
                className="size-7 rounded-lg shrink-0 flex items-center justify-center bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-30 disabled:hover:bg-primary transition-all cursor-pointer mb-0.5 mr-0.5 shadow-2xs"
                title="Send message"
              >
                <ArrowUp size={14} />
              </button>
            </form>

            <div className="flex items-center justify-between text-xs text-muted-foreground px-1 font-mono">
              <span>Shift+Enter for newline</span>
              <span>Saved in Database</span>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
