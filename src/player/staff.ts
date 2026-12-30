import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEAD = 1.12;

const painted = (g: BufferGeometry, tone: (p: Vector3) => Color): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const position = flat.getAttribute('position');
  const p = new Vector3();
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) tone(p.fromBufferAttribute(position, i)).toArray(colours, i * 3);
  flat.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return flat;
};

/** A gnarled spirit-wood staff along +Z, held at the origin, whose antlered head cradles a crystal. */
function buildShaft(): BufferGeometry {
  const wood = new Color();
  const [dark, pale, silver] = [new Color('#3a2a22'), new Color('#8a6a4c'), new Color('#c9d0d8')];
  const grain = (p: Vector3): Color => wood.lerpColors(dark, pale, 0.5 + 0.32 * Math.sin(p.z * 21 + Math.atan2(p.y, p.x) * 3) + 0.18 * Math.sin(p.z * 57));
  const branch = (points: number[][], r: number, sides = 7): BufferGeometry => {
    const g = new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z))), points.length * 4, r, sides);
    return painted(g, grain);
  };
  const horn = (side: number): BufferGeometry[] => [
    branch([[0, 0, HEAD - 0.12], [side * 0.1, 0.01, HEAD], [side * 0.15, 0, HEAD + 0.14], [side * 0.09, -0.01, HEAD + 0.29]], 0.014, 6),
    branch([[side * 0.13, 0, HEAD + 0.05], [side * 0.22, 0.02, HEAD + 0.12], [side * 0.24, 0.02, HEAD + 0.23]], 0.009, 5),
  ];
  const band = (z: number, r: number): BufferGeometry => painted(new TorusGeometry(r, 0.008, 6, 16).translate(0, 0, z), () => silver);
  return mergeGeometries([
    branch([[0, 0, -1.15], [0.012, 0.006, -0.7], [-0.01, 0.004, -0.2], [0.01, -0.006, 0.35], [-0.006, 0.004, 0.8], [0, 0, HEAD - 0.08]], 0.027, 8),
    ...horn(1), ...horn(-1),
    band(HEAD - 0.12, 0.034), band(HEAD - 0.17, 0.032), band(0.3, 0.032), band(-0.3, 0.032), band(-1.1, 0.03),
    painted(new SphereGeometry(0.036, 8, 6).translate(0, 0, -1.16), () => silver),
  ])!;
}

let shaft: BufferGeometry | null = null;
let crystal: BufferGeometry | null = null;

export function createStaff(environment: Texture): Group {
  shaft ??= buildShaft();
  crystal ??= new OctahedronGeometry(0.075).scale(0.8, 0.8, 1.45).translate(0, 0, HEAD + 0.12);
  const staff = new Group();
  const wood = new Mesh(shaft, new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, envMap: environment, envMapIntensity: 0.9 }));
  const gem = new Mesh(crystal, new MeshStandardMaterial({ color: '#cbb8ff', emissive: '#8a6cff', emissiveIntensity: 1.5, roughness: 0.12, metalness: 0, envMap: environment, flatShading: true }));
  wood.castShadow = true;
  staff.add(wood, gem);
  return staff;
}
