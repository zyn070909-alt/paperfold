import { computePolygonArea3D, validateTutorial } from './engine'
import type { FoldAction, FoldFrame, Point2D, Point3D, Tutorial } from './types'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('FOLD 帧必须是 JSON 对象。')
  return value as Record<string, unknown>
}

function array(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${name} 必须是数组。`)
  return value
}

function readFrames(root: Record<string, unknown>) {
  const { file_frames, ...keyFrame } = root
  const raw = [keyFrame, ...(file_frames === undefined ? [] : array(file_frames, 'file_frames').map(record))]
  const resolved = new Map<number, Record<string, unknown>>()
  const resolving = new Set<number>()
  function resolve(index: number): Record<string, unknown> {
    const existing = resolved.get(index)
    if (existing) return existing
    if (!raw[index] || resolving.has(index)) throw new Error('FOLD 帧的继承关系无效。')
    resolving.add(index)
    const frame = raw[index]
    const parent = frame.frame_parent
    if (frame.frame_inherit === true && (typeof parent !== 'number' || !Number.isInteger(parent))) {
      throw new Error('继承帧必须指定有效的 frame_parent。')
    }
    const merged = frame.frame_inherit === true ? { ...resolve(parent as number), ...frame } : frame
    resolving.delete(index)
    resolved.set(index, merged)
    return merged
  }
  return raw.map((_, index) => resolve(index))
}

function readGeometry(frame: Record<string, unknown>) {
  const vertices = array(frame.vertices_coords, 'vertices_coords').map(point => {
    if (!Array.isArray(point) || (point.length !== 2 && point.length !== 3) ||
        !point.every(value => typeof value === 'number' && Number.isFinite(value))) {
      throw new Error('FOLD 顶点必须包含两个或三个有限坐标。')
    }
    return point as Point2D | Point3D
  })
  const faces = array(frame.faces_vertices, 'faces_vertices').map(face => {
    if (!Array.isArray(face) || face.length < 3 || new Set(face).size !== face.length ||
        !face.every(index => Number.isInteger(index) && !!vertices[index])) {
      throw new Error('FOLD 面必须包含至少三个不同且有效的顶点索引。')
    }
    const indices = face as number[]
    const first = indices.indexOf(Math.min(...indices))
    return [...indices.slice(first), ...indices.slice(0, first)]
  })
  if (!faces.length) throw new Error('FOLD 帧没有可播放的面。')
  return { vertices, faces, orders: frame.faceOrders, title: frame.frame_title }
}

function layersFor(orders: unknown, normals: number[], heights: number[]): number[] {
  const above = normals.map(() => new Set<number>())
  const incoming = normals.map(() => 0)
  for (const order of orders === undefined ? [] : array(orders, 'faceOrders')) {
    if (!Array.isArray(order) || order.length !== 3) throw new Error('faceOrders 必须包含三元组。')
    const [f, g, sign] = order
    if (!Number.isInteger(f) || !Number.isInteger(g) || f === g ||
        normals[f] === undefined || normals[g] === undefined || ![-1, 0, 1].includes(sign)) {
      throw new Error('faceOrders 包含无效的面索引或方向。')
    }
    if (!sign || normals[g] === 0) continue
    // FOLD measures the direction relative to the second face's normal.
    const [low, high] = sign * normals[g] > 0 ? [g, f] : [f, g]
    if (!above[low].has(high)) {
      above[low].add(high)
      incoming[high]++
    }
  }
  const candidates = heights.map((_, index) => index).sort((a, b) => heights[a] - heights[b])
  const layers = normals.map(() => -1)
  for (let layer = 0; layer < normals.length; layer++) {
    const face = candidates.find(index => incoming[index] === 0 && layers[index] === -1)
    if (face === undefined) throw new Error('faceOrders 存在循环，无法确定全局层序。')
    layers[face] = layer
    for (const other of above[face]) incoming[other]--
  }
  return layers
}

function label(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export function parseFoldFileToTutorial(rawJson: unknown, filename?: string): Tutorial {
  const root = record(rawJson)
  const geometry = readFrames(root).map(readGeometry)
  const min: Point3D = [Infinity, Infinity, Infinity]
  const max: Point3D = [-Infinity, -Infinity, -Infinity]
  for (const { vertices, faces } of geometry) {
    for (const index of new Set(faces.flat())) {
      const [x, y, z = 0] = vertices[index]
      for (const [axis, value] of [x, y, z].entries()) {
        min[axis] = Math.min(min[axis], value)
        max[axis] = Math.max(max[axis], value)
      }
    }
  }
  const center = min.map((value, axis) => value / 2 + max[axis] / 2)
  if (geometry.some(({ vertices }) => vertices.some(point => point.length === 2))) center[2] = 0
  const radius = Math.max(...max.map((value, axis) => Math.max(value - center[axis], center[axis] - min[axis])))
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('FOLD 模型的尺寸无效。')

  const foldFrames: FoldFrame[] = geometry.map(({ vertices, faces, orders }, index) => {
    const normals: number[] = []
    const heights: number[] = []
    const normalized = faces.map(indices => {
      const points = indices.map((vertex): Point3D => {
        const [x, y, z = 0] = vertices[vertex]
        return [(x - center[0]) / radius * 0.95, (y - center[1]) / radius * 0.95, (z - center[2]) / radius * 0.95]
      })
      if (!(computePolygonArea3D(points) > 0)) throw new Error(`第 ${index + 1} 帧包含零面积的面。`)
      normals.push(points.reduce((sum, [x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length]
        return sum + x * ny - y * nx
      }, 0))
      heights.push(points.reduce((sum, point) => sum + point[2], 0) / points.length)
      return points
    })
    const layers = layersFor(orders, normals, heights)
    // An all-zero Z frame is a flat FOLD embedding, even when serialized as XYZ.
    const flatEmbedding = vertices.every(point => !point[2]) && center[2] === 0
    return {
      faces: normalized.map((points, face) => ({
        id: `face-${face}`,
        layer: layers[face],
        faceUp: normals[face] >= 0,
        vertices: flatEmbedding ? points.map(([x, y]): Point2D => [x, y]) : points,
      })),
    }
  })
  const actions: FoldAction[] = foldFrames.slice(1).map((frame, index) => {
    const previous = foldFrames[index]
    frame.transition = {
      kind: 'morph',
      movingFaceIds: frame.faces.filter((face, i) => {
        const before = previous.faces[i]
        return !before || before.layer !== face.layer || before.vertices.length !== face.vertices.length ||
          face.vertices.some((point, j) => point.some((coord, axis) => coord !== before.vertices[j][axis]))
      }).map(face => face.id),
    }
    const instruction = label(geometry[index + 1].title) ?? `播放第 ${index + 1} 步`
    return {
      step: index + 1, id: `frame-${index + 1}`, foldType: 'valley',
      crease: { start: [-1, 0], end: [1, 0] }, movingPoint: [0, 1], targetPoint: [0, -1],
      shortInstruction: instruction, instruction, cue: '转动模型，观察前后两帧的变化。', hint: '可以慢速重播。',
    }
  })

  const title = label(root.file_title) ?? label(root.frame_title) ?? label(filename?.replace(/\.(fold|json)$/i, '')) ?? 'FOLD 模型'
  const attribution = label(root.file_author) ?? label(root.frame_author)
  const tutorial: Tutorial = {
    id: `imported-fold-${globalThis.crypto.randomUUID()}`, title, attribution, subtitle: '本地导入的 FOLD 模型',
    is3D: true, difficulty: '入门', estimatedMinutes: Math.max(1, Math.ceil(actions.length / 3)),
    paper: { shape: 'square', size: 15, frontColor: '#B7E4D4', backColor: '#F4D4E2', frontName: '薄荷绿', backName: '浅粉色' },
    actions, finishMarks: [], foldFrames,
  }
  const invalid = validateTutorial(tutorial).findIndex(result => !result.valid)
  if (invalid >= 0) throw new Error(`第 ${invalid + 1} 帧的纸张面积或重叠层序无效。`)
  return tutorial
}
