import noise from './shaders/simplex-noise.glsl?raw';
import additiveSource from './shaders/points-additive.vert.glsl?raw';
import solidSource from './shaders/points-solid.vert.glsl?raw';
import additiveFragment from './shaders/points-additive.frag.glsl?raw';
import solidFragment from './shaders/points-solid.frag.glsl?raw';

// Both vertex shaders decode the same normalized uint16 geometry and use the
// same noise implementation. The shared uniforms retain object identity when
// switching materials, so floor, focus, audio and measurement state stay in sync.
export const additiveVertex = `${noise}\n${additiveSource}`;
export const solidVertex = `${noise}\n${solidSource}`;
export { additiveFragment, solidFragment };
