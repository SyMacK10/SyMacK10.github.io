import '@babylonjs/core/Shaders/ShadersInclude/shadowsFragmentFunctions';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';

/** How far around to look for what casts a shadow, as a share of the shadow map. No shadow gets softer than this. */
const REACH = 0.006;
/** Looks for casters. Too few, and thin ones are missed. */
const SEARCH = 20;
const NAME = 'shadowsFragmentFunctions';
const HEAD = 'float computeShadowWithPCSS(';
const TAIL = '#define inline\nfloat computeShadowWithPCSS16(';

/**
 * Babylon's shadows that soften with distance look for what casts them over an area tied to the softness itself: many metres
 * of street for a soft one, with 16 samples. This looks nearby only. It also follows the slope of the surface in shadow,
 * which would otherwise shade itself.
 */
const SHADOW = `${HEAD}vec4 vPositionFromLight,float depthMetric,sampler2D depthSampler,highp sampler2DShadow shadowSampler,float shadowMapSizeInverse,float lightSizeUV,float darkness,float frustumEdgeFalloff,int searchTapCount,int pcfTapCount,vec3[64] poissonSamplers)
{
vec3 clipSpace=vPositionFromLight.xyz/vPositionFromLight.w;
vec3 uvDepth=vec3(0.5*clipSpace.xyz+vec3(0.5));
uvDepth.z=ZINCLIP;
vec3 dx=dFdx(uvDepth);
vec3 dy=dFdy(uvDepth);
if (depthMetric<0.0 || depthMetric>1.0 || uvDepth.x<0. || uvDepth.x>1.0 || uvDepth.y<0. || uvDepth.y>1.0) {return 1.0;}
float det=dx.x*dy.y-dx.y*dy.x;
vec2 slope=abs(det)<1e-14 ? vec2(0.) : vec2(dy.y*dx.z-dx.y*dy.z,dx.x*dy.z-dy.x*dx.z)/det;
slope=clamp(slope,-2.5,2.5);
float angle=6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
mat2 turn=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
float blockers=0.;
float sum=0.;
for (int i=0; i<${SEARCH}; i++) {
vec2 offset=turn*PoissonSamplers32[i].xy*${REACH.toFixed(4)};
float depth=TEXTUREFUNC(depthSampler,uvDepth.xy+offset,0.).r;
if (depth<depthMetric+dot(offset,slope)-0.0004) {sum+=depthMetric-depth;blockers++;}
}
if (blockers<1.) {return 1.0;}
if (blockers>${SEARCH - 0.5}) {return computeFallOff(darkness,clipSpace.xy,frustumEdgeFalloff);}
float radius=clamp(sum/blockers*lightSizeUV*shadowMapSizeInverse,1.5*shadowMapSizeInverse,${REACH.toFixed(4)});
float shadow=0.;
for (int i=0; i<pcfTapCount; i++) {
vec2 offset=turn*poissonSamplers[i].xy*radius;
shadow+=TEXTUREFUNC(shadowSampler,vec3(uvDepth.xy+offset,uvDepth.z+dot(offset,slope)),0.);
}
return computeFallOff(mix(darkness,1.,shadow/float(pcfTapCount)),clipSpace.xy,frustumEdgeFalloff);
}
`;

/** Call before the first shader is built. False, and nothing is changed, if this version of Babylon is not as expected. */
export function installSoftShadows(): boolean {
  const code = ShaderStore.IncludesShadersStore[NAME] ?? '';
  if (code.includes(SHADOW)) return true;
  const from = code.indexOf(HEAD);
  const to = code.indexOf(TAIL);
  if (from < 0 || to < from) return false;
  ShaderStore.IncludesShadersStore[NAME] = code.slice(0, from) + SHADOW + code.slice(to);
  return true;
}
