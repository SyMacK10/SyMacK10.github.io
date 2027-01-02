import { Constants } from '@babylonjs/core/Engines/constants';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Glow } from './dressing';

Effect.ShadersStore.haloVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec3 uv;
uniform mat4 viewProjection;
uniform mat4 projection;
uniform vec3 cameraPosition;
uniform vec2 fog;
varying vec2 vAt;
varying vec4 vGlow;
void main(void) {
  vec3 eye=cameraPosition-position;
  float away=length(eye);
  // A little nearer than the lamp itself, or half of it would disappear in the wall behind.
  gl_Position=viewProjection*vec4(position+eye/away*min(.45,away*.5),1.);
  gl_Position.xy+=uv.xy*uv.z*.5*vec2(projection[0][0],projection[1][1]);
  float facing=dot(normal,normal)>.1 ? smoothstep(-.05,.45,dot(normal,eye/away)) : 1.;
  // Light carries farther through mist than the look of things does.
  float clear=sqrt(clamp((fog.y-away)/(fog.y-fog.x),0.,1.));
  vAt=uv.xy;
  vGlow=vec4(color.rgb,color.a*facing*clear*smoothstep(.4,2.,away));
}`;

Effect.ShadersStore.haloFragmentShader = `
precision highp float;
varying vec2 vAt;
varying vec4 vGlow;
void main(void) {
  float d=length(vAt);
  float veil=max(0.,1.-d);
  float heart=1./(1.+d*d*90.);
  float k=(veil*veil*veil*.42+heart*veil*.85)*vGlow.a;
  gl_FragColor=vec4(mix(vGlow.rgb,vec3(1.),heart*heart*.5)*k,1.);
}`;

const colors = new Map<string, Color3>();
function colorOf(hex: string): Color3 {
  let c = colors.get(hex);
  if (!c) colors.set(hex, (c = Color3.FromHexString(hex)));
  return c;
}

/** Light scattered in damp air around every lamp: all of them in one go. */
export class Halos {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly ways: Float32Array;
  private readonly colors: Float32Array;
  private readonly corners: Float32Array;
  /** Lamps that never move come first. */
  private readonly fixed: number;
  private used: number;

  constructor(
    scene: Scene,
    fixed: readonly Glow[],
    private readonly room: number,
  ) {
    const n = fixed.length + room;
    this.positions = new Float32Array(n * 12);
    this.ways = new Float32Array(n * 12);
    this.colors = new Float32Array(n * 16);
    this.corners = new Float32Array(n * 12);
    const indices = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((c, k) => this.corners.set(c, (i * 4 + k) * 3));
      indices.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    }
    this.mesh = new Mesh('halos', scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    fixed.forEach((g, i) => this.write(i, g));
    this.fixed = this.used = fixed.length;
    this.mesh.setVerticesData(VertexBuffer.NormalKind, this.ways, true);
    this.mesh.setVerticesData(VertexBuffer.ColorKind, this.colors, true);
    this.mesh.setVerticesData(VertexBuffer.UVKind, this.corners, true, 3);

    this.material = new ShaderMaterial('halos', scene, 'halo', {
      attributes: ['position', 'normal', 'color', 'uv'],
      uniforms: ['viewProjection', 'projection', 'cameraPosition', 'fog'],
      needAlphaBlending: true,
    });
    this.material.alphaMode = Constants.ALPHA_ADD;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.freezeWorldMatrix();
  }

  /** Lamps on things that move, anew for every picture. */
  update(moving: readonly Glow[], fog: readonly [number, number]): void {
    this.material.setVector2('fog', { x: fog[0], y: fog[1] } as never);
    const count = Math.min(moving.length, this.room);
    for (let i = 0; i < count; i++) this.write(this.fixed + i, moving[i]);
    // Those left from before go dark.
    for (let i = this.fixed + count; i < this.used; i++) this.colors.fill(0, i * 16, i * 16 + 16);
    this.used = this.fixed + count;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.ways);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors);
    this.mesh.updateVerticesData(VertexBuffer.UVKind, this.corners);
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }

  private write(i: number, { at, way, color, size, strength }: Glow): void {
    const { r, g, b } = colorOf(color);
    for (let k = i * 4; k < i * 4 + 4; k++) {
      this.positions.set(at, k * 3);
      if (way) this.ways.set(way, k * 3);
      else this.ways.fill(0, k * 3, k * 3 + 3);
      this.colors[k * 4] = r;
      this.colors[k * 4 + 1] = g;
      this.colors[k * 4 + 2] = b;
      this.colors[k * 4 + 3] = strength;
      this.corners[k * 3 + 2] = size;
    }
  }
}
