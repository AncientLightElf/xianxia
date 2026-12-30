import { Color, FogExp2, ShaderChunk, Vector3 } from 'three';

export type TimeOfDay = 'day' | 'dusk';

/** Everything that changes with the time of day. Colours are sRGB hex. */
interface Mood {
  sun: Vector3;
  /** Key light direction; at dusk it sits higher than the visible disc so forms stay readable. */
  light: Vector3;
  horizon: string; horizonSun: string;
  middle: string; middleSun: string;
  zenith: string;
  glow: string; glowPower: number;
  cloudShade: string; cloudLit: string; cloudCover: number; cloudOpacity: number;
  disc: [number, number, number];
  moon: number;
  /** Distance term and extra low-altitude haze. */
  fog: [number, number];
  sunLight: string; sunIntensity: number;
  skyLight: string; groundLight: string; ambient: number;
  exposure: number;
  shallow: string; deep: string;
  mist: string; mistPower: number;
  through: string;
  lamps: number;
}

const dir = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).normalize();

const MOODS: Record<TimeOfDay, Mood> = {
  day: {
    sun: dir(-0.62, 0.72, 0.18), light: dir(-0.62, 0.72, 0.18),
    horizon: '#c9e0ec', horizonSun: '#e6eeee', middle: '#8fbfe2', middleSun: '#a9cfe8', zenith: '#4a8bcb',
    glow: '#fff0cf', glowPower: 0.32,
    cloudShade: '#b9cde0', cloudLit: '#ffffff', cloudCover: 0.4, cloudOpacity: 0.85,
    disc: [6, 5.6, 4.8], moon: 0,
    fog: [0.0011, 0.0011],
    sunLight: '#fff1d6', sunIntensity: 3.5, skyLight: '#bcdcf5', groundLight: '#8a9a62', ambient: 1.75, exposure: 0.92,
    shallow: '#4f9a94', deep: '#1c5a80',
    mist: '#e8f3f7', mistPower: 0.8, through: '#e9ff9a', lamps: 0.28,
  },
  dusk: {
    sun: dir(-0.44, 0.15, -0.9), light: dir(-0.62, 0.52, -0.6),
    horizon: '#a98fae', horizonSun: '#ffb066', middle: '#7f7ba6', middleSun: '#e58f74', zenith: '#4c5285',
    glow: '#ff9a4a', glowPower: 1,
    cloudShade: '#94829f', cloudLit: '#ffbf9a', cloudCover: 0.42, cloudOpacity: 0.62,
    disc: [7, 4.6, 2.2], moon: 1,
    fog: [0.0011, 0.0026],
    sunLight: '#ffb27a', sunIntensity: 3.1, skyLight: '#9f9ad0', groundLight: '#6d5648', ambient: 1.9, exposure: 1.05,
    shallow: '#5f726c', deep: '#243b4d',
    mist: '#e8d6de', mistPower: 1, through: '#ffcc99', lamps: 1,
  },
};

export let mood: Mood = MOODS.day;
/** One sky model feeds the dome, the fog and the water, so distant terrain dissolves into matching sky. */
export let ATMOSPHERE_GLSL = '';

export const glslColor = (hex: string): string => {
  const c = new Color(hex);
  return `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`;
};
export const glslVec = (v: readonly number[]): string => `vec3( ${v.map((n) => n.toFixed(4)).join(', ')} )`;

/**
 * Selects a mood and replaces three's fog with distance + height fog for every built-in material. Values are compiled in
 * as constants, so call this once, before any material exists. `density` is repurposed as the distance in metres at
 * which the streamed world ends.
 */
export function installAtmosphere(time: TimeOfDay): FogExp2 {
  mood = MOODS[time];
  const m = mood;
  ATMOSPHERE_GLSL = /* glsl */ `
#ifndef ATMOSPHERE
#define ATMOSPHERE
const vec3 SUN_DIR = ${glslVec(m.sun.toArray())};
const vec3 LIGHT_DIR = ${glslVec(m.light.toArray())};
const vec3 GLOW = ${glslColor(m.glow)};
vec3 skyGradient( vec3 d ) {
  float up = clamp( d.y, 0.0, 1.0 );
  float toSun = max( dot( d, SUN_DIR ), 0.0 );
  float side = 0.5 + 0.5 * dot( normalize( d.xz + 1e-4 ), normalize( SUN_DIR.xz ) );
  vec3 horizon = mix( ${glslColor(m.horizon)}, ${glslColor(m.horizonSun)}, pow( side, 5.0 ) );
  vec3 middle = mix( ${glslColor(m.middle)}, ${glslColor(m.middleSun)}, pow( side, 3.0 ) );
  vec3 c = mix( horizon, middle, smoothstep( 0.0, 0.24, up ) );
  c = mix( c, ${glslColor(m.zenith)}, smoothstep( 0.12, 0.72, up ) );
  float t2 = toSun * toSun; float t8 = t2 * t2 * t2 * t2;
  return c + GLOW * ( 0.16 * t8 + 0.5 * t8 * t8 * t8 ) * ${m.glowPower.toFixed(2)};
}
vec3 fogTint( vec3 dir ) { return skyGradient( normalize( vec3( dir.x, min( max( dir.y, 0.0 ) * 0.14, 0.04 * length( dir.xz ) ) + 0.015, dir.z ) ) ); }
float fogAmount( vec3 dir, float eyeY ) {
  float dist = length( dir );
  float low = exp( - max( eyeY + dir.y, 0.0 ) * 0.03 );
  float optical = dist * ( ${m.fog[0].toFixed(5)} + ${m.fog[1].toFixed(5)} * low );
  return 1.0 - exp( - optical * sqrt( optical ) );
}
#endif
`;
  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif`;
  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif`;
  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  varying vec3 vFogRay;
  ${ATMOSPHERE_GLSL}
  float fogMix() { return max( fogAmount( vFogRay, cameraPosition.y ), smoothstep( fogDensity * 0.62, fogDensity, length( vFogRay ) ) ); }
#endif`;
  // Built-in materials apply fog after tone mapping, so the tint has to take the same trip to match the sky behind it.
  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  vec3 haze = fogTint( vFogRay );
  #ifdef TONE_MAPPING
    haze = toneMapping( haze );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, linearToOutputTexel( vec4( haze, 1.0 ) ).rgb, fogMix() );
#endif`;
  return new FogExp2(0xffffff, 640);
}

/** Ending for hand-written shaders, which fog in linear light before the output transforms. */
export const OUTPUT_GLSL = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint( vFogRay ), fogMix() );
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/** Uniforms animated once per frame and shared by reference across materials. */
export const sharedUniforms = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
};
