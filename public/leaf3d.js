// Leaf Stream: the curled leaf as a real 3D model, seen from above, tipping with the water.
// It draws to its own small canvas, which game.js then places on the stream.
(function () {
  'use strict';
  const SIZE = 288;

  const VS = `#version 300 es
  in vec3 pos; in vec3 nor; in vec2 uv;
  uniform mat3 rot;
  out vec3 vN; out vec2 vUv; out float vY;
  void main() {
    vec3 p = rot * pos; vN = rot * nor; vUv = uv; vY = p.y;
    // World x, z on the page; height towards the eye, with a touch of perspective.
    float k = 1. + p.y * .12;
    gl_Position = vec4(p.x * k * .86, -p.z * k * .86, -p.y * .5, 1.);
  }`;
  const FS = `#version 300 es
  precision highp float;
  in vec3 vN; in vec2 vUv; in float vY;
  uniform sampler2D tex; uniform float soak, sink;
  out vec4 col;
  void main() {
    vec3 n = normalize(gl_FrontFacing ? vN : -vN);
    if (n.y < 0.) n.y *= .3;
    vec3 sun = normalize(vec3(-.5, .72, -.62));
    vec3 c = texture(tex, vUv).rgb; c = pow(c, vec3(1.15)) * 1.12;
    float d = max(dot(n, sun), 0.);
    float deep = smoothstep(-.42, .25, vY); // the hollow of the bowl sits in shade
    vec3 lit = c * (vec3(.40, .46, .50) * mix(.62, 1., deep) + vec3(1.12, 1.0, .82) * d);
    float shine = pow(max(dot(n, normalize(sun + vec3(0, 1, 0))), 0.), mix(26., 60., soak));
    lit += vec3(1., .96, .86) * shine * mix(.16, .4, soak);
    lit *= 1. - .45 * soak;
    // Water collects in the bottom of a soaked leaf.
    float pool = smoothstep(.03, -.03, vY - mix(-.62, .02, soak)) * step(.08, soak);
    lit = mix(lit, vec3(.25, .33, .32) + shine * .5, pool * .72);
    lit = mix(lit, vec3(.2, .27, .25), sink * .6);
    col = vec4(lit, 1.);
  }`;

  class Leaf3D {
    constructor() {
      this.ready = false;
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.canvas.height = SIZE;
      const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
      if (!gl) return;
      const load = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r; };
      Promise.all([
        load('leaf.bin').then(r => r.arrayBuffer()),
        load('leaf.webp').then(r => r.blob()).then(b => createImageBitmap(b)),
      ]).then(([mesh, img]) => this.build(mesh, img)).catch(e => console.warn('Using the drawn leaf instead.', e));
    }

    build(mesh, img) {
      const gl = this.gl, prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(prog, s);
      }
      ['pos', 'nor', 'uv'].forEach((n, i) => gl.bindAttribLocation(prog, i, n));
      gl.linkProgram(prog); gl.useProgram(prog);
      const [nv, ni] = new Uint32Array(mesh, 0, 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(mesh, 8, nv * 16), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh, 8 + nv * 16, ni), gl.STATIC_DRAW);
      gl.vertexAttribPointer(0, 3, gl.SHORT, true, 16, 0);
      gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 8);
      gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 16, 12);
      for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.enable(gl.DEPTH_TEST);
      this.loc = {}; for (const n of ['rot', 'soak', 'sink']) this.loc[n] = gl.getUniformLocation(prog, n);
      this.count = ni;
      this.ready = true;
    }

    // a: heading on the page. tx, ty: how far the leaf leans along the world's x and y.
    draw(a, tx, ty, soak, sink) {
      const gl = this.gl;
      const mul = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[c + 3] + A[r * 3 + 2] * B[c + 6]); return o; };
      const c = Math.cos, s = Math.sin, h = a + Math.PI / 2;
      const yaw = [c(h), 0, s(h), 0, 1, 0, s(h), 0, -c(h)];
      yaw[0] = c(-h); yaw[2] = s(-h); yaw[6] = -s(-h); yaw[8] = c(-h);
      const leanX = [c(tx), s(tx), 0, -s(tx), c(tx), 0, 0, 0, 1];
      const leanY = [1, 0, 0, 0, c(ty), -s(ty), 0, s(ty), c(ty)];
      gl.viewport(0, 0, SIZE, SIZE);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix3fv(this.loc.rot, true, mul(leanX, mul(leanY, yaw)));
      gl.uniform1f(this.loc.soak, soak); gl.uniform1f(this.loc.sink, sink);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
      return this.canvas;
    }
  }
  LC.Leaf3D = Leaf3D;
})();
