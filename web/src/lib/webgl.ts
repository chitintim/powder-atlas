/** True when this browser can make a WebGL 2 context (MapLibre 6 needs it). */
export function hasWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!canvas.getContext('webgl2');
  } catch {
    return false;
  }
}
