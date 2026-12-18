/* Picture filters, run on the graphics chip.
   Smooth:  edge-preserving (bilateral) blur, two passes at the video's own size.
   Upscale: edge-following resize to screen size, then contrast-aware sharpening. Both steps follow
            AMD FidelityFX Super Resolution 1.0 (MIT licence, see licences.txt). */
(function (root) {
  'use strict';
  var HEAD = 'precision highp float;varying vec2 uv;uniform sampler2D img;uniform vec2 size;';
  var VERT = 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  var COPY = HEAD + 'void main(){gl_FragColor=vec4(texture2D(img,uv).rgb,1.);}';
  var SMOOTH = HEAD + 'uniform vec2 dir;uniform float range;void main(){' +
    'vec3 c=texture2D(img,uv).rgb,sum=c;float all=1.;' +
    'for(int i=1;i<=4;i++){float d=float(i);float near=exp(-d*d/8.);for(int s=0;s<2;s++){' +
    'vec3 t=texture2D(img,uv+dir*(s==0?d:-d)/size).rgb;vec3 k=t-c;float w=near*exp(-dot(k,k)/(2.*range*range));sum+=t*w;all+=w;}}' +
    'gl_FragColor=vec4(sum/all,1.);}';
  var RESIZE = HEAD + 'vec2 dr;vec2 ln;float lob,clp;vec3 acc;float aw;vec2 base,f;' +
    'vec3 at(float x,float y){return texture2D(img,(base+vec2(x,y)+.5)/size).rgb;}' +
    'float lu(vec3 c){return c.b*.5+c.r*.5+c.g;}' +
    'void look(inout vec2 d,inout float l,float w,float a,float b,float c,float e,float g){' +
    'float m=max(abs(e-c),abs(c-b)),x=e-b;d.x+=x*w;float q=clamp(abs(x)/max(m,1e-5),0.,1.);l+=q*q*w;' +
    'm=max(abs(g-c),abs(c-a));x=g-a;d.y+=x*w;q=clamp(abs(x)/max(m,1e-5),0.,1.);l+=q*q*w;}' +
    'void tap(float x,float y,vec3 c){vec2 o=vec2(x,y)-f;vec2 v=vec2(dot(o,dr),dot(o,vec2(-dr.y,dr.x)))*ln;' +
    'float d2=min(dot(v,v),clp);float B=.4*d2-1.,A=lob*d2-1.;B*=B;A*=A;B=1.5625*B-.5625;float w=A*B;acc+=c*w;aw+=w;}' +
    'void main(){vec2 p=uv*size-.5;base=floor(p);f=p-base;' +
    'vec3 b=at(0.,-1.),c=at(1.,-1.),e=at(-1.,0.),F=at(0.,0.),g=at(1.,0.),h=at(2.,0.),i=at(-1.,1.),j=at(0.,1.),k=at(1.,1.),l=at(2.,1.),n=at(0.,2.),o=at(1.,2.);' +
    'float bL=lu(b),cL=lu(c),eL=lu(e),fL=lu(F),gL=lu(g),hL=lu(h),iL=lu(i),jL=lu(j),kL=lu(k),lL=lu(l),nL=lu(n),oL=lu(o);' +
    'vec2 d=vec2(0.);float len=0.;' +
    'look(d,len,(1.-f.x)*(1.-f.y),bL,eL,fL,gL,jL);look(d,len,f.x*(1.-f.y),cL,fL,gL,hL,kL);' +
    'look(d,len,(1.-f.x)*f.y,fL,iL,jL,kL,nL);look(d,len,f.x*f.y,gL,jL,kL,lL,oL);' +
    'float r=dot(d,d);dr=r<3e-5?vec2(1.,0.):d/sqrt(r);len*=.5;len*=len;' +
    'float st=1./max(abs(dr.x),abs(dr.y));ln=vec2(1.+(st-1.)*len,1.-.5*len);lob=.5-.29*len;clp=1./lob;acc=vec3(0.);aw=0.;' +
    'tap(0.,-1.,b);tap(1.,-1.,c);tap(-1.,0.,e);tap(0.,0.,F);tap(1.,0.,g);tap(2.,0.,h);tap(-1.,1.,i);tap(0.,1.,j);tap(1.,1.,k);tap(2.,1.,l);tap(0.,2.,n);tap(1.,2.,o);' +
    'vec3 lo=min(min(F,g),min(j,k)),hi=max(max(F,g),max(j,k));gl_FragColor=vec4(clamp(acc/aw,lo,hi),1.);}';
  var SHARPEN = HEAD + 'uniform float amount;void main(){vec2 s=1./size;' +
    'vec3 e=texture2D(img,uv).rgb,b=texture2D(img,uv-vec2(0.,s.y)).rgb,d=texture2D(img,uv-vec2(s.x,0.)).rgb,f=texture2D(img,uv+vec2(s.x,0.)).rgb,h=texture2D(img,uv+vec2(0.,s.y)).rgb;' +
    'vec3 lo=min(min(b,d),min(f,h)),hi=max(max(b,d),max(f,h));' +
    'vec3 x=min(lo,e)/max(4.*hi,vec3(1e-4)),y=(1.-max(hi,e))/min(4.*lo-4.,vec3(-1e-4));' +
    'vec3 q=max(-x,y);float w=max(-.1875,min(max(q.r,max(q.g,q.b)),0.))*amount;' +
    'gl_FragColor=vec4(clamp((w*(b+d+f+h)+e)/(4.*w+1.),0.,1.),1.);}';

  var RANGE = [0, 0.06, 0.13], AMOUNT = [0, 0.75, 1];

  function Picture(video, canvas) {
    var gl = null, prog = {}, tex, steps = [], dead = false, pixels = 2600000;

    function shader(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    }
    function program(name, frag) {
      var p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag));
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
      var u = {};
      ['img', 'size', 'dir', 'range', 'amount'].forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
      prog[name] = { p: p, u: u };
    }
    function texture() {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]
        .forEach(function (o) { gl.texParameteri(gl.TEXTURE_2D, o[0], o[1]); });
      return t;
    }
    function start() {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('no webgl');
      program('copy', COPY); program('smooth', SMOOTH); program('resize', RESIZE); program('sharpen', SHARPEN);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      tex = texture(); steps = [0, 1, 2].map(function () { return { t: texture(), f: gl.createFramebuffer(), w: 0, h: 0 }; });
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    }
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); dead = true; });

    function target(i, w, h) {
      var s = steps[i];
      if (s.w !== w || s.h !== h) {
        gl.bindTexture(gl.TEXTURE_2D, s.t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.t, 0);
        s.w = w; s.h = h;
      }
      return s;
    }
    function pass(name, from, w, h, to, set) {          // w,h: size of the picture being read
      var q = prog[name];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null);
      gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
      gl.useProgram(q.p); gl.bindTexture(gl.TEXTURE_2D, from);
      gl.uniform1i(q.u.img, 0); gl.uniform2f(q.u.size, w, h);
      if (set) set(q.u);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    /* Returns 'ok', 'wait' (no frame yet), 'blocked' (the source forbids reading its picture) or 'unsupported'. */
    this.draw = function (smooth, upscale, compare) {
      if (dead) return 'unsupported';
      var w = video.videoWidth, h = video.videoHeight;
      if (!w || !h || video.readyState < 2) return 'wait';
      if (!gl) { try { start(); } catch (e) { dead = true; return 'unsupported'; } }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); } catch (e) { return 'blocked'; }
      var W = w, H = h;
      if (upscale) {
        var box = video.getBoundingClientRect(), dpr = root.devicePixelRatio || 1;
        var fit = Math.max(box.width * dpr / w, box.height * dpr / h);
        fit = Math.max(1, Math.min(fit, 4, Math.sqrt(pixels / (w * h))));
        W = Math.round(w * fit); H = Math.round(h * fit);
      }
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      var now = tex;
      if (smooth) {
        var range = function (x, y) { return function (u) { gl.uniform2f(u.dir, x, y); gl.uniform1f(u.range, RANGE[smooth]); }; };
        var a = target(0, w, h), b = target(1, w, h);
        pass('smooth', now, w, h, a, range(1, 0));
        pass('smooth', a.t, w, h, upscale ? b : null, range(0, 1));
        now = b.t;
      }
      if (upscale) {
        var big = target(2, W, H);
        pass('resize', now, w, h, big);
        pass('sharpen', big.t, W, H, null, function (u) { gl.uniform1f(u.amount, AMOUNT[upscale]); });
      }
      if (compare) {                                    // left half: the untouched picture
        gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, Math.floor(W / 2) - 1, H);
        pass('copy', tex, w, h, null);
        gl.scissor(Math.floor(W / 2) - 1, 0, 2, H); gl.clearColor(1, 0.71, 0.18, 1); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.SCISSOR_TEST);
      }
      return 'ok';
    };
    /* Called when the device can't keep up: draw fewer pixels next time. False once there is nothing left to save. */
    this.ease = function () { if (pixels < 700000) return false; pixels *= 0.6; return true; };
  }
  root.Picture = Picture;
})(this);
