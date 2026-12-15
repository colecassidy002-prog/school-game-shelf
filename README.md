# School Game Shelf

A game library website with a back end that runs on Netlify. You add, edit, feature and remove games from an admin dashboard, and everyone who visits sees the updated library, even when your computer is off.

## What's in this folder

| Path | What it is |
|---|---|
| `public/index.html` | The shelf visitors see: search, filters, featured, recently added, game details, the in-page player and the ROM player |
| `public/admin/` | The admin dashboard (`index.html`, `admin.css`, `admin.js`) |
| `public/games/` | Put ROM files here that you have the right to share, then list them in `MY_ROMS` in `public/index.html` |
| `netlify/functions/api.mjs` | The back end: every `/api/...` request |
| `netlify/lib/auth.mjs` | Admin sign-in, signed cookies, wrong-password lockout |
| `netlify/lib/storage.mjs` | Saving listings and cover pictures in Netlify Blobs |
| `netlify/lib/validate.mjs` | Checks listings and pictures before saving |
| `netlify.toml` | Netlify settings and security headers |
| `.env.example` | The two secret settings you need, with no real values |
| `tests/` | Tests (`npm test`) and a local test server |

Only the `public` folder is published as web pages. The back-end code and settings are never served to visitors.

## How it works

- **Game listings** (title, link, description, maker, platform, category, year, featured, published, opens-in-new-tab) are saved in **Netlify Blobs**, Netlify's built-in storage. They stay saved through redeploys.
- **Cover pictures** are saved separately in Netlify Blobs. The dashboard shrinks each picture to 640×480 before uploading. The server only accepts real JPG, PNG or WebP files of 1.5 MB or less.
- **Admin sign-in** checks your password on the server. It then sets a signed cookie that lasts 12 hours, which page scripts can't read. After 8 wrong passwords in 15 minutes from one connection, sign-in pauses.
- **Visitors** only get published listings and their pictures. Every admin request checks the cookie and a special header on the server.
- **The shelf** loads the listings first. Each game only loads when someone presses Play, and every visitor's game runs in their own browser.
- **The dashboard manages listings (links to games), not ROM files.** ROMs you're allowed to share go in `public/games` and `MY_ROMS`, as described in that file.

## 1. Accounts you need

1. **GitHub** (free): github.com. It holds your website's files.
2. **Netlify** (free plan): app.netlify.com. It runs the website and back end.

You don't need a separate database or storage service, because Netlify Blobs is included.

> **Netlify Drop (dragging a folder onto the page) does not work for this version**, because Drop can't set up the back end. Use the GitHub route below.

## 2. Put the files on GitHub

1. On GitHub, click **New repository** and name it `school-game-shelf`. Set it to **Private** and click **Create repository**.
2. Click **uploading an existing file**.
3. Drag in everything inside this folder **except** `node_modules` (if you have one). That includes `public`, `netlify`, `tests`, `netlify.toml`, `package.json`, `package-lock.json`, `.env.example`, `.gitignore` and this README.
   - If your computer hides files starting with a dot, `.gitignore` and `.env.example` are optional.
4. Click **Commit changes**.

## 3. Connect Netlify

1. In Netlify, click **Add new site**, then **Import an existing project**, then **GitHub**. Pick `school-game-shelf`.
2. The settings fill in from `netlify.toml`. Leave **Build command** empty, check that **Publish directory** is `public`, and click **Deploy**.
3. When it finishes, you get a link like `random-name.netlify.app`. To rename it, go to **Site configuration**, then **Change site name**.

## 4. Set your secret settings

1. In Netlify, open your site, then go to **Site configuration**, then **Environment variables**, then **Add a variable**.
2. Add `ADMIN_PASSWORD` with a password of at least 12 characters. A long phrase like `purple-otter-plays-chess-42` works well. Don't reuse a password from another account.
3. Add `SESSION_SECRET` with a long random string of at least 32 characters. You can get one from random.org/strings, using 2 strings of 20 characters each joined together.
4. Go to **Deploys**, click **Trigger deploy**, then **Deploy site**, so the new settings take effect.

Never put these values in any file in the folder or on GitHub.

## 5. First admin sign-in

1. Go to `https://your-site.netlify.app/admin/`.
2. Enter your `ADMIN_PASSWORD`.
3. To change the password later, edit the variable in Netlify and redeploy. Old sign-ins stop working if you also change `SESSION_SECRET`.

## 6. Add your first game

1. In the dashboard, fill in **Title**, **Game link** (the https:// page where the game plays) and the other details.
2. Pick a cover picture if you want one. A bar shows the upload's progress.
3. Leave **Published** on so visitors can see it. Turn on **Featured** to put it in the featured row.
4. If the game's site blocks playing inside other pages (it shows blank in the player), edit it and turn on **Open in a new tab**.
5. Open your site. The game appears in **recently added**, its category and **featured** (if you picked that) within about 20 seconds.

## 7. Updating the website later

Change files on GitHub (open a file and click the pencil icon, or upload a new version). Netlify redeploys automatically. Your games and pictures in Netlify Blobs are kept.

## Costs

- The **Free plan** costs $0 and includes 300 credits a month. Each production deploy uses 15 credits, and bandwidth uses 20 credits per GB, so about 20 deploys a month on the free plan, less with lots of traffic.
- If you go over in a month, a free site is paused until the next month unless you upgrade. **Personal** is $9/month with 1,000 credits.
- Pictures are small (about 30–80 KB each after resizing), so storage use stays tiny.
- Check **Usage & billing** in Netlify to see your credits.

Prices are from Netlify's site in December 2026 and may change.

## Testing locally (optional, needs Node.js)

```
npm install
npm test                 # runs the 19 back-end tests
node tests/serve.mjs     # local site at http://localhost:8888, admin password: local-test-password
```

With the Netlify CLI (`npx netlify dev`), the site runs on Netlify's local runtime. It needs a `.env` file with the two settings (never upload that file).

## Adding more later

- **More fields:** add them in `netlify/lib/validate.mjs` (`cleanGame`), the form in `public/admin/index.html`, and `admin.js`.
- **Your own ROM games:** put the file in `public/games/` and add a line to `MY_ROMS` in `public/index.html`. Only add games you made or that their creators allow you to share.
