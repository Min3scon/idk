// Cars the team can buy at the dealership with the SHARED wallet (fictional money only).
// Bought cars belong to the whole team for the rest of the run; anyone can drive any of them.

// price 0 = not for sale (emergency, military and heist vehicles you can only steal).

export type CarModel =
  | "putt" | "sedan" | "taxi" | "pickup" | "sports" | "limo" | "monster"
  | "hatchback" | "muscle" | "van" | "police" | "swat" | "ambulance" | "bus" | "truck" | "armoredVan" | "tank" | "lowrider" | "beachBuggy" | "rv";
export type CarClass = "civilian" | "emergency" | "military";

export interface CarSpec {
  model: CarModel;
  name: string;
  blurb: string;
  /** 0 = not for sale. */
  price: number;
  /** Top speed in m/s and acceleration (m/s²). Server caps driver movement at topSpeed * 1.25. */
  topSpeed: number;
  accel: number;
  /** Seats including the driver. */
  seats: number;
  /** Footprint for collisions (metres). */
  length: number;
  width: number;
  /** kg: heavier = lazier steering and harder hits. */
  mass: number;
  /** Tyre grip multiplier (1 = normal, lower = driftier). */
  grip: number;
  /** Hit points: impact energy (kJ) that wrecks it. */
  hp: number;
  class: CarClass;
  colors: string[];
}

const civ = "civilian" as const, emg = "emergency" as const, mil = "military" as const;
export const CARS: CarSpec[] = [
  { model: "putt", name: "Putt-Putt 50", blurb: "Technically a car. Legally a lawnmower.", price: 300, topSpeed: 11.5, accel: 5, seats: 1, length: 2.2, width: 1.3, mass: 400, grip: 1.1, hp: 120, class: civ, colors: ["#ff8fb8", "#7ef0c8", "#ffc83d"] },
  { model: "sedan", name: "Beige Sensible", blurb: "Your dad's car. Smells like mints.", price: 800, topSpeed: 21, accel: 8, seats: 4, length: 4.2, width: 1.9, mass: 1200, grip: 1, hp: 300, class: civ, colors: ["#d8c7a3", "#5ad1ff", "#9b6bff", "#ffffff"] },
  { model: "taxi", name: "Yellow Cab-ish", blurb: "Meter broken. Driver confident.", price: 1200, topSpeed: 23.5, accel: 9, seats: 4, length: 4.4, width: 1.9, mass: 1250, grip: 1, hp: 320, class: civ, colors: ["#ffc83d"] },
  { model: "pickup", name: "Truck McTruckface", blurb: "Has a bed. Not for sleeping.", price: 1800, topSpeed: 22, accel: 8, seats: 2, length: 4.8, width: 2.1, mass: 1900, grip: 0.95, hp: 450, class: civ, colors: ["#b3123c", "#2fa56a", "#1b0f2e"] },
  { model: "sports", name: "Zoomer GT", blurb: "Goes fast. Costs the rent.", price: 4000, topSpeed: 39, accel: 17, seats: 2, length: 4.3, width: 1.9, mass: 1100, grip: 1.15, hp: 260, class: civ, colors: ["#ff3b3b", "#ffc83d", "#5ad1ff"] },
  { model: "limo", name: "Stretch Excess", blurb: "Bigger than your house. Turns like one too.", price: 6000, topSpeed: 26, accel: 8, seats: 6, length: 7.5, width: 2.1, mass: 2600, grip: 0.9, hp: 500, class: civ, colors: ["#1b0f2e", "#ffffff"] },
  { model: "monster", name: "Big Wheel Energy", blurb: "Drives over regrets.", price: 9000, topSpeed: 28.5, accel: 11.5, seats: 2, length: 4.6, width: 2.8, mass: 3500, grip: 0.9, hp: 900, class: civ, colors: ["#7ef0c8", "#ff8fb8", "#ff6b00"] },
  { model: "hatchback", name: "Pocket Hatch", blurb: "Parks anywhere. Including on other cars.", price: 600, topSpeed: 19.5, accel: 8.5, seats: 4, length: 3.4, width: 1.75, mass: 900, grip: 1.05, hp: 220, class: civ, colors: ["#7ef0c8", "#ff8fb8", "#ffc83d", "#5ad1ff"] },
  { model: "muscle", name: "Stallion 455", blurb: "Eight cylinders, zero braincells.", price: 3200, topSpeed: 35, accel: 14.5, seats: 2, length: 4.7, width: 2.0, mass: 1600, grip: 0.85, hp: 380, class: civ, colors: ["#ff6b00", "#1b0f2e", "#2f6bff"] },
  { model: "van", name: "Vantastic", blurb: "No windows in the back. Lots of questions.", price: 1500, topSpeed: 19.5, accel: 6.5, seats: 6, length: 4.9, width: 2.1, mass: 2200, grip: 0.95, hp: 450, class: civ, colors: ["#ffffff", "#9b6bff", "#ffc83d"] },
  { model: "police", name: "Cruiser 5-0", blurb: "Not for sale. Very for chasing you.", price: 0, topSpeed: 34, accel: 13, seats: 4, length: 4.5, width: 1.95, mass: 1700, grip: 1.15, hp: 450, class: emg, colors: ["#1b0f2e"] },
  { model: "swat", name: "Riot Brick", blurb: "A bank vault that learned to drive.", price: 0, topSpeed: 26, accel: 9, seats: 6, length: 5.4, width: 2.3, mass: 4500, grip: 1, hp: 1400, class: emg, colors: ["#2b3240"] },
  { model: "ambulance", name: "Wee-Woo Wagon", blurb: "Comes with a free plaster.", price: 0, topSpeed: 27.5, accel: 9, seats: 4, length: 5.6, width: 2.2, mass: 3000, grip: 0.95, hp: 600, class: emg, colors: ["#ffffff"] },
  { model: "bus", name: "Big Yellow Snooze", blurb: "Seats everyone. Corners like a sofa.", price: 3500, topSpeed: 18, accel: 5, seats: 8, length: 9.5, width: 2.5, mass: 9000, grip: 0.9, hp: 2500, class: civ, colors: ["#ffc83d", "#5ad1ff"] },
  { model: "truck", name: "Box-o-Matic", blurb: "Mostly box. Some truck.", price: 2600, topSpeed: 19.5, accel: 6, seats: 2, length: 6.8, width: 2.4, mass: 6000, grip: 0.9, hp: 1200, class: civ, colors: ["#ff3b3b", "#2fa56a", "#ffffff"] },
  { model: "armoredVan", name: "Cash Cow", blurb: "Full of money. Fully not yours.", price: 0, topSpeed: 22, accel: 6.5, seats: 2, length: 5.6, width: 2.3, mass: 7000, grip: 0.95, hp: 3000, class: civ, colors: ["#8a96a8"] },
  { model: "tank", name: "Lil' Tank", blurb: "Six stars of bad decisions.", price: 0, topSpeed: 13.5, accel: 5.5, seats: 1, length: 6.5, width: 3.2, mass: 30000, grip: 1.6, hp: 20000, class: mil, colors: ["#6b7a3a"] },
  { model: "lowrider", name: "Bounce Royale", blurb: "Hydraulics tuned to 'yes'.", price: 2800, topSpeed: 24.5, accel: 9, seats: 4, length: 5.2, width: 2.0, mass: 1700, grip: 0.9, hp: 350, class: civ, colors: ["#9b6bff", "#ff4fa3", "#5ad1ff"] },
  { model: "beachBuggy", name: "Sandy Dune-it", blurb: "Sand in places you didn't know you had.", price: 1400, topSpeed: 28.5, accel: 13, seats: 2, length: 3.4, width: 1.9, mass: 700, grip: 0.95, hp: 200, class: civ, colors: ["#ffc83d", "#ff6b00", "#7ef0c8"] },
  // The crew's free RV (shared/rv.ts): never for sale, slow, heavy and floaty; 2 more can stand in the aisle.
  { model: "rv", name: "Lucky Rover", blurb: "Free. Yours. Smells like feet and destiny.", price: 0, topSpeed: 15, accel: 3.5, seats: 4, length: 8.4, width: 2.6, mass: 6000, grip: 0.8, hp: 2500, class: civ, colors: ["#ffd23f"] },
];

export const carSpec = (m: string): CarSpec | undefined => CARS.find((c) => c.model === m);
/** Max team-owned cars at once (keeps the network and the parking lot sane). */
export const MAX_CARS = 8;
/** Networked cars of every owner (crew + stolen world cars + police). */
export const CAR_CAP = 40;
/** Ambient traffic / parked models: everyday civilian cars that fit a lane. Promotion only accepts these. */
/** True if a circle (x, z, r) touches the footprint (oriented box) of a car at (cx, cz) facing ry. */
export function carHits(cx: number, cz: number, ry: number, length: number, width: number, x: number, z: number, r: number): boolean {
  const fx = Math.sin(ry), fz = Math.cos(ry), dx = x - cx, dz = z - cz;
  const a = Math.abs(dx * fx + dz * fz) - length / 2, s = Math.abs(dx * fz - dz * fx) - width / 2;
  return Math.hypot(Math.max(0, a), Math.max(0, s)) < r;
}
/** Cars slower than this nudge people; faster ones run them over. */
export const RUN_OVER_MIN = 4;
/** Damage to a person hit at `speed` m/s by a car of `mass` kg: a tap at 5 m/s, a knockdown past ~18 m/s. */
export function runOverDamage(speed: number, mass: number): number {
  return Math.max(5, Math.min(150, 0.3 * speed * speed * Math.sqrt(mass / 1200)));
}

export const AMBIENT_MODELS = CARS.filter((c) => c.class === "civilian" && c.price > 0 && c.length >= 3 && c.length <= 5.2 && c.width <= 2.1).map((c) => c.model);
/** Selling a car back to the dealership returns this share of its price. */
export const CAR_RESALE = 0.5;
/** How close (m) a player must be to a car to get in. */
export const CAR_ENTER_RANGE = 3.2;
/** Fastest anything moves (m/s): the server rejects faster moves. */
export const MAX_CAR_SPEED = Math.max(...CARS.map((c) => c.topSpeed)) * 1.25;
/** Share of a crash's energy (kJ / spec.hp of the bar) that becomes damage: a 13 m/s wall hit dents a sedan, it doesn't torch it (Q3 #17). */
export const CRASH_DAMAGE = 0.4;

/** Where someone stands after getting out: beside the car (side 0 = driver's left, 1 = right, 2+ = behind). */
export function carExitSpot(car: { x: number; z: number; ry: number }, spec: CarSpec, seat: number): { x: number; z: number } {
  const side = seat % 2 === 0 ? 1 : -1;
  const back = seat >= 2 ? -spec.length * 0.25 : 0;
  const off = spec.width / 2 + 0.7;
  // car faces +Z rotated by ry: right vector = (cos ry, -sin ry), forward = (sin ry, cos ry)
  return {
    x: car.x + Math.cos(car.ry) * off * side + Math.sin(car.ry) * back,
    z: car.z - Math.sin(car.ry) * off * side + Math.cos(car.ry) * back,
  };
}
