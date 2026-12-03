# Folio

A quiet home for your documents. Folio is a single-page library for PDFs and other files. Sign in with Google and your library lives in **your own Google Drive**, ready on every device. Or skip the account and keep everything in this browser.

There is no Folio server and no database. Your files go from your browser straight to your Drive.

## Run it

```bash
npm start
```

Open <http://localhost:4173>. No install, no build step, no dependencies.

## Turn on Google sync (one-time, about 5 minutes)

Folio works without this, but the Sign in button needs a Google OAuth client ID. It's free and you only do it once.

1. Go to the [Google Cloud console](https://console.cloud.google.com/) and create a project (call it "Folio").
2. **APIs & Services → Library** → search for **Google Drive API** → **Enable**.
3. Open the **OAuth consent screen** (now called *Google Auth Platform*):
   - User type **External**, app name **Folio**, your email as support and developer contact.
   - Under **Data Access / Scopes**, add `.../auth/drive.file` (plus the basic `openid`, `email`, `profile`). Do **not** add the full `.../auth/drive` scope.
4. **Credentials → Create credentials → OAuth client ID → Web application.** Under **Authorized JavaScript origins** add:
   - `http://localhost:4173` (for local use)
   - `https://YOUR-USERNAME.github.io` (your GitHub Pages address: origin only, no path, no trailing slash)

   Leave redirect URIs empty. Folio doesn't use them.
5. Copy the client ID (it ends in `.apps.googleusercontent.com`) into **`config.js`**.
6. While the consent screen is in **Testing**, only Google accounts you list under *Test users* can sign in. To let anyone sign in, publish the app (*Audience → Publish app*). Google may show an "unverified app" notice until it has reviewed your app's branding. `drive.file` is a low-risk scope, so this is the lighter verification path, but check Google's current requirements.

The client ID is public by design. Never put a client *secret* in Folio. It doesn't need one.

## How it works

- **Sign in** with Google. Folio asks for one Drive permission, `drive.file`, which lets it see **only the files Folio itself created**. It can't read the rest of your Drive.
- Folio makes a **Folio** folder in your Drive:

  ```
  Folio/
    your files…              stored under their original names
    folio-index.json         titles, favorites, collections, deletions
    covers/                  small cover images
  ```
- Your browser keeps a local copy (IndexedDB, one per Google account) so the app opens instantly and works offline. Changes sync in the background after a moment, when you return to the tab, and every couple of minutes.
- On a new device Folio downloads only the small index and covers. **File contents are fetched the first time you open or download them**, then cached.
- Edits merge field by field. A rename on your phone and a favorite on your laptop both survive. If the same field changes on two devices, the later edit wins.
- Deleting a document moves its file to your **Google Drive bin** (recoverable there for a while). Deletions reach your other devices on their next sync.
- If you sign in on a browser that already holds documents, they're moved into your account and uploaded. Files already in your Drive (same name and size) are not uploaded twice.
- **Sign out** removes Folio's copy from that device. Your Drive is untouched.

### Things worth knowing

- **Reconnecting.** Google sign-in tokens last about an hour and Folio has no server to renew them silently. A reload in the same tab keeps working. Otherwise the sidebar shows *Sync paused → Reconnect*. One click resumes sync, and editing or opening a not-yet-downloaded file also offers it. Nothing is lost while paused. Changes queue up.
- **Space.** Files count against your Google account's storage (15 GB free, shared with Gmail and Photos). The meter in the sidebar shows your Google usage.
- **Deleting directly in Drive.** If you delete the Folio folder in Drive, Folio rebuilds it from the copies on your devices. If you delete a single file in Drive, the document stays in the library and says so when you try to open it. Delete it in Folio too.
- **Clocks.** "Later edit wins" compares timestamps from each device, so keep device clocks roughly right (automatic time does this).
- Two Google accounts on one browser each get their own library and cache.

## Without an account

Everything is stored in **IndexedDB** in this browser, on this device. Nothing is sent anywhere. That also means clearing site data deletes the library, private windows discard it, and it won't sync. Use **Download** to keep your own backup of anything irreplaceable, or sign in to keep a copy in Drive.

## What it does

- **Add files** by dropping them anywhere or using the Add button. PDFs, images, notes, spreadsheets, audio, video and more.
- **Real covers** for PDFs (first page), images and text files. If a preview can't be made, Folio designs a typographic cover.
- **Collections** for courses, projects, or clients.
- **Search** titles and file names, filter by type, **sort** by date, title, size, or page count.
- **Favorites**, rename, move, download, delete.
- **Read in place** in a full-screen viewer, or open in a new tab.
- Grid or list layout, light and dark themes, keyboard shortcuts, phone-friendly drawer.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | Focus search |
| `Esc` | Close the reader, menu, or drawer; clear search |

## Notes

- PDF previews use [pdf.js](https://mozilla.github.io/pdf.js/) from a CDN. If it can't load, Folio still saves your files and uses designed covers.
- Sign-in uses Google's script from `accounts.google.com`. Fonts load from Google Fonts with local fallbacks.
- Tested in current Chrome and Edge.

## Files

```
index.html   markup and icons
styles.css   the whole visual system
config.js    your Google client ID
drive.js     Google sign-in and Drive API
app.js       library, rendering, storage, sync
server.js    zero-dependency static server
tests/       sync and Drive tests (npm install && npm test)
```

## Tests

The tests simulate two browsers sharing one fake Drive and check sign-in, upload, lazy download, edits, conflicts, deletes, reconnecting and sign-out. They never touch real Google.

```bash
npm install
npm test
```
