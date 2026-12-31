#version 300 es
precision highp float;

in vec2 uv;
in vec2 island;
uniform highp sampler2D coast;
uniform highp int count;
flat in vec4 rings[6];
uniform sampler2D previous;
uniform sampler2D waves;
uniform float blend;
uniform float time;
uniform float portrait;
out vec4 pixel;

void main() {
    // Each guide has a half-island of extra ocean around the original framing.
    // Premultiplied red stores offshore distance, alpha excludes trees and terrain.
    vec2 at = island / 1.5 + 0.5;
    vec2 field = texture(coast, at).ra;
    if (blend < 1.0) field = mix(texture(previous, at).ra, field, blend);
    // Leave the original hero's dark reading area and bottom fade intact.
    float light = mix(smoothstep(0.10, 0.65, uv.x), smoothstep(-0.76, -0.38, island.y), portrait);
    float edge = smoothstep(0.0, 0.17, uv.y) * (1.0 - smoothstep(0.77, 1.0, uv.y));
    if (field.y < 0.01 || (count == 0 && light == 0.0 && field.x >= 0.86)) {
        pixel = vec4(0.0);
        return;
    }
    float d = field.x / field.y;
    float openSea = smoothstep(0.17, 0.86, d);

    vec2 p = island * vec2(1.0, 1.58);
    float wake = 0.0;
    for (int i = 0; i < count; ++i) {
        vec4 ring = rings[i];
        vec2 offset = p - ring.xy;
        float radius = 0.19 * ring.z + 0.013;
        float r2 = dot(offset, offset);
        if (ring.w <= 0.0 || r2 > (radius + 0.02) * (radius + 0.02)) continue;
        // A raised front and two softer echoes. Slow and steepen on the shelf.
        float trail = radius - sqrt(r2) / mix(0.78, 1.0, openSea);
        if (trail < -0.016 || trail > 0.085) continue;
        float envelope = smoothstep(-0.016, 0.0, trail) * (1.0 - smoothstep(0.0, 0.085, trail));
        wake += ring.w * envelope * cos(194.0 * trail);
    }
    wake = clamp(wake, -1.0, 1.0);

    // Two different currents carry the long swell and the smaller crosswind chop.
    vec3 swell = texture(waves, p * 1.56 + time * vec2(0.012, -0.036)).rgb - 0.5;
    vec2 drift = vec2(swell.g, swell.r) * 0.024;
    vec3 chop = texture(waves, mat2(3.4, 0.87, -0.87, 3.4) * p + drift + time * vec2(-0.046, 0.056)).rgb - 0.5;
    float slope = swell.r + 0.55 * chop.r + wake * (0.34 + 0.18 * swell.g);
    float depth = d + (0.042 * swell.g + 0.025 * chop.g) * openSea;
    vec3 water = mix(vec3(0.38, 0.83, 0.79), vec3(0.035, 0.60, 0.64), smoothstep(0.04, 0.32, depth));
    water = mix(water, vec3(0.026, 0.20, 0.34), smoothstep(0.22, 0.90, depth));
    water *= 1.0 + 0.10 * swell.g + 0.14 * slope;

    // Facets facing the light catch more pale sky toward the far side of the sea.
    float farSide = 1.0 - smoothstep(-0.72, 0.32, island.y);
    float sky = (0.05 + 0.19 * farSide) * smoothstep(-0.32, 0.44, slope + swell.g * 0.3);
    float glint = smoothstep(0.38, 0.65, slope + chop.g * 0.28);
    water = mix(water, vec3(0.66, 0.88, 0.97), (sky + glint * 0.46) * (0.25 + 0.75 * openSea));
    float opacity = smoothstep(0.028, 0.19, d);

    if (d < 0.55) {
        // Keep the actual sand visible through the swash. The uneven leading
        // edge rolls inland; the finer lace drains behind it as the crest falls.
        float lace = max(chop.b, swell.b) + 0.5;
        water += vec3(0.08, 0.11, 0.085) * lace * (1.0 - smoothstep(0.20, 0.55, d));
        float phase = fract(time * 0.16 + dot(p, vec2(0.93, 0.42)) + swell.g * 0.22);
        float crest = 0.18 - phase * 0.21 + 0.021 * chop.g + 0.009 * slope - 0.018 * wake;
        float front = d - crest;
        float breaking = smoothstep(0.0, 0.38, phase) * (1.0 - smoothstep(0.68, 0.94, phase));
        float foam = 1.0 - smoothstep(0.001, 0.021, abs(front));
        foam += lace * smoothstep(0.0, 0.016, front) * (1.0 - smoothstep(0.014, 0.07, front));
        foam = foam * breaking + 0.44 * lace * (1.0 - smoothstep(0.04, 0.10, d));
        foam += max(0.0, wake) * (1.0 - smoothstep(0.06, 0.26, d));
        foam = clamp(foam * (0.72 + 0.52 * lace + chop.r), 0.0, 1.0);
        water = mix(water, vec3(0.94, 1.0, 0.98), foam);
        opacity = max(opacity, foam);
    }

    water = mix(water, vec3(0.035, 0.118, 0.137), openSea * (1.0 - edge));
    float alpha = opacity * field.y * mix(1.0, light, openSea);
    // Even the shaded water behind the copy responds, without relighting the text.
    water += vec3(0.07, 0.13, 0.13) * max(wake, -0.35);
    alpha = max(alpha, field.y * abs(wake) * 0.52);
    pixel = vec4(water * alpha, alpha);
}
