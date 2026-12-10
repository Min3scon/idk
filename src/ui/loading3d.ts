// 3D loading screen (ticket R1): the Lucky Rover rolling down a looping desert road at sunset, wheels turning,
// dust puffs, the progress painted on a road sign, goofy tips rotating underneath. Its own small renderer, all
// procedural apart from rv/rv (loaded first, ~190 KB); disposed when the game is ready.
import {
  BoxGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, Fog, HemisphereLight, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, SphereGeometry, SRGBColorSpace, WebGLRenderer, type Object3D,
} from "three";
import { load } from "../assets/models";
import { toon } from "../world/materials";
import { SOFT_RATIO, softwareGpu } from "../game/software";
import "./loading3d.css";

const TIPS = [
  "Big Sal collects at six every morning. Keep some money in the bank.",
  "The Rover won't let you in while it's moving. Ask the driver nicely.",
  "Two of your crew can stand in the Rover's aisle while it drives. Hold on.",
  "Cops forget your face faster than your outfit. Change your hat.",
  "Every building has a door. Every door has a story. Most stories end in a chase.",
  "Press E at the Rover's side door to walk inside. The brew station is in there.",
  "Money on you is lost when you're wasted. Money in the bank isn't.",
  "The casino always wins. Except when you do. Then it sulks.",
];

export interface Loading3D {
  progress(f: number, label?: string): void;
  close(): Promise<void>;
}

export function openLoading3D(low: boolean): Loading3D {
  const el = document.createElement("div");
  el.className = "hm-load";
  el.innerHTML = `<canvas></canvas><div class="hm-load-tip"><b>Tip</b><span></span></div>`;
  document.body.append(el);
  const canvas = el.querySelector("canvas")!, tip = el.querySelector<HTMLElement>(".hm-load-tip span")!;
  let tipI = Math.floor(Math.random() * TIPS.length);
  tip.textContent = TIPS[tipI];
  const tipTimer = setInterval(() => { tipI = (tipI + 1) % TIPS.length; tip.textContent = TIPS[tipI]; }, 4500);

  const renderer = new WebGLRenderer({ canvas, antialias: !low, powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(softwareGpu() ? SOFT_RATIO : Math.min(devicePixelRatio, low ? 1 : 1.5));
  const scene = new Scene();
  const dusk = new Color(0xf08a5d);
  scene.background = dusk;
  scene.fog = new Fog(dusk, 30, 110);
  const camera = new PerspectiveCamera(38, 1, 0.5, 200);
  camera.position.set(7.2, 2.5, 8.6);
  camera.lookAt(-0.6, 1.7, 0.4);
  scene.add(new HemisphereLight(0xffd2a1, 0x6b3b5a, 1.6));
  const sunLight = new DirectionalLight(0xffb070, 2.2);
  sunLight.position.set(-20, 12, -30);
  scene.add(sunLight);

  const sun = new Mesh(new CircleGeometry(9, 32), new MeshBasicMaterial({ color: 0xffd36b, fog: false }));
  sun.position.set(-30, 7, -90);
  sun.lookAt(camera.position);
  scene.add(sun);
  const ground = new Mesh(new PlaneGeometry(400, 400), toon(0xd9915e));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const road = new Mesh(new PlaneGeometry(400, 7), toon(0x3b2b4d));
  road.rotation.x = -Math.PI / 2;
  road.rotation.z = Math.PI / 2;
  road.position.y = 0.02;
  scene.add(road);

  // Scrolling things (dashes, fence posts, cacti) are instanced and wrap round every SPAN metres.
  const SPAN = 120, m = new Matrix4();
  const scroller = (geo: BoxGeometry, color: number, n: number, place: (i: number) => [number, number, number, number]) => {
    const mesh = new InstancedMesh(geo, toon(color), n);
    scene.add(mesh);
    return (off: number) => {
      for (let i = 0; i < n; i++) {
        const [x, y, z, s] = place(i);
        const zz = ((z - off) % SPAN + SPAN) % SPAN - SPAN / 2;
        mesh.setMatrixAt(i, m.makeScale(s, s, s).setPosition(x, y, zz));
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
  };
  const dashes = scroller(new BoxGeometry(0.25, 0.04, 2.2), 0xfff1d6, 24, (i) => [0, 0.04, i * 5, 1]);
  const posts = scroller(new BoxGeometry(0.25, 1.4, 0.25), 0x7a4a3a, 20, (i) => [-6, 0.7, i * 6, 1]);
  const cacti = scroller(new BoxGeometry(0.8, 3.2, 0.8), 0x2fa56a, 9, (i) => [(i % 2 ? 1 : -1) * (12 + (i * 7) % 14), 1.6, i * 13.3, 0.6 + (i % 3) * 0.3]);

  // The sign: progress painted on a board beside the road.
  const sc = document.createElement("canvas");
  sc.width = 512;
  sc.height = 256;
  const sg = sc.getContext("2d")!;
  const signTex = new CanvasTexture(sc);
  signTex.colorSpace = SRGBColorSpace;
  const sign = new Mesh(new BoxGeometry(4.4, 2.2, 0.15), [toon(0x1f6b3a), toon(0x1f6b3a), toon(0x1f6b3a), toon(0x1f6b3a), new MeshBasicMaterial({ map: signTex }), toon(0x1f6b3a)]);
  sign.position.set(-6.5, 3.4, -5);
  sign.lookAt(camera.position.x, 3.4, camera.position.z);
  const pole = new Mesh(new BoxGeometry(0.18, 3, 0.18), toon(0x8a96a8));
  pole.position.set(-6.5, 1.1, -5);
  scene.add(sign, pole);
  let shown = -1, target = 0, label = "Loading the Rover";
  function paint(f: number) {
    sg.fillStyle = "#1f6b3a";
    sg.fillRect(0, 0, 512, 256);
    sg.strokeStyle = "#fff1d6";
    sg.lineWidth = 8;
    sg.strokeRect(12, 12, 488, 232);
    sg.fillStyle = "#fff1d6";
    sg.font = "52px 'Bowlby One', Impact, sans-serif";
    sg.fillText("FORTUNE BAY", 40, 92);
    sg.font = "800 26px Nunito, sans-serif";
    sg.fillText(label, 42, 138);
    sg.fillRect(40, 166, 432, 44);
    sg.fillStyle = "#f2b632";
    sg.fillRect(46, 172, 420 * f, 32);
    signTex.needsUpdate = true;
  }

  // The Rover (and its dust) arrives when its GLB does.
  let rv: Object3D | null = null;
  const wheels: Object3D[] = [];
  void load("rv/rv").then((src) => {
    rv = src.clone(true);
    rv.traverse((o) => { if (o.name.startsWith("wheel_")) { o.rotation.order = "YXZ"; wheels.push(o); } });
    scene.add(rv);
  });
  const PUFFS = 14, puffs = new InstancedMesh(new SphereGeometry(0.5, 6, 4), toon(0xe8c49a, { opacity: 0.7 }), PUFFS);
  scene.add(puffs);
  const pAge = new Float32Array(PUFFS).fill(9), pX = new Float32Array(PUFFS), pZ = new Float32Array(PUFFS);
  let pNext = 0, puffT = 0;

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener("resize", resize);

  let raf = 0, last = performance.now(), dist = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    const v = 11; // m/s down the road
    dist += v * dt;
    dashes(dist);
    posts(dist);
    cacti(dist * 0.9);
    if (rv) {
      rv.position.y = Math.abs(Math.sin(t * 7)) * 0.05;
      rv.rotation.z = Math.sin(t * 2.3) * 0.012;
      for (const w of wheels) w.rotation.x += (v / 0.45) * dt;
      puffT -= dt;
      if (puffT <= 0) {
        puffT = 0.12;
        pAge[pNext] = 0;
        pX[pNext] = (pNext % 2 ? 1 : -1) * 1.1;
        pZ[pNext] = -2.9;
        pNext = (pNext + 1) % PUFFS;
      }
    }
    for (let i = 0; i < PUFFS; i++) {
      pAge[i] += dt;
      const a = pAge[i], s = a > 1.2 ? 0 : 0.4 + a * 1.4;
      puffs.setMatrixAt(i, m.makeScale(s, s * 0.8, s).setPosition(pX[i] * (1 + a), 0.3 + a * 0.6, pZ[i] - a * v * 0.8));
    }
    puffs.instanceMatrix.needsUpdate = true;
    const f = shown < 0 ? target : shown + (target - shown) * Math.min(1, dt * 5);
    if (Math.abs(f - shown) > 0.002) paint((shown = f));
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    progress(f, l) {
      target = Math.max(target, Math.min(1, f));
      if (l && l !== label) { label = l; shown = -1; }
    },
    close() {
      el.classList.add("hm-load-out");
      return new Promise((res) => setTimeout(() => {
        cancelAnimationFrame(raf);
        clearInterval(tipTimer);
        removeEventListener("resize", resize);
        renderer.dispose();
        el.remove();
        res();
      }, 500));
    },
  };
}
