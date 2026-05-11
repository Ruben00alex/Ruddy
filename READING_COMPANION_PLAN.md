# Reading Companion Plan

## Purpose

Build a desktop reading companion that gives users a calm reading surface, tracks focused reading sessions, and uses an LLM to help them internalize the chapter or passage they just read.

The first version should stay scoped to chapter-level ingestion and response. Book-wide retrieval, advanced study systems, and full ebook-library features can come later.

## Current Product Shape

The app has four main surfaces:

- Reader: book or PDF reading surface.
- Session tools: Pomodoro timer, reading goals, and progress tracking.
- Chat companion: LLM chat scoped to the current chapter, page range, session, or selected passage.
- Library/history: book management, reading sessions, saved reviews, notes, and chat history.

## Proposed Stack

- Desktop shell: Rust Tauri.
- LLM provider: OpenRouter.
- Reader/preview: PDF reader or preview component, with text extraction for LLM context.
- Local storage: small local database, likely SQLite.
- Data ownership: local-first for books, messages, sessions, goals, notes, highlights, and generated review artifacts.

## MVP Flow

1. Import or open a PDF/book.
2. Select a chapter or page range manually.
3. Extract text for that chapter or range.
4. Set a reading goal for the session.
5. Start a Pomodoro-backed reading session.
6. Read in the main reading surface.
7. Finish the session and confirm progress.
8. Ask the companion questions or generate review material from the read chapter/session.
9. Persist messages, progress, notes, and generated review output locally.

## Reading Goals

Initial goal types:

- Read for a target number of minutes.
- Read a target number of pages.
- Finish a selected chapter.
- Complete a target number of sessions per week.

Later goal types:

- Finish book by target date.
- Maintain weekly reading cadence.
- Review previously read chapters.
- Convert generated review items into spaced repetition tasks.

## Pomodoro

Initial timer behavior:

- Configurable focus duration.
- Configurable short break.
- Configurable long break.
- Start, pause, resume, and stop controls.
- Associate completed Pomodoro blocks with the current book, chapter, and reading session.
- Prompt for progress confirmation when a session ends.

Later timer behavior:

- Desktop notifications through Tauri.
- Auto-start breaks or next focus block.
- Per-book or per-goal timer presets.
- Session analytics.

## Chat Companion

The chat UI is a first-class workspace panel with controls, not only a prompt box.

Initial controls:

- Context scope: selected passage, current page, current chapter, current reading session.
- Mode: ask, explain, summarize, quiz me, extract key ideas, Socratic tutor.
- Depth: short, medium, detailed.
- Context toggles: include notes, include highlights, include previous messages.
- Output actions: save as note, save as review, convert to questions.

The chat should always make its current context visible, for example:

```text
Context: Chapter 3, Pages 42-57, Current Session
Mode: Quiz me
Depth: Medium
```

## Candidate Local Data Model

- Book
- Chapter
- ReadingSession
- ReadingGoal
- PomodoroBlock
- MessageThread
- Message
- GeneratedReview
- Note
- Highlight

## Key Product Decisions

- The first useful version should be reader-first, with the companion available after a session or on demand.
- The LLM should initially answer only against the selected chapter or session context.
- The app should avoid becoming a generic productivity dashboard in the MVP.
- Pomodoro and goals should remain visually secondary while reading.
- The reading surface should stay calm and focused.
- Do not over-polish the reader before the study workflow exists. The app should first make one book useful end-to-end: read, track a session, and use the companion against the current context.

## Revised Implementation Priority

The current reader is functional enough to move forward. The next work should prioritize the learning workflow over library polish.

1. Sessions and goals.
2. Companion foundation.
3. Minimal notes and generated review artifacts.
4. Reader and library polish.

Reader/library features such as table of contents, covers, metadata cleanup, and deep library management should wait until sessions and companion workflows are working for one imported book.

## Open Questions

- Should the first reader surface prioritize PDF fidelity or extracted-text readability?
- How will chapters be identified in v1: manual page ranges, PDF outline, or text heuristics?
- Should the companion appear as a side panel, bottom panel, or separate tab in the first UI pass?
- Should OpenRouter API keys be stored globally, per profile, or per workspace?
- Is the first target format only PDF, or should EPUB be included early?
- Should generated quizzes and flashcards remain simple saved artifacts or become a separate review system?

## Implementation Phases

### Phase 0: Ideation And Scope

Status: Complete.

Goals:

- Capture product direction.
- Define MVP boundaries.
- Decide the first reading, chat, Pomodoro, and tracking workflows.
- Identify core data entities.

### Phase 1: App Skeleton

Status: Complete.

Goals:

- Create the Tauri/Rust app structure.
- Add the frontend shell.
- Add initial navigation/layout for reader, companion, and library/history.
- Add local database setup.

Completed notes:

- Created a Tauri 2 desktop app scaffold with a Vite/React/TypeScript frontend.
- Added the main app surfaces: Reader, Session, Companion, and Library.
- Added SQLite-backed local book storage through Rust/Tauri commands.
- Added dark default app chrome and reader-focused layout foundations.

### Phase 2: EPUB Reader MVP

Status: Complete.

Goals:

- Import/open EPUB files.
- Store book metadata.
- Render EPUB content in a usable reader.
- Persist reader location/progress.
- Add reader-quality navigation and focus controls.

Completed notes:

- Added native EPUB import through Tauri.
- Persisted imported book metadata and reading location in SQLite.
- Integrated `foliate-js` as the EPUB rendering engine.
- Added paginated reading, previous/next controls, keyboard navigation, click/tap zones, drag/swipe page turns, and horizontal wheel navigation.
- Added focus mode with collapsed app chrome and optional fullscreen request.
- Added auto/double-page spread controls, with double-page spread available in focus mode.
- Added dark reader/app theme and suppressed benign ResizeObserver loop notifications.

Remaining later work:

- Add table of contents navigation.
- Add reader settings persistence for spread mode, theme, margins, typography, and line spacing.
- Improve metadata extraction from EPUB package data instead of using filenames only.
- Add PDF support separately if still desired.

### Phase 2.5: Library Shelf Polish

Status: Complete.

Goals:

- Present imported EPUBs as a responsive cover-art grid rather than a plain list.
- Load embedded EPUB cover art for each imported book.
- Keep a polished fallback cover for EPUBs without usable embedded cover metadata.
- Allow users to remove books from the local Ruddy library without deleting the original EPUB file.
- Keep the Library tab focused on book management instead of showing placeholder history content.

Completed notes:

- Added a cover shelf UI with selected-book state, progress bars, and per-book remove controls.
- Added backend cover extraction via EPUB OPF/manifest metadata and returned covers as data URLs.
- Added a backend delete command that removes the book and related local artifacts, sessions, and Pomodoro blocks from SQLite.
- Removed the placeholder History panel from the Library tab so the shelf uses the full workspace.

### Phase 3: Reading Session Tools

Status: Next.

Goals:

- Replace the mock Pomodoro with a real ticking timer.
- Add session start, pause, resume, reset, and finish flow.
- Tie the active session to the current book.
- Track session duration, start/end timestamps, start/end reading progress, and completed Pomodoro blocks.
- Persist reading sessions and Pomodoro blocks in SQLite.
- Show active session state in the Session view and reader control panel.
- Add a simple finish-session confirmation.

Initial data additions:

- `reading_sessions`
- `pomodoro_blocks`

Implementation notes:

- Keep this scoped to the current selected book.
- Do not build advanced analytics yet.
- Do not require full library management before this works.
- Treat goals as lightweight in this pass: read for target minutes, continue current book, and finish current section/book later.

### Phase 4: Chat Companion

Status: Planned after Phase 3.

Goals:

- Extract readable context from the current EPUB location or section.
- Add OpenRouter configuration and API key storage.
- Wire companion modes for summarize, explain, quiz me, and extract key ideas.
- Send current book/location/session context to the model.
- Store message threads and messages locally.
- Scope companion responses to the current book/current reader location first.
- Save useful outputs as notes or generated reviews in a later minimal artifact pass.

### Phase 5: Review And Progress Views

Status: Not started.

Goals:

- Show reading history.
- Show goal progress.
- Show saved notes, reviews, and generated questions.
- Add basic search or filtering.

## Progress Log

- 2026-05-09: Created durable planning file from initial ideation. Captured the reader, LLM companion, Pomodoro, goal tracking, chat controls, local database, and OpenRouter/Tauri direction.
- 2026-05-11: Completed Library shelf polish with cover-art grid, remove-from-library behavior, cover extraction, and removal of placeholder history content from the Library tab.
