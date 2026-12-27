// All GLSL for the pipeline. Convention: the working image lives in RGBA16F
// textures. Scene-referred math (WB, exposure) happens in linear light;
// display-referred ops (tone regions, contrast, curves, HSL, grading) happen
// in sRGB-gamma space, matching how Lightroom-style controls are calibrated.

const COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

vec3 srgb2lin(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
vec3 lin2srgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`

// Pass 0: normalize input to linear light FP16.
export const LINEARIZE_FRAG = `${COMMON}
uniform sampler2D uTex;
void main() {
  vec4 c = texture(uTex, vUv);
  fragColor = vec4(srgb2lin(c.rgb), 1.0);
}`

// Separable gaussian blur on gamma-space luma (or rgb for chroma use).
export const BLUR_FRAG = `${COMMON}
uniform sampler2D uTex;
uniform vec2 uDir; // (1/w, 0) or (0, 1/h) premultiplied by step
uniform float uSigma;
void main() {
  int radius = int(ceil(uSigma * 2.5));
  radius = min(radius, 24);
  float twoS2 = 2.0 * uSigma * uSigma;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -24; i <= 24; i++) {
    if (i < -radius || i > radius) continue;
    float w = exp(-float(i * i) / twoS2);
    acc += w * texture(uTex, vUv + uDir * float(i)).rgb;
    wsum += w;
  }
  fragColor = vec4(acc / wsum, 1.0);
}`

// The big one: full color transform + presence. Runs once globally and once
// per mask (uMaskMode selects geometry; mask passes blend against uBase).
export const COLOR_FRAG = `${COMMON}
uniform sampler2D uTex;        // input: linear (global) or gamma composite (mask pass)
uniform sampler2D uBase;       // mask pass: current composite (same as uTex)
uniform sampler2D uBlurSmall;  // gamma-space small blur (texture radius)
uniform sampler2D uBlurLarge;  // gamma-space large blur (clarity radius)
uniform sampler2D uCurveLut;   // 256x1 RGBA16F: rgb=per-channel, a=master
uniform sampler2D uMaskTex;    // AI mask (R channel)

// uStage: 0 = tone (linear input: WB/exposure/tone/contrast -> gamma out)
//         1 = color (gamma input: presence/curves/HSL/vibsat/grading)
//         2 = mask  (gamma composite input: full local set, blended by alpha)
uniform int uStage;
uniform int uSpatialOn;        // 0 when baking LUTs (presence excluded)

uniform vec2 uWB;              // temp, tint  (-1..1)
uniform float uExposure;       // EV
uniform float uContrast;       // -1..1
uniform vec4 uHSWB;            // highlights, shadows, whites, blacks (-1..1)
uniform vec3 uPresence;        // texture, clarity, dehaze (-1..1)
uniform vec2 uVibSat;          // vibrance, saturation (-1..1)
uniform float uHslHue[8];
uniform float uHslSat[8];
uniform float uHslLum[8];
uniform vec3 uGradeSh;         // hue(0..1), sat(0..1), lum(-1..1)
uniform vec3 uGradeMid;
uniform vec3 uGradeHi;
uniform vec2 uGradeBB;         // blending(0..1), balance(-1..1)

uniform int uMaskMode;         // 0 none, 1 radial, 2 linear, 3 texture(AI)
uniform int uMaskInvert;
uniform vec4 uMaskP0;          // radial: cx, cy, rx, ry | linear: x0,y0,x1,y1
uniform vec2 uMaskP1;          // radial: cos(a), sin(a)
uniform float uMaskFeather;    // 0..1
uniform vec2 uAspect;          // (aspectX, 1) to make radial circles circular

const float PI = 3.14159265359;

vec3 wbGains(float T, float M) {
  float r = exp2( 0.62 * T + 0.18 * M);
  float g = exp2(-0.34 * M);
  float b = exp2(-0.62 * T + 0.18 * M);
  return vec3(r, g, b);
}

float maxComp(vec3 v) { return max(v.x, max(v.y, v.z)); }

// Region-weighted tone mapping on gamma luma; scales RGB to preserve color.
vec3 toneRegions(vec3 g, vec4 hswb) {
  float Y = luma(g);
  float wHi = smoothstep(0.35, 0.85, Y);
  float wSh = 1.0 - smoothstep(0.15, 0.65, Y);
  float wWh = smoothstep(0.70, 1.05, Y);
  float wBl = 1.0 - smoothstep(-0.05, 0.35, Y);
  float delta = 0.0;
  delta += hswb.x * 0.30 * wHi * (1.15 - Y);   // highlights
  delta += hswb.y * 0.32 * wSh * (0.15 + Y);   // shadows
  delta += hswb.z * 0.22 * wWh;                // whites
  delta += hswb.w * 0.25 * wBl;                // blacks
  float Yn = clamp(Y + delta, 0.0, 1.5);
  float scale = Yn / max(Y, 1e-4);
  // gentle desat as highlights compress, prevents neon clipped color
  vec3 outc = g * scale;
  float over = max(0.0, maxComp(outc) - 1.0);
  return outc / (1.0 + over);
}

vec3 applyContrast(vec3 g, float c) {
  if (c > 0.0) {
    vec3 s = g * g * (3.0 - 2.0 * g); // smoothstep S-curve
    return mix(g, s, c * 0.75);
  } else {
    return mix(g, 0.5 + (g - 0.5) * 0.62, -c);
  }
}

vec3 applyCurves(vec3 g) {
  // master curve on each channel, then per-channel curves
  float r = texture(uCurveLut, vec2(clamp(g.r, 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).a;
  float gg = texture(uCurveLut, vec2(clamp(g.g, 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).a;
  float b = texture(uCurveLut, vec2(clamp(g.b, 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).a;
  r  = texture(uCurveLut, vec2(clamp(r , 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).r;
  gg = texture(uCurveLut, vec2(clamp(gg, 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).g;
  b  = texture(uCurveLut, vec2(clamp(b , 0.0, 1.0) * (255.0/256.0) + 0.5/256.0, 0.5)).b;
  return vec3(r, gg, b);
}

// 8-band HSL. Band centers (deg): 0,30,60,120,180,240,280,320.
float bandWeight(float hueDeg, float center, float width) {
  float d = abs(mod(hueDeg - center + 540.0, 360.0) - 180.0);
  float t = clamp(1.0 - d / width, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
vec3 applyHsl(vec3 g) {
  vec3 hsv = rgb2hsv(g);
  float hue = hsv.x * 360.0;
  float centers[8]; float widths[8];
  centers[0]=0.0;  widths[0]=30.0;
  centers[1]=30.0; widths[1]=25.0;
  centers[2]=60.0; widths[2]=40.0;
  centers[3]=120.0;widths[3]=55.0;
  centers[4]=180.0;widths[4]=45.0;
  centers[5]=240.0;widths[5]=50.0;
  centers[6]=280.0;widths[6]=35.0;
  centers[7]=320.0;widths[7]=35.0;
  float satW = smoothstep(0.03, 0.22, hsv.y); // protect neutrals
  float dH = 0.0, dS = 0.0, dL = 0.0;
  for (int i = 0; i < 8; i++) {
    float w = bandWeight(hue, centers[i], widths[i]) * satW;
    dH += w * uHslHue[i];
    dS += w * uHslSat[i];
    dL += w * uHslLum[i];
  }
  hsv.x = fract(hsv.x + dH * (30.0 / 360.0));       // ±100 = ±30°
  hsv.y = clamp(hsv.y * (1.0 + dS * 0.9), 0.0, 1.0);
  hsv.z = clamp(hsv.z * exp2(dL * 0.7), 0.0, 1.5);  // luminance as gentle EV
  return hsv2rgb(hsv);
}

vec3 applyVibSat(vec3 g, float vib, float sat) {
  float Y = luma(g);
  vec3 gray = vec3(Y);
  vec3 hsv = rgb2hsv(g);
  if (vib != 0.0) {
    // stronger on muted colors, mild skin protection around orange
    float skin = 1.0 - 0.5 * bandWeight(hsv.x * 360.0, 32.0, 28.0);
    float amt = vib * (1.0 - hsv.y) * skin;
    g = mix(gray, g, 1.0 + amt * 0.9);
  }
  g = mix(gray, g, 1.0 + sat);
  return max(g, vec3(0.0));
}

vec3 zoneColor(float hue01, float sat) {
  vec3 c = hsv2rgb(vec3(hue01, 1.0, 1.0));
  vec3 tint = c - vec3(luma(c)); // zero-luma chroma vector
  return tint * sat;
}
vec3 applyGrading(vec3 g) {
  float Y = luma(g);
  float bal = uGradeBB.y * 0.25;
  float soft = mix(0.08, 0.35, uGradeBB.x);
  float wSh = 1.0 - smoothstep(0.20 + bal - soft, 0.45 + bal + soft, Y);
  float wHi = smoothstep(0.55 + bal - soft, 0.80 + bal + soft, Y);
  float wMid = clamp(1.0 - wSh - wHi, 0.0, 1.0);
  // shadows tint fades to zero at pure black, highlights at pure white.
  // Tint is added then luminance is restored so the grade shifts hue without
  // muddying brightness — this is what makes it read cleanly on the car's grays.
  vec3 c = g;
  c += zoneColor(uGradeSh.x, uGradeSh.y) * 0.52 * wSh * smoothstep(0.0, 0.12, Y);
  c += zoneColor(uGradeMid.x, uGradeMid.y) * 0.40 * wMid;
  c += zoneColor(uGradeHi.x, uGradeHi.y) * 0.52 * wHi * (1.0 - smoothstep(0.92, 1.05, Y));
  // restore luminance lost/gained by the tint (keep it ~50% for filmic depth)
  float Yg = luma(c);
  if (Yg > 1e-4) c *= mix(1.0, Y / Yg, 0.5);
  c *= exp2(uGradeSh.z * 0.5 * wSh + uGradeMid.z * 0.5 * wMid + uGradeHi.z * 0.5 * wHi);
  return c;
}

// Texture/clarity: halo-suppressed unsharp on luma at two scales.
// Dehaze: veil subtraction + local contrast.
vec3 applyPresence(vec3 g, vec3 pres) {
  if (uSpatialOn == 0) {
    // LUT bake / mask-less contexts: dehaze still contributes its global part
    if (pres.z != 0.0) {
      float veil = pres.z * 0.12;
      g = clamp((g - veil) / max(1.0 - veil, 1e-3), 0.0, 1.5);
      g = mix(g, applyContrast(g, 0.35), abs(pres.z) * 0.4);
    }
    return g;
  }
  float Y = luma(g);
  float ySmall = luma(texture(uBlurSmall, vUv).rgb);
  float yLarge = luma(texture(uBlurLarge, vUv).rgb);
  // texture: fine detail
  float dT = Y - ySmall;
  // clarity: midtone local contrast, tapered at tonal extremes to avoid halos
  float dC = Y - yLarge;
  float mid = 1.0 - abs(2.0 * Y - 1.0);
  mid = mid * mid * (3.0 - 2.0 * mid);
  float boost = pres.x * 0.9 * clamp(dT, -0.25, 0.25)
              + pres.y * 1.1 * clamp(dC, -0.30, 0.30) * (0.35 + 0.65 * mid);
  float Yn = clamp(Y + boost, 0.0, 1.5);
  g *= Yn / max(Y, 1e-4);
  if (pres.z != 0.0) {
    float veil = pres.z * 0.12;
    g = clamp((g - veil) / max(1.0 - veil, 1e-3), 0.0, 1.5);
    g = mix(g, applyContrast(g, 0.35), abs(pres.z) * 0.4);
    // slight sat boost with dehaze, like LR
    float Y2 = luma(g);
    g = mix(vec3(Y2), g, 1.0 + pres.z * 0.15);
  }
  return g;
}

float maskAlpha() {
  if (uMaskMode == 0) return 1.0;
  float a = 1.0;
  if (uMaskMode == 1) {
    vec2 p = (vUv - uMaskP0.xy) * uAspect;
    p = vec2(p.x * uMaskP1.x + p.y * uMaskP1.y, -p.x * uMaskP1.y + p.y * uMaskP1.x);
    p /= max(vec2(1e-5), uMaskP0.zw * uAspect);
    float d = length(p);
    float f = max(uMaskFeather, 0.01);
    a = 1.0 - smoothstep(1.0 - f, 1.0 + f, d);
  } else if (uMaskMode == 2) {
    vec2 d = (uMaskP0.zw - uMaskP0.xy) * uAspect;
    float len = max(length(d), 1e-5);
    float t = dot((vUv - uMaskP0.xy) * uAspect, d / len) / len;
    a = 1.0 - clamp(t, 0.0, 1.0);
    a = a * a * (3.0 - 2.0 * a);
  } else if (uMaskMode == 3) {
    a = texture(uMaskTex, vUv).r;
  }
  if (uMaskInvert == 1) a = 1.0 - a;
  return a;
}

void main() {
  vec4 src = texture(uTex, vUv);

  if (uStage == 0) {
    // scene-referred: WB and exposure in linear light
    vec3 lin = src.rgb;
    lin *= wbGains(uWB.x, uWB.y);
    lin *= exp2(uExposure);
    vec3 g = lin2srgb(lin);
    g = toneRegions(g, uHSWB);
    g = applyContrast(g, uContrast);
    fragColor = vec4(clamp(g, 0.0, 1.5), 1.0);
    return;
  }

  if (uStage == 1) {
    vec3 g = src.rgb;
    g = applyPresence(g, uPresence);
    g = applyCurves(clamp(g, 0.0, 1.0));
    g = applyHsl(g);
    g = applyVibSat(g, uVibSat.x, uVibSat.y);
    g = applyGrading(g);
    fragColor = vec4(clamp(g, 0.0, 1.25), 1.0);
    return;
  }

  // uStage == 2: local adjustments on the gamma composite, blended by mask
  float a = maskAlpha();
  vec3 base = src.rgb;
  if (a <= 0.001) {
    fragColor = vec4(base, 1.0);
    return;
  }
  vec3 lin = srgb2lin(clamp(base, 0.0, 1.0));
  lin *= wbGains(uWB.x, uWB.y);
  lin *= exp2(uExposure);
  vec3 g = lin2srgb(lin);
  g = toneRegions(g, uHSWB);
  g = applyContrast(g, uContrast);
  g = applyPresence(g, uPresence);
  g = applyVibSat(g, uVibSat.x, uVibSat.y);
  g = clamp(g, 0.0, 1.25);
  fragColor = vec4(mix(base, g, a), 1.0);
}`

// Detail: sharpening (unsharp with edge masking) + luma/chroma NR.
export const DETAIL_FRAG = `${COMMON}
uniform sampler2D uTex;       // gamma composite
uniform vec2 uTexel;
uniform vec4 uSharpen;        // amount(0..1.5), radius(px), detail(0..1), masking(0..1)
uniform vec2 uNr;             // luma(0..1), color(0..1)

void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float Y = luma(c);

  // --- noise reduction (bilateral-ish 5x5) ---
  if (uNr.x > 0.0 || uNr.y > 0.0) {
    float sigmaR = mix(0.03, 0.14, uNr.x);
    vec3 accL = vec3(0.0);
    float wL = 0.0;
    vec3 accC = vec3(0.0);
    float wC = 0.0;
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        vec2 o = vec2(float(i), float(j)) * uTexel;
        vec3 s = texture(uTex, vUv + o).rgb;
        float gw = exp(-float(i*i + j*j) / 5.0);
        float rw = exp(-pow(luma(s) - Y, 2.0) / (2.0 * sigmaR * sigmaR));
        accL += s * gw * rw; wL += gw * rw;
        accC += s * gw; wC += gw;
      }
    }
    if (uNr.x > 0.0) {
      vec3 den = accL / max(wL, 1e-5);
      c = mix(c, den, clamp(uNr.x * 1.2, 0.0, 1.0));
    }
    if (uNr.y > 0.0) {
      vec3 blur = accC / max(wC, 1e-5);
      float Yc = luma(c);
      vec3 chromaDen = blur - vec3(luma(blur)) + vec3(Yc); // keep luma, smooth chroma
      c = mix(c, chromaDen, clamp(uNr.y, 0.0, 1.0));
    }
    Y = luma(c);
  }

  // --- sharpening ---
  if (uSharpen.x > 0.0) {
    float r = uSharpen.y;
    vec3 blur = vec3(0.0);
    float wsum = 0.0;
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        float w = exp(-float(i*i + j*j) / (2.0 * r * r));
        blur += w * texture(uTex, vUv + vec2(float(i), float(j)) * uTexel * r).rgb;
        wsum += w;
      }
    }
    blur /= wsum;
    float hp = Y - luma(blur);
    // edge mask from local gradient
    float gx = luma(texture(uTex, vUv + vec2(uTexel.x, 0.0)).rgb) - luma(texture(uTex, vUv - vec2(uTexel.x, 0.0)).rgb);
    float gy = luma(texture(uTex, vUv + vec2(0.0, uTexel.y)).rgb) - luma(texture(uTex, vUv - vec2(0.0, uTexel.y)).rgb);
    float grad = length(vec2(gx, gy));
    float mask = uSharpen.w > 0.0 ? smoothstep(uSharpen.w * 0.06, uSharpen.w * 0.12 + 0.02, grad) : 1.0;
    float amt = uSharpen.x * (1.0 + uSharpen.z * 0.8);
    float Yn = Y + clamp(hp, -0.12, 0.12) * amt * mask;
    c *= max(Yn, 0.0) / max(Y, 1e-4);
  }

  fragColor = vec4(c, 1.0);
}`

// Final: geometry (crop/rotate/flip), vignette, grain, dither to display.
export const FINAL_FRAG = `${COMMON}
uniform sampler2D uTex;       // gamma composite
uniform mat3 uUvXform;        // display uv -> source uv (crop/rotate/flip)
uniform vec4 uVignette;       // amount(-1..1), midpoint(0..1), feather(0..1), roundness(-1..1)
uniform vec3 uGrain;          // amount, size, roughness
uniform vec2 uOutSize;
uniform float uSeed;
uniform int uShowClipping;

void main() {
  vec3 uv3 = uUvXform * vec3(vUv, 1.0);
  vec2 uv = uv3.xy;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.07, 0.07, 0.07, 1.0);
    return;
  }
  vec3 c = texture(uTex, uv).rgb;

  // vignette in display (post-crop) space
  if (uVignette.x != 0.0) {
    vec2 p = (vUv - 0.5) * 2.0;
    float aspect = uOutSize.x / uOutSize.y;
    // roundness: -1 = more rectangular superellipse, +1 = circular falloff
    float k = mix(4.0, 2.0, clamp(uVignette.w * 0.5 + 0.5, 0.0, 1.0));
    p.x *= sqrt(aspect);
    p.y /= sqrt(aspect);
    float d = pow(pow(abs(p.x), k) + pow(abs(p.y), k), 1.0 / k);
    float mid = mix(0.4, 1.3, uVignette.y);
    float feather = mix(0.05, 0.8, uVignette.z);
    float v = smoothstep(mid - feather, mid + feather, d);
    float amt = uVignette.x;
    if (amt < 0.0) c *= 1.0 + amt * 0.85 * v;
    else c = mix(c, min(c + amt * 0.6 * v, vec3(1.0)), v * amt);
  }

  // film grain: luminance-weighted value noise, two octaves
  if (uGrain.x > 0.0) {
    float cell = mix(1.0, 4.5, uGrain.y);
    vec2 gp = vUv * uOutSize / cell;
    float n1 = hash12(floor(gp) + uSeed);
    float n2 = hash12(floor(gp * 2.0) + uSeed + 7.0);
    float n = mix(n1, mix(n1, n2, 0.5), uGrain.z) - 0.5;
    float Y = luma(c);
    float w = 1.0 - abs(2.0 * Y - 1.0);
    c += n * uGrain.x * 0.14 * (0.35 + 0.65 * sqrt(max(w, 0.0)));
  }

  c = clamp(c, 0.0, 1.0);

  if (uShowClipping == 1) {
    bool hi = any(greaterThanEqual(c, vec3(0.997)));
    bool lo = all(lessThanEqual(c, vec3(0.003)));
    if (hi) c = vec3(1.0, 0.15, 0.15);
    else if (lo) c = vec3(0.2, 0.4, 1.0);
  }

  // triangular dither kills 8-bit banding on smooth gradients
  float d1 = hash12(vUv * uOutSize);
  float d2 = hash12(vUv * uOutSize + 17.0);
  c += (d1 - d2) * (1.0 / 255.0);

  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

// Simple blit with optional before/after split against a second texture.
export const SPLIT_FRAG = `${COMMON}
uniform sampler2D uTex;    // after
uniform sampler2D uBefore; // before
uniform float uSplitX;     // 0..1, or <0 to disable
void main() {
  // textures store row 0 = top; canvas y goes bottom-up, so flip here
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec3 c = (uSplitX >= 0.0 && uv.x < uSplitX)
    ? texture(uBefore, uv).rgb
    : texture(uTex, uv).rgb;
  if (uSplitX >= 0.0 && abs(uv.x - uSplitX) < 0.0015) c = vec3(1.0);
  fragColor = vec4(c, 1.0);
}`
