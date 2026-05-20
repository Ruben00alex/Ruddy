#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose, Engine as _};
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, State};
use uuid::Uuid;
use zip::ZipArchive;

#[derive(Serialize)]
struct AppHealth {
    status: &'static str,
    storage: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredBook {
    id: String,
    title: String,
    author: Option<String>,
    format: String,
    file_path: String,
    current_location: Option<String>,
    progress_percent: f64,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EpubSection {
    index: usize,
    id: String,
    href: String,
    title: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EpubSectionText {
    index: usize,
    id: String,
    href: String,
    title: String,
    text: String,
    word_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GeneratedArtifact {
    id: String,
    book_id: String,
    section_href: String,
    section_title: String,
    kind: String,
    title: String,
    content: String,
    model: String,
    created_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateGeneratedArtifactInput {
    book_id: String,
    section_href: String,
    section_title: String,
    kind: String,
    title: String,
    content: String,
    model: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadingSession {
    id: String,
    book_id: String,
    book_title: String,
    status: String,
    target_minutes: i64,
    focus_minutes: i64,
    break_minutes: i64,
    started_at: String,
    ended_at: Option<String>,
    elapsed_seconds: i64,
    start_location: Option<String>,
    start_progress_percent: f64,
    end_location: Option<String>,
    end_progress_percent: Option<f64>,
    completed_focus_blocks: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PomodoroBlock {
    id: String,
    session_id: String,
    book_id: String,
    started_at: String,
    ended_at: String,
    duration_seconds: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartReadingSessionInput {
    book_id: String,
    target_minutes: i64,
    focus_minutes: i64,
    break_minutes: i64,
    start_location: Option<String>,
    start_progress_percent: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateReadingSessionInput {
    session_id: String,
    status: String,
    elapsed_seconds: i64,
    completed_focus_blocks: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinishReadingSessionInput {
    session_id: String,
    elapsed_seconds: i64,
    completed_focus_blocks: i64,
    end_location: Option<String>,
    end_progress_percent: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreatePomodoroBlockInput {
    session_id: String,
    book_id: String,
    duration_seconds: i64,
}

struct AppState {
    db: Mutex<Connection>,
}

#[tauri::command]
fn app_health() -> AppHealth {
    AppHealth {
        status: "ready",
        storage: "sqlite ready",
    }
}

#[tauri::command]
fn import_book(state: State<'_, AppState>) -> Result<Option<StoredBook>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Books", &["epub", "pdf"])
        .add_filter("EPUB books", &["epub"])
        .add_filter("PDF documents", &["pdf"])
        .pick_file()
    else {
        return Ok(None);
    };

    let format = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_uppercase())
        .filter(|value| matches!(value.as_str(), "EPUB" | "PDF"))
        .ok_or_else(|| "Only EPUB and PDF files can be imported".to_string())?;
    let title = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("Untitled book")
        .to_string();
    let now = Utc::now().to_rfc3339();
    let book = StoredBook {
        id: Uuid::new_v4().to_string(),
        title,
        author: None,
        format,
        file_path: path.to_string_lossy().to_string(),
        current_location: None,
        progress_percent: 0.0,
        created_at: now.clone(),
        updated_at: now,
    };

    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "INSERT INTO books (
            id, title, author, format, file_path, current_location, progress_percent, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            book.id,
            book.title,
            book.author,
            book.format,
            book.file_path,
            book.current_location,
            book.progress_percent,
            book.created_at,
            book.updated_at
        ],
    )
    .map_err(|error| error.to_string())?;

    Ok(Some(book))
}

#[tauri::command]
fn import_epub_book(state: State<'_, AppState>) -> Result<Option<StoredBook>, String> {
    import_book(state)
}

#[tauri::command]
fn list_books(state: State<'_, AppState>) -> Result<Vec<StoredBook>, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    let mut statement = db
        .prepare(
            "SELECT id, title, author, format, file_path, current_location, progress_percent, created_at, updated_at
             FROM books
             ORDER BY updated_at DESC",
        )
        .map_err(|error| error.to_string())?;

    let books = statement
        .query_map([], |row| {
            Ok(StoredBook {
                id: row.get(0)?,
                title: row.get(1)?,
                author: row.get(2)?,
                format: row.get(3)?,
                file_path: row.get(4)?,
                current_location: row.get(5)?,
                progress_percent: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;

    Ok(books)
}

#[tauri::command]
fn delete_book(state: State<'_, AppState>, book_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "DELETE FROM pomodoro_blocks WHERE book_id = ?1",
        params![&book_id],
    )
    .map_err(|error| error.to_string())?;
    db.execute(
        "DELETE FROM generated_artifacts WHERE book_id = ?1",
        params![&book_id],
    )
    .map_err(|error| error.to_string())?;
    db.execute(
        "DELETE FROM reading_sessions WHERE book_id = ?1",
        params![&book_id],
    )
    .map_err(|error| error.to_string())?;
    db.execute("DELETE FROM books WHERE id = ?1", params![book_id])
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn read_book_file(state: State<'_, AppState>, book_id: String) -> Result<String, String> {
    let file_path = get_book_path(&state, &book_id)?;
    let bytes = fs::read(file_path).map_err(|error| error.to_string())?;
    Ok(general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
fn read_book_cover(state: State<'_, AppState>, book_id: String) -> Result<Option<String>, String> {
    let (file_path, format) = get_book_file(&state, &book_id)?;
    if format != "EPUB" {
        return Ok(None);
    }
    let mut archive = open_epub_archive(&file_path)?;
    let opf_path = find_opf_path(&mut archive)?;
    let opf = read_zip_text(&mut archive, &opf_path)?;
    let Some((cover_path, media_type)) = find_cover_image(&opf, &opf_path)? else {
        return Ok(None);
    };

    let mut file = archive
        .by_name(&cover_path)
        .map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    Ok(Some(format!(
        "data:{};base64,{}",
        media_type,
        general_purpose::STANDARD.encode(bytes)
    )))
}

#[tauri::command]
fn list_epub_sections(
    state: State<'_, AppState>,
    book_id: String,
) -> Result<Vec<EpubSection>, String> {
    let file_path = get_book_path(&state, &book_id)?;
    let mut archive = open_epub_archive(&file_path)?;
    let opf_path = find_opf_path(&mut archive)?;
    let opf = read_zip_text(&mut archive, &opf_path)?;
    parse_spine_sections(&opf, &opf_path)
}

#[tauri::command]
fn read_epub_section(
    state: State<'_, AppState>,
    book_id: String,
    href: String,
) -> Result<String, String> {
    let file_path = get_book_path(&state, &book_id)?;
    let mut archive = open_epub_archive(&file_path)?;
    let mut html = read_zip_text(&mut archive, &href)?;
    html = strip_scripts(&html);
    Ok(html)
}

#[tauri::command]
fn read_epub_section_text(
    state: State<'_, AppState>,
    book_id: String,
    href: String,
) -> Result<EpubSectionText, String> {
    let file_path = get_book_path(&state, &book_id)?;
    let mut archive = open_epub_archive(&file_path)?;
    let opf_path = find_opf_path(&mut archive)?;
    let opf = read_zip_text(&mut archive, &opf_path)?;
    let sections = parse_spine_sections(&opf, &opf_path)?;
    let section = sections
        .iter()
        .find(|section| section.href == href)
        .ok_or_else(|| "EPUB section was not found in the book spine".to_string())?;
    let html = read_zip_text(&mut archive, &section.href)?;
    let text = extract_readable_text(&html);
    let word_count = text.split_whitespace().count();

    Ok(EpubSectionText {
        index: section.index,
        id: section.id.clone(),
        href: section.href.clone(),
        title: section.title.clone(),
        text,
        word_count,
    })
}

#[tauri::command]
fn update_book_location(
    state: State<'_, AppState>,
    book_id: String,
    location: String,
    progress_percent: f64,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "UPDATE books
         SET current_location = ?1, progress_percent = ?2, updated_at = ?3
         WHERE id = ?4",
        params![
            location,
            progress_percent.clamp(0.0, 100.0),
            Utc::now().to_rfc3339(),
            book_id
        ],
    )
    .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
fn create_generated_artifact(
    state: State<'_, AppState>,
    input: CreateGeneratedArtifactInput,
) -> Result<GeneratedArtifact, String> {
    let artifact = GeneratedArtifact {
        id: Uuid::new_v4().to_string(),
        book_id: input.book_id,
        section_href: input.section_href,
        section_title: input.section_title,
        kind: input.kind,
        title: input.title,
        content: input.content,
        model: input.model,
        created_at: Utc::now().to_rfc3339(),
    };

    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "INSERT INTO generated_artifacts (
            id, book_id, section_href, section_title, kind, title, content, model, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            artifact.id,
            artifact.book_id,
            artifact.section_href,
            artifact.section_title,
            artifact.kind,
            artifact.title,
            artifact.content,
            artifact.model,
            artifact.created_at
        ],
    )
    .map_err(|error| error.to_string())?;

    Ok(artifact)
}

#[tauri::command]
fn list_generated_artifacts(
    state: State<'_, AppState>,
    book_id: Option<String>,
) -> Result<Vec<GeneratedArtifact>, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    let mut artifacts = Vec::new();

    if let Some(book_id) = book_id {
        let mut statement = db
            .prepare(
                "SELECT id, book_id, section_href, section_title, kind, title, content, model, created_at
                 FROM generated_artifacts
                 WHERE book_id = ?1
                 ORDER BY created_at DESC",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![book_id], map_generated_artifact)
            .map_err(|error| error.to_string())?;
        for row in rows {
            artifacts.push(row.map_err(|error| error.to_string())?);
        }
    } else {
        let mut statement = db
            .prepare(
                "SELECT id, book_id, section_href, section_title, kind, title, content, model, created_at
                 FROM generated_artifacts
                 ORDER BY created_at DESC",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], map_generated_artifact)
            .map_err(|error| error.to_string())?;
        for row in rows {
            artifacts.push(row.map_err(|error| error.to_string())?);
        }
    }

    Ok(artifacts)
}

#[tauri::command]
fn start_reading_session(
    state: State<'_, AppState>,
    input: StartReadingSessionInput,
) -> Result<ReadingSession, String> {
    let now = Utc::now().to_rfc3339();
    let session_id = Uuid::new_v4().to_string();
    let db = state.db.lock().map_err(|error| error.to_string())?;

    db.execute(
        "INSERT INTO reading_sessions (
            id, book_id, status, target_minutes, focus_minutes, break_minutes,
            started_at, ended_at, elapsed_seconds, start_location, start_progress_percent,
            end_location, end_progress_percent, completed_focus_blocks
        ) VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?6, NULL, 0, ?7, ?8, NULL, NULL, 0)",
        params![
            &session_id,
            input.book_id,
            input.target_minutes.max(1),
            input.focus_minutes.max(1),
            input.break_minutes.max(1),
            now,
            input.start_location,
            input.start_progress_percent.clamp(0.0, 100.0)
        ],
    )
    .map_err(|error| error.to_string())?;

    query_reading_session(&db, &session_id)
}

#[tauri::command]
fn update_reading_session(
    state: State<'_, AppState>,
    input: UpdateReadingSessionInput,
) -> Result<ReadingSession, String> {
    let status = match input.status.as_str() {
        "active" | "paused" => input.status,
        _ => return Err("Session status must be active or paused".to_string()),
    };
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "UPDATE reading_sessions
         SET status = ?1, elapsed_seconds = ?2, completed_focus_blocks = ?3
         WHERE id = ?4 AND status != 'completed'",
        params![
            status,
            input.elapsed_seconds.max(0),
            input.completed_focus_blocks.max(0),
            &input.session_id
        ],
    )
    .map_err(|error| error.to_string())?;

    query_reading_session(&db, &input.session_id)
}

#[tauri::command]
fn finish_reading_session(
    state: State<'_, AppState>,
    input: FinishReadingSessionInput,
) -> Result<ReadingSession, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "UPDATE reading_sessions
         SET status = 'completed',
             ended_at = ?1,
             elapsed_seconds = ?2,
             completed_focus_blocks = ?3,
             end_location = ?4,
             end_progress_percent = ?5
         WHERE id = ?6",
        params![
            Utc::now().to_rfc3339(),
            input.elapsed_seconds.max(0),
            input.completed_focus_blocks.max(0),
            input.end_location,
            input.end_progress_percent.map(|value| value.clamp(0.0, 100.0)),
            &input.session_id
        ],
    )
    .map_err(|error| error.to_string())?;

    query_reading_session(&db, &input.session_id)
}

#[tauri::command]
fn list_reading_sessions(
    state: State<'_, AppState>,
    book_id: Option<String>,
) -> Result<Vec<ReadingSession>, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    let mut sessions = Vec::new();

    if let Some(book_id) = book_id {
        let sql = reading_session_select_sql(
            "WHERE reading_sessions.book_id = ?1 ORDER BY started_at DESC LIMIT 30",
        );
        let mut statement = db
            .prepare(&sql)
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![book_id], map_reading_session)
            .map_err(|error| error.to_string())?;
        for row in rows {
            sessions.push(row.map_err(|error| error.to_string())?);
        }
    } else {
        let sql = reading_session_select_sql("ORDER BY started_at DESC LIMIT 30");
        let mut statement = db
            .prepare(&sql)
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], map_reading_session)
            .map_err(|error| error.to_string())?;
        for row in rows {
            sessions.push(row.map_err(|error| error.to_string())?);
        }
    }

    Ok(sessions)
}

#[tauri::command]
fn create_pomodoro_block(
    state: State<'_, AppState>,
    input: CreatePomodoroBlockInput,
) -> Result<PomodoroBlock, String> {
    let ended_at = Utc::now();
    let duration_seconds = input.duration_seconds.max(1);
    let started_at = ended_at - chrono::Duration::seconds(duration_seconds);
    let block = PomodoroBlock {
        id: Uuid::new_v4().to_string(),
        session_id: input.session_id,
        book_id: input.book_id,
        started_at: started_at.to_rfc3339(),
        ended_at: ended_at.to_rfc3339(),
        duration_seconds,
    };

    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.execute(
        "INSERT INTO pomodoro_blocks (
            id, session_id, book_id, started_at, ended_at, duration_seconds
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            &block.id,
            &block.session_id,
            &block.book_id,
            &block.started_at,
            &block.ended_at,
            block.duration_seconds
        ],
    )
    .map_err(|error| error.to_string())?;

    db.execute(
        "UPDATE reading_sessions
         SET completed_focus_blocks = completed_focus_blocks + 1
         WHERE id = ?1 AND status != 'completed'",
        params![&block.session_id],
    )
    .map_err(|error| error.to_string())?;

    Ok(block)
}

fn map_generated_artifact(row: &rusqlite::Row) -> rusqlite::Result<GeneratedArtifact> {
    Ok(GeneratedArtifact {
        id: row.get(0)?,
        book_id: row.get(1)?,
        section_href: row.get(2)?,
        section_title: row.get(3)?,
        kind: row.get(4)?,
        title: row.get(5)?,
        content: row.get(6)?,
        model: row.get(7)?,
        created_at: row.get(8)?,
    })
}

fn query_reading_session(db: &Connection, session_id: &str) -> Result<ReadingSession, String> {
    let sql = reading_session_select_sql("WHERE reading_sessions.id = ?1");
    db.query_row(
        &sql,
        params![session_id],
        map_reading_session,
    )
    .map_err(|error| error.to_string())
}

fn reading_session_select_sql(suffix: &str) -> String {
    format!(
        "SELECT reading_sessions.id,
                reading_sessions.book_id,
                books.title,
                reading_sessions.status,
                reading_sessions.target_minutes,
                reading_sessions.focus_minutes,
                reading_sessions.break_minutes,
                reading_sessions.started_at,
                reading_sessions.ended_at,
                reading_sessions.elapsed_seconds,
                reading_sessions.start_location,
                reading_sessions.start_progress_percent,
                reading_sessions.end_location,
                reading_sessions.end_progress_percent,
                reading_sessions.completed_focus_blocks
         FROM reading_sessions
         JOIN books ON books.id = reading_sessions.book_id
         {suffix}"
    )
}

fn map_reading_session(row: &rusqlite::Row) -> rusqlite::Result<ReadingSession> {
    Ok(ReadingSession {
        id: row.get(0)?,
        book_id: row.get(1)?,
        book_title: row.get(2)?,
        status: row.get(3)?,
        target_minutes: row.get(4)?,
        focus_minutes: row.get(5)?,
        break_minutes: row.get(6)?,
        started_at: row.get(7)?,
        ended_at: row.get(8)?,
        elapsed_seconds: row.get(9)?,
        start_location: row.get(10)?,
        start_progress_percent: row.get(11)?,
        end_location: row.get(12)?,
        end_progress_percent: row.get(13)?,
        completed_focus_blocks: row.get(14)?,
    })
}

fn get_book_path(state: &State<'_, AppState>, book_id: &str) -> Result<String, String> {
    get_book_file(state, book_id).map(|(file_path, _)| file_path)
}

fn get_book_file(state: &State<'_, AppState>, book_id: &str) -> Result<(String, String), String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.query_row(
        "SELECT file_path, format FROM books WHERE id = ?1",
        params![book_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .map_err(|error| error.to_string())
}

fn open_epub_archive(file_path: &str) -> Result<ZipArchive<File>, String> {
    let file = File::open(file_path).map_err(|error| error.to_string())?;
    ZipArchive::new(file).map_err(|error| error.to_string())
}

fn read_zip_text(archive: &mut ZipArchive<File>, path: &str) -> Result<String, String> {
    let mut file = archive.by_name(path).map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

fn find_opf_path(archive: &mut ZipArchive<File>) -> Result<String, String> {
    let container = read_zip_text(archive, "META-INF/container.xml")?;
    let document = roxmltree::Document::parse(&container).map_err(|error| error.to_string())?;
    document
        .descendants()
        .find(|node| node.has_tag_name("rootfile"))
        .and_then(|node| node.attribute("full-path"))
        .map(String::from)
        .ok_or_else(|| "EPUB package path not found in container.xml".to_string())
}

fn parse_spine_sections(opf: &str, opf_path: &str) -> Result<Vec<EpubSection>, String> {
    let document = roxmltree::Document::parse(opf).map_err(|error| error.to_string())?;
    let opf_base = parent_dir(opf_path);
    let mut manifest = HashMap::new();

    for item in document
        .descendants()
        .filter(|node| node.has_tag_name("item"))
    {
        if let (Some(id), Some(href)) = (item.attribute("id"), item.attribute("href")) {
            manifest.insert(id.to_string(), href.to_string());
        }
    }

    let sections = document
        .descendants()
        .filter(|node| node.has_tag_name("itemref"))
        .filter_map(|itemref| itemref.attribute("idref"))
        .filter_map(|idref| manifest.get(idref).map(|href| (idref, href)))
        .enumerate()
        .map(|(index, (idref, href))| {
            let normalized = normalize_zip_path(&opf_base, href);
            EpubSection {
                index,
                id: idref.to_string(),
                title: section_title(&normalized, index),
                href: normalized,
            }
        })
        .collect::<Vec<_>>();

    if sections.is_empty() {
        return Err("EPUB spine did not contain readable sections".to_string());
    }

    Ok(sections)
}

fn find_cover_image(opf: &str, opf_path: &str) -> Result<Option<(String, String)>, String> {
    let document = roxmltree::Document::parse(opf).map_err(|error| error.to_string())?;
    let opf_base = parent_dir(opf_path);
    let manifest_items = document
        .descendants()
        .filter(|node| node.has_tag_name("item"))
        .filter_map(|node| {
            Some((
                node.attribute("id")?.to_string(),
                node.attribute("href")?.to_string(),
                node.attribute("media-type").unwrap_or("").to_string(),
                node.attribute("properties").unwrap_or("").to_string(),
            ))
        })
        .collect::<Vec<_>>();

    if let Some((_, href, media_type, _)) = manifest_items
        .iter()
        .find(|(_, _, media_type, properties)| {
            is_image_media_type(media_type) && properties.split_whitespace().any(|value| value == "cover-image")
        })
    {
        return Ok(Some((
            normalize_zip_path(&opf_base, href),
            media_type.to_string(),
        )));
    }

    let cover_id = document
        .descendants()
        .find(|node| {
            node.has_tag_name("meta")
                && node.attribute("name") == Some("cover")
                && node.attribute("content").is_some()
        })
        .and_then(|node| node.attribute("content"));

    if let Some(cover_id) = cover_id {
        if let Some((_, href, media_type, _)) = manifest_items
            .iter()
            .find(|(id, _, media_type, _)| id == cover_id && is_image_media_type(media_type))
        {
            return Ok(Some((
                normalize_zip_path(&opf_base, href),
                media_type.to_string(),
            )));
        }
    }

    Ok(manifest_items
        .iter()
        .find(|(id, href, media_type, _)| {
            is_image_media_type(media_type)
                && format!("{id} {href}").to_lowercase().contains("cover")
        })
        .or_else(|| {
            manifest_items
                .iter()
                .find(|(_, _, media_type, _)| is_image_media_type(media_type))
        })
        .map(|(_, href, media_type, _)| {
            (
                normalize_zip_path(&opf_base, href),
                media_type.to_string(),
            )
        }))
}

fn is_image_media_type(media_type: &str) -> bool {
    matches!(
        media_type,
        "image/jpeg" | "image/jpg" | "image/png" | "image/webp" | "image/gif" | "image/svg+xml"
    )
}

fn parent_dir(path: &str) -> String {
    path.rsplit_once('/')
        .map(|(parent, _)| parent.to_string())
        .unwrap_or_default()
}

fn normalize_zip_path(base: &str, href: &str) -> String {
    let href_without_fragment = href.split('#').next().unwrap_or(href).replace('\\', "/");
    let combined = if base.is_empty() {
        href_without_fragment
    } else {
        format!("{base}/{href_without_fragment}")
    };
    let mut parts = Vec::new();
    for part in combined.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            value => parts.push(value),
        }
    }
    parts.join("/")
}

fn section_title(path: &str, index: usize) -> String {
    path.rsplit('/')
        .next()
        .and_then(|file_name| file_name.rsplit_once('.').map(|(stem, _)| stem))
        .filter(|value| !value.is_empty())
        .map(|value| value.replace(['_', '-'], " "))
        .unwrap_or_else(|| format!("Section {}", index + 1))
}

fn strip_scripts(html: &str) -> String {
    let mut result = String::with_capacity(html.len());
    let mut cursor = 0;
    let lower = html.to_lowercase();

    while let Some(relative_start) = lower[cursor..].find("<script") {
        let start = cursor + relative_start;
        result.push_str(&html[cursor..start]);
        let after_start = lower[start..]
            .find("</script>")
            .map(|end| start + end + "</script>".len())
            .unwrap_or(html.len());
        cursor = after_start;
    }

    result.push_str(&html[cursor..]);
    result
}

fn extract_readable_text(html: &str) -> String {
    let without_scripts = strip_scripts(html);
    if let Ok(document) = roxmltree::Document::parse(&without_scripts) {
        let root = document
            .descendants()
            .find(|node| node.has_tag_name("body"))
            .unwrap_or_else(|| document.root_element());
        let mut text = String::new();
        collect_node_text(root, &mut text);
        return normalize_text(&text);
    }

    normalize_text(&strip_tags(&without_scripts))
}

fn collect_node_text(node: roxmltree::Node, output: &mut String) {
    if node.is_text() {
        if let Some(text) = node.text() {
            output.push_str(text);
            output.push(' ');
        }
        return;
    }

    if node.is_element() {
        let tag_name = node.tag_name().name();
        if matches!(tag_name, "script" | "style" | "nav" | "head") {
            return;
        }
        if is_block_tag(tag_name) {
            output.push('\n');
        }
    }

    for child in node.children() {
        collect_node_text(child, output);
    }

    if node.is_element() && is_block_tag(node.tag_name().name()) {
        output.push('\n');
    }
}

fn is_block_tag(tag_name: &str) -> bool {
    matches!(
        tag_name,
        "address"
            | "article"
            | "aside"
            | "blockquote"
            | "br"
            | "dd"
            | "div"
            | "dl"
            | "dt"
            | "figcaption"
            | "figure"
            | "footer"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "header"
            | "hr"
            | "li"
            | "main"
            | "ol"
            | "p"
            | "pre"
            | "section"
            | "table"
            | "tr"
            | "ul"
    )
}

fn strip_tags(html: &str) -> String {
    let mut output = String::with_capacity(html.len());
    let mut in_tag = false;

    for character in html.chars() {
        match character {
            '<' => {
                in_tag = true;
                output.push(' ');
            }
            '>' => {
                in_tag = false;
                output.push(' ');
            }
            _ if !in_tag => output.push(character),
            _ => {}
        }
    }

    output
}

fn normalize_text(text: &str) -> String {
    let mut paragraphs = Vec::new();
    for paragraph in text.lines() {
        let normalized = paragraph.split_whitespace().collect::<Vec<_>>().join(" ");
        if !normalized.is_empty() {
            paragraphs.push(decode_basic_entities(&normalized));
        }
    }
    paragraphs.join("\n\n")
}

fn decode_basic_entities(value: &str) -> String {
    value
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn open_database(app_data_dir: &Path) -> Result<Connection, String> {
    fs::create_dir_all(app_data_dir).map_err(|error| error.to_string())?;
    let db_path = app_data_dir.join("reading-companion.sqlite3");
    let db = Connection::open(db_path).map_err(|error| error.to_string())?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS books (
            id TEXT PRIMARY KEY NOT NULL,
            title TEXT NOT NULL,
            author TEXT,
            format TEXT NOT NULL,
            file_path TEXT NOT NULL,
            current_location TEXT,
            progress_percent REAL NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS generated_artifacts (
            id TEXT PRIMARY KEY NOT NULL,
            book_id TEXT NOT NULL,
            section_href TEXT NOT NULL,
            section_title TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            model TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_generated_artifacts_book_created
            ON generated_artifacts(book_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS reading_sessions (
            id TEXT PRIMARY KEY NOT NULL,
            book_id TEXT NOT NULL,
            status TEXT NOT NULL,
            target_minutes INTEGER NOT NULL,
            focus_minutes INTEGER NOT NULL,
            break_minutes INTEGER NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            elapsed_seconds INTEGER NOT NULL DEFAULT 0,
            start_location TEXT,
            start_progress_percent REAL NOT NULL DEFAULT 0,
            end_location TEXT,
            end_progress_percent REAL,
            completed_focus_blocks INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_reading_sessions_book_started
            ON reading_sessions(book_id, started_at DESC);

        CREATE TABLE IF NOT EXISTS pomodoro_blocks (
            id TEXT PRIMARY KEY NOT NULL,
            session_id TEXT NOT NULL,
            book_id TEXT NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT NOT NULL,
            duration_seconds INTEGER NOT NULL,
            FOREIGN KEY(session_id) REFERENCES reading_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_pomodoro_blocks_session_started
            ON pomodoro_blocks(session_id, started_at DESC);",
    )
    .map_err(|error| error.to_string())?;
    Ok(db)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir: PathBuf = app
                .path()
                .app_data_dir()
                .map_err(|error| Box::<dyn std::error::Error>::from(error))?;
            let db = open_database(&app_data_dir).map_err(Box::<dyn std::error::Error>::from)?;
            app.manage(AppState { db: Mutex::new(db) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_health,
            create_pomodoro_block,
            delete_book,
            create_generated_artifact,
            finish_reading_session,
            import_book,
            import_epub_book,
            list_generated_artifacts,
            list_books,
            list_reading_sessions,
            read_book_cover,
            read_book_file,
            list_epub_sections,
            read_epub_section,
            read_epub_section_text,
            start_reading_session,
            update_reading_session,
            update_book_location
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Ruddy Reading Companion");
}
