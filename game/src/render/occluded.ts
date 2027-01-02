import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';

/** How much of its surroundings each point on the screen sees, and one over its distance. Null while nobody works it out. */
export interface OcclusionMap {
  texture: BaseTexture | null;
  /** Says that nothing is in the way of anything. */
  nothing?: BaseTexture;
}

const NAME = 'Occluded';

const DEFINITIONS = `
#ifdef OCCLUDED
uniform highp sampler2D occlusionMap;
float unoccluded() {
  ivec2 last=textureSize(occlusionMap,0)-1;
  vec2 at=gl_FragCoord.xy*occlusionScale-0.5;
  vec2 base=floor(at);
  vec2 f=at-base;
  // One over the distance changes evenly across the screen on any flat surface.
  float near=gl_FragCoord.w;
  vec2 slope=vec2(dFdx(near),dFdy(near))/occlusionScale;
  float sum=0.001;
  float total=0.001;
  for (int i=0; i<4; i++) {
    vec2 o=vec2(float(i%2),float(i/2));
    vec2 texel=texelFetch(occlusionMap,clamp(ivec2(base+o),ivec2(0),last),0).rg;
    vec2 share=mix(1.-f,f,o);
    // Leave out what belongs to something nearer or farther.
    float w=share.x*share.y*clamp(1.5-abs(texel.g-near-dot(slope,o-f))/near*50.,0.,1.);
    sum+=texel.r*w;
    total+=w;
  }
  return sum/total;
}
#endif
`;

/** Only light from the surroundings is held back: the sun has shadows of its own. */
const APPLY = `
#if defined(OCCLUDED) && defined(REFLECTION) && !defined(UNLIT)
{
  float open=unoccluded();
  // Light that reaches a corner has bounced: pale things lose less of it.
  vec3 bounced=max(vec3(open),((open*(2.0404*surfaceAlbedo-0.3324)-4.7951*surfaceAlbedo+0.6417)*open+2.7552*surfaceAlbedo+0.6903)*open);
  finalIrradiance*=bounced;
  finalRadianceScaled*=clamp(pow(NdotV+open,exp2(-16.*roughness-1.))-1.+open,0.,1.);
}
#endif
`;

/** Lets a material take less light from around it where something is in the way. */
export class Occluded extends MaterialPluginBase {
  private on = false;

  constructor(
    material: PBRMaterial,
    private readonly map: OcclusionMap,
  ) {
    super(material, NAME, 300, { OCCLUDED: false });
    this.refresh();
  }

  /** After the map came or went. */
  refresh(): void {
    const on = this.map.texture !== null;
    if (on === this.on) return;
    this.on = on;
    this.markAllDefinesAsDirty();
    this._enable(true);
  }

  override getClassName(): string {
    return NAME;
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    defines.OCCLUDED = this.on;
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('occlusionMap');
  }

  override getUniforms() {
    return {
      ubo: [{ name: 'occlusionScale', size: 2, type: 'vec2' }],
      fragment: '#ifdef OCCLUDED\nuniform vec2 occlusionScale;\n#endif\n',
    };
  }

  override bindForSubMesh(uniforms: UniformBuffer, scene: Scene, engine: Engine): void {
    // Seen in a mirror, everything is somewhere else on the screen.
    const texture = scene._mirroredCameraPosition ? this.map.nothing : this.map.texture;
    if (!this.on || !texture) return;
    const { width, height } = texture.getSize();
    uniforms.updateFloat2('occlusionScale', width / engine.getRenderWidth(), height / engine.getRenderHeight());
    uniforms.setTexture('occlusionMap', texture);
  }

  override getCustomCode(shader: string): Record<string, string> | null {
    if (shader !== 'fragment') return null;
    return { CUSTOM_FRAGMENT_DEFINITIONS: DEFINITIONS, CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: APPLY };
  }

  /** Tell every material there is that the map came or went. New ones look for themselves. */
  static refresh(scene: Scene): void {
    for (const m of scene.materials) if (m instanceof PBRMaterial) m.pluginManager?.getPlugin<Occluded>(NAME)?.refresh();
  }
}
