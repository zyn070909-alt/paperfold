import { ShapeUtils, Vector2 } from 'three'
import type {
  FoldAction, FoldExport, FoldFrame, PaperConfig, PaperFace, PaperState,
  Point2D, Point3D, StepValidationResult, Tutorial,
} from './types'

export const LAYER_Z_OFFSET = 0.0045
export const HALF_THICKNESS = 0.0036
const EPS = 1e-10
const MIN_AREA = 1e-8

function flatVertices(points: Point2D[], layer: number): Point3D[] {
  return points.map(([x, y]) => [x, y, layer * LAYER_Z_OFFSET])
}

export function createInitialState(paper: PaperConfig): PaperState {
  const vertices2D: Point2D[] = paper.shape === 'square'
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    : [[0, -1], [1, 0], [0, 1], [-1, 0]]
  return {
    paper,
    stepIndex: 0,
    faces: [{ id: 'paper', vertices2D, vertices3D: flatVertices(vertices2D, 0), layer: 0, faceUp: true }],
  }
}

function signedArea(poly: Point2D[]): number {
  return poly.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = poly[(i + 1) % poly.length]
    return sum + x * nextY - y * nextX
  }, 0) / 2
}

export function computePolygonArea2D(poly: Point2D[]): number {
  return Math.abs(signedArea(poly))
}

function projectionsOverlap(a: Point2D[], b: Point2D[], x: number, y: number): boolean {
  const project = ([px, py]: Point2D) => px * x + py * y
  const first = a.map(project)
  const second = b.map(project)
  return Math.min(Math.max(...first), Math.max(...second)) -
    Math.max(Math.min(...first), Math.min(...second)) > EPS
}

export function polygonsOverlap2D(a: Point2D[], b: Point2D[]): boolean {
  if (a.length < 3 || b.length < 3 ||
    !projectionsOverlap(a, b, 1, 0) || !projectionsOverlap(a, b, 0, 1)) return false

  // Apply the separating-axis test to triangles so concave faces are supported.
  function triangles(polygon: Point2D[]) {
    const contour = polygon.map(([x, y]) => new Vector2(x, y))
    return ShapeUtils.triangulateShape(contour, [])
      .map(indices => indices.map(index => polygon[index]))
      .filter(triangle => computePolygonArea2D(triangle) > 0)
  }

  const second = triangles(b)
  return triangles(a).some(first => second.some(other =>
    [first, other].every(triangle => triangle.every(([x, y], i) => {
      const [nextX, nextY] = triangle[(i + 1) % triangle.length]
      const dx = nextX - x
      const dy = nextY - y
      const length = Math.hypot(dx, dy)
      return projectionsOverlap(first, other, -dy / length, dx / length)
    })),
  ))
}

export function computePolygonArea3D(poly: Point3D[]): number {
  if (poly.length < 3) return 0
  const [ox, oy, oz] = poly[0]
  let nx = 0, ny = 0, nz = 0
  for (let i = 1; i < poly.length - 1; i++) {
    const [ax, ay, az] = poly[i]
    const [bx, by, bz] = poly[i + 1]
    // Sum oriented cross products before taking the norm so concave regions cancel.
    nx += (ay - oy) * (bz - oz) - (az - oz) * (by - oy)
    ny += (az - oz) * (bx - ox) - (ax - ox) * (bz - oz)
    nz += (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)
  }
  return Math.hypot(nx, ny, nz) / 2
}

export function computeTotalArea(state: PaperState): number {
  return state.faces.reduce((sum, face) => sum + computePolygonArea3D(face.vertices3D), 0)
}

function creaseAxis(start: Point2D, end: Point2D): Point2D {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const length = Math.hypot(dx, dy)
  if (!length) throw new RangeError('Crease endpoints must be distinct')
  return [dx / length, dy / length]
}

function signedDistance([x, y]: Point2D, [sx, sy]: Point2D, [ux, uy]: Point2D): number {
  return ux * (y - sy) - uy * (x - sx)
}

function project(vertices: Point3D[]): Point2D[] {
  return vertices.map(([x, y]) => [x, y])
}

function splitPolygon3D(poly: Point3D[], start: Point2D, axis: Point2D, eps = EPS) {
  const distances = poly.map(([x, y]) => {
    const distance = signedDistance([x, y], start, axis)
    return Math.abs(distance) <= eps ? 0 : distance
  })
  const positive: Point3D[] = []
  const negative: Point3D[] = []

  // A concave clip may trace multiple components joined by retraced crease edges.
  for (let i = 0; i < poly.length; i++) {
    const next = (i + 1) % poly.length
    const point = poly[i]
    const distance = distances[i]
    const nextDistance = distances[next]
    if (distance >= 0) positive.push([...point])
    if (distance <= 0) negative.push([...point])
    if (distance * nextDistance < 0) {
      const t = distance / (distance - nextDistance)
      const [x, y, z] = poly[next]
      const intersection: Point3D = [
        point[0] + t * (x - point[0]),
        point[1] + t * (y - point[1]),
        point[2] + t * (z - point[2]),
      ]
      positive.push(intersection)
      negative.push([...intersection])
    }
  }

  return {
    positive: computePolygonArea3D(positive) >= MIN_AREA ? positive : [],
    negative: computePolygonArea3D(negative) >= MIN_AREA ? negative : [],
    onCrease: distances.every(distance => distance === 0),
  }
}

export function splitPolygonByLine(poly: Point2D[], start: Point2D, end: Point2D, eps = EPS) {
  const { positive, negative } = splitPolygon3D(flatVertices(poly, 0), start, creaseAxis(start, end), eps)
  return { positive: project(positive), negative: project(negative) }
}

export function reflectPointAcrossLine(p: Point2D, start: Point2D, end: Point2D): Point2D {
  const axis = creaseAxis(start, end)
  const distance = signedDistance(p, start, axis)
  return [p[0] + 2 * distance * axis[1], p[1] - 2 * distance * axis[0]]
}

export function prepareFoldStep(state: PaperState, action: FoldAction) {
  const next = nativePlayback.get(state)?.foldFrames?.[state.stepIndex + 1]
  if (next) {
    const ids = movingIds(next, state.faces)
    return {
      stationaryFaces: state.faces.filter(face => !ids.has(face.id)),
      movingFaces: state.faces.filter(face => ids.has(face.id)),
    }
  }
  const { start, end } = action.crease
  const axis = creaseAxis(start, end)
  const movingDistance = signedDistance(action.movingPoint, start, axis)
  const angleDeg = action.angleDeg ?? 180
  if (!(angleDeg > 0 && angleDeg <= 180)) throw new RangeError('Fold angle must be in (0, 180]')
  if (movingDistance === 0) throw new RangeError('Moving point must lie off the crease')

  const stationaryFaces: PaperFace[] = []
  const candidates: PaperFace[] = []
  for (const face of [...state.faces].sort((a, b) => a.layer - b.layer)) {
    const { positive, negative, onCrease } = splitPolygon3D(face.vertices3D, start, axis)
    const moving = onCrease ? [] : movingDistance > 0 ? positive : negative
    const stationary = onCrease ? face.vertices3D : movingDistance > 0 ? negative : positive
    const split = moving.length > 0 && stationary.length > 0
    for (const [vertices3D, isMoving] of [[stationary, false], [moving, true]] as const) {
      if (!vertices3D.length) continue
      const id = split ? `${face.id}/${isMoving ? 'm' : 's'}` : face.id
      const piece = { ...face, id, vertices2D: project(vertices3D), vertices3D, isMoving }
      const destination = isMoving ? candidates : stationaryFaces
      destination.push(piece)
    }
  }

  const scope = action.layerScope ?? 'all'
  const selectedLayer = scope === 'top' ? candidates.at(-1)?.layer
    : scope === 'bottom' ? candidates[0]?.layer : undefined
  let selectsFace = (face: PaperFace) => selectedLayer === undefined || face.layer === selectedLayer
  if (scope === 'topHalf' || scope === 'bottomHalf') {
    if (state.faces.some(face => face.halfGroup !== undefined)) {
      selectsFace = face => face.halfGroup === scope
    } else {
      const layers = [...new Set(candidates.map(face => face.layer))]
      const middle = Math.floor(layers.length / 2)
      const halfLayers = new Set(scope === 'topHalf' ? layers.slice(middle) : layers.slice(0, middle))
      selectsFace = face => halfLayers.has(face.layer)
    }
  }
  const movingFaces: PaperFace[] = []
  for (const face of candidates) {
    if (selectsFace(face)) movingFaces.push(face)
    else stationaryFaces.push({ ...face, isMoving: false })
  }
  stationaryFaces.sort((a, b) => a.layer - b.layer)
  return { stationaryFaces, movingFaces }
}

function layerOffset(face: PaperFace): number {
  return face.layerZOffset ?? face.layer * LAYER_Z_OFFSET
}

function isFlat(face: PaperFace): boolean {
  return face.vertices3D.every(([, , z]) => Math.abs(z - layerOffset(face)) <= EPS)
}

function flatHeight(face: PaperFace): number | undefined {
  const height = face.vertices3D[0]?.[2]
  if (height === undefined) return undefined
  return face.vertices3D.every(([, , z]) => Math.abs(z - height) <= EPS) ? height : undefined
}

function translateFaceZ(face: PaperFace, offset: number): PaperFace {
  return {
    ...face,
    layerZOffset: layerOffset(face) + offset,
    vertices3D: face.vertices3D.map(([x, y, z]) => [x, y, z + offset]),
  }
}

function rotateFaces(faces: PaperFace[], action: FoldAction, fraction: number): PaperFace[] {
  const { start, end } = action.crease
  const [ux, uy] = creaseAxis(start, end)
  const movingSign = Math.sign(signedDistance(action.movingPoint, start, [ux, uy]))
  const angle = fraction * (action.angleDeg ?? 180) * Math.PI / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle) * movingSign * (action.foldType === 'valley' ? 1 : -1)
  return faces.map(face => {
    const pivot = layerOffset(face)
    return {
      ...face,
      vertices3D: face.vertices3D.map(([x, y, z]): Point3D => {
        // Rodrigues in the crease basis, with d normal to the crease in XY.
        const d = signedDistance([x, y], start, [ux, uy])
        const height = z - pivot
        const displacement = d * (cos - 1) - height * sin
        return [x - uy * displacement, y + ux * displacement, pivot + d * sin + height * cos]
      }),
    }
  })
}

export function interpolateFoldStep(state: PaperState, action: FoldAction, progress: number): PaperState {
  const fraction = Math.max(0, Math.min(1, progress))
  const tutorial = nativePlayback.get(state)
  if (tutorial) return animateFrames(tutorial, state, action, fraction)
  if (fraction === 1) return applyFoldAction(state, action)

  const { stationaryFaces, movingFaces } = prepareFoldStep(state, action)
  const moving = rotateFaces(movingFaces, action, fraction)
  const faces = [...stationaryFaces, ...moving].sort((a, b) => a.layer - b.layer)
  if (fraction <= 0.75) return { ...state, faces }

  // Ease into the final layer heights while the moving faces finish rotating.
  const finalFaces = new Map(applyFoldAction(state, action).faces.map(face => [face.id, face]))
  const blend = (fraction - 0.75) * 4
  return {
    ...state,
    faces: faces.map(face => {
      const finalFace = finalFaces.get(face.id)!
      const offset = layerOffset(finalFace) - layerOffset(face)
      return offset === 0 ? face : translateFaceZ(face, offset * blend)
    }),
  }
}

function compactFlatLayerZ(points: Point2D[], placed: { points: Point2D[]; z: number }[], spacing: number): number {
  let z = 0
  for (const below of placed) {
    if (polygonsOverlap2D(below.points, points)) z = Math.max(z, below.z + spacing)
  }
  return z
}

export function applyFoldAction(state: PaperState, action: FoldAction): PaperState {
  const tutorial = nativePlayback.get(state)
  if (tutorial) return computeStateAtStep(tutorial, state.stepIndex + 1)
  const { stationaryFaces, movingFaces } = prepareFoldStep(state, action)
  const { start, end } = action.crease
  const fullFold = (action.angleDeg ?? 180) === 180
  const flatMoving = fullFold && movingFaces.every(isFlat)
  const restack = flatMoving && stationaryFaces.every(isFlat)
  const folded = flatMoving
    ? [...movingFaces].reverse().map(face => {
      const vertices2D = face.vertices2D.map(point => reflectPointAcrossLine(point, start, end))
      return {
        ...face, vertices2D, faceUp: !face.faceUp,
        vertices3D: vertices2D.map(([x, y]): Point3D => [x, y, layerOffset(face)]),
      }
    })
    : rotateFaces(movingFaces, action, 1).map(face => ({
      ...face,
      vertices2D: project(face.vertices3D),
    }))
  const ordered = action.foldType === 'valley'
    ? [...stationaryFaces, ...folded]
    : [...folded, ...stationaryFaces]
  const placedFlatFaces: { points: Point2D[]; z: number }[] = []
  const faces = ordered.map((face, layer) => {
    const height = flatHeight(face)
    if (height === undefined) {
      return { ...face, layer, isMoving: false, layerZOffset: layerOffset(face) }
    }

    const zSlot = compactFlatLayerZ(face.vertices2D, placedFlatFaces, 1)
    placedFlatFaces.push({ points: face.vertices2D, z: zSlot })
    const target = zSlot * LAYER_Z_OFFSET
    const placed = {
      ...face,
      layer,
      isMoving: false,
      vertices3D: flatVertices(face.vertices2D, zSlot),
      layerZOffset: isFlat(face) ? target : layerOffset(face) + (target - height),
    }
    if (restack && (action.layerScope ?? 'all') === 'all') {
      const isTopHalf = action.foldType === 'valley' ? face.isMoving : !face.isMoving
      placed.halfGroup = isTopHalf ? 'topHalf' : 'bottomHalf'
    }
    return placed
  })
  return { ...state, faces, stepIndex: state.stepIndex + 1 }
}

// Keep the public PaperState shape intact for renderers and exporters.
const nativePlayback = new WeakMap<PaperState, Tutorial>()

function movingIds(frame: FoldFrame, faces: readonly { id: string }[] = frame.faces): Set<string> {
  if (frame.transition?.kind === 'flip') return new Set(faces.map(face => face.id))
  return new Set(frame.transition?.movingFaceIds ?? frame.faces.filter(face => face.isMoving).map(face => face.id))
}

function frameState(tutorial: Tutorial, frame: FoldFrame, stepIndex: number): PaperState {
  const faces: PaperFace[] = []
  const placed: { points: Point2D[]; z: number }[] = []
  for (const face of [...frame.faces].sort((a, b) => a.layer - b.layer)) {
    const vertices2D: Point2D[] = face.vertices.map(([x, y]) => [x, y])
    const explicitZ = face.vertices[0]?.length === 3
    const offset = explicitZ ? 0 : compactFlatLayerZ(vertices2D, placed, LAYER_Z_OFFSET)
    const vertices3D: Point3D[] = face.vertices.map(([x, y, z]) => [x, y, z ?? offset])
    const paperFace = {
      id: face.id, layer: face.layer, faceUp: face.faceUp, isMoving: face.isMoving,
      vertices2D, vertices3D, layerZOffset: offset,
    }
    faces.push(paperFace)
    const z = flatHeight(paperFace)
    if (z !== undefined) placed.push({ points: vertices2D, z })
  }
  const state = { faces, paper: tutorial.paper, stepIndex, hinges: frame.hinges }
  nativePlayback.set(state, tutorial)
  return state
}

function animateFrames(tutorial: Tutorial, state: PaperState, action: FoldAction, t: number): PaperState {
  const next = tutorial.foldFrames?.[state.stepIndex + 1]
  if (!next) return state
  const end = computeStateAtStep(tutorial, state.stepIndex + 1)
  if (t === 1) return end

  const transition = next.transition
  const ids = movingIds(next, state.faces)
  const starts = new Map(state.faces.map(face => [face.id, face]))
  const targets = new Map(end.faces.map(face => [face.id, face]))
  const flip = transition?.kind === 'flip'
  const crease = transition?.crease
  const isFold = (transition?.kind === 'fold' || transition?.kind === 'unfold') &&
    crease && transition.movingFaceIds?.length
  const flipAxis = crease ?? { start: [-1, 0] as Point2D, end: [1, 0] as Point2D }
  const topologyMatches = state.faces.length === end.faces.length &&
    state.faces.every(face => targets.get(face.id)?.vertices3D.length === face.vertices3D.length)
  // Unmatched faces have no vertex correspondence. Keep one topology visible at a time.
  const source = !topologyMatches && !flip && !isFold && t >= 0.5 ? end.faces : state.faces

  const faces = source.map(face => {
    const target = targets.get(face.id)
    const isMoving = flip || ids.has(face.id)
    let vertices3D = face.vertices3D
    if (t > 0 && flip) {
      const [ux, uy] = creaseAxis(flipAxis.start, flipAxis.end)
      const [sx, sy] = flipAxis.start
      const rotated = rotateFaces([{ ...face, layerZOffset: 0 }], {
        ...action, crease: flipAxis, angleDeg: 180, foldType: 'valley', movingPoint: [sx - uy, sy + ux],
      }, t)
      vertices3D = rotated[0].vertices3D
    } else if (t > 0 && isFold && crease && isMoving) {
      const axis = creaseAxis(crease.start, crease.end)
      const movingPoint = face.vertices2D.reduce((farthest, point) =>
        Math.abs(signedDistance(point, crease.start, axis)) > Math.abs(signedDistance(farthest, crease.start, axis))
          ? point : farthest)
      const pivot = flatHeight(face) ?? layerOffset(face)
      vertices3D = rotateFaces([{ ...face, layerZOffset: pivot }], {
        ...action, movingPoint, crease, angleDeg: transition.angleDeg ?? action.angleDeg, foldType: transition.foldType ?? action.foldType,
      }, t)[0].vertices3D
    } else if (t > 0 && !isFold && target) {
      const before = starts.get(face.id)
      if (before?.vertices3D.length === target.vertices3D.length) vertices3D = before.vertices3D.map(([x, y, z], i) => {
        const [tx, ty, tz] = target.vertices3D[i]
        return [x + (tx - x) * t, y + (ty - y) * t, z + (tz - z) * t]
      })
    }
    if (t > 0.75 && (flip || isFold) && target) {
      const from = flip ? -layerOffset(face) : layerOffset(face)
      const offset = (layerOffset(target) - from) * (t - 0.75) * 4
      vertices3D = vertices3D.map(([x, y, z]) => [x, y, z + offset])
    }
    const layerZOffset = target
      ? (1 - t) * layerOffset(face) + t * layerOffset(target)
      : face.layerZOffset
    return { ...face, isMoving, vertices3D, vertices2D: project(vertices3D), layerZOffset }
  })
  const stationary = new Set(faces.filter(face => {
    const target = targets.get(face.id)
    return !face.isMoving && target?.vertices2D.length === face.vertices2D.length &&
      face.vertices2D.every(([x, y], i) => x === target.vertices2D[i][0] && y === target.vertices2D[i][1])
  }).map(face => face.id))
  const hinges = t === 0 ? state.hinges : state.hinges?.filter(
    hinge => stationary.has(hinge.faceA) && stationary.has(hinge.faceB),
  )
  return { ...state, faces, hinges }
}

export function computeAnimatedState(tutorial: Tutorial, stepIndex: number, progress: number): PaperState {
  const base = computeStateAtStep(tutorial, stepIndex)
  const action = tutorial.actions[base.stepIndex]
  return action ? interpolateFoldStep(base, action, progress) : base
}

export function computeStateAtStep(tutorial: Tutorial, stepCount: number): PaperState {
  if (tutorial.foldFrames?.length) {
    const index = Math.max(0, Math.min(Math.trunc(stepCount), tutorial.foldFrames.length - 1))
    return frameState(tutorial, tutorial.foldFrames[index], index)
  }
  return tutorial.actions.slice(0, Math.max(0, stepCount)).reduce(applyFoldAction, createInitialState(tutorial.paper))
}

export function isPhysicallyValidScope(action: FoldAction): boolean {
  switch (action.layerScope) {
    case 'top':
    case 'topHalf':
      return action.foldType === 'valley'
    case 'bottom':
    case 'bottomHalf':
      return action.foldType === 'mountain'
    default:
      return true
  }
}

export function validateTutorial(tutorial: Tutorial): StepValidationResult[] {
  if (tutorial.foldFrames) {
    const frames = tutorial.foldFrames
    if (frames.length !== tutorial.actions.length + 1) {
      return [{
        valid: false, initialArea: 0, finalArea: 0, areaError: 0, movingFaceCount: 0,
        stationaryFaceCount: 0, message: 'Expected an initial frame and one frame per action',
      }]
    }
    const initialArea = computeTotalArea(computeStateAtStep(tutorial, 0))
    return frames.map((frame, index) => {
      const state = computeStateAtStep(tutorial, index)
      const finalArea = computeTotalArea(state)
      const areaError = Math.abs(initialArea - finalArea)
      const stacked = state.faces.every((face, i) => {
        if (face.vertices3D.length < 3) return false
        const z = flatHeight(face)
        return z === undefined || state.faces.slice(0, i).every(below => {
          if (below.vertices3D.length < 3) return false
          const lowerZ = flatHeight(below)
          return lowerZ === undefined || !polygonsOverlap2D(below.vertices2D, face.vertices2D) ||
            (below.layer < face.layer && z > lowerZ)
        })
      })
      const uniqueIds = new Set(state.faces.map(face => face.id)).size === state.faces.length
      const valid = finalArea > 0 && areaError < 1e-4 && stacked && uniqueIds
      const count = movingIds(frame).size
      return {
        valid, initialArea, finalArea, areaError, movingFaceCount: count,
        stationaryFaceCount: state.faces.length - count,
        ...(valid ? {} : { message: 'Invalid frame area or overlapping layer heights' }),
      }
    })
  }
  let state = createInitialState(tutorial.paper)
  return tutorial.actions.map(action => {
    const initialArea = computeTotalArea(state)
    const clippingMessage = isPhysicallyValidScope(action) ? undefined
      : `Physical clipping: ${action.layerScope} requires a ${action.foldType === 'valley' ? 'mountain' : 'valley'} fold`
    try {
      const { movingFaces, stationaryFaces } = prepareFoldStep(state, action)
      state = applyFoldAction(state, action)
      const finalArea = computeTotalArea(state)
      const areaError = Math.abs(initialArea - finalArea)
      const preservesGeometry = areaError < 1e-6 && movingFaces.length > 0 && stationaryFaces.length > 0
      const message = clippingMessage ??
        (preservesGeometry ? undefined : 'Fold must preserve area and have moving and stationary faces')
      const valid = message === undefined
      return {
        valid, initialArea, finalArea, areaError,
        movingFaceCount: movingFaces.length,
        stationaryFaceCount: stationaryFaces.length,
        ...(message ? { message } : {}),
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      return {
        valid: false, initialArea, finalArea: initialArea, areaError: 0,
        movingFaceCount: 0, stationaryFaceCount: 0, message: clippingMessage ?? error.message,
      }
    }
  })
}

export function exportToFOLD(state: PaperState, title = 'PaperFold'): FoldExport {
  const vertices_coords: Point3D[] = []
  const faceOrders: FoldExport['faceOrders'] = []
  const faces = [...state.faces].sort((a, b) => a.layer - b.layer)
  const faces_vertices = faces.map((face, i) => {
    for (let j = 0; j < i; j++) {
      if (faces[j].layer === face.layer) continue
      // FOLD measures above/below relative to the second face's normal.
      faceOrders.push([i, j, signedArea(faces[j].vertices2D) > 0 ? 1 : -1])
    }
    const offset = layerOffset(face)
    return face.vertices3D.map(([x, y, z]) => {
      const point: Point3D = [x, y, z - offset]
      const existing = vertices_coords.findIndex(vertex =>
        Math.hypot(vertex[0] - point[0], vertex[1] - point[1], vertex[2] - point[2]) <= EPS)
      if (existing >= 0) return existing
      vertices_coords.push(point)
      return vertices_coords.length - 1
    })
  })
  return {
    file_spec: 1.2,
    file_creator: 'PaperFold',
    frame_title: title,
    frame_classes: ['foldedForm'],
    vertices_coords,
    faces_vertices,
    faceOrders,
  }
}
