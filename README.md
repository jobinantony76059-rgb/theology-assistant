# Theology Assistant

A free study assistant for theology and philosophy, similar to ChatGPT, built as a gift for a Catholic seminarian.
It is a website (hosted free on GitHub Pages) that you can install on an Android phone like an app.

## What it does (version 1.0, Step 1)
- One chat screen with answers that appear word by word, plus saved chat history.
- Uses free online AI services: **Google Gemini** (can also search the internet and shows the source links), **Groq** and **OpenRouter**.
  If one service reaches its free limit, the app automatically tries the next.
- A passcode screen before the app opens.
- Installable on Android ("Add to Home screen" / "Install app").

## Privacy (please read)
- **The passcode is a light lock, not strong security.** The code runs in the browser, so a skilled person could get around it.
  It keeps casual visitors out. Nothing private is stored in this repository.
- The site asks search engines not to list it (`noindex` and `robots.txt`). The address is unlisted, so don't post it publicly.
- API keys are typed into the app's Settings and saved **only in that browser**. They are never in this repository.
- Questions are sent to the AI service chosen in Settings (Google, Groq or OpenRouter) so it can write the answer.
  Chats are saved only on the device.
- For real login protection later: move hosting to Cloudflare Pages and put Cloudflare Access (free, email login) in front of it.

## Changing the passcode
1. Open PowerShell and run (replace `NEWCODE` with your passcode):
   ```powershell
   node -e "console.log(require('crypto').createHash('sha256').update('NEWCODE').digest('hex'))"
   ```
2. Copy the long result and paste it into `src/config.ts`, in the `PASSCODE_HASH` line.
3. Save, then publish (see below). Devices that were already unlocked will ask for the new passcode.

## Running it on your laptop
```powershell
npm install
npm run dev
```
Then open the address it prints (usually http://localhost:5173).

## Publishing an update
Every time you push to GitHub, the website updates by itself in about 2 minutes:
```powershell
git add .
git commit -m "Update"
git push
```

## The library (Step 2)
Before answering, the app searches a small library of public-domain books in the browser and gives the best passages
(5 at most) to the AI. Passages the answer uses are shown under it as **From the library**, with author, work and section.
You can tap one to read the passage and open the original source.

What's in it (see `sources.csv` for full details and licences):
- Douay-Rheims Bible (all 73 books), with links to the chapter on New Advent
- St Thomas Aquinas, *Summa Theologiae*, Part I (Prima Pars), with links to the article on New Advent
- *Catena Aurea* on St Matthew (Newman's 1864 edition, the Gospel for liturgical Year A). This text comes from old scans, so it has some typos.
- St Augustine, *Confessions* (Pusey translation)
- The Apostolic Fathers: Clement, Ignatius, Polycarp, Barnabas, Diognetus, Hermas, Papias (1870 translation)

Size: about 6,300 passages. The search index is about 1.6 MB to download, fetched once in the background and then saved
on the device. Passage text loads only when needed.

To rebuild it (only needed if you add books):
```powershell
npm run library
npm run test:library
```
The scripts are in `library-build/` and `scripts/`. Downloads are cached in `library-build/raw/` (not uploaded to GitHub).
Only put public-domain or openly licensed texts in this public repository.

## Three AI brains (automatic switching)
The app tries them in this order and uses the first one that answers. A badge at the top shows which one is active.
1. **Online** (best): Gemini, Groq or OpenRouter with free keys. Needs internet.
2. **LM Studio** (laptop only, no limits): the free LM Studio program runs a model on the laptop. Turn it on in Settings.
   In LM Studio: download a small model (for example Qwen2.5 3B Instruct), open the Developer tab, load the model,
   turn on **Enable CORS** and press **Start server**. Then tap **Check connection** in the app's Settings.
   If Chrome asks to allow access to devices on your local network, tap Allow. (Not yet tested on a real LM Studio setup.)
3. **Offline brain** (built in, no internet, no key): in Settings, download it once on Wi-Fi.
   - Small: 491 MB, good for phones
   - Standard: 1.1 GB, better, for laptops
   - Tiny: 105 MB, only for testing

   It runs on the device's processor. "Try the graphics chip" can be faster on some devices; if it fails, the app switches
   back by itself. Answers are simpler and less accurate than online, so check facts.

Nothing is sent anywhere when LM Studio or the offline brain answers.

## Free API keys
- Gemini: https://aistudio.google.com/apikey
- Groq: https://console.groq.com/keys
- OpenRouter: https://openrouter.ai/settings/keys (use models ending in `:free`)

In the app's Settings, paste a key, then tap **Check key**. If the model isn't available, tap the Model box and pick one from the list.

## Troubleshooting
| Problem | Fix |
|---|---|
| Blank white page on the live site | Wait 2 minutes after a push, then refresh. Check the Actions tab on GitHub for a red ❌. |
| "API key was not accepted" | Copy the key again carefully in Settings, then tap Check key. |
| "free daily/minute limit reached" | Wait a minute, or add a second free key (Groq or OpenRouter) so the app switches automatically. |
| "model not found" | In Settings, tap Check key, then pick a model from the list. |
| Old version still showing | Close the app fully and open it again (it updates itself). |

## Project layout
- `src/` – the app (TypeScript)
- `src/providers/` – connections to Gemini, Groq and OpenRouter, with automatic fallback
- `src/config.ts` – passcode and the assistant's instructions
- `public/` – icons and robots.txt
- `scripts/make-icons.mjs` – redraws the icons (`npm run icons`)
- `.github/workflows/deploy.yml` – publishes the site to GitHub Pages
