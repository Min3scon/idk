import { test } from "node:test";
import assert from "node:assert/strict";
import { project, unproject } from "./mapview";

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} vs ${b}`));

test("north-up map: north (-Z) is up, east (+X) is right, scale in px per metre", () => {
  const v = { cx: 100, cz: 50, scale: 2, yaw: 0 };
  near(project(v, 100, 40), [0, -20]);
  near(project(v, 105, 50), [10, 0]);
});

test("minimap turns with the camera: whatever the camera looks at is up", () => {
  // camera yaw -PI/2 looks east (+X): east is up, south (+Z) is right
  const v = { cx: 0, cz: 0, scale: 1, yaw: -Math.PI / 2 };
  near(project(v, 10, 0), [0, -10]);
  near(project(v, 0, 10), [10, 0]);
});

test("a click on the map lands on the world point drawn there", () => {
  const v = { cx: -300, cz: 420, scale: 0.37, yaw: 2.1 };
  const [sx, sy] = project(v, -123.4, 567.8);
  near(unproject(v, sx, sy), [-123.4, 567.8]);
});
