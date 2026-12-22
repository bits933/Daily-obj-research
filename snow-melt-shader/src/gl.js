// Small WebGL2 helper: programs, float render targets, full-screen passes.
function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This piece needs WebGL 2, and this browser did not provide it.');
  if (!gl.getExtension('EXT_color_buffer_float'))
    throw new Error('This piece needs floating-point render targets, and WebGL on this device does not provide them.');
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const VS = `#version 300 es
  out vec2 vUv;
  void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.-1.,0.,1.); }`;

  function shader(type, src, name) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      const line = +(/0:(\d+)/.exec(log) || [])[1] || 0;
      const ctx = src.split('\n').slice(Math.max(0, line - 3), line + 2).join('\n');
      throw new Error(`Shader "${name}" failed: ${log}\n${ctx}`);
    }
    return s;
  }

  function program(name, fs, vs = VS) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs, name + '.vs'));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Program "${name}" failed to link: ${gl.getProgramInfoLog(p)}`);
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const key = info.name.replace(/\[0\]$/, '');
      u[key] = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size };
    }
    return { p, u, name };
  }

  const FORMATS = {
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
    rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    r32f: [gl.R32F, gl.RED, gl.FLOAT],
    r16f: [gl.R16F, gl.RED, gl.FLOAT], // uploads take Float32Array
  };

  function texture(w, h, fmt = 'rgba16f', { filter = gl.LINEAR, mips = false, data = null, wrap = gl.CLAMP_TO_EDGE } = {}) {
    const [i, f, t] = FORMATS[fmt];
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, i, w, h);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, f, t, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return { tex, w, h, fmt, mips, upload(d) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, f, t, d); } };
  }

  // A target with one or more colour attachments of the same size.
  function target(w, h, fmts = ['rgba16f'], opt = {}) {
    const tex = fmts.map((f) => texture(w, h, f, opt));
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex, 0));
    gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Render target incomplete: ' + fmts.join());
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { fbo, tex, w, h, mip() { tex.forEach((t) => { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); }); },
      dispose() { tex.forEach((t) => gl.deleteTexture(t.tex)); gl.deleteFramebuffer(fbo); } };
  }

  function pingpong(w, h, fmts, opt) {
    let a = target(w, h, fmts, opt), b = target(w, h, fmts, opt);
    return { get read() { return a; }, get write() { return b; }, swap() { [a, b] = [b, a]; }, w, h, dispose() { a.dispose(); b.dispose(); } };
  }

  function setUniforms(prog, values) {
    let unit = 0;
    for (const k in values) {
      const u = prog.u[k];
      if (!u) continue;
      const v = values[k];
      switch (u.type) {
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(u.loc, unit++); break;
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        default: throw new Error(`Uniform ${k}: unhandled type ${u.type}`);
      }
    }
  }

  function pass(prog, dst, values) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
    gl.viewport(0, 0, dst ? dst.w : canvas.width, dst ? dst.h : canvas.height);
    gl.useProgram(prog.p);
    setUniforms(prog, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return { gl, canvas, vao, program, texture, target, pingpong, pass, setUniforms };
}
