// public/app.js — Dashboard frontend logic
const API = '';  // same-origin

// ── State ──────────────────────────────────────────────────
let selectedInterval = '12h';
let nextFireTime     = null;
let countdownTimer   = null;
let pollTimer        = null;

// ── Init ───────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  startClock();
  fetchStatus();
  fetchQueue();
  fetchLogs();
  // Poll status every 5s
  pollTimer = setInterval(() => { fetchStatus(); }, 5000);
  // Refresh logs every 15s
  setInterval(() => { fetchLogs(); }, 15000);
});

// ── Clock ──────────────────────────────────────────────────
function startClock() {
  function tick() {
    document.getElementById('header-clock').textContent = new Date().toLocaleTimeString();
  }
  tick();
  setInterval(tick, 1000);
}

// ── Status Polling ─────────────────────────────────────────
async function fetchStatus() {
  try {
    const data = await api('/api/status');
    updateStatusBadge(data.running);
    updateStats(data.stats);
    updateCountdown(data.running, data.nextFire);

    if (data.igAccount) {
      document.getElementById('ig-account-tag').style.display = 'inline-flex';
      document.getElementById('ig-username').textContent = '@' + data.igAccount;
    }

    // Reflect persisted interval
    if (data.interval && data.interval !== selectedInterval) {
      selectedInterval = data.interval;
      highlightIntervalChip(data.interval);
    }

    if (data.recycleMode) {
      document.getElementById('recycle-mode').value = data.recycleMode;
    }

    if (data.sheetUrl) {
      document.getElementById('sheet-url').value = data.sheetUrl;
    }
    if (data.sheetName) {
      document.getElementById('sheet-name').value = data.sheetName;
    }

    // Button states
    const startBtn = document.getElementById('start-btn');
    const stopBtn  = document.getElementById('stop-btn');
    if (data.running) {
      startBtn.disabled = true;
      stopBtn.disabled  = false;
      startBtn.textContent = '▶ Running…';
    } else {
      startBtn.disabled = false;
      stopBtn.disabled  = true;
      startBtn.textContent = '▶ Start Automation';
    }
  } catch (err) {
    console.warn('Status poll failed:', err.message);
  }
}

function updateStatusBadge(running) {
  const badge = document.getElementById('status-badge');
  const text  = document.getElementById('status-text');
  if (running) {
    badge.className = 'status-badge active';
    text.textContent = 'Active';
  } else {
    badge.className = 'status-badge';
    text.textContent = 'Idle';
  }
}

function updateStats({ total = 0, pending = 0, posted = 0 }) {
  document.getElementById('stat-total').textContent   = total;
  document.getElementById('stat-pending').textContent = pending;
  document.getElementById('stat-posted').textContent  = posted;

  const pct = total > 0 ? Math.round((posted / total) * 100) : 0;
  document.getElementById('progress-pct').textContent  = pct + '%';
  document.getElementById('progress-fill').style.width = pct + '%';
}

function updateCountdown(running, nextFire) {
  const label = document.getElementById('countdown-label');
  if (!running) {
    document.getElementById('countdown').textContent = '--:--:--';
    label.textContent = 'Automation is paused';
    clearInterval(countdownTimer);
    countdownTimer = null;
    return;
  }

  nextFireTime = nextFire ? new Date(nextFire) : null;
  label.textContent = 'until next post';

  if (!countdownTimer) {
    countdownTimer = setInterval(tickCountdown, 1000);
    tickCountdown();
  }
}

function tickCountdown() {
  if (!nextFireTime) return;
  const diff = nextFireTime - Date.now();
  if (diff <= 0) {
    document.getElementById('countdown').textContent = '00:00:00';
    return;
  }
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  document.getElementById('countdown').textContent =
    String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
}

// ── Queue ──────────────────────────────────────────────────
async function fetchQueue() {
  try {
    const queue = await api('/api/queue');
    renderQueue(queue);
  } catch (err) {
    console.warn('Queue fetch failed:', err.message);
  }
}

function renderQueue(queue) {
  const container = document.getElementById('queue-container');

  if (!queue || queue.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📋</div>
        <div class="empty-text">No videos loaded yet.<br>Paste your Google Sheet URL and click <strong>Load Videos</strong>.</div>
      </div>`;
    return;
  }

  const html = `<div class="queue-list">${queue.map((item, i) => {
    const isNext   = i === 0 && item.status === 'pending';
    const badgeClass = isNext ? 'badge-next'
                     : item.status === 'posted' ? 'badge-posted'
                     : item.status === 'failed' ? 'badge-failed'
                     : 'badge-pending';
    const badgeText  = isNext ? '▶ NEXT' : item.status.toUpperCase();

    const caption = item.caption || item.video_url || 'No caption';
    const shortUrl = item.video_url.length > 40
      ? item.video_url.substring(0, 40) + '…'
      : item.video_url;

    return `
      <div class="queue-item ${item.status}">
        <div class="queue-num">${i + 1}</div>
        <div class="queue-thumb">🎬</div>
        <div class="queue-info">
          <div class="queue-caption">${escapeHtml(caption)}</div>
          <div class="queue-url">${escapeHtml(shortUrl)}</div>
        </div>
        <span class="queue-badge ${badgeClass}">${badgeText}</span>
      </div>`;
  }).join('')}</div>`;

  container.innerHTML = html;
}

// ── Logs ───────────────────────────────────────────────────
async function fetchLogs() {
  try {
    const logs = await api('/api/logs');
    renderLogs(logs);
  } catch (err) {
    console.warn('Log fetch failed:', err.message);
  }
}

function renderLogs(logs) {
  const container = document.getElementById('log-container');

  if (!logs || logs.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🕐</div>
        <div class="empty-text">No posts yet. Logs will appear here once automation runs.</div>
      </div>`;
    return;
  }

  const html = `<div class="log-list">${logs.map(log => {
    const icon  = log.status === 'success' ? '✅' : '❌';
    const cls   = log.status === 'success' ? 'success' : 'failed';
    const time  = new Date(log.posted_at).toLocaleString();
    const caption = log.caption || log.video_url || 'Unknown';
    const meta  = log.status === 'success'
      ? `Posted · ID: ${log.instagram_id || 'N/A'}`
      : `Failed: ${log.error_msg || 'Unknown error'}`;

    return `
      <div class="log-item ${cls}">
        <div class="log-icon">${icon}</div>
        <div class="log-body">
          <div class="log-caption">${escapeHtml(caption)}</div>
          <div class="log-meta">${escapeHtml(meta)}</div>
        </div>
        <div class="log-time">${time}</div>
      </div>`;
  }).join('')}</div>`;

  container.innerHTML = html;
}

// ── Sheet Loading ──────────────────────────────────────────
async function loadSheet() {
  const url  = document.getElementById('sheet-url').value.trim();
  const name = document.getElementById('sheet-name').value.trim() || 'Sheet1';

  if (!url) { toast('Please enter a Google Sheet URL', 'error'); return; }

  const btn = document.getElementById('load-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">↻</span> Loading…';

  try {
    const res = await api('/api/load-sheet', 'POST', { sheetUrl: url, sheetName: name });
    toast(`${res.message}`, 'success');
    await fetchQueue();
    await fetchStatus();
  } catch (err) {
    toast('Failed to load sheet: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>🔄</span> Load Videos';
  }
}

// ── Instagram Settings ─────────────────────────────────────
async function saveIgSettings() {
  const token     = document.getElementById('ig-token').value.trim();
  const accountId = document.getElementById('ig-account-id').value.trim();

  if (!token || !accountId) {
    toast('Please enter both Access Token and Account ID', 'error');
    return;
  }

  const btn = document.getElementById('save-ig-btn');
  btn.disabled = true;
  btn.innerHTML = '<span>⏳</span> Verifying…';

  try {
    await api('/api/settings', 'POST', { igToken: token, igAccountId: accountId });
    const verify = await api('/api/verify-instagram');
    const resultEl = document.getElementById('ig-verify-result');
    resultEl.style.display = 'block';

    if (verify.ok) {
      resultEl.innerHTML = `<div class="alert alert-success">✅ Connected as <strong>@${verify.accountName}</strong></div>`;
      toast('Instagram connected successfully!', 'success');
      await fetchStatus();
    } else {
      resultEl.innerHTML = `<div class="alert alert-danger">❌ Verification failed: ${escapeHtml(verify.error)}</div>`;
      toast('Verification failed. Check your credentials.', 'error');
    }
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>💾</span> Save & Verify';
  }
}

// ── Scheduler Controls ─────────────────────────────────────
async function startScheduler() {
  try {
    const res = await api('/api/start', 'POST', { interval: selectedInterval });
    if (res.started) {
      toast(`Scheduler started — posting every ${selectedInterval}`, 'success');
      await fetchStatus();
    }
  } catch (err) {
    toast('Failed to start: ' + err.message, 'error');
  }
}

async function stopScheduler() {
  try {
    await api('/api/stop', 'POST');
    toast('Scheduler stopped.', 'info');
    await fetchStatus();
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function postNow() {
  const btn = document.getElementById('post-now-btn');
  btn.disabled = true;
  btn.textContent = '⚡ Posting…';
  try {
    await api('/api/post-now', 'POST');
    toast('Manual post triggered! Check logs in a moment.', 'success');
    setTimeout(() => { fetchQueue(); fetchLogs(); fetchStatus(); }, 5000);
  } catch (err) {
    toast('Post failed: ' + err.message, 'error');
  } finally {
    setTimeout(() => { btn.disabled = false; btn.textContent = '⚡ Post Now'; }, 3000);
  }
}

async function shuffleQueue() {
  try {
    await api('/api/shuffle', 'POST');
    toast('Queue shuffled!', 'success');
    await fetchQueue();
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function refreshQueue() {
  await fetchQueue();
  toast('Queue refreshed', 'info');
}

async function refreshLogs() {
  await fetchLogs();
  toast('Logs refreshed', 'info');
}

async function recycle() {
  try {
    await api('/api/recycle', 'POST');
    toast('Queue recycled and reshuffled!', 'success');
    await fetchQueue();
    await fetchStatus();
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function saveRecycleMode() {
  const mode = document.getElementById('recycle-mode').value;
  await api('/api/settings', 'POST', { recycleMode: mode });
}

// ── Interval Chips ─────────────────────────────────────────
function selectInterval(el) {
  document.querySelectorAll('.interval-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  selectedInterval = el.dataset.val;
  api('/api/settings', 'POST', { interval: selectedInterval }).catch(() => {});
}

function highlightIntervalChip(val) {
  document.querySelectorAll('.interval-chip').forEach(c => {
    c.classList.toggle('active', c.dataset.val === val);
  });
}

// ── Tab Switching ──────────────────────────────────────────
function switchTab(tabId, btn) {
  document.getElementById('sheet-tab').style.display = 'none';
  document.getElementById('ig-tab').style.display    = 'none';
  document.getElementById(tabId).style.display       = 'block';

  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
}

// ── Setup Toggle ───────────────────────────────────────────
function toggleSetup() {
  const body = document.getElementById('setup-body');
  const btn  = document.getElementById('setup-toggle-btn');
  if (body.style.display === 'none') {
    body.style.display = '';
    btn.textContent    = 'Hide';
  } else {
    body.style.display = 'none';
    btn.textContent    = 'Show';
  }
}

// ── Toast Notifications ────────────────────────────────────
function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const icons = { success: '✅', error: '❌', info: 'ℹ️' };
  el.className = `toast toast-${type === 'error' ? 'error' : type === 'success' ? 'success' : 'info'}`;
  el.innerHTML = `<span>${icons[type] || 'ℹ️'}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(el);

  setTimeout(() => {
    el.style.animation = 'slideOutRight 0.3s ease forwards';
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

// ── Utility ───────────────────────────────────────────────
async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API + path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
