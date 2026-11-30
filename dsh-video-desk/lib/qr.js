/**
 * Minimal QR Code encoder (byte mode, ECC level M, versions 1-10).
 *
 * Written here because the desk must stay dependency-free and the machine has no
 * QR package. The structure follows the ISO/IEC 18004 references used by the
 * widely deployed `qrcode-generator` implementation: same data placement, same
 * format-information mapping, same mask formulas.
 */

const VERSIONS_M = {
  1: { ec: 10, blocks: [[1, 16]] },
  2: { ec: 16, blocks: [[1, 28]] },
  3: { ec: 26, blocks: [[1, 44]] },
  4: { ec: 18, blocks: [[2, 32]] },
  5: { ec: 24, blocks: [[2, 43]] },
  6: { ec: 16, blocks: [[4, 27]] },
  7: { ec: 18, blocks: [[4, 31]] },
  8: { ec: 22, blocks: [[2, 38], [2, 39]] },
  9: { ec: 22, blocks: [[3, 36], [2, 37]] },
  10: { ec: 26, blocks: [[4, 43], [1, 44]] },
}

const ALIGNMENT = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
}

// GF(256) tables with primitive polynomial 0x11d.
const EXP = new Array(256)
const LOG = new Array(256)
;(function buildTables () {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  EXP[255] = EXP[0]
})()

const gmul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a] + LOG[b]) % 255])

function generatorPoly (ecCount) {
  let poly = [1]
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gmul(poly[j], EXP[i])
    }
    poly = next
  }
  return poly
}

function rsRemainder (data, ecCount) {
  const poly = generatorPoly(ecCount)
  const remainder = new Array(ecCount).fill(0)
  for (const byte of data) {
    const factor = byte ^ remainder[0]
    remainder.shift()
    remainder.push(0)
    for (let i = 0; i < ecCount; i++) remainder[i] ^= gmul(poly[i + 1], factor)
  }
  return remainder
}

function totalDataBytes (version) {
  const spec = VERSIONS_M[version]
  return spec.blocks.reduce((sum, [count, dataLen]) => sum + count * dataLen, 0)
}

function chooseVersion (byteLength) {
  for (let version = 1; version <= 10; version++) {
    const lengthBits = version < 10 ? 8 : 16
    if (4 + lengthBits + byteLength * 8 <= totalDataBytes(version) * 8) return version
  }
  throw new Error('QR payload too large for versions 1-10')
}

function bchFormat (data) {
  let value = data << 10
  while (bitLength(value) - bitLength(0x537) >= 0) value ^= 0x537 << (bitLength(value) - bitLength(0x537))
  return ((data << 10) | value) ^ 0x5412
}

function bitLength (value) {
  let length = 0
  while (value !== 0) {
    length++
    value >>>= 1
  }
  return length
}

function bchVersion (version) {
  let value = version << 12
  while (bitLength(value) - bitLength(0x1f25) >= 0) value ^= 0x1f25 << (bitLength(value) - bitLength(0x1f25))
  return (version << 12) | value
}

const MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
]

function makeDataBits (bytes, version) {
  const bits = []
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1)
  }
  push(4, 4) // byte mode
  push(bytes.length, version < 10 ? 8 : 16)
  for (const byte of bytes) push(byte, 8)

  const capacity = totalDataBytes(version) * 8
  const terminator = Math.min(4, capacity - bits.length)
  for (let i = 0; i < terminator; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)

  const dataBytes = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
    dataBytes.push(byte)
  }
  let pad = 0
  while (dataBytes.length < totalDataBytes(version)) {
    dataBytes.push(pad % 2 === 0 ? 0xec : 0x11)
    pad++
  }
  return dataBytes
}

function interleave (dataBytes, version) {
  const spec = VERSIONS_M[version]
  const blocks = []
  let cursor = 0
  for (const [count, dataLen] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const data = dataBytes.slice(cursor, cursor + dataLen)
      cursor += dataLen
      blocks.push({ data, ec: rsRemainder(data, spec.ec) })
    }
  }
  const out = []
  const maxData = Math.max(...blocks.map((block) => block.data.length))
  for (let i = 0; i < maxData; i++) for (const block of blocks) if (i < block.data.length) out.push(block.data[i])
  for (let i = 0; i < spec.ec; i++) for (const block of blocks) out.push(block.ec[i])
  return out
}

function buildMatrix (version, codewords) {
  const size = version * 4 + 17
  const modules = Array.from({ length: size }, () => new Array(size).fill(null))
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false))

  const set = (row, col, dark) => {
    modules[row][col] = Boolean(dark)
    reserved[row][col] = true
  }

  // Finder patterns and separators.
  for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const row = top + r
        const col = left + c
        if (row < 0 || col < 0 || row >= size || col >= size) continue
        const inner = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
          (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4)
        set(row, col, inner)
      }
    }
  }

  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0
    set(6, i, dark)
    set(i, 6, dark)
  }

  // Alignment patterns.
  const centers = ALIGNMENT[version]
  for (const row of centers) {
    for (const col of centers) {
      if ((row === 6 && col === 6) || (row === 6 && col === size - 7) || (row === size - 7 && col === 6)) continue
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1
          set(row + r, col + c, dark)
        }
      }
    }
  }

  // Dark module.
  set(size - 8, 8, true)

  // Reserve format areas.
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) { modules[8][i] = false; reserved[8][i] = true }
    if (!reserved[i][8]) { modules[i][8] = false; reserved[i][8] = true }
  }
  for (let i = 0; i < 8; i++) {
    if (!reserved[8][size - 1 - i]) { modules[8][size - 1 - i] = false; reserved[8][size - 1 - i] = true }
    if (!reserved[size - 1 - i][8]) { modules[size - 1 - i][8] = false; reserved[size - 1 - i][8] = true }
  }

  // Version information (versions 7 and up).
  if (version >= 7) {
    const bits = bchVersion(version)
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1
      const row = Math.floor(i / 3)
      const col = i % 3
      set(size - 11 + col, row, dark)
      set(row, size - 11 + col, dark)
    }
  }

  // Data placement.
  const bytes = codewords
  let bitIndex = 7
  let byteIndex = 0
  let row = size - 1
  let direction = -1
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--
    for (;;) {
      for (let offset = 0; offset < 2; offset++) {
        const target = col - offset
        if (reserved[row][target]) continue
        let dark = false
        if (byteIndex < bytes.length) dark = ((bytes[byteIndex] >> bitIndex) & 1) === 1
        modules[row][target] = dark
        bitIndex--
        if (bitIndex < 0) {
          byteIndex++
          bitIndex = 7
        }
      }
      row += direction
      if (row < 0 || row >= size) {
        row -= direction
        direction = -direction
        break
      }
    }
  }

  return { modules, reserved, size }
}

function applyMask (matrix, maskIndex) {
  const { modules, reserved, size } = matrix
  const mask = MASKS[maskIndex]
  const out = modules.map((row) => [...row])
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (reserved[row][col]) continue
      if (mask(row, col)) out[row][col] = !out[row][col]
    }
  }
  return out
}

function placeFormat (modules, size, maskIndex) {
  const bits = bchFormat((0 << 3) | maskIndex) // ECC level M = 00
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >> i) & 1) === 1
    if (i < 6) modules[i][8] = dark
    else if (i < 8) modules[i + 1][8] = dark
    else modules[size - 15 + i][8] = dark
  }
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >> i) & 1) === 1
    if (i < 8) modules[8][size - i - 1] = dark
    else if (i < 9) modules[8][15 - i - 1 + 1] = dark
    else modules[8][15 - i - 1] = dark
  }
  modules[size - 8][8] = true
}

function penalty (modules) {
  const size = modules.length
  let score = 0
  const runScore = (line) => {
    let total = 0
    let run = 1
    for (let i = 1; i < line.length; i++) {
      if (line[i] === line[i - 1]) run++
      else {
        if (run >= 5) total += 3 + (run - 5)
        run = 1
      }
    }
    if (run >= 5) total += 3 + (run - 5)
    return total
  }
  for (let i = 0; i < size; i++) {
    score += runScore(modules[i])
    score += runScore(modules.map((row) => row[i]))
  }
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const value = modules[r][c]
      if (value === modules[r][c + 1] && value === modules[r + 1][c] && value === modules[r + 1][c + 1]) score += 3
    }
  }
  const pattern = [true, false, true, true, true, false, true]
  const matches = (line) => {
    let total = 0
    for (let i = 0; i + 7 <= line.length; i++) {
      let hit = true
      for (let j = 0; j < 7; j++) if (line[i + j] !== pattern[j]) { hit = false; break }
      if (hit) total += 40
    }
    return total
  }
  for (let i = 0; i < size; i++) {
    score += matches(modules[i])
    score += matches(modules.map((row) => row[i]))
  }
  let dark = 0
  for (const row of modules) for (const value of row) if (value) dark++
  const ratio = dark / (size * size)
  score += Math.floor(Math.abs(ratio * 100 - 50) / 5) * 10
  return score
}

/** Encode text and return the module matrix (true = dark). */
export function encodeQr (text) {
  const bytes = [...Buffer.from(String(text), 'utf8')]
  const version = chooseVersion(bytes.length)
  const codewords = interleave(makeDataBits(bytes, version), version)
  const base = buildMatrix(version, codewords)

  let best = null
  for (let maskIndex = 0; maskIndex < 8; maskIndex++) {
    const modules = applyMask(base, maskIndex)
    placeFormat(modules, base.size, maskIndex)
    const score = penalty(modules)
    if (!best || score < best.score) best = { modules, score, maskIndex }
  }
  return best.modules
}

/** Render the matrix as a standalone SVG string with a 4-module quiet zone. */
export function qrSvg (text, { scale = 6, margin = 4, dark = '#111', light = '#fff' } = {}) {
  const modules = encodeQr(text)
  const size = modules.length
  const dimension = (size + margin * 2) * scale
  const parts = []
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!modules[row][col]) continue
      const x = (col + margin) * scale
      const y = (row + margin) * scale
      parts.push(`M${x} ${y}h${scale}v${scale}h-${scale}z`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dimension}" height="${dimension}" viewBox="0 0 ${dimension} ${dimension}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${parts.join('')}" fill="${dark}"/></svg>`
}
