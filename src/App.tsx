import { invoke } from "@tauri-apps/api/core";
import "foliate-js/view.js";
import { Component, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppView,
  Book,
  CompanionDepth,
  CompanionMessage,
  CompanionMode,
  PomodoroState,
  ReaderFont,
  ReaderSettings,
  ReaderTheme,
  ReadingGoal
} from "./types";

const goals: ReadingGoal[] = [
  { id: "minutes", label: "Focused reading", target: "45 min", progress: "25 min complete" },
  { id: "pages", label: "Reading progress", target: "Continue current book", progress: "Tracked by reader location" },
  { id: "chapter", label: "Reader scope", target: "Finish current section", progress: "In progress" }
];

const messages: CompanionMessage[] = [
  {
    id: "assistant-1",
    role: "assistant",
    content:
      "The reading companion is not connected to book text yet. EPUB reading, import, and progress persistence are active."
  }
];

const navItems: Array<{ id: AppView; label: string }> = [
  { id: "reader", label: "Reader" },
  { id: "session", label: "Session" },
  { id: "companion", label: "Companion" },
  { id: "library", label: "Library" }
];

const modes: CompanionMode[] = [
  "Ask",
  "Explain",
  "Summarize",
  "Quiz me",
  "Extract key ideas",
  "Socratic tutor"
];

const depths: CompanionDepth[] = ["Short", "Medium", "Detailed"];
const defaultReaderSettings: ReaderSettings = {
  theme: "dark",
  font: "serif",
  textSize: 20,
  lineHeight: 1.65,
  pageWidth: 760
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

function base64ToArrayBuffer(value: string) {
  const binary = window.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function displayTitle(title: string, maxLength = 82) {
  if (title.length <= maxLength) return title;
  return `${title.slice(0, maxLength - 1).trim()}...`;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("reader");
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("Import an EPUB to start reading.");
  const [isImporting, setIsImporting] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [spreadMode, setSpreadMode] = useState<"auto" | "single" | "double">("auto");
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(loadReaderSettings);
  const [mode, setMode] = useState<CompanionMode>("Quiz me");
  const [depth, setDepth] = useState<CompanionDepth>("Medium");
  const [prompt, setPrompt] = useState("");
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [pomodoro, setPomodoro] = useState<PomodoroState>({
    focusMinutes: 25,
    breakMinutes: 5,
    remainingSeconds: 25 * 60,
    isRunning: false,
    completedBlocks: 0
  });

  const selectedBook = useMemo(
    () => books.find((candidate) => candidate.id === selectedBookId) ?? books[0] ?? null,
    [books, selectedBookId]
  );

  const contextLabel = selectedBook
    ? `${selectedBook.title}, ${Math.round(selectedBook.progressPercent)}% complete`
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
        storedBooks.length > 0 ? "Library loaded." : "Import an EPUB to start reading."
      );
    } catch (error) {
      setStatusMessage(`Unable to load library: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  useEffect(() => {
    window.localStorage.setItem("ruddy.readerSettings", JSON.stringify(readerSettings));
  }, [readerSettings]);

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

  async function importBook() {
    setIsImporting(true);
    setStatusMessage("Opening EPUB picker...");
    try {
      const imported = await invoke<Book | null>("import_epub_book");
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

  const updateSelectedBookLocation = useCallback((bookId: string, location: string, progressPercent: number) => {
    setBooks((currentBooks) =>
      currentBooks.map((book) =>
        book.id === bookId ? { ...book, currentLocation: location, progressPercent } : book
      )
    );
  }, []);

  function toggleTimer() {
    setPomodoro((current) => ({ ...current, isRunning: !current.isRunning }));
  }

  function resetTimer() {
    setPomodoro((current) => ({
      ...current,
      remainingSeconds: current.focusMinutes * 60,
      isRunning: false
    }));
  }

  function sendMessage() {
    if (!prompt.trim()) return;
    setPrompt("");
  }

  async function toggleFocusMode() {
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
    <main className={isFocusMode ? "app-shell focus-mode" : "app-shell"}>
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <span className="brand-mark">R</span>
          <div>
            <strong>Ruddy</strong>
            <span>Reading Companion</span>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={activeView === item.id ? "nav-item active" : "nav-item"}
              onClick={() => setActiveView(item.id)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </nav>

        <section className="sidebar-panel" aria-label="Current book">
          <span className="eyebrow">Current book</span>
          <h2 title={selectedBook?.title}>
            {selectedBook ? displayTitle(selectedBook.title, 54) : "No book selected"}
          </h2>
          <p>{selectedBook?.author ?? selectedBook?.format ?? "EPUB reader ready"}</p>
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
            {isImporting ? "Importing..." : "Import EPUB"}
          </button>
        </header>

        <div className="content-grid">
          <section
            className={activeView === "reader" ? "primary-surface reader-surface" : "primary-surface"}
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
                goals={goals}
                pomodoro={pomodoro}
                onToggleTimer={toggleTimer}
                onResetTimer={resetTimer}
              />
            )}
            {activeView === "companion" && (
              <CompanionView
                contextLabel={contextLabel}
                mode={mode}
                depth={depth}
                prompt={prompt}
                messages={messages}
                onModeChange={setMode}
                onDepthChange={setDepth}
                onPromptChange={setPrompt}
                onSend={sendMessage}
              />
            )}
            {activeView === "library" && (
              <LibraryView
                books={books}
                selectedBookId={selectedBook?.id ?? null}
                onImport={importBook}
                onSelect={(bookId) => {
                  setSelectedBookId(bookId);
                  setActiveView("reader");
                }}
              />
            )}
          </section>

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
        <h2>No EPUB imported yet</h2>
        <p>Import an unprotected EPUB file to begin reading in the desktop app.</p>
        <button className="primary-action" onClick={onImport} type="button">
          Import EPUB
        </button>
        <small>{statusMessage}</small>
      </div>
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
        <span>{readerError ?? `${Math.round(progress)}% complete`}</span>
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
          Import EPUB
        </button>
      </div>

      <label className="control-field">
        Page layout
        <select value={spreadMode} onChange={(event) => onSpreadModeChange(event.target.value as "auto" | "single" | "double")}>
          <option value="auto">Auto spread in focus</option>
          <option value="single">Single page</option>
          <option value="double">Double page</option>
        </select>
      </label>

      <section className="reader-customization" aria-label="Reader customization">
        <span className="eyebrow">Customize</span>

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

        <label className="control-field">
          Page width
          <span className="range-value">{readerSettings.pageWidth}px</span>
          <input
            max="980"
            min="520"
            onChange={(event) => updateReaderSettings({ pageWidth: Number(event.target.value) })}
            step="20"
            type="range"
            value={readerSettings.pageWidth}
          />
        </label>

        <button onClick={() => onReaderSettingsChange(defaultReaderSettings)} type="button">
          Reset reader settings
        </button>
      </section>

      <dl>
        <div>
          <dt>Book</dt>
          <dd title={book?.title}>{book ? displayTitle(book.title, 64) : "Import an EPUB"}</dd>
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
  goals,
  pomodoro,
  onToggleTimer,
  onResetTimer
}: {
  goals: ReadingGoal[];
  pomodoro: PomodoroState;
  onToggleTimer: () => void;
  onResetTimer: () => void;
}) {
  return (
    <div className="session-layout">
      <section className="timer-panel">
        <span className="eyebrow">Pomodoro</span>
        <strong className="timer">{formatTime(pomodoro.remainingSeconds)}</strong>
        <div className="button-row">
          <button className="primary-action" onClick={onToggleTimer} type="button">
            {pomodoro.isRunning ? "Pause" : "Start"}
          </button>
          <button onClick={onResetTimer} type="button">
            Reset
          </button>
        </div>
        <p>{pomodoro.completedBlocks} completed focus block</p>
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
    </div>
  );
}

function CompanionView({
  contextLabel,
  mode,
  depth,
  prompt,
  messages,
  onModeChange,
  onDepthChange,
  onPromptChange,
  onSend
}: {
  contextLabel: string;
  mode: CompanionMode;
  depth: CompanionDepth;
  prompt: string;
  messages: CompanionMessage[];
  onModeChange: (mode: CompanionMode) => void;
  onDepthChange: (depth: CompanionDepth) => void;
  onPromptChange: (prompt: string) => void;
  onSend: () => void;
}) {
  return (
    <div className="companion-layout">
      <section className="control-strip">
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
      </section>

      <div className="context-banner">Context: {contextLabel}</div>

      <section className="message-list">
        {messages.map((message) => (
          <div className={`message ${message.role}`} key={message.id}>
            {message.content}
          </div>
        ))}
      </section>

      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        <textarea
          aria-label="Ask the reading companion"
          placeholder="Ask about this chapter..."
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
        />
        <button className="primary-action" type="submit">
          Send
        </button>
      </form>
    </div>
  );
}

function LibraryView({
  books,
  selectedBookId,
  onImport,
  onSelect
}: {
  books: Book[];
  selectedBookId: string | null;
  onImport: () => void;
  onSelect: (bookId: string) => void;
}) {
  return (
    <div className="library-layout">
      <section>
        <span className="eyebrow">Library</span>
        <h2>Imported books</h2>
        {books.length === 0 ? (
          <div className="library-item">
            <strong>No books yet</strong>
            <span>Import an EPUB to add it to the local library.</span>
            <button className="primary-action" onClick={onImport} type="button">
              Import EPUB
            </button>
          </div>
        ) : (
          books.map((book) => (
            <button
              className={book.id === selectedBookId ? "library-item selected" : "library-item"}
              key={book.id}
              onClick={() => onSelect(book.id)}
              type="button"
            >
              <strong>{book.title}</strong>
              <span>{book.author ?? book.format}</span>
              <small>{Math.round(book.progressPercent)}% complete</small>
            </button>
          ))
        )}
      </section>

      <section>
        <span className="eyebrow">History</span>
        <h2>Recent sessions</h2>
        <div className="library-item">
          <strong>Reader MVP</strong>
          <span>Progress is saved as EPUB CFI.</span>
          <small>Session analytics come next.</small>
        </div>
      </section>
    </div>
  );
}
