import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { FacadeStyle } from './facades';

const DEFINITIONS = `
vec3 windowLight;
float windowGlass;
vec3 throwDice(vec3 p) {
  p=fract(p*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
/** What stands behind a pane: a room as deep as it is wide, seen from outside. */
vec3 room(vec2 at,vec3 look,vec3 dice) {
  vec3 inv=1./look;
  vec3 t=max(-vec3(at,0.)*inv,(1.-vec3(at,0.))*inv);
  float hit=min(min(t.x,t.y),t.z);
  vec3 q=vec3(at,0.)+look*hit;
  vec3 warm=mix(vec3(1.,.74,.46),vec3(.86,.95,1.),step(.45,dice.y));
  vec3 wall=mix(vec3(.52,.48,.42),vec3(.34,.38,.42),dice.z);
  vec3 c=wall;
  if (t.y<=min(t.x,t.z)) {
    // Ceiling with a row of lamps, or carpet.
    float lamp=step(.34,q.x)*step(q.x,.66)*step(.2,fract(q.z*2.))*step(fract(q.z*2.),.7);
    c=look.y>0. ? mix(vec3(.5),vec3(3.4),lamp) : vec3(.14,.13,.12);
  } else if (t.z<=t.x) {
    // Something dark against the far wall: shelves, desks, people.
    vec2 cell=floor(vec2(q.x*5.,q.y*4.));
    float clutter=throwDice(vec3(cell,dice.x*57.)).x;
    c=wall*(q.y<.55 ? .35+.9*clutter : .95);
  }
  return c*warm*(.45+.55*(1.-q.z*.6));
}
`;

const SHAPE = `
{
  windowLight=vec3(0.);
  windowGlass=albedoTexture.a;
  vec2 at=vAlbedoUV*2.;
  vec2 cell=floor(at);
  float pixel=max(fwidth(at.x),fwidth(at.y));
  float close=1.-smoothstep(.35,1.1,pixel);
  float seed=floor(vMark*255.+.5);
  vec3 dice=throwDice(vec3(cell,seed));
  vec3 more=throwDice(vec3(cell.yx+7.,seed+3.));
  vec3 right=normalize(vec3(-normalW.z,0.,normalW.x)+vec3(1e-5,0.,0.));
  // Streaks and stains that do not repeat with the tile.
  float stain=throwDice(vec3(floor(at.x*3.),floor(at.y*.25),seed)).x;
  surfaceAlbedo*=mix(1.,.86+.22*stain,.6*(1.-windowGlass));
  if (windowGlass>.01) {
    vec3 look=-viewDirectionW;
    vec3 eye=vec3(dot(look,right)/facadeRoom.x,look.y/facadeRoom.y,max(.02,-dot(look,normalW)/facadeRoom.z));
    bool lit=dice.x<facadeRoom.w;
    vec3 inside=room(fract(at),eye,more)*(lit ? vec3(1.) : vec3(.05,.055,.06));
    // A blind, some way down.
    float down=dice.y<facadeBlinds ? .35+.6*dice.z : 0.;
    float blind=step(1.-down,(fract(at.y)-.2)/.66);
    vec3 cloth=mix(vec3(.34,.32,.28),vec3(.27,.28,.29),more.x)*(lit ? 1.15 : .5);
    inside=mix(inside,cloth*(.86+.14*step(.5,fract(at.y*22.))),blind);
    vec3 average=vec3(.3,.26,.2)*facadeRoom.w;
    windowLight=mix(average,inside,close)*windowGlass*facadeGlow;
    surfaceAlbedo*=mix(1.,.5+more.y,close*.6);
    // No two panes hang quite straight, which breaks up what they mirror.
    vec2 lean=(more.xy-.5)*.05*close;
    normalW=normalize(normalW+right*lean.x+vec3(0.,lean.y,0.));
  }
}
`;

const APPLY = `
#ifdef REFLECTION
{
  // Less of the sky is to be seen from the bottom of a street.
  float open=mix(.72,1.12,clamp(vPositionW.y/75.,0.,1.));
  finalIrradiance*=open;
  finalRadianceScaled*=mix(1.,1.5,windowGlass)*mix(.75,1.1,clamp(vPositionW.y/50.,0.,1.));
}
#endif
`;
import { MARK } from './mark';

/** Brings a wall of repeating windows to life: every window has its own light, blind, room and tilt. */
export class FacadeLook extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly style: FacadeStyle,
    private readonly glow: number,
  ) {
    super(material, 'FacadeLook', 290);
    this._enable(true);
  }

  override getClassName(): string {
    return 'FacadeLook';
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'facadeRoom', size: 4, type: 'vec4' },
        { name: 'facadeBlinds', size: 1, type: 'float' },
        { name: 'facadeGlow', size: 1, type: 'float' },
      ],
      fragment: 'uniform vec4 facadeRoom;\nuniform float facadeBlinds;\nuniform float facadeGlow;\n',
    };
  }

  override bindForSubMesh(uniforms: UniformBuffer): void {
    const { bay, floor, lit, blinds } = this.style;
    uniforms.updateFloat4('facadeRoom', bay, floor, Math.max(bay, 4), lit);
    uniforms.updateFloat('facadeBlinds', blinds);
    uniforms.updateFloat('facadeGlow', this.glow);
  }

  override getCustomCode(shader: string): Record<string, string> | null {
    if (shader === 'vertex') return MARK.vertex;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: MARK.fragment + DEFINITIONS,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: SHAPE,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `${APPLY}finalEmissive+=windowLight*(1.-baseSpecularEnvironmentReflectance);\n`,
    };
  }
}
