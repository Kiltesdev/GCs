# GCs

The redesigned front end for **GCS**, a private file workspace backed by GitHub storage. It uses a yellow and grey Swiss-editorial look, a scroll-drawn yellow line on the public pages, and touch and cursor interactions. Everything is plain HTML, CSS and JavaScript, with no build step and no dependencies.

## What's in this repo

| Folder | What it is |
|---|---|
| `templates/` | The Go `html/template` pages (`base.html`, `home.html`, `dashboard.html`, `settings.html`, and so on). |
| `static/css/site.css` | The stylesheet. |
| `static/js/` | Site scripts: `ui.js` (motion, touch and the scroll line), `site.js`, `file-list.js`, `upload.js`, `settings.js`, `share.js`, `org-tenancy.js`, `theme.js`. |
| `static/fonts/` | Self-hosted fonts (Space Grotesk, Manrope, IBM Plex Mono) and their OFL licences. |
| `docs/` | A static, clickable demo of every page with sample data. It needs no server. |

> **The Go backend is not in this repo.** The pages need the GCS server that renders `templates/` and answers `/api/...`. That server stays where it is; this repo only replaces its look.

---

## Option 1: Put the new design on your live GCS server (VPS)

Before you start, find where your running GCS server keeps its two kinds of files:
- **Its templates:** the folder with `base.html`, `dashboard.html` and the other pages.
- **Its static folder:** the one served at `/static/`. It holds `css/`, `js/` and `icons/`.

The commands below call these `/path/to/gcs/templates` and `/path/to/gcs/static`. Replace both with your real paths.

```bash
# 1. Get the files on the VPS
git clone https://github.com/KiltesDev/GCs.git ~/GCs       # first time
cd ~/GCs && git pull                                       # later updates

# 2. Back up the current design
cp -r /path/to/gcs/templates ~/gcs-templates-backup
cp -r /path/to/gcs/static    ~/gcs-static-backup

# 3. Copy the new design in. Your static/icons folder is left untouched.
cp ~/GCs/templates/*.html        /path/to/gcs/templates/
cp ~/GCs/static/css/site.css     /path/to/gcs/static/css/
cp ~/GCs/static/js/*.js          /path/to/gcs/static/js/
mkdir -p /path/to/gcs/static/fonts
cp ~/GCs/static/fonts/*          /path/to/gcs/static/fonts/

# 4. Restart the server so it reloads the templates. Use whichever command you
#    normally use, for example:
sudo systemctl restart gcs
```

Then open your site in Chrome and press **Ctrl+Shift+R** (Cmd+Shift+R on a Mac) to skip the cache.

**To undo:** copy the two backup folders back and restart the server.

Notes:
- No backend code changes are needed. All form actions, `data-*` hooks, ids and template logic are unchanged.
- The scripts work under a `script-src 'self'` content security policy: there are no inline scripts and nothing loads from a CDN.
- The fonts must be served at `/static/fonts/`. `base.html` preloads two of them from there.

---

## Option 2: Host the clickable demo free on GitHub Pages

The demo has sample data, and sign-in accepts any values. Nothing is saved, and nothing that needs the server (uploads, downloads, saving settings) works.

1. On GitHub, open this repo, then **Settings → Pages**.
2. Under **Build and deployment**, set Source to **Deploy from a branch**, Branch to **main**, and Folder to **/docs**, then click **Save**.
3. After about a minute it is live at **https://kiltesdev.github.io/GCs/**.

GitHub Pages is free for public repos. A private repo needs a paid GitHub plan for Pages.

---

## Option 3: Run the demo on your VPS for a quick test

```bash
cd ~/GCs/docs
python3 -m http.server 8080
```

Open `http://YOUR-VPS-IP:8080` in Chrome. If the page doesn't load, open port 8080 in the VPS firewall (for example `sudo ufw allow 8080`). Stop the server with **Ctrl+C**, and close the port again afterwards (`sudo ufw delete allow 8080`).

---

## Licences

The fonts are under the SIL Open Font License. The licence files are in `static/fonts/`.
