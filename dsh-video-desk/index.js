/**
 * Video Desk — bundle entry (Host half).
 *
 * The implementation lives in ./lib/main.js and is imported with a cache-busting
 * specifier so that re-activating the bundle during development loads the current
 * code instead of the ESM module instance cached at first activation.
 */
export const inject = ['tools', 'webServer']

export async function apply (ctx, config = {}) {
  const module = await import(`./lib/main.js?v=${Date.now()}`)
  return module.apply(ctx, config)
}
