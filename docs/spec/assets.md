# Asset pipeline: Blender models for Lucky Lobby

Jack asked for models made in Blender (through the Blender MCP) that "look insane". This is how.

## Look
- Gamble With Your Friends meets a toy-box GTA: chunky, rounded, exaggerated proportions, fat bevels,
  big readable silhouettes, saturated colours with a real palette (not rainbow), tiny details that
  reward a close look (stickers, dents, bolts, fuzzy dice). Funny, never gross, school-safe.
- Toon shading in game: flat colour per part, no realistic textures. Colour comes from vertex colours
  (attribute `COLOR_0`) on one shared material, so many models batch together. Parts that glow
  (lamps, neon, screens, windows at night) use a second material named `glow`. Glass uses a third
  named `glass`. No other materials.
- Bevel hard edges (2-3 segments) and smooth-shade with auto-smooth/weighted normals so the toon
  ramp catches highlights. That bevel is most of what makes it look made by a person.

## Budgets (per model, triangles)
- Character body part set: 3,000 total. Clothing piece: 300-900. Hat: 200-600.
- Car: 2,500-4,500 including wheels. RV: 8,000 exterior + 10,000 interior.
- Weapon / handheld: 150-800. Street prop: 50-600. Shop furniture: 100-1,000.
- GLB file under 200 KB each (most well under; the Rover room rv/rv_interior may use 256 KB, it loads on entry).

## Export rules
- One GLB per model in `public/models/<category>/<name>.glb`, glTF binary, Y up, metres, transforms
  applied, origin at ground centre (props, cars, RV) or at the attach point (handhelds: grip; hats:
  head top; clothes: body origin). Front faces +Z.
- Named nodes for anything code animates or swaps: cars `wheel_fl wheel_fr wheel_rl wheel_rr`,
  `light_head light_brake light_reverse siren` (glow material), `door_l door_r`, `window_*`;
  characters `hips torso head arm_l arm_r leg_l leg_r` (pivots at joints); weapons `muzzle` (empty at
  the barrel tip), `grip`.
- Source of truth is a Python build script per model in `assets-src/<category>/<name>.py` that builds
  the model from scratch with `bpy` (run through the Blender MCP), so models can be rebuilt and
  tweaked. Shared helpers in `assets-src/lib.py` (palette, bevelled box, rounded cylinder, vertex
  colour paint, export). Don't commit .blend files.
- Every model gets a 256x256 preview render `assets-src/previews/<name>.png` (contact sheets are
  how quality is judged).

## In game
- `src/assets/models.ts` loads GLBs with three's GLTFLoader (already in the `three` package, no new
  dependency), swaps materials to the shared toon / glow / glass materials, caches by name, and
  exposes `preload(names, onProgress)` for the loading screen and `instance(name)` (clone sharing
  geometry). `dev/models.html` shows every model in game lighting (day and night) for checking.

## How to rebuild (as built in A1)
- Style name: "Toybox Neon". Helpers in `assets-src/lib.py`: closed primitives (`box`, `cyl`, `ball`, `lathe`,
  `prism`, `plate` = embossed slab, `text`), modelling ops (`slice` loop cuts + `paint(where=)`, `cut` boolean,
  `soft` subdivision + decimate, `mod` any modifier), `node()` unions parts into one clean shell per named node,
  `finish()` runs the check gate (tris, non-manifold, islands, named nodes, strays), exports, renders 3 previews.
- Rebuild through the Blender MCP (one model per call keeps it well under the 300 s socket timeout):
  `g = {"__file__": r"D:/<repo>/assets-src/build.py"}; exec(open(g["__file__"]).read(), g); result = {"r": g["run"](["rv/rv"])}`
  Same script, same GLB bytes. Contact sheets: `lib.sheet(names, "tag")` -> `assets-src/previews/_sheet_tag.png` (gitignored).
- GLBs are post-processed with KHR_mesh_quantization (positions in mm with node scale 0.001, byte normals, byte
  colours): about half the size, read natively by three's GLTFLoader. Mesh nodes have no children.
- `src/assets/budget.test.ts` fails on a model over its category's triangle budget, over 200 KB, or missing from
  `MODELS` in `src/assets/models.ts`.
