# Wahane

An offline-first vehicle tracker: services, fuel, costs, trips, documents and reminders. Everything is stored on the device.

It is a static site with no build step. Serve the folder, for example `python3 -m http.server`, and open it.

| File | What's in it |
| --- | --- |
| `index.html` | Views and form templates |
| `app.js` | State, core records, reminders, import and export |
| `features.js` | Vehicle card, files, trips, documents, charts, guides, resale report, settings |
| `guide-data.js` | Warning light and symptom content |
| `sw.js` | Offline cache. Bump `CACHE_NAME` when the asset list changes |

Records live in `localStorage`. Receipts, documents and photos live in IndexedDB. Exported backups contain both.

## Icons

`public/icons.woff2` is a small subset of Material Symbols Outlined (Apache 2.0). To add an icon, request the font from Google Fonts with every icon name in use, sorted alphabetically, and replace the file:

`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght@400&icon_names=add,build,...`
