import { BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, SphereGeometry, type Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const GUARD = 0.16;
const TIP = 1.12;

/** A jian pointing along +Z, flat in the XZ plane, gripped at the origin. */
function buildGeometry(): BufferGeometry {
  const painted = (g: BufferGeometry, hex: string, z = 0): BufferGeometry => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    flat.translate(0, 0, z);
    const c = new Color(hex);
    flat.setAttribute('color', new Float32BufferAttribute(Array.from({ length: flat.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
    return flat;
  };
  // Diamond cross-section that narrows gently, then closes in a point.
  const sections = [[GUARD, 0.024, 0.0075], [TIP - 0.13, 0.018, 0.0055], [TIP, 0, 0]] as const;
  const position: number[] = [];
  for (let i = 0; i < sections.length - 1; i++) {
    const ring = ([z, w, t]: (typeof sections)[number]): number[][] => [[w, 0, z], [0, t, z], [-w, 0, z], [0, -t, z]];
    const [a, b] = [ring(sections[i]!), ring(sections[i + 1]!)];
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      position.push(...a[k]!, ...a[n]!, ...b[n]!, ...a[k]!, ...b[n]!, ...b[k]!);
    }
  }
  const blade = new BufferGeometry();
  blade.setAttribute('position', new Float32BufferAttribute(position, 3));
  blade.computeVertexNormals();
  return mergeGeometries([
    painted(blade, '#dfeaf2'),
    painted(new ConeGeometry(0.075, 0.07, 4).scale(1, 1, 0.42).rotateX(Math.PI / 2), '#d8a94a', GUARD - 0.02),
    painted(new CylinderGeometry(0.014, 0.016, 0.22, 7).rotateX(Math.PI / 2), '#3a2320', 0.02),
    painted(new SphereGeometry(0.024, 8, 6), '#d8a94a', -0.1),
    painted(new ConeGeometry(0.022, 0.16, 6).rotateX(Math.PI / 2), '#b3262b', -0.2),
  ])!;
}

let geometry: BufferGeometry | null = null;

export function createSword(environment: Texture): Mesh {
  geometry ??= buildGeometry();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.24, envMap: environment, envMapIntensity: 1.3, emissive: '#2c6f8f', emissiveIntensity: 0.22 }));
  mesh.castShadow = true;
  return mesh;
}
