import fs from 'node:fs'
import path from 'node:path'

import hapiVision from '@hapi/vision'
import nunjucks from 'nunjucks'

import { config } from '../../config/config.js'

const nunjucksEnvironment = nunjucks.configure(
  [
    'node_modules/govuk-frontend/dist',
    path.join(config.get('root'), './src/pages')
  ],
  {
    autoescape: true,
    throwOnUndefined: false,
    trimBlocks: true,
    lstripBlocks: true
  }
)

/**
 * Vite's manifest, which maps each source asset to its built, hashed file.
 *
 * @param {string} manifestPath
 * @returns {Record<string, { file: string } | string>}
 * @throws {Error} In production, if the manifest is missing
 */
function loadManifest (manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    if (config.get('env') === 'production') {
      throw new Error(`Vite manifest file not found at ${manifestPath}`)
    }

    console.warn(`Vite manifest file not found at ${manifestPath}. Asset paths may not be resolved correctly.`)

    return {}
  }

  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
}

const assetPath = config.get('assetPath')
const serviceName = config.get('serviceName')

const viteManifest = loadManifest(
  path.join(config.get('root'), '.public/.vite/manifest.json')
)

const viewPlugin = {
  plugin: hapiVision,
  options: {
    engines: {
      njk: {
        compile (src, options) {
          const template = nunjucks.compile(src, options.environment)

          return (context) => template.render(context)
        }
      }
    },
    compileOptions: {
      environment: nunjucksEnvironment
    },
    relativeTo: config.get('root'),
    path: 'src/pages',
    isCached: config.get('env') === 'production',
    context: () => ({
      assetPath: `${assetPath}/assets`,
      getAssetPath (asset) {
        const manifestEntry = viteManifest?.[asset]

        const viteAsset = typeof manifestEntry === 'object'
          ? manifestEntry?.file
          : manifestEntry

        return `${assetPath}/${viteAsset ?? asset}`
      },
      serviceName
    })
  }
}

export { loadManifest, viewPlugin }
