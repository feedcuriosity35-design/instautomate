// src/sheets.js — Google Sheets API integration
const { google } = require('googleapis');
const path = require('path');
const db = require('./db');

/**
 * Parse a Google Sheets URL and return the spreadsheet ID.
 */
function parseSheetId(url) {
  const match = url.match(/\/spreadsheets\/d\/([\w-]+)/);
  if (!match) throw new Error('Invalid Google Sheets URL');
  return match[1];
}

/**
 * Convert a Google Drive share link to a direct download URL.
 * Handles both /file/d/ and /open?id= formats.
 */
function toDirectDownloadUrl(url) {
  if (!url) return url;

  // Already a direct link
  if (url.includes('uc?export=download') || url.includes('uc?id=')) return url;

  // Google Drive /file/d/FILE_ID/view → direct
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (fileMatch) {
    return `https://drive.google.com/uc?export=download&id=${fileMatch[1]}`;
  }

  // Google Drive ?id=FILE_ID
  const idMatch = url.match(/[?&]id=([\w-]+)/);
  if (idMatch) {
    return `https://drive.google.com/uc?export=download&id=${idMatch[1]}`;
  }

  // Return as-is (direct MP4 or other URL)
  return url;
}

/**
 * Create an authenticated Google Sheets API client.
 * Supports two modes:
 *   1. GOOGLE_SERVICE_ACCOUNT_CREDENTIALS env var — JSON string (for cloud/Railway)
 *   2. GOOGLE_SERVICE_ACCOUNT_JSON env var / db setting — path to JSON file (for local)
 */
function getAuthClient() {
  // Cloud mode: credentials passed as a JSON string in env var
  const credentialsJson = process.env.GOOGLE_SERVICE_ACCOUNT_CREDENTIALS;
  if (credentialsJson) {
    const credentials = JSON.parse(credentialsJson);
    return new google.auth.GoogleAuth({
      credentials,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
  }

  // Local mode: path to service-account.json file
  const keyPath = db.getSetting('google_sa_path') || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || './service-account.json';
  const resolvedPath = path.resolve(keyPath);
  return new google.auth.GoogleAuth({
    keyFile: resolvedPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

/**
 * Load videos from the Google Sheet.
 * Expected columns (row 1 = headers):
 *   A: Video URL  B: Caption  C: Hashtags  D: Status
 * Returns array of { sheetRow, videoUrl, caption, hashtags }
 */
async function loadVideosFromSheet(sheetUrl, sheetName = 'Sheet1') {
  const spreadsheetId = parseSheetId(sheetUrl);
  const auth = getAuthClient();
  const sheets = google.sheets({ version: 'v4', auth });

  const range = `${sheetName}!A1:D`;
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = res.data.values || [];

  if (rows.length < 2) {
    return []; // No data rows
  }

  // Find column indices from header row
  const headers = rows[0].map(h => h.toString().trim().toLowerCase());
  const colVideo    = headers.findIndex(h => h.includes('video') || h.includes('url'));
  const colCaption  = headers.findIndex(h => h.includes('caption'));
  const colHashtags = headers.findIndex(h => h.includes('hashtag') || h.includes('tag'));
  const colStatus   = headers.findIndex(h => h.includes('status'));

  if (colVideo === -1) throw new Error('Could not find a "Video URL" column in your sheet. Please ensure row 1 has headers.');

  const items = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rawUrl = row[colVideo] || '';
    if (!rawUrl.trim()) continue;

    const status = colStatus >= 0 ? (row[colStatus] || '').toString().trim().toLowerCase() : '';
    // Skip already-posted rows if the user has "Posted" in the Status column
    if (status === 'posted') continue;

    items.push({
      sheetRow:  i + 1, // 1-indexed, accounting for header
      videoUrl:  toDirectDownloadUrl(rawUrl.trim()),
      caption:   colCaption  >= 0 ? (row[colCaption]  || '') : '',
      hashtags:  colHashtags >= 0 ? (row[colHashtags] || '') : '',
    });
  }

  return items;
}

/**
 * Mark a specific row in the sheet as "Posted" in the Status column.
 */
async function markRowPosted(sheetUrl, sheetName = 'Sheet1', rowNumber) {
  try {
    const spreadsheetId = parseSheetId(sheetUrl);
    const auth = getAuthClient();
    const sheets = google.sheets({ version: 'v4', auth });

    // First, find the Status column index
    const headerRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${sheetName}!1:1`,
    });
    const headers = (headerRes.data.values?.[0] || []).map(h => h.toString().trim().toLowerCase());
    let statusCol = headers.findIndex(h => h.includes('status'));

    // If no Status column, append one
    if (statusCol === -1) {
      statusCol = headers.length;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${sheetName}!${colLetter(statusCol + 1)}1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [['Status']] },
      });
    }

    const cellRef = `${sheetName}!${colLetter(statusCol + 1)}${rowNumber}`;
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: cellRef,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [['Posted']] },
    });
  } catch (err) {
    console.error('[Sheets] Failed to mark row as posted:', err.message);
  }
}

function colLetter(n) {
  let s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}

module.exports = { loadVideosFromSheet, markRowPosted, parseSheetId };
