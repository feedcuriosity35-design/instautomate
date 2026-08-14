# 📸 InstaAutomate — Setup Guide

## Prerequisites
- **Node.js** v18+ — [Download here](https://nodejs.org)
- An **Instagram Business or Creator account**
- A **Facebook Developer account** — [developers.facebook.com](https://developers.facebook.com)
- A **Google Cloud account** (free tier works)

---

## Step 1 — Google Sheets Setup

### 1a. Create your Sheet
Create a new Google Sheet with these **exact column headers in Row 1**:

| A | B | C | D |
|---|---|---|---|
| Video URL | Caption | Hashtags | Status |

- **Video URL** — Direct MP4 URL or Google Drive share link
- **Caption** — Post caption text
- **Hashtags** — Hashtags string (e.g. `#reels #viral #trending`)
- **Status** — Leave blank; the system writes "Posted" here automatically

> **Google Drive videos**: Open Drive → Right-click video → Share → "Anyone with the link" → Copy link. The system will auto-convert it to a direct download URL.

### 1b. Create a Service Account (free)
1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a new project (or select an existing one)
3. Enable the **Google Sheets API**: APIs & Services → Enable APIs → search "Google Sheets API"
4. Go to **APIs & Services → Credentials → Create Credentials → Service Account**
5. Give it any name (e.g. `instautomate-bot`) and click **Create**
6. On the service account page, click **Keys → Add Key → Create new key → JSON**
7. Download the JSON file and **rename it `service-account.json`**
8. Place `service-account.json` in the `gravity/` project folder

### 1c. Share your Sheet with the Service Account
1. Open your `service-account.json` — find the `client_email` field (looks like `xxx@project.iam.gserviceaccount.com`)
2. Open your Google Sheet → **Share** → paste that email → **Editor** role → Share

---

## Step 2 — Instagram / Facebook Setup

### 2a. Convert your account
Your Instagram account must be a **Business or Creator** account:
- Instagram App → Profile → Edit Profile → Switch to Professional Account

### 2b. Create a Facebook Developer App
1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps) → **Create App**
2. Choose **Business** type → fill in app name
3. Add Product: **Instagram Graph API**

### 2c. Get your Business Account ID
1. Go to your Facebook Page linked to Instagram → **About** → copy the Page ID
2. Or call: `https://graph.facebook.com/v19.0/me/accounts?access_token=YOUR_TOKEN` and use the `id` field

### 2d. Generate a Long-Lived Access Token
1. In Meta Developer Console → **Tools → Graph API Explorer**
2. Select your App → Generate User Token
3. Add permissions: `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`
4. Exchange for a **long-lived token** (60-day validity):
   ```
   GET https://graph.facebook.com/v19.0/oauth/access_token
     ?grant_type=fb_exchange_token
     &client_id=YOUR_APP_ID
     &client_secret=YOUR_APP_SECRET
     &fb_exchange_token=SHORT_TOKEN
   ```
5. Copy the returned `access_token` — this is your long-lived token

> ⚠️ Tokens expire after ~60 days. The dashboard shows your account name when connected — if it goes blank, refresh your token.

---

## Step 3 — Configure the App

Copy the template and fill in your values:
```bash
cp .env.example .env
```

Edit `.env`:
```
INSTAGRAM_ACCESS_TOKEN=your_long_lived_token_here
INSTAGRAM_BUSINESS_ACCOUNT_ID=your_account_id_here
GOOGLE_SERVICE_ACCOUNT_JSON=./service-account.json
PORT=3000
```

---

## Step 4 — Install & Run

```bash
# Install dependencies
npm install

# Start the server
npm start
```

Open your browser at **http://localhost:3000**

---

## Step 5 — Use the Dashboard

1. **Configuration → Google Sheet tab** — paste your Sheet URL → click **Load Videos**
2. **Configuration → Instagram tab** — paste your token + account ID → **Save & Verify**
3. Choose a **posting interval** (e.g. every 12 hours)
4. Choose what happens when the queue empties (recycle or stop)
5. Click **▶ Start Automation** — done! 🎉

The queue is automatically **randomized** on load. Click **🔀 Shuffle** to re-randomize anytime.

Use **⚡ Post Now** to trigger an immediate post for testing.

---

## Video URL Requirements

| Source | How to use |
|--------|-----------|
| Google Drive | Share link → "Anyone with link" — auto-converted ✅ |
| Direct MP4 URL | Paste as-is ✅ |
| Dropbox | Use `?dl=1` instead of `?dl=0` ✅ |
| YouTube | ❌ Not supported (not a direct file) |
| Instagram URL | ❌ Not supported |

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `PERMISSION_DENIED` from Sheets | Share your sheet with the service account email |
| `Invalid token` from Instagram | Regenerate your long-lived access token |
| `Container status: ERROR` | Video format unsupported — use H.264 MP4, max 15 min |
| Sheet loads 0 videos | Check that Row 1 has "Video URL" header and rows aren't already marked "Posted" |
| Server won't start | Ensure `service-account.json` exists in the project root |

---

## Running 24/7 (Optional)

To keep the server running in the background, use **PM2**:
```bash
npm install -g pm2
pm2 start server.js --name instautomate
pm2 save
pm2 startup
```
