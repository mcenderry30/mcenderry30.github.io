'use strict';
/* Live wallpapers, drawn by the graphics chip. b = bass, m = middle, h = treble, k = beat; all 0 to 1. */
const HEAD = `precision highp float;uniform vec2 r;uniform float t,b,m,h,k;
#define PI 3.14159265
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+17.;a*=.5;}return s;}
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
float seg(vec2 p,vec2 a,vec2 q){vec2 d=q-a,e=p-a;return length(e-d*clamp(dot(e,d)/dot(d,d),0.,1.));}
`, TAIL = `void main(){vec2 u=(gl_FragCoord.xy*2.-r)/min(r.x,r.y);vec3 c=scene(u);c+=(hash(gl_FragCoord.xy+fract(t))-.5)*.015;gl_FragColor=vec4(pow(max(c,0.),vec3(.95)),1.);}`;
const WALLS = {
  plasma: { name: 'Plasma', tint: '#2a0f3a', lamp: '#ffc24d', glsl: `vec3 scene(vec2 u){vec2 p=u*1.15;float T=t*.32;
for(int i=1;i<7;i++){float n=float(i);p.x+=(.62+b*.18)/n*sin(n*p.y+T+n*.7);p.y+=(.58+b*.14)/n*cos(n*p.x+T*1.2+n*1.3);}
float a=.5+.5*sin(p.x*1.3+p.y),d=.5+.5*sin(p.y*1.7-T*1.4),e=pow(abs(sin(p.x*1.6+p.y*1.1+T)),5.+6.*(1.-h));
vec3 c=mix(vec3(.12,.06,.42),vec3(.96,.18,.42),a);c=mix(c,vec3(1.,.58,.16),d*d*.85);c=mix(c,vec3(.05,.55,.78),smoothstep(.55,1.,(1.-a)*(.4+.8*d)));
return c*(.62+.3*k)+e*vec3(1.,.72,.5)*(.16+.35*m);}` },
  dance: { name: 'Plasma dance', tint: '#081d3f', lamp: '#7df0c8', glsl: `vec3 scene(vec2 u){float f=0.,sw=.0001;vec3 c=vec3(0);float T=t*.55;
for(int i=0;i<9;i++){float n=float(i),a=T*(.5+.09*n)+n*2.4;vec2 q=vec2(sin(a*1.1+n)*(1.05+.25*sin(n)),cos(a*.9+n*1.7)*.8+.22*abs(sin(t*2.6+n))*(.35+b));
float w=(.11+.035*sin(n*3.)+.07*b+.05*k)/max(dot(u-q,u-q),.004);f+=w;float ww=w*w*w;sw+=ww;c+=ww*(.55+.5*cos(vec3(0.,2.1,4.2)+n*.72+T*.4));}
c/=max(sw,.001);float s=smoothstep(2.05,2.25,f),g=smoothstep(.7,2.05,f)-s,rim=smoothstep(2.05,2.3,f)-smoothstep(2.3,3.6,f),core=smoothstep(2.6,9.,f);
vec3 o=mix(vec3(.02,.06,.17),vec3(.05,.16,.33),.5+.5*u.y)+c*g*.5;return mix(o,c*(.6+.35*k)+core*.28,s)+rim*(c*.5+.12)*(.7+.6*h);}` },
  ribbons: { name: 'Ribbons', tint: '#0c2a55', lamp: '#ffd23f', glsl: `vec3 pal(float x){return x<.33?mix(vec3(.04,.16,.45),vec3(.05,.48,.78),x*3.):x<.66?mix(vec3(.05,.48,.78),vec3(1.,.45,.38),(x-.33)*3.):mix(vec3(1.,.45,.38),vec3(1.,.82,.42),(x-.66)*3.);}
vec3 scene(vec2 u){u*=rot(-.32);vec3 c=mix(vec3(.02,.09,.28),vec3(.04,.26,.5),.5+.4*u.y);float T=t*.22;
for(int i=0;i<8;i++){float n=float(i),y=1.25-n*.36+.34*sin(u.x*(.9+.07*n)+T*(1.+.13*n)+n*1.1)+.13*sin(u.x*2.3-T*1.7+n*2.)+(.1*b+.05*k)*sin(u.x*3.+n+t*1.5);
float d=y-u.y;float e=smoothstep(0.,.012,d);vec3 q=pal(n/7.);q*=.72+.42*exp(-d*3.2)+.1*sin(u.x*2.+n+T*2.);c=mix(c*(1.-.45*exp(-max(-d,0.)*7.)),q,e);}
return c*(.78+.12*m);}` },
  aurora: { name: 'Aurora', tint: '#062a33', lamp: '#8dffb0', glsl: `vec3 scene(vec2 u){float y=u.y*.5+.5;vec3 c=mix(vec3(.02,.1,.16),vec3(.01,.02,.1),y);
vec2 g=floor((u+4.)*22.),st=fract((u+4.)*22.)-.5;float s=hash(g);st-=(vec2(hash(g+3.),hash(g+7.))-.5)*.6;c+=step(.93,s)*smoothstep(.11,.02,length(st))*(.55+.45*sin(t*(1.+30.*(s-.93))+s*900.))*vec3(.6,.7,.8)*smoothstep(.2,.7,y);
for(int i=0;i<4;i++){float n=float(i),x=u.x*(.8+.18*n)+n*3.1;float w=fbm(vec2(x*1.1+t*.07,n+t*.05)),base=-.35+.28*n+(w-.5)*1.3+.1*sin(x*2.+t*.3);
float d=u.y-base;float ray=.45+.85*pow(noise(vec2(x*9.+t*.5,n*7.)),2.)+.5*h*noise(vec2(x*24.-t*2.,n));float v=smoothstep(-.03,.07,d)*exp(-d*(1.9-.7*b));
c+=v*ray*mix(vec3(.08,.95,.55),mix(vec3(.1,.5,.95),vec3(.85,.2,.65),n/3.),clamp(d*1.3+.12*n,0.,1.))*(.42+.3*k);}
float hill=-.78+.13*sin(u.x*1.7+1.)+.07*sin(u.x*4.1)+.03*noise(vec2(u.x*14.,1.));return mix(c,vec3(.004,.03,.045),smoothstep(.01,-.01,u.y-hill));}` },
  tunnel: { name: 'Neon tunnel', tint: '#1b0b3d', lamp: '#5fe8ff', glsl: `vec3 scene(vec2 u){u+=.22*vec2(sin(t*.4),cos(t*.33));u*=rot(t*.06);float a=atan(u.y,u.x),d=pow(pow(abs(u.x),4.)+pow(abs(u.y),4.),.25)+.001,z=.55/d+t*.75;
vec2 g=vec2(z*2.,(a/PI+z*.05)*8.);vec2 q=abs(fract(g)-.5);float l=smoothstep(.44,.5,q.x)+smoothstep(.42,.5,q.y);float n=hash(mod(floor(g),vec2(64.,16.)));
vec3 e=.55+.45*cos(vec3(0.,1.9,3.6)+floor(g.x)*.5+floor(g.y)*.9+t*.3);float fog=smoothstep(.03,.75,d);
vec3 c=vec3(.03,.015,.1)+e*l*(.55+.5*k)+e*smoothstep(.45,1.,n)*(.22+.55*b)*(1.-l)*(1.1-1.6*max(q.x,q.y));return c*fog+vec3(1.,.45,.7)*exp(-d*7.)*(.3+.6*b);}` },
  floor: { name: 'Dance floor', tint: '#33102b', lamp: '#ffcf4a', glsl: `float man(vec2 p,float s,float T){float q=T*PI+s*2.,j=.05*abs(sin(q)),w=sin(q);p.y-=j;p.x-=.05*w;vec2 hip=vec2(.03*w,-.05),ch=vec2(-.02*w,.27);
float d=length(p-vec2(-.03*w,.45))-.075;d=min(d,seg(p,hip,ch)-mix(.07,.1,clamp((p.y+.05)/.32,0.,1.)));d=min(d,seg(p,ch,vec2(-.03*w,.4))-.03);
vec2 kl=vec2(-.11,-.27+.04*w),kr=vec2(.11,-.27-.04*w);d=min(d,min(seg(p,hip,kl),seg(p,kl,vec2(-.13+.05*w,-.52-j)))-.046);d=min(d,min(seg(p,hip,kr),seg(p,kr,vec2(.13+.05*w,-.52-j)))-.046);
float up=.5+.5*sin(q*.5+s*3.);vec2 el=vec2(-.18,mix(.12,.36,up)),er=vec2(.18,mix(.36,.14,up));vec2 sh=ch-vec2(0.,.02);
d=min(d,min(seg(p,sh,el),seg(p,el,vec2(-.2-.07*w,mix(.02,.6,up))))-.027);d=min(d,min(seg(p,sh,er),seg(p,er,vec2(.2-.07*w,mix(.6,.03,up))))-.027);return d;}
vec3 scene(vec2 u){float hz=-.12;vec3 c=mix(vec3(.3,.04,.2),vec3(.05,.02,.12),smoothstep(-.1,1.1,u.y));
for(int i=0;i<5;i++){float n=float(i);vec2 o=vec2((n-2.)*.55,1.25),q=(u-o)*rot(.55*sin(t*(.5+.1*n)+n*1.7));float w=smoothstep(.02-.2*q.y,0.,abs(q.x))*step(q.y,0.);c+=w*(.5+.5*cos(vec3(0.,2.,4.)+n*1.25+t*.35))*(.2+.25*b+.15*k)*exp(q.y*.35);}
if(u.y<hz){float z=.5/(hz-u.y+.03);vec2 g=vec2(u.x*z*1.25,z*1.6+t*.12);vec2 f=abs(fract(g)-.5);float s=hash(floor(g)+floor(t*2.)*.37);vec3 e=.55+.45*cos(vec3(0.,2.1,4.)+s*6.3);
c=mix(e*(.12+.75*smoothstep(.45,1.,s)*(.5+.5*b+.3*k)),vec3(.02,.01,.04),smoothstep(.43,.48,max(f.x,f.y)))*smoothstep(12.,1.5,z);}
c+=vec3(1.,.42,.25)*exp(-4.*abs(u.y-hz))*(.2+.25*k);float T=t*1.85;
for(int i=0;i<7;i++){float n=float(i),z=mod(n,2.)<.5?1.:.78;vec2 p=(u-vec2((n-3.)*.52+.06*sin(n*5.),mod(n,2.)<.5?-.42:-.2))/z;if(abs(p.x)<.36&&p.y<.75&&p.y>-.62){float d=man(p,n*1.37,T);
c=mix(c+smoothstep(.05,0.,d)*vec3(1.,.5,.3)*.55,vec3(.03,.008,.03),smoothstep(.008,-.004,d));}}return c;}` },
  curtain: { name: 'Curtain', tint: '#3a0a1c', lamp: '#ffd63d' }, ball: { name: 'Mirror ball', tint: '#06343a', lamp: '#ffd63d' }, plain: { name: 'Plain', tint: '#0b2f36', lamp: '#ffd63d' }, own: { name: 'My picture or video', tint: '#17232b', lamp: '#ffd63d' },
};
const Live = {
  gl: null, progs: {}, scale: 0.6, slow: 0, at: 0, t: Math.random() * 60, lv: [0, 0, 0, 0], failed: false,
  start(cv) {
    this.cv = cv; try { this.gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'default' }); } catch { } if (!this.gl) { this.failed = true; return; }
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.progs = {}; this.lost = true; }); cv.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); }); this.setup();
  },
  setup() { const g = this.gl; g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); },
  prog(id) {
    if (this.progs[id] !== undefined) return this.progs[id]; const g = this.gl, mk = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.warn(id, g.getShaderInfoLog(s)); return null; } return s; };
    const v = mk(g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'), f = mk(g.FRAGMENT_SHADER, HEAD + WALLS[id].glsl + TAIL); if (!v || !f) return this.progs[id] = null;
    const p = g.createProgram(); g.attachShader(p, v); g.attachShader(p, f); g.bindAttribLocation(p, 0, 'a'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) return this.progs[id] = null;
    return this.progs[id] = { p, u: Object.fromEntries(['r', 't', 'b', 'm', 'h', 'k'].map(n => [n, g.getUniformLocation(p, n)])) };
  },
  /* returns false if this wallpaper cannot be drawn here */
  draw(id, now, sound, still, every = 0) {
    if (this.failed) return false; if (this.lost) return true; const P = this.prog(id); if (!P) return false; const g = this.gl, cv = this.cv, gap = now - this.at; if (gap < (this.half ? 30 : 14)) return true; this.at = now;
    // Keep it smooth: draw fewer pixels, then fewer frames, if the phone is struggling.
    if (gap < 400 && !every) { this.slow = this.slow * 0.95 + gap * 0.05; if (this.slow > 27 && !this.half) { if (this.scale > 0.3) this.scale *= 0.85; else this.half = true; this.slow = 16; } }
    const W = Math.min(1100, cv.clientWidth * this.scale) | 0, H = W * cv.clientHeight / Math.max(1, cv.clientWidth) | 0; if (W < 2 || H < 2) return true; if (Math.abs(cv.width - W) > 1 || Math.abs(cv.height - H) > 1) { cv.width = W; cv.height = H; }
    const L = this.lv; sound.forEach((v, i) => { L[i] += (v - L[i]) * (v > L[i] ? 0.4 : 0.09); }); if (!still) this.t += Math.min(0.1, gap / 1000) * (1 + L[0] * 0.5);
    g.viewport(0, 0, cv.width, cv.height); g.useProgram(P.p); g.uniform2f(P.u.r, cv.width, cv.height); g.uniform1f(P.u.t, this.t); ['b', 'm', 'h', 'k'].forEach((n, i) => g.uniform1f(P.u[n], L[i])); g.drawArrays(g.TRIANGLES, 0, 3); return true;
  },
};
