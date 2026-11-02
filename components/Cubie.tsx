'use client';

import { useTexture, RoundedBox } from '@react-three/drei';
import { Group } from 'three';
import { forwardRef, useMemo } from 'react';
import * as THREE from 'three';

// Texture names
const textureFiles = [
  'row-1-column-1.png', 'row-1-column-2.png', 'row-1-column-3.png',
  'row-2-column-1.png', 'row-2-column-2.png', 'row-2-column-3.png',
  'row-3-column-1.png', 'row-3-column-2.png', 'row-3-column-3.png',
];

interface CubieProps {
  position: [number, number, number]; // Logical position -1, 0, 1
  initialPosition: [number, number, number]; // To determine textures
}

// One rounded-square sticker shape for every face
const STICKER = 0.86;
const stickerGeometry = (() => {
  const h = STICKER / 2;
  const r = 0.1;
  const shape = new THREE.Shape();
  shape.moveTo(-h + r, -h);
  shape.lineTo(h - r, -h);
  shape.quadraticCurveTo(h, -h, h, -h + r);
  shape.lineTo(h, h - r);
  shape.quadraticCurveTo(h, h, h - r, h);
  shape.lineTo(-h + r, h);
  shape.quadraticCurveTo(-h, h, -h, h - r);
  shape.lineTo(-h, -h + r);
  shape.quadraticCurveTo(-h, -h, -h + r, -h);
  const geo = new THREE.ShapeGeometry(shape, 6);
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / STICKER + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / STICKER + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
})();

// Standard Colors
const COLORS = {
  right: '#b90000', // Red
  left: '#ff5900',  // Orange
  up: '#ffffff',    // White
  down: '#ffd500',  // Yellow
  front: '#009b48', // Green
  back: '#0045ad',  // Blue
  internal: '#2a2a2a' // Black/Dark Grey - slightly lighter for definition
};

export const Cubie = forwardRef<Group, CubieProps>(({ position, initialPosition }, ref) => {
  const [x, y, z] = initialPosition;
  
  // Load all textures
  const textures = useTexture(textureFiles.map(f => `/face/${f}`));

  // Helper to get texture index (0-8) from row (1-3) and col (1-3)
  const getTex = (row: number, col: number) => textures[(row - 1) * 3 + (col - 1)];

  // Determine if face is visible and which texture to use
  const faces = useMemo(() => {
    const list = [];
    const gap = 0.5; // Distance from center to face (exact 0.5)

    // Right (x+)
    if (x === 1) {
      const col = z === 1 ? 1 : z === 0 ? 2 : 3;
      const row = y === 1 ? 1 : y === 0 ? 2 : 3;
      list.push({ dir: 'right', color: COLORS.right, texture: getTex(row, col), pos: [gap, 0, 0], rot: [0, Math.PI / 2, 0] });
    } else {
        // Render internal faces for structure? Usually not needed if cubes touch.
        // But if we rotate layers, we see internals.
        list.push({ dir: 'right', color: COLORS.internal, texture: null, pos: [gap, 0, 0], rot: [0, Math.PI / 2, 0] });
    }

    // Left (x-)
    if (x === -1) {
      const col = z === -1 ? 1 : z === 0 ? 2 : 3;
      const row = y === 1 ? 1 : y === 0 ? 2 : 3;
      list.push({ dir: 'left', color: COLORS.left, texture: getTex(row, col), pos: [-gap, 0, 0], rot: [0, -Math.PI / 2, 0] });
    } else {
        list.push({ dir: 'left', color: COLORS.internal, texture: null, pos: [-gap, 0, 0], rot: [0, -Math.PI / 2, 0] });
    }

    // Up (y+)
    if (y === 1) {
      const col = x === -1 ? 1 : x === 0 ? 2 : 3;
      const row = z === -1 ? 1 : z === 0 ? 2 : 3;
      list.push({ dir: 'up', color: COLORS.up, texture: getTex(row, col), pos: [0, gap, 0], rot: [-Math.PI / 2, 0, 0] });
    } else {
        list.push({ dir: 'up', color: COLORS.internal, texture: null, pos: [0, gap, 0], rot: [-Math.PI / 2, 0, 0] });
    }

    // Down (y-)
    if (y === -1) {
      const col = x === -1 ? 1 : x === 0 ? 2 : 3;
      const row = z === 1 ? 1 : z === 0 ? 2 : 3;
      list.push({ dir: 'down', color: COLORS.down, texture: getTex(row, col), pos: [0, -gap, 0], rot: [Math.PI / 2, 0, 0] });
    } else {
        list.push({ dir: 'down', color: COLORS.internal, texture: null, pos: [0, -gap, 0], rot: [Math.PI / 2, 0, 0] });
    }

    // Front (z+)
    if (z === 1) {
      const col = x === -1 ? 1 : x === 0 ? 2 : 3;
      const row = y === 1 ? 1 : y === 0 ? 2 : 3;
      list.push({ dir: 'front', color: COLORS.front, texture: getTex(row, col), pos: [0, 0, gap], rot: [0, 0, 0] });
    } else {
        list.push({ dir: 'front', color: COLORS.internal, texture: null, pos: [0, 0, gap], rot: [0, 0, 0] });
    }

    // Back (z-)
    if (z === -1) {
      const col = x === 1 ? 1 : x === 0 ? 2 : 3;
      const row = y === 1 ? 1 : y === 0 ? 2 : 3;
      list.push({ dir: 'back', color: COLORS.back, texture: getTex(row, col), pos: [0, 0, -gap], rot: [0, Math.PI, 0] });
    } else {
        list.push({ dir: 'back', color: COLORS.internal, texture: null, pos: [0, 0, -gap], rot: [0, Math.PI, 0] });
    }

    return list;
  }, [x, y, z, textures, getTex]);

  return (
    <group ref={ref} position={position}>
      {/* Plastic body: matte, so it reads as a shape instead of a mirror */}
      <RoundedBox args={[0.98, 0.98, 0.98]} radius={0.08} smoothness={4}>
        <meshStandardMaterial color={COLORS.internal} roughness={0.75} metalness={0} />
      </RoundedBox>

      {faces.map((face, i) => (
        <group key={i} position={face.pos as [number, number, number]} rotation={face.rot as [number, number, number]}>
          {face.color !== COLORS.internal && (
            <mesh position={[0, 0, 0.01]} geometry={stickerGeometry}>
              <meshStandardMaterial
                color={face.color}
                roughness={0.55}
                metalness={0}
                polygonOffset
                polygonOffsetFactor={-1}
              />
            </mesh>
          )}

          {/* Face artwork printed on the sticker */}
          {face.texture && (
            <mesh position={[0, 0, 0.012]} geometry={stickerGeometry}>
              <meshStandardMaterial
                map={face.texture}
                transparent
                depthWrite={false}
                roughness={0.9}
                metalness={0}
                polygonOffset
                polygonOffsetFactor={-2}
              />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
});

Cubie.displayName = 'Cubie';

