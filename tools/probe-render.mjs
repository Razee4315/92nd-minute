// Browser test helper for numeric frames only. Keep the real match draw,
// lens and pose pipeline, including playerBatch's skin and LOD update.
// SwiftShader does not need to rasterize pixels no test reads.
export function probeDraw(renderer, step, needsPixels) {
  const render = renderer.render
  let paint
  renderer.render = function (scene, camera) {
    // Possession changes inside play(), before the renderer is called.
    // Use that updated state for both the scene and the film pass.
    paint ??= Boolean(needsPixels?.())
    if (paint) return render.call(this, scene, camera)
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld()
    if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld()
    if (scene.isScene) scene.onBeforeRender(this, scene, camera, this.getRenderTarget())
  }
  try {
    // Only wrap one synchronous call. The renderer stays intact for page
    // navigation, animation callbacks, texture preparation and stills.
    return step()
  } finally {
    renderer.render = render
  }
}
