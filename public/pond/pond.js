// The shared pond: water (floor wash, ripples, swell, light), koi bodies, pearl petals, grain.
// Used by the landing page, /work, the project pages and /about, so a water tweak happens here, once.
// createPond(canvas)                 → the still pond of the landing page
// createPond(canvas, { stream: 1 })  → a page-tall pond that scrolls, with the winding stream of /work
//                                      (the page sets pond.view.scroll / .path / .halfW every frame)
// pond.run(frame) runs the page's frame (paused while hidden); the water draws nothing until its shaders are ready, then fades in.
// art(name): a picture's url, phone-sized on phones.
// Everything stream-only sits behind #ifdef STREAM, so the landing page compiles exactly the code it always had.
// Modes (shared by every page, remembered; /pond/mode.js sets them before the first paint and /pond/mode.css colours the page):
// day or night, switched by tapping the sun's or the moon's reflection, and rose quartz over either (pond.toggleRose()).
// The water fades between them in about 2 s (at once with reduced motion); at day, not rose, every shader gives exactly the old colours.

// (exported: /work's pond bed uses it too)
export const NOISE = `
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h(i),h(i+vec2(1,0)),u.x), mix(h(i+vec2(0,1)),h(i+1.),u.x), u.y); }
float fbm(vec2 p, int o){ float s=0., a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<o;i++){ s+=a*n(p); p=m*p; a*=.5; } return s; }`;

// the net of light on the floor (needs NOISE; exported: /work's stones catch it too)
export const CAUSTICS = `
vec2 jitter(vec2 c){ return vec2(h(c), h(c + 17.3)); }
// distance between the nearest and second-nearest of a field of slowly orbiting points: ~0 on the cell edges
float cellEdge(vec2 p, float t){
  vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 o = vec2(x, y), j = jitter(i + o);
    vec2 r = o + .5 + .38*sin(t*(.5 + .7*j) + 6.283*j) - f;
    float d = dot(r, r);
    if(d < d1){ d2 = d1; d1 = d; } else if(d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
// sunlight focused into a drifting net of thin bright threads, with a soft pool around each
float threads(vec2 p, float t){
  p += (vec2(n(p*1.7 + vec2(t*.2, 0.)), n(p*1.7 + vec2(4.1, -t*.16))) - .5) * .6;
  float e = cellEdge(p, t);
  return (exp(-e*e*400.) + .3*exp(-e*6.)) * (.4 + .8*n(p*.9 - t*.1));
}`;

// uNight, uRose: 0 … 1, faded by the pond. TONE(day, night, rose day, rose night): at 0, 0 it is the day value exactly
const MODE = `
uniform float uNight, uRose;
#define TONE(d, nt, rd, rn) mix(mix(d, nt, uNight), mix(rd, rn, uNight), uRose)`;

const QUAD_VS = `#version 300 es
layout(location=0) in vec2 aPos; void main(){ gl_Position=vec4(aPos,0,1); }`;

// pond floor: the pale blue/white watercolour wash, painted once per resize (on a scrolling page: once per half screen)
const FLOOR_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uDpr; out vec4 o;
#ifdef STREAM
uniform float uScroll;
#endif
${NOISE}
void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y*uDpr - gl_FragCoord.y) / uDpr;
#ifdef STREAM
  px.y += uScroll;                                       // painted for the page rows uScroll … uScroll + uRes.y
#endif
  vec2 p = px / 620.;
  vec2 q = vec2(fbm(p, 4), fbm(p + vec2(5.2, 1.3), 4));
  vec2 r = vec2(fbm(p + 1.3*q + vec2(1.7, 9.2), 4), fbm(p + 1.3*q + vec2(8.3, 2.8), 4));
  float f = fbm(p*1.15 + 1.1*r, 5);
  float f2 = fbm(p*2.1 - r*1.2 + 4., 4);
  // one blue, gently varied: soft lighter and deeper patches, no white
  vec3 base = vec3(.775,.848,.915), lighter = vec3(.81,.875,.935), deeper = vec3(.69,.775,.87);
  vec3 col = mix(base, lighter, smoothstep(.42, .62, f) * .55);
  col = mix(col, deeper, smoothstep(.5, .7, f2) * .45);
  col *= 1. - .02*(n(px/2.2) - .5);
  o = vec4(col, 1);
}`;

// height field on 3px cells: R = height now, G = height last step. The classic full-speed ripple rule
// (≈125 px/s at 60 steps/s), losing 1.8% a step so a wave is gone in 2–3 s. Heights are in "drop" units:
// a mouse dent is −4…−16, a tap +240.
const SIM_FS = `#version 300 es
precision highp float;
uniform sampler2D uS; uniform vec2 uTexel, uCss; uniform vec4 uDA[24], uDB[24]; uniform int uN; out vec4 o;
#ifdef STREAM
uniform float uShift;                                    // the page scrolled this many cells: ripples ride along
#endif
void main(){
  vec2 uv = gl_FragCoord.xy * uTexel;
#ifdef STREAM
  vec2 su = uv - vec2(0., uShift*uTexel.y);
  float inside = step(0., su.y) * step(su.y, 1.);
#else
#define su uv
#endif
  vec2 s = texture(uS, su).rg;
  float sum = texture(uS, su + vec2(uTexel.x,0)).r + texture(uS, su - vec2(uTexel.x,0)).r
            + texture(uS, su + vec2(0,uTexel.y)).r + texture(uS, su - vec2(0,uTexel.y)).r;
  float hgt = (sum*.5 - s.g) * .982;
  vec2 px = uv * uCss;                                   // css px, bottom-left origin
  // impulses: flat-topped stamps along a segment a→b (uDA = ax,ay,bx,by; uDB = radius px, amount); a point when a == b
  for(int i=0;i<24;i++){ if(i>=uN) break; vec4 a = uDA[i]; vec2 b = uDB[i].xy;
    vec2 pa = px - a.xy, ba = a.zw - a.xy;
    float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.);
    if(length(pa - ba*t) < b.x) hgt += b.y; }
#ifdef STREAM
  o = vec4(hgt, s.r, 0, 1) * vec4(inside, inside, 1, 1);
#else
  o = vec4(hgt, s.r, 0, 1);
#endif
}`;

// the water surface: a living swell plus the ripples bend the floor and koi; a net of light threads on the floor;
// ripples shaded light on the side facing the light, darker on the other; a faint moving sheen and sharp glints
const WATER_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uSim, uFish; uniform vec2 uRes, uSimTexel; uniform float uDpr, uT; out vec4 o;
uniform vec3 uOrb;                                       // the sun's / moon's reflection: centre (css px, y up) and radius
uniform float uHover;                                    // the pointer is on it (0 … 1): it glows
${NOISE}${MODE}
#ifdef STREAM
uniform float uScroll, uHalfW; uniform vec4 uPath;
#define PW (px - vec2(0., uScroll))                      // screen → page coords (y up), so the water scrolls with the page
#define TW(v) ((v) - vec2(0., uScroll))
#define GLINT (.55*(1. + 1.5*m))
// the stream's centre line, in page px (y down): x(y) = cx + A cos(pi (y - y0) / D);  uPath = (cx, A, D, y0)
float pathX(float y){ return uPath.x + uPath.y*cos(3.14159265*(y - uPath.w)/uPath.z); }
float pathDX(float y){ return -uPath.y*3.14159265/uPath.z*sin(3.14159265*(y - uPath.w)/uPath.z); }
// the stream's surface height: the same water, only moving. Short wandering riffles carried downstream in patches
// (choppy stretches, calm glides between), small eddies shed along both banks, and a swirl on the outside of each bend
float flowH(vec2 w, float t){
  float dx = pathDX(w.y), a = (w.x - pathX(w.y)) * inversesqrt(1. + dx*dx), y = w.y - t*42.;
  vec2 q = vec2(a/17. + 1.3*n(vec2(a/70., y/120.) + 3.1), y/50.);   // ridges meander and break instead of running parallel
  float h1 = n(q);
  float h2 = n(q*vec2(2.1, 1.7) + vec2(7.3, -t*.5));
  float env = smoothstep(.2, .62, n(vec2(a/85., y/230.) + 11.7)) * (1. - .45*smoothstep(.15, 1., abs(a)/uHalfW));
  float ey = w.y - t*21., k = floor(ey/95.), sd = a < 0. ? -1. : 1., hk = h(vec2(k, sd));
  float er = length(vec2(a, ey) - vec2(sd*uHalfW*(.72 + .2*hk), (k + .3 + .4*h(vec2(sd, k)))*95.));
  float eddy = sin(er*.42 - t*3. + hk*6.) * smoothstep(26., 8., er) * smoothstep(1., 6., er) * step(.35, hk);
  float i = floor((w.y - uPath.w)/uPath.z + .5), yi = uPath.w + i*uPath.z;
  float side = mod(i, 2.) < .5 ? 1. : -1.;               // which way this bend bulges
  float r = length(w - vec2(pathX(yi) + side*uHalfW*.5, yi));
  float swirl = sin(r*.16 - t*1.8) * smoothstep(uHalfW*1.8, uHalfW*.35, r) * smoothstep(uHalfW*.06, uHalfW*.3, r)
              * step(-.5, i)                             // bends from the first stop on (none behind the heading)
              * smoothstep(-.1*uHalfW, .45*uHalfW, a*side); // arcs on the bend's outer side, clear of the koi's line
  return (h1 + .45*h2)*env + .55*eddy + .8*swirl;
}
#else
#define PW px
#define TW(v) (v)
#define GLINT .55
#endif
${CAUSTICS}
// a gentle swell that never stops: a few long, slow waves crossing the pond (returns the surface slope)
vec2 swell(vec2 p, float t){
  vec2 s = vec2(0), k;
  k = vec2( .040,  .019); s += k * cos(dot(k, p) - t*1.15)       * .6;
  k = vec2(-.024,  .049); s += k * cos(dot(k, p) - t*1.45 + 1.2) * .5;
  k = vec2( .068, -.050); s += k * cos(dot(k, p) - t*1.95 + 2.3) * .25;
  k = vec2(-.105, -.086); s += k * cos(dot(k, p) - t*2.55 + .6)  * .12;
  return s;
}
void main(){
  vec2 suv = gl_FragCoord.xy / (uRes*uDpr), px = gl_FragCoord.xy / uDpr;
  // ripple slope, read two cells either side so wakes bend things smoothly rather than in specks
  vec2 c2 = uSimTexel * 2.;
  vec2 g = vec2(texture(uSim, suv + vec2(c2.x,0)).r - texture(uSim, suv - vec2(c2.x,0)).r,
                texture(uSim, suv + vec2(0,c2.y)).r - texture(uSim, suv - vec2(0,c2.y)).r) * .5;
  vec2 wave = swell(PW, uT), slope = g*.01 + wave;
#ifdef STREAM
  // inside the stream: the current's streaks and swirls tilt the surface much more than the calm water around it
  vec2 w = vec2(px.x, uScroll + uRes.y - px.y);                          // page px, y down
  float dx0 = pathDX(w.y), across = (w.x - pathX(w.y)) * inversesqrt(1. + dx0*dx0);
  float bank = uHalfW * (1. + .35*(n(w*.006) - .5));                      // an irregular, soft bank
  float m = 1. - smoothstep(bank*.3, bank*1.25, abs(across));
  vec2 fs = vec2(0);
  if(m > .001){
    float h0 = flowH(w, uT);
    fs = vec2(flowH(w + vec2(1.5, 0.), uT) - h0, h0 - flowH(w + vec2(0., 1.5), uT)) / 1.5;   // y up, like g
    slope += fs * .6 * m;
  }
#endif
  // refraction: the floor seen through the moving surface, a touch softer where it's steep
  vec2 ruv = suv + slope*80./uRes;
  vec2 bo = clamp(length(g)*.03, 0., 2.5) / uRes;
  vec3 col = .4*texture(uScene, ruv).rgb + .15*(texture(uScene, ruv + vec2(bo.x,0)).rgb + texture(uScene, ruv - vec2(bo.x,0)).rgb
           + texture(uScene, ruv + vec2(0,bo.y)).rgb + texture(uScene, ruv - vec2(0,bo.y)).rgb);
  // night and rose quartz: the floor, with every shadow on it, carried over to the mode's own colour; by night the shade deepens
  // (a curve, so the soft patches and the shadows stay as clear on the dark water as by day)
  if (uNight + uRose > 0.) {
    vec3 day = vec3(.775,.848,.915);
    col = TONE(day, vec3(.098,.142,.232), vec3(.953,.891,.86), vec3(.2,.125,.14)) * pow(col/day, vec3(1. + 1.4*uNight));
  }
  // the net of light on the floor
  vec2 tp = TW(ruv*uRes);
#ifdef STREAM
  // in the current it is the same net, pulled about by the riffles as they are carried downstream (no seam at the banks)
  // (pushed mostly along the flow, so its cells look drawn out downstream)
  if(m > .001){ vec2 tg = vec2(dx0, -1.) * inversesqrt(1. + dx0*dx0), fq = vec2(across/60., (w.y - uT*42.)/90.);
    tp += m * (tg*46.*(n(fq) - .5) + vec2(-tg.y, tg.x)*16.*(n(fq + vec2(5.2, 1.7)) - .5)); }
#endif
  float light = threads(tp/170., uT*.5);
#ifdef STREAM
  col = mix(col, col*TONE(vec3(.84,.9,.97), vec3(.8,.86,.95), vec3(.97,.92,.9), vec3(.88,.8,.8)), m*.7);      // the channel runs a little deeper, so the white koi stands out against it
#endif
  col += TONE(vec3(.9,.95,1.)*.045, vec3(.5,.64,.92)*.028, vec3(1.,.96,.93)*.05, vec3(.88,.64,.66)*.028) * light;   // by night: fewer, cooler, softer
  // the koi swim nearer the surface: ripples bend them ~40% as much as the floor (the swell ~60%), so they stay crisp
  vec2 fuv = suv + (g*.004 + wave*.6)*80./uRes, fo = bo*.5;
  vec4 fish = .4*texture(uFish, fuv) + .15*(texture(uFish, fuv + vec2(fo.x,0)) + texture(uFish, fuv - vec2(fo.x,0))
            + texture(uFish, fuv + vec2(0,fo.y)) + texture(uFish, fuv - vec2(0,fo.y)));
  col = col*(1. - fish.a) + fish.rgb*(1. + light*.1);                       // premultiplied koi over the floor
  // depth: deeper, bluer toward the edges and corners
  vec2 q = (suv - .5) * vec2(uRes.x/uRes.y, 1.);
  float e = length(q) / length(vec2(uRes.x/uRes.y, 1.)*.5);
  col = mix(col, col*TONE(vec3(.66,.78,.92), vec3(.66,.78,.92), vec3(1.,.95,.94), vec3(.82,.68,.7)), smoothstep(.25, 1., e)*.85);   // her pink barely darkens at the edges
  col *= TONE(vec3(.955,.975,1.), vec3(.955,.975,1.), vec3(1.,.985,.965), vec3(1.,.96,.95));
  // ripples lit on the side facing the light and shaded on the far side
  vec2 sun = normalize(vec2(-.45, .55));
  col *= 1. + clamp(dot(-g, sun)*.008, -.12, .2);
#ifdef STREAM
  col *= 1. + clamp(dot(-fs, sun)*2.1, -.1, .15) * m;                      // the riffles, eddies and swirl rings catch the light
#endif
  // a faint sheen of sky sliding over the surface, torn by the ripples
  float sky = n((PW + slope*400.)*vec2(.0025,.006) + vec2(uT*.03, -uT*.01));
  col = mix(col, TONE(vec3(.97,.985,1.), vec3(.36,.46,.66), vec3(1.,.96,.94), vec3(.48,.36,.38)), TONE(.04, .03, .04, .03) + smoothstep(.55, .95, sky)*TONE(.1, .08, .1, .08));
  // sharp glints wherever a ripple tilts toward the light
  vec3 N = normalize(vec3(-slope*2.2, 1.)), H2 = normalize(normalize(vec3(sun*.47, 1.)) + vec3(0,0,1));
  col += TONE(vec3(.95,.975,1.), vec3(.7,.8,1.)*.75, vec3(1.,.97,.95), vec3(1.,.82,.82)*.75) * pow(max(dot(N, H2), 0.), 400.) * GLINT;
  // the sun's reflection by day, the moon's by night: seen through the moving surface, so a passing ripple tears it into pieces
  // and it heals as the water calms
  {
    vec2 mp = px + (g*.03 + wave*.9)*80.;
    float R = uOrb.z, d = length(mp - uOrb.xy), lines = .8 + .2*n(mp*vec2(.05, .45) + vec2(0., uT*.4));   // faint lines of water across it
    float sun = (smoothstep(R*.8, R*.45, d)*.85 + exp(-d*d/(R*R*2.6))*.4 + exp(-d/(R*2.2))*.12) * lines;   // a bright core in a wide glow
    float glow = exp(-d*d/(R*R*7.)) * uHover;               // under the pointer it glows a little, and brightens
    col = 1. - (1. - col)*(1. - clamp(mix(vec3(1.,.985,.95), vec3(1.,.94,.9), uRose) * (sun*(1. + .25*uHover) + .2*glow) * (1. - uNight), 0., 1.));   // light on the surface
    // the moon, as at playwithvivian.com: a thick crescent sliced into thin horizontal bands that sway sideways out of step, with a
    // few dark slits between them, soft-edged, in a flat grey-white; faint wisps of its light drawn out across the water around it
    vec2 q = mp - uOrb.xy;
    float b = q.y/(R*.15);
    vec2 qs = q + vec2((n(vec2(b*.5, uT*.45)) - .5)*R*.26 + (n(vec2(floor(b)*1.7 + 3.1, uT*.7)) - .5)*R*.16, 0.);   // each band its own step sideways
    float moon = smoothstep(R + 2.4, R - 2.4, length(qs)) * smoothstep(R*.87 - 2.4, R*.87 + 2.4, length(qs - R*vec2(.41, .33)));   // its shape, fitted to hers
    moon *= 1. - .5*smoothstep(.7, .84, n(vec2(q.y*.2 + q.x*.035, uT*.25)));   // a few thin, slightly tilted dark slits
    float wisp = smoothstep(.6, .88, n(vec2(q.x*.022 - uT*.05, q.y*.17))) * exp(-dot(q*vec2(.5, 1.), q*vec2(.5, 1.))/(R*R*2.2)) * (1. - moon);   // soft, drawn out sideways, close by   // soft, drawn out sideways
    vec3 M = mix(vec3(.75,.796,.784), vec3(.82,.74,.76), uRose);
    col = mix(col, M*(1. + .07*uHover), moon*.95*uNight);
    col += M * (wisp*.12 + glow*.2) * uNight;
  }
  o = vec4(col, 1);
}`;

// fixed paper grain + vignette (multiplied via alpha) and a few soft floating light specks (added)
const TOP_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uDpr, uT; out vec4 o;
${NOISE}${MODE}
void main(){
  vec2 px = gl_FragCoord.xy / uDpr;
  float grain = 1. - .03*n(vec2(px.x*.07, px.y*.45)) - .025*n(px*vec2(.02,.09)) - .018*h(floor(px));
  vec2 uv = gl_FragCoord.xy/(uRes*uDpr) - .5;
  float vig = mix(1., TONE(.84, .84, .975, .84), smoothstep(.45, 1.3, length(uv*2.)));
  float s = 0., uT = uT*.35;                 // specks drift slowly too
  for(float i=0.;i<11.;i++){
    vec2 sd = vec2(i, i*1.73);
    vec2 p = vec2(h(sd), h(sd+3.1))*uRes + vec2(uT*(3.+6.*h(sd+5.)), uT*(2.*h(sd+9.)-1.)*3.)
           + 14.*vec2(sin(uT*.21 + i), cos(uT*.17 + i*1.3));
    p = mod(p, uRes);
    float r = 1.4 + 2.2*h(sd+1.), d = length(px - p);
    s += (exp(-d*d/(r*r)) + .25*exp(-d*d/(r*r*9.))) * (.55 + .45*sin(uT*1.1 + i*2.3));
  }
  o = vec4(TONE(vec3(.95,.97,1.)*.2, vec3(.7,.8,1.)*.14, vec3(1.,.96,.94)*.2, vec3(1.,.84,.84)*.14)*s, grain*vig);
}`;

const KOI_VS = `#version 300 es
layout(location=0) in vec2 aPos; layout(location=1) in vec2 aUv; uniform vec2 uRes, uOff; out vec2 vUv;
void main(){ vUv=aUv; vec2 p=(aPos+uOff)/uRes*2.-1.; gl_Position=vec4(p.x,-p.y,0,1); }`;

const KOI_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex; uniform float uShadow, uBank, uSheen, uAlpha; in vec2 vUv; out vec4 o;
${MODE}
void main(){
#ifdef STREAM
  if(uShadow > .5){ o = vec4(.16,.24,.36,1.) * textureLod(uTex, vUv, 5.).a * .34 * uAlpha; return; }   // clear stream water: a firmer shadow
#else
  if(uShadow > .5){ o = vec4(.16,.24,.36,1.) * textureLod(uTex, vUv, 5.).a * .2 * uAlpha; return; }
#endif
  // ponytail: body ≈ ellipse left-of-centre for a nose-left image; fins/tail beyond it fade to 60% (40% see-through)
  float d = length((vUv - vec2(.36,.5)) / vec2(.30,.21));
  vec4 c = texture(uTex, vUv) * mix(1., .6, smoothstep(1., 2.1, d));
  c.rgb *= 1. + uBank*(vUv.y - .5)*.6;                                    // banking: one flank catches the light
  c.rgb *= TONE(vec3(1.), vec3(.74,.79,.9), vec3(1.), vec3(.8,.74,.84));   // by moonlight: a little dimmer and cooler
  // uSheen (a dark koi): by night a soft, cool moonlit sheen along its back and the edges of its fins, so it stays visible
  if (uSheen*uNight > 0.) {
    float a0 = texture(uTex, vUv).a, rim = clamp(a0 - textureLod(uTex, vUv, 3.).a, 0., 1.), back = smoothstep(.72, .97, textureLod(uTex, vUv, 5.).a);
    c.rgb = min(c.rgb + mix(vec3(.55,.68,.95), vec3(.92,.72,.84), uRose) * (rim*1.1 + back*.22) * c.a * uSheen*uNight, vec3(c.a));
  }
  o = c * uAlpha;
}`;

// a floating petal: one quad per petal, its shape drawn in the fragment shader (no images)
const PETAL_VS = `#version 300 es
layout(location=0) in vec2 aPos; uniform vec2 uRes, uC, uSize, uOff; uniform float uRot; out vec2 vL;
void main(){ vL = aPos; float c = cos(uRot), s = sin(uRot); vec2 q = aPos*uSize*1.25;
  vec2 p = (uC + uOff + vec2(c*q.x - s*q.y, s*q.x + c*q.y)) / uRes * 2. - 1.; gl_Position = vec4(p.x, -p.y, 0, 1); }`;
const PETAL_FS = `#version 300 es
precision mediump float;
uniform float uShadow, uAlpha, uTint, uPink; in vec2 vL; out vec4 o;
${MODE}
void main(){
  vec2 p = vL*1.25;                                         // petal space: rounded tip at +y, narrow base at −y, small notch in the tip
  float w = .62*(1. - .35*smoothstep(.2, -1., p.y));          // narrower toward the base
  float d = length(vec2(p.x/w, p.y));
  float notch = smoothstep(.22, .02, length(vec2(p.x*1.6, p.y - 1.)));
  float soft = uShadow > .5 ? .35 : .06;
  float a = smoothstep(1., 1. - soft, d) * (1. - notch);
  if(uShadow > .5){ o = vec4(TONE(vec3(.12,.2,.32), vec3(.01,.025,.06), vec3(.3,.16,.2), vec3(.05,.01,.04)), 1.) * a * TONE(.16, .35, .16, .35) * uAlpha; return; }   // darker than dark water by night
  // pearl white, with a very faint lavender-blue toward the edges and a soft pearly sheen; slightly translucent
  vec3 col = mix(vec3(.985, .98, .975), vec3(.86, .87, .96), smoothstep(.35, 1., d) * (.55 + uTint*.5));
  col += .025*sin(p.y*3. + p.x*2. + uTint*6.);                                                    // faint iridescent shift
  col *= 1. - .04*smoothstep(.3, 1., d) + .04*(1. - abs(p.x)*2.);                                // soft cupped shading
  // uPink (0 = pearl, as on the landing page): a lotus petal's blush, white at the round end, soft pink deepening toward the narrow end
  col = mix(col, vec3(.95, .6, .72), uPink * (.12 + .7*smoothstep(.5, -1.05, p.y)));
  col *= TONE(vec3(1.), vec3(.62,.67,.8), vec3(1.), vec3(.7,.6,.68));   // moonlit: dimmer than the text, so they pass under it as the koi do
  o = vec4(col, 1.) * a * TONE(.78, .7, .78, .7) * uAlpha;
}`;

// ---------- pictures: phone-sized on phones (pond/sm/: about as large as a phone shows them), full size elsewhere. Chosen once, at
// load; a page's <link rel=preload> for one uses the same test: media="(max-width: 699px)" for the small one ----------
// resolves once the page has first painted. The water's setup waits for it (its shaders always; /work's whole WebGL start), since that
// work can keep a slow phone from showing anything for a second or more: the words come first
export const painted = new Promise(done => {
  if (PerformanceObserver.supportedEntryTypes?.includes('paint'))
    new PerformanceObserver((_, o) => { o.disconnect(); done(); }).observe({ type: 'paint', buffered: true });
  else requestAnimationFrame(() => requestAnimationFrame(done));   // (no paint timing: two frames in)
  setTimeout(done, 5000);   // ponytail: safety net, so the water can never wait for ever on a paint entry that doesn't come
});
let didPaint = false;
painted.then(() => didPaint = true);

export const small = innerWidth < 700;
export const art = name => `/pond/${small ? 'sm/' : ''}${name}.webp`;

// ---------- modes ----------
const root = document.documentElement, reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const isNight = () => root.dataset.mode === 'night', isRose = () => root.hasAttribute('data-rose');
// switch (the page's colours follow in CSS) and remember it for the next visit
function setMode(night, rose) {
  root.dataset.mode = night ? 'night' : 'day'; root.toggleAttribute('data-rose', rose);
  try { localStorage['pond-mode'] = root.dataset.mode; localStorage['pond-rose'] = rose ? '1' : '0'; } catch {}
  for (const b of document.querySelectorAll('.pond-orb')) b.setAttribute('aria-label', night ? 'make it day' : 'make it night');
}

export function createPond(canvas, { stream = false } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return null; // ponytail: no WebGL2 → the page's CSS gradient shows instead
  // half-float render targets hold the ripple height field; without them the pond renders, just without ripples
  const simOK = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const W = () => innerWidth, H = () => innerHeight;
  // the fade between modes: 0 … 1 each, 2 s, eased; at once with reduced motion
  // (h: the glow of the sun or moon under the pointer, .35 s)
  const fade = { n: +isNight(), r: +isRose(), h: 0, t: performance.now() };
  let orbHover = false;
  function stepFade() {
    const now = performance.now(), dt = Math.min(.1, (now - fade.t) / 1000); fade.t = now;
    for (const [k, on, s] of [['n', isNight(), 2], ['r', isRose(), 2], ['h', orbHover, .35]])
      fade[k] = reduceMotion.matches ? +on : Math.min(1, Math.max(0, fade[k] + (on ? dt : -dt)/s));
    return dt;
  }
  const tone = p => { const e = x => x*x*(3 - 2*x); gl.uniform1f(p.u.uNight, e(fade.n)); gl.uniform1f(p.u.uRose, e(fade.r)); };
  // the sun's / moon's reflection, upper left (where the light comes from: the shadows fall down and right), and the button over it
  const orb = () => { const r = Math.min(40, Math.max(22, Math.min(W(), H())*.042)); return [Math.max(W()*.16, r + 34), H()*.21, r]; };
  const orbBtn = document.createElement('button');
  orbBtn.type = 'button'; orbBtn.className = 'pond-orb'; orbBtn.setAttribute('aria-label', isNight() ? 'make it day' : 'make it night');
  orbBtn.style.cssText = 'position: fixed; z-index: 1; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; -webkit-tap-highlight-color: transparent';
  orbBtn.addEventListener('click', () => setMode(!isNight(), isRose()));
  for (const [ev, on] of [['pointerenter', true], ['pointerleave', false], ['focus', true], ['blur', false]]) orbBtn.addEventListener(ev, () => orbHover = on);
  canvas.after(orbBtn);
  const view = { scroll: 0, path: [0, 0, 1, 0], halfW: 0 };   // stream pages only: page scroll + the stream's shape

  // the shaders never hold up the page's words: they are only handed to the GPU once the page has first painted (compiling them can
  // keep the GPU from showing anything else meanwhile), and compile in the background where the browser can
  // (KHR_parallel_shader_compile). Nothing is drawn until every program is linked (settle, below); then its uniforms are looked up.
  // A page's own programs (pond.program) join the same queue
  const par = gl.getExtension('KHR_parallel_shader_compile'), pending = [];
  function prog(vs, fs) {
    const r = { p: gl.createProgram(), u: {}, sh: null, vs, fs };
    pending.push(r);
    return r;
  }
  function submit(r) {
    r.sh = [[gl.VERTEX_SHADER, r.vs], [gl.FRAGMENT_SHADER, r.fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, stream ? src.replace('\n', '\n#define STREAM\n') : src); gl.compileShader(s);
      gl.attachShader(r.p, s); return s;
    });
    gl.linkProgram(r.p);
  }
  function settle() {
    if (!pending.length) return true;
    if (!didPaint) return false;
    for (const r of pending) if (!r.sh) submit(r);
    if (par && !pending.every(r => gl.getProgramParameter(r.p, par.COMPLETION_STATUS_KHR))) return false;
    for (const { p, u, sh } of pending.splice(0)) {                 // all linked: asking costs nothing now
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + sh.map(s => gl.getShaderInfoLog(s)).join('\n'));
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); }
    }
    return true;
  }
  const floorP = prog(QUAD_VS, FLOOR_FS), simP = prog(QUAD_VS, SIM_FS), waterP = prog(QUAD_VS, WATER_FS),
        topP = prog(QUAD_VS, TOP_FS), koiP = prog(KOI_VS, KOI_FS), petalP = prog(PETAL_VS, PETAL_FS);
  const petalQuad = gl.createVertexArray(); gl.bindVertexArray(petalQuad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const quad = gl.createVertexArray(); gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const drawQuad = () => { gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  function target(w, h, half, old) {
    if (old) { gl.deleteTexture(old.t); gl.deleteFramebuffer(old.f); }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }

  // ---------- koi bodies: a bending mesh carrying the koi image ----------
  const SEG = 48, ROWS = 7, VPR = SEG + 1;
  const idx = [];
  for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < SEG; i++) {
    const a = j*VPR + i, b = a + VPR; idx.push(a, b, a+1, a+1, b, b+1);
  }
  const ibo = gl.createBuffer();
  const aPosK = 0, aUvK = 1;                                          // (fixed in KOI_VS: asking the program would wait for its link)

  // gives koi k (the page's: where it is and how it moves: x, y, a, av, sp, bank, phase, burst) its GL body;
  // k.ready turns true once the image is in
  function koiBody(k, src, onReady) {
    Object.assign(k, { ready: false, verts: new Float32Array(VPR*ROWS*4), vao: gl.createVertexArray(), vbo: gl.createBuffer(), tex: gl.createTexture() });
    gl.bindVertexArray(k.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, k.vbo); gl.bufferData(gl.ARRAY_BUFFER, k.verts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPosK); gl.vertexAttribPointer(aPosK, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUvK);  gl.vertexAttribPointer(aUvK, 2, gl.FLOAT, false, 16, 8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    const img = new Image();
    img.onload = () => {
      k.ar = img.naturalHeight / img.naturalWidth;     // size comes from the image, so files can be swapped freely
      gl.bindTexture(gl.TEXTURE_2D, k.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
      k.ready = true; onReady?.(k);
    };
    img.src = src;
    return k;
  }

  // spine integrated nose→tail; wave travels head→tail and grows toward it, fins flutter a beat later.
  // L, Hh: body length and height in css px; k.x/k.y are screen px
  function buildMesh(k, L, Hh) {
    const v = k.verts, ds = L / SEG, b = k.bank;
    k.L = L;
    const amp = (.3 + .2*Math.min(1, k.sp / (L*.2)) + .25*k.burst) * (k.beat ?? 1);   // k.beat: a page may calm the tail beat
    let px = k.x + Math.cos(k.a)*L*.38, py = k.y + Math.sin(k.a)*L*.38;
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const ang = (k.spine ? k.spine(u) : k.a - k.av * .7 * u) + amp * (.07 + .93*u*u) * Math.sin(k.phase - u*6.3);   // k.spine(u): the body's own line
      const c = Math.cos(ang), s = Math.sin(ang);
      if (i) { px -= c*ds; py -= s*ds; }
      if (i === Math.round(SEG*.16)) { k.ax = px; k.ay = py; k.nx = -s; k.ny = c; k.hh = Hh; }   // just behind the head
      for (let j = 0; j < ROWS; j++) {
        const vv = j / (ROWS - 1), side = (.5 - vv) * 2, e = Math.abs(side);
        const flutter = e*e * (.2 + u) * Hh * .1 * Math.sin(k.phase*1.25 - u*7 - 1.4);   // delayed fin flutter
        // banking: body narrows and slides outward, the outer flank spreads, the inner one tucks
        const off = side * Hh * .5 * (1 - .22*Math.abs(b)) * (1 + b*side*.28) + flutter + b * Hh * .07;
        const o = (j*VPR + i) * 4;
        v[o] = px - s*off; v[o+1] = py + c*off; v[o+2] = u; v[o+3] = vv;
      }
    }
    k.tailX = px; k.tailY = py;
  }

  // ---------- ripples: drops queued in css px (y up), applied on the next sim step ----------
  // each impulse is a segment (ax,ay)→(bx,by) with radius r and strength s; a point when a == b
  let drops = [];
  const addLine = (ax, ay, bx, by, r, s) => { if (drops.length < 24*6) drops.push(ax, H() - ay, bx, H() - by, r, s); };
  const addDrop = (x, y, r, s) => addLine(x, y, x, y, r, s);

  // ---------- render targets ----------
  // a scrolling page paints its floor two screens tall and slides through it, repainting every half screen
  let dpr = 1, floorT, sceneT, fishT, simA, simB, sw = 1, sh = 1, floorS0 = 0, floorDue = true;
  // resolution: at most 1.5 device px per css px (phones: half their own), at most PIXELS in all (big and high-density screens),
  // times the quality level (run, below: lighter if the frame rate drops)
  const PIXELS = 4.5e6, LEVELS = [1, .8, .64];
  let level = 0;
  function paintFloor(s0) {
    floorS0 = s0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, floorT.f); gl.viewport(0, 0, floorT.w, floorT.h);
    gl.useProgram(floorP.p); gl.uniform2f(floorP.u.uRes, W(), stream ? floorT.h / dpr : H()); gl.uniform1f(floorP.u.uDpr, dpr);
    if (stream) gl.uniform1f(floorP.u.uScroll, s0);
    drawQuad();
  }
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(PIXELS / (W()*H()))) * LEVELS[level];   // ponytail: raise 1.5 if koi look soft on retina
    const cw = Math.round(W()*dpr), ch = Math.round(H()*dpr);
    canvas.width = cw; canvas.height = ch;
    const [ox, oy, or] = orb();
    Object.assign(orbBtn.style, { left: `${ox - or*1.3}px`, top: `${oy - or*1.3}px`, width: `${or*2.6}px`, height: `${or*2.6}px` });
    floorT = target(cw, stream ? ch*2 : ch, false, floorT); sceneT = target(cw, ch, false, sceneT); fishT = target(cw, ch, false, fishT);
    sw = simOK ? Math.ceil(W()/3) : 1; sh = simOK ? Math.ceil(H()/3) : 1;   // one ripple cell = 3 css px
    simA = target(sw, sh, simOK, simA); simB = target(sw, sh, simOK, simB);
    floorDue = true;                                                   // painted on the next frame the programs are ready
  }
  addEventListener('resize', resize); resize();

  const bufA = new Float32Array(96), bufB = new Float32Array(96);
  let shiftAcc = 0, lastScroll = view.scroll;
  function simStep() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, simB.f); gl.viewport(0, 0, sw, sh);
    gl.useProgram(simP.p);
    gl.bindTexture(gl.TEXTURE_2D, simA.t); gl.uniform1i(simP.u.uS, 0);
    gl.uniform2f(simP.u.uTexel, 1/sw, 1/sh); gl.uniform2f(simP.u.uCss, sw*3, sh*3);
    if (stream) { const cells = Math.trunc(shiftAcc / 3); shiftAcc -= cells*3; gl.uniform1f(simP.u.uShift, cells); }
    gl.uniform1i(simP.u.uN, drops.length / 6);
    if (drops.length) {
      for (let i = 0; i < drops.length / 6; i++) { bufA.set(drops.slice(i*6, i*6 + 4), i*4); bufB.set(drops.slice(i*6 + 4, i*6 + 6), i*4); }
      gl.uniform4fv(simP.u.uDA, bufA); gl.uniform4fv(simP.u.uDB, bufB); drops = [];
    }
    drawQuad();
    [simA, simB] = [simB, simA];
  }

  // ---------- one frame of water: ripples step, floor + koi shadows, koi, then the surface over it all ----------
  let acc = 0;
  // under (optional): a page's own shadows for the floor, drawn after the koi's, so the water bends them the same way; it is given
  // a function that binds the floor again (it may draw elsewhere first) and must leave TEXTURE0 active and the blend equation ADD
  // floor (optional): a page's own things lying on the floor (stones, moss), drawn into it before every shadow (premultiplied, TEXTURE0)
  // (returns false, drawing nothing, until the shaders are ready: the page's own gradient shows until then)
  function drawWater(dt, T, order, under, floor) {
    const fdt = stepFade();
    if (!settle()) return false;
    gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
    if (floorDue) { floorDue = false; paintFloor(stream ? view.scroll - H()/2 : 0); }
    let fy = 0;
    if (stream) {
      shiftAcc += view.scroll - lastScroll; lastScroll = view.scroll;
      if (view.scroll < floorS0 || view.scroll > floorS0 + H()) paintFloor(view.scroll - H()/2);
      fy = Math.max(0, floorT.h - sceneT.h - Math.round((view.scroll - floorS0) * dpr));
    }
    if (simOK) { for (acc += dt; acc >= 1/60; acc -= 1/60) simStep(); if (acc > .1) acc = 0; }   // fixed 60 Hz steps
    else drops = [];

    // scene = floor + koi shadows; the koi go on their own layer (fishT), bent less by the water than the floor
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, floorT.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneT.f);
    gl.blitFramebuffer(0, fy, sceneT.w, fy + sceneT.h, 0, 0, sceneT.w, sceneT.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fishT.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (floor) { gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.f); gl.viewport(0, 0, sceneT.w, sceneT.h); floor(); }
    gl.useProgram(koiP.p); gl.uniform2f(koiP.u.uRes, W(), H()); gl.uniform1i(koiP.u.uTex, 0); tone(koiP);
    for (const k of order) k.seen = reduceMotion.matches ? 1 : Math.min(1, (k.seen || 0) + fdt/.9);   // a koi fades in as it first shows
    for (const pass of [1, 0]) for (const k of order) {     // soft shadows on the floor first, then the koi
      gl.bindFramebuffer(gl.FRAMEBUFFER, pass ? sceneT.f : fishT.f); gl.viewport(0, 0, sceneT.w, sceneT.h);
      gl.bindVertexArray(k.vao); gl.bindBuffer(gl.ARRAY_BUFFER, k.vbo);
      if (pass) gl.bufferSubData(gl.ARRAY_BUFFER, 0, k.verts);
      gl.bindTexture(gl.TEXTURE_2D, k.tex);
      gl.uniform1f(koiP.u.uShadow, pass); gl.uniform1f(koiP.u.uBank, k.bank); gl.uniform1f(koiP.u.uSheen, k.sheen || 0);   // k.sheen: a dark koi
      gl.uniform1f(koiP.u.uAlpha, (k.alpha ?? 1) * k.seen*k.seen*(3 - 2*k.seen));                                          // k.alpha: a page may fade it (and its shadow)
      gl.uniform2f(koiP.u.uOff, pass ? k.L*.05 : 0, pass ? k.L*.085 : 0);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    }
    if (under) under(() => { gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.f); gl.viewport(0, 0, sceneT.w, sceneT.h); });

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(waterP.p);
    gl.bindTexture(gl.TEXTURE_2D, sceneT.t); gl.uniform1i(waterP.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, simA.t); gl.uniform1i(waterP.u.uSim, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, fishT.t); gl.uniform1i(waterP.u.uFish, 2);
    gl.uniform2f(waterP.u.uRes, W(), H()); gl.uniform2f(waterP.u.uSimTexel, 1/sw, 1/sh);
    gl.uniform1f(waterP.u.uDpr, dpr); gl.uniform1f(waterP.u.uT, T); tone(waterP);
    const [ox, oy, or] = orb(); gl.uniform3f(waterP.u.uOrb, ox, H() - oy, or); gl.uniform1f(waterP.u.uHover, fade.h*fade.h*(3 - 2*fade.h));
    if (stream) {
      gl.uniform1f(waterP.u.uScroll, view.scroll); gl.uniform1f(waterP.u.uHalfW, view.halfW);
      gl.uniform4f(waterP.u.uPath, ...view.path);
    }
    drawQuad();
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }

  // pearl petals floating on the surface: { x, y, rot, size, tint } in screen px (offY shifts them all, for scrolling)
  function drawPetals(petals, offY = 0) {
    if (pending.length) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(petalP.p); gl.bindVertexArray(petalQuad);
    gl.uniform2f(petalP.u.uRes, W(), H()); gl.uniform1f(petalP.u.uAlpha, 1); tone(petalP);
    for (const pass of [1, 0]) for (const q of petals) {          // soft shadow on the water first, then the petal
      gl.uniform1f(petalP.u.uShadow, pass); gl.uniform1f(petalP.u.uTint, q.tint); gl.uniform1f(petalP.u.uPink, q.pink || 0);
      gl.uniform2f(petalP.u.uC, q.x, q.y); gl.uniform2f(petalP.u.uSize, q.size, q.size); gl.uniform1f(petalP.u.uRot, q.rot);
      gl.uniform2f(petalP.u.uOff, pass ? 3 : 0, (pass ? 5 : 0) + offY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // paper grain, vignette and floating light specks, over everything
  function drawTop(T) {
    if (pending.length) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA);        // dst × grain × vignette + specks
    gl.useProgram(topP.p); gl.uniform2f(topP.u.uRes, W(), H()); gl.uniform1f(topP.u.uDpr, dpr); gl.uniform1f(topP.u.uT, T); tone(topP);
    drawQuad();
    if (!shown) shown = canvas.classList.add('on') ?? true;           // the first whole frame: the water fades in (/pond/mode.css)
  }
  let shown = false;

  // the page's frame, on every animation frame while the tab is visible and the canvas on screen (paused otherwise). It watches the
  // frame rate once the water is up: under ~45 fps over 2 s, a lighter quality level (fewer pixels; LEVELS), down to the last
  function run(frame) {
    let id = 0, onScreen = true, last = 0, sum = 0, n = 0, warm = true;
    const go = () => {
      const on = onScreen && !document.hidden;
      if (on && !id) { last = 0; id = requestAnimationFrame(tick); }    // (resuming: the time away is no frame)
      if (!on && id) { cancelAnimationFrame(id); id = 0; }
    };
    const tick = now => {
      const gap = last ? now - last : 0; last = now;
      if (gap && !pending.length && level < LEVELS.length - 1) {
        sum += gap; n++;
        if (sum > 2000) {
          if (!warm && sum/n > 1000/45) { level++; resize(); }           // (the first 2 s, as pictures come in, don't count)
          warm = false; sum = n = 0;
        }
      }
      frame(now);
      id = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', go);
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; go(); }).observe(canvas);
    go();
  }
  // program(vs, fs): a page's own, compiled with the pond's (its uniforms, in .u, are there once ready())
  const ready = () => !pending.length;

  const toggleRose = () => setMode(isNight(), !isRose());       // the second secret (a tap on a lotus, on /work)
  // the ripple height field (R = height, y up, one texel per 3 css px), for a page's own things on the surface to ripple with
  // the water (the heading's reflection on /about)
  const ripples = () => simA.t;
  return { gl, view, koiBody, buildMesh, addLine, addDrop, drawWater, drawPetals, drawTop, toggleRose, ripples, run, program: prog, ready };
}
