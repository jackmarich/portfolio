'use client';

import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Suspense, useRef, useState } from 'react';
import RubiksCube, { CubeStatus, RubiksCubeHandle } from './RubiksCube';

export default function Scene() {
  const cube = useRef<RubiksCubeHandle>(null);
  const [status, setStatus] = useState<CubeStatus>({
    busy: false,
    solved: true,
    scrambled: false,
    moves: 0,
    solving: null,
    solveLength: 0,
  });
  const [touched, setTouched] = useState(false);

  const STAGE_TEXT = {
    Cross: 'CFOP · Cross',
    F2L: 'CFOP · First two layers',
    OLL: 'CFOP · Orient last layer',
    PLL: 'CFOP · Permute last layer',
    Centers: 'Straightening the picture',
  } as const;

  let message = 'Drag a sticker to twist. Drag around it to spin.';
  if (status.solving) message = STAGE_TEXT[status.solving];
  else if (status.scrambled) message = status.moves ? `${status.moves} ${status.moves === 1 ? 'move' : 'moves'}` : 'Your turn. Keys work too: U D L R F B';
  else if (status.solved && status.moves) message = `Solved in ${status.moves} moves`;
  else if (status.solved && status.solveLength) message = `Solved with CFOP in ${status.solveLength} moves`;

  return (
    <div className="flex h-full w-full flex-col items-center">
      <div
        className="relative w-full flex-1 min-h-[180px] touch-none"
        onPointerDown={() => setTouched(true)}
        aria-label="Interactive Rubik's cube"
        role="img"
      >
        <Canvas
          flat
          camera={{ position: [5.2, 4.2, 6.2], fov: 35 }}
          dpr={[1, 2]}
          gl={{ alpha: true, antialias: true }}
        >
          {/* Soft, even light: no environment reflections, so no glare */}
          <hemisphereLight args={['#ffffff', '#b8b8b8', 1.6]} />
          <directionalLight position={[4, 8, 6]} intensity={1.2} />
          <directionalLight position={[8, 1, 0]} intensity={0.6} />
          <directionalLight position={[-6, 2, -4]} intensity={0.5} />
          <Suspense fallback={null}>
            <RubiksCube ref={cube} onStatus={setStatus} />
          </Suspense>
          <OrbitControls
            makeDefault
            enablePan={false}
            enableZoom={false}
            enableDamping
            dampingFactor={0.08}
            autoRotate={!touched && !status.busy}
            autoRotateSpeed={1.2}
          />
        </Canvas>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => cube.current?.shuffle()}
          disabled={status.busy}
          className="rounded-full bg-[var(--ink)] px-5 py-2 text-sm font-medium text-[var(--bg)] transition-opacity hover:opacity-85 disabled:opacity-40"
        >
          Shuffle
        </button>
        <button
          type="button"
          onClick={() => cube.current?.solve()}
          disabled={status.busy || status.solved}
          className="rounded-full border border-[var(--line)] px-5 py-2 text-sm font-medium transition-opacity hover:opacity-85 disabled:opacity-40"
        >
          Solve
        </button>
      </div>
      <p className="mt-2 h-5 text-xs text-[var(--muted)] md:mt-3 md:text-sm" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
