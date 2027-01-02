import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import { MARK } from './mark';
import { APART, STREETS } from './streets';

const num = (v: number) => v.toFixed(3);

const DEFINITIONS = `
uniform sampler2D grainMap;
#ifdef MIRRORED
uniform sampler2D mirrorMap;
#endif
float groundRough;
float groundPool;
float groundStill;
`;

const SHAPE = `
{
  float walk=step(.75,vMark);
  float paint=step(.25,vMark)-walk;
  float other=step(1.5,vMark);
  vec2 p=vPositionW.xz;
  // What stands upright is looked at from the side.
  if (other>.5&&abs(normalW.y)<.5) p=vec2(dot(p,vec2(normalW.z,-normalW.x)),vPositionW.y);
  vec4 fine=texture2D(grainMap,p*.37);
  vec4 mid=texture2D(grainMap,p*.071+.13);
  vec4 wide=texture2D(grainMap,p*.0173+.57);
  float grain=fine.r;
  // From the closest crossing.
  vec2 q=p-vec2(${num(APART.x)},${num(APART.z)})*clamp(floor(p/vec2(${num(APART.x)},${num(APART.z)})+.5),vec2(0.),max(groundPlace.xy,0.));
  // Water runs to the curb, and stays wherever the ground has sunk.
  vec2 edge=vec2(${num(STREETS.curbX)},${num(STREETS.curbZ)})-abs(q);
  float gutter=max(step(${num(STREETS.curbZ)},abs(q.y))*smoothstep(1.5,0.,abs(edge.x)),step(${num(STREETS.curbX)},abs(q.x))*smoothstep(1.3,0.,abs(edge.y)))*step(0.,groundPlace.x)*(1.-other);
  // Wheels have worn two tracks into every lane.
  float lane=abs(fract(abs(q.x)/3.5)-.5)*3.5;
  float track=smoothstep(.5,.0,abs(lane-.85))*step(${num(STREETS.curbZ)},abs(q.y))*(1.-walk)*step(0.,groundPlace.x);
  float low=wide.g*.55+mid.g*.45+gutter*.16+track*.035-walk*.09;
  groundPool=smoothstep(.535,.6,low)*step(.5,normalW.y);
  float damp=smoothstep(.22,.52,low);

  vec3 c=surfaceAlbedo;
  groundStill=1.;
  if (other>.5) {
    groundPool*=step(4.5,vMark);
    if (vMark<2.5) {
      // A river: small waves that run with the wind, and mud below.
      vec2 w=p*.045;
      vec4 a=texture2D(grainMap,w+groundPlace.z*vec2(.011,.004));
      vec4 b=texture2D(grainMap,w*2.3+groundPlace.z*vec2(-.009,.013));
      float slope=.006;
      vec4 ax=texture2D(grainMap,w+vec2(slope,0.)+groundPlace.z*vec2(.011,.004));
      vec4 by=texture2D(grainMap,w*2.3+vec2(0.,slope)+groundPlace.z*vec2(-.009,.013));
      normalW=normalize(vec3((a.g-ax.g)*1.9,1.,(b.g-by.g)*1.9));
      c*=.8+.4*a.g;
      groundPool=1.;
      damp=0.;
    } else if (vMark<3.5) {
      // Glazed tiles, laid like bricks, dull where a hundred years have settled on them.
      vec2 t=p/vec2(.3,.15);
      t.x+=.5*mod(floor(t.y),2.);
      vec2 gap=abs(fract(t)-.5);
      vec2 thin=fwidth(t);
      float far=clamp(max(thin.x,thin.y)*1.6,0.,1.);
      float joint=mix(1.-smoothstep(.47-thin.y,.49,max(gap.x*1.02,gap.y)),.9,far);
      float tone=mix(fract(sin(dot(floor(t),vec2(12.9898,78.233)))*43758.5453),.5,far);
      float grime=smoothstep(.35,.75,wide.g*.6+mid.g*.4+.12*texture2D(grainMap,vec2(p.x*.4,p.y*.03)).g);
      c*=(.9+.14*tone)*mix(.42,1.,joint)*mix(1.,.5,grime);
      damp=.55*(1.-grime);
      groundStill=0.;
    } else if (vMark<4.5) {
      // Poured concrete, with what has run down it.
      float run=texture2D(grainMap,vec2(p.x*.31,p.y*.021)).g;
      vec2 board=abs(fract(p/vec2(2.4,1.2))-.5);
      vec2 thin=fwidth(p/vec2(2.4,1.2));
      float seam=1.-smoothstep(.49-max(thin.x,thin.y),.497,max(board.x,board.y));
      c*=(.7+.3*grain)*mix(.62,1.,seam)*mix(1.,.55,smoothstep(.45,.8,run*.6+wide.g*.4))*mix(1.,.8,step(.3,1.-fine.b));
      damp=.2*run;
      groundStill=0.;
    } else {
      // Broken stone between sleepers, and mud where it has been driven flat.
      float stone=.5*(texture2D(grainMap,p*.93).r+texture2D(grainMap,p.yx*1.71+.3).r);
      float flatter=smoothstep(.45,.62,wide.g);
      c*=mix(.2+3.2*stone*stone*stone,.62+.3*grain,flatter)*(.75+.5*mid.g);
      groundPool*=flatter;
      damp*=.5+.5*flatter;
    }
  } else if (walk>.5) {
    // Slabs of concrete, no two of one colour.
    vec2 slab=p/1.52;
    vec2 gap=abs(fract(slab)-.5);
    vec2 thin=fwidth(slab);
    float joint=1.-smoothstep(.485-max(thin.x,thin.y),.495,max(gap.x,gap.y));
    float tone=fract(sin(dot(floor(slab),vec2(12.9898,78.233)))*43758.5453);
    c*=(.86+.2*tone)*mix(.45,1.,joint)*(.82+.36*grain);
    c*=.8+.4*mid.g;
  } else {
    float crack=mix(1.,min(fine.b*1.4,1.),.3*smoothstep(.5,.3,wide.g));
    float rubbed=mix(1.,smoothstep(.22,.55,grain*.6+mid.g*.55),.75*paint);
    c=mix(vec3(.09),c,mix(1.,rubbed,paint))*(.66+.68*grain)*crack*mix(1.5,1.,paint);
    c*=(.78+.44*wide.g)*(1.-.18*track*(1.-paint));
  }
  surfaceAlbedo=c*mix(.95,.55,max(damp*.6,groundPool));
  groundRough=mix(mix(.56,.24,damp)+.14*(grain-.5)+.1*walk,.02,groundPool);
#ifdef ROUGHGROUND
  {
    float slope=.0022;
    vec2 tilt=(1.-other)*vec2(grain-texture2D(grainMap,p*.37+vec2(slope,0.)).r,grain-texture2D(grainMap,p*.37+vec2(0.,slope)).r);
    float near=1.-smoothstep(6.,38.,length(vEyePosition.xyz-vPositionW));
    normalW=normalize(normalW+vec3(tilt.x,0.,tilt.y)*near*(1.-groundPool)*mix(.9,.45,walk));
  }
#endif
}
`;

const ROUGHNESS = 'metallicRoughness=vec2(0.,clamp(groundRough,.02,1.));\n';

const APPLY = `
#ifdef MIRRORED
{
  // The same spot on the screen shows the same thing upside down.
  float away=max(1.,length(vEyePosition.xyz-vPositionW));
  float rough=clamp(groundRough,0.,1.);
  vec2 at=gl_FragCoord.xy*mirrorScale+normalW.xz*vec2(.35,.9)*min(1.,6./away)*(1.-.7*groundPool);
  float lod=rough*7.;
  // What is rough smears upright things into long streaks.
  float smear=rough*.11;
  vec3 seen=vec3(0.);
  for (int i=0; i<5; i++) {
    vec3 s=textureLod(mirrorMap,at+vec2(0.,(float(i)-1.6)*smear*.5),lod*.55).rgb;
    seen+=s*s;
  }
  seen*=.2;
  float clear=(1.-smoothstep(.45,.75,rough))*groundStill;
  finalRadianceScaled=mix(finalRadianceScaled,seen*1.9*(colorSpecularEnvironmentReflectance+.018),clear);
}
#endif
`;

/** Noise for it, once there is some. */
export interface Grain {
  texture: BaseTexture | null;
}

/** What the ground mirrors, if anyone draws it. */
export interface MirrorMap {
  texture: BaseTexture | null;
}

/** Asphalt and pavement after rain: grain, cracks, puddles, and in them the street upside down. */
export class WetGround extends MaterialPluginBase {
  /** Grain that catches the light. */
  rough = true;
  /** How many more avenues and side streets there are after the first; -1 where there are none at all. */
  grid: readonly [number, number] = [0, 0];
  private mirrored = false;

  constructor(
    material: PBRMaterial,
    private readonly grain: Grain,
    private readonly mirror: MirrorMap,
  ) {
    super(material, 'WetGround', 310, { MIRRORED: false, ROUGHGROUND: false });
    this._enable(true);
  }

  refresh(): void {
    this.mirrored = this.mirror.texture !== null;
    this.markAllDefinesAsDirty();
  }

  override getClassName(): string {
    return 'WetGround';
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    defines.MIRRORED = this.mirrored;
    defines.ROUGHGROUND = this.rough;
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('grainMap', 'mirrorMap');
  }

  override getUniforms() {
    return { ubo: [{ name: 'mirrorScale', size: 2, type: 'vec2' }, { name: 'groundPlace', size: 4, type: 'vec4' }], fragment: 'uniform vec2 mirrorScale;\nuniform vec4 groundPlace;\n' };
  }

  override bindForSubMesh(uniforms: UniformBuffer, _scene: Scene, engine: Engine): void {
    if (this.grain.texture) uniforms.setTexture('grainMap', this.grain.texture);
    uniforms.updateFloat2('mirrorScale', 1 / engine.getRenderWidth(), 1 / engine.getRenderHeight());
    uniforms.updateFloat4('groundPlace', ...this.grid, (performance.now() / 1000) % 1000, 0);
    if (this.mirror.texture) uniforms.setTexture('mirrorMap', this.mirror.texture);
  }

  override getCustomCode(shader: string): Record<string, string> | null {
    if (shader === 'vertex') return MARK.vertex;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: MARK.fragment + DEFINITIONS,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: SHAPE,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: ROUGHNESS,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: APPLY,
      // The kind of ground is no transparency.
      CUSTOM_FRAGMENT_UPDATE_ALPHA: 'alpha=1.;\n',
    };
  }
}
