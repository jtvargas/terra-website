import fragment from './sea.frag?raw';
import waveTile from '../assets/sea/waves.webp';

const vertex = `#version 300 es
uniform vec4 framing;
out vec2 uv;
out vec2 island;
void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    island = uv * framing.xy + framing.zw;
    gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
}`;

async function load(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

interface Renderer {
  paint(clock: number): void;
  swap(map: HTMLImageElement, clock: number): void;
  dispose(): void;
}

// The DOM scene is the complete static version; the canvas only adds water.
export function ocean(canvas: HTMLCanvasElement, scene: HTMLElement) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = (navigator as Navigator & { connection?: { saveData: boolean } }).connection;
  if (connection?.saveData) return;

  let visible = false;
  let selected = '';
  let frame = 0;
  let clock = 0;
  let last = 0;
  let renderer: Renderer | undefined;
  let loading = '';
  let applied = '';
  let lost = false;

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    // Keep a 30 Hz cadence even on high-refresh phones. Don't simulate missed frames.
    const interval = 1000 / 30;
    const elapsed = now - last;
    if (elapsed < interval - 0.5) return;
    const step = Math.max(1, Math.floor((elapsed + 0.5) / interval)) * interval;
    last += step;
    clock += Math.min(step, 75) / 1000;
    renderer!.paint(clock);
    if (canvas.hidden) canvas.hidden = false;
  }

  function sync() {
    const active = visible && !document.hidden && !reduced.matches && !lost;
    if (reduced.matches) canvas.hidden = true;
    if (!active) {
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!selected) return;
    if (applied !== selected) {
      if (loading !== selected) void prepare(selected);
    } else if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  async function prepare(url: string) {
    loading = url;
    try {
      const [map, waves] = await Promise.all([load(url), renderer ? null : load(waveTile.src)]);
      if (selected !== url || reduced.matches || lost) return;
      if (!renderer && waves) renderer = createRenderer(canvas, scene, waves);
      if (!renderer) return;
      renderer.swap(map, clock);
      applied = url;
      sync();
    } catch (error) {
      if (selected !== url) return;
      canvas.hidden = true;
      cancelAnimationFrame(frame);
      frame = 0;
      console.warn('Terra: keeping the still ocean.', error);
    } finally {
      if (loading === url) loading = '';
    }
  }

  // At the Gameplay anchor the hero touches the viewport but has no visible area.
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= 0.01;
    sync();
  }, { threshold: 0.01 }).observe(canvas.parentElement!);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
    canvas.hidden = true;
    renderer?.dispose();
    renderer = undefined;
    applied = '';
    sync();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    sync();
  });
  return (url: string) => { selected = url; sync(); };
}

function createRenderer(canvas: HTMLCanvasElement, scene: HTMLElement, waves: HTMLImageElement) {
  const gl = canvas.getContext('webgl2', {
    antialias: false, depth: false, stencil: false, powerPreference: 'low-power',
  });
  if (!gl) return;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const error = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Water shader failed to link: ${error}`);
  }
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const time = uniform('time');
  const blend = uniform('blend');
  const framing = uniform('framing');
  const portrait = uniform('portrait');
  const target = gl.TEXTURE_2D;
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  for (const [unit, name] of ['waves', 'coast', 'previous'].entries()) {
    gl.uniform1i(uniform(name), unit);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, gl.createTexture());
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (unit === 0) {
      gl.texImage2D(target, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, waves);
    } else {
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
  }

  // Measure only on layout changes, not while drawing. Cap total pixels rather
  // than multiplying a Retina display's whole viewport by its device scale.
  const resize = new ResizeObserver(() => {
    const stage = canvas.parentElement!.getBoundingClientRect();
    const box = scene.getBoundingClientRect();
    const { width, height } = stage;
    const scale = Math.min(devicePixelRatio, 1.25, Math.sqrt(780000 / (width * height)));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform4f(framing, width / box.width, height / box.height,
      (stage.left - box.left) / box.width - 0.5, (stage.top - box.top) / box.height - 0.5);
    gl.uniform1f(portrait, Math.abs(box.left + box.width / 2 - stage.left - width / 2) < 1 ? 1 : 0);
  });
  resize.observe(canvas.parentElement!);
  resize.observe(scene);
  let unit = 1;
  let changed = -1;
  return {
    swap(map: HTMLImageElement, clock: number) {
      unit = 3 - unit;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
      gl.uniform1i(uniform('coast'), unit);
      gl.uniform1i(uniform('previous'), changed < 0 ? unit : 3 - unit);
      changed = changed < 0 ? clock - 0.6 : clock;
    },
    paint(clock: number) {
      gl.uniform1f(time, clock);
      gl.uniform1f(blend, Math.min(1, (clock - changed) / 0.6));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => resize.disconnect(),
  };
}
