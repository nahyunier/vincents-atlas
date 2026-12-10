# Vincent’s Atlas

An interactive atlas that traces 37 Van Gogh paintings from the place each was painted to the museum where it hangs today.
Network Media (AAT3007) final project — Nahyun Kim, 20241060.

## What it does
- **Journey map**: curved lines join each town of creation (yellow dots) to a museum (black diamonds). Europe and North America share one map; Tokyo sits in an inset.
- **Period filter**: Nuenen & Antwerp, Paris, Arles, Saint-Rémy and Auvers. The summary line shows how works from one town scattered across museums and countries.
- **Museum filter**: click a museum diamond to list only its paintings.
- **Detail view**: title, date, where it was painted, where it hangs, distance travelled and a short note.
- **Your trail (localStorage)**: paintings you open are marked “seen”, their lines are inked on the map and a progress bar counts them. The last period filter and map view are remembered too. Keys: `vincentsAtlas.seen`, `vincentsAtlas.period`, `vincentsAtlas.view`; “Reset trail” removes the seen list.
- **Then & Now**: for 8 paintings, switch between the painting, a slider comparison and a photo of the place today. For the others, a link opens the spot on Google Maps.

## Files
```
index.html            page structure
css/style.css         design tokens (CSS variables) and layout
js/main.js            map, filters, list and detail view
data/paintings.json   paintings, places, museums and periods
data/land-50m.json    land shapes (Natural Earth, via world-atlas)
vendor/               D3 v7 and topojson-client
```
To add a painting, add one entry to `data/paintings.json`. Its `image` is a file name on Wikimedia Commons.

## Run locally
`fetch` cannot read local files from a page opened with a double click. Use a local server, for example VS Code **Live Server**, or `python3 -m http.server` in this folder and open http://localhost:8000.

## Deploy (GitHub + Vercel)
1. Open this folder in VS Code. `index.html` must be at the top of the folder.
2. Create a new repository on GitHub, then in the VS Code terminal:
   ```
   git init
   git add .
   git commit -m "init"
   git remote add origin https://github.com/<username>/<repository>.git
   git branch -M main
   git push -u origin main
   ```
3. Sign in to vercel.com with GitHub → **New Project** → pick the repository → **Import** → **Deploy**. No build settings are needed: it is a static site.
4. After that, every *commit and push* from VS Code redeploys the site automatically.

## Credits
- Painting images: public domain, loaded from Wikimedia Commons.
- Photos of places: by their authors under the CC licences shown in the detail view, from Wikimedia Commons.
- Map data: Natural Earth via `world-atlas` (ISC). Libraries: D3 (ISC), topojson-client (ISC).
- Fonts: Pretendard Light and SemiBold (SIL OFL, included in `fonts/`), Cinzel and Crimson Pro from Google Fonts.
