/**
 * Local storage for the video desk.
 *
 * The data root is portable: it lives under the DSH home by default, so sharing
 * the plugin never points a recipient at one machine's drive letter. Override it
 * with the bundle's `config.dataRoot` or the `VIDEO_DESK_DIR` environment variable.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function resolveDataRoot (override) {
  if (override) return path.resolve(override)
  if (process.env.VIDEO_DESK_DIR) return path.resolve(process.env.VIDEO_DESK_DIR)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'video-desk-data')
}

export const DEFAULT_DATA_ROOT = resolveDataRoot()

export function createStore ({ dataRoot = resolveDataRoot() } = {}) {
  const root = path.resolve(dataRoot)
  const configPath = path.join(root, 'config.json')
  const libraryPath = path.join(root, 'library.json')
  const videosDir = path.join(root, 'videos')
  const reportsDir = path.join(root, 'reports')

  let configCache = null
  let libraryCache = null

  function ensureDirs () {
    for (const dir of [root, videosDir, reportsDir]) fs.mkdirSync(dir, { recursive: true })
  }

  function readJson (file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return fallback
    }
  }

  function writeJson (file, value) {
    ensureDirs()
    const temp = `${file}.tmp`
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8')
    fs.renameSync(temp, file)
  }

  function loadConfig () {
    if (configCache) return configCache
    configCache = { cookie: '', sessdata: '', keywords: [], createdAt: new Date().toISOString(), ...readJson(configPath, {}) }
    return configCache
  }

  function saveConfig (patch) {
    configCache = { ...loadConfig(), ...patch, updatedAt: new Date().toISOString() }
    writeJson(configPath, configCache)
    return configCache
  }

  function loadLibrary () {
    if (libraryCache) return libraryCache
    const loaded = readJson(libraryPath, null)
    libraryCache = loaded && loaded.videos ? loaded : { version: 1, videos: {} }
    return libraryCache
  }

  function saveLibrary () {
    writeJson(libraryPath, libraryCache || loadLibrary())
  }

  function videoDir (bvid) {
    const dir = path.join(videosDir, bvid)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  const api = {
    root,
    reportsDir,
    configPath,
    ensureDirs,
    loadConfig,
    saveConfig,
    loadLibrary,
    saveLibrary,

    getVideo (bvid) {
      return loadLibrary().videos[bvid]
    },

    listVideos () {
      return Object.values(loadLibrary().videos)
    },

    upsertVideo (bvid, patch) {
      const library = loadLibrary()
      const previous = library.videos[bvid] || { bvid, addedAt: new Date().toISOString() }
      library.videos[bvid] = { ...previous, ...patch, bvid, updatedAt: new Date().toISOString() }
      saveLibrary()
      return library.videos[bvid]
    },

    writeVideoFile (bvid, name, value) {
      writeJson(path.join(videoDir(bvid), name), value)
    },

    readVideoFile (bvid, name) {
      return readJson(path.join(videoDir(bvid), name), null)
    },

    hasVideoFile (bvid, name) {
      return fs.existsSync(path.join(videoDir(bvid), name))
    },

    writeReport (name, markdown) {
      ensureDirs()
      const file = path.join(reportsDir, name)
      fs.writeFileSync(file, markdown, 'utf8')
      return file
    },
  }

  return api
}
