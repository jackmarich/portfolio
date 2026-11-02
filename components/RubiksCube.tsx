'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Cubie } from './Cubie';
import * as CFOP from '@/lib/cfop';

export type Axis = 'x' | 'y' | 'z';
export interface Move {
  axis: Axis;
  slice: -1 | 0 | 1;
  dir: 1 | -1; // right-hand rotation about the +axis
}

export type Stage = CFOP.Stage['name'];

export interface CubeStatus {
  busy: boolean;
  solved: boolean;
  scrambled: boolean; // shuffled and not yet solved
  moves: number; // your moves since the last shuffle
  solving: Stage | null; // stage being played, while Solve runs
  solveLength: number; // CFOP moves in the last solve (centers fix not counted)
}

export interface RubiksCubeHandle {
  shuffle: () => void;
  solve: () => void;
}

const AXES: Axis[] = ['x', 'y', 'z'];
const UNIT: Record<Axis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

// Standard notation, with front = +z (green), up = +y (white), right = +x (red).
// Clockwise as seen from a face is a negative turn about that face's outward axis.
const NOTATION: Record<string, Move> = {
  R: { axis: 'x', slice: 1, dir: -1 },
  L: { axis: 'x', slice: -1, dir: 1 },
  U: { axis: 'y', slice: 1, dir: -1 },
  D: { axis: 'y', slice: -1, dir: 1 },
  F: { axis: 'z', slice: 1, dir: -1 },
  B: { axis: 'z', slice: -1, dir: 1 },
};

const TURN_MS = 320;
const SHUFFLE_TURN_MS = 200;
const SOLVE_TURN_MS = 380;
const CENTERS_TURN_MS = 110; // the picture-straightening flourish at the end
const STAGE_PAUSE_MS = 600;
const DRAG_THRESHOLD_PX = 12;

const VEC: Record<Axis, number> = { x: 0, y: 1, z: 2 };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const invert = (m: Move): Move => ({ ...m, dir: (m.dir * -1) as 1 | -1 });

// Snap to the nearest of the 24 cube orientations so float error never builds up.
const snapQuaternion = (q: THREE.Quaternion) => {
  const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const e = m.elements;
  for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] = Math.round(e[i]);
  q.setFromRotationMatrix(m);
};

const toAxisVector = (v: THREE.Vector3) => {
  const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return new THREE.Vector3(Math.sign(v.x), 0, 0);
  if (ay >= az) return new THREE.Vector3(0, Math.sign(v.y), 0);
  return new THREE.Vector3(0, 0, Math.sign(v.z));
};
const axisOf = (v: THREE.Vector3): Axis =>
  Math.abs(v.x) > 0.5 ? 'x' : Math.abs(v.y) > 0.5 ? 'y' : 'z';

const INITIAL_POSITIONS: [number, number, number][] = [];
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) INITIAL_POSITIONS.push([x, y, z]);

interface Props {
  onStatus: (s: CubeStatus) => void;
}

const RubiksCube = forwardRef<RubiksCubeHandle, Props>(function RubiksCube({ onStatus }, ref) {
  const rootRef = useRef<THREE.Group>(null);
  const pivotRef = useRef<THREE.Group>(null);
  const cubieRefs = useRef<(THREE.Group | null)[]>([]);

  // A queue entry is a turn, or a pause (no move) between solve stages.
  type Step = { move?: Move; ms: number; stage?: Stage | null };
  const queue = useRef<Step[]>([]);
  const active = useRef<{ move: Move; ms: number; start: number; cubies: THREE.Group[] } | null>(null);
  const pauseUntil = useRef(0);
  const status = useRef<CubeStatus>({
    busy: false,
    solved: true,
    scrambled: false,
    moves: 0,
    solving: null,
    solveLength: 0,
  });
  const countingMoves = useRef(false);

  const { camera, gl, controls } = useThree();

  const report = (patch: Partial<CubeStatus>) => {
    status.current = { ...status.current, ...patch };
    onStatus(status.current);
  };

  // Solved means every piece is back in place, faces upright, so the picture lines up too.
  const isSolved = () => {
    const cubies = cubieRefs.current;
    const q0 = cubies[0]!.quaternion;
    return cubies.every((c, i) => {
      if (!c || Math.abs(c.quaternion.dot(q0)) < 0.999) return false;
      const expected = new THREE.Vector3(...INITIAL_POSITIONS[i]).applyQuaternion(q0);
      return c.position.distanceTo(expected) < 0.01;
    });
  };

  const enqueue = (step: Step) => {
    queue.current.push(step);
    if (!status.current.busy) report({ busy: true });
  };

  // ---------- Reading the 3D cube into the solver's model ----------
  // The frame is wherever the centers point now (slice turns can move them).
  const centerIndex = (v: [number, number, number]) =>
    INITIAL_POSITIONS.findIndex((p) => p[0] === v[0] && p[1] === v[1] && p[2] === v[2]);
  const frame = () => {
    const c = cubieRefs.current;
    const axis = (v: [number, number, number]) => c[centerIndex(v)]!.position.clone().round();
    return { R: axis([1, 0, 0]), U: axis([0, 1, 0]), F: axis([0, 0, 1]) };
  };

  const readState = (): CFOP.CubeState => {
    const { R, U, F } = frame();
    const toFrame = (v: THREE.Vector3): CFOP.Vec => [
      Math.round(v.dot(R)),
      Math.round(v.dot(U)),
      Math.round(v.dot(F)),
    ];
    const state = CFOP.solvedState();
    const frameQuat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, U, F));
    cubieRefs.current.forEach((c, i) => {
      if (!c) return;
      const home = INITIAL_POSITIONS[i];
      for (const f of CFOP.FACES) {
        const n0 = CFOP.FACE_DIR[f];
        if (home[0] * n0[0] + home[1] * n0[1] + home[2] * n0[2] !== 1) continue;
        const n = new THREE.Vector3(...n0).applyQuaternion(c.quaternion);
        state.where[CFOP.stickerIndex(home, n0)] = CFOP.stickerIndex(toFrame(c.position), toFrame(n));
        // A center's own spin: compare it with the frame, around its face normal.
        if (home.filter((v) => v !== 0).length === 1) {
          const rel = frameQuat.clone().invert().multiply(c.quaternion);
          const axisN = new THREE.Vector3(...n0);
          const t = new THREE.Vector3(n0[1], n0[2], n0[0]); // any perpendicular
          const rt = t.clone().applyQuaternion(rel);
          const angle = Math.atan2(new THREE.Vector3().crossVectors(t, rt).dot(axisN), t.dot(rt));
          const ccw = Math.round(angle / (Math.PI / 2));
          state.twist[f] = (((-ccw) % 4) + 4) % 4;
        }
      }
    });
    return state;
  };

  // Solver turns are named by face; map them onto whichever layer that face is now.
  const toMoves = (turns: CFOP.Turn[]): Move[] => {
    const { R, U, F } = frame();
    return turns.flatMap((t) => {
      const d = CFOP.FACE_DIR[t.face];
      const v = R.clone().multiplyScalar(d[0]).add(U.clone().multiplyScalar(d[1])).add(F.clone().multiplyScalar(d[2]));
      const axis = axisOf(v);
      const sign = Math.sign(v.getComponent(VEC[axis]));
      const quarter: Move = { axis, slice: sign as 1 | -1, dir: (-sign) as 1 | -1 };
      if (t.amount === 1) return [quarter];
      if (t.amount === 3) return [invert(quarter)];
      return [quarter, quarter];
    });
  };

  const userTurn = (move: Move) => {
    if (status.current.solving) return; // let the solve finish
    if (queue.current.length > 1) return; // don't let a backlog build up
    enqueue({ move, ms: TURN_MS });
    if (countingMoves.current) report({ moves: status.current.moves + 1 });
  };

  const beginMove = (move: Move, ms: number, now: number) => {
    const pivot = pivotRef.current!;
    pivot.quaternion.identity();
    pivot.updateMatrixWorld();
    const cubies = cubieRefs.current.filter(
      (c): c is THREE.Group => !!c && Math.round(c.position[move.axis]) === move.slice
    );
    cubies.forEach((c) => pivot.attach(c));
    active.current = { move, ms, start: now, cubies };
  };

  const endMove = () => {
    const pivot = pivotRef.current!;
    const root = rootRef.current!;
    pivot.updateMatrixWorld();
    active.current!.cubies.forEach((c) => {
      root.attach(c);
      c.position.set(Math.round(c.position.x), Math.round(c.position.y), Math.round(c.position.z));
      snapQuaternion(c.quaternion);
    });
    pivot.quaternion.identity();
    active.current = null;
  };

  useFrame(({ clock }) => {
    const now = clock.elapsedTime * 1000;
    const pivot = pivotRef.current;
    if (!pivot) return;

    if (!active.current && now < pauseUntil.current) return;
    if (!active.current && queue.current.length) {
      const next = queue.current.shift()!;
      if (next.stage !== undefined && next.stage !== status.current.solving) report({ solving: next.stage });
      if (next.move) beginMove(next.move, next.ms, now);
      else pauseUntil.current = now + next.ms;
    }
    const a = active.current;
    if (!a) return;

    const t = Math.min(1, (now - a.start) / a.ms);
    pivot.quaternion.setFromAxisAngle(UNIT[a.move.axis], a.move.dir * (Math.PI / 2) * easeInOut(t));

    if (t >= 1) {
      endMove();
      if (!queue.current.length) {
        const solved = isSolved();
        if (solved) countingMoves.current = false;
        report({ busy: false, solved, solving: null, scrambled: status.current.scrambled && !solved });
      }
    }
  });

  useImperativeHandle(ref, () => ({
    shuffle() {
      if (status.current.busy) return;
      toMoves(CFOP.scramble(20)).forEach((move) => enqueue({ move, ms: SHUFFLE_TURN_MS }));
      countingMoves.current = true;
      report({ scrambled: true, solved: false, moves: 0, solveLength: 0 });
    },
    solve() {
      if (status.current.busy || status.current.solved) return;
      const stages = CFOP.solve(readState());
      countingMoves.current = false;
      stages.forEach((st, i) => {
        if (i > 0) enqueue({ ms: STAGE_PAUSE_MS, stage: st.name });
        const ms = st.name === 'Centers' ? CENTERS_TURN_MS : SOLVE_TURN_MS;
        toMoves(st.turns).forEach((move) => enqueue({ move, ms, stage: st.name }));
      });
      report({
        scrambled: false,
        moves: 0,
        solving: stages[0]?.name ?? null,
        solveLength: stages.filter((st) => st.name !== 'Centers').reduce((n, st) => n + st.turns.length, 0),
      });
    },
  }));

  // Keyboard: U D L R F B, Shift for counter-clockwise.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const base = NOTATION[e.key.toUpperCase()];
      if (!base) return;
      e.preventDefault();
      userTurn(e.shiftKey ? invert(base) : base);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // userTurn only touches refs, so binding once is safe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Drag a sticker to twist its layer; drag anywhere else to spin the view ----------
  const drag = useRef<{
    x: number;
    y: number;
    normal: THREE.Vector3; // clicked face's normal, in cube space
    cubie: THREE.Group;
    done: boolean;
  } | null>(null);

  const setOrbit = (on: boolean) => {
    if (controls) (controls as unknown as { enabled: boolean }).enabled = on;
  };

  const findCubie = (obj: THREE.Object3D | null) => {
    while (obj) {
      if (cubieRefs.current.includes(obj as THREE.Group)) return obj as THREE.Group;
      obj = obj.parent;
    }
    return null;
  };

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || !e.face || !rootRef.current) return;
    const cubie = findCubie(e.object);
    if (!cubie) return;
    e.stopPropagation();
    // R3F handles the pointer before OrbitControls, so the camera stays put while twisting.
    setOrbit(false);

    const worldNormal = e.face.normal.clone().transformDirection(e.object.matrixWorld);
    const toCube = rootRef.current.getWorldQuaternion(new THREE.Quaternion()).invert();
    const normal = toAxisVector(worldNormal.applyQuaternion(toCube));
    drag.current = { x: e.clientX, y: e.clientY, normal, cubie, done: false };
  };

  useEffect(() => {
    const el = gl.domElement;

    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      const root = rootRef.current;
      if (!d || d.done || !root) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;

      // Find the in-face direction that best matches the drag on screen.
      const rect = el.getBoundingClientRect();
      const toScreen = (local: THREE.Vector3) => {
        const p = root.localToWorld(local.clone()).project(camera);
        return new THREE.Vector2((p.x * rect.width) / 2, (-p.y * rect.height) / 2);
      };
      const origin = d.cubie.position.clone().addScaledVector(d.normal, 0.5);
      const dragDir = new THREE.Vector2(dx, dy).normalize();

      let best: THREE.Vector3 | null = null;
      let bestDot = 0;
      for (const a of AXES) {
        const u = UNIT[a];
        if (Math.abs(u.dot(d.normal)) > 0.5) continue;
        const s = toScreen(origin.clone().add(u)).sub(toScreen(origin)).normalize();
        const dot = s.dot(dragDir);
        if (Math.abs(dot) > Math.abs(bestDot)) {
          bestDot = dot;
          best = u;
        }
      }
      if (!best) return;

      // A point on a face with normal n moves along m when its layer turns about n × m.
      const moveDir = best.clone().multiplyScalar(Math.sign(bestDot));
      const rotAxis = new THREE.Vector3().crossVectors(d.normal, moveDir);
      const axis = axisOf(rotAxis);
      userTurn({
        axis,
        slice: Math.round(d.cubie.position[axis]) as -1 | 0 | 1,
        dir: Math.sign(rotAxis[axis]) as 1 | -1,
      });
      d.done = true;
    };

    const onUp = () => {
      if (!drag.current) return;
      drag.current = null;
      setOrbit(true);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, camera, controls]);

  return (
    <group ref={rootRef} onPointerDown={onPointerDown}>
      <group ref={pivotRef} />
      {INITIAL_POSITIONS.map((pos, i) => (
        <Cubie
          key={i}
          ref={(el) => {
            cubieRefs.current[i] = el;
          }}
          position={pos}
          initialPosition={pos}
        />
      ))}
    </group>
  );
});

export default RubiksCube;
