let cached: boolean | undefined;

/** True when this browser can make a WebGL 2 context (MapLibre 6 needs it). The probe context is released at once and the answer is kept. */
export function hasWebGL2(): boolean {
  if (cached !== undefined) return cached;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    cached = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}
