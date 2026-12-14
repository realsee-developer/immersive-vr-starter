# Realsee immersive VR template

One template repository. One download. Choose React, Vue or native TypeScript **inside this project**. You do not need a repository for each framework.

The default page is a real full-screen VR tour with spatial navigation, Panorama/Top view, Spaces and fullscreen. There is no reset action, API-debug sidebar, developer onboarding screen or extra click to start the scene.

## Choose and run

Use Node 24. From `realsee-immersive-vr`:

```sh
npm run setup
npm ci
npm run check
npm run dev
```

`setup` asks for your preferred UI. For agents and automation, choose explicitly:

```sh
npm run setup -- --framework react
# or --framework vue
# or --framework typescript
```

You can change the selected framework with the same command in the same project. Selection is stored in local `.starter.json`; it never modifies `.env` or creates another repository. All implementations use the one root package and lockfile. Vite builds only the selected UI.

The frontend defaults to `http://127.0.0.1:5173`, with the local API at `http://127.0.0.1:4101`. `VITE_PORT` and `PORT` select different local ports. Ctrl+C stops the processes. Use `npm run build` then `npm start` for the production frontend served by the local Node server.

The public tour needs no account, Developer app or credentials. It needs WebGL and network access to public scene images/models. Drag to look around and click a floor point to move. Switch Panorama/Top view at the bottom; use the fullscreen button or F outside interactive controls.

## Make it yours

| Your stack | UI entry |
| --- | --- |
| React | `src/frameworks/react/App.tsx` |
| Vue | `src/frameworks/vue/App.vue` |
| Native TypeScript | `src/frameworks/typescript/main.ts` |

`src/experience.ts` handles the shared browser-only Five renderer, authorized scene loading, mode changes, resizing and disposal. `src/styles.css` defines the immersive composition and floating HUD. Replace branding, title and controls in your chosen native UI.

Dependencies are pinned, including Five SDK 6.9.2, Three.js 0.117.1 and the targeted protobufjs compatibility override. Preserve `package-lock.json`. Do not upgrade incompatible peers to hide failures.

The React edition has a separate learning page at **Spaces → Open SDK examples** (`?sdk-examples=1`). The optional `extensions/` directory contains independently locked Dnalogel and Vreo examples with default port 4188. It is a learning surface within this repository, not a separate template repository. Install it only when needed; Live/RTC are not included there.

## Connect your own Team spaces

```sh
npm run configure -- --device
```

The helper opens the default browser and prints a verification URL and eight-character code. Open the printed URL if the browser cannot launch. Pass `--no-browser` to skip automatic opening. Keep it running while the user signs in, chooses the owning Team and app, and authorizes in their browser. Do not approve on their behalf. It writes only the local server `.env` and preserves existing credentials.

Never paste AK/SK or tokens into chat, print environment values, place credentials in `VITE_` variables or expose them in frontend code. If device authorization is unavailable, create `.env` from `.env.example` only if absent, preserve existing values, and configure the three required fields locally.

Restart, open **Spaces**, and choose a listed Team space. Add `?scene-picker=1` to the local viewer URL for search, covers and interactive previews. Use `?spaces=1` to open the compact viewer list directly. An empty directory is a successful read, not a rendered scene. Refresh expired selections. A failed scene preserves the previous view instead of representing public Demo data as Team data. The viewer does not create apps or submit tasks. The optional export CLI requires separate approval.

## Check the result

`npm run check` checks all three UIs and runs local HTTP, authorization and SDK tests. Build each framework with `npm run setup -- --framework ...` followed by `npm run build`. Verify actual browser rendering separately: full-screen real scene, navigation, mode switching, fullscreen and mobile layout. A canvas or successful build is not rendering evidence. Local fixtures do not prove live Team access.

## License

This template retains **PolyForm Noncommercial License 1.0.0** verbatim from the existing `realsee-developer` Quickstart projects, with the same package license declaration. See [LICENSE](LICENSE). Dependencies retain their own licenses and terms.

## Public photographed Work source

The bundled `src/real-demo-work.json` is the official photographed sample from https://github.com/realsee-developer/dnalogel/tree/f7111018ab6ee8bcde7c6008ddf635cfc9b5aa03/open-works/real/80o024DE2xyva3j5BE . Its SHA-256 is `ebfd41d61c2f100f4dbbe303896c01b578c27888c952114bd39b852df45af6c7`. It has 15 capture viewpoints. Original signatures and public CDN references are retained. This public sample does not establish access to a user's Team data.

## Run an original Spatia AI case

Use the distributed ZIP. Its optional extensions/spatia workspace contains the same React source and assets as the public showcases. Run `npm run setup -- --framework react --case equipment`, `npm ci`, `npm ci --prefix extensions/spatia`, `npm run check`, `npm run build` and `npm run dev`. Choose equipment, gallery, park, hotel or workshop. The case takes precedence over the ordinary starter UI. Remove the case field from .starter.json and restart to restore the ordinary tour.

The base URL opens the original public scene. To switch to your own VR, authorize as described above, restart and open /?scene-picker=1. The picker lists active and inactive VRs visible to the authorized app without changing activation. After previewing, select **Use this scene**. The chosen VR opens in the same original interface. Hotel confirmation requires entering the tour. Use your own register and scene positions for inspections. Some interactions require tags, guides, or geometry in your VR. Never share a private selection URL. The licenses in the corresponding source folders and the third-party asset terms apply.

### Virtual exhibition

Run `npm run setup -- --framework react --case gallery` with the same install and run commands. The original gallery and apartment share three exhibit instances. **Use my Team VR** opens the scene picker. If Team access is missing, follow the browser authorization steps above and restart. The picker uses a signed selection. API allowance may apply, but no model export is needed.

After selection, review the suggested layout on the entrance floor. The draft uses the scanned floor and walls. It cannot verify every obstacle or clearance. Use **Arrange** to move, rotate, scale or place an exhibit manually. Unplaced exhibits remain in the list and do not appear in the tour. Switch to top view for placement and use undo or redo to revise an edit. Only the local session changes. Leaving the page or refreshing discards your adjustments.

### Choose a Spatia Team project

Open the running local case with `?scene-picker=1&flow=<fresh UUID>` after device authorization. The starter opens the private Developer project picker in the same browser. Sign in with the authorized Team, browse the combined project list, preview one, and select **Use this scene** to return to the case. No project ID is needed. The picker cannot switch the local configuration to another Team or app. If the request expires, start a fresh selection from the local case. Local files and the original demo need no project selection.

Do not fetch rates during startup. Before a potentially paid operation, verify the applicable cost for the selected project, quote it and wait for approval. Selecting a scene never submits an export.

### Courtyard and your own E57

Run the same startup commands with `--case point-cloud`. The original Courtyard loads its public point files, panoramas and audio from the Realsee CDN. It shares its Three.js renderer, navigation, measurement tools and shaders with the local scan viewer.

For existing files, use **Open local E57**. No Team account or export is needed. Install NumPy, SciPy, Pillow and pye57 in a Python 3.11+ virtual environment and activate it before starting the server, or set `REALSEE_E57_PYTHON` to the interpreter path. Choose a trusted E57 file up to 4 GiB. The local server temporarily stores it on this computer, converts it and removes the temporary files. For large scans or reuse, run `python scripts/convert-e57.py INPUT.e57 OUTPUT.json` privately and select the JSON instead. Keep both the scan and JSON outside the project. The JSON can contain private images.

The original Courtyard pipeline processes all finite returns before sampling. Its 16-neighbour analysis identifies surfaces and edges, orients normals towards their stations and estimates floor, wall, ceiling, object and foliage classes. Classes toggles the per-point colours and shows preview counts. These are geometric and colour heuristics. Check them against the panoramas. Desktop and mobile use different point spacing. Scans with fewer than 16 points can only be displayed without classification. Full-resolution analysis can take several minutes and multiple GB of RAM.

For floor and room names add `--regions REGIONS.json`. Use a list such as `[{"floor":"G","room":"Lobby","min":[0,0,-1],"max":[10,8,2]}]` with your own E57 world bounds in metres before centring. First match wins. Labels are optional. Without bounds, the viewer estimates storeys (≈) only when scanner heights and classified floor returns support them. Otherwise it shows the entire scan. Embedded spherical images are matched by station GUID. Check image orientation when poses are missing. Wall outlines are estimates from the scan. Native RGB takes priority. Where RGB is absent the converter projects linked full-sphere images using their poses or estimated Galois scanner axes. Compare edges and colours to the panoramas. Unresolved points remain neutral grey. Check measurements against the original E57. The synthesized demo music remains optional.

### Download-based cases

Use the same startup commands with `--case defurnish`, `--case point-cloud` or `--case blender`. The public examples open without submitting a task. After device authorization, visit `/?scene-picker=1&flow=<fresh-UUID>`, select a Team VR and wait for the viewer to confirm it. Use the same API port and UUID in a second terminal. Keep the development server running.

| Case | Requested artifact | Local result |
| --- | --- | --- |
| defurnish | All panorama indexes, one panorama ZIP | Full-resolution originals by capture index. Add an approved edited image beside its original as edited_N.jpg. The viewer also supports paired VRs or matching local 2:1 images. |
| point-cloud | E57 point cloud for a Galois scan | Original scan.e57 and a local cloud.json for the same Courtyard renderer. See the local scan workflow above. |
| blender | GLB model | Load the downloaded model next to the source VR. The mesh is a reference for reconstruction in Blender. Use scripts/import-blender.py in a new Blender process to save and reopen a packed scan reference. Walls and doors still require separate modeling. |

Use Python 3.11 or later. In a local virtual environment install NumPy and Pillow for panoramas or NumPy, SciPy, Pillow and pye57 for E57. GLB extraction uses the standard library. Keep the virtual environment and data outside the project. Replace FLOW and PYTHON below with the selection UUID and interpreter path.

1. Preview the requested export with `npm run export:case -- --flow FLOW --python PYTHON`. Use existing customer files when available.
2. Only after explicit approval of this scene, artifact and possible Download Center charges, append `--submit` once. No task is submitted by setup, build, opening the case or choosing the scene.
3. The local CLI polls by task ID, downloads the original ZIP and builds files under the current user's private .realsee/spatia directory. If interrupted, append `--resume` instead of submitting again. If the server restarted, confirm the same scene with a fresh flow first. Keep receipts. An ambiguous response must be reconciled before making another submission.
4. Use the corresponding Load export button in the selected case. Verify the actual output, orientation and scale. Missing quota (23020), unavailable artifacts and unsupported E57 devices are not successful exports.

See [download submission](https://api-docs.realsee.dev/submit-a-resource-download-task-546140518e0.md) and [task status](https://api-docs.realsee.dev/get-a-resource-download-task-546140517e0.md).
