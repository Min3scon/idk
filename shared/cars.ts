// Cars the team can buy at the dealership with the SHARED wallet (fictional money only).
// Bought cars belong to the whole team for the rest of the run; anyone can drive any of them.

export type CarModel = "putt" | "sedan" | "taxi" | "pickup" | "sports" | "limo" | "monster";

export interface CarSpec {
  model: CarModel;
  name: string;
  blurb: string;
  price: number;
  /** Top speed in m/s and acceleration (m/s²). Server caps driver movement at topSpeed * 1.25. */
  topSpeed: number;
  accel: number;
  /** Seats including the driver. */
  seats: number;
  /** Footprint for collisions (metres). */
  length: number;
  width: number;
  colors: string[];
}

export const CARS: CarSpec[] = [
  { model: "putt", name: "Putt-Putt 50", blurb: "Technically a car. Legally a lawnmower.", price: 300, topSpeed: 9, accel: 4, seats: 1, length: 2.2, width: 1.3, colors: ["#ff8fb8", "#7ef0c8", "#ffc83d"] },
  { model: "sedan", name: "Beige Sensible", blurb: "Your dad's car. Smells like mints.", price: 800, topSpeed: 16, accel: 6, seats: 4, length: 4.2, width: 1.9, colors: ["#d8c7a3", "#5ad1ff", "#9b6bff", "#ffffff"] },
  { model: "taxi", name: "Yellow Cab-ish", blurb: "Meter broken. Driver confident.", price: 1200, topSpeed: 18, accel: 7, seats: 4, length: 4.4, width: 1.9, colors: ["#ffc83d"] },
  { model: "pickup", name: "Truck McTruckface", blurb: "Has a bed. Not for sleeping.", price: 1800, topSpeed: 17, accel: 6, seats: 2, length: 4.8, width: 2.1, colors: ["#b3123c", "#2fa56a", "#1b0f2e"] },
  { model: "sports", name: "Zoomer GT", blurb: "Goes fast. Costs the rent.", price: 4000, topSpeed: 30, accel: 13, seats: 2, length: 4.3, width: 1.9, colors: ["#ff3b3b", "#ffc83d", "#5ad1ff"] },
  { model: "limo", name: "Stretch Excess", blurb: "Bigger than your house. Turns like one too.", price: 6000, topSpeed: 20, accel: 6, seats: 6, length: 7.5, width: 2.1, colors: ["#1b0f2e", "#ffffff"] },
  { model: "monster", name: "Big Wheel Energy", blurb: "Drives over regrets.", price: 9000, topSpeed: 22, accel: 9, seats: 2, length: 4.6, width: 2.8, colors: ["#7ef0c8", "#ff8fb8", "#ff6b00"] },
];

export const carSpec = (m: string): CarSpec | undefined => CARS.find((c) => c.model === m);
/** Max team-owned cars at once (keeps the network and the parking lot sane). */
export const MAX_CARS = 8;
/** Selling a car back to the dealership returns this share of its price. */
export const CAR_RESALE = 0.5;
/** How close (m) a player must be to a car to get in. */
export const CAR_ENTER_RANGE = 3.2;
/** Fastest anything moves (m/s): the server rejects faster moves. */
export const MAX_CAR_SPEED = Math.max(...CARS.map((c) => c.topSpeed)) * 1.25;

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
