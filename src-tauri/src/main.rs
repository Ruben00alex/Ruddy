#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose, Engine as _};
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::Serialize;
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
fn import_epub_book(state: State<'_, AppState>) -> Result<Option<StoredBook>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("EPUB books", &["epub"])
        .pick_file()
    else {
        return Ok(None);
    };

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
        format: "EPUB".to_string(),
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
fn read_book_file(state: State<'_, AppState>, book_id: String) -> Result<String, String> {
    let file_path = get_book_path(&state, &book_id)?;
    let bytes = fs::read(file_path).map_err(|error| error.to_string())?;
    Ok(general_purpose::STANDARD.encode(bytes))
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

fn get_book_path(state: &State<'_, AppState>, book_id: &str) -> Result<String, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.query_row(
        "SELECT file_path FROM books WHERE id = ?1",
        params![book_id],
        |row| row.get(0),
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
        );",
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
            import_epub_book,
            list_books,
            read_book_file,
            list_epub_sections,
            read_epub_section,
            update_book_location
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Ruddy Reading Companion");
}
