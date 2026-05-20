# Agent Working Instructions

These instructions define how AI coding agents should work in this repository.

## Architecture And Stack Reference

Use this section as the first-pass repo map before reading files. Read only the specific files needed for the task after this.

### Product Direction

Ruddy Reading Companion is a local-first desktop reading app. It focuses on importing EPUBs, reading in a calm desktop UI, tracking focused reading sessions, and generating durable study artifacts from the selected chapter through OpenRouter-backed LLM calls.

The product should stay reader-first. Companion features should help extract useful advice, summaries, quizzes, explanations, and condensed chapters from practical nonfiction without turning the app into a generic productivity dashboard.

### Frontend

- Framework: Vite, React 18, TypeScript.
- Styling: plain CSS in `src/styles.css`.
- Desktop bridge: `@tauri-apps/api`.
- EPUB reader: `foliate-js`, mounted through the custom element imported from `foliate-js/view.js`.
- LLM provider calls: OpenRouter HTTP API from the frontend.

Key frontend files:

- `src/main.tsx`: React bootstrap and global stylesheet import.
- `src/App.tsx`: main application state and nearly all UI behavior. Contains the app shell, reader view, Foliate reader integration, session/Pomodoro view, companion/artifact workflow, OpenRouter model/completion calls, and library view.
- `src/types.ts`: shared frontend domain types for books, EPUB sections, reader settings, sessions, companion modes, artifacts, OpenRouter settings, and request cost estimates.
- `src/styles.css`: full application styling for shell, reader, session, companion, artifact drawer, library, dialogs, and responsive states.
- `src/foliate.d.ts`: local typing support for the Foliate custom element.

Important frontend surfaces:

- Reader: EPUB display, reading controls, theme/font/page-width settings, progress updates.
- Session: reading session state, Pomodoro timing, session history, focus block persistence.
- Companion: chapter text selection, modes/depths, cost estimate safe mode, OpenRouter settings, generated artifact persistence and viewer.
- Library: EPUB import, cover loading, book selection/removal, progress display.

### Backend

- Desktop shell/backend: Tauri 2.
- Backend language: Rust 2021.
- Local storage: SQLite through `rusqlite` with the bundled SQLite feature.
- EPUB parsing: ZIP archive reading plus OPF/spine parsing using `zip` and `roxmltree`.
- Native dialogs: `rfd` for EPUB import.

Key backend files:

- `src-tauri/src/main.rs`: Tauri commands, SQLite schema setup, EPUB file reading, cover extraction, section parsing, readable text extraction, book/session/artifact persistence, and application startup.
- `src-tauri/Cargo.toml`: Rust dependencies and package metadata.
- `src-tauri/tauri.conf.json`: Tauri app identity, dev/build commands, window size, and bundle settings.
- `src-tauri/capabilities/default.json`: Tauri permission capabilities.

Important Tauri commands exposed to the frontend:

- Library/books: `import_epub_book`, `list_books`, `delete_book`, `read_book_file`, `read_book_cover`, `update_book_location`.
- EPUB structure/text: `list_epub_sections`, `read_epub_section`, `read_epub_section_text`.
- Artifacts: `create_generated_artifact`, `list_generated_artifacts`.
- Sessions/Pomodoro: `start_reading_session`, `update_reading_session`, `finish_reading_session`, `list_reading_sessions`, `create_pomodoro_block`.
- Health: `app_health`.

### Data And Storage

The SQLite database is created in the app data directory as `reading-companion.sqlite3`.

Current tables:

- `books`: imported EPUB metadata, file path, current location, and progress.
- `generated_artifacts`: saved companion outputs tied to a book and EPUB section.
- `reading_sessions`: session timing, status, starting/ending locations, progress, and completed focus block count.
- `pomodoro_blocks`: completed focus blocks tied to a session and book.

The app stores some frontend preferences in `localStorage`, including reader settings, OpenRouter settings, and artifact viewer settings.

### Planning And Product Notes

- `READING_COMPANION_PLAN.md`: durable product plan, implementation phases, and product decisions. Update this only when requested or after the user has verified completed larger work and approves documenting it.

### Verification Commands

Use the smallest relevant verification for the change:

- Frontend/type/build check: `npm run build`
- Tauri/Rust compile check: run `cargo check` from `src-tauri`
- Development server: `npm run dev`
- Tauri app development: `npm run tauri dev`

For docs-only changes, reading the edited markdown back is usually enough.

## Required Workflow

Match the amount of process to the risk and size of the request.

### Small Or Low-Risk Changes

For small bug fixes, typo/copy edits, narrow styling fixes, obvious TypeScript/Rust corrections, documentation-only updates, and other clearly scoped low-risk requests:

1. Proceed directly after briefly stating what you are changing.
2. Keep the edit tightly scoped.
3. Run a reasonable targeted check when practical.
4. Report what changed, what was verified, and how the user can test it.

Do not force a detailed plan approval or manual user verification gate for every small request.

### Larger Or Riskier Changes

Write a detailed plan first when the user asks for or the task involves any of the following:

- Large features or multi-step feature work.
- Architectural changes.
- Broad refactors.
- Data model, persistence, migration, or storage behavior changes.
- Security-sensitive changes, credential handling, or API key storage changes.
- Major UI/workflow changes.
- Changes with meaningful regression risk.
- Ambiguous requests where implementation direction is not clear.

For these larger or riskier changes:

1. Explain the intended implementation approach.
2. List the files or areas expected to change.
3. Call out open questions, assumptions, risks, and verification steps.
4. Do not start implementation until the user has read, verified, and explicitly accepted the plan.
5. If implementation needs to materially change direction, stop and ask for approval before continuing.

### After Implementation

After implementing any non-trivial change:

1. Run reasonable automated checks yourself and report the results.
2. Tell the user what changed and how to test it.
3. Ask for manual verification only when the change is large, risky, visual/UX-heavy, architecture-related, persistence-related, or cannot be confidently validated through automated/local checks.
4. Do not commit before the user confirms the implementation works and explicitly approves committing.

## Planning Markdown

Use repository planning markdown files for durable plans, decisions, and implementation notes when requested or when the user has approved documenting completed larger work.

Do not update planning markdown as a substitute for required user approval on larger or riskier changes.

## Communication Expectations

- Be explicit and practical.
- Prefer concrete file paths and checklists.
- Separate planning, implementation, verification, documentation, and commit steps when the task is large enough to need that structure.
- For small tasks, keep communication concise and action-oriented.
- At the end of an implementation, tell the user what changed and how to test the changes.
- If the user says the agent misunderstood, stop and realign before making further changes.
- Preserve unrelated user changes and do not revert work you did not make.
