// src/db.js — SQLite database using sql.js (pure JavaScript, no native build needed)
const path = require('path');
const fs   = require('fs');

const initSqlJs = require('sql.js');

const DB_PATH = path.join(__dirname, '..', 'automation.db');

let db   = null;
let sqljs = null;

/**
 * Initialize sql.js and load (or create) the database file.
 * Call this once at startup — await getDb() everywhere else.
 */
async function init() {
  if (db) return db;

  sqljs = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new sqljs.Database(fileBuffer);
  } else {
    db = new sqljs.Database();
  }

  initSchema();
  return db;
}

/**
 * Returns the db instance (must call init() first).
 */
function getDb() {
  if (!db) throw new Error('Database not initialized. Call db.init() first.');
  return db;
}

/**
 * Persist the in-memory database to disk.
 * Call after every write operation.
 */
function persist() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function initSchema() {
  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS queue (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sheet_row   INTEGER NOT NULL,
      video_url   TEXT NOT NULL,
      caption     TEXT DEFAULT '',
      hashtags    TEXT DEFAULT '',
      status      TEXT DEFAULT 'pending',
      position    INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS post_log (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      sheet_row     INTEGER,
      video_url     TEXT,
      caption       TEXT,
      instagram_id  TEXT,
      status        TEXT,
      error_msg     TEXT,
      posted_at     TEXT DEFAULT (datetime('now'))
    );
  `);
  persist();
}

// ── Helper: run a statement and return all rows as objects ──
function query(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = query(sql, params);
  return rows[0] || null;
}

function run(sql, params = []) {
  db.run(sql, params);
  persist();
}

// ── Settings ──────────────────────────────────────────────
function getSetting(key, defaultVal = null) {
  const row = queryOne('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : defaultVal;
}

function setSetting(key, value) {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, String(value)]);
}

// ── Queue ─────────────────────────────────────────────────
function clearQueue() {
  run('DELETE FROM queue');
}

function insertQueueItems(items) {
  items.forEach((r, i) => {
    run(
      'INSERT INTO queue (sheet_row, video_url, caption, hashtags, position) VALUES (?, ?, ?, ?, ?)',
      [r.sheetRow, r.videoUrl, r.caption, r.hashtags, i]
    );
  });
}

function getQueue(statusFilter = null) {
  if (statusFilter) {
    return query('SELECT * FROM queue WHERE status = ? ORDER BY position', [statusFilter]);
  }
  return query('SELECT * FROM queue ORDER BY position');
}

function getNextPending() {
  return queryOne("SELECT * FROM queue WHERE status = 'pending' ORDER BY position LIMIT 1");
}

function markQueueItem(id, status) {
  run('UPDATE queue SET status = ? WHERE id = ?', [status, id]);
}

function shuffleQueue() {
  const pending = query("SELECT id FROM queue WHERE status = 'pending'");
  // Fisher-Yates shuffle
  for (let i = pending.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pending[i], pending[j]] = [pending[j], pending[i]];
  }
  pending.forEach((r, idx) => {
    run('UPDATE queue SET position = ? WHERE id = ?', [idx, r.id]);
  });
}

function recyclePosted() {
  run("UPDATE queue SET status = 'pending' WHERE status = 'posted'");
  shuffleQueue();
}

function getQueueStats() {
  const total   = (queryOne('SELECT COUNT(*) as c FROM queue')   || {c:0}).c;
  const pending = (queryOne("SELECT COUNT(*) as c FROM queue WHERE status = 'pending'") || {c:0}).c;
  const posted  = (queryOne("SELECT COUNT(*) as c FROM queue WHERE status = 'posted'")  || {c:0}).c;
  return { total, pending, posted };
}

// ── Post Log ──────────────────────────────────────────────
function addLog(entry) {
  run(
    'INSERT INTO post_log (sheet_row, video_url, caption, instagram_id, status, error_msg) VALUES (?, ?, ?, ?, ?, ?)',
    [
      entry.sheetRow    || null,
      entry.videoUrl    || '',
      entry.caption     || '',
      entry.instagramId || null,
      entry.status,
      entry.errorMsg    || null,
    ]
  );
}

function getLogs(limit = 50) {
  return query('SELECT * FROM post_log ORDER BY id DESC LIMIT ?', [limit]);
}

module.exports = {
  init,
  getSetting, setSetting,
  clearQueue, insertQueueItems, getQueue, getNextPending,
  markQueueItem, shuffleQueue, recyclePosted, getQueueStats,
  addLog, getLogs,
};
