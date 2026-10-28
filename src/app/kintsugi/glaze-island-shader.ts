import { Vector2, type MeshPhysicalMaterial, type WebGLProgramParametersWithUniforms } from "three";

export const glazeStripUvAttribute = "aGlazeStripUv";
export const glazeIslandAttribute = "aGlazeIsland";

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
    glazeIslandUv?: boolean;
    glazeShader?: WebGLProgramParametersWithUniforms;
    glazeStripOffset?: { x: number; y: number };
    glazeStripRepeat?: { x: number; y: number };
  };
};

const vertexPars = /* glsl */ `
attribute vec2 aGlazeStripUv;
attribute float aGlazeIsland;
#if !defined(USE_UV1)
attribute vec2 uv1;
#endif
uniform vec2 glazeStripRepeat;
uniform vec2 glazeStripOffset;
uniform float glazeCylindricalStrip;
varying vec2 vGlazeStripMapUv;
varying vec2 vGlazeStripNormalUv;
varying vec2 vGlazeStripRoughnessUv;
varying vec2 vGlazeStripClearcoatUv;
varying float vGlazeIsland;
`;

const vertexAssign = /* glsl */ `
vGlazeIsland = aGlazeIsland;
vec2 glazeStripSource = glazeCylindricalStrip > 0.5 ? uv1 : aGlazeStripUv;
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

vec4 glazeIslandTex(sampler2D tex, vec2 discUv, vec2 stripUv) {
  vec4 discSample = textureGrad(tex, discUv, dFdx(discUv), dFdy(discUv));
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

	vec3 mapN = glazeIslandTex( normalMap, vNormalMapUv, vGlazeStripNormalUv ).xyz * 2.0 - 1.0;

	#if defined( USE_PACKED_NORMALMAP )

		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );

	#endif

	mapN.xy *= normalScale;

	normal = normalize( tbn * mapN );

#elif defined( USE_BUMPMAP )

	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );

#endif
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
vec2 glazeIslandNormalUv = vGlazeIsland > 0.5 ? vGlazeStripNormalUv : vNormalMapUv;
#define vNormalMapUv glazeIslandNormalUv
#endif
#if defined( USE_CLEARCOAT_NORMALMAP )
vec2 glazeIslandClearcoatUv = vGlazeIsland > 0.5 ? vGlazeStripClearcoatUv : vClearcoatNormalMapUv;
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
    fragmentShader: replaceOnce(
      replaceOnce(
        replaceOnce(
          replaceOnce(
            replaceOnce(
              replaceOnce(
                fragmentShader,
                "#include <uv_pars_fragment>",
                `#include <uv_pars_fragment>
${fragmentPars}`,
              ),
              "#include <map_fragment>",
              mapFragment,
            ),
            "#include <roughnessmap_fragment>",
            roughnessmapFragment,
          ),
          "#include <normal_fragment_begin>",
          normalFragmentBegin,
        ),
        "#include <normal_fragment_maps>",
        normalFragmentMaps,
      ),
      "#include <clearcoat_normal_fragment_maps>",
      clearcoatNormalFragmentMaps,
    ),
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

  glazeMaterial.customProgramCacheKey = () =>
    glazeMaterial.userData.glazeIslandUv ? "glaze-island-uv-ramp-mix" : "glaze-std";

  glazeMaterial.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous(shader, renderer);

    if (!glazeMaterial.userData.glazeIslandUv) {
      return;
    }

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
    glazeMaterial.userData.glazeShader = shader;
  };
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

export function setGlazeIslandUv(
  material: MeshPhysicalMaterial,
  enabled: boolean,
  cylindricalStrip = false,
): void {
  const glazeMaterial = material as GlazeIslandMaterial;
  const islandChanged = glazeMaterial.userData.glazeIslandUv !== enabled;

  glazeMaterial.userData.glazeIslandUv = enabled;
  glazeMaterial.userData.glazeCylindricalStrip = cylindricalStrip;

  const shader = glazeMaterial.userData.glazeShader;

  if (shader?.uniforms.glazeCylindricalStrip) {
    shader.uniforms.glazeCylindricalStrip.value = cylindricalStrip ? 1 : 0;
  }

  if (islandChanged) {
    glazeMaterial.needsUpdate = true;
  }
}
