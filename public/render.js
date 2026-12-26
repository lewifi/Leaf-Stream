// Leaf Stream: draws the mud and water (WebGL2). Things and the leaf are drawn over it in game.js.
(function () {
  'use strict';
  const { L, W, N, SLOPE } = LC;
  const REF = LC.REF = 2.4; // the height that sits exactly where the flat map says it does

  const VS = `#version 300 es
  in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

  const FS = `#version 300 es
  precision highp float;
  uniform sampler2D Z;         // baked noise: gradient of fbm, fbm, plain noise
  uniform sampler2D A, B;      // A: ground, depth, velocity. B: mud, wetness, grass, stone
  uniform vec2 cam, res;       // camera centre in cells, canvas in pixels
  uniform float scale, time, theme, lift, roll, raced, rain; // roll: how far the drain has come round, so its stains and ripples do not repeat
  //  // theme: 0 mud, 1 gutter, 2 storm drain, 3 beach. lift: how tall things stand when seen from the side
  uniform mat2 inv;            // from the screen back to the land
  uniform vec3 drain;
  out vec4 col;
  const vec2 SIZE = vec2(${L}., ${W}.);

  float noise(vec2 p) { return texture(Z, p / 64.).w; }
  float fbm(vec2 p) { return texture(Z, p / 64.).z; }
  vec4 a(vec2 w) { return texture(A, (w + .5) / SIZE); }

  // Ripples carried along by the current: two copies, each fading out before it stretches too far.
  vec2 ripple(vec2 w, vec2 vel) {
    const float T = .7;
    float p1 = fract(time / T), p2 = fract(time / T + .5);
    vec2 s = vec2(.20, .28), g = vec2(0);
    for (int k = 0; k < 2; k++) {
      float p = k == 0 ? p1 : p2, m = 1. - abs(2. * p - 1.);
      vec2 q = (w - vel * (p - .5) * T) * s + float(k) * 31.7;
      g += m * texture(Z, q / 64.).xy;
    }
    return g;
  }
  // Streamlines: noise smeared a long way along the current, so it reads as long threads of moving water.
  float stream(vec2 w, vec2 vel, vec2 dir) {
    float sum = 0.;
    for (int k = 0; k < 2; k++) {
      float p = fract(time * .9 + float(k) * .5), s = 0.;
      vec2 q = w - vel * (p - .5) * 1.1 + float(k) * 23.7;
      for (int j = -2; j < 3; j++) s += texture(Z, (q * .8 + dir * float(j) * 2.) / 64.).w;
      sum += (1. - abs(2. * p - 1.)) * s / 5.;
    }
    return sum;
  }

  // In the storm drain the water races dead straight, so its streaks are long and simply slide by.
  float race(vec2 w) {
    return noise(vec2((w.x - raced * 1.2) * .045, w.y * .75)) * .45 + noise(vec2((w.x - raced) * .07 + 31., w.y * 1.5 + 9.)) * .3 + noise(vec2((w.x - raced * 1.35) * .03 + 77., w.y * .3)) * .25;
  }

  // Raindrops landing. Each square of the land takes one drop at a time, somewhere new each time: xy tilts the water, z is the ring, w the splat.
  vec4 drip(vec2 w, float size, float rate, float much) {
    vec2 c = floor(w / size), f = w / size - c - .5;
    vec3 h = fract(vec3(c.xyx) * vec3(.1031, .1030, .0973)); h += dot(h, h.yzx + 33.33);
    float t = time * rate + fract((h.x + h.y) * h.z), p = fract(t);
    h = fract(vec3(c.xyx + floor(t) * vec3(7.3, 3.7, 5.1)) * vec3(.1031, .1030, .0973)); h += dot(h, h.yzx + 33.33); h = fract((h.xxy + h.yzz) * h.zyx);
    if (h.z > much) return vec4(0.);
    vec2 d = f - (h.xy - .5) * .3;
    float r = length(d), off = r - p * .28, fade = (1. - p) * (1. - p);
    float ring = smoothstep(.055, .0, abs(off)) * fade;
    return vec4(d / max(r, .01) * sin(off * 60.) * smoothstep(.09, .0, abs(off)) * fade, ring, smoothstep(.06, .02, r) * step(p, .14));
  }

  float box(vec2 w, float x1, float y0, float y1) { // the same beds as in sim.js
    vec2 d = vec2(max(-40. - w.x, w.x - x1), max(y0 - w.y, w.y - y1)) + 9.;
    return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - 9.;
  }

  void main() {
    vec2 px = (gl_FragCoord.xy - res * .5) / scale; px.y = -px.y;
    vec2 w = cam + inv * px;
    if (lift > 0.) { // seen at an angle: walk down the line of sight until it meets the land or the water
      vec2 up = inv * vec2(0., lift);
      float gapWas = 0., hz = 9.;
      vec2 was = w;
      for (int k = 0; k < 20; k++) {
        vec2 q = w + up * (hz - ${REF.toFixed(2)});
        vec4 s = a(q);
        float gap = hz - s.x - s.y;
        if (gap <= 0.) { w = k == 0 ? q : mix(was, q, gapWas / (gapWas - gap)); break; }
        was = q; gapWas = gap; hz -= .45;
        if (k == 19) w = q;
      }
    }
    vec4 t = a(w);
    vec2 wr = w + vec2(roll, 0.);
    vec4 m = texture(B, (w + .5) / SIZE);
    float e = .8;
    vec4 xr = a(w + vec2(e, 0)), xl = a(w - vec2(e, 0)), yr = a(w + vec2(0, e)), yl = a(w - vec2(0, e));
    vec2 slope = vec2(xr.x - xl.x, yr.x - yl.x) / (2. * e);

    // Ground
    float grain = fbm(wr * 1.3), fine = noise(wr * 5.);
    float wet = max(clamp(m.y, 0., 1.), .3 + .35 * smoothstep(.45, .65, fbm(wr * .09 + 5.))); // it has just rained
    vec3 mudc = mix(vec3(.47, .375, .28), vec3(.35, .27, .195), grain) * (.9 + .2 * fine);
    float blades = noise(wr * vec2(3.4, 1.1) + grain * 3.);
    vec3 grassc = mix(vec3(.16, .23, .09), vec3(.42, .5, .2), blades * .75 + grain * .3);
    float isRoad = theme > 1.5 ? 1. : step(15.8, w.y);
    if (theme > 2.5) { // sand, in wind ribs
      float rib = noise(vec2(w.x * .8 + grain * 3., w.y * .12));
      mudc = mix(vec3(.80, .68, .47), vec3(.63, .51, .34), grain * .7 + rib * .3) * (.92 + .16 * fine);
    }
    vec3 stonec = mix(vec3(.60, .585, .55), vec3(.30, .305, .32) * (.75 + .5 * fine), isRoad) * (.88 + .24 * grain);
    if (isRoad < .5) { // kerb stones
      float joint = abs(fract(w.x / 44.) - .5) * 44.;
      stonec *= mix(1., .55, smoothstep(.7, .1, abs(joint - 21.8)));
      stonec *= mix(1., 1.13, smoothstep(12.5, 14., w.y));
    }
    if (theme == 1. && w.y < 9.) { // paving slabs behind the kerb
      vec2 s = abs(fract(vec2(w.x / 26., (w.y + 11.) / 20.)) - .5);
      stonec = vec3(.50, .49, .46) * (.85 + .3 * grain) * mix(.6, 1., smoothstep(.0, .025, .5 - max(s.x, s.y)));
    }
    if (theme == 2.) { // old concrete, stained along the bottom
      stonec = vec3(.47, .485, .47) * (.72 + .5 * grain) * (.9 + .2 * fine);
      stonec *= mix(1., .62, smoothstep(.45, .7, fbm(wr * vec2(.05, .3))));
      float rise = max(0., t.x - 6. * smoothstep(712., 716., w.x) - 3.4), lipz = 7.4, deck = smoothstep(lipz - .3, lipz + .3, rise), wall = smoothstep(.25, .9, rise) * (1. - deck);
      stonec *= mix(.5, 1., smoothstep(.2, .7, abs(fract((w.x - (1. - deck) * rise * .5) / 67.) - .5) * 67.)); // the joints run up the walls
      stonec = mix(stonec * mix(1.05, .82, wall), vec3(.62, .62, .59) * (.8 + .35 * grain), deck);
      stonec *= 1. - .45 * smoothstep(1.3, .1, abs(rise - .7)) * step(.02, rise); // hard edges, top and bottom
      stonec *= 1. - .5 * smoothstep(1.2, .0, abs(rise - lipz + .6));
    }
    if ((theme < 1. && w.x < 592. && w.y > 16.) || theme > 2.5) { // bedrock showing through
      float crack = smoothstep(.035, .0, abs(fbm(wr * .55) - .5)) + smoothstep(.02, .0, abs(fbm(wr * .3 + 20.) - .47));
      stonec = mix(vec3(.50, .47, .43), vec3(.34, .33, .33), grain) * (.85 + .3 * fine) * (1. - .55 * min(crack, 1.));
    }
    float gr = smoothstep(.3, .6, m.z + (blades - .5) * .5);
    vec3 g = mix(mix(mudc, grassc, gr), stonec, smoothstep(.35, .65, m.w + (fine - .5) * .25));
    g *= mix(1., .62, wet * (1. - gr * .5));
    vec2 rough = vec2(noise(wr * 1.7) - noise(wr * 1.7 + vec2(.5, 0)), noise(wr * 1.7 + 9.) - noise(wr * 1.7 + vec2(9., 9.5)));
    if (theme == 2.) slope /= 1. + length(slope) * 1.1; // one light side, one dark
    if (theme == .5) { // garden beds: dark soil and bark behind a timber edge
      float bd = min(box(w, 488., -40., 36.), box(w, 572., 108., 190.));
      vec3 soil = mix(vec3(.20, .135, .09), vec3(.33, .225, .145), smoothstep(.35, .75, noise(wr * vec2(1.7, 2.6)) * .6 + fine * .4)) * (.75 + .5 * grain);
      float ring2 = abs(fract(w.x / 38.) - .5) * 38.;
      vec3 timber = mix(vec3(.50, .36, .22), vec3(.37, .255, .15), noise(vec2(w.x * .25, w.y * 5.))) * mix(.45, 1., smoothstep(18.9, 18.3, ring2)) * mix(.7, 1.15, smoothstep(-3., -.6, bd));
      g = mix(g, mix(timber, soil, smoothstep(-2.8, -3.2, bd)), smoothstep(.15, -.15, bd));
      g *= 1. - .4 * smoothstep(2.6, 0., bd) * step(0., bd); // the edge throws a little shade
      if (bd < 0.) { slope *= .25; gr = 0.; }
    }
    vec3 n = normalize(vec3(-slope * 1.1 - rough * .3, 1.));
    vec3 sun = normalize(vec3(-.5, -.62, .72));
    float lit = max(dot(n, sun), 0.);
    vec3 ground = g * (vec3(.36, .42, .5) + vec3(1.05, .92, .74) * lit);
    ground += wet * (1. - gr) * pow(max(dot(n, normalize(sun + vec3(0, 0, 1))), 0.), 40.) * .22;

    vec4 wetting = vec4(0.);
    if (rain > .01) {
      vec2 rw = wr - vec2(raced * step(1.5, theme) * step(theme, 2.5), 0.); // the drain carries its rings away with it
      wetting = drip(rw, 9., 1.5, rain * .85) + drip(rw + 41.3, 6.1, 1.9, rain * .7);
      ground += vec3(.55, .62, .66) * wetting.w * .5 * (1. - gr * .6);
    }

    // Water
    float depth = t.y;
    // The rim is ragged and paper thin, and soaks away into the ground instead of ending in a lip.
    float fray = noise(wr * .9 + 3.);
    float edge = smoothstep(.015 + .10 * fray, .10 + .22 * fray, depth);
    float film = smoothstep(.004, .05, depth) * (1. - edge);
    if (lift > 0.) edge *= 1. - smoothstep(1.2, 2.2, abs(slope.y)); // no water painted up the kerb
    vec2 vel = t.zw;
    float sp = length(vel);
    vec2 rip = ripple(wr, vel) * (.3 + min(sp / 12., 1.6)) * smoothstep(.0, .5, depth + .12);
    // Threads in the current, drawn out along the way it runs.
    vec2 dir = vel / max(sp, .001), side = vec2(-dir.y, dir.x);
    vec2 near = side * .7;
    float mid = stream(wr, vel, dir), running = smoothstep(2., 14., sp);
    float thread = (mid - .5) * running;
    rip = rip * .55 + side * (stream(wr + near, vel, dir) - stream(wr - near, vel, dir)) * running * 1.6;
    float pipe = step(1.5, theme) * step(theme, 2.5) * smoothstep(60., 95., w.x + roll);
    if (pipe > 0.) {
      thread = mix(thread, (race(wr) - .5) * 1.1, pipe);
      rip = mix(rip, vec2(0., race(wr + vec2(0., .5)) - race(wr - vec2(0., .5))) * 1.5, pipe);
    }
    // Only wet neighbours count towards the slope of the surface, or the banks would look like rapids.
    float s0 = t.x + t.y;
    vec4 wetN = smoothstep(vec4(.08), vec4(.3), vec4(xr.y, xl.y, yr.y, yl.y));
    vec4 dN = (vec4(xr.x + xr.y, xl.x + xl.y, yr.x + yr.y, yl.x + yl.y) - s0) * wetN;
    vec2 surf = clamp(vec2(dN.x - dN.y, dN.z - dN.w) / (2. * e), -1.2, 1.2);
    vec2 swell = texture(Z, (wr * .16 + time * vec2(.22, .1)) / 64.).xy + texture(Z, (wr * .23 - time * vec2(.12, .26) + 40.) / 64.).xy;
    swell *= 1. - pipe; surf *= 1. - pipe * .5;
    vec3 wn = normalize(vec3(-surf * .9 - rip * .36 - swell * .22 * smoothstep(.1, .8, depth) - wetting.xy * .5, 1.));
    float murk = clamp(m.x / max(depth, .15) * 3.5, 0., 1.);
    float thick = 1. - exp(-depth * (.5 + 2.2 * murk));
    float sea = theme > 2.5 ? smoothstep(620., 668., w.x) : 0.;
    murk *= 1. - sea;
    vec3 body = mix(mix(vec3(.22, .29, .27), vec3(.10, .36, .40), sea), vec3(.52, .385, .24), murk * .85);
    // Light through the ripples plays over the bed.
    float web = 1. - abs(2. * fbm(wr * .55 + rip * .35 + time * vec2(.35, .22)) - 1.) - abs(fbm(wr * .5 - time * vec2(.3, .18) + 11.) - .5);
    float caustic = smoothstep(.80, .97, web) * exp(-depth * .7) * (1. - murk) * smoothstep(.05, .4, depth);
    vec3 bed = ground * vec3(.74, .84, .82) * (1. + caustic * .25);
    vec3 under = mix(bed, body, thick);
    float fres = (.13 + 1.2 * pow(1. - wn.z, .75)) * smoothstep(.0, .5, depth + .1);
    vec3 sky = mix(vec3(.58, .70, .80), vec3(1., .90, .72), clamp(.42 - wn.x * 1.1 - wn.y * 1.3, 0., 1.));
    vec3 water = mix(under, sky, clamp(fres, 0., .7));
    float spec = pow(max(dot(wn, normalize(sun + vec3(0, 0, 1))), 0.), 60.);
    water += vec3(1., .95, .82) * spec * .45;
    // Light slides along the threads instead of sparkling.
    water += vec3(.80, .88, .90) * smoothstep(.05, .30, thread) * .22 * smoothstep(.08, .5, depth);
    water *= 1. - smoothstep(.05, .30, -thread) * .16;
    water += vec3(.78, .87, .90) * (wetting.z * .24 + wetting.w * .5) * smoothstep(.04, .3, depth);
    // White water only where the surface is really torn: over a drop, or against a stone.
    float foam = smoothstep(.22, .7, length(surf)) * smoothstep(-.10, .22, thread + (noise(wr * .9 - vel * fract(time) * .04) - .5) * .3);
    water = mix(water, vec3(.93, .94, .91), clamp(foam, 0., .6));
    if (sea > 0.) { // waves running up the sand
      float roll = sin(w.x * .32 + time * 1.5 + noise(wr * .12) * 5.) * .5 + .5;
      water = mix(water, vec3(.95, .97, .95), smoothstep(1.1, .15, depth) * smoothstep(.35, .75, roll * .6 + noise(wr * .9 + time * .15) * .6) * .8 * sea);
    }
    ground = mix(ground, ground * vec3(.70, .74, .76) + sky * .10 + spec * .5, film); // a wet shine creeping ahead of it
    vec3 c = mix(ground, water, edge);

    // Storm drain
    vec2 dd = w - drain.xy;
    float r = length(dd);
    if (r < drain.z + 1.5) {
      float bar = smoothstep(.75, 1.05, abs(fract(dd.y / 4.2) - .5) * 4.2);
      vec3 iron = vec3(.21, .215, .22) * (.8 + .5 * fine);
      vec3 grate = mix(iron, vec3(.018, .025, .03), bar);
      float ring = smoothstep(drain.z - 1.2, drain.z - .7, r);
      vec3 metal = mix(grate, iron * 1.35, ring);
      // The stream slides over the rim and across the bars, thinning as it goes, and drops away through the slots.
      float inset = -sqrt(max(0., drain.z * drain.z - dd.y * dd.y)), gone = dd.x - inset; // how far this spot is past the upstream rim
      float rimDepth = a(vec2(drain.x + inset - 2.5, w.y)).y;
      float coming = smoothstep(.04, .30, rimDepth);
      float thr = stream(wr, vec2(22., 0.), vec2(1., 0.)) - .5;
      float reach = smoothstep(17., 5., gone + thr * 16.) * coming; // ragged tongues running out across the bars
      vec3 sheet = mix(vec3(.23, .32, .33), sky * .8, .28) + vec3(.80, .88, .90) * smoothstep(.02, .22, thr) * .35;
      float lipOver = smoothstep(.95, .70, abs(fract(dd.y / 4.2) - .5) * 4.2) * bar; // bright where it bends over the edge of a bar
      vec3 poured = mix(metal, sheet, reach * mix(.85, .55 * smoothstep(13., 1., gone + thr * 10.), bar)) + lipOver * reach * .22;
      c = mix(c, poured, smoothstep(drain.z + 1.5, drain.z - .2, r) * mix(1., smoothstep(drain.z + 1.4, drain.z - .4, r), coming * step(dd.x, 0.)));
    }

    vec2 vg = gl_FragCoord.xy / res - .5;
    c *= 1. - .42 * dot(vg, vg);
    c = c * 1.06; c = mix(c, c * c * (3. - 2. * c), .3);
    col = vec4(c, 1.);
  }`;

  // A 64 by 64 unit tile of noise, worked out once so the graphics card only has to look it up.
  function bakeNoise() {
    const S = 512, P = 64, lat = new Float32Array(P * P), f = new Float32Array(S * S), out = new Float32Array(S * S * 4);
    for (let i = 0; i < lat.length; i++) lat[i] = Math.random();
    const noise = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      let a = x - xi, b = y - yi;
      a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const x0 = xi & 63, x1 = (xi + 1) & 63, y0 = (yi & 63) * P, y1 = ((yi + 1) & 63) * P;
      return (lat[x0 + y0] * (1 - a) + lat[x1 + y0] * a) * (1 - b) + (lat[x0 + y1] * (1 - a) + lat[x1 + y1] * a) * b;
    };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / 8, v = y / 8, n = noise(u, v);
      f[y * S + x] = n * 0.55 + noise(u * 2 + 7, v * 2 + 7) * 0.3 + noise(u * 4 + 3, v * 4 + 3) * 0.15;
      out[(y * S + x) * 4 + 3] = n;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, k = i * 4;
      out[k] = (f[y * S + ((x + 1) & 511)] - f[y * S + ((x + 511) & 511)]) * 4;
      out[k + 1] = (f[((y + 1) & 511) * S + x] - f[((y + 511) & 511) * S + x]) * 4;
      out[k + 2] = f[i];
    }
    return out;
  }

  class Renderer {
    constructor(canvas) {
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
      if (!gl) throw new Error('This needs a browser with WebGL2.');
      this.canvas = canvas;
      const full = gl.getExtension('OES_texture_float_linear');
      const prog = this.prog = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(prog, s);
      }
      gl.bindAttribLocation(prog, 0, 'p');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.data = [new Float32Array(N * 4), new Float32Array(N * 4)];
      this.tex = this.data.map((d, k) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, full ? gl.RGBA32F : gl.RGBA16F, L, W);
        for (const [n, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']])
          gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + n], gl[v]);
        return t;
      });
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 512, 512, 0, gl.RGBA, gl.FLOAT, bakeNoise());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.loc = {};
      for (const n of ['Z', 'A', 'B', 'cam', 'res', 'scale', 'time', 'theme', 'lift', 'inv', 'drain', 'roll', 'raced', 'rain']) this.loc[n] = gl.getUniformLocation(prog, n);
      gl.uniform1i(this.loc.A, 0); gl.uniform1i(this.loc.B, 1); gl.uniform1i(this.loc.Z, 2);
    }

    draw(world, view) {
      const gl = this.gl, [A, B] = this.data;
      const { z, h, u, v, mud, wet, grass, stone } = world;
      // Only the stretch on screen is sent across.
      const [ia, , ic] = view.inv, goal = world.goal;
      const half = (Math.abs(ia) * view.w + Math.abs(ic) * view.h) / view.scale / 2 + Math.abs(ic) * view.lift * 7 + 4;
      const x0 = Math.max(0, Math.floor(view.x - half)), x1 = Math.min(L, Math.ceil(view.x + half)), n = x1 - x0;
      let k = 0;
      for (let y = 0; y < W; y++) for (let x = x0, i = y * L + x0; x < x1; x++, i++, k += 4) {
        A[k] = z[i] - SLOPE * (L - x); A[k + 1] = h[i]; A[k + 2] = u[i]; A[k + 3] = v[i];
        B[k] = mud[i]; B[k + 1] = wet[i]; B[k + 2] = grass[i]; B[k + 3] = stone[i];
      }
      for (let t = 0; t < 2; t++) {
        gl.activeTexture(gl.TEXTURE0 + t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, 0, n, W, gl.RGBA, gl.FLOAT, this.data[t]);
      }
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.uniform2f(this.loc.cam, view.x, view.y);
      gl.uniform2f(this.loc.res, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.loc.scale, view.scale * this.canvas.width / view.w);
      gl.uniform1f(this.loc.time, world.time % 700);
      gl.uniform1f(this.loc.theme, { garden: 0.5, gutter: 1, tunnel: 2, beach: 3 }[world.theme] || 0);
      gl.uniform1f(this.loc.lift, view.lift);
      gl.uniform1f(this.loc.roll, world.roll || 0);
      gl.uniform1f(this.loc.raced, world.raced || 0); // how far the drain's water has run
      gl.uniform1f(this.loc.rain, view.rain || 0);
      gl.uniformMatrix2fv(this.loc.inv, false, view.inv);
      gl.uniform3f(this.loc.drain, goal ? goal.x : -99, goal ? goal.y : -99, goal ? goal.r : -9);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
  LC.Renderer = Renderer;
})();
