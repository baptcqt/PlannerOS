// Matière « verre liquide » dessinée par le GPU (WebGL), sans bibliothèque.
// Pourquoi pas les dépôts « liquid glass » : ils déforment la page avec backdrop-filter: url(#svg), que Safari ignore.
// Ici chaque bulle est un champ de distance ; leur union adoucie (smin) les fait fusionner et se séparer comme des gouttes.

/** Bulles : 0 = bouton +, 1 = goutte du doigt, 2… = onglets */
export const BLOBS = 7;

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
uniform vec2 uRes;uniform float uDpr;uniform vec3 uB[${BLOBS}];uniform vec2 uNeck;uniform vec3 uAccent;uniform float uK;uniform vec2 uLight;uniform float uFade;
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float neck(vec2 p){ // filet de liquide entre le bouton et la goutte, qui s'amincit puis casse
  if(uNeck.x<=.5)return 1e4;
  vec2 a=uB[0].xy,b=uB[1].xy-a;float t=clamp(dot(p-a,b)/max(dot(b,b),1.),0.,1.);
  float r=mix(uNeck.x*1.7,uNeck.x,smoothstep(0.,.35,t));r=mix(r,uNeck.x*1.5,smoothstep(.7,1.,t));
  return length(p-a-b*t)-r;}
float field(vec2 p,out float hot){
  float d=1e4,cold=1e4,h=1e4;
  for(int i=0;i<${BLOBS};i++){float q=length(p-uB[i].xy)-uB[i].z;if(uB[i].z<.5)continue;if(i<2)h=min(h,q);else cold=smin(cold,q,uK);}
  h=smin(length(p-uB[0].xy)-uB[0].z,length(p-uB[1].xy)-max(uB[1].z,.01),uK*1.5);
  h=smin(h,neck(p),uK*1.2);
  d=smin(cold,h,uK);
  hot=smoothstep(3.,-3.,h-max(cold*.25,-2.)); // la couleur suit la goutte, bord fondu
  return d;}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;float hot,x;
  float d=field(p,hot);
  if(d>46.){gl_FragColor=vec4(0.);return;}
  vec2 g=vec2(field(p+vec2(.75,0.),x)-d,field(p+vec2(0.,.75),x)-d)/.75;g/=max(length(g),.001);
  float a=smoothstep(.6,-.6,d);
  float depth=clamp(-d/15.,0.,1.),slope=1.-depth;slope*=slope;
  float up=dot(g,uLight);
  // Verre : presque transparent au centre, plus dense au bord ; accent : liquide coloré
  vec3 glass=vec3(1.);float ga=.13+.13*slope+.06*max(up,0.)*(1.-depth);
  vec3 acc=uAccent*(1.+.22*up*slope)+vec3(.10)*slope*max(up,0.);float aa=.86;
  vec3 col=mix(glass*ga,acc*aa,hot);float al=mix(ga,aa,hot);
  // Reflet net des deux côtés, comme un vrai bord de verre, et lueur opposée à la lumière
  float edge=smoothstep(2.,.2,-d)*a,line=edge*(.16+.84*pow(abs(up),2.5))*(up>0.?1.:.62);
  float gloss=pow(max(up,0.),5.)*smoothstep(0.,.35,depth)*smoothstep(.85,.35,depth)*.30;
  float caustic=pow(max(-up,0.),2.)*slope*.22;
  float lum=clamp(line*.85+gloss+caustic,0.,1.);
  col+=vec3(lum)*(1.-al*.25);al=clamp(al+lum*.8,0.,1.);
  // Ombre douce portée autour
  float sh=.34*exp(-max(d-1.,0.)/11.)*smoothstep(46.,20.,d)*(1.-a);
  gl_FragColor=vec4(min(col,vec3(1.))*a,al*a+sh)*uFade;}`;

export interface GlassFrame {
  blobs: Float32Array;
  neck: number;
  k: number;
  light: [number, number];
  fade: number;
}
export interface Glass { resize: (w: number, h: number) => void; draw: (f: GlassFrame) => void; accent: (hex: string) => void; lost: () => boolean }

export function createGlass(canvas: HTMLCanvasElement): Glass | null {
  const opts: WebGLContextAttributes = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' };
  const gl = canvas.getContext('webgl', opts);
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('Verre liquide indisponible', gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const loc = { res: u('uRes'), dpr: u('uDpr'), b: u('uB[0]'), neck: u('uNeck'), accent: u('uAccent'), k: u('uK'), light: u('uLight'), fade: u('uFade') };
  return {
    resize(w, h) {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(loc.res, canvas.width, canvas.height);
      gl.uniform1f(loc.dpr, dpr);
    },
    accent(hex) {
      const n = parseInt(hex.slice(1), 16);
      gl.uniform3f(loc.accent, (n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
    },
    draw(f) {
      gl.uniform3fv(loc.b, f.blobs);
      gl.uniform2f(loc.neck, f.neck, 0);
      gl.uniform1f(loc.k, f.k);
      gl.uniform2f(loc.light, f.light[0], f.light[1]);
      gl.uniform1f(loc.fade, f.fade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    lost: () => gl.isContextLost(),
  };
}
