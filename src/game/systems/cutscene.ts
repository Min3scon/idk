// The opening film (ticket C1, src/cutscene/film.ts) played over the live game at the run start. cutsceneSystem runs
// after the camera and the Rover, so it can read where gameplay put the camera (the last shot lands there) and then
// replace it, and before the world, which streams and lights the shot. cutsceneSplitSystem runs after the world and
// draws Big Sal's half of the split-screen phone call into the right of the frame. ST1: the story's scenes between
// chapters (src/cutscene/scenes.ts) play through the same system: playScene / stopScene.
import { type Mesh, type MeshToonMaterial, Object3D, Vector3 } from "three";
import { setVolumes } from "../../audio/music";
import { createFilm, type Film } from "../../cutscene/film";
import { closeScore, openScore } from "../../cutscene/score";
import { createStoryScene, type StoryScene } from "../../cutscene/scenes";
import type { SceneId } from "../../../shared/story";
import type { V3 } from "../../cutscene/timeline";
import { loadSettings } from "../../ui/settings";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { film as view, setTime } from "./world";

let ctx: GameCtx;
let film: Film | StoryScene | null = null;
let onDone: (() => void) | null = null;
let space = false, paused = false, split = false;
let rovers: { o: Object3D; was: boolean }[] = [];
let warmed = false;
/** Compile the casino-lit shaders and upload the set's textures under the opening card, not at the first cut into the
 *  casino (C2 measured a 167 ms hitch there at ?q=low). Runs a few frames in, once the card has painted. */
function warm(f: Film) {
  const r = ctx.renderer;
  ctx.world.town.setOutside(false);
  r.compile(ctx.scene, f.salCam);
  ctx.world.town.setOutside(true);
  ctx.scene.traverse((o) => { const map = ((o as Mesh).material as MeshToonMaterial | undefined)?.map; if (map) r.initTexture(map); });
}
const dir = new Vector3();
const game = { pos: [0, 0, 0] as V3, look: [0, 0, 0] as V3 };

const onKey = (e: KeyboardEvent) => {
  if (e.code !== "Space" && e.code !== "Escape") return;
  e.preventDefault();
  e.stopPropagation(); // nothing else hears Space or Esc while the film runs
  if (e.code === "Space") space = e.type === "keydown";
};

/** Roll the film for this client; onDone runs when it ends or is skipped. */
export function playFilm(done: () => void): void {
  const net = ctx.net, players = net.state.players.filter((p) => p.connected);
  const me = players.find((p) => p.id === net.myId);
  const crew = [...(me ? [me] : []), ...players.filter((p) => p !== me)].map((p) => ({ name: p.name, look: p.look }));
  if (!crew.length) crew.push({ name: ctx.profile.name, look: ctx.profile.look });
  rovers = [];
  ctx.scene.traverse((o) => { if (o.name === "lucky-rover") rovers.push({ o, was: o.visible }); });
  openScore();
  const s = loadSettings();
  setVolumes(s.masterVolume, 0, s.sfxVolume); // the film brings its own music
  film = createFilm({ scene: ctx.scene, quality: ctx.quality, uiRoot: ctx.uiRoot, crew, debt: net.state.debt });
  warmed = false;
  onDone = done;
  view.on = true;
  document.body.classList.add("hm-film-on"); // the HUD (GPS banner, money, goal) stays off the bars (Q4 R30)
  space = paused = false;
  addEventListener("keydown", onKey, true);
  addEventListener("keyup", onKey, true);
  if (ctx.params.has("debug")) Object.assign(window, { __film: { seek: (t: number) => film?.seek(t), pause: (p: boolean) => (paused = p), t: () => film?.player.t, frame: () => film?.frame, shots: () => film?.shots.map((x) => [x.at, x.name]), who: () => film?.who(), again: () => { if (!film) playFilm(done); } } });
}

/** Crew names and looks, you first (you star). */
function cast() {
  const net = ctx.net, players = net.state.players.filter((p) => p.connected);
  const me = players.find((p) => p.id === net.myId);
  const crew = [...(me ? [me] : []), ...players.filter((p) => p !== me)].map((p) => ({ name: p.name, look: p.look }));
  if (!crew.length) crew.push({ name: ctx.profile.name, look: ctx.profile.look });
  return crew;
}

/** A story scene for the whole crew, starting ago seconds in (it started on the host). The host ends it (stopScene). */
export function playScene(id: SceneId, ago: number, h: { votes(): [number, number]; vote(): void }, done: () => void): void {
  if (film) end();
  rovers = [];
  ctx.scene.traverse((o) => { if (o.name === "lucky-rover") rovers.push({ o, was: o.visible }); });
  openScore();
  const s = loadSettings();
  setVolumes(s.masterVolume, 0, s.sfxVolume);
  const sc = createStoryScene(id, { scene: ctx.scene, quality: ctx.quality, uiRoot: ctx.uiRoot, crew: cast(), onVote: h.vote, votes: h.votes });
  sc.seek(ago);
  film = sc;
  if (ctx.params.has("debug")) Object.assign(window, { __scene: { seek: (t: number) => sc.seek(t), pause: (p: boolean) => (paused = p) } });
  warmed = true;
  onDone = done;
  view.on = true;
  document.body.classList.add("hm-film-on"); // the HUD (GPS banner, money, goal) stays off the bars (Q4 R30)
  space = paused = false;
  addEventListener("keydown", onKey, true);
  addEventListener("keyup", onKey, true);
}
/** The host says the scene is over (it ran out or the crew voted to skip). */
export function stopScene(): void { if (film && !("salCam" in film)) end(); }
export const filmOn = () => !!film;

function end() {
  if (!film) return;
  film.dispose();
  film = null;
  view.on = false;
  ctx.scene.visible = true;
  document.body.classList.remove("hm-film-on");
  setTime(); // back to the room clock
  closeScore();
  const s = loadSettings();
  setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
  removeEventListener("keydown", onKey, true);
  removeEventListener("keyup", onKey, true);
  ctx.myAvatar.root.visible = true;
  for (const r of ctx.remotes.values()) r.avatar.root.visible = true;
  for (const r of rovers) r.o.visible = r.was;
  resetSplit();
  dispatchEvent(new Event("resize")); // the camera system puts the player's fov and aspect back
  ctx.cam.snap = true;
  onDone?.();
}

function resetSplit() {
  if (!split) return;
  split = false;
  const r = ctx.renderer;
  r.setScissorTest(false);
  r.setViewport(0, 0, innerWidth, innerHeight);
  r.setScissor(0, 0, innerWidth, innerHeight);
}

export const cutsceneSystem: System = {
  name: "cutscene",
  init(c) { ctx = c; },
  update(dt) {
    if (!film) return;
    // gameplay's camera, as the camera system and the Rover left it this frame
    const cam = ctx.camera, p = cam.position;
    cam.getWorldDirection(dir);
    game.pos = [p.x, p.y, p.z];
    game.look = [p.x + dir.x * 6, p.y + dir.y * 6, p.z + dir.z * 6];
    if (!warmed && film.player.t > 0.05 && "salCam" in film) { warmed = true; warm(film); }
    const state = film.update(paused ? 0 : dt, space, cam, game);
    const f = film.frame;
    view.x = f.focus.x;
    view.z = f.focus.z;
    view.indoors = f.focus.indoors;
    if (f.focus.warm) ctx.world.town.prewarm();
    // under the opening card (opaque black) skip drawing the city: it ran at 6 fps behind it (Q4 R5); the first
    // frames still draw, so the warm-up above and the buffer uploads happen under the card as before
    ctx.scene.visible = !(f.covered && film.player.t > 0.4);
    setTime(f.hour ?? undefined);
    // the real players and the real Rover sit out the film until the last shot lands on them
    ctx.myAvatar.root.visible = f.realVisible;
    for (const r of ctx.remotes.values()) r.avatar.root.visible = f.realVisible;
    for (const r of rovers) r.o.visible = f.realVisible && r.was;
    if (state !== "playing") end();
  },
};

/** Big Sal on the phone: his booth drawn into the right of the frame, gameplay's render shifted into the left. */
export const cutsceneSplitSystem: System = {
  name: "cutscene-split",
  update() {
    const k = film?.frame.split ?? 0;
    if (!film || k <= 0) return resetSplit();
    split = true;
    const r = ctx.renderer, w = innerWidth, h = innerHeight, cut = Math.round(w - (w / 2) * k);
    const sal = (film as Film).salCam;
    if (sal.aspect !== w / 2 / h) { sal.aspect = w / 2 / h; sal.updateProjectionMatrix(); }
    r.setScissorTest(true);
    ctx.world.town.setOutside(false); // the casino's lights and haze for the booth...
    r.shadowMap.needsUpdate = true;
    r.setViewport(w / 2, 0, w / 2, h);
    r.setScissor(cut, 0, w - cut, h);
    r.render(ctx.scene, sal);
    ctx.world.town.setOutside(true); // ...and the dawn back for the desert half the frame loop draws next
    r.setViewport(-(w - cut) / 2, 0, w, h);
    r.setScissor(0, 0, cut, h);
  },
};
