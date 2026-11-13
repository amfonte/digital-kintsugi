import {
  Color,
  Vector2,
  Vector4,
  type MeshPhysicalMaterial,
  type WebGLProgramParametersWithUniforms,
} from "three";

import {
  footClayClearcoatAssign,
  footClayColorHex,
  footClayFragmentPrelude,
  footClayNormalAssign,
  footClayRoughnessAssign,
  type FootClayGate,
} from "./foot-clay";

export const glazeStripUvAttribute = "aGlazeStripUv";
export const glazeIslandAttribute = "aGlazeIsland";
export const glazeHandleAttribute = "aGlazeHandle";
// Pristine cylindrical uv1, captured before the mug strap overwrites uv1.
// Sampled only while glazeMugWallChart is on.
export const glazeWallUvAttribute = "aGlazeWallUv";

// onBeforeCompile runs before ShaderChunk includes expand. Patch those include
// lines, not the texture2D samples inside them — those strings are not in the
// program yet, so replacing them left every disc glaze on polar UV.
export const glazeIslandShaderIncludes = [
  "uv_pars_vertex",
  "uv_vertex",
  "uv_pars_fragment",
  "map_fragment",
  "roughnessmap_fragment",
  "normal_fragment_begin",
  "normal_fragment_maps",
  "clearcoat_normal_fragment_maps",
] as const;

type GlazeIslandMaterial = MeshPhysicalMaterial & {
  userData: MeshPhysicalMaterial["userData"] & {
    glazeCylindricalStrip?: boolean;
    glazeHandleScale?: number;
    glazeIslandUv?: boolean;
    glazeMugWallChart?: boolean;
    glazeShader?: WebGLProgramParametersWithUniforms;
    footClayGate?: FootClayGate;
    glazeStripOffset?: { x: number; y: number };
    glazeStripRepeat?: { x: number; y: number };
  };
};

// Stable cache key: never flip between island/std programs, and never encode
// texture.channel / MAP_UV here. Three.js keeps one materialProperties.uniforms
// bag per material; swapping programs orphans the island uniforms and reuses a
// cached program without onBeforeCompile — that was the bowl↔plate leak when
// channel flipped between uv and uv1 across form toggles.
const glazeIslandProgramCacheKey = "glaze-island-uv-ramp-mix-handle-tri-soft-v12-foot-clay";
const footClayColor = new Color(footClayColorHex);

const vertexPars = /* glsl */ `
attribute vec2 aGlazeStripUv;
attribute vec2 aGlazeWallUv;
attribute float aGlazeIsland;
attribute float aGlazeHandle;
#if !defined(USE_UV1)
attribute vec2 uv1;
#endif
uniform vec2 glazeStripRepeat;
uniform vec2 glazeStripOffset;
uniform float glazeCylindricalStrip;
uniform float glazeHandleScale;
uniform float glazeIslandEnabled;
uniform float glazeMugWallChart;
varying vec2 vGlazeStripMapUv;
varying vec2 vGlazeStripNormalUv;
varying vec2 vGlazeStripRoughnessUv;
varying vec2 vGlazeStripClearcoatUv;
varying float vGlazeIsland;
varying float vGlazeHandle;
varying vec3 vGlazeObjectPos;
varying vec3 vGlazeObjectNormal;
`;

const vertexAssign = /* glsl */ `
vGlazeIsland = aGlazeIsland;
vGlazeHandle = aGlazeHandle;
vGlazeObjectPos = position;
vGlazeObjectNormal = normal;
vec2 glazeStripSource = glazeCylindricalStrip > 0.5 ? uv1 : aGlazeStripUv;
if (glazeMugWallChart > 0.5) {
  glazeStripSource = aGlazeWallUv;
}
vec2 glazeStripUv = glazeStripSource * glazeStripRepeat + glazeStripOffset;
vGlazeStripMapUv = glazeStripUv;
vGlazeStripNormalUv = glazeStripUv;
vGlazeStripRoughnessUv = glazeStripUv;
vGlazeStripClearcoatUv = glazeStripUv;
`;

const fragmentPars = /* glsl */ `
varying vec2 vGlazeStripMapUv;
varying vec2 vGlazeStripNormalUv;
varying vec2 vGlazeStripRoughnessUv;
varying vec2 vGlazeStripClearcoatUv;
varying float vGlazeIsland;
varying float vGlazeHandle;
varying vec3 vGlazeObjectPos;
varying vec3 vGlazeObjectNormal;
uniform float glazeHandleScale;
uniform float glazeIslandEnabled;
uniform float glazeCylindricalStrip;
uniform float glazeMugWallChart;
uniform vec2 glazeStripRepeat;
uniform vec2 glazeStripOffset;

// Mug strap is not a lathe meridian. Object-space triplanar keeps speckles and
// chips round on the tube; baked cylindrical/sagittal charts collapse there.
vec4 glazeHandleTriplanar(sampler2D tex) {
  vec3 blend = abs(normalize(vGlazeObjectNormal));
  // Speckled keeps the soft 6-wide blend. Directional mug glazes sharpen it so
  // the strap does not grow a second fade where the axes trade off.
  float axisPower = glazeMugWallChart > 0.5 ? 24.0 : 6.0;
  blend = pow(blend, vec3(axisPower));
  blend /= max(blend.x + blend.y + blend.z, 1e-5);
  // glazeHandleScale is already wall density (glazeUPerRadian/radius * stripRepeat).
  float scale = max(glazeHandleScale, 1e-5);
  vec3 pos = vGlazeObjectPos;
  vec2 xUv = pos.zy * scale;
  vec2 yUv = pos.xz * scale;
  vec2 zUv = pos.xy * scale;
  // Explicit position derivatives stay stable across the blend; sampling the
  // UV with implicit dFdx/dFdy across a triplanar seam picks anisotropic mips.
  vec4 xSample = textureGrad(tex, xUv, dFdx(pos.zy) * scale, dFdy(pos.zy) * scale);
  vec4 ySample = textureGrad(tex, yUv, dFdx(pos.xz) * scale, dFdy(pos.xz) * scale);
  vec4 zSample = textureGrad(tex, zUv, dFdx(pos.xy) * scale, dFdy(pos.xy) * scale);

  return xSample * blend.x + ySample * blend.y + zSample * blend.z;
}

vec4 glazeBodyIslandTex(sampler2D tex, vec2 discUv, vec2 stripUv) {
  vec4 discSample = textureGrad(tex, discUv, dFdx(discUv), dFdy(discUv));

  // Island mixing off: still honor cylindricalStrip so bowl poured glazes read
  // uv1 through strip uniforms while map textures stay on stable channel 0.
  if (glazeIslandEnabled < 0.5) {
    if (glazeCylindricalStrip > 0.5) {
      return textureGrad(tex, stripUv, dFdx(stripUv), dFdy(stripUv));
    }

    return discSample;
  }

  float islandWidth = fwidth(vGlazeIsland);
  float rampMix = clamp(vGlazeIsland, 0.0, 1.0);
  float stepMix = smoothstep(0.5 - islandWidth, 0.5 + islandWidth, vGlazeIsland);
  // Slow baked ramps have a tiny fwidth; use the vertex weight so the plate
  // inner crease is a real band. Hard 0/1 joins (vase/mug floor ring) keep
  // the 1px step so their projection does not grow a haze.
  float useRamp = 1.0 - smoothstep(0.08, 0.25, islandWidth);
  float islandMix = mix(stepMix, rampMix, useRamp);

  if (islandMix <= 0.0) {
    return discSample;
  }

  vec4 stripSample = textureGrad(tex, stripUv, dFdx(stripUv), dFdy(stripUv));

  if (islandMix >= 1.0) {
    return stripSample;
  }

  return mix(discSample, stripSample, islandMix);
}

vec4 glazeIslandTex(sampler2D tex, vec2 discUv, vec2 stripUv) {
  if (glazeIslandEnabled < 0.5) {
    return glazeBodyIslandTex(tex, discUv, stripUv);
  }

  // Speckled: soft handle weight removes the hard strap ring. Remap so the
  // fillet is mostly triplanar; only a thin outer band still sees body UVs.
  // Directional mug glazes: wall stays on the wall chart (weight capped at
  // 0.9 on-profile → mix 0). The fillet leave ramp (0.9→1) soft-blends into
  // strap triplanar so the body→handle segue is not a hard seam + stretch band.
  float handleMix = glazeMugWallChart > 0.5
    ? smoothstep(0.9, 1.0, clamp(vGlazeHandle, 0.0, 1.0))
    : smoothstep(0.0, 0.35, clamp(vGlazeHandle, 0.0, 1.0));

  if (handleMix <= 0.001) {
    return glazeBodyIslandTex(tex, discUv, stripUv);
  }

  vec4 handleSample = glazeHandleTriplanar(tex);

  if (handleMix >= 0.999) {
    return handleSample;
  }

  return mix(glazeBodyIslandTex(tex, discUv, stripUv), handleSample, handleMix);
}
${footClayFragmentPrelude}
`;

const mapFragment = /* glsl */ `
#ifdef USE_MAP

	vec4 sampledDiffuseColor = glazeIslandTex( map, vMapUv, vGlazeStripMapUv );

	#ifdef DECODE_VIDEO_TEXTURE

		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );

	#endif

	diffuseColor *= sampledDiffuseColor;

#endif
`;

const roughnessmapFragment = /* glsl */ `
float roughnessFactor = roughness;

#ifdef USE_ROUGHNESSMAP

	vec4 texelRoughness = glazeIslandTex( roughnessMap, vRoughnessMapUv, vGlazeStripRoughnessUv );

	roughnessFactor *= texelRoughness.g;

#endif
${footClayRoughnessAssign}
`;

const normalFragmentMaps = /* glsl */ `

#ifdef USE_NORMALMAP_OBJECTSPACE

	normal = glazeIslandTex( normalMap, vNormalMapUv, vGlazeStripNormalUv ).xyz * 2.0 - 1.0;

	#ifdef FLIP_SIDED

		normal = - normal;

	#endif

	#ifdef DOUBLE_SIDED

		normal = normal * faceDirection;

	#endif

	normal = normalize( normalMatrix * normal );

#elif defined( USE_NORMALMAP_TANGENTSPACE )

	// Handle uses triplanar albedo; its TBN still comes from the collapsed
	// cylindrical UVs and re-introduces the streak. Keep geometric normals.
	// Wall-chart glazes only do that once the fillet leave ramp leans handle.
	// The on-wall feather (weight up to 0.9) is body and needs the wall map.
	float glazeBodyNormals = glazeMugWallChart > 0.5
		? 1.0 - step(0.5, smoothstep(0.9, 1.0, clamp(vGlazeHandle, 0.0, 1.0)))
		: step(vGlazeHandle, 0.5);
	if (glazeBodyNormals > 0.5) {
		vec3 mapN = glazeIslandTex( normalMap, vNormalMapUv, vGlazeStripNormalUv ).xyz * 2.0 - 1.0;

		#if defined( USE_PACKED_NORMALMAP )

			mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );

		#endif

		mapN.xy *= normalScale;

		normal = normalize( tbn * mapN );
	}

#elif defined( USE_BUMPMAP )

	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );

#endif
${footClayNormalAssign}
`;

const clearcoatNormalFragmentMaps = /* glsl */ `
#ifdef USE_CLEARCOAT_NORMALMAP

	vec3 clearcoatMapN = glazeIslandTex( clearcoatNormalMap, vClearcoatNormalMapUv, vGlazeStripClearcoatUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;

	clearcoatNormal = normalize( tbn2 * clearcoatMapN );

#endif
`;

const normalFragmentBegin = /* glsl */ `
#if defined( USE_NORMALMAP )
vec2 glazeIslandNormalUv = (glazeIslandEnabled > 0.5 && vGlazeIsland > 0.5) ? vGlazeStripNormalUv : vNormalMapUv;
#define vNormalMapUv glazeIslandNormalUv
#endif
#if defined( USE_CLEARCOAT_NORMALMAP )
vec2 glazeIslandClearcoatUv = (glazeIslandEnabled > 0.5 && vGlazeIsland > 0.5) ? vGlazeStripClearcoatUv : vClearcoatNormalMapUv;
#define vClearcoatNormalMapUv glazeIslandClearcoatUv
#endif
#include <normal_fragment_begin>
#ifdef vNormalMapUv
#undef vNormalMapUv
#endif
#ifdef vClearcoatNormalMapUv
#undef vClearcoatNormalMapUv
#endif
`;

function replaceOnce(source: string, search: string, replacement: string): string {
  if (!source.includes(search)) {
    throw new Error(`glaze island shader missing ${search}`);
  }

  return source.replace(search, replacement);
}

export function applyGlazeIslandShaderPatches(
  vertexShader: string,
  fragmentShader: string,
): { fragmentShader: string; vertexShader: string } {
  let fragment = fragmentShader;

  fragment = replaceOnce(
    fragment,
    "#include <uv_pars_fragment>",
    `#include <uv_pars_fragment>
${fragmentPars}`,
  );
  fragment = replaceOnce(fragment, "#include <map_fragment>", mapFragment);
  fragment = replaceOnce(fragment, "#include <roughnessmap_fragment>", roughnessmapFragment);
  fragment = replaceOnce(fragment, "#include <normal_fragment_begin>", normalFragmentBegin);
  fragment = replaceOnce(fragment, "#include <normal_fragment_maps>", normalFragmentMaps);
  fragment = replaceOnce(
    fragment,
    "#include <clearcoat_normal_fragment_maps>",
    clearcoatNormalFragmentMaps,
  );
  fragment = replaceOnce(
    fragment,
    "#include <lights_physical_fragment>",
    `#include <lights_physical_fragment>
${footClayClearcoatAssign}`,
  );

  return {
    vertexShader: replaceOnce(
      replaceOnce(
        vertexShader,
        "#include <uv_pars_vertex>",
        `#include <uv_pars_vertex>
${vertexPars}`,
      ),
      "#include <uv_vertex>",
      `#include <uv_vertex>
${vertexAssign}`,
    ),
    fragmentShader: fragment,
  };
}

function stripVector(
  value: { x: number; y: number } | undefined,
  fallbackX: number,
  fallbackY: number,
): Vector2 {
  return new Vector2(value?.x ?? fallbackX, value?.y ?? fallbackY);
}

export function attachGlazeIslandUvCompile(material: MeshPhysicalMaterial): void {
  const glazeMaterial = material as GlazeIslandMaterial;
  const previous = glazeMaterial.onBeforeCompile.bind(glazeMaterial);

  // Always the island program. Enable/disable and cylindricalStrip are uniforms.
  glazeMaterial.customProgramCacheKey = () => glazeIslandProgramCacheKey;
  glazeMaterial.userData.glazeIslandUv = Boolean(glazeMaterial.userData.glazeIslandUv);
  glazeMaterial.userData.glazeCylindricalStrip = Boolean(
    glazeMaterial.userData.glazeCylindricalStrip,
  );

  glazeMaterial.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous(shader, renderer);

    const patched = applyGlazeIslandShaderPatches(shader.vertexShader, shader.fragmentShader);

    shader.vertexShader = patched.vertexShader;
    shader.fragmentShader = patched.fragmentShader;
    shader.uniforms.glazeStripRepeat = {
      value: stripVector(glazeMaterial.userData.glazeStripRepeat, 1, 1),
    };
    shader.uniforms.glazeStripOffset = {
      value: stripVector(glazeMaterial.userData.glazeStripOffset, 0, 0),
    };
    shader.uniforms.glazeCylindricalStrip = {
      value: glazeMaterial.userData.glazeCylindricalStrip ? 1 : 0,
    };
    shader.uniforms.glazeHandleScale = {
      value: glazeMaterial.userData.glazeHandleScale ?? 1,
    };
    shader.uniforms.glazeIslandEnabled = {
      value: glazeMaterial.userData.glazeIslandUv ? 1 : 0,
    };
    shader.uniforms.glazeMugWallChart = {
      value: glazeMaterial.userData.glazeMugWallChart ? 1 : 0,
    };
    const footGate = glazeMaterial.userData.footClayGate;
    shader.uniforms.footClayRadial = {
      value: new Vector4(
        footGate?.fullRadius ?? 0.2,
        footGate?.fadeRadius ?? 0.24,
        footGate?.contactY ?? 0,
        footGate?.fullHeight ?? 0.04,
      ),
    };
    shader.uniforms.footClaySpan = {
      value: new Vector4(
        footGate?.fadeHeight ?? 0.06,
        footGate?.normalFull ?? -0.05,
        footGate?.normalFade ?? 0.22,
        1,
      ),
    };
    shader.uniforms.footClayColor = { value: footClayColor };
    glazeMaterial.userData.glazeShader = shader;
  };
}

export function setFootClayGate(material: MeshPhysicalMaterial, gate: FootClayGate): void {
  const glazeMaterial = material as GlazeIslandMaterial;

  glazeMaterial.userData.footClayGate = gate;

  const shader = glazeMaterial.userData.glazeShader;
  const radial = shader?.uniforms.footClayRadial?.value;
  const span = shader?.uniforms.footClaySpan?.value;

  if (radial?.set) {
    radial.set(gate.fullRadius, gate.fadeRadius, gate.contactY, gate.fullHeight);
  }

  if (span?.set) {
    span.set(gate.fadeHeight, gate.normalFull, gate.normalFade, 1);
  }
}

export function setGlazeStripUvTransform(
  material: MeshPhysicalMaterial,
  repeat: { x: number; y: number },
  offset: { x: number; y: number },
): void {
  const glazeMaterial = material as GlazeIslandMaterial;

  glazeMaterial.userData.glazeStripRepeat = repeat;
  glazeMaterial.userData.glazeStripOffset = offset;

  const shader = glazeMaterial.userData.glazeShader;

  if (shader?.uniforms.glazeStripRepeat?.value?.set) {
    shader.uniforms.glazeStripRepeat.value.set(repeat.x, repeat.y);
    shader.uniforms.glazeStripOffset.value.set(offset.x, offset.y);
  }
}

export function setGlazeHandleScale(
  material: MeshPhysicalMaterial,
  scale: number,
): void {
  const glazeMaterial = material as GlazeIslandMaterial;

  glazeMaterial.userData.glazeHandleScale = scale;

  const shader = glazeMaterial.userData.glazeShader;

  if (shader?.uniforms.glazeHandleScale) {
    shader.uniforms.glazeHandleScale.value = scale;
  }
}

export function setGlazeIslandUv(
  material: MeshPhysicalMaterial,
  enabled: boolean,
  cylindricalStrip = false,
): void {
  const glazeMaterial = material as GlazeIslandMaterial;

  glazeMaterial.userData.glazeIslandUv = enabled;
  glazeMaterial.userData.glazeCylindricalStrip = cylindricalStrip;

  const shader = glazeMaterial.userData.glazeShader;

  // Uniform-only updates. Never flip cache key / needsUpdate here — that was
  // orphaning strip uniforms when bowl↔plate or glazed↔marble toggled island.
  if (shader?.uniforms.glazeIslandEnabled) {
    shader.uniforms.glazeIslandEnabled.value = enabled ? 1 : 0;
  }

  if (shader?.uniforms.glazeCylindricalStrip) {
    shader.uniforms.glazeCylindricalStrip.value = cylindricalStrip ? 1 : 0;
  }
}

export function setGlazeMugWallChart(
  material: MeshPhysicalMaterial,
  enabled: boolean,
): void {
  const glazeMaterial = material as GlazeIslandMaterial;

  glazeMaterial.userData.glazeMugWallChart = enabled;

  const shader = glazeMaterial.userData.glazeShader;

  if (shader?.uniforms.glazeMugWallChart) {
    shader.uniforms.glazeMugWallChart.value = enabled ? 1 : 0;
  }
}
