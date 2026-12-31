import Database from 'better-sqlite3';
import path from 'path';

export function detectChapterLevel(title: string): number {
  if (/第\s*[一二三四五六七八九十百千\d]+\s*卷/.test(title)) return 1;
  if (/第\s*[一二三四五六七八九十百千\d]+\s*章/.test(title)) return 2;
  if (/^\s*[第]?[一二三四五六七八九十\d]+\s*[节话回集篇部]/.test(title)) return 2;
  return 0;
}

const DB_PATH = path.resolve(process.cwd(), 'data/txthub.db');

let db: Database.Database;

export function getDb(): Database.Database {
  if (db) return db;

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initTables(db);

  return db;
}

function initTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '佚名',
      publisher TEXT,
      description TEXT,
      language TEXT NOT NULL DEFAULT 'zh-CN',
      isbn TEXT,
      cover_path TEXT,
      file_path TEXT NOT NULL,
      file_format TEXT NOT NULL DEFAULT 'epub',
      file_size INTEGER NOT NULL DEFAULT 0,
      upload_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS book_categories (
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      PRIMARY KEY (book_id, category_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS book_tags (
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (book_id, tag_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_books (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'want',
      progress REAL NOT NULL DEFAULT 0,
      current_cfi TEXT,
      last_read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, book_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      chapter_id TEXT,
      cfi TEXT,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS highlights (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      chapter_id TEXT,
      cfi TEXT,
      text TEXT,
      color TEXT NOT NULL DEFAULT 'yellow',
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      chapter_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `);

  try { db.exec(`ALTER TABLE user_books ADD COLUMN last_chapter_id TEXT`); } catch {}
  try { db.exec(`ALTER TABLE chapters ADD COLUMN level INTEGER NOT NULL DEFAULT 0`); } catch {}
  try { db.exec(`ALTER TABLE user_books ADD COLUMN locator TEXT`); } catch {}
  try { db.exec(`ALTER TABLE user_books ADD COLUMN version INTEGER NOT NULL DEFAULT 1`); } catch {}
  try { db.exec(`ALTER TABLE user_books ADD COLUMN updated_at TEXT`); } catch {}
  try { db.exec(`ALTER TABLE books ADD COLUMN content_hash TEXT`); } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS tts_progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      locator TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, book_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS reading_sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_seconds REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS deleted_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL,
      deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
      delete_type TEXT NOT NULL DEFAULT 'shelf'
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      setting_key TEXT NOT NULL,
      setting_value TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, setting_key)
    )
  `);

  const needsBackfill = db.prepare(
    `SELECT COUNT(*) as cnt FROM chapters WHERE level = 0 AND (title LIKE '%卷%' OR title LIKE '%章%')`
  ).get() as { cnt: number };

  if (needsBackfill.cnt > 0) {
    const allChapters = db.prepare(`SELECT id, title FROM chapters WHERE level = 0`).all() as Array<{ id: number; title: string }>;
    const updateStmt = db.prepare(`UPDATE chapters SET level = ? WHERE id = ?`);
    for (const row of allChapters) {
      const level = detectChapterLevel(row.title);
      if (level > 0) {
        updateStmt.run(level, row.id);
      }
    }
  }

  db.exec(`CREATE INDEX IF NOT EXISTS idx_chapters_title ON chapters(title)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_books_title ON books(title)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_books_author ON books(author)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_books_format ON books(file_format)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_books_content_hash ON books(content_hash)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_user_books_user ON user_books(user_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_user_books_updated ON user_books(user_id, updated_at)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, book_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_highlights_user ON highlights(user_id, book_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tts_progress_user ON tts_progress(user_id, book_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_reading_sessions_user ON reading_sessions(user_id, created_at)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_deleted_books_user ON deleted_books(user_id, deleted_at)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_user_settings_user ON user_settings(user_id)`);
}
