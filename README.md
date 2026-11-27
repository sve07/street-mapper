# Street Mapper

A local Angular workspace for marking OpenStreetMap streets, organizing them into color-coded groups, and tallying houses.

## Run locally

With Node.js 22.12+ or 24 LTS:

```powershell
npm ci
npm start
```

Open [http://127.0.0.1:4200](http://127.0.0.1:4200). `npm start` builds the browser app and serves it with the search API. Set the `PORT` environment variable before starting to use a different port. The server listens on loopback only.

## Use the workspace

1. Select a map under **Saved maps**, or choose **New map** to create a named, empty map. Your existing workspace becomes **Duisburg (Tervuren)**. Each map saves its own streets, groups and house counts automatically.
2. Enter the **exact OpenStreetMap names** for a street and its municipality, including local spelling and case. Submit the search, preview the street lines, and add the match you want to mark.
3. Create groups. Drag a saved street by its grip into a group, or use its **Assign** menu. A group member can be dragged up or down, moved to another group (including an empty one), or changed via the row's arrows and **Move** menu. Use the pencil next to the group's name to rename it.
4. Enter the house count next to each saved street. Leave it blank if unknown; enter `0` when there are no houses. A group shows the sum of known counts and how many streets still need a count.
5. **Unassign** returns a street to the available library and leaves its dashed line on the map. **Delete** in the library permanently removes it from the library, groups and map. The trash icon next to a group deletes the group and unassigns its streets. Both street and group deletion ask for confirmation, even if the group is empty.

Maps are stored in this browser's local storage, per origin. They are not synced or backed up. Clearing site data or changing hostname or port can make saved maps disappear from view.

### GitHub Pages

In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The **Deploy Street Mapper to GitHub Pages** workflow publishes pushes to `main` and can also be run manually. It builds for `/street-mapper/`, the project path on `sve07.github.io`.

The Pages build has no Express server. It looks up bundled streets locally and sends other explicit searches directly from the browser to the public Overpass endpoints; availability depends on those providers. To move maps from a local installation to the hosted site, export and import each map using **Workspace CSV**.

Next to **Saved maps**, the plus icon creates a map, the pencil renames the selected map without changing its contents, and the trash icon asks for confirmation before deleting that map and all its streets, groups and house counts. Other maps are unaffected. If you delete the last one, use the plus icon to start again.

## Filter and export

- **Search saved streets** filters the library by name, municipality, or note. **Unassigned only** can be combined with search. Neither filter changes the groups or the map. Groups are ordered alphabetically, with numbers sorted naturally. Group colors follow that order and repeat after 12 groups.
- **Workspace CSV → Export CSV** saves all streets, geometry, notes, house counts, group memberships and the order of streets within groups for the selected map, regardless of the current filters. The color column records the current map colors; import recalculates colors from alphabetical group order. **Import CSV** validates that format, then asks before replacing only the selected map. To restore a CSV without replacing an existing map, create a new map first. Use an exported CSV as a template and keep its headers, version row, IDs and `Lines JSON` intact.
- **Import streets**, directly below **Search OpenStreetMap**, takes `Name,Houses,GroupName,Municipality` (comma or semicolon, up to 50 streets). Use the municipality column to mix municipalities in one file. Blank municipality cells and older files without that column use the **Default municipality for CSV** field. The app reuses saved street geometry, uses the bundled lines for `Duisburg (Tervuren)`, and looks up other names through the OpenStreetMap provider. Existing streets' counts and assignments are updated; new groups are created as needed. Imported streets are placed at the end of their groups in CSV order. Blank `Houses` means unknown, `0` means known zero, and blank `GroupName` leaves the street unassigned. IDs and coordinates do not belong in the file. If any street is missing or ambiguous, nothing is saved; the error identifies its CSV record.
- **Export map PNG** fits all saved streets in one image. Each group has its own **Map PNG** and **Group PDF** downloads. The PDF highlights only that group's streets on the background map, and includes its ordered street list, house counts and total. Long lists continue onto additional pages.
- PNG and PDF downloads use a bundled offline OpenStreetMap background for Tervuren, Leefdaal, and nearby areas, with roads, buildings, green spaces, water, and labels. Exports extending outside the extract keep all selected streets visible and label the background as partial or unavailable.
- Switch between **English** and **Nederlands** in the header. The language applies to the app, map and PDF captions, and CSV column headings. You can import an English or Dutch CSV in either language. Street names, group names and your notes are kept as entered.
- Select a group's name or chevron to collapse or expand its street list. Its totals and export buttons stay available. You can assign streets to a collapsed group with the group menu; expand it to drop or reorder streets. The language and collapsed state are saved per browser.

## Duisburg starter streets

The 44 requested Duisburg (Tervuren) streets load once in the default Duisburg map. They start unassigned, with unknown house counts. Existing entries with a matching OSM way, their counts, and their memberships are kept; deleting an imported street does not bring it back on reload. Maps you create start empty.

- **Tervuursesteenweg – Tot aan golf** uses the village-side portion of OSM's Tervurensesteenweg and stops at Hertswegenstraat, the street that serves [Golf Park Tervuren](https://golfparktervuren.be/).
- **Sint-Katharinaweg – Aan Olieweg** uses the mapped road that meets Oliestraat.
- The library keeps the supplied labels and notes where OSM spells or names a road differently.

The bundled street linework is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). It is a November 2026 snapshot from the [OSM map API](https://api.openstreetmap.org/api/0.6/map.json?bbox=4.518,50.797,4.581,50.837); each entry records its source way IDs. `node scripts/import-duisburg.mjs <map.json>` rebuilds the snapshot from a downloaded extract. Loading the starter streets does not contact the search provider.

The export background is derived from ODbL-licensed OpenStreetMap data. To rebuild it, use the [OSM map API](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map) to download small adjacent tiles that together cover `4.43,50.78,4.63,50.89`, then run `node scripts/import-export-basemap.mjs 4.43,50.78,4.63,50.89 <tile1.json> <tile2.json> ...`. Use only the bounds fully covered by the source tiles.

## Map data and provider limits

- Search submits an exact-name road query through the local server to the [Overpass API](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html). There is no autocomplete. The street list import submits one lookup at a time through the same rate-limited search. OpenStreetMap may divide one street into ways; connected ways are returned together, with disconnected matches shown separately. Geometry comes from OSM ways, not from approximated endpoints or bounds. A result can still be incomplete relative to the real street, especially at a boundary, if the street is mapped under another name, or if OSM lacks the sections. Verify the traced coverage before entering a house count.
- The server serializes requests, spaces their starts at least 1.1 seconds apart, and caches recent successful searches in memory for an hour. If the provider is busy or unavailable, the app displays an error and saved streets remain usable. Searches are sent to the configured provider; do not include private information.
- The default public Overpass instance is for occasional personal use only. For sustained or shared use, set `OVERPASS_URL` to a suitable Overpass-compatible `/api/interpreter` endpoint and restart. The app does not use Nominatim.
- The default setup tries `overpass.kumi.systems` once if `overpass-api.de` has a gateway/service failure or cannot be reached. A custom `OVERPASS_URL` has no automatic public fallback; set `OVERPASS_FALLBACK_URL` to opt in to a second endpoint. Rate-limit responses do not trigger failover.
- The local Tervuren index checks the exact spelling first, then treats hyphens and spaces as equivalent (for example, `Sint Hubertuslaan` matches `Sint-Hubertuslaan`). The app keeps the OpenStreetMap spelling and does not automatically select an ambiguous match.
- **Heggestraat** in Leefdaal is bundled separately under **Bertem** using [OSM way 4003649](https://www.openstreetmap.org/way/4003649). Set its street CSV `Municipality` to `Bertem`. Other Bertem streets not already saved still use live lookup.
- Search and street-list imports use a bundled November 2026 street index when the municipality is **Tervuren**. Known streets, including **Keiberg** and **Oude Voordelaan**, do not need Overpass; names not in the snapshot still use live lookup. The index does not add streets to saved maps automatically. The linework is © OpenStreetMap contributors, available under the ODbL. To rebuild it, download the [Tervuren boundary relation](https://api.openstreetmap.org/api/0.6/relation/207264/full.json) and [OSM map API](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map) tiles covering the boundary (approximately `4.4471,50.7937,4.5867,50.8679`; subdivide large tiles as needed). Run `node scripts/import-tervuren.mjs <boundary.json> <tile1.json> <tile2.json> ...`. The script keeps named roads with a node on or inside the municipality boundary and groups connected ways by shared nodes.
- The base map uses the standard public OpenStreetMap tile service and displays [OpenStreetMap contributor attribution](https://www.openstreetmap.org/copyright). Follow its [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); this app does not prefetch tiles.

## Checks

```powershell
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The browser suite builds into `dist/street-mapper-e2e` without replacing the running app's files. It runs the real local search API against a fixture provider and blocks public map tile requests. To use an installed Edge instead of downloading Chromium, set `$env:PLAYWRIGHT_CHANNEL = 'msedge'` before running the browser suite. After rebuilding the live app, reload any open tabs that still refer to the prior build.
