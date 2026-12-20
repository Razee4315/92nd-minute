import * as T from 'three'
import { detail, mobileGpu } from './stage'
import {
  HEAD_CALIBRATION,
  type HeadId,
  type PlayerIdentity,
  type PlayerLookProfile,
} from './rosterIdentities'

type PortraitLookState = {
  prevCompile: T.MeshStandardMaterial['onBeforeCompile']
  skinShift: { value: T.Vector3 }
  sssTint: { value: T.Vector3 }
  hairTint: { value: T.Vector3 }
  params: { value: T.Vector4 } // x=flush, y=skinSheen, z=hairSheen, w=hairGate
  detail: { value: number }
  mobile: { value: number }
  // Optional handles to athlete.ts uniforms captured on compile
  beardUniform?: { value: number }
  irisUniform?: { value: T.Color }
  pendingBeard: number
  pendingIris: number
}

type BodyLookState = {
  prevCompile: T.MeshStandardMaterial['onBeforeCompile']
  bodySkinMul: { value: T.Vector3 }
  sssTint: { value: T.Vector3 }
  armbandA: { value: T.Color }
  armbandB: { value: T.Color }
  bootAccent: { value: T.Color }
  gloveAccent: { value: T.Color }
  params: { value: T.Vector4 } // x=skinSheen, y=wristTape, z=captain, w=isKeeper
  detail: { value: number }
  mobile: { value: number }
  bootUniform?: { value: T.Color }
  pendingBoot: number
}

export type PlayerLookHandle = {
  head: HeadId
  rosterId: number
  bodyCompInv: T.Vector3
  portraitState: PortraitLookState | null
  bodyState: BodyLookState | null
  hairMesh: T.SkinnedMesh | null
}

const mobileFlag = { value: mobileGpu ? 1 : 0 }

// Shared onBeforeCompile callback for all player portraits so every face shares 1 WebGL program.
function compilePortraitLook(
  this: T.MeshStandardMaterial,
  shader: T.WebGLProgramParametersWithUniforms,
  renderer: T.WebGLRenderer,
) {
  const state = this.userData.__portraitLook as PortraitLookState | undefined
  if (!state) return
  state.prevCompile.call(this, shader, renderer)

  shader.uniforms.uLookSkinShift = state.skinShift
  shader.uniforms.uLookSssTint = state.sssTint
  shader.uniforms.uLookHairTint = state.hairTint
  shader.uniforms.uLookFaceParams = state.params
  shader.uniforms.uLookDetail = state.detail
  shader.uniforms.uLookMobile = state.mobile

  if (shader.uniforms.beard && typeof shader.uniforms.beard.value === 'number') {
    state.beardUniform = shader.uniforms.beard as { value: number }
    state.beardUniform.value = state.pendingBeard
  }
  if (shader.uniforms.iris && shader.uniforms.iris.value instanceof T.Color) {
    state.irisUniform = shader.uniforms.iris as { value: T.Color }
    state.irisUniform.value.setHex(state.pendingIris)
  }

  shader.vertexShader =
    'varying vec3 vLookPos;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vLookPos = position;',
    )

  shader.fragmentShader =
    'varying vec3 vLookPos;\n' +
    'uniform vec3 uLookSkinShift, uLookSssTint, uLookHairTint;\n' +
    'uniform vec4 uLookFaceParams;\n' +
    'uniform float uLookDetail, uLookMobile;\n' +
    'float lkGauss(float d) { return exp(-d * d); }\n' +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float lkAx = abs(vLookPos.x);
        float lkY = vLookPos.y;
        float lkZ = vLookPos.z;
        bool lkEye = vMapUv.y < 0.15 && vMapUv.x > 0.18 && vMapUv.x < 0.35 && lkY > 1.66 && lkY < 1.71;
        bool lkMouthIn = vMapUv.y < 0.40 && lkY < 1.65 && lkY > 1.57 && lkZ > 0.055;
        // Geometric + luminance-gated hair mask so receding hairlines (m010) and dark skin (m007) stay crisp.
        float lkDarkGate = 1.0 - smoothstep(uLookFaceParams.w * 0.55, uLookFaceParams.w, diffuseColor.r);
        float lkCrown = smoothstep(1.724, 1.772, lkY) * mix(lkDarkGate, 1.0, smoothstep(1.758, 1.785, lkY));
        float lkBackHair = smoothstep(0.025, -0.022, lkZ) * smoothstep(1.585, 1.645, lkY) * mix(lkDarkGate, 1.0, smoothstep(1.66, 1.73, lkY));
        float lkSideHair = smoothstep(0.068, 0.088, lkAx) * smoothstep(1.682, 1.732, lkY) * smoothstep(0.055, 0.012, lkZ) * lkDarkGate;
        float lkHairMask = clamp(max(lkCrown, max(lkBackHair, lkSideHair)), 0.0, 1.0);
        float lkSkinMask = (lkEye || lkMouthIn) ? 0.0 : (1.0 - lkHairMask);

        // Apply calibrated per-player skin tone & undertone variation cleanly to skin only.
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uLookSkinShift, lkSkinMask);

        // Anatomical facial color zones: subtle cheek/nose/ear warmth & sculpted crevice AO.
        float lkFront = smoothstep(0.048, 0.105, lkZ);
        float lkCheek = lkFront * lkGauss((lkAx - 0.044) / 0.028) * lkGauss((lkY - 1.648) / 0.024);
        float lkNoseTip = smoothstep(0.118, 0.146, lkZ) * lkGauss(lkAx / 0.016) * lkGauss((lkY - 1.646) / 0.020);
        float lkEar = smoothstep(0.074, 0.094, lkAx) * smoothstep(-0.025, 0.018, lkZ) * (1.0 - smoothstep(0.025, 0.052, lkZ)) * lkGauss((lkY - 1.655) / 0.036);
        float lkEarNose = clamp(lkEar + lkNoseTip * 0.85, 0.0, 1.0);
        float lkWarmZone = clamp(lkCheek * 0.85 + lkNoseTip * 0.72 + lkEar * 0.75, 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0 + uLookFaceParams.x * 1.15, 1.0 - uLookFaceParams.x * 0.35, 1.0 - uLookFaceParams.x * 0.55), lkWarmZone * lkSkinMask);

        // Subtle healthy lip saturation & sculpted socket/neck-collar occlusion for broadcast depth.
        float lkLip = smoothstep(0.104, 0.128, lkZ) * lkGauss(lkAx / 0.025) * lkGauss((lkY - 1.611) / 0.010) * lkSkinMask;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.03, 0.94, 0.93), lkLip * 0.45);
        float lkSocketAo = lkFront * lkGauss((lkAx - 0.031) / 0.017) * lkGauss((lkY - 1.688) / 0.014) * lkSkinMask;
        float lkCollarAo = (1.0 - smoothstep(1.485, 1.545, lkY)) * lkSkinMask;
        diffuseColor.rgb *= 1.0 - 0.075 * lkSocketAo - 0.10 * lkCollarAo;

        // Per-player hair tone shift on scalp hair only.
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uLookHairTint, lkHairMask);

        // Crisp limbal ring definition around the iris on close-ups.
        if (lkEye) {
          float lkIrisR = length((vMapUv - vec2(0.263, 0.068)) * vec2(1.0, 0.91));
          float lkLimbal = lkGauss((lkIrisR - 0.0118) / 0.0022);
          diffuseColor.rgb *= 1.0 - 0.28 * lkLimbal;
        }
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        // Anatomical facial roughness: T-zone, upper cheekbones and lips catch subtle floodlight sheen.
        float lkTZone = smoothstep(0.088, 0.132, lkZ) * (
          lkGauss(lkAx / 0.034) * lkGauss((lkY - 1.720) / 0.024) +
          lkGauss(lkAx / 0.014) * lkGauss((lkY - 1.668) / 0.028)
        );
        float lkCheekHi = smoothstep(0.075, 0.115, lkZ) * lkGauss((lkAx - 0.043) / 0.022) * lkGauss((lkY - 1.656) / 0.018);
        float lkOilZone = clamp(lkTZone * 0.85 + lkCheekHi * 0.72 + lkLip * 0.9, 0.0, 1.0);
        if (lkEye) {
          roughnessFactor = 0.15;
        } else if (lkSkinMask > 0.05) {
          float lkHi = (uLookMobile < 0.5 || uLookDetail > 0.5) ? 1.0 : 0.45;
          roughnessFactor = clamp(roughnessFactor - uLookFaceParams.y * lkOilZone * 0.16 * lkSkinMask * lkHi, 0.34, 0.94);
        }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        // Physically grounded warm subsurface scatter wrap around the light terminator & ear/nose rim.
        vec3 lkViewDir = normalize(vViewPosition);
        float lkNdotV = clamp(dot(normal, lkViewDir), 0.0, 1.0);
        float lkLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
        float lkTerm = smoothstep(0.015, 0.24, lkLit) * (1.0 - smoothstep(0.32, 0.96, lkLit));
        float lkRim = pow(max(0.0001, 1.0 - lkNdotV), 2.35) * (0.38 + 0.62 * lkEarNose) * smoothstep(0.01, 0.14, lkLit);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uLookSssTint * lkSkinMask * (0.68 * lkTerm + 0.44 * lkRim);
        // Subtle shifted-normal anisotropic crown hair sheen under stadium lights.
        if (lkHairMask > 0.02 && (uLookMobile < 0.5 || uLookDetail > 0.5)) {
          vec3 lkHairHalf = normalize(lkViewDir + vec3(0.0, 0.78, 0.28));
          vec3 lkShiftedN = normalize(normal + vec3(0.0, 0.22, 0.0));
          float lkSheen = pow(max(0.0001, clamp(dot(lkShiftedN, lkHairHalf), 0.0, 1.0)), 16.0);
          reflectedLight.directSpecular += diffuseColor.rgb * lkSheen * uLookFaceParams.z * lkHairMask * (0.45 + 0.85 * lkLit);
        }
        `,
      )
}

// Shared onBeforeCompile callback for all player bodies so every kit/body shares 1 WebGL program.
function compileBodyLook(
  this: T.MeshStandardMaterial,
  shader: T.WebGLProgramParametersWithUniforms,
  renderer: T.WebGLRenderer,
) {
  const state = this.userData.__bodyLook as BodyLookState | undefined
  if (!state) return
  state.prevCompile.call(this, shader, renderer)

  shader.uniforms.uLookBodySkinMul = state.bodySkinMul
  shader.uniforms.uLookBodySssTint = state.sssTint
  shader.uniforms.uLookArmbandA = state.armbandA
  shader.uniforms.uLookArmbandB = state.armbandB
  shader.uniforms.uLookBootAccent = state.bootAccent
  shader.uniforms.uLookGloveAccent = state.gloveAccent
  shader.uniforms.uLookBodyParams = state.params
  shader.uniforms.uLookBodyDetail = state.detail
  shader.uniforms.uLookBodyMobile = state.mobile

  if (shader.uniforms.boot && shader.uniforms.boot.value instanceof T.Color) {
    state.bootUniform = shader.uniforms.boot as { value: T.Color }
    state.bootUniform.value.setHex(state.pendingBoot)
  }

  shader.vertexShader =
    'varying vec3 vLookBodyPos;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vLookBodyPos = position;',
    )

  shader.fragmentShader =
    'varying vec3 vLookBodyPos;\n' +
    'uniform vec3 uLookBodySkinMul, uLookBodySssTint, uLookArmbandA, uLookArmbandB, uLookBootAccent, uLookGloveAccent;\n' +
    'uniform vec4 uLookBodyParams;\n' +
    'uniform float uLookBodyDetail, uLookBodyMobile;\n' +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 lkBSt = vec2(vMapUv.x, 1.0 - vMapUv.y) * 1024.0;
        float lkBEd = min(lkBSt.x, 1024.0 - lkBSt.x);
        float lkBAx = abs(vLookBodyPos.x);
        float lkBY = vLookBodyPos.y;
        float lkBZ = vLookBodyPos.z;
        bool lkBGlove = uLookBodyParams.w > 0.5 && lkBAx > 0.566;
        bool lkBSkin = !lkBGlove && (
          (lkBEd < 302.0 && lkBSt.y >= 209.0 && lkBSt.y < 322.0) ||
          (lkBEd < 304.0 && lkBSt.y >= 594.0 && lkBAx > 0.287)
        );
        bool lkBShoe = lkBY < 0.155 && lkBSt.y > 700.0;
        float lkTapeMask = 0.0;
        float lkBandMask = 0.0;
        if (lkBSkin) {
          // Exact head-to-body calibration + per-player skin variation.
          diffuseColor.rgb *= uLookBodySkinMul;
          // Subtle anatomical knee/elbow/sleeve-cuff occlusion for grounded 3D limb depth.
          float lkKneeD = (lkBY - 0.505) / 0.055;
          float lkKneeWarm = exp(-lkKneeD * lkKneeD) * smoothstep(0.0, 0.06, lkBZ);
          float lkCuffAo = 1.0 - smoothstep(0.287, 0.304, lkBAx);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.03, 0.99, 0.97), lkKneeWarm * 0.42);
          diffuseColor.rgb *= 1.0 - 0.09 * lkCuffAo * step(0.287, lkBAx);

          // Athletic wrist tape (1 = left, 2 = right, 3 = both).
          float lkTapeCode = uLookBodyParams.y;
          if (lkTapeCode > 0.5 && lkBAx > 0.524 && lkBAx < 0.564) {
            bool lkOnSide = (lkTapeCode > 2.5) ||
              (lkTapeCode < 1.5 && vLookBodyPos.x > 0.0) ||
              (lkTapeCode > 1.5 && lkTapeCode < 2.5 && vLookBodyPos.x < 0.0);
            if (lkOnSide) {
              float lkEdge = smoothstep(0.524, 0.529, lkBAx) * (1.0 - smoothstep(0.559, 0.564, lkBAx));
              float lkWrap = 0.93 + 0.07 * sin(lkBAx * 420.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.82) * lkWrap, lkEdge);
              lkTapeMask = lkEdge;
            }
          }

          // Captain armband on left upper bicep just below the sleeve cuff.
          if (uLookBodyParams.z > 0.5 && vLookBodyPos.x > 0.296 && vLookBodyPos.x < 0.346 && lkBY > 1.12) {
            float lkBand = smoothstep(0.296, 0.301, vLookBodyPos.x) * (1.0 - smoothstep(0.341, 0.346, vLookBodyPos.x));
            float lkStripe = 1.0 - smoothstep(0.005, 0.009, abs(vLookBodyPos.x - 0.321));
            vec3 lkBandCol = mix(uLookArmbandA, uLookArmbandB, lkStripe);
            diffuseColor.rgb = mix(diffuseColor.rgb, lkBandCol * 0.92, lkBand);
            lkBandMask = lkBand;
          }
        } else if (lkBGlove) {
          // Subtle club-matched backhand trim on goalkeeper gloves, keeping palm latex crisp.
          float lkBackhand = smoothstep(0.09, 0.03, lkBZ) * smoothstep(0.602, 0.625, lkBAx);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, uLookGloveAccent, 0.42), lkBackhand);
        } else if (lkBShoe) {
          // Sleek heel counter / soleplate trim accent on modern football boots.
          float lkHeelTab = (1.0 - smoothstep(0.018, 0.052, lkBZ)) * smoothstep(0.028, 0.072, lkBY) * (1.0 - smoothstep(0.088, 0.118, lkBY));
          diffuseColor.rgb = mix(diffuseColor.rgb, uLookBootAccent * 0.72, lkHeelTab * 0.55);
        }
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        if (lkBSkin) {
          float lkSkinBare = (1.0 - lkTapeMask) * (1.0 - lkBandMask);
          float lkBodyRough = mix(0.57, 0.47, uLookBodyParams.x);
          roughnessFactor = mix(roughnessFactor, lkBodyRough, lkSkinBare);
          if (lkTapeMask > 0.1) roughnessFactor = mix(roughnessFactor, 0.78, lkTapeMask);
          if (lkBandMask > 0.1) roughnessFactor = mix(roughnessFactor, 0.52, lkBandMask);
        } else if (lkBShoe) {
          roughnessFactor = mix(0.62, 0.44, smoothstep(0.022, 0.065, lkBY));
        }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        if (lkBSkin) {
          float lkSkinBare = (1.0 - lkTapeMask) * (1.0 - lkBandMask);
          if (lkSkinBare > 0.02) {
            float lkBLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
            float lkBTerm = smoothstep(0.02, 0.25, lkBLit) * (1.0 - smoothstep(0.34, 0.96, lkBLit));
            float lkBRim = pow(max(0.0001, 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0)), 2.5) * smoothstep(0.01, 0.15, lkBLit);
            reflectedLight.indirectDiffuse += diffuseColor.rgb * uLookBodySssTint * lkSkinBare * (0.52 * lkBTerm + 0.28 * lkBRim);
          }
        }
        `,
      )
}

/** Extract the already-loaded face normal map from any m301 portrait in the squad (0 extra fetches). */
export function findSharedFaceNormal(groups: Iterable<T.Group>): T.Texture | null {
  for (const group of groups) {
    let found: T.Texture | null = null
    group.traverse((obj) => {
      if (found || !(obj instanceof T.SkinnedMesh)) return
      if (!obj.morphTargetInfluences || obj.morphTargetInfluences.length === 0) return
      const mat = obj.material
      if (mat instanceof T.MeshStandardMaterial && mat.normalMap) {
        found = mat.normalMap
      }
    })
    if (found) return found
  }
  return null
}

/**
 * Attach skin-rendering, facial-shading and athletic-look layers to an athlete() group.
 * Does not touch shirt torso printing or athlete.ts source internals; composes cleanly via
 * standard Three.js shader chunks and shared program cache keys.
 */
export function attachPlayerLook(
  group: T.Group,
  rosterId: number,
  head: HeadId,
  sharedFaceNormal: T.Texture | null,
): PlayerLookHandle {
  let bodyMesh: T.SkinnedMesh | null = null
  let portraitMesh: T.SkinnedMesh | null = null
  let hairMesh: T.SkinnedMesh | null = null

  group.traverse((obj) => {
    if (!(obj instanceof T.SkinnedMesh)) return
    if (obj.name.startsWith('kit-')) bodyMesh = obj
    else if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) portraitMesh = obj
    else hairMesh = obj
  })

  const cal = HEAD_CALIBRATION[head]
  const bodyCompInv = new T.Vector3(1, 1, 1)

  let portraitState: PortraitLookState | null = null
  if (portraitMesh) {
    const mat = (portraitMesh as T.SkinnedMesh).material
    if (mat instanceof T.MeshStandardMaterial) {
      // Remove athlete.ts's whole-head complexion multiplier from eyes/teeth/hair and
      // compensate body skin identically so face & limbs stay 100% matched.
      const c = mat.color
      if (c.r > 0.1 && c.g > 0.1 && c.b > 0.1) {
        bodyCompInv.set(1 / c.r, 1 / c.g, 1 / c.b)
        mat.color.setRGB(1, 1, 1)
      }
      if (!mat.normalMap && sharedFaceNormal) {
        mat.normalMap = sharedFaceNormal
        mat.normalScale.set(cal.normalScale, -cal.normalScale)
      }
      portraitState = {
        prevCompile: mat.onBeforeCompile,
        skinShift: { value: new T.Vector3(1, 1, 1) },
        sssTint: { value: new T.Vector3(0.2, 0.08, 0.045) },
        hairTint: { value: new T.Vector3(1, 1, 1) },
        params: { value: new T.Vector4(0.035, 0.65, 0.25, cal.hairGate) },
        detail,
        mobile: mobileFlag,
        pendingBeard: 0,
        pendingIris: 0x8a7558,
      }
      mat.userData.__portraitLook = portraitState
      const prevKey = mat.customProgramCacheKey?.bind(mat)
      mat.customProgramCacheKey = () =>
        (prevKey ? prevKey() + '|' : '') + 'player-face-look-v1'
      mat.onBeforeCompile = compilePortraitLook
      mat.needsUpdate = true
    }
  }

  let bodyState: BodyLookState | null = null
  if (bodyMesh) {
    const mat = (bodyMesh as T.SkinnedMesh).material
    if (mat instanceof T.MeshStandardMaterial) {
      bodyState = {
        prevCompile: mat.onBeforeCompile,
        bodySkinMul: { value: new T.Vector3(1, 1, 1) },
        sssTint: { value: new T.Vector3(0.2, 0.08, 0.045) },
        armbandA: { value: new T.Color(0xffdd4a) },
        armbandB: { value: new T.Color(0x102e71) },
        bootAccent: { value: new T.Color(0x18202c) },
        gloveAccent: { value: new T.Color(0x141929) },
        params: { value: new T.Vector4(0.65, 0, 0, Math.abs(rosterId) === 1 ? 1 : 0) },
        detail,
        mobile: mobileFlag,
        pendingBoot: 0x1a1d29,
      }
      mat.userData.__bodyLook = bodyState
      const prevKey = mat.customProgramCacheKey?.bind(mat)
      mat.customProgramCacheKey = () =>
        (prevKey ? prevKey() + '|' : '') + 'player-body-look-v1'
      mat.onBeforeCompile = compileBodyLook
      mat.needsUpdate = true
    }
  }

  return {
    head,
    rosterId,
    bodyCompInv,
    portraitState,
    bodyState,
    hairMesh,
  }
}

/**
 * Update an actor's visual look to match the given fictional player identity.
 * Safe to call repeatedly on club switches (zero shader recompilation, uniform-only update).
 */
export function applyPlayerLook(
  handle: PlayerLookHandle,
  identity: PlayerIdentity,
  clubSecondaryHex?: string,
) {
  const look: PlayerLookProfile = identity.look
  const cal = HEAD_CALIBRATION[handle.head]

  if (handle.portraitState) {
    const ps = handle.portraitState
    ps.skinShift.value.set(look.skinShift[0], look.skinShift[1], look.skinShift[2])
    ps.sssTint.value.set(look.sssTint[0], look.sssTint[1], look.sssTint[2])
    ps.hairTint.value.set(look.hairTint[0], look.hairTint[1], look.hairTint[2])
    ps.params.value.set(look.flush, look.skinSheen, look.hairSheen, cal.hairGate)
    ps.pendingBeard = look.beard
    ps.pendingIris = look.irisHex
    if (ps.beardUniform) ps.beardUniform.value = look.beard
    if (ps.irisUniform) ps.irisUniform.value.setHex(look.irisHex)
  }

  if (handle.bodyState) {
    const bs = handle.bodyState
    bs.bodySkinMul.value.set(
      handle.bodyCompInv.x * look.bodySkinMul[0],
      handle.bodyCompInv.y * look.bodySkinMul[1],
      handle.bodyCompInv.z * look.bodySkinMul[2],
    )
    bs.sssTint.value.set(look.sssTint[0], look.sssTint[1], look.sssTint[2])
    bs.armbandA.value.setHex(look.armbandPrimary)
    bs.armbandB.value.setHex(look.armbandAccent)
    bs.bootAccent.value.setHex(look.bootAccentHex)
    if (clubSecondaryHex) bs.gloveAccent.value.set(clubSecondaryHex)
    bs.params.value.set(
      look.skinSheen,
      look.wristTape,
      look.captain ? 1 : 0,
      Math.abs(handle.rosterId) === 1 ? 1 : 0,
    )
    bs.pendingBoot = look.bootHex
    if (bs.bootUniform) bs.bootUniform.value.setHex(look.bootHex)
  }

  if (handle.hairMesh && handle.hairMesh.material instanceof T.MeshStandardMaterial) {
    handle.hairMesh.material.color.setRGB(look.hairTint[0], look.hairTint[1], look.hairTint[2])
  }
}
