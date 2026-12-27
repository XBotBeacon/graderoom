// Thin WebGL2 helpers: program compilation, half-float textures, FBOs.

export interface Tex {
  tex: WebGLTexture
  width: number
  height: number
}

export interface Fbo extends Tex {
  fbo: WebGLFramebuffer
}

export function createGl(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true
  })
  if (!gl) throw new Error('WebGL2 not available')
  if (!gl.getExtension('EXT_color_buffer_float')) {
    throw new Error('EXT_color_buffer_float not available — float pipeline unsupported on this GPU')
  }
  gl.getExtension('OES_texture_float_linear')
  return gl
}

const VERT = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

export function compileProgram(gl: WebGL2RenderingContext, fragSrc: string): WebGLProgram {
  const vs = gl.createShader(gl.VERTEX_SHADER)!
  gl.shaderSource(vs, VERT)
  gl.compileShader(vs)
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    throw new Error('Vertex shader: ' + gl.getShaderInfoLog(vs))
  }
  const fs = gl.createShader(gl.FRAGMENT_SHADER)!
  gl.shaderSource(fs, fragSrc)
  gl.compileShader(fs)
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(fs) || ''
    const lines = fragSrc.split('\n')
    const m = log.match(/ERROR: \d+:(\d+)/)
    const ctx = m ? lines.slice(Math.max(0, +m[1] - 3), +m[1] + 2).join('\n') : ''
    throw new Error('Fragment shader: ' + log + '\n' + ctx)
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('Link: ' + gl.getProgramInfoLog(prog))
  }
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  return prog
}

export function createQuad(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
  const vao = gl.createVertexArray()!
  gl.bindVertexArray(vao)
  const buf = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  // fullscreen triangle
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  return vao
}

export function createTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number,
  filter: number = gl.LINEAR
): Tex {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texStorage2D(gl.TEXTURE_2D, 1, internalFormat, width, height)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return { tex, width, height }
}

export function createFbo(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number,
  filter?: number
): Fbo {
  const t = createTexture(gl, width, height, internalFormat, filter)
  const fbo = gl.createFramebuffer()!
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error('FBO incomplete: 0x' + status.toString(16))
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return { ...t, fbo }
}

export function destroyFbo(gl: WebGL2RenderingContext, f: Fbo | null): void {
  if (!f) return
  gl.deleteFramebuffer(f.fbo)
  gl.deleteTexture(f.tex)
}

// Convert normalized values to IEEE 754 half floats for RGBA16F uploads.
// Uses native Float16Array when available (Chromium 135+), else a converter.
export function toHalf(data: Float32Array): Uint16Array {
  const F16 = (globalThis as Record<string, unknown>).Float16Array as
    | (new (len: number) => { set(a: Float32Array): void; buffer: ArrayBuffer })
    | undefined
  if (F16) {
    const h = new F16(data.length)
    h.set(data)
    return new Uint16Array(h.buffer)
  }
  const out = new Uint16Array(data.length)
  const f32 = new Float32Array(1)
  const u32 = new Uint32Array(f32.buffer)
  for (let i = 0; i < data.length; i++) {
    f32[0] = data[i]
    const x = u32[0]
    const sign = (x >> 16) & 0x8000
    let exp = ((x >> 23) & 0xff) - 127 + 15
    let frac = x & 0x7fffff
    if (exp <= 0) {
      out[i] = sign
    } else if (exp >= 31) {
      out[i] = sign | 0x7c00
    } else {
      out[i] = sign | (exp << 10) | (frac >> 13)
    }
  }
  return out
}
