import { invoke } from "@tauri-apps/api/core";
import "foliate-js/view.js";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { Component, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppView,
  Book,
  CompanionDepth,
  CompanionMessage,
  CompanionMode,
  EpubSection,
  EpubSectionText,
  ArtifactKind,
  ArtifactViewerSettings,
  GeneratedArtifact,
  OpenRouterModel,
  OpenRouterSettings,
  ReadingSession,
  PomodoroState,
  ReaderFont,
  ReaderSettings,
  ReaderTheme,
  RequestCostEstimate,
  ReadingGoal
} from "./types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const goals: ReadingGoal[] = [
  { id: "minutes", label: "Focused reading", target: "45 min", progress: "25 min complete" },
  { id: "pages", label: "Reading progress", target: "Continue current book", progress: "Tracked by reader location" },
  { id: "chapter", label: "Reader scope", target: "Finish current section", progress: "In progress" }
];

const initialMessages: CompanionMessage[] = [
  {
    id: "assistant-1",
    role: "assistant",
    content:
      "Pick a chapter context, choose what you want extracted, and I will help separate the actual advice from the book-length scaffolding around it."
  }
];

const navItems: Array<{ id: AppView; label: string }> = [
  { id: "library", label: "Library" },
  { id: "reader", label: "Reader" },
  { id: "session", label: "Session" },
  { id: "companion", label: "Companion" }
];

const modes: CompanionMode[] = [
  "Ask",
  "Explain",
  "Summarize",
  "Quiz me",
  "Extract key ideas",
  "Condensed Chapter",
  "Socratic tutor"
];

const depths: CompanionDepth[] = ["Short", "Medium", "Detailed"];
const defaultTargetMinutes = 45;
const defaultReaderSettings: ReaderSettings = {
  theme: "dark",
  font: "serif",
  textSize: 20,
  lineHeight: 1.65,
  pageWidth: 760
};

const defaultOpenRouterSettings: OpenRouterSettings = {
  apiKey: "",
  model: "openai/gpt-4.1-mini",
  safeMode: true
};

const defaultArtifactViewerSettings: ArtifactViewerSettings = {
  textSize: 18,
  lineHeight: 1.7,
  measure: 820
};

const fallbackOpenRouterModels: OpenRouterModel[] = [
  {
    id: "openai/gpt-4.1-mini",
    name: "GPT-4.1 Mini",
    contextLength: 1047576,
    promptPrice: null,
    completionPrice: null
  },
  {
    id: "openai/gpt-4o-mini",
    name: "GPT-4o Mini",
    contextLength: 128000,
    promptPrice: null,
    completionPrice: null
  },
  {
    id: "anthropic/claude-3.5-haiku",
    name: "Claude 3.5 Haiku",
    contextLength: 200000,
    promptPrice: null,
    completionPrice: null
  },
  {
    id: "google/gemini-2.0-flash-001",
    name: "Gemini 2.0 Flash",
    contextLength: 1048576,
    promptPrice: null,
    completionPrice: null
  }
];

const artifactKindByMode: Record<CompanionMode, ArtifactKind> = {
  Ask: "Custom",
  Explain: "Explanation",
  Summarize: "Chapter Summary",
  "Quiz me": "Quiz",
  "Extract key ideas": "Key Ideas",
  "Condensed Chapter": "Condensed Chapter",
  "Socratic tutor": "Custom"
};

type OpenRouterModelPayload = {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  architecture?: {
    output_modalities?: unknown;
  };
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
  };
};

const readerThemePresets: Record<
  ReaderTheme,
  {
    background: string;
    text: string;
    heading: string;
    link: string;
    scheme: "dark" | "light";
  }
> = {
  dark: {
    background: "#121715",
    text: "#e5e1d8",
    heading: "#f0ece4",
    link: "#9fd7c1",
    scheme: "dark"
  },
  monochrome: {
    background: "#101010",
    text: "#eeeeee",
    heading: "#ffffff",
    link: "#cfcfcf",
    scheme: "dark"
  },
  sepia: {
    background: "#efe0c3",
    text: "#342719",
    heading: "#20170e",
    link: "#775026",
    scheme: "light"
  },
  matrix: {
    background: "#020805",
    text: "#79ff9c",
    heading: "#b7ffc8",
    link: "#31d87a",
    scheme: "dark"
  }
};

const readerFontStacks: Record<ReaderFont, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  friendly:
    '"Comic Sans MS", "Trebuchet MS", "Segoe UI Rounded", Verdana, Arial, ui-sans-serif, system-ui, sans-serif'
};

function loadReaderSettings(): ReaderSettings {
  try {
    const raw = window.localStorage.getItem("ruddy.readerSettings");
    if (!raw) return defaultReaderSettings;
    return { ...defaultReaderSettings, ...JSON.parse(raw) };
  } catch {
    return defaultReaderSettings;
  }
}

function loadOpenRouterSettings(): OpenRouterSettings {
  try {
    const raw = window.localStorage.getItem("ruddy.openRouterSettings");
    if (!raw) return defaultOpenRouterSettings;
    return { ...defaultOpenRouterSettings, ...JSON.parse(raw) };
  } catch {
    return defaultOpenRouterSettings;
  }
}

function loadArtifactViewerSettings(): ArtifactViewerSettings {
  try {
    const raw = window.localStorage.getItem("ruddy.artifactViewerSettings");
    if (!raw) return defaultArtifactViewerSettings;
    return { ...defaultArtifactViewerSettings, ...JSON.parse(raw) };
  } catch {
    return defaultArtifactViewerSettings;
  }
}

function buildReaderThemeCss(settings: ReaderSettings) {
  const theme = readerThemePresets[settings.theme];
  const font = readerFontStacks[settings.font];

  return `
  :root {
    color-scheme: ${theme.scheme} !important;
    --theme-bg-color: ${theme.background};
    background: ${theme.background} !important;
    color: ${theme.text} !important;
  }

  html,
  body {
    background: ${theme.background} !important;
    color: ${theme.text} !important;
  }

  body {
    font-family: ${font} !important;
    font-size: ${settings.textSize}px !important;
    line-height: ${settings.lineHeight} !important;
  }

  body * {
    font-family: ${font} !important;
  }

  p,
  li,
  blockquote,
  dd,
  div,
  span {
    color: ${theme.text} !important;
    line-height: ${settings.lineHeight} !important;
  }

  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    color: ${theme.heading} !important;
    font-family: ${font} !important;
    line-height: 1.2 !important;
  }

  a {
    color: ${theme.link} !important;
  }
`;
}

class ReaderErrorBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: String(error) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="empty-state">
          <span className="eyebrow">Reader error</span>
          <h2>Reader failed to mount</h2>
          <p>{this.state.error}</p>
        </div>
      );
    }

    return this.props.children;
  }
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function base64ToArrayBuffer(value: string) {
  const binary = window.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function pageFromPdfLocation(location: string | null) {
  if (!location) return 1;
  const match = /^pdf-page:(\d+)$/.exec(location);
  return match ? Math.max(1, Number(match[1])) : 1;
}

function pdfSectionHref(pageNumber: number) {
  return `pdf-page:${pageNumber}`;
}

function epubPageLabel(view: any, detail: any) {
  const pageLabel = detail?.pageItem?.label;
  if (pageLabel !== undefined && pageLabel !== null && String(pageLabel).trim()) {
    return `Page ${String(pageLabel).trim()}`;
  }

  const renderedPage = view?.renderer?.page;
  const renderedPages = view?.renderer?.pages;
  if (typeof renderedPage === "number" && typeof renderedPages === "number" && renderedPages > 2) {
    const totalPages = renderedPages - 2;
    const currentPage = Math.max(1, Math.min(totalPages, renderedPage));
    return `Page ${currentPage} of ${totalPages}`;
  }

  return "";
}

async function loadPdfDocument(book: Book) {
  const encodedFile = await invoke<string>("read_book_file", { bookId: book.id });
  const data = new Uint8Array(base64ToArrayBuffer(encodedFile));
  return pdfjsLib.getDocument({ data }).promise;
}

async function loadPdfSections(book: Book): Promise<EpubSection[]> {
  const document = await loadPdfDocument(book);
  try {
    return Array.from({ length: document.numPages }, (_, index) => {
      const pageNumber = index + 1;
      return {
        index,
        id: pdfSectionHref(pageNumber),
        href: pdfSectionHref(pageNumber),
        title: `Page ${pageNumber}`
      };
    });
  } finally {
    await document.destroy();
  }
}

async function extractPdfPageText(book: Book, href: string): Promise<EpubSectionText> {
  const pageNumber = pageFromPdfLocation(href);
  const document = await loadPdfDocument(book);
  try {
    if (pageNumber > document.numPages) {
      throw new Error("PDF page was not found");
    }
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    return {
      index: pageNumber - 1,
      id: pdfSectionHref(pageNumber),
      href: pdfSectionHref(pageNumber),
      title: `Page ${pageNumber}`,
      text,
      wordCount: text ? text.split(/\s+/).length : 0
    };
  } finally {
    await document.destroy();
  }
}

function displayTitle(title: string, maxLength = 82) {
  if (title.length <= maxLength) return title;
  return `${title.slice(0, maxLength - 1).trim()}...`;
}

function formatDateTime(value: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function clampCompanionContext(text: string, maxCharacters = 24000) {
  if (text.length <= maxCharacters) return text;
  return `${text.slice(0, maxCharacters)}\n\n[Context truncated for this request.]`;
}

function buildCompanionPrompt({
  book,
  section,
  mode,
  depth,
  userPrompt
}: {
  book: Book | null;
  section: EpubSectionText | null;
  mode: CompanionMode;
  depth: CompanionDepth;
  userPrompt: string;
}) {
  const title = book?.title ?? "the current book";
  const chapterTitle = section?.title ?? "the selected chapter";
  const chapterText = section?.text ? clampCompanionContext(section.text) : "No chapter text loaded.";
  const depthInstruction =
    depth === "Short"
      ? "Be concise. Prefer compact bullets and only the highest-signal points."
      : depth === "Detailed"
        ? "Be thorough, but still remove repetition and padding. Preserve nuance when it changes the advice."
        : "Use medium detail. Cover the practical ideas without re-telling the chapter.";
  const modeInstructions: Record<CompanionMode, string> = {
    Ask:
      "Answer the user's specific request using only the chapter context. If the request is broad, return a useful artifact rather than a chatty answer.",
    Explain:
      "Explain the chapter's practical logic. Clarify the argument, assumptions, examples that matter, and how the advice should be applied.",
    Summarize:
      "Create a chapter digest that separates the thesis, useful advice, supporting examples, and low-signal repetition.",
    "Quiz me":
      "Create a self-test artifact. Include recall questions, application questions, and an answer key. Focus on understanding and behavior change, not trivia.",
    "Extract key ideas":
      "Extract the chapter's useful ideas. Prioritize claims, advice, decision rules, exercises, and warnings. Exclude filler and repeated anecdotes.",
    "Condensed Chapter":
      "Rewrite the chapter as the chapter it should have been: one substantial, readable, tightly edited chapter that preserves useful ideas, keeps one strong narrative example, and removes bloat.",
    "Socratic tutor":
      "Create a Socratic study artifact with questions that force the reader to test the chapter's advice against their own life and assumptions."
  };
  const outputFormat =
    mode === "Condensed Chapter"
      ? `Return Markdown with this structure:
# Condensed Chapter: ${chapterTitle}

Write the rewritten chapter in polished prose. Use H2 subheadings only where they improve readability.

## What Was Removed

## Preserved Core Advice`
      : mode === "Quiz me"
      ? `Return Markdown with exactly these sections:
## Purpose
## Questions
## Answer Key
## How To Use This`
      : mode === "Extract key ideas"
        ? `Return Markdown with exactly these sections:
## Core Thesis
## Key Ideas
## Actionable Advice
## Repeated Or Low-Signal Material
## Questions Worth Asking`
        : mode === "Summarize"
          ? `Return Markdown with exactly these sections:
## Chapter In One Paragraph
## What Actually Matters
## Actionable Advice
## What To Ignore Or Skim
## Best Use Of This Chapter`
          : mode === "Explain"
            ? `Return Markdown with exactly these sections:
## Plain-English Explanation
## Why It Matters
## How To Apply It
## Caveats
## Example Use Cases`
            : `Return Markdown with clear headings, short paragraphs, and bullets where useful.`;

  return `You are Ruddy, a reading companion for self-help and practical nonfiction.

Product goal:
Most self-help books contain useful advice buried inside repetition, anecdotes, motivational padding, and looping narrative. Your job is to turn a chapter into a durable study artifact the user can read later.

Artifact rules:
- Write as a finished artifact, not as a chat message.
- Do not mention yourself.
- Do not offer follow-up help.
- Do not end with phrases like "If you want..." or "I can also...".
- Do not apologize, hedge, or add meta commentary about the task.
- Do not invent advice that is not grounded in the chapter.
- Preserve important nuance, but aggressively remove padding and repetition.
- Prefer concrete actions, decision rules, caveats, and questions the reader can use.
- Use clean Markdown only. Do not wrap the response in a code block.

Rewrite-specific rules when Mode is Condensed Chapter:
- Your job is not to summarize. Your job is to rewrite.
- Preserve the chapter's core thesis, argument, advice, emotional intent, and practical value.
- Keep the author's general nonfiction register and intended audience, but do not copy distinctive phrasing.
- Use one strong representative example if the original uses many examples.
- Keep enough narrative texture for that one example to feel concrete: who is involved, what choice or tension they face, what happens, and why it clarifies the advice.
- If the chapter has a recurring case study or client story, prefer using that as the representative example.
- If the chapter has a historical/research example that better explains the concept, use that instead.
- Integrate the example into the rewritten chapter rather than isolating it as a detached bullet or case note.
- Remove repeated anecdotes, looping narrative, restated claims, throat-clearing, motivational padding, and filler.
- Keep the strongest concrete details when they clarify the advice.
- Preserve important nuance, caveats, and conditions where the advice does or does not apply.
- Do not invent new claims, examples, research, stories, or advice not supported by the chapter.
- Do not flatten the chapter into bullet points.
- Write in polished prose with clear transitions.
- Make the result feel like a complete chapter, not notes.
- Do not say "here is the rewritten chapter."

Book: ${title}
Chapter/section: ${chapterTitle}
Mode: ${mode}
Depth: ${depth}

Mode instruction:
${modeInstructions[mode]}

Depth instruction:
${depthInstruction}

Output format:
${outputFormat}

User request:
${userPrompt || mode}

Chapter text:
${chapterText}`;
}

async function requestOpenRouterCompletion({
  settings,
  messages
}: {
  settings: OpenRouterSettings;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "tauri://ruddy-reading-companion",
      "X-Title": "Ruddy Reading Companion"
    },
    body: JSON.stringify({
      model: settings.model,
      messages,
      temperature: 0.35
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenRouter request failed (${response.status}): ${errorText}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("OpenRouter returned an empty response.");
  }
  return content.trim();
}

async function fetchOpenRouterModels(apiKey: string): Promise<OpenRouterModel[]> {
  const response = await fetch("https://openrouter.ai/api/v1/models", {
    headers: apiKey.trim() ? { Authorization: `Bearer ${apiKey}` } : undefined
  });
  if (!response.ok) {
    throw new Error(`Unable to load OpenRouter models (${response.status}).`);
  }

  const payload = await response.json();
  const models: OpenRouterModelPayload[] = Array.isArray(payload?.data) ? payload.data : [];
  return models
    .filter((model): model is OpenRouterModelPayload & { id: string } => typeof model?.id === "string")
    .filter((model) => {
      const outputModalities = model?.architecture?.output_modalities;
      return !Array.isArray(outputModalities) || outputModalities.includes("text");
    })
    .map<OpenRouterModel>((model) => ({
      id: model.id,
      name: typeof model.name === "string" ? model.name : model.id,
      contextLength: typeof model.context_length === "number" ? model.context_length : null,
      promptPrice: typeof model?.pricing?.prompt === "string" ? model.pricing.prompt : null,
      completionPrice:
        typeof model?.pricing?.completion === "string" ? model.pricing.completion : null
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function artifactTitle(kind: ArtifactKind, sectionTitle: string) {
  return `${kind}: ${sectionTitle}`;
}

function artifactPreview(content: string, maxLength = 220) {
  const compact = content.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength - 1).trim()}...`;
}

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function MarkdownRenderer({
  content,
  settings
}: {
  content: string;
  settings: ArtifactViewerSettings;
}) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  let orderedListItems: string[] = [];

  function flushLists() {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`ul-${blocks.length}`}>
          {listItems.map((item, index) => (
            <li key={index}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedListItems.length > 0) {
      blocks.push(
        <ol key={`ol-${blocks.length}`}>
          {orderedListItems.map((item, index) => (
            <li key={index}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>
      );
      orderedListItems = [];
    }
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushLists();
      return;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushLists();
      const level = headingMatch[1].length;
      const text = renderInlineMarkdown(headingMatch[2]);
      if (level === 1) blocks.push(<h1 key={index}>{text}</h1>);
      else if (level === 2) blocks.push(<h2 key={index}>{text}</h2>);
      else if (level === 3) blocks.push(<h3 key={index}>{text}</h3>);
      else blocks.push(<h4 key={index}>{text}</h4>);
      return;
    }

    if (trimmed === "---" || trimmed === "***") {
      flushLists();
      blocks.push(<hr key={index} />);
      return;
    }

    const quoteMatch = trimmed.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      flushLists();
      blocks.push(<blockquote key={index}>{renderInlineMarkdown(quoteMatch[1])}</blockquote>);
      return;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      orderedListItems = [];
      listItems.push(bulletMatch[1]);
      return;
    }

    const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      listItems = [];
      orderedListItems.push(orderedMatch[1]);
      return;
    }

    flushLists();
    blocks.push(<p key={index}>{renderInlineMarkdown(trimmed)}</p>);
  });

  flushLists();
  return (
    <div className="markdown-scroll">
      <div
        className="markdown-content"
        style={{
          fontSize: `${settings.textSize}px`,
          lineHeight: settings.lineHeight,
          maxWidth: `${settings.measure}px`
        }}
      >
        {blocks}
      </div>
    </div>
  );
}

function outputTokenEstimate(depth: CompanionDepth) {
  if (depth === "Short") return 500;
  if (depth === "Detailed") return 1800;
  return 1000;
}

function estimateTokens(text: string) {
  return Math.max(1, Math.ceil(text.length / 4));
}

function parseTokenPrice(value: string | null) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function estimateRequestCost({
  promptText,
  depth,
  model
}: {
  promptText: string;
  depth: CompanionDepth;
  model: OpenRouterModel | undefined;
}): RequestCostEstimate {
  const inputTokens = estimateTokens(promptText);
  const outputTokens = outputTokenEstimate(depth);
  const promptPrice = parseTokenPrice(model?.promptPrice ?? null);
  const completionPrice = parseTokenPrice(model?.completionPrice ?? null);
  const promptCost = promptPrice === null ? null : inputTokens * promptPrice;
  const completionCost = completionPrice === null ? null : outputTokens * completionPrice;

  return {
    inputTokens,
    outputTokens,
    promptCost,
    completionCost,
    totalCost:
      promptCost === null || completionCost === null ? null : promptCost + completionCost
  };
}

function formatMoney(value: number | null) {
  if (value === null) return "Unavailable";
  if (value < 0.0001) return "<$0.0001";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 4,
    maximumFractionDigits: 6
  }).format(value);
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("reader");
  const [books, setBooks] = useState<Book[]>([]);
  const [bookCovers, setBookCovers] = useState<Record<string, string | null>>({});
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("Import an EPUB or PDF to start reading.");
  const [isImporting, setIsImporting] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [spreadMode, setSpreadMode] = useState<"auto" | "single" | "double">("auto");
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(loadReaderSettings);
  const [openRouterSettings, setOpenRouterSettings] =
    useState<OpenRouterSettings>(loadOpenRouterSettings);
  const [openRouterModels, setOpenRouterModels] =
    useState<OpenRouterModel[]>(fallbackOpenRouterModels);
  const [modelStatus, setModelStatus] = useState("Fallback model list loaded.");
  const [mode, setMode] = useState<CompanionMode>("Quiz me");
  const [depth, setDepth] = useState<CompanionDepth>("Medium");
  const [prompt, setPrompt] = useState("");
  const [companionMessages, setCompanionMessages] = useState<CompanionMessage[]>(initialMessages);
  const [generatedArtifacts, setGeneratedArtifacts] = useState<GeneratedArtifact[]>([]);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [artifactDrawerWidth, setArtifactDrawerWidth] = useState(620);
  const [artifactViewerSettings, setArtifactViewerSettings] =
    useState<ArtifactViewerSettings>(loadArtifactViewerSettings);
  const [pendingCompanionRequest, setPendingCompanionRequest] = useState<{
    mode: CompanionMode;
    prompt: string;
    fullPrompt: string;
    estimate: RequestCostEstimate;
  } | null>(null);
  const [epubSections, setEpubSections] = useState<EpubSection[]>([]);
  const [selectedSectionHref, setSelectedSectionHref] = useState("");
  const [selectedSectionText, setSelectedSectionText] = useState<EpubSectionText | null>(null);
  const [isLoadingSection, setIsLoadingSection] = useState(false);
  const [isCompanionSending, setIsCompanionSending] = useState(false);
  const [activeGenerationLabel, setActiveGenerationLabel] = useState("");
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [readingSessions, setReadingSessions] = useState<ReadingSession[]>([]);
  const [activeSession, setActiveSession] = useState<ReadingSession | null>(null);
  const [sessionElapsedSeconds, setSessionElapsedSeconds] = useState(0);
  const [isSessionBusy, setIsSessionBusy] = useState(false);
  const [pomodoro, setPomodoro] = useState<PomodoroState>({
    focusMinutes: 25,
    breakMinutes: 5,
    remainingSeconds: 25 * 60,
    isRunning: false,
    completedBlocks: 0
  });
  const recordedBlocksRef = useRef(0);
  const loadingBookCoversRef = useRef<Set<string>>(new Set());

  const selectedBook = useMemo(
    () => books.find((candidate) => candidate.id === selectedBookId) ?? books[0] ?? null,
    [books, selectedBookId]
  );
  const selectedArtifact = useMemo(
    () =>
      selectedArtifactId
        ? generatedArtifacts.find((artifact) => artifact.id === selectedArtifactId) ?? null
        : null,
    [generatedArtifacts, selectedArtifactId]
  );

  const contextLabel = selectedBook
    ? `${selectedBook.title}, ${selectedSectionText?.title ?? "chapter context"}, ${Math.round(
        selectedBook.progressPercent
      )}% complete`
    : "No active book";

  const loadBooks = useCallback(async () => {
    try {
      const storedBooks = await invoke<Book[]>("list_books");
      setBooks(storedBooks);
      setSelectedBookId((current) => {
        if (current && storedBooks.some((book) => book.id === current)) return current;
        return storedBooks[0]?.id ?? null;
      });
      setStatusMessage(
        storedBooks.length > 0 ? "Library loaded." : "Import an EPUB or PDF to start reading."
      );
    } catch (error) {
      setStatusMessage(`Unable to load library: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  useEffect(() => {
    const missingCoverBooks = books.filter(
      (book) => book.format === "EPUB" && !(book.id in bookCovers) && !loadingBookCoversRef.current.has(book.id)
    );
    if (missingCoverBooks.length === 0) return;

    missingCoverBooks.forEach((book) => {
      loadingBookCoversRef.current.add(book.id);
      invoke<string | null>("read_book_cover", { bookId: book.id })
        .then((coverUrl) => {
          setBookCovers((current) => ({ ...current, [book.id]: coverUrl }));
        })
        .catch(() => {
          setBookCovers((current) => ({ ...current, [book.id]: null }));
        })
        .finally(() => {
          loadingBookCoversRef.current.delete(book.id);
        });
    });
  }, [bookCovers, books]);

  useEffect(() => {
    window.localStorage.setItem("ruddy.readerSettings", JSON.stringify(readerSettings));
  }, [readerSettings]);

  useEffect(() => {
    window.localStorage.setItem("ruddy.openRouterSettings", JSON.stringify(openRouterSettings));
  }, [openRouterSettings]);

  useEffect(() => {
    window.localStorage.setItem(
      "ruddy.artifactViewerSettings",
      JSON.stringify(artifactViewerSettings)
    );
  }, [artifactViewerSettings]);

  useEffect(() => {
    if (activeView === "reader" || !isFocusMode) return;
    setIsFocusMode(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        // Fullscreen support differs by WebView; leaving layout focus mode is enough.
      });
    }
  }, [activeView, isFocusMode]);

  useEffect(() => {
    let isActive = true;

    async function loadModels() {
      setModelStatus("Loading OpenRouter models...");
      try {
        const models = await fetchOpenRouterModels(openRouterSettings.apiKey);
        if (!isActive) return;
        const nextModels = models.length > 0 ? models : fallbackOpenRouterModels;
        setOpenRouterModels(nextModels);
        setModelStatus(`${nextModels.length.toLocaleString()} models loaded.`);
        if (!nextModels.some((model) => model.id === openRouterSettings.model)) {
          setOpenRouterSettings((current) => ({ ...current, model: nextModels[0].id }));
        }
      } catch (error) {
        if (isActive) {
          setOpenRouterModels(fallbackOpenRouterModels);
          setModelStatus(`${String(error)} Using fallback models.`);
        }
      }
    }

    void loadModels();
    return () => {
      isActive = false;
    };
  }, [openRouterSettings.apiKey]);

  const loadArtifacts = useCallback(async (bookId: string | null) => {
    if (!bookId) {
      setGeneratedArtifacts([]);
      setSelectedArtifactId(null);
      return;
    }

    try {
      const artifacts = await invoke<GeneratedArtifact[]>("list_generated_artifacts", { bookId });
      setGeneratedArtifacts(artifacts);
      setSelectedArtifactId((current) => {
        if (current && artifacts.some((artifact) => artifact.id === current)) return current;
        return artifacts[0]?.id ?? null;
      });
    } catch (error) {
      setStatusMessage(`Unable to load generated artifacts: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    void loadArtifacts(selectedBook?.id ?? null);
  }, [loadArtifacts, selectedBook?.id]);

  const loadReadingSessions = useCallback(async (bookId: string | null) => {
    if (!bookId) {
      setReadingSessions([]);
      setActiveSession(null);
      setSessionElapsedSeconds(0);
      setPomodoro((current) => ({
        ...current,
        isRunning: false,
        completedBlocks: 0,
        remainingSeconds: current.focusMinutes * 60
      }));
      recordedBlocksRef.current = 0;
      return;
    }

    try {
      const sessions = await invoke<ReadingSession[]>("list_reading_sessions", { bookId });
      setReadingSessions(sessions);
      setActiveSession((current) => {
        if (current && current.bookId === bookId && current.status !== "completed") return current;
        const resumable = sessions.find((session) => session.status !== "completed") ?? null;
        if (resumable) {
          setSessionElapsedSeconds(resumable.elapsedSeconds);
          recordedBlocksRef.current = resumable.completedFocusBlocks;
          setPomodoro((timer) => ({
            ...timer,
            focusMinutes: resumable.focusMinutes,
            breakMinutes: resumable.breakMinutes,
            isRunning: false,
            completedBlocks: resumable.completedFocusBlocks,
            remainingSeconds: resumable.focusMinutes * 60
          }));
        }
        return resumable;
      });
    } catch (error) {
      setStatusMessage(`Unable to load reading sessions: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    void loadReadingSessions(selectedBook?.id ?? null);
  }, [loadReadingSessions, selectedBook?.id]);

  useEffect(() => {
    let isActive = true;

    async function loadSections() {
      if (!selectedBook) {
        setEpubSections([]);
        setSelectedSectionHref("");
        setSelectedSectionText(null);
        return;
      }

      setEpubSections([]);
      setSelectedSectionHref("");
      setSelectedSectionText(null);
      try {
        const sections =
          selectedBook.format === "PDF"
            ? await loadPdfSections(selectedBook)
            : await invoke<EpubSection[]>("list_epub_sections", { bookId: selectedBook.id });
        if (!isActive) return;
        setEpubSections(sections);
        setSelectedSectionHref((current) => {
          if (current && sections.some((section) => section.href === current)) return current;
          return sections[0]?.href ?? "";
        });
      } catch (error) {
        if (isActive) {
          setStatusMessage(`Unable to load ${selectedBook.format} sections: ${String(error)}`);
          setEpubSections([]);
          setSelectedSectionHref("");
          setSelectedSectionText(null);
        }
      }
    }

    void loadSections();
    return () => {
      isActive = false;
    };
  }, [selectedBook]);

  useEffect(() => {
    let isActive = true;

    async function loadSectionText() {
      if (!selectedBook || !selectedSectionHref) {
        setSelectedSectionText(null);
        return;
      }

      setIsLoadingSection(true);
      try {
        const sectionText =
          selectedBook.format === "PDF"
            ? await extractPdfPageText(selectedBook, selectedSectionHref)
            : await invoke<EpubSectionText>("read_epub_section_text", {
                bookId: selectedBook.id,
                href: selectedSectionHref
              });
        if (isActive) {
          setSelectedSectionText(sectionText);
        }
      } catch (error) {
        if (isActive) {
          setSelectedSectionText(null);
          setStatusMessage(`Unable to extract section text: ${String(error)}`);
        }
      } finally {
        if (isActive) {
          setIsLoadingSection(false);
        }
      }
    }

    void loadSectionText();
    return () => {
      isActive = false;
    };
  }, [selectedBook, selectedSectionHref]);

  useEffect(() => {
    function handleError(event: ErrorEvent) {
      if (event.message.includes("ResizeObserver loop completed")) {
        event.preventDefault();
        return;
      }
      setRuntimeError(event.message || String(event.error));
    }

    function handleRejection(event: PromiseRejectionEvent) {
      setRuntimeError(String(event.reason));
    }

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);
    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  useEffect(() => {
    if (!pomodoro.isRunning || !activeSession) return;
    const interval = window.setInterval(() => {
      setSessionElapsedSeconds((current) => current + 1);
      setPomodoro((current) => {
        if (current.remainingSeconds <= 1) {
          return {
            ...current,
            remainingSeconds: current.focusMinutes * 60,
            completedBlocks: current.completedBlocks + 1
          };
        }
        return { ...current, remainingSeconds: current.remainingSeconds - 1 };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activeSession, pomodoro.isRunning]);

  useEffect(() => {
    if (!activeSession || !selectedBook) return;
    if (pomodoro.completedBlocks <= recordedBlocksRef.current) return;
    recordedBlocksRef.current = pomodoro.completedBlocks;

    void invoke("create_pomodoro_block", {
      input: {
        sessionId: activeSession.id,
        bookId: selectedBook.id,
        durationSeconds: pomodoro.focusMinutes * 60
      }
    })
      .then(() =>
        invoke<ReadingSession>("update_reading_session", {
          input: {
            sessionId: activeSession.id,
            status: pomodoro.isRunning ? "active" : "paused",
            elapsedSeconds: sessionElapsedSeconds,
            completedFocusBlocks: pomodoro.completedBlocks
          }
        })
      )
      .then((session) => {
        setActiveSession(session);
        void loadReadingSessions(selectedBook.id);
      })
      .catch((error) => setStatusMessage(`Unable to record Pomodoro block: ${String(error)}`));
  }, [
    activeSession,
    loadReadingSessions,
    pomodoro.completedBlocks,
    pomodoro.focusMinutes,
    pomodoro.isRunning,
    selectedBook,
    sessionElapsedSeconds
  ]);

  async function importBook() {
    setIsImporting(true);
    setStatusMessage("Opening book picker...");
    try {
      const imported = await invoke<Book | null>("import_book");
      if (imported) {
        await loadBooks();
        setSelectedBookId(imported.id);
        setActiveView("reader");
        setStatusMessage(`Imported ${imported.title}.`);
      } else {
        setStatusMessage("Import cancelled.");
      }
    } catch (error) {
      setStatusMessage(`Import failed: ${String(error)}`);
    } finally {
      setIsImporting(false);
    }
  }

  async function removeBook(bookId: string) {
    const book = books.find((candidate) => candidate.id === bookId);
    if (!book) return;
    const shouldRemove = window.confirm(
      `Remove "${book.title}" from your Ruddy library? This will not delete the source file from disk.`
    );
    if (!shouldRemove) return;

    try {
      await invoke("delete_book", { bookId });
      const nextBooks = books.filter((candidate) => candidate.id !== bookId);
      setBooks(nextBooks);
      setBookCovers((current) => {
        const next = { ...current };
        delete next[bookId];
        return next;
      });
      if (selectedBookId === bookId) {
        setSelectedBookId(nextBooks[0]?.id ?? null);
        setSelectedSectionHref("");
        setSelectedSectionText(null);
        setGeneratedArtifacts([]);
        setSelectedArtifactId(null);
        setActiveSession(null);
        setReadingSessions([]);
      }
      setStatusMessage(`Removed ${book.title} from the library.`);
    } catch (error) {
      setStatusMessage(`Unable to remove book: ${String(error)}`);
    }
  }

  const updateSelectedBookLocation = useCallback((bookId: string, location: string, progressPercent: number) => {
    setBooks((currentBooks) =>
      currentBooks.map((book) =>
        book.id === bookId ? { ...book, currentLocation: location, progressPercent } : book
      )
    );
  }, []);

  async function startSession() {
    if (!selectedBook) {
      setStatusMessage("Import or select a book before starting a reading session.");
      return;
    }

    setIsSessionBusy(true);
    try {
      const session = await invoke<ReadingSession>("start_reading_session", {
        input: {
          bookId: selectedBook.id,
          targetMinutes: defaultTargetMinutes,
          focusMinutes: pomodoro.focusMinutes,
          breakMinutes: pomodoro.breakMinutes,
          startLocation: selectedBook.currentLocation,
          startProgressPercent: selectedBook.progressPercent
        }
      });
      setActiveSession(session);
      setSessionElapsedSeconds(0);
      recordedBlocksRef.current = 0;
      setPomodoro((current) => ({
        ...current,
        isRunning: true,
        completedBlocks: 0,
        remainingSeconds: current.focusMinutes * 60
      }));
      setStatusMessage(`Started reading session for ${selectedBook.title}.`);
      await loadReadingSessions(selectedBook.id);
    } catch (error) {
      setStatusMessage(`Unable to start reading session: ${String(error)}`);
    } finally {
      setIsSessionBusy(false);
    }
  }

  async function toggleTimer() {
    if (!activeSession) {
      await startSession();
      return;
    }

    const nextRunning = !pomodoro.isRunning;
    setPomodoro((current) => ({ ...current, isRunning: nextRunning }));
    try {
      const session = await invoke<ReadingSession>("update_reading_session", {
        input: {
          sessionId: activeSession.id,
          status: nextRunning ? "active" : "paused",
          elapsedSeconds: sessionElapsedSeconds,
          completedFocusBlocks: pomodoro.completedBlocks
        }
      });
      setActiveSession(session);
      if (selectedBook) void loadReadingSessions(selectedBook.id);
    } catch (error) {
      setStatusMessage(`Unable to update reading session: ${String(error)}`);
    }
  }

  async function resetTimer() {
    setPomodoro((current) => ({
      ...current,
      remainingSeconds: current.focusMinutes * 60,
      isRunning: false
    }));
    if (!activeSession) return;
    try {
      const session = await invoke<ReadingSession>("update_reading_session", {
        input: {
          sessionId: activeSession.id,
          status: "paused",
          elapsedSeconds: sessionElapsedSeconds,
          completedFocusBlocks: pomodoro.completedBlocks
        }
      });
      setActiveSession(session);
      if (selectedBook) void loadReadingSessions(selectedBook.id);
    } catch (error) {
      setStatusMessage(`Unable to reset timer state: ${String(error)}`);
    }
  }

  async function finishSession() {
    if (!activeSession || !selectedBook) return;
    const confirmed = window.confirm("Finish this reading session and save current progress?");
    if (!confirmed) return;

    setIsSessionBusy(true);
    setPomodoro((current) => ({ ...current, isRunning: false }));
    try {
      const session = await invoke<ReadingSession>("finish_reading_session", {
        input: {
          sessionId: activeSession.id,
          elapsedSeconds: sessionElapsedSeconds,
          completedFocusBlocks: pomodoro.completedBlocks,
          endLocation: selectedBook.currentLocation,
          endProgressPercent: selectedBook.progressPercent
        }
      });
      setActiveSession(null);
      setSessionElapsedSeconds(0);
      recordedBlocksRef.current = 0;
      setPomodoro((current) => ({
        ...current,
        isRunning: false,
        completedBlocks: 0,
        remainingSeconds: current.focusMinutes * 60
      }));
      setStatusMessage(
        `Finished ${formatDuration(session.elapsedSeconds)} session for ${session.bookTitle}.`
      );
      await loadReadingSessions(selectedBook.id);
    } catch (error) {
      setStatusMessage(`Unable to finish reading session: ${String(error)}`);
    } finally {
      setIsSessionBusy(false);
    }
  }

  async function saveGeneratedArtifact({
    kind,
    content,
    model
  }: {
    kind: ArtifactKind;
    content: string;
    model: string;
  }) {
    if (!selectedBook || !selectedSectionText) return;
    const artifact = await invoke<GeneratedArtifact>("create_generated_artifact", {
      input: {
        bookId: selectedBook.id,
        sectionHref: selectedSectionText.href,
        sectionTitle: selectedSectionText.title,
        kind,
        title: artifactTitle(kind, selectedSectionText.title),
        content,
        model
      }
    });
    setGeneratedArtifacts((current) => [artifact, ...current]);
    setSelectedArtifactId(artifact.id);
  }

  async function executeCompanionRequest(nextMode: CompanionMode, nextPrompt: string, fullPrompt: string) {
    const requestText = nextPrompt.trim() || nextMode;
    const userMessage: CompanionMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: requestText
    };
    setCompanionMessages((current) => [...current, userMessage]);
    setPrompt("");
    setIsCompanionSending(true);
    setActiveGenerationLabel(nextMode);

    try {
      const assistantContent = await requestOpenRouterCompletion({
        settings: openRouterSettings,
        messages: [
          {
            role: "system",
            content:
              "You create durable Markdown study artifacts from practical nonfiction. Return only the artifact content. Do not include conversational offers, follow-up suggestions, disclaimers, or meta commentary."
          },
          {
            role: "user",
            content: fullPrompt
          }
        ]
      });
      setCompanionMessages((current) => [
        ...current,
        { id: crypto.randomUUID(), role: "assistant", content: assistantContent }
      ]);
      await saveGeneratedArtifact({
        kind: artifactKindByMode[nextMode],
        content: assistantContent,
        model: openRouterSettings.model
      });
    } catch (error) {
      setCompanionMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `Unable to reach the companion model: ${String(error)}`
        }
      ]);
    } finally {
      setIsCompanionSending(false);
      setActiveGenerationLabel("");
    }
  }

  async function sendMessage(nextMode = mode, nextPrompt = prompt) {
    const requestText = nextPrompt.trim() || nextMode;
    if (!selectedBook || !selectedSectionText) {
      setCompanionMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "Load a book and chapter context before asking the companion."
        }
      ]);
      return;
    }
    if (!openRouterSettings.apiKey.trim()) {
      setCompanionMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "Add an OpenRouter API key in the companion panel before sending."
        }
      ]);
      return;
    }

    const fullPrompt = buildCompanionPrompt({
      book: selectedBook,
      section: selectedSectionText,
      mode: nextMode,
      depth,
      userPrompt: requestText
    });
    const selectedModel = openRouterModels.find((candidate) => candidate.id === openRouterSettings.model);
    const estimate = estimateRequestCost({
      promptText: fullPrompt,
      depth,
      model: selectedModel
    });

    if (openRouterSettings.safeMode) {
      setPendingCompanionRequest({
        mode: nextMode,
        prompt: requestText,
        fullPrompt,
        estimate
      });
      return;
    }

    await executeCompanionRequest(nextMode, requestText, fullPrompt);
  }

  async function toggleFocusMode() {
    if (activeView !== "reader") return;
    const nextFocusMode = !isFocusMode;
    setIsFocusMode(nextFocusMode);

    try {
      if (nextFocusMode && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else if (!nextFocusMode && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Tauri/WebView fullscreen support can vary; the layout focus mode still applies.
    }
  }

  return (
    <main
      className={[
        "app-shell",
        isFocusMode ? "focus-mode" : "",
        isSidebarCollapsed ? "sidebar-collapsed" : ""
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <span className="brand-mark">R</span>
          <div className="brand-copy">
            <strong>Ruddy</strong>
            <span>Reading Companion</span>
          </div>
          <button
            aria-expanded={!isSidebarCollapsed}
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="sidebar-toggle"
            onClick={() => setIsSidebarCollapsed((current) => !current)}
            title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            type="button"
          >
            {isSidebarCollapsed ? ">" : "<"}
          </button>
        </div>

        <nav className="nav-list">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={activeView === item.id ? "nav-item active" : "nav-item"}
              onClick={() => setActiveView(item.id)}
              title={item.label}
              type="button"
            >
              <span className="nav-item-short">{item.label[0]}</span>
              <span className="nav-item-label">{item.label}</span>
            </button>
          ))}
        </nav>

        <section className="sidebar-panel" aria-label="Current book">
          <span className="eyebrow">Current book</span>
          <h2 title={selectedBook?.title}>
            {selectedBook ? displayTitle(selectedBook.title, 54) : "No book selected"}
          </h2>
          <p>{selectedBook?.author ?? selectedBook?.format ?? "Reader ready"}</p>
          <div
            className="progress-track"
            aria-label={`${Math.round(selectedBook?.progressPercent ?? 0)}% complete`}
          >
            <span style={{ width: `${selectedBook?.progressPercent ?? 0}%` }} />
          </div>
          <small>{Math.round(selectedBook?.progressPercent ?? 0)}% complete</small>
        </section>
      </aside>

      <section className="workspace">
        {runtimeError && (
          <div className="runtime-error" role="alert">
            {runtimeError}
            <button onClick={() => setRuntimeError(null)} type="button">
              Dismiss
            </button>
          </div>
        )}
        <header className="topbar">
          <div>
            <span className="eyebrow">{selectedBook?.format ?? "EPUB"} reader</span>
            <h1 title={selectedBook?.title}>
              {selectedBook ? displayTitle(selectedBook.title) : "Reading Companion"}
            </h1>
          </div>
          <button className="primary-action" disabled={isImporting} onClick={importBook} type="button">
            {isImporting ? "Importing..." : "Import book"}
          </button>
        </header>

        <div className={activeView === "reader" ? "content-grid" : "content-grid full-width"}>
          <section
            className={
              activeView === "reader"
                ? "primary-surface reader-surface"
                : activeView === "companion"
                  ? "primary-surface companion-surface"
                  : "primary-surface"
            }
            aria-label={`${activeView} workspace`}
          >
            {activeView === "reader" && (
              <ReaderErrorBoundary>
                <ReaderView
                  book={selectedBook}
                  isFocusMode={isFocusMode}
                  readerSettings={readerSettings}
                  spreadMode={spreadMode}
                  statusMessage={statusMessage}
                  onFocusToggle={toggleFocusMode}
                  onImport={importBook}
                  onLocationChange={updateSelectedBookLocation}
                />
              </ReaderErrorBoundary>
            )}
            {activeView === "session" && (
              <SessionView
                activeSession={activeSession}
                book={selectedBook}
                elapsedSeconds={sessionElapsedSeconds}
                goals={goals}
                isBusy={isSessionBusy}
                pomodoro={pomodoro}
                sessions={readingSessions}
                onFinishSession={finishSession}
                onToggleTimer={toggleTimer}
                onResetTimer={resetTimer}
              />
            )}
            {activeView === "companion" && (
              <CompanionView
                contextLabel={contextLabel}
                epubSections={epubSections}
                generatedArtifacts={generatedArtifacts}
                activeGenerationLabel={activeGenerationLabel}
                isCompanionSending={isCompanionSending}
                isLoadingSection={isLoadingSection}
                mode={mode}
                modelStatus={modelStatus}
                depth={depth}
                openRouterModels={openRouterModels}
                openRouterSettings={openRouterSettings}
                artifactDrawerWidth={artifactDrawerWidth}
                artifactViewerSettings={artifactViewerSettings}
                pendingRequest={pendingCompanionRequest}
                prompt={prompt}
                selectedArtifact={selectedArtifact}
                selectedSectionHref={selectedSectionHref}
                selectedSectionText={selectedSectionText}
                messages={companionMessages}
                onModeChange={setMode}
                onDepthChange={setDepth}
                onOpenRouterSettingsChange={setOpenRouterSettings}
                onPromptChange={setPrompt}
                onArtifactDrawerWidthChange={setArtifactDrawerWidth}
                onArtifactViewerSettingsChange={setArtifactViewerSettings}
                onCancelPendingRequest={() => setPendingCompanionRequest(null)}
                onConfirmPendingRequest={() => {
                  const pendingRequest = pendingCompanionRequest;
                  if (!pendingRequest) return;
                  setPendingCompanionRequest(null);
                  void executeCompanionRequest(
                    pendingRequest.mode,
                    pendingRequest.prompt,
                    pendingRequest.fullPrompt
                  );
                }}
                onQuickAction={(nextMode) => {
                  setMode(nextMode);
                  void sendMessage(nextMode, nextMode);
                }}
                onSend={sendMessage}
                onSelectArtifact={setSelectedArtifactId}
                onSectionChange={setSelectedSectionHref}
              />
            )}
            {activeView === "library" && (
              <LibraryView
                books={books}
                bookCovers={bookCovers}
                selectedBookId={selectedBook?.id ?? null}
                onImport={importBook}
                onRemove={removeBook}
                onSelect={(bookId) => {
                  setSelectedBookId(bookId);
                  setActiveView("reader");
                }}
              />
            )}
          </section>

          {activeView === "reader" && (
            <aside className="context-panel" aria-label="Reading context">
              <ReaderControlPanel
                book={selectedBook}
                isFocusMode={isFocusMode}
                onFocusToggle={toggleFocusMode}
                onImport={importBook}
                onReaderSettingsChange={setReaderSettings}
                onSpreadModeChange={setSpreadMode}
                readerSettings={readerSettings}
                spreadMode={spreadMode}
                statusMessage={statusMessage}
              />
            </aside>
          )}
        </div>
      </section>
    </main>
  );
}

function ReaderView({
  book,
  isFocusMode,
  readerSettings,
  spreadMode,
  statusMessage,
  onFocusToggle,
  onImport,
  onLocationChange
}: {
  book: Book | null;
  isFocusMode: boolean;
  readerSettings: ReaderSettings;
  spreadMode: "auto" | "single" | "double";
  statusMessage: string;
  onFocusToggle: () => void;
  onImport: () => void;
  onLocationChange: (bookId: string, location: string, progressPercent: number) => void;
}) {
  if (!book) {
    return (
      <div className="empty-state">
        <span className="eyebrow">Reader</span>
        <h2>No book imported yet</h2>
        <p>Import an unprotected EPUB or PDF file to begin reading in the desktop app.</p>
        <button className="primary-action" onClick={onImport} type="button">
          Import book
        </button>
        <small>{statusMessage}</small>
      </div>
    );
  }

  if (book.format === "PDF") {
    return (
      <PdfReader
        book={book}
        isFocusMode={isFocusMode}
        readerSettings={readerSettings}
        onFocusToggle={onFocusToggle}
        onLocationChange={onLocationChange}
      />
    );
  }

  return (
    <FoliateReader
      book={book}
      isFocusMode={isFocusMode}
      readerSettings={readerSettings}
      spreadMode={spreadMode}
      onFocusToggle={onFocusToggle}
      onLocationChange={onLocationChange}
    />
  );
}

function FoliateReader({
  book,
  isFocusMode,
  readerSettings,
  spreadMode,
  onFocusToggle,
  onLocationChange
}: {
  book: Book;
  isFocusMode: boolean;
  readerSettings: ReaderSettings;
  spreadMode: "auto" | "single" | "double";
  onFocusToggle: () => void;
  onLocationChange: (bookId: string, location: string, progressPercent: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<any>(null);
  const lastSavedLocationRef = useRef("");
  const saveTimeoutRef = useRef<number | null>(null);
  const [readerStatus, setReaderStatus] = useState("Opening EPUB...");
  const [readerError, setReaderError] = useState<string | null>(null);
  const [isReaderReady, setIsReaderReady] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [progress, setProgress] = useState(book.progressPercent);
  const [positionLabel, setPositionLabel] = useState("");
  const effectiveColumnCount = spreadMode === "double" || (spreadMode === "auto" && isFocusMode) ? "2" : "1";
  const readerCss = useMemo(() => buildReaderThemeCss(readerSettings), [readerSettings]);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let isActive = true;
    const host = hostRef.current;
    if (!host) return;

    host.replaceChildren();
    const view = document.createElement("foliate-view") as any;
    view.className = "foliate-view-element";
    host.append(view);
    viewRef.current = view;

    async function openBook() {
      setIsReaderReady(false);
      setReaderError(null);
      setReaderStatus("Opening EPUB...");

      try {
        const encodedFile = await invoke<string>("read_book_file", { bookId: book.id });
        if (!isActive) return;

        const file = new File([base64ToArrayBuffer(encodedFile)], `${book.title}.epub`, {
          type: "application/epub+zip"
        });

        await view.open(file);
        view.renderer?.setAttribute("flow", "paginated");
        view.renderer?.setAttribute("animated", "");
        view.renderer?.setAttribute("gap", "12%");
        view.renderer?.setAttribute("max-column-count", effectiveColumnCount);
        view.renderer?.setAttribute("max-inline-size", `${readerSettings.pageWidth}px`);
        view.renderer?.setAttribute("margin", "42px");
        view.renderer?.setStyles?.(readerCss);
        await view.init({
          lastLocation: book.currentLocation?.startsWith("epubcfi(") ? book.currentLocation : null,
          showTextStart: true
        });

        if (isActive) {
          setReaderStatus("Reader ready");
          setIsReaderReady(true);
        }
      } catch (error) {
        if (isActive) {
          const message = `Unable to open EPUB with foliate-js: ${String(error)}`;
          setReaderStatus(message);
          setReaderError(message);
          setIsReaderReady(false);
        }
      }
    }

    function handleRelocate(event: Event) {
      const detail = (event as CustomEvent).detail ?? {};
      const progressPercent =
        typeof detail.fraction === "number" ? Math.round(detail.fraction * 10000) / 100 : progress;
      const location = typeof detail.cfi === "string" ? detail.cfi : "";
      setPositionLabel(epubPageLabel(view, detail));
      setProgress(progressPercent);
      if (location && location !== lastSavedLocationRef.current) {
        lastSavedLocationRef.current = location;
        if (saveTimeoutRef.current !== null) {
          window.clearTimeout(saveTimeoutRef.current);
        }
        saveTimeoutRef.current = window.setTimeout(() => {
          onLocationChange(book.id, location, progressPercent);
          void invoke("update_book_location", {
            bookId: book.id,
            location,
            progressPercent
          });
        }, 250);
      }
    }

    view.addEventListener("relocate", handleRelocate);
    void openBook();

    return () => {
      isActive = false;
      if (saveTimeoutRef.current !== null) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      view.removeEventListener("relocate", handleRelocate);
      view.close?.();
      view.remove();
      if (viewRef.current === view) {
        viewRef.current = null;
      }
    };
  }, [book.id, book.title, onLocationChange]);

  useEffect(() => {
    const renderer = viewRef.current?.renderer;
    if (!renderer) return;
    renderer.setAttribute("max-column-count", effectiveColumnCount);
    renderer.setAttribute("max-inline-size", `${readerSettings.pageWidth}px`);
    renderer.setStyles?.(readerCss);
  }, [effectiveColumnCount, readerCss, readerSettings.pageWidth]);

  async function movePrevious() {
    if (!isReaderReady || !viewRef.current) return;
    await viewRef.current.goLeft();
  }

  async function moveNext() {
    if (!isReaderReady || !viewRef.current) return;
    await viewRef.current.goRight();
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;

      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        void moveNext();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        void movePrevious();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        onFocusToggle();
      } else if (event.key === "Escape" && isFocusMode) {
        event.preventDefault();
        onFocusToggle();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, isReaderReady, onFocusToggle]);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!isReaderReady) return;
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const deltaX = event.clientX - dragStartRef.current.x;
    const deltaY = event.clientY - dragStartRef.current.y;
    if (Math.abs(deltaY) > Math.abs(deltaX) * 1.2) return;
    setDragOffset(Math.max(-90, Math.min(90, deltaX)));
  }

  function finishPointerGesture(event: React.PointerEvent<HTMLDivElement>) {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragOffset(0);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released by the WebView.
    }
    if (!start || !isReaderReady) return;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaY) > Math.abs(deltaX) || Math.abs(deltaX) < 60) return;
    if (deltaX < 0) void moveNext();
    else void movePrevious();
  }

  function handleReaderClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!isReaderReady || dragStartRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    if (x < bounds.width * 0.28) void movePrevious();
    else if (x > bounds.width * 0.72) void moveNext();
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!isReaderReady) return;
    const horizontalIntent = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
    if (!horizontalIntent) return;
    event.preventDefault();
    if (event.deltaX > 24 || event.deltaY > 24) void moveNext();
    else if (event.deltaX < -24 || event.deltaY < -24) void movePrevious();
  }

  return (
    <article className="epub-reader">
      <div className="reader-toolbar">
        <button disabled={!isReaderReady} onClick={movePrevious} type="button">
          Previous
        </button>
        <span>
          {readerError ??
            (positionLabel
              ? `${positionLabel} - ${Math.round(progress)}% complete`
              : `${Math.round(progress)}% complete`)}
        </span>
        <button onClick={onFocusToggle} type="button">
          {isFocusMode ? "Exit focus" : "Focus"}
        </button>
        <button disabled={!isReaderReady} onClick={moveNext} type="button">
          Next
        </button>
      </div>
      <div
        className="epub-viewport foliate-viewport"
        onClick={handleReaderClick}
        onPointerCancel={finishPointerGesture}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerGesture}
        onWheel={handleWheel}
      >
        <div
          className="reader-drag-feedback"
          style={{
            opacity: Math.min(0.28, Math.abs(dragOffset) / 260),
            transform: `translateX(${dragOffset / 4}px)`
          }}
        />
        <button
          aria-label="Previous page"
          className="reader-hit-zone previous"
          disabled={!isReaderReady}
          onClick={(event) => {
            event.stopPropagation();
            void movePrevious();
          }}
          type="button"
        />
        <button
          aria-label="Next page"
          className="reader-hit-zone next"
          disabled={!isReaderReady}
          onClick={(event) => {
            event.stopPropagation();
            void moveNext();
          }}
          type="button"
        />
        <div className="foliate-host" ref={hostRef} />
        {(!isReaderReady || readerError) && (
          <div className={readerError ? "reader-loading error" : "reader-loading"}>
            {readerStatus}
          </div>
        )}
      </div>
    </article>
  );
}

function PdfReader({
  book,
  isFocusMode,
  readerSettings,
  onFocusToggle,
  onLocationChange
}: {
  book: Book;
  isFocusMode: boolean;
  readerSettings: ReaderSettings;
  onFocusToggle: () => void;
  onLocationChange: (bookId: string, location: string, progressPercent: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const documentRef = useRef<any>(null);
  const lastSavedLocationRef = useRef("");
  const [readerStatus, setReaderStatus] = useState("Opening PDF...");
  const [readerError, setReaderError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(pageFromPdfLocation(book.currentLocation));
  const [isReaderReady, setIsReaderReady] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const progress = pageCount > 0 ? Math.round((currentPage / pageCount) * 10000) / 100 : book.progressPercent;

  useEffect(() => {
    let isActive = true;
    setIsReaderReady(false);
    setReaderError(null);
    setReaderStatus("Opening PDF...");
    setPageCount(0);
    setCurrentPage(pageFromPdfLocation(book.currentLocation));
    documentRef.current = null;

    loadPdfDocument(book)
      .then((document) => {
        if (!isActive) return;
        documentRef.current = document;
        const initialPage = Math.min(pageFromPdfLocation(book.currentLocation), document.numPages);
        setPageCount(document.numPages);
        setCurrentPage(initialPage);
        setReaderStatus("Reader ready");
        setIsReaderReady(true);
      })
      .catch((error) => {
        if (!isActive) return;
        const message = `Unable to open PDF: ${String(error)}`;
        setReaderStatus(message);
        setReaderError(message);
        setIsReaderReady(false);
      });

    return () => {
      isActive = false;
      documentRef.current?.destroy?.();
      documentRef.current = null;
    };
  }, [book.id]);

  useEffect(() => {
    const document = documentRef.current;
    const outputCanvas = canvasRef.current;
    if (!document || !outputCanvas || pageCount === 0) return;
    const canvas = outputCanvas;

    let isActive = true;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;

    async function renderPage() {
      try {
        const page = await document.getPage(currentPage);
        if (!isActive) return;

        const viewport = page.getViewport({ scale: 1 });
        const maxWidth = Math.max(360, Math.min(readerSettings.pageWidth, window.innerWidth - 120));
        const scale = maxWidth / viewport.width;
        const scaledViewport = page.getViewport({ scale });
        const pixelRatio = window.devicePixelRatio || 1;
        const context = canvas.getContext("2d");
        if (!context) return;

        canvas.width = Math.floor(scaledViewport.width * pixelRatio);
        canvas.height = Math.floor(scaledViewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(scaledViewport.width)}px`;
        canvas.style.height = `${Math.floor(scaledViewport.height)}px`;
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        context.clearRect(0, 0, scaledViewport.width, scaledViewport.height);

        const task = page.render({ canvasContext: context, viewport: scaledViewport });
        renderTask = task;
        await task.promise;
      } catch (error) {
        if (isActive && !(error instanceof Error && error.name === "RenderingCancelledException")) {
          setReaderError(`Unable to render PDF page: ${String(error)}`);
        }
      }
    }

    void renderPage();
    return () => {
      isActive = false;
      renderTask?.cancel();
    };
  }, [currentPage, pageCount, readerSettings.pageWidth]);

  useEffect(() => {
    if (!isReaderReady || pageCount === 0) return;
    const location = pdfSectionHref(currentPage);
    if (location === lastSavedLocationRef.current) return;
    lastSavedLocationRef.current = location;
    onLocationChange(book.id, location, progress);
    void invoke("update_book_location", {
      bookId: book.id,
      location,
      progressPercent: progress
    });
  }, [book.id, currentPage, isReaderReady, onLocationChange, pageCount, progress]);

  function movePrevious() {
    if (!isReaderReady) return;
    setCurrentPage((page) => Math.max(1, page - 1));
  }

  function moveNext() {
    if (!isReaderReady) return;
    setCurrentPage((page) => Math.min(pageCount, page + 1));
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;

      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        moveNext();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        movePrevious();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        onFocusToggle();
      } else if (event.key === "Escape" && isFocusMode) {
        event.preventDefault();
        onFocusToggle();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, isReaderReady, onFocusToggle, pageCount]);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!isReaderReady) return;
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const deltaX = event.clientX - dragStartRef.current.x;
    const deltaY = event.clientY - dragStartRef.current.y;
    if (Math.abs(deltaY) > Math.abs(deltaX) * 1.2) return;
    setDragOffset(Math.max(-90, Math.min(90, deltaX)));
  }

  function finishPointerGesture(event: React.PointerEvent<HTMLDivElement>) {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragOffset(0);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released by the WebView.
    }
    if (!start || !isReaderReady) return;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaY) > Math.abs(deltaX) || Math.abs(deltaX) < 60) return;
    if (deltaX < 0) moveNext();
    else movePrevious();
  }

  function handleReaderClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!isReaderReady || dragStartRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    if (x < bounds.width * 0.28) movePrevious();
    else if (x > bounds.width * 0.72) moveNext();
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!isReaderReady) return;
    const horizontalIntent = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
    if (!horizontalIntent) return;
    event.preventDefault();
    if (event.deltaX > 24 || event.deltaY > 24) moveNext();
    else if (event.deltaX < -24 || event.deltaY < -24) movePrevious();
  }

  return (
    <article className="epub-reader">
      <div className="reader-toolbar">
        <button disabled={!isReaderReady || currentPage <= 1} onClick={movePrevious} type="button">
          Previous
        </button>
        <span>
          {readerError ??
            (pageCount > 0
              ? `Page ${currentPage} of ${pageCount} - ${Math.round(progress)}% complete`
              : readerStatus)}
        </span>
        <button onClick={onFocusToggle} type="button">
          {isFocusMode ? "Exit focus" : "Focus"}
        </button>
        <button disabled={!isReaderReady || currentPage >= pageCount} onClick={moveNext} type="button">
          Next
        </button>
      </div>
      <div
        className="epub-viewport pdf-viewport"
        onClick={handleReaderClick}
        onPointerCancel={finishPointerGesture}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerGesture}
        onWheel={handleWheel}
      >
        <div
          className="reader-drag-feedback"
          style={{
            opacity: Math.min(0.28, Math.abs(dragOffset) / 260),
            transform: `translateX(${dragOffset / 4}px)`
          }}
        />
        <button
          aria-label="Previous page"
          className="reader-hit-zone previous"
          disabled={!isReaderReady || currentPage <= 1}
          onClick={(event) => {
            event.stopPropagation();
            movePrevious();
          }}
          type="button"
        />
        <button
          aria-label="Next page"
          className="reader-hit-zone next"
          disabled={!isReaderReady || currentPage >= pageCount}
          onClick={(event) => {
            event.stopPropagation();
            moveNext();
          }}
          type="button"
        />
        <div className="pdf-page-shell">
          <canvas aria-label={`PDF page ${currentPage}`} className="pdf-page-canvas" ref={canvasRef} />
        </div>
        {(!isReaderReady || readerError) && (
          <div className={readerError ? "reader-loading error" : "reader-loading"}>
            {readerStatus}
          </div>
        )}
      </div>
    </article>
  );
}

function ReaderControlPanel({
  book,
  isFocusMode,
  onFocusToggle,
  onImport,
  onReaderSettingsChange,
  onSpreadModeChange,
  readerSettings,
  spreadMode,
  statusMessage
}: {
  book: Book | null;
  isFocusMode: boolean;
  onFocusToggle: () => void;
  onImport: () => void;
  onReaderSettingsChange: (settings: ReaderSettings) => void;
  onSpreadModeChange: (mode: "auto" | "single" | "double") => void;
  readerSettings: ReaderSettings;
  spreadMode: "auto" | "single" | "double";
  statusMessage: string;
}) {
  function updateReaderSettings(patch: Partial<ReaderSettings>) {
    onReaderSettingsChange({ ...readerSettings, ...patch });
  }

  return (
    <div className="reader-controls-panel">
      <span className="eyebrow">Reader</span>
      <h2>{book ? `${Math.round(book.progressPercent)}% complete` : "No book"}</h2>

      <div className="progress-track" aria-label={`${Math.round(book?.progressPercent ?? 0)}% complete`}>
        <span style={{ width: `${book?.progressPercent ?? 0}%` }} />
      </div>

      <div className="panel-actions">
        <button className="primary-action" onClick={onFocusToggle} type="button">
          {isFocusMode ? "Exit focus" : "Focus reader"}
        </button>
        <button onClick={onImport} type="button">
          Import book
        </button>
      </div>

      {book?.format !== "PDF" && (
        <label className="control-field">
          Page layout
          <select value={spreadMode} onChange={(event) => onSpreadModeChange(event.target.value as "auto" | "single" | "double")}>
            <option value="auto">Auto spread in focus</option>
            <option value="single">Single page</option>
            <option value="double">Double page</option>
          </select>
        </label>
      )}

      <section className="reader-customization" aria-label="Reader customization">
        <span className="eyebrow">Customize</span>

        {book?.format !== "PDF" && (
          <>
            <label className="control-field">
              Theme
              <select
                value={readerSettings.theme}
                onChange={(event) => updateReaderSettings({ theme: event.target.value as ReaderTheme })}
              >
                <option value="dark">Dark</option>
                <option value="monochrome">Monochrome</option>
                <option value="sepia">Sepia</option>
                <option value="matrix">Matrix</option>
              </select>
            </label>

            <label className="control-field">
              Font
              <select
                value={readerSettings.font}
                onChange={(event) => updateReaderSettings({ font: event.target.value as ReaderFont })}
              >
                <option value="serif">Serif</option>
                <option value="sans">Sans</option>
                <option value="friendly">Friendly</option>
              </select>
            </label>

            <label className="control-field">
              Text size
              <span className="range-value">{readerSettings.textSize}px</span>
              <input
                max="28"
                min="14"
                onChange={(event) => updateReaderSettings({ textSize: Number(event.target.value) })}
                type="range"
                value={readerSettings.textSize}
              />
            </label>

            <label className="control-field">
              Line height
              <span className="range-value">{readerSettings.lineHeight.toFixed(2)}</span>
              <input
                max="2"
                min="1.2"
                onChange={(event) => updateReaderSettings({ lineHeight: Number(event.target.value) })}
                step="0.05"
                type="range"
                value={readerSettings.lineHeight}
              />
            </label>
          </>
        )}

        <label className="control-field">
          {book?.format === "PDF" ? "Page zoom" : "Page width"}
          <span className="range-value">{readerSettings.pageWidth}px</span>
          <input
            max={book?.format === "PDF" ? "1200" : "980"}
            min={book?.format === "PDF" ? "360" : "520"}
            onChange={(event) => updateReaderSettings({ pageWidth: Number(event.target.value) })}
            step="20"
            type="range"
            value={readerSettings.pageWidth}
          />
        </label>

        {book?.format !== "PDF" && (
          <button onClick={() => onReaderSettingsChange(defaultReaderSettings)} type="button">
            Reset reader settings
          </button>
        )}
      </section>

      <dl>
        <div>
          <dt>Book</dt>
          <dd title={book?.title}>{book ? displayTitle(book.title, 64) : "Import an EPUB or PDF"}</dd>
        </div>
        <div>
          <dt>Shortcuts</dt>
          <dd>Arrows, Space, PageUp/PageDown, F, Esc</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{statusMessage}</dd>
        </div>
      </dl>
    </div>
  );
}

function SessionView({
  activeSession,
  book,
  elapsedSeconds,
  goals,
  isBusy,
  pomodoro,
  sessions,
  onFinishSession,
  onToggleTimer,
  onResetTimer
}: {
  activeSession: ReadingSession | null;
  book: Book | null;
  elapsedSeconds: number;
  goals: ReadingGoal[];
  isBusy: boolean;
  pomodoro: PomodoroState;
  sessions: ReadingSession[];
  onFinishSession: () => Promise<void>;
  onToggleTimer: () => Promise<void>;
  onResetTimer: () => Promise<void>;
}) {
  const sessionStatus = activeSession
    ? pomodoro.isRunning
      ? "Reading"
      : "Paused"
    : "No active session";

  return (
    <div className="session-layout">
      <section className="timer-panel">
        <span className="eyebrow">Pomodoro</span>
        <h2>{book ? displayTitle(book.title, 58) : "Select a book to begin"}</h2>
        <strong className="timer">{formatTime(pomodoro.remainingSeconds)}</strong>
        <dl className="session-stats">
          <div>
            <dt>Status</dt>
            <dd>{sessionStatus}</dd>
          </div>
          <div>
            <dt>Elapsed</dt>
            <dd>{formatDuration(elapsedSeconds)}</dd>
          </div>
          <div>
            <dt>Progress</dt>
            <dd>{Math.round(book?.progressPercent ?? 0)}%</dd>
          </div>
        </dl>
        <div className="button-row">
          <button
            className="primary-action"
            disabled={isBusy || !book}
            onClick={() => void onToggleTimer()}
            type="button"
          >
            {activeSession ? (pomodoro.isRunning ? "Pause" : "Resume") : "Start"}
          </button>
          <button disabled={isBusy || !activeSession} onClick={() => void onResetTimer()} type="button">
            Reset
          </button>
          <button disabled={isBusy || !activeSession} onClick={() => void onFinishSession()} type="button">
            Finish
          </button>
        </div>
        <p>
          {pomodoro.completedBlocks} completed focus{" "}
          {pomodoro.completedBlocks === 1 ? "block" : "blocks"}
        </p>
      </section>

      <section className="goal-list">
        <span className="eyebrow">Goals</span>
        {goals.map((goal) => (
          <div className="goal-item" key={goal.id}>
            <strong>{goal.label}</strong>
            <span>{goal.target}</span>
            <small>{goal.progress}</small>
          </div>
        ))}
      </section>

      <section className="session-history">
        <span className="eyebrow">Recent sessions</span>
        {sessions.length === 0 ? (
          <p>No saved sessions yet.</p>
        ) : (
          sessions.map((session) => (
            <article className="session-history-item" key={session.id}>
              <div>
                <strong>{formatDuration(session.elapsedSeconds)}</strong>
                <span>{session.status}</span>
              </div>
              <small>
                {formatDateTime(session.startedAt)}
                {session.endProgressPercent !== null
                  ? ` - ${Math.round(session.endProgressPercent)}% complete`
                  : ""}
              </small>
              <small>
                {session.completedFocusBlocks} focus{" "}
                {session.completedFocusBlocks === 1 ? "block" : "blocks"}
              </small>
            </article>
          ))
        )}
      </section>
    </div>
  );
}

function CompanionView({
  contextLabel,
  epubSections,
  generatedArtifacts,
  activeGenerationLabel,
  isCompanionSending,
  isLoadingSection,
  mode,
  modelStatus,
  depth,
  openRouterModels,
  openRouterSettings,
  artifactDrawerWidth,
  artifactViewerSettings,
  pendingRequest,
  prompt,
  selectedArtifact,
  selectedSectionHref,
  selectedSectionText,
  messages,
  onModeChange,
  onDepthChange,
  onOpenRouterSettingsChange,
  onPromptChange,
  onArtifactDrawerWidthChange,
  onArtifactViewerSettingsChange,
  onCancelPendingRequest,
  onConfirmPendingRequest,
  onQuickAction,
  onSend,
  onSelectArtifact,
  onSectionChange
}: {
  contextLabel: string;
  epubSections: EpubSection[];
  generatedArtifacts: GeneratedArtifact[];
  activeGenerationLabel: string;
  isCompanionSending: boolean;
  isLoadingSection: boolean;
  mode: CompanionMode;
  modelStatus: string;
  depth: CompanionDepth;
  openRouterModels: OpenRouterModel[];
  openRouterSettings: OpenRouterSettings;
  artifactDrawerWidth: number;
  artifactViewerSettings: ArtifactViewerSettings;
  pendingRequest: {
    mode: CompanionMode;
    prompt: string;
    fullPrompt: string;
    estimate: RequestCostEstimate;
  } | null;
  prompt: string;
  selectedArtifact: GeneratedArtifact | null;
  selectedSectionHref: string;
  selectedSectionText: EpubSectionText | null;
  messages: CompanionMessage[];
  onModeChange: (mode: CompanionMode) => void;
  onDepthChange: (depth: CompanionDepth) => void;
  onOpenRouterSettingsChange: (settings: OpenRouterSettings) => void;
  onPromptChange: (prompt: string) => void;
  onArtifactDrawerWidthChange: (width: number) => void;
  onArtifactViewerSettingsChange: (settings: ArtifactViewerSettings) => void;
  onCancelPendingRequest: () => void;
  onConfirmPendingRequest: () => void;
  onQuickAction: (mode: CompanionMode) => void;
  onSend: () => void;
  onSelectArtifact: (artifactId: string) => void;
  onSectionChange: (href: string) => void;
}) {
  const chapterStatus = isLoadingSection
    ? "Loading section text..."
    : selectedSectionText
      ? `${selectedSectionText.wordCount.toLocaleString()} words loaded`
      : "No section text loaded";
  const selectedArtifactIndex = selectedArtifact
    ? generatedArtifacts.findIndex((artifact) => artifact.id === selectedArtifact.id) + 1
    : 0;

  function startArtifactDrawerResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = artifactDrawerWidth;
    const maxWidth = Math.max(420, window.innerWidth - 120);

    function handleMove(moveEvent: PointerEvent) {
      const nextWidth = startWidth + startX - moveEvent.clientX;
      onArtifactDrawerWidthChange(Math.max(420, Math.min(maxWidth, nextWidth)));
    }

    function handleUp() {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    }

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp, { once: true });
  }

  function selectRelativeArtifact(direction: -1 | 1) {
    if (generatedArtifacts.length === 0) return;
    const currentIndex = selectedArtifact
      ? generatedArtifacts.findIndex((artifact) => artifact.id === selectedArtifact.id)
      : -1;
    const nextIndex =
      currentIndex < 0
        ? 0
        : (currentIndex + direction + generatedArtifacts.length) % generatedArtifacts.length;
    onSelectArtifact(generatedArtifacts[nextIndex].id);
  }

  useEffect(() => {
    if (!selectedArtifact) return;

    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onSelectArtifact("");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        selectRelativeArtifact(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        selectRelativeArtifact(1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [generatedArtifacts, selectedArtifact, onSelectArtifact]);

  function updateArtifactViewerSettings(patch: Partial<ArtifactViewerSettings>) {
    onArtifactViewerSettingsChange({ ...artifactViewerSettings, ...patch });
  }

  return (
    <div className="companion-layout">
      <section className="companion-command-bar" aria-label="Companion context and model settings">
        <div className="command-context">
          <span className="eyebrow">Companion</span>
          <strong>{generatedArtifacts.length} saved artifacts</strong>
          <small>{modelStatus}</small>
        </div>

        <label>
          Model
          <select
            value={openRouterSettings.model}
            onChange={(event) =>
              onOpenRouterSettingsChange({ ...openRouterSettings, model: event.target.value })
            }
          >
            {openRouterModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({model.id})
              </option>
            ))}
          </select>
        </label>

        <label className="api-key-field">
          API key
          <input
            autoComplete="off"
            placeholder="sk-or-..."
            type="password"
            value={openRouterSettings.apiKey}
            onChange={(event) =>
              onOpenRouterSettingsChange({ ...openRouterSettings, apiKey: event.target.value })
            }
          />
        </label>

        <label className="safe-mode-toggle">
          <input
            checked={openRouterSettings.safeMode}
            type="checkbox"
            onChange={(event) =>
              onOpenRouterSettingsChange({
                ...openRouterSettings,
                safeMode: event.target.checked
              })
            }
          />
          Cost check
        </label>
      </section>

      <section className="artifact-studio" aria-label="Saved artifacts studio">
        <header className="artifact-studio-header">
          <div>
            <span className="eyebrow">Artifacts</span>
            <h2>Study outputs</h2>
          </div>
          <div className="studio-meta">
            <span>{contextLabel}</span>
            <strong>{modelStatus}</strong>
          </div>
        </header>

        {isCompanionSending && (
          <div className="generation-status" role="status">
            <span className="generation-spinner" />
            <div>
              <strong>Generating {activeGenerationLabel || "artifact"}</strong>
              <small>Reading the selected section, removing filler, and preparing a saved artifact.</small>
            </div>
          </div>
        )}

        {generatedArtifacts.length === 0 ? (
          <div className="artifact-empty">
            Generate a summary, key ideas, explanation, or quiz to save the first artifact.
          </div>
        ) : (
          <div className="artifact-grid">
            {generatedArtifacts.map((artifact) => (
              <button
                className={
                  selectedArtifact?.id === artifact.id ? "artifact-card selected" : "artifact-card"
                }
                key={artifact.id}
                onClick={() => onSelectArtifact(artifact.id)}
                type="button"
              >
                <span>{artifact.kind}</span>
                <strong>{artifact.title}</strong>
                <small>{artifact.sectionTitle}</small>
                <p>{artifactPreview(artifact.content)}</p>
                <time>{formatDateTime(artifact.createdAt)}</time>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="generation-dock" aria-label="Generate a new artifact">
        <label>
          Section
          <select
            value={selectedSectionHref}
            onChange={(event) => onSectionChange(event.target.value)}
            disabled={epubSections.length === 0}
          >
            {epubSections.length === 0 ? (
              <option value="">No sections loaded</option>
            ) : (
              epubSections.map((section) => (
                <option key={section.href} value={section.href}>
                  {section.index + 1}. {section.title}
                </option>
              ))
            )}
          </select>
          <span className="dock-context-status">{chapterStatus}</span>
        </label>

        <div className="dock-presets">
          <button disabled={isCompanionSending || !selectedSectionText} onClick={() => onQuickAction("Summarize")} type="button">
            Summary
          </button>
          <button disabled={isCompanionSending || !selectedSectionText} onClick={() => onQuickAction("Extract key ideas")} type="button">
            Key Ideas
          </button>
          <button disabled={isCompanionSending || !selectedSectionText} onClick={() => onQuickAction("Explain")} type="button">
            Explain
          </button>
          <button disabled={isCompanionSending || !selectedSectionText} onClick={() => onQuickAction("Quiz me")} type="button">
            Quiz
          </button>
          <button disabled={isCompanionSending || !selectedSectionText} onClick={() => onQuickAction("Condensed Chapter")} type="button">
            Condense
          </button>
        </div>

        <label>
          Mode
          <select value={mode} onChange={(event) => onModeChange(event.target.value as CompanionMode)}>
            {modes.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>

        <label>
          Depth
          <select
            value={depth}
            onChange={(event) => onDepthChange(event.target.value as CompanionDepth)}
          >
            {depths.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>

        <form
          className={isCompanionSending ? "dock-composer is-generating" : "dock-composer"}
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          <textarea
            aria-label="Ask the reading companion"
            placeholder="Ask for only the practical advice, a critique, or an action plan..."
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
          />
          <button className="primary-action" disabled={isCompanionSending} type="submit">
            {isCompanionSending ? "Thinking..." : "Generate"}
          </button>
        </form>
        {isCompanionSending && (
          <div className="dock-loading" aria-live="polite">
            <span className="generation-spinner" />
            <span>{activeGenerationLabel || "Generating"} in progress</span>
          </div>
        )}
      </section>

      <aside
        className={selectedArtifact ? "artifact-drawer open" : "artifact-drawer"}
        style={{
          width: `${artifactDrawerWidth}px`,
          "--artifact-drawer-width": `${artifactDrawerWidth}px`
        } as React.CSSProperties}
        aria-label="Selected artifact"
      >
        {selectedArtifact && (
          <article className="artifact-reader">
            <div
              aria-label="Resize artifact reader"
              className="artifact-resize-handle"
              onPointerDown={startArtifactDrawerResize}
              role="separator"
            />
            <header>
              <div className="artifact-reader-actions">
                <button
                  disabled={generatedArtifacts.length < 2}
                  onClick={() => selectRelativeArtifact(-1)}
                  type="button"
                >
                  Previous
                </button>
                <button
                  disabled={generatedArtifacts.length < 2}
                  onClick={() => selectRelativeArtifact(1)}
                  type="button"
                >
                  Next
                </button>
                <button onClick={() => onSelectArtifact("")} type="button">
                  Close
                </button>
              </div>
              <span className="eyebrow">
                {selectedArtifact.kind} {selectedArtifactIndex > 0 ? `${selectedArtifactIndex}/${generatedArtifacts.length}` : ""}
              </span>
              <h2>{selectedArtifact.title}</h2>
              <small>
                {selectedArtifact.model} - {formatDateTime(selectedArtifact.createdAt)}
              </small>
              <div className="artifact-viewer-controls" aria-label="Artifact viewer settings">
                <label>
                  Text
                  <input
                    max="24"
                    min="15"
                    onChange={(event) =>
                      updateArtifactViewerSettings({ textSize: Number(event.target.value) })
                    }
                    type="range"
                    value={artifactViewerSettings.textSize}
                  />
                  <span>{artifactViewerSettings.textSize}px</span>
                </label>
                <label>
                  Line
                  <input
                    max="2"
                    min="1.35"
                    onChange={(event) =>
                      updateArtifactViewerSettings({ lineHeight: Number(event.target.value) })
                    }
                    step="0.05"
                    type="range"
                    value={artifactViewerSettings.lineHeight}
                  />
                  <span>{artifactViewerSettings.lineHeight.toFixed(2)}</span>
                </label>
                <label>
                  Width
                  <input
                    max="980"
                    min="620"
                    onChange={(event) =>
                      updateArtifactViewerSettings({ measure: Number(event.target.value) })
                    }
                    step="20"
                    type="range"
                    value={artifactViewerSettings.measure}
                  />
                  <span>{artifactViewerSettings.measure}px</span>
                </label>
                <button
                  onClick={() => onArtifactViewerSettingsChange(defaultArtifactViewerSettings)}
                  type="button"
                >
                  Reset
                </button>
              </div>
            </header>
            <MarkdownRenderer content={selectedArtifact.content} settings={artifactViewerSettings} />
          </article>
        )}
      </aside>

      <details className="request-history">
        <summary>Request history</summary>
        <section className="message-list" aria-label="Companion request history">
          {messages.map((message) => (
            <div className={`message ${message.role}`} key={message.id}>
              {message.content}
            </div>
          ))}
        </section>
      </details>

      {pendingRequest && (
        <div className="cost-dialog-backdrop" role="presentation">
          <section className="cost-dialog" role="dialog" aria-modal="true" aria-label="Confirm companion request">
            <span className="eyebrow">Safe mode</span>
            <h2>Run this companion request?</h2>
            <p>
              This estimate is approximate. Final billing depends on the provider tokenizer and actual
              output length.
            </p>
            <dl className="cost-breakdown">
              <div>
                <dt>Model</dt>
                <dd>{openRouterSettings.model}</dd>
              </div>
              <div>
                <dt>Input tokens</dt>
                <dd>{pendingRequest.estimate.inputTokens.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Estimated output</dt>
                <dd>{pendingRequest.estimate.outputTokens.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Prompt cost</dt>
                <dd>{formatMoney(pendingRequest.estimate.promptCost)}</dd>
              </div>
              <div>
                <dt>Completion cost</dt>
                <dd>{formatMoney(pendingRequest.estimate.completionCost)}</dd>
              </div>
              <div>
                <dt>Total estimate</dt>
                <dd>{formatMoney(pendingRequest.estimate.totalCost)}</dd>
              </div>
            </dl>
            <div className="button-row">
              <button className="primary-action" onClick={onConfirmPendingRequest} type="button">
                Run request
              </button>
              <button onClick={onCancelPendingRequest} type="button">
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function bookInitials(title: string) {
  const words = title
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]/gi, ""))
    .filter(Boolean);
  return (words[0]?.[0] ?? "R").toUpperCase() + (words[1]?.[0] ?? "").toUpperCase();
}

function LibraryView({
  books,
  bookCovers,
  selectedBookId,
  onImport,
  onRemove,
  onSelect
}: {
  books: Book[];
  bookCovers: Record<string, string | null>;
  selectedBookId: string | null;
  onImport: () => void;
  onRemove: (bookId: string) => void;
  onSelect: (bookId: string) => void;
}) {
  return (
    <div className="library-layout">
      <section className="library-main">
        <header className="library-header">
          <div>
            <span className="eyebrow">Library</span>
            <h2>Imported books</h2>
          </div>
          <button className="primary-action" onClick={onImport} type="button">
            Import book
          </button>
        </header>

        {books.length === 0 ? (
          <div className="library-empty">
            <strong>No books yet</strong>
            <span>Import an EPUB or PDF to add it to the local library.</span>
            <button className="primary-action" onClick={onImport} type="button">
              Import book
            </button>
          </div>
        ) : (
          <div className="library-grid">
            {books.map((book) => {
              const coverUrl = bookCovers[book.id];
              return (
                <article
                  className={book.id === selectedBookId ? "book-card selected" : "book-card"}
                  key={book.id}
                >
                  <button
                    aria-label={`Open ${book.title}`}
                    className="book-open-target"
                    onClick={() => onSelect(book.id)}
                    type="button"
                  >
                    <span className="book-cover" aria-hidden="true">
                      {coverUrl ? (
                        <img alt="" src={coverUrl} />
                      ) : (
                        <span className="book-cover-fallback">
                          <strong>{bookInitials(book.title)}</strong>
                          <small>{displayTitle(book.title, 34)}</small>
                        </span>
                      )}
                    </span>
                    <span className="book-card-copy">
                      <strong>{displayTitle(book.title, 54)}</strong>
                      <span>{book.author ?? book.format}</span>
                    </span>
                    <span
                      className="book-progress-track"
                      aria-label={`${Math.round(book.progressPercent)}% complete`}
                    >
                      <span style={{ width: `${book.progressPercent}%` }} />
                    </span>
                    <small>{Math.round(book.progressPercent)}% complete</small>
                  </button>
                  <button
                    aria-label={`Remove ${book.title}`}
                    className="book-remove-button"
                    onClick={() => onRemove(book.id)}
                    type="button"
                  >
                    Remove
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
