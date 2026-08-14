// src/instagram.js — Instagram Graph API integration
const axios = require('axios');
const db    = require('./db');

const BASE_URL = 'https://graph.facebook.com/v19.0';

function getCreds() {
  const token     = db.getSetting('ig_token')      || process.env.INSTAGRAM_ACCESS_TOKEN;
  const accountId = db.getSetting('ig_account_id') || process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;

  if (!token)     throw new Error('Instagram access token not configured. Set it in Settings or .env');
  if (!accountId) throw new Error('Instagram Business Account ID not configured. Set it in Settings or .env');

  return { token, accountId };
}

/**
 * Step 1 — Create a media container for a Reel.
 * Instagram needs a publicly accessible video URL.
 */
async function createMediaContainer(videoUrl, caption) {
  const { token, accountId } = getCreds();

  const params = {
    media_type:  'REELS',
    video_url:   videoUrl,
    caption:     caption,
    share_to_feed: true,
    access_token: token,
  };

  const res = await axios.post(`${BASE_URL}/${accountId}/media`, null, { params });
  return res.data.id; // container ID
}

/**
 * Step 2 — Poll until the container finishes processing.
 * Timeout after ~5 minutes.
 */
async function waitForContainer(containerId, maxAttempts = 30, delayMs = 10000) {
  const { token } = getCreds();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await sleep(delayMs);

    const res = await axios.get(`${BASE_URL}/${containerId}`, {
      params: { fields: 'status_code', access_token: token },
    });

    const status = res.data.status_code;
    console.log(`[Instagram] Container ${containerId} status: ${status} (attempt ${attempt + 1})`);

    if (status === 'FINISHED') return true;
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`Container processing failed with status: ${status}`);
    }
    // IN_PROGRESS or PUBLISHED — keep waiting
  }

  throw new Error('Timed out waiting for Instagram container to finish processing');
}

/**
 * Step 3 — Publish the container.
 * Returns the published media ID.
 */
async function publishContainer(containerId) {
  const { token, accountId } = getCreds();

  const res = await axios.post(`${BASE_URL}/${accountId}/media_publish`, null, {
    params: {
      creation_id:  containerId,
      access_token: token,
    },
  });

  return res.data.id; // published media ID
}

/**
 * Full post flow: create → wait → publish.
 * Returns { instagramId, containerStatus }
 */
async function postReel(videoUrl, caption, hashtags) {
  const fullCaption = [caption, hashtags].filter(Boolean).join('\n\n');

  console.log(`[Instagram] Starting Reel post for: ${videoUrl}`);

  // 1. Create container
  const containerId = await createMediaContainer(videoUrl, fullCaption);
  console.log(`[Instagram] Container created: ${containerId}`);

  // 2. Wait for processing
  await waitForContainer(containerId);

  // 3. Publish
  const mediaId = await publishContainer(containerId);
  console.log(`[Instagram] Reel published! Media ID: ${mediaId}`);

  return { instagramId: mediaId, containerId };
}

/**
 * Verify that the stored credentials are working.
 * Returns { ok, accountName, error }
 */
async function verifyCredentials() {
  try {
    const { token, accountId } = getCreds();
    const res = await axios.get(`${BASE_URL}/${accountId}`, {
      params: { fields: 'name,username', access_token: token },
    });
    return { ok: true, accountName: res.data.username || res.data.name };
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    return { ok: false, error: msg };
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { postReel, verifyCredentials };
