import { Constants } from '@babylonjs/core/Engines/constants';
import { EffectRenderer, EffectWrapper } from '@babylonjs/core/Materials/effectRenderer';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { DepthRenderer } from '@babylonjs/core/Rendering/depthRenderer';
import type { Scene } from '@babylonjs/core/scene';
import { Occluded, type OcclusionMap } from './occluded';

/** How many lines through each point to look along, and how many steps to take each way. */
export interface Looks {
  lines: number;
  steps: number;
}

/** Share of the screen's width and height that is worked out. */
const SCALE = 0.5;
/** Things farther away than this from a point do not darken it, in metres. */
const REACH = 2.2;
/** How dark it gets: 1 is what was measured, and more makes up for what is hidden from the camera. */
const STRENGTH = 1.8;
/** From here to there it fades out, in metres from the camera. */
const FADE = [45, 70];

const COMMON = `
precision highp float;
precision highp int;
uniform highp sampler2D depthMap;
`;

/**
 * Horizon-based occlusion, after "Practical Realtime Strategies for Accurate Indirect Occlusion" (Jimenez and others, 2016).
 * Along each line through the point it finds how high things rise on both sides, and how much of the sky that leaves.
 */
const LOOK = `${COMMON}
uniform vec2 lens;
ivec2 last;
vec2 size;
vec3 place(ivec2 p) {
  p=clamp(p,ivec2(0),last);
  float z=texelFetch(depthMap,p,0).r;
  if (z<=0.) {z=10000.;}
  return vec3(((vec2(p)+0.5)/size*2.-1.)*lens*z,z);
}
// The neighbour on the same surface is the one that differs least in distance. Past the edge of the screen there is none.
vec3 towards(vec3 here,ivec2 p,ivec2 o) {
  vec3 a=here-place(p-o);
  vec3 b=place(p+o)-here;
  if (any(lessThan(p-o,ivec2(0)))) {return b;}
  if (any(greaterThan(p+o,last))) {return a;}
  return abs(a.z)<abs(b.z) ? a : b;
}
void main(void) {
  last=textureSize(depthMap,0)-1;
  size=vec2(last+1);
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec3 here=place(p);
  float fade=smoothstep(${FADE[1].toFixed(1)},${FADE[0].toFixed(1)},here.z);
  float reach=min(${REACH.toFixed(2)}/(here.z*lens.y*2.),0.3)*size.y;
  gl_FragColor=vec4(1.,1./here.z,0.,1.);
  if (fade<=0. || reach<1.5) {return;}
  vec3 normal=normalize(cross(towards(here,p,ivec2(1,0)),towards(here,p,ivec2(0,1))));
  if (dot(normal,here)>0.) {normal=-normal;}
  vec3 eye=-normalize(here);
  // From a little above the surface, or paint on a road would count as a step.
  here*=0.997;
  // Every pixel in a block of 4 by 4 looks another way. The blur below puts them together.
  int cell=(p.x%4)*4+p.y%4;
  float turn=float((cell*7)%16)/16.;
  float start=(float((cell*3+5)%16)+0.5)/16.;
  float open=0.;
  for (int i=0; i<LINES; i++) {
    float angle=(float(i)+turn)*3.14159265/float(LINES);
    vec3 along=vec3(cos(angle),sin(angle),0.);
    vec3 flat_=along-dot(along,eye)*eye;
    vec3 axis=normalize(cross(along,eye));
    vec3 lean=normal-axis*dot(normal,axis);
    float weight=length(lean);
    float n=sign(dot(flat_,lean))*acos(clamp(dot(lean,eye)/max(weight,1e-4),-1.,1.));
    // The surface itself is the lowest horizon.
    vec2 low=vec2(cos(n-1.57079633),cos(n+1.57079633));
    vec2 high=low;
    for (int j=0; j<STEPS; j++) {
      float far=(float(j)+start)/float(STEPS);
      ivec2 o=ivec2(round(along.xy*max(far*far*reach,1.+float(j))));
      vec3 a=place(p-o)-here;
      vec3 b=place(p+o)-here;
      vec2 away=vec2(length(a),length(b));
      vec2 rise=vec2(dot(a,eye),dot(b,eye))/max(away,1e-4);
      vec2 w=clamp((${REACH.toFixed(2)}-away)/${(REACH * 0.6).toFixed(2)},0.,1.);
      high=max(high,mix(low,rise,w));
    }
    float h0=-acos(clamp(high.x,-1.,1.));
    float h1=acos(clamp(high.y,-1.,1.));
    float s=sin(n);
    float c=cos(n);
    open+=weight*0.25*(2.*c+2.*(h0+h1)*s-cos(2.*h0-n)-cos(2.*h1-n));
  }
  open=clamp(open/float(LINES),0.03,1.);
  gl_FragColor.r=mix(1.,pow(open,${STRENGTH.toFixed(2)}),fade);
}
`;

/** Averages a block of 4 by 4, edges counted half, and only what lies on the same surface. */
const BLUR = `${COMMON}
float shorter(float a,float b) {return abs(a)<abs(b) ? a : b;}
void main(void) {
  ivec2 last=textureSize(depthMap,0)-1;
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec2 here=texelFetch(depthMap,p,0).rg;
  #define NEAR(x,y) texelFetch(depthMap,clamp(p+ivec2(x,y),ivec2(0),last),0).g
  vec2 slope=vec2(shorter(here.g-NEAR(-1,0),NEAR(1,0)-here.g),shorter(here.g-NEAR(0,-1),NEAR(0,1)-here.g));
  float sum=here.r*0.01;
  float total=0.01;
  for (int y=-2; y<=2; y++) for (int x=-2; x<=2; x++) {
    vec2 other=texelFetch(depthMap,clamp(p+ivec2(x,y),ivec2(0),last),0).rg;
    float w=(abs(x)==2 ? 0.5 : 1.)*(abs(y)==2 ? 0.5 : 1.);
    w*=clamp(1.5-abs(other.g-here.g-dot(slope,vec2(x,y)))/here.g*50.,0.,1.);
    sum+=other.r*w;
    total+=w;
  }
  gl_FragColor=vec4(sum/total,here.g,0.,1.);
}
`;

/** Works out, before each picture, how much of its surroundings every point on the screen sees. */
export class Occlusion {
  private readonly depth: DepthRenderer;
  private readonly rough: RenderTargetTexture;
  private readonly smooth: RenderTargetTexture;
  private readonly painter: EffectRenderer;
  private readonly blur: EffectWrapper;
  private look: EffectWrapper | null = null;
  private looks: Looks | null = null;

  /** Null where the graphics card cannot draw distances. */
  static create(scene: Scene, map: OcclusionMap): Occlusion | null {
    const { textureFloatRender, textureHalfFloatRender } = scene.getEngine().getCaps();
    return textureFloatRender && textureHalfFloatRender ? new Occlusion(scene, map) : null;
  }

  private constructor(
    private readonly scene: Scene,
    private readonly map: OcclusionMap,
  ) {
    const engine = scene.getEngine();
    const target = (name: string, type: number, format: number, generateDepthBuffer = false) => {
      const texture = new RenderTargetTexture(name, this.size(), scene, {
        generateMipMaps: false,
        generateDepthBuffer,
        type,
        format,
        samplingMode: Constants.TEXTURE_NEAREST_SAMPLINGMODE,
      });
      texture.wrapU = texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      return texture;
    };
    const { TEXTURETYPE_FLOAT, TEXTURETYPE_HALF_FLOAT, TEXTUREFORMAT_R, TEXTUREFORMAT_RG } = Constants;
    const distances = target('distances', TEXTURETYPE_FLOAT, TEXTUREFORMAT_R, true);
    this.rough = target('occlusion-rough', TEXTURETYPE_HALF_FLOAT, TEXTUREFORMAT_RG);
    this.smooth = target('occlusion', TEXTURETYPE_HALF_FLOAT, TEXTUREFORMAT_RG);
    this.depth = new DepthRenderer(scene, TEXTURETYPE_FLOAT, null, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE, true, 'distances', distances);
    // Only solid things count, not beams, blasts, outlines or the sky, and only where it has not faded out.
    const solid: AbstractMesh[] = [];
    distances.getCustomRenderList = () => {
      const active = scene.getActiveMeshes();
      solid.length = 0;
      const eye = scene.activeCamera?.globalPosition;
      for (let i = 0; i < active.length; i++) {
        const mesh = active.data[i];
        const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
        // People in the street are posed by the graphics card in a way this drawing does not know of.
        if (!(mesh.material instanceof PBRMaterial) || mesh.bakedVertexAnimationManager) continue;
        if (eye && Vector3.Distance(eye, centerWorld) - radiusWorld > FADE[1]) continue;
        solid.push(mesh);
      }
      return solid;
    };
    this.painter = new EffectRenderer(engine);
    this.blur = this.wrap('occlusion-blur', BLUR, '', this.rough);
    distances.onAfterUnbindObservable.add(() => this.paint());
    const resized = engine.onResizeObservable.add(() => {
      for (const t of [distances, this.rough, this.smooth]) t.resize(this.size());
    });
    scene.onDisposeObservable.addOnce(() => {
      engine.onResizeObservable.remove(resized);
      this.look?.dispose();
      this.blur.dispose();
      this.painter.dispose();
    });
  }

  /** How closely to look, or null to stop. */
  set(looks: Looks | null): void {
    if (looks?.lines === this.looks?.lines && looks?.steps === this.looks?.steps) return;
    this.looks = looks;
    this.look?.dispose();
    this.look = null;
    const distances = this.depth.getDepthMap();
    const targets = this.scene.customRenderTargets;
    const at = targets.indexOf(distances);
    if (at >= 0) targets.splice(at, 1);
    if (looks) {
      const defines = `#define LINES ${looks.lines}\n#define STEPS ${looks.steps}`;
      this.look = this.wrap('occlusion-look', LOOK, defines, distances, ['lens']);
      this.look.onApplyObservable.add(() => {
        const m = this.scene.getProjectionMatrix().m;
        this.look?.effect.setFloat2('lens', 1 / m[0], 1 / m[5]);
      });
      targets.push(distances);
    }
    this.map.texture = looks && this.smooth;
    this.map.nothing ??= RawTexture.CreateRGBATexture(new Uint8Array(4).fill(255), 1, 1, this.scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
    Occluded.refresh(this.scene);
  }

  private size(): { width: number; height: number } {
    const engine = this.scene.getEngine();
    const part = (pixels: number) => Math.max(1, Math.round(pixels * SCALE));
    return { width: part(engine.getRenderWidth()), height: part(engine.getRenderHeight()) };
  }

  private wrap(name: string, fragmentShader: string, defines: string, source: RenderTargetTexture, uniformNames: string[] = []): EffectWrapper {
    const wrapper = new EffectWrapper({
      engine: this.scene.getEngine(),
      name,
      fragmentShader,
      defines,
      uniformNames,
      samplerNames: ['depthMap'],
    });
    wrapper.onApplyObservable.add(() => wrapper.effect.setTexture('depthMap', source));
    return wrapper;
  }

  private paint(): void {
    if (!this.look) return;
    this.scene.getEngine().setAlphaMode(Constants.ALPHA_DISABLE);
    this.painter.render(this.look, this.rough);
    this.painter.render(this.blur, this.smooth);
  }
}
