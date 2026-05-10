export type AppView = "reader" | "session" | "companion" | "library";

export type Book = {
  id: string;
  title: string;
  author: string | null;
  format: "EPUB";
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

export type CompanionMode =
  | "Ask"
  | "Explain"
  | "Summarize"
  | "Quiz me"
  | "Extract key ideas"
  | "Socratic tutor";

export type CompanionDepth = "Short" | "Medium" | "Detailed";

export type CompanionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};
