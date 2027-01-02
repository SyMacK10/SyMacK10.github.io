import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Patch } from '../combat/Ground';
import type { Game } from '../Game';

Effect.ShadersStore.groundVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec3 uv;
attribute vec4 color;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform vec2 fog;
varying vec2 vAt;
varying vec3 vWorld;
varying vec4 vWhat;
varying vec2 vMore;
varying float vClear;
void main(void) {
  vec3 p=position;
  float size=uv.z;
  if (normal.x<.5) p+=vec3(uv.x*size,.03,uv.y*size);
  else {
    vec3 eye=cameraPosition-position;
    vec3 right=normalize(vec3(eye.z,0.,-eye.x)+1e-5);
    p+=right*uv.x*size*.5+vec3(0.,(uv.y*.5+.5)*color.w,0.);
  }
  vec3 eye=cameraPosition-p;
  float away=length(eye);
  // A little nearer than it is: the kerb beside it would hide it, and the ground cut it off.
  gl_Position=viewProjection*vec4(p+eye/away*min(.35,away*.25),1.);
  vAt=uv.xy;
  vWorld=p;
  vWhat=vec4(normal.x,color.xyz);
  vMore=normal.yz;
  vClear=clamp((fog.y-away)/(fog.y-fog.x),0.,1.)*smoothstep(.3,1.6,away);
}`;

Effect.ShadersStore.groundFragmentShader = `
precision highp float;
uniform float time;
uniform vec3 sky;
uniform vec3 cameraPosition;
varying vec2 vAt;
varying vec3 vWorld;
varying vec4 vWhat;
varying vec2 vMore;
varying float vClear;
float hash(vec2 p) { p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p) {
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
}
float clouds(vec2 p) { return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15; }
vec3 heat(float h) { return vec3(smoothstep(0.,.55,h),smoothstep(.3,1.15,h)*.72,smoothstep(.85,1.5,h)*.5)*.9; }
float crackle(vec2 p,float w) {
  float a=abs(clouds(p+vec2(time*1.7,-time))-.5);
  float b=abs(clouds(p*1.7-vec2(time*1.3,time*2.1)+19.)-.5);
  return smoothstep(w,0.,a)+smoothstep(w*.7,0.,b)*.7;
}
void main(void) {
  float kind=vWhat.y,strength=vWhat.z*vClear,live=vWhat.w;
  vec4 c=vec4(0.);
  if (vWhat.x<.5) {
    float d=length(vAt);
    float edge=smoothstep(.98,.72,d+(clouds(vWorld.xz*1.1)-.5)*.5);
    if (kind<.5 || kind>3.5) {
      float h=clouds(vWorld.xz*2.6+vec2(time*.5,-time*.8));
      float glow=edge*smoothstep(.34,.86,h+(1.-d)*.12);
      c=vec4(heat(glow*.95)*.8+vec3(1.,.3,.06)*.2*smoothstep(1.,.1,d),edge*.55);
    } else if (kind<1.5) {
      vec3 eye=normalize(cameraPosition-vWorld);
      float graze=pow(1.-clamp(eye.y,0.,1.),3.);
      float t=time*1.4;
      float w=noise(vWorld.xz*1.5+vec2(t*.6,t*.4))-noise(vWorld.xz*1.3-vec2(t*.4,t*.6));
      float shine=smoothstep(.1,.6,abs(w))*.3;
      c=vec4((mix(vec3(.02,.1,.2),sky*vec3(.72,.92,1.1),.16+.5*graze)+shine*sky*vec3(.5,.8,1.))*edge*.82,edge*.82);
      float rim=edge*(1.-edge)*4.;
      c.rgb+=sky*rim*.16;
      if (live>.01) c.rgb+=vec3(.72,.86,1.)*crackle(vWorld.xz*1.3,.05)*edge*min(1.,live*2.);
    } else if (kind<2.5) {
      float g=smoothstep(1.,0.,d);
      c=vec4(vec3(.78,.88,1.)*crackle(vWorld.xz*1.6,.06)*edge+vec3(.3,.42,.8)*g*.4,edge*.25);
    } else c=vec4(vec3(.8,.84,.87)*edge*.22,edge*.22);
  } else {
    float seed=vMore.x,up=vAt.y*.5+.5;
    if (kind<.5 || kind>3.5) {
      float lick=clouds(vec2(vAt.x*1.7+seed*17.,up*2.6-time*(2.4+fract(seed*7.)))+seed*9.);
      float wide=sqrt(1.-up)*(.45+.5*smoothstep(0.,.25,up))*.95;
      float body=smoothstep(wide,wide*.05,abs(vAt.x+(lick-.5)*1.5*up))*smoothstep(0.,.12,up);
      float h=body*smoothstep(.22,.9,lick*1.15+(1.-up)*.42-up*.18);
      c=vec4(heat(h*1.3)*min(1.,h*1.6),h*.4);
    } else {
      float d=length(vAt);
      float a=smoothstep(1.,.15,d)*smoothstep(.25,.75,clouds(vAt*1.4+vec2(seed*31.,-time*.28))+(1.-d)*.3)*.85;
      c=vec4(mix(vec3(.93,.95,.96),sky,.35)*a,a);
    }
  }
  gl_FragColor=c*strength;
}`;

const KINDS: Record<Patch['kind'], number> = { fire: 0, water: 1, storm: 2, steam: 3, firestorm: 4 };
const MAX = 320;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/** What lies on the ground, and the flames and steam above it: all of it in one go, and nothing at all while there is none. */
export class GroundLook {
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly at = new Float32Array(MAX * 12);
  private readonly shape = new Float32Array(MAX * 12);
  private readonly corners = new Float32Array(MAX * 12);
  private readonly what = new Float32Array(MAX * 16);
  private count = 0;
  private time = 0;

  constructor(private readonly game: Game) {
    const { scene } = game;
    const indices = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) {
      CORNERS.forEach((c, k) => this.corners.set(c, (i * 4 + k) * 3));
      indices.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    }
    this.mesh = new Mesh('ground-powers', scene);
    const data = new VertexData();
    data.positions = this.at;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    this.mesh.setVerticesData(VertexBuffer.NormalKind, this.shape, true);
    this.mesh.setVerticesData(VertexBuffer.ColorKind, this.what, true);
    this.mesh.setVerticesData(VertexBuffer.UVKind, this.corners, true, 3);
    this.material = new ShaderMaterial('ground-powers', scene, 'ground', {
      attributes: ['position', 'normal', 'color', 'uv'],
      uniforms: ['viewProjection', 'cameraPosition', 'fog', 'time', 'sky'],
      needAlphaBlending: true,
    });
    // Light and veil in one: what it adds, and how much it hides.
    this.material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.onBindObservable.add(() => {
      const effect = this.material.getEffect();
      effect?.setFloat2('fog', scene.fogStart, scene.fogEnd);
      effect?.setFloat('time', this.time);
      effect?.setColor3('sky', scene.fogColor);
    });
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.freezeWorldMatrix();
    this.mesh.setEnabled(false);
  }

  /** `dt` in the world's own time: in a moment that stands still, flames do too. */
  update(dt: number): void {
    const { ground, entities } = this.game;
    this.time = (this.time + dt) % 600;
    const before = this.count;
    this.count = 0;
    for (const p of ground.patches) this.flat(p);
    for (const p of ground.patches) this.rise(p);
    if (ground.patches.length > 0 || before > 0) {
      for (const e of entities.all) {
        if (e.kind !== 'enemy' || !ground.burning(e)) continue;
        const { center, half } = e.getBox();
        for (let i = 0; i < 4; i++) {
          const a = i * 1.9 + e.mass;
          this.quad(1, 0, center.x + Math.cos(a) * 0.22, center.y - half.y * (i % 2 ? 0.9 : 0.2), center.z + Math.sin(a) * 0.22, 0.75, 1.15, 0.9, 0, i * 0.23 + 0.1);
        }
      }
    }
    this.mesh.setEnabled(this.count > 0);
    if (this.count === 0) return;
    this.what.fill(0, this.count * 16, Math.max(this.count, before) * 16);
    this.mesh.subMeshes[0].indexCount = this.count * 6;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.at);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.shape);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.what);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.corners);
  }

  private flat(p: Patch): void {
    this.quad(0, KINDS[p.kind], p.at.x, p.at.y, p.at.z, p.radius * 1.15, 0, Math.min(1, p.radius), p.live, 0);
  }

  private rise(p: Patch): void {
    const kind = KINDS[p.kind];
    const full = Math.min(1, p.radius / Math.max(0.5, p.want));
    if (p.kind === 'fire') {
      const n = Math.min(20, Math.round(5 + p.radius * p.radius * 1.3));
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + p.at.x;
        const r = p.radius * 0.85 * Math.sqrt((i + 0.5) / n);
        const tall = 1.55 - (r / Math.max(1, p.radius)) * 0.75 + Math.sin(i * 7.3) * 0.4;
        this.quad(1, kind, p.at.x + Math.cos(a) * r, p.at.y - 0.05, p.at.z + Math.sin(a) * r, 1.5, tall * full, full, 0, (i * 0.37) % 1);
      }
    } else if (p.kind === 'steam') {
      for (let i = 0; i < 13; i++) {
        const a = i * 2.4 + this.time * 0.12 * (i % 2 ? 1 : -1);
        const r = p.radius * 0.8 * Math.sqrt((i + 0.5) / 13);
        const size = 2.6 + (i % 4) * 0.45;
        this.quad(1, kind, p.at.x + Math.cos(a) * r, p.at.y - 0.4 + (i % 3) * 0.5, p.at.z + Math.sin(a) * r, size * 1.25, size, full * 0.85, 0, (i * 0.37) % 1);
      }
    } else if (p.kind === 'firestorm') {
      for (let i = 0; i < 20; i++) {
        const up = i / 20;
        const a = i * 2.4 + this.time * 3;
        const r = p.radius * (0.25 + 0.5 * up);
        this.quad(1, kind, p.at.x + Math.cos(a) * r, p.at.y + up * 2.6, p.at.z + Math.sin(a) * r, 1.9, 2.6 * full, full, 0, (i * 0.37) % 1);
      }
    }
  }

  private quad(shape: number, kind: number, x: number, y: number, z: number, size: number, height: number, strength: number, live: number, seed: number): void {
    if (this.count >= MAX) return;
    const i = this.count++;
    for (let k = i * 4; k < i * 4 + 4; k++) {
      this.at[k * 3] = x;
      this.at[k * 3 + 1] = y;
      this.at[k * 3 + 2] = z;
      this.shape[k * 3] = shape;
      this.shape[k * 3 + 1] = seed;
      this.corners[k * 3 + 2] = size;
      this.what[k * 4] = kind;
      this.what[k * 4 + 1] = strength;
      this.what[k * 4 + 2] = live;
      this.what[k * 4 + 3] = height;
    }
  }
}
