import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';

/** What each body brings along: the colour of its paint, and how brightly its signal lamps shine. */
export const COAT = 'coat';

const VERTEX = `
#ifdef VERTEXCOLOR
  vMark=color.a;
  vLamp=1.;
  vColor=color;
#ifdef COATED
  vColor.rgb*=mix(vec3(1.),coat.rgb,step(.75,color.a));
  vLamp=coat.a;
#endif
  vColor.a=1.;
#endif
`;

const coated = (mesh: AbstractMesh): boolean => mesh.instancedBuffers?.[COAT] !== undefined;

/** How brightly lamps shine out of an overcast day. */
const SHINE = 2.6;

/** For models built in code: only their painted parts take the colour of a body, and their lamps shine. */
export class Painted extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, 'Painted', 280, { COATED: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'Painted';
  }

  override prepareDefines(defines: Record<string, unknown>, _scene: Scene, mesh: AbstractMesh): void {
    defines.COATED = coated(mesh);
  }

  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    if (coated(mesh)) attributes.push(COAT);
  }

  override getCustomCode(shader: string): Record<string, string> {
    const varyings = 'varying float vMark;\nvarying float vLamp;\n';
    if (shader === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: `#ifdef COATED\nattribute vec4 ${COAT};\n#endif\n${varyings}`, CUSTOM_VERTEX_MAIN_END: VERTEX };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: varyings,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef VERTEXCOLOR
      if (vMark>.15 && vMark<.65) finalEmissive+=vColor.rgb*${SHINE.toFixed(1)}*(vMark<.35 ? vLamp : 1.);
#endif
`,
    };
  }
}
