// src/scheduler.js — Cron-based posting scheduler
const cron      = require('node-cron');
const db        = require('./db');
const instagram = require('./instagram');
const sheets    = require('./sheets');

let cronJob   = null;
let isPosting = false; // prevent overlapping posts

/**
 * Convert an interval string like "6h", "12h", "24h", "30m"
 * into a cron expression.
 */
function intervalToCron(interval) {
  const match = interval.toString().match(/^(\d+)(m|h|d)$/i);
  if (!match) throw new Error(`Invalid interval format: "${interval}". Use e.g. "6h", "30m", "1d"`);

  const value = parseInt(match[1], 10);
  const unit  = match[2].toLowerCase();

  if (unit === 'm') return `*/${value} * * * *`;
  if (unit === 'h') return `0 */${value} * * *`;
  if (unit === 'd') return `0 0 */${value} * *`;

  throw new Error('Unsupported interval unit');
}

/**
 * The core posting action — picks next pending video and posts it.
 */
async function postNextVideo() {
  if (isPosting) {
    console.log('[Scheduler] Post already in progress, skipping tick.');
    return;
  }

  const next = db.getNextPending();
  if (!next) {
    const recycleMode = db.getSetting('recycle_mode') || 'yes';
    if (recycleMode === 'yes') {
      console.log('[Scheduler] Queue exhausted — recycling and reshuffling.');
      db.recyclePosted();
      // Try again
      const retried = db.getNextPending();
      if (!retried) {
        console.log('[Scheduler] Still no videos after recycle. Add more to your sheet.');
        return;
      }
      await runPost(retried);
    } else {
      console.log('[Scheduler] Queue exhausted and recycle is off. Stopping.');
      stop();
    }
    return;
  }

  await runPost(next);
}

async function runPost(queueItem) {
  isPosting = true;
  console.log(`[Scheduler] Posting video from row ${queueItem.sheet_row}: ${queueItem.video_url}`);

  try {
    const { instagramId } = await instagram.postReel(
      queueItem.video_url,
      queueItem.caption,
      queueItem.hashtags
    );

    // Mark as posted in DB
    db.markQueueItem(queueItem.id, 'posted');

    // Log success
    db.addLog({
      sheetRow:    queueItem.sheet_row,
      videoUrl:    queueItem.video_url,
      caption:     queueItem.caption,
      instagramId: instagramId,
      status:      'success',
    });

    // Update Google Sheet
    const sheetUrl  = db.getSetting('sheet_url');
    const sheetName = db.getSetting('sheet_name') || 'Sheet1';
    if (sheetUrl) {
      await sheets.markRowPosted(sheetUrl, sheetName, queueItem.sheet_row);
    }

    console.log(`[Scheduler] ✅ Posted successfully. Instagram ID: ${instagramId}`);
  } catch (err) {
    console.error(`[Scheduler] ❌ Post failed: ${err.message}`);

    db.addLog({
      sheetRow:  queueItem.sheet_row,
      videoUrl:  queueItem.video_url,
      caption:   queueItem.caption,
      status:    'failed',
      errorMsg:  err.message,
    });

    // Move failed item to end of queue (don't block the rest)
    db.markQueueItem(queueItem.id, 'failed');
  } finally {
    isPosting = false;
  }
}

/**
 * Start the scheduler.
 * interval: e.g. "6h", "12h", "24h", "30m"
 */
function start(interval) {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }

  const expression = intervalToCron(interval);
  console.log(`[Scheduler] Starting with cron expression: ${expression} (interval: ${interval})`);

  db.setSetting('scheduler_running', 'yes');
  db.setSetting('interval', interval);
  db.setSetting('last_started', new Date().toISOString());

  cronJob = cron.schedule(expression, () => {
    postNextVideo().catch(err => console.error('[Scheduler] Unhandled error:', err.message));
  });

  return { started: true, expression };
}

function stop() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }
  db.setSetting('scheduler_running', 'no');
  console.log('[Scheduler] Stopped.');
  return { stopped: true };
}

function isRunning() {
  return cronJob !== null;
}

/**
 * Calculate the next fire time from the current cron expression.
 */
function getNextFireTime() {
  const interval = db.getSetting('interval') || '24h';
  try {
    const expression = intervalToCron(interval);
    // Simple next-fire estimation
    const now = new Date();
    const nextDate = getNextCronDate(expression, now);
    return nextDate ? nextDate.toISOString() : null;
  } catch {
    return null;
  }
}

function getNextCronDate(expression, from) {
  // Parse the cron expression to get next fire time manually
  const parts = expression.split(' ');
  if (parts.length !== 5) return null;

  const next = new Date(from);
  next.setSeconds(0);
  next.setMilliseconds(0);

  // Simple approach: add interval duration
  const interval = db.getSetting('interval') || '24h';
  const match = interval.match(/^(\d+)(m|h|d)$/i);
  if (!match) return null;

  const value = parseInt(match[1], 10);
  const unit  = match[2].toLowerCase();

  const ms = unit === 'm' ? value * 60000
           : unit === 'h' ? value * 3600000
           : value * 86400000;

  // Round up to next interval boundary
  const elapsed = from.getTime() % ms;
  const remaining = ms - elapsed;
  return new Date(from.getTime() + remaining);
}

// Auto-resume if server restarts and scheduler was running
function autoResume() {
  const wasRunning = db.getSetting('scheduler_running');
  const interval   = db.getSetting('interval');
  if (wasRunning === 'yes' && interval) {
    console.log(`[Scheduler] Auto-resuming with interval: ${interval}`);
    start(interval);
  }
}

module.exports = { start, stop, isRunning, getNextFireTime, autoResume, postNextVideo };
