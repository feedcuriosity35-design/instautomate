// server.js — Main Express API server
require('dotenv').config();

const express   = require('express');
const cors      = require('cors');
const path      = require('path');

const db        = require('./src/db');
const sheets    = require('./src/sheets');
const instagram = require('./src/instagram');
const scheduler = require('./src/scheduler');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Health / Status ────────────────────────────────────────
app.get('/api/status', (req, res) => {
  const stats       = db.getQueueStats();
  const isRunning   = scheduler.isRunning();
  const nextFire    = scheduler.getNextFireTime();
  const interval    = db.getSetting('interval') || '24h';
  const sheetUrl    = db.getSetting('sheet_url') || '';
  const sheetName   = db.getSetting('sheet_name') || 'Sheet1';
  const recycleMode = db.getSetting('recycle_mode') || 'yes';
  const igAccount   = db.getSetting('ig_account_name') || '';

  res.json({
    running: isRunning,
    interval,
    nextFire,
    stats,
    sheetUrl,
    sheetName,
    recycleMode,
    igAccount,
  });
});

// ── Settings ───────────────────────────────────────────────
app.post('/api/settings', async (req, res) => {
  const { igToken, igAccountId, sheetUrl, sheetName, interval, recycleMode } = req.body;

  if (igToken)     db.setSetting('ig_token',       igToken);
  if (igAccountId) db.setSetting('ig_account_id',  igAccountId);
  if (sheetUrl)    db.setSetting('sheet_url',       sheetUrl);
  if (sheetName)   db.setSetting('sheet_name',      sheetName || 'Sheet1');
  if (interval)    db.setSetting('interval',        interval);
  if (recycleMode !== undefined) db.setSetting('recycle_mode', recycleMode);

  res.json({ ok: true });
});

// ── Verify Instagram Credentials ──────────────────────────
app.get('/api/verify-instagram', async (req, res) => {
  try {
    const result = await instagram.verifyCredentials();
    if (result.ok) {
      db.setSetting('ig_account_name', result.accountName);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── Load / Reload Sheet ────────────────────────────────────
app.post('/api/load-sheet', async (req, res) => {
  try {
    const { sheetUrl, sheetName = 'Sheet1' } = req.body;
    if (!sheetUrl) return res.status(400).json({ error: 'sheetUrl is required' });

    // Save settings
    db.setSetting('sheet_url',  sheetUrl);
    db.setSetting('sheet_name', sheetName);

    // Fetch from Google Sheets
    const items = await sheets.loadVideosFromSheet(sheetUrl, sheetName);
    if (items.length === 0) {
      return res.json({ loaded: 0, message: 'No unposted videos found. Check column headers and Status column.' });
    }

    // Shuffle and store
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }

    db.clearQueue();
    db.insertQueueItems(items);

    res.json({ loaded: items.length, message: `Loaded ${items.length} videos and shuffled the queue.` });
  } catch (err) {
    console.error('[API] load-sheet error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Get Queue ──────────────────────────────────────────────
app.get('/api/queue', (req, res) => {
  const queue = db.getQueue();
  res.json(queue);
});

// ── Shuffle Queue ──────────────────────────────────────────
app.post('/api/shuffle', (req, res) => {
  db.shuffleQueue();
  const queue = db.getQueue();
  res.json({ shuffled: true, queue });
});

// ── Start Scheduler ────────────────────────────────────────
app.post('/api/start', (req, res) => {
  try {
    const interval = req.body.interval || db.getSetting('interval') || '24h';
    const result   = scheduler.start(interval);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Stop Scheduler ─────────────────────────────────────────
app.post('/api/stop', (req, res) => {
  const result = scheduler.stop();
  res.json(result);
});

// ── Post Now (manual trigger) ──────────────────────────────
app.post('/api/post-now', async (req, res) => {
  try {
    await scheduler.postNextVideo();
    res.json({ triggered: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Activity Logs ──────────────────────────────────────────
app.get('/api/logs', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  res.json(db.getLogs(limit));
});

// ── Clear Queue ────────────────────────────────────────────
app.post('/api/clear-queue', (req, res) => {
  db.clearQueue();
  res.json({ cleared: true });
});

// ── Recycle Posted ─────────────────────────────────────────
app.post('/api/recycle', (req, res) => {
  db.recyclePosted();
  res.json({ recycled: true });
});

// ── Start server ───────────────────────────────────────────
async function main() {
  // Initialize database (sql.js requires async init)
  await db.init();
  console.log('[DB] Database initialized.');

  app.listen(PORT, () => {
    console.log(`\n🚀 Instagram Automation Server running at http://localhost:${PORT}\n`);
    scheduler.autoResume();
  });
}

main().catch(err => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
