# Ruddy Reading Companion

> **Ruddy** is a local-first desktop reading application designed for active, focused, and distraction-free learning from practical non-fiction. 

Unlike generic e-readers, Ruddy pairs a calm, aesthetic reading environment with structured learning workflows—including Pomodoro-backed focus sessions, reading goals, and an **OpenRouter-powered AI Companion** to analyze, summarize, and generate study artifacts directly from the chapters you read.

---

## 🌟 Key Features

*   📖 **Calm EPUB Reader**
    *   Powered by `foliate-js` with beautiful paginated rendering.
    *   Supports single/double-page spread layouts.
    *   Keyboard navigation, click/tap zones, and swipe animations.
    *   Integrated dark mode and distraction-free focus layouts.
*   ⏳ **Reading Sessions & Pomodoro**
    *   Configurable focus timer, short breaks, and long breaks.
    *   Track reading duration, start/end progress, and completed focus blocks.
    *   Save sessions locally in SQLite for history and analytics.
*   🤖 **OpenRouter AI Companion**
    *   Interactive chat scoped dynamically to the current page, selection, or chapter.
    *   Preconfigured study modes: *Summarize*, *Explain*, *Quiz Me*, *Extract Key Ideas*, or *Socratic Tutor*.
    *   Adjustable response depths (Short, Medium, Detailed).
*   🗃️ **Local-First Library Shelf**
    *   Automatic cover art extraction from imported EPUB files.
    *   Completely offline storage utilizing a local SQLite database for books, sessions, and study artifacts.

---

## 🛠️ Architecture & Tech Stack

```mermaid
graph TD
    A[Vite + React + TS Frontend] -->|Tauri API| B[Tauri v2 Desktop Bridge]
    A -->|OpenRouter API| C[OpenRouter LLM]
    B -->|Rust Backend| D[Local SQLite Database]
    B -->|OPF/Zip Parser| E[EPUB Cover & Text Extraction]
```

*   **Frontend:** React 18, TypeScript, Vite, Plain CSS (for premium, tailored styling).
*   **EPUB Core:** `foliate-js` via a custom custom-element mounting system.
*   **Desktop Shell & Backend:** Tauri v2 (Rust 2021).
*   **Database:** SQLite (`rusqlite` bundled).
*   **API Integrations:** OpenRouter HTTP API (frontend-invoked).

---

## 🚀 Getting Started

### Prerequisites

To build and run Ruddy locally, you need the following installed:
1.  **Node.js** (v18 or higher recommended)
2.  **Rust** (via `rustup`, stable channel)
3.  **Tauri Prerequisites:** Follow the official [Tauri Setup Guide](https://v2.tauri.app/start/prerequisites/) for your operating system.

### Setup Instructions

1.  **Clone the Repository:**
    ```bash
    git clone https://github.com/Ruben00alex/Ruddy.git
    cd Ruddy
    ```

2.  **Install Node Dependencies:**
    ```bash
    npm install
    ```

3.  **Run in Development Mode:**
    To launch the Vite development server and the Tauri desktop window simultaneously:
    ```bash
    npm run tauri dev
    ```

4.  **Build Production Desktop App:**
    ```bash
    npm run tauri build
    ```

---

## 📂 Project Structure

```text
├── src/                      # React Frontend Source Code
│   ├── App.tsx               # Main app state, UI shell, tabs & reader controls
│   ├── main.tsx              # React entrypoint
│   ├── types.ts              # App-wide TS type definitions
│   ├── styles.css            # Custom CSS styles (layouts, dark modes, animations)
│   └── foliate.d.ts          # Typing support for foliate custom element
├── src-tauri/                # Tauri Rust Backend Code
│   ├── src/main.rs           # Tauri commands, SQLite schema & EPUB parser logic
│   ├── Cargo.toml            # Rust dependencies & configuration
│   └── tauri.conf.json       # Tauri app packaging & window settings
├── public/                   # Static assets for the frontend
├── index.html                # App HTML template
└── package.json              # NPM package configurations
```

---

## 🛡️ Security & Environment Variables

Ruddy is built local-first. To prevent credentials and API keys from leaking:
*   OpenRouter API keys are stored client-side in the user's `localStorage`.
*   All environment configuration files (`.env`, `.env.*`) are ignored in [.gitignore](file:///g:/Code/Ruddy/.gitignore) to ensure they are never committed to public branches.

---

## 📄 License

This project is open-source and available under the MIT License.
