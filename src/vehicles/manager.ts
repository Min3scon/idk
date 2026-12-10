// All team cars on the client: meshes, interpolation of cars other people drive, local simulation of
// the car I drive (sends car_move at 12 Hz, crash energy as car_crash), wheel spin/steer, body roll, dust puffs,
// honks, engine hum. Health comes from the host (CarState.hp): smoke and dents, fire at 0, a charred wreck after
// the explosion. Alarms flash and honk; a carjack swings the driver's door open; a smashed window shatters.
import { BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, Object3D, Quaternion, Scene, SphereGeometry, Vector3 } from "three";
import { CAR_HP } from "../../shared/combat/weapons";
import { carSpec, type CarModel } from "../../shared/cars";
import type { ClientMsg, CarState } from "../../shared/protocol";
import { groundY } from "../../shared/terrain";
import { TOWN_BOUNDS, townCollidersNear } from "../../shared/town";
import { toon } from "../world/materials";
import { createCarMesh, type CarLightState, type CarMesh, type Quality } from "./models";
import { createCarSim, type Bounds, type CarBody, type CarSim, type CollideFn } from "./physics";
import type { DriveInput } from "./drive-input";
import { smoothClock } from "../npc/net/interp";
import { DRIVER_HANDS, makeSteeringWheel, turnWheel } from "./driver-pose";
import type { Collider } from "../../shared/colliders";
import { playSample } from "../audio/samples";
import { playBonk, playHonk, startEngine, startSiren, type Engine } from "./sound";

/** [outer roof height (m) over the seats, measured from the car GLBs (B1); how far (m) the rider's root may sink below
 *  the car's ground line so the head clears the roof at full size; the legs hide inside the body and under the road].
 *  Not listed: open top or roof well clear. Jack: "don't shrink the characters", so riders only shrink if a roof is too low
 *  even for that sink. */
const ROOF: Partial<Record<CarModel, [number, number]>> = {
  sedan: [1.49, 0.3], taxi: [1.5, 0.3], police: [1.48, 0.3], limo: [1.5, 0.3], hatchback: [1.58, 0.3], muscle: [1.4, 0.3],
  sports: [1.11, 0.6], lowrider: [1.27, 0.45], armoredVan: [1.51, 0.3], putt: [1.33, 0.4], pickup: [1.94, 0.3],
  ambulance: [2.02, 0.3], van: [2.23, 0.3], swat: [2.38, 0.3], monster: [2.95, 0.3],
  rv: [2.27, 0.6], // the over-cab nose: the driver sits at RV_SIT_Y (rv-mesh.ts) so the face shows in the windscreen
};
/** A seated rider's head top is AVATAR_TOP * scale above its root. */
const AVATAR_TOP = 1.6, ROOF_LINING = 0.08, HIPS = 0.25;
/** A cap or hat sticks up this far over AVATAR_TOP: riders sit that much lower (not smaller) so it clears the roof. */
const HAT = 0.14;

// Other drivers' cars are drawn this far behind the room clock (VEH3, like V2 traffic): samples come stamped with when the
// car was there and arrive up to ~100 ms apart (snapshot rate), so 230 ms keeps two around the render time.
const INTERP_DELAY = 230;
const SEND_EVERY = 1 / 20;
const BUF = 16;

export type AddBody = (tag: number, x: number, z: number, ry: number, vx: number, vz: number, mass: number, length: number, width: number) => void;

export interface CarPose { id: string; x: number; z: number; ry: number; speed: number }

export interface VehiclesOpts {
  send(msg: ClientMsg): void;
  myId(): string;
  serverNow(): number;
  /** Override the world (dev page / tests). Defaults to the town. */
  collide?: CollideFn;
  bounds?: Bounds;
  /** Solid cars this manager doesn't own (ambient traffic, parked): add() each one within r of (x, z), tag >= 0. */
  bodies?(x: number, z: number, r: number, add: AddBody): void;
  /** My car hit body `tag` from bodies(): it takes impulse (jx, jz) kg·m/s at (px, pz). */
  knock?(tag: number, jx: number, jz: number, px: number, pz: number): void;
  /** Where the listener is, for honk volume falloff. Defaults to my car (or full volume). */
  listener?(): { x: number; z: number } | null;
}

export interface Vehicles {
  apply(car: CarState, gone?: boolean): void;
  /** The host's full car list: apply each, remove any car not in it. */
  sync(list: CarState[]): void;
  snap(serverTime: number, cars: { id: string; x: number; z: number; ry: number; speed: number; at?: number }[]): void;
  honk(carId: string): void;
  update(dt: number, input?: DriveInput): void;
  myCar(): CarPose | null;
  nearestCar(x: number, z: number): { id: string; d: number } | null;
  carObject(id: string): Object3D | undefined;
  /** Where to draw a seated player: root position, facing, and avatar scale (small cars fit a smaller, lower rider). */
  seatPosition(carId: string, playerId: string): { x: number; y: number; z: number; ry: number; scale: number; /** -1..1, + = right (driver only, else 0) */ steer: number; /** body lean out of the turn, for setLean */ lean: number } | null;
  /** Collision circles of every networked car within r of (x, z) (people on foot can't walk through cars). No allocation. */
  solids(x: number, z: number, r: number, add: (x: number, z: number, r: number) => void, skip?: string | null): void;
  /** Strongest wall hit of my car since the last call (m/s), for screen shake. */
  takeImpact(): number;
  /** Car state as last received (driver, passengers...). */
  state(id: string): CarState | undefined;
  setLights(on: boolean): void;
  /** One-off moments from the host (car_fx). */
  fx(carId: string, kind: "jack" | "smash"): void;
  dispose(): void;
}

interface Car {
  state: CarState;
  mesh: CarMesh;
  model: CarModel;
  color: string;
  // render pose
  x: number; z: number; ry: number; speed: number;
  // snapshot ring buffer (remote-driven)
  bt: Float64Array; bx: Float64Array; bz: Float64Array; bry: Float64Array; bs: Float64Array; bn: number; bi: number;
  // visuals
  spin: number; steer: number; roll: number; pitch: number; prevRy: number; prevSpeed: number; puffT: number; damage: number;
  alarmT: number; smashed: boolean;
  /** -1..1 share of full lock, + = right; the steering wheel everyone sees (null: the Rover has its own, software tier none) */
  steerN: number; wheel: Mesh | null;
  /** Dark underbody between the wheels: riders sunk under a low roof would show their hips below the sills (null: none) */
  under: Mesh | null;
}

let underGeo: BoxGeometry | undefined, underMat: ReturnType<typeof toon> | undefined;

const PUFFS = 64;
/** Emergency models: siren lights while someone drives them (and the wail for the driver). */
const SIRENS = new Set<CarModel>(["police", "swat", "ambulance"]);
const lit: CarLightState = {};

export function createVehicles(scene: Scene, quality: Quality, opts: VehiclesOpts): Vehicles {
  const cars = new Map<string, Car>();
  // Thin posts (street signs, meters: r < 0.25 m) don't stop a car dead, it drives through them (Q3 #11: the Rover got stuck on one).
  const carOut: Collider[] = [];
  const world: CollideFn = opts.collide ?? townCollidersNear;
  const collide: CollideFn = (x, z, r) => {
    carOut.length = 0;
    for (const c of world(x, z, r)) if (c.kind !== "circle" || c.r >= 0.25) carOut.push(c);
    return carOut;
  };
  const bounds = opts.bounds ?? TOWN_BOUNDS;
  let sim: CarSim | null = null, simId: string | null = null;
  let sendT = 0, lastSent = { x: Infinity, z: 0, ry: 0, speed: 0 }, rclock = 0;
  let engine: Engine | null = null, engineTried = false;
  let siren: ReturnType<typeof startSiren> = null, sirenOn = false;
  let impactAcc = 0, bonkCooldown = 0, lastLocalHonk = 0, lights = false, crashKj = 0;
  const idle: DriveInput = { throttle: 0, steer: 0, brake: false, honk: false };
  // other cars my car can hit this frame (pooled)
  const bodyPool: CarBody[] = [];
  let nBodies = 0;
  const addBody: AddBody = (tag, x, z, ry, vx, vz, mass, length, width) => {
    const b = bodyPool[nBodies] ?? (bodyPool[nBodies] = { tag: 0, x: 0, z: 0, ry: 0, vx: 0, vz: 0, mass: 1, length: 1, width: 1 });
    b.tag = tag; b.x = x; b.z = z; b.ry = ry; b.vx = vx; b.vz = vz; b.mass = mass; b.length = length; b.width = width;
    nBodies++;
  };

  // ---- dust / skid puffs: one instanced mesh for every car ----
  const puffMesh = new InstancedMesh(new SphereGeometry(1, 6, 4), toon(0xffffff, { opacity: 0.75 }), PUFFS);
  puffMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  puffMesh.frustumCulled = false;
  puffMesh.count = 0;
  scene.add(puffMesh);
  const pAge = new Float32Array(PUFFS).fill(99), pLife = new Float32Array(PUFFS), pX = new Float32Array(PUFFS), pY = new Float32Array(PUFFS), pZ = new Float32Array(PUFFS), pVy = new Float32Array(PUFFS), pS = new Float32Array(PUFFS);
  let pNext = 0;
  const _m = new Matrix4(), _q = new Quaternion(), _v = new Vector3(), _s = new Vector3();
  const skidCol = new Color(0x8a8f98), dustCol = new Color(0xd8c7a3), fireCol = new Color(0xff7a1a), sootCol = new Color(0x2b2830), glassCol = new Color(0xcff4ff);
  function puff(x: number, z: number, size: number, life: number, skid: boolean | Color, y = groundY(x, z) + 0.2) {
    const i = pNext; pNext = (pNext + 1) % PUFFS;
    pAge[i] = 0; pLife[i] = life; pX[i] = x; pY[i] = y; pZ[i] = z; pVy[i] = 0.6 + Math.random() * 0.6; pS[i] = size;
    puffMesh.setColorAt(i, skid === true ? skidCol : skid === false ? dustCol : skid);
    if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
  }
  function updatePuffs(dt: number) {
    let any = false;
    for (let i = 0; i < PUFFS; i++) {
      if (pAge[i] >= pLife[i]) { _m.makeScale(0, 0, 0); puffMesh.setMatrixAt(i, _m); continue; }
      any = true;
      pAge[i] += dt; pY[i] += pVy[i] * dt;
      const t = pAge[i] / pLife[i], s = pS[i] * (0.5 + t) * (1 - t * t);
      _m.compose(_v.set(pX[i], pY[i], pZ[i]), _q.identity(), _s.set(s, s * 0.8, s));
      puffMesh.setMatrixAt(i, _m);
    }
    puffMesh.count = any ? PUFFS : 0;
    puffMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- the carjack door: the jacked car's own door (mesh.setDoor), 0 = left / driver's side
  let doorCar: Car | null = null, doorT = 0, doorIx = 0;

  function makeCar(st: CarState): Car {
    const mesh = createCarMesh(st.model, st.color, quality);
    mesh.setLights(lights);
    scene.add(mesh.root);
    const c: Car = {
      state: st, mesh, model: st.model, color: st.color, x: st.x, z: st.z, ry: st.ry, speed: 0,
      bt: new Float64Array(BUF), bx: new Float64Array(BUF), bz: new Float64Array(BUF), bry: new Float64Array(BUF), bs: new Float64Array(BUF), bn: 0, bi: 0,
      spin: 0, steer: 0, roll: 0, pitch: 0, prevRy: st.ry, prevSpeed: 0, puffT: 0, damage: 0, alarmT: 0, smashed: false,
      steerN: 0, wheel: st.model !== "rv" && quality !== "low" ? makeSteeringWheel() : null,
      under: ROOF[st.model] && quality !== "low" ? new Mesh((underGeo ??= new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), (underMat ??= toon(0x15121c))) : null,
    };
    return c;
  }
  /** Where seat idx's rider stands in the car body's space (into _v); returns their avatar scale. */
  function riderLocal(c: Car, idx: number): number {
    const seats = c.mesh.seats, seat = seats[Math.min(idx, seats.length - 1)];
    // The chunky avatars' seated heads stand 1.6 m over the root: under a roof sink the rider until the head clears it
    const r = ROOF[c.model], scale = r ? Math.min(1, (r[0] - ROOF_LINING + r[1]) / AVATAR_TOP) : 1;
    _v.set(seat.x, r ? Math.min(seat.y - HIPS, r[0] - ROOF_LINING - AVATAR_TOP * scale - HAT) : seat.y, seat.z);
    return scale;
  }
  function removeCar(id: string) {
    const c = cars.get(id);
    if (!c) return;
    if (doorCar === c) doorCar = null;
    scene.remove(c.mesh.root);
    c.mesh.dispose();
    cars.delete(id);
  }
  function push(c: Car, t: number, x: number, z: number, ry: number, speed: number) {
    // keep in time order; drop out-of-order
    if (c.bn > 0 && t <= c.bt[(c.bi - 1 + BUF) % BUF]) return;
    const i = c.bi;
    c.bt[i] = t; c.bx[i] = x; c.bz[i] = z; c.bry[i] = ry; c.bs[i] = speed;
    c.bi = (i + 1) % BUF; c.bn = Math.min(BUF, c.bn + 1);
  }

  function dropSim() {
    sim = null; simId = null;
    engine?.stop(); engine = null; engineTried = false;
    siren?.stop(); siren = null; sirenOn = false;
  }

  const listenerPos = () => opts.listener?.() ?? (sim ? { x: sim.x, z: sim.z } : null);

  function sendMove(force: boolean) {
    if (!sim) return;
    const ch = Math.abs(sim.x - lastSent.x) + Math.abs(sim.z - lastSent.z) + Math.abs(sim.ry - lastSent.ry) + Math.abs(sim.speed - lastSent.speed);
    if (!force && !(ch > 0.005)) return;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    lastSent = { x: sim.x, z: sim.z, ry: sim.ry, speed: sim.speed };
    opts.send({ t: "car_move", x: r(sim.x), z: r(sim.z), ry: r(sim.ry), speed: r(Math.abs(sim.speed)), at: Math.round(performance.now()) });
  }

  function sample(c: Car, t: number) {
    // find the two snapshots around t (ring buffer, oldest first)
    const n = c.bn, start = (c.bi - n + BUF) % BUF;
    const at = (k: number) => (start + k) % BUF;
    if (n === 0) return;
    const last = at(n - 1);
    if (n === 1 || t >= c.bt[last]) {
      // extrapolate a little (max 150 ms) along the heading
      const ex = Math.min(0.15, Math.max(0, (t - c.bt[last]) / 1000));
      c.x = c.bx[last] + Math.sin(c.bry[last]) * c.bs[last] * ex;
      c.z = c.bz[last] + Math.cos(c.bry[last]) * c.bs[last] * ex;
      c.ry = c.bry[last]; c.speed = c.bs[last];
      return;
    }
    for (let k = n - 2; k >= 0; k--) {
      const a = at(k), b = at(k + 1);
      if (c.bt[a] <= t) {
        const u = (t - c.bt[a]) / Math.max(1, c.bt[b] - c.bt[a]);
        c.x = c.bx[a] + (c.bx[b] - c.bx[a]) * u;
        c.z = c.bz[a] + (c.bz[b] - c.bz[a]) * u;
        let d = c.bry[b] - c.bry[a];
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        c.ry = c.bry[a] + d * u;
        c.speed = c.bs[a] + (c.bs[b] - c.bs[a]) * u;
        return;
      }
    }
    const first = at(0);
    c.x = c.bx[first]; c.z = c.bz[first]; c.ry = c.bry[first]; c.speed = c.bs[first];
  }

  function visuals(c: Car, dt: number, mine: boolean) {
    const spec = carSpec(c.model)!;
    const m = c.mesh;
    // sit on the ground, pitched and rolled to the slope under the wheels
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry), hl = spec.length * 0.4, hw = spec.width * 0.4;
    m.root.position.set(c.x, groundY(c.x, c.z), c.z);
    m.root.rotation.set(-Math.atan2(groundY(c.x + fx * hl, c.z + fz * hl) - groundY(c.x - fx * hl, c.z - fz * hl), 2 * hl), c.ry,
      Math.atan2(groundY(c.x + fz * hw, c.z - fx * hw) - groundY(c.x - fz * hw, c.z + fx * hw), 2 * hw), "YXZ");
    // signed speed: snaps carry |speed|; guess direction from motion for remote cars
    const sp = mine && sim ? sim.speed : c.speed;
    let dRy = c.ry - c.prevRy;
    while (dRy > Math.PI) dRy -= Math.PI * 2;
    while (dRy < -Math.PI) dRy += Math.PI * 2;
    const yawRate = dt > 0 ? dRy / dt : 0;
    c.prevRy = c.ry;
    const k = 1 - Math.exp(-8 * dt);
    // wheels
    c.spin += (sp / m.wheelRadius) * dt;
    const wantSteer = mine && sim ? -sim.steerAngle : Math.abs(sp) > 0.5 ? Math.max(-0.6, Math.min(0.6, Math.atan((yawRate * spec.length * 0.6) / sp))) : c.steer;
    c.steer += (wantSteer - c.steer) * k;
    m.setWheelSpin(mine && sim ? sim.wheelSpeed : sp, dt);
    m.setSteer(-c.steer);
    c.steerN = Math.max(-1, Math.min(1, (-c.steer * (1 + Math.abs(sp) / 11)) / 0.6)); // share of the lock the sim allows at this speed
    if (c.wheel) {
      if (c.wheel.parent !== m.bodyRoll) m.bodyRoll.add(c.wheel); // (again after the Blender car swaps in)
      const s = riderLocal(c, 0);
      c.wheel.position.set(_v.x, _v.y + DRIVER_HANDS.y * s, _v.z + DRIVER_HANDS.z * s);
      c.wheel.scale.setScalar(s);
      turnWheel(c.wheel, c.state.driver ? c.steerN : 0);
    }
    if (c.under && c.under.parent !== m.bodyRoll) {
      m.bodyRoll.add(c.under);
      c.under.scale.set(spec.width * 0.7, 0.4, spec.length * 0.45);
      c.under.position.y = 0.03;
    }
    // body roll (lean out of the turn) and pitch (squat on accel, dive on brake)
    const lat = yawRate * sp;
    const accel = dt > 0 ? (sp - c.prevSpeed) / dt : 0;
    // lights: heads from the clock (setLights), brake/reverse from the sim (remote cars: braking = slowing hard)
    const alarm = !!c.state.alarm && c.state.alarm > opts.serverNow();
    lit.head = lights || (alarm && Math.floor(performance.now() / 250) % 2 === 0);
    lit.brake = mine && sim ? sim.braking : Math.abs(sp) > 1 && accel * Math.sign(sp) < -4;
    lit.reverse = mine && sim ? sim.reversing : false;
    lit.siren = SIRENS.has(c.model) && !!c.state.driver && (c.state.driver.startsWith("n:") || !!c.state.siren);
    m.setLights(lit);
    const dmg = c.state.wreck ? 1 : mine && sim ? sim.damage : 1 - (c.state.hp ?? CAR_HP) / CAR_HP;
    if (dmg !== c.damage) m.setDamage(c.damage = dmg);
    if (c.smashed !== !!c.state.smashed) { c.smashed = !!c.state.smashed; if (m.windowCount) m.setWindowBroken(0, c.smashed); }
    if (alarm && (c.alarmT -= dt) <= 0) {
      c.alarmT = 0.55;
      const l = listenerPos(), d = l ? Math.hypot(l.x - c.x, l.z - c.z) : 0;
      if (d < 60) playHonk(c.model, 0.7 * (1 - d / 60));
    }
    // on fire (hp 0, about to blow) or a smouldering wreck
    if ((c.state.hp === 0 || c.state.wreck) && Math.random() < (c.state.wreck ? 3 : 14) * dt) {
      const fx = Math.sin(c.ry), fz = Math.cos(c.ry), a = (Math.random() - 0.3) * spec.length * 0.4, b = (Math.random() - 0.5) * spec.width * 0.6;
      const fire = !c.state.wreck && Math.random() < 0.6;
      puff(c.x + fx * a + fz * b, c.z + fz * a - fx * b, fire ? 0.45 : 0.6, fire ? 0.5 : 1.4, fire ? fireCol : sootCol, 1.1);
    }
    if (doorCar === c) {
      doorT += dt;
      c.mesh.setDoor(doorIx, doorT >= 0.9 ? 0 : Math.sin((doorT / 0.9) * Math.PI) * 1.25);
      if (doorT >= 0.9) doorCar = null;
    }
    c.prevSpeed = sp;
    const wantRoll = Math.max(-0.14, Math.min(0.14, lat * 0.012));
    const wantPitch = Math.max(-0.08, Math.min(0.08, -accel * 0.006));
    c.roll += (wantRoll - c.roll) * k;
    c.pitch += (wantPitch - c.pitch) * k;
    m.bodyRoll.rotation.set(c.pitch, 0, c.roll);
    // monster truck bounces a bit, everything jiggles when moving
    m.bodyRoll.position.y = Math.abs(sp) > 1 ? Math.sin(c.spin * 1.7) * (c.model === "monster" ? 0.05 : 0.012) : 0;
    // puffs
    const skidding = mine && sim ? sim.skidding : Math.abs(lat) > 40;
    c.puffT -= dt;
    if (c.puffT <= 0 && (skidding || (Math.abs(sp) > spec.topSpeed * 0.75 && Math.random() < 0.3))) {
      c.puffT = skidding ? 0.05 : 0.12;
      const back = -spec.length * 0.45, fx = Math.sin(c.ry), fz = Math.cos(c.ry), side = spec.width * 0.4;
      const sx = Math.random() < 0.5 ? -side : side;
      puff(c.x + fx * back + fz * sx, c.z + fz * back - fx * sx, skidding ? 0.35 : 0.25, skidding ? 0.7 : 0.5, skidding);
    }
  }

  const api: Vehicles = {
    sync(list) {
      for (const id of [...cars.keys()]) if (!list.some((c) => c.id === id)) api.apply(cars.get(id)!.state, true);
      for (const st of list) api.apply(st);
    },
    apply(st, gone) {
      if (gone) {
        if (simId === st.id) dropSim();
        removeCar(st.id);
        return;
      }
      let c = cars.get(st.id);
      if (c && (c.model !== st.model || c.color !== st.color)) { removeCar(st.id); c = undefined; }
      if (!c) { c = makeCar(st); cars.set(st.id, c); }
      const wasDriver = c.state.driver;
      c.state = st;
      const me = opts.myId();
      if (st.driver === me) {
        if (simId !== st.id) {
          dropSim();
          sim = createCarSim(carSpec(st.model)!, { bounds, x: c.x, z: c.z, ry: c.ry });
          simId = st.id; sendT = 0; lastSent.x = Infinity;
        }
        if (sim) sim.damage = st.wreck ? 1 : 1 - (st.hp ?? CAR_HP) / CAR_HP;
      } else {
        if (simId === st.id) dropSim();
        if (!st.driver) {
          // parked: end where the server says (the last driver's final car_move), gliding there if we were drawing it behind
          const l = (c.bi - 1 + BUF) % BUF;
          if (c.bn > 0 && Math.abs(c.bx[l] - st.x) + Math.abs(c.bz[l] - st.z) < 0.05) c.bs[l] = 0; // already gliding there: stop, don't roll on
          else if (c.bn > 0 && wasDriver) push(c, c.bt[l] + 1, st.x, st.z, st.ry, 0);
          else { c.x = st.x; c.z = st.z; c.ry = st.ry; c.speed = 0; c.bn = 0; }
        } else if (wasDriver !== st.driver) c.bn = 0;
      }
    },
    snap(serverTime, list) {
      for (const s of list) {
        const c = cars.get(s.id);
        if (!c) continue;
        if (s.id === simId) {
          // I'm authoritative; only accept a big correction (server clamp / teleport)
          if (sim && Math.hypot(sim.x - s.x, sim.z - s.z) > 15) sim.reset(s.x, s.z, s.ry, 0);
          continue;
        }
        push(c, s.at ?? serverTime, s.x, s.z, s.ry, s.speed);
      }
    },
    honk(carId) {
      const c = cars.get(carId);
      if (!c) return;
      if (carId === simId && performance.now() - lastLocalHonk < 600) return; // already played locally
      const l = listenerPos();
      const d = l ? Math.hypot(l.x - c.x, l.z - c.z) : 0;
      playHonk(c.model, Math.max(0, 1 - d / 70));
    },
    update(dt, input) {
      dt = Math.min(dt, 0.1);
      // a render clock that runs at frame speed (the server clock estimate wobbles with every snapshot)
      const now = (rclock = smoothClock(rclock, opts.serverNow() - INTERP_DELAY, dt * 1000));
      bonkCooldown -= dt;
      for (const [id, c] of cars) {
        if (id === simId && sim) {
          const inp = input ?? idle;
          // networked cars (tag -1: their own driver resolves their side; empty ones sit on the handbrake, twice as heavy)
          nBodies = 0;
          for (const [oid, o] of cars) {
            if (oid === id || Math.abs(o.x - sim.x) > 14 || Math.abs(o.z - sim.z) > 14) continue;
            const os = carSpec(o.model);
            if (os) addBody(-1, o.x, o.z, o.ry, Math.sin(o.ry) * o.speed, Math.cos(o.ry) * o.speed, os.mass * (o.state.driver ? 1 : 2), os.length, os.width);
          }
          opts.bodies?.(sim.x, sim.z, 14, addBody);
          crashKj += sim.step(dt, inp, collide, bodyPool, nBodies);
          for (let k = 0; k < sim.nHits; k++) { const h = sim.hits[k]; if (h.tag >= 0) opts.knock?.(h.tag, h.jx, h.jz, h.px, h.pz); }
          c.x = sim.x; c.z = sim.z; c.ry = sim.ry; c.speed = sim.speed;
          if (sim.impact > 0) {
            impactAcc = Math.max(impactAcc, sim.impact);
            if (sim.impact > 2.5 && bonkCooldown <= 0) { playBonk(sim.impact); bonkCooldown = 0.25; }
            if (sim.impact > 4) { const h = sim.spec.length / 2; for (let i = 0; i < 4; i++) puff(sim.x + Math.sin(sim.ry) * h * (Math.random() * 2 - 1), sim.z + Math.cos(sim.ry) * h * (Math.random() * 2 - 1), 0.4, 0.6, false); }
          }
          // H: emergency cars switch their siren and light bar (everyone sees it), the rest honk
          if (inp.honk && SIRENS.has(c.model)) { const on = !c.state.siren; c.state = { ...c.state, siren: on }; opts.send({ t: "car_siren", on }); }
          else if (inp.honk) { lastLocalHonk = performance.now(); playHonk(c.model, 1); opts.send({ t: "honk" }); }
          sendT -= dt;
          if (sendT <= 0) {
            sendT += SEND_EVERY; if (sendT < 0) sendT = SEND_EVERY; sendMove(false);
            if (crashKj > 0) { opts.send({ t: "car_crash", kj: Math.round(crashKj * 10) / 10 }); crashKj = 0; }
          }
          if (!engine && !engineTried) {
            engine = startEngine(c.model); engineTried = !!engine;
          }
          engine?.set(sim.speed, sim.spec.topSpeed, Math.abs(inp.throttle));
          const wantSiren = !!c.state.siren && SIRENS.has(c.model);
          if (wantSiren !== sirenOn) { sirenOn = wantSiren; siren?.stop(); siren = wantSiren ? startSiren(c.model) : null; }
          visuals(c, dt, true);
        } else {
          if (c.bn > 0) sample(c, now); // parked too: glide to where the last driver stopped
          else c.speed *= Math.exp(-6 * dt);
          visuals(c, dt, false);
        }
      }
      updatePuffs(dt);
    },
    myCar() {
      if (!sim || !simId) return null;
      return { id: simId, x: sim.x, z: sim.z, ry: sim.ry, speed: sim.speed };
    },
    nearestCar(x, z) {
      let best: { id: string; d: number } | null = null;
      for (const [id, c] of cars) {
        if (c.state.wreck) continue; // can't get in, so no "Drive" prompt that blocks the car behind it
        const spec = carSpec(c.model)!;
        // distance to the car's footprint edge, not its centre (long limo)
        const dx = x - c.x, dz = z - c.z, fx = Math.sin(c.ry), fz = Math.cos(c.ry);
        const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
        const ea = Math.max(0, Math.abs(along) - spec.length / 2), es = Math.max(0, Math.abs(side) - spec.width / 2);
        const d = Math.hypot(ea, es);
        if (!best || d < best.d) best = { id, d };
      }
      return best;
    },
    carObject(id) { return cars.get(id)?.mesh.root; },
    seatPosition(carId, playerId) {
      const c = cars.get(carId);
      if (!c) return null;
      const st = c.state;
      let idx = st.driver === playerId ? 0 : st.passengers.indexOf(playerId);
      if (idx < 0) return null;
      if (st.driver !== playerId) idx += 1;
      c.mesh.root.updateMatrixWorld();
      const scale = riderLocal(c, idx);
      c.mesh.bodyRoll.localToWorld(_v);
      return { x: _v.x, y: _v.y, z: _v.z, ry: c.ry, scale, steer: idx === 0 ? c.steerN : 0, lean: Math.max(-0.35, Math.min(0.35, -c.roll * 2.5)) };
    },
    solids(x, z, r, add, skip) {
      for (const [id, c] of cars) {
        if (id === skip || Math.abs(c.x - x) > r + 4 || Math.abs(c.z - z) > r + 4) continue;
        const s = carSpec(c.model);
        if (!s) continue;
        const cr = s.width / 2, span = Math.max(0, s.length / 2 - cr), n = s.length < 3 ? 2 : s.length < 6 ? 3 : 4, fx = Math.sin(c.ry), fz = Math.cos(c.ry);
        for (let i = 0; i < n; i++) { const o = -span + (2 * span * i) / (n - 1); add(c.x + fx * o, c.z + fz * o, cr); }
      }
    },
    takeImpact() { const v = impactAcc; impactAcc = 0; return v; },
    state(id) { return cars.get(id)?.state; },
    setLights(on) { lights = on; for (const c of cars.values()) c.mesh.setLights(on); },
    fx(carId, kind) {
      const c = cars.get(carId);
      if (!c) return;
      const spec = carSpec(c.model)!;
      const seat = c.mesh.seats[0];
      const side = seat && seat.x < 0 ? -1 : 1;
      const fx = Math.sin(c.ry), fz = Math.cos(c.ry), sx = fz * side * spec.width * 0.5, sz = -fx * side * spec.width * 0.5;
      if (kind === "smash") {
        for (let i = 0; i < 6; i++) puff(c.x + sx + (Math.random() - 0.5) * 0.8, c.z + sz + (Math.random() - 0.5) * 0.8, 0.18, 0.5, glassCol, 1.1 + Math.random() * 0.4);
        if (!playSample("glass_smash")) playBonk(5);
        return;
      }
      // jack: the driver's door flies open and swings back, the car rocks
      doorCar?.mesh.setDoor(doorIx, 0);
      doorCar = c; doorT = 0; doorIx = side > 0 ? 0 : 1;
      c.roll += side * 0.12;
      if (!playSample("car_door")) playBonk(3);
    },
    dispose() {
      dropSim();
      for (const id of [...cars.keys()]) removeCar(id);
      scene.remove(puffMesh);
      puffMesh.dispose();
    },
  };
  return api;
}
