// TSL builds shader graphs dynamically; its static types reject valid graphs (e.g. vec3 mixes), so it is re-exported untyped.
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const {
  BRDF_Lambert, Break, Fn, If, Loop, PCFShadowFilter, abs, agxToneMapping, asin, atan, attribute, builtinAOContext, builtinShadowContext, cameraFar, cameraNear, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, convertToTexture, cos, diffuseColor, dot, exp, float, floor, fog, fract, fwidth, getScreenPosition, hash, instanceIndex, interleavedGradientNoise, isBackgroundDepth, int, ivec2, inverse, specularColor, specularColorBlended, specularF90, log2, luminance, max, min, mix, mod, mrt, normalFlat, normalMap, normalView, normalWorld, normalWorldGeometry, normalize, packNormalToRGB, pass, perspectiveDepthToViewZ, positionGeometry, positionLocal, positionView, positionViewDirection, positionWorld, positionWorldDirection, pow, rand, reference, reflect, renderGroup, sRGBTransferOETF, sample, saturate, screenCoordinate, screenUV, sin, smoothstep, sqrt, texture, texture3D, textureLoad, transformNormalToView, uniform, uniformArray, unpackRGBToNormal, uv, varying, vec2, vec3, vec4, velocity, vertexColor, vertexStage, viewportDepthTexture, viewportSharedTexture, vogelDiskSample,
} = TSL as any;
