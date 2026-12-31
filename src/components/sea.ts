import fragment from './sea.frag?raw';
import waveTile from '../assets/sea/waves.webp';

const capacity = 6;
const lifetime = 2.2;
const vertex = `#version 300 es
uniform vec4 framing;
uniform highp sampler2D coast;
uniform float time;
uniform int count;
uniform vec4 drops[${capacity}];
flat out vec4 rings[${capacity}];
out vec2 uv;
out vec2 island;
void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    island = uv * framing.xy + framing.zw;
    // Test the origin against the same coastline as the fragment shader.
    // Three vertices per draw, no GPU readback or CPU copy of the map.
    for (int i = 0; i < count; ++i) {
        vec2 origin = drops[i].xy * framing.xy + framing.zw;
        float age = time - drops[i].z;
        vec2 field = textureLod(coast, origin / 1.5 + 0.5, 0.0).ra;
        float strength = field.y > 0.8 ? smoothstep(0.02, 0.11, field.x) * drops[i].w : 0.0;
        rings[i] = vec4(origin * vec2(1.0, 1.58), age,
                        strength * (1.0 - smoothstep(0.0, ${lifetime}, age)));
    }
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
  const drops = uniform('drops[0]');
  const count = uniform('count');
  const impulses = new Float32Array(capacity * 4);
  let used = 0;
  let next = 0;
  let now = 0;
  let lastDrop = -Infinity;
  let lastPress = -Infinity;
  const stage = canvas.parentElement!;

  function disturb(event: PointerEvent) {
    if (canvas.hidden || !event.isPrimary || (event.target as Element).closest('a, button')) return;
    const press = event.type === 'pointerdown';
    const hover = !press && !event.buttons;
    if (press) {
      if (event.button !== 0 || now - lastPress < 0.08) return;
      lastPress = now;
    } else if (now - lastDrop < (hover ? 0.15 : 0.10)) return;
    const rect = stage.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || x > rect.width || y < 0 || y > rect.height) return;
    if (!press && used) {
      const prev = (next + capacity - 1) % capacity * 4;
      const dx = x - impulses[prev] * rect.width;
      const dy = y - impulses[prev + 1] * rect.height;
      const spacing = hover ? 22 : 12;
      if (dx * dx + dy * dy < spacing * spacing) return;
    }
    const offset = next * 4;
    impulses[offset] = x / rect.width;
    impulses[offset + 1] = y / rect.height;
    impulses[offset + 2] = lastDrop = now;
    impulses[offset + 3] = press ? 1 : hover ? 0.44 : 0.7;
    next = (next + 1) % capacity;
    used = Math.min(used + 1, capacity);
    gl!.uniform4fv(drops, impulses);
    gl!.uniform1i(count, used);
  }

  function clearWake() {
    if (!used) return;
    used = next = 0;
    lastDrop = lastPress = -Infinity;
    gl!.uniform1i(count, 0);
  }

  stage.addEventListener('pointerdown', disturb, { passive: true });
  stage.addEventListener('pointermove', disturb, { passive: true });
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
    clearWake();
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
      clearWake();
      unit = 3 - unit;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
      gl.uniform1i(uniform('coast'), unit);
      gl.uniform1i(uniform('previous'), changed < 0 ? unit : 3 - unit);
      changed = changed < 0 ? clock - 0.6 : clock;
    },
    paint(clock: number) {
      now = clock;
      if (used && now - lastDrop >= lifetime) clearWake();
      gl.uniform1f(time, clock);
      gl.uniform1f(blend, Math.min(1, (clock - changed) / 0.6));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      resize.disconnect();
      stage.removeEventListener('pointerdown', disturb);
      stage.removeEventListener('pointermove', disturb);
    },
  };
}
