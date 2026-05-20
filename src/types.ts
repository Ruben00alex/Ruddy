export type AppView = "reader" | "session" | "companion" | "library";

export type Book = {
  id: string;
  title: string;
  author: string | null;
  format: "EPUB" | "PDF";
  filePath: string;
  currentLocation: string | null;
  progressPercent: number;
  createdAt: string;
  updatedAt: string;
};

export type EpubSection = {
  index: number;
  id: string;
  href: string;
  title: string;
};

export type EpubSectionText = EpubSection & {
  text: string;
  wordCount: number;
};

export type ReaderTheme = "dark" | "monochrome" | "sepia" | "matrix";

export type ReaderFont = "serif" | "sans" | "friendly";

export type ReaderSettings = {
  theme: ReaderTheme;
  font: ReaderFont;
  textSize: number;
  lineHeight: number;
  pageWidth: number;
};

export type ReadingGoal = {
  id: string;
  label: string;
  target: string;
  progress: string;
};

export type PomodoroState = {
  focusMinutes: number;
  breakMinutes: number;
  remainingSeconds: number;
  isRunning: boolean;
  completedBlocks: number;
};

export type ReadingSessionStatus = "active" | "paused" | "completed";

export type ReadingSession = {
  id: string;
  bookId: string;
  bookTitle: string;
  status: ReadingSessionStatus;
  targetMinutes: number;
  focusMinutes: number;
  breakMinutes: number;
  startedAt: string;
  endedAt: string | null;
  elapsedSeconds: number;
  startLocation: string | null;
  startProgressPercent: number;
  endLocation: string | null;
  endProgressPercent: number | null;
  completedFocusBlocks: number;
};

export type PomodoroBlock = {
  id: string;
  sessionId: string;
  bookId: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
};

export type CompanionMode =
  | "Ask"
  | "Explain"
  | "Summarize"
  | "Quiz me"
  | "Extract key ideas"
  | "Condensed Chapter"
  | "Socratic tutor";

export type CompanionDepth = "Short" | "Medium" | "Detailed";

export type CompanionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

export type OpenRouterSettings = {
  apiKey: string;
  model: string;
  safeMode: boolean;
};

export type OpenRouterModel = {
  id: string;
  name: string;
  contextLength: number | null;
  promptPrice: string | null;
  completionPrice: string | null;
};

export type ArtifactKind =
  | "Chapter Summary"
  | "Key Ideas"
  | "Action Plan"
  | "Quiz"
  | "Fluff Filter"
  | "Explanation"
  | "Condensed Chapter"
  | "Custom";

export type GeneratedArtifact = {
  id: string;
  bookId: string;
  sectionHref: string;
  sectionTitle: string;
  kind: ArtifactKind;
  title: string;
  content: string;
  model: string;
  createdAt: string;
};

export type ArtifactViewerSettings = {
  textSize: number;
  lineHeight: number;
  measure: number;
};

export type RequestCostEstimate = {
  inputTokens: number;
  outputTokens: number;
  promptCost: number | null;
  completionCost: number | null;
  totalCost: number | null;
};
