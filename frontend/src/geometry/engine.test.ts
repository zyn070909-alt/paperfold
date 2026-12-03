import { describe, expect, it } from 'vitest'
import data from '../../../shared/tutorials.json'
import {
  applyFoldAction, computeAnimatedState, computePolygonArea2D, computeStateAtStep, computeTotalArea,
  createInitialState, exportToFOLD, interpolateFoldStep, isPhysicallyValidScope, LAYER_Z_OFFSET,
  polygonsOverlap2D, prepareFoldStep, reflectPointAcrossLine, splitPolygonByLine, validateTutorial,
} from './engine'
import { parseFoldFileToTutorial } from './foldLoader'
import type { FoldAction, FoldType, PaperFace, TutorialCollection } from './types'

const { tutorials } = data as unknown as TutorialCollection

function withoutLayerOffset(face: PaperFace) {
  const offset = face.layerZOffset ?? face.layer * LAYER_Z_OFFSET
  return face.vertices3D.map(([x, y, z]) => [x, y, z - offset])
}

describe('tutorial folds', () => {
  it('distinguishes concave overlap from contact and gaps', () => {
    const concave: PaperFace['vertices2D'] = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]]
    expect(polygonsOverlap2D(concave, [[1, 1], [2, 1], [2, 2], [1, 2]])).toBe(false)
    expect(polygonsOverlap2D(concave, [[3, 1], [4, 0], [4, 2]])).toBe(false)
    expect(polygonsOverlap2D(concave, [[0.5, 0.5], [2, 0.5], [2, 2], [0.5, 2]])).toBe(true)
    expect(polygonsOverlap2D(concave, [...concave].reverse())).toBe(true)
  })

  it('contains the eight selected tutorials in order', () => {
    expect(tutorials.map(({ id }) => id)).toEqual([
      'yacht', 'sloth', 'bird', 'tulip', 'fox_head', 'cat', 'cup', 'rabbit_head_v2',
    ])
    for (const { actions } of tutorials) {
      expect(actions.length).toBeGreaterThanOrEqual(3)
      expect(actions.length).toBeLessThanOrEqual(8)
    }
  })

  it.each(tutorials)('validates every source frame in $id', tutorial => {
    const frames = tutorial.foldFrames!
    expect(frames).toHaveLength(tutorial.actions.length + 1)
    const results = validateTutorial(tutorial)
    expect(results).toHaveLength(frames.length)
    for (const [index, result] of results.entries()) {
      expect(result.valid, `frame ${index}: ${result.message ?? ''} (${result.areaError})`).toBe(true)
      expect(result.areaError).toBeLessThan(1e-4)
      const { faces } = computeStateAtStep(tutorial, index)
      expect(faces.length).toBeGreaterThan(0)
      expect(faces.map(face => face.layer)).toEqual(faces.map((_, layer) => layer))
      expect(faces.every(face => face.vertices2D.every(point => point.every(value => Number.isFinite(value) && Math.abs(value) <= 0.9)))).toBe(true)
    }
  })

  it.each(tutorials)('uses reflected targets for every crease in $id', tutorial => {
    for (const { crease, movingPoint, targetPoint } of tutorial.actions) {
      const [x, y] = reflectPointAcrossLine(movingPoint, crease.start, crease.end)
      expect(Math.hypot(x - targetPoint[0], y - targetPoint[1])).toBeLessThan(1e-3)
    }
  })

  it.each(tutorials)('plays every imported transition as a rigid motion in $id', tutorial => {
    for (const [index, frame] of tutorial.foldFrames!.slice(1).entries()) {
      const transition = frame.transition!
      expect(['fold', 'unfold', 'flip']).toContain(transition.kind)
      const before = computeStateAtStep(tutorial, index)
      const movingIds = new Set(transition.movingFaceIds)
      expect(movingIds.size).toBeGreaterThan(0)
      const startHinges = tutorial.foldFrames![index].hinges!
      expect(interpolateFoldStep(before, tutorial.actions[index], 0).hinges).toEqual(startHinges)
      expect(interpolateFoldStep(before, tutorial.actions[index], 1).hinges).toEqual(frame.hinges)
      const midpoint = computeAnimatedState(tutorial, index, 0.5)
      expect(midpoint.hinges).toEqual(startHinges.filter(
        hinge => !movingIds.has(hinge.faceA) && !movingIds.has(hinge.faceB),
      ))
      expect(computeTotalArea(midpoint)).toBeCloseTo(computeTotalArea(before), 8)
      const after = computeStateAtStep(tutorial, index + 1)
      const targets = new Map(after.faces.map(face => [face.id, face]))
      for (const face of before.faces) {
        const target = targets.get(face.id)!
        expect(target).toBeDefined()
        const moving = movingIds.has(face.id)
        expect(target.faceUp).toBe(moving ? !face.faceUp : face.faceUp)
        if (!moving) expect(target.vertices2D).toEqual(face.vertices2D)
        for (const [vertex, point] of face.vertices2D.entries()) {
          const { start, end } = transition.crease!
          const expected = moving ? reflectPointAcrossLine(point, start, end) : point
          expect(Math.hypot(expected[0] - target.vertices2D[vertex][0],
            expected[1] - target.vertices2D[vertex][1])).toBeLessThan(4e-5)
        }
      }
    }
  })

  it.each(tutorials)('rewinds and replays $id deterministically', tutorial => {
    const states = [computeStateAtStep(tutorial, 0)]
    for (const action of tutorial.actions) {
      const previous = states[states.length - 1]
      const next = applyFoldAction(previous, action)
      expect(interpolateFoldStep(previous, action, 1)).toEqual(next)
      states.push(next)
    }
    for (let i = states.length - 1; i >= 0; i--) {
      expect(computeStateAtStep(tutorial, i)).toEqual(states[i])
    }
    expect(computeStateAtStep(tutorial, tutorial.actions.length)).toEqual(states[states.length - 1])
  })
})

describe('fold geometry', () => {
  const tutorial = { ...tutorials[0], foldFrames: undefined }
  const initial = createInitialState({ ...tutorial.paper, shape: 'square' })

  it('clips a square and reflects across an infinite diagonal', () => {
    expect(computeTotalArea(initial)).toBe(4)
    const split = splitPolygonByLine(initial.faces[0].vertices2D, [0, 0], [1, 1])
    expect(computePolygonArea2D(split.positive)).toBe(2)
    expect(computePolygonArea2D(split.negative)).toBe(2)
    const [x, y] = reflectPointAcrossLine([3, 1], [0, 0], [1, 1])
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(3)
  })

  it.each<FoldType>(['valley', 'mountain'])('animates a %s fold in the correct direction', foldType => {
    const action = { ...tutorial.actions[0], foldType }
    const reversed = { ...action, crease: { start: action.crease.end, end: action.crease.start } }
    for (const fold of [action, reversed]) {
      const middle = interpolateFoldStep(initial, fold, 0.5)
      const moving = middle.faces.filter(face => face.isMoving).flatMap(face => face.vertices3D)
      const average = moving.reduce((sum, vertex) => sum + vertex[2], 0) / moving.length
      expect(average * (foldType === 'valley' ? 1 : -1)).toBeGreaterThan(0)
      expect(middle.stepIndex).toBe(0)
      expect(interpolateFoldStep(initial, fold, -1)).toEqual(interpolateFoldStep(initial, fold, 0))
      expect(interpolateFoldStep(initial, fold, 2)).toEqual(applyFoldAction(initial, fold))
    }
  })

  const verticalFold: FoldAction = {
    ...tutorial.actions[0],
    foldType: 'valley',
    crease: { start: [0, -1], end: [0, 1] },
    movingPoint: [1, 0],
    targetPoint: [-1, 0],
  }

  it('keeps a 90° fold in 3D and projects its final vertices into XY', () => {
    const action = { ...verticalFold, angleDeg: 90 }
    const folded = applyFoldAction(initial, action)
    const wing = folded.faces.find(face => face.id === 'paper/m')!
    expect(Math.max(...wing.vertices3D.map(vertex => vertex[2]))).toBeGreaterThan(0.5)
    expect(wing.vertices2D).toEqual(wing.vertices3D.map(([x, y]) => [x, y]))
    expect(wing.faceUp).toBe(true)
    expect(Math.abs(computeTotalArea(folded) - 4)).toBeLessThan(1e-6)
    const [validation] = validateTutorial({ ...tutorial, paper: initial.paper, actions: [action] })
    expect(validation.valid).toBe(true)
  })

  it('folds the top and bottom layers separately without moving the other layer', () => {
    const doubled = applyFoldAction(initial, verticalFold)
    const localFold: FoldAction = {
      ...verticalFold,
      crease: { start: [-0.75, -1], end: [-0.75, 1] },
      movingPoint: [-0.25, 0],
      targetPoint: [-1.25, 0],
      angleDeg: 90,
    }
    const topAction: FoldAction = { ...localFold, layerScope: 'top' }
    const topPrepared = prepareFoldStep(doubled, topAction)
    expect(topPrepared.movingFaces.map(face => face.id)).toEqual(['paper/m/m'])
    const top = applyFoldAction(doubled, topAction)
    for (const face of topPrepared.stationaryFaces) {
      const stationary = top.faces.find(candidate => candidate.id === face.id)!
      expect(withoutLayerOffset(stationary)).toEqual(withoutLayerOffset(face))
    }
    const bottomAction: FoldAction = { ...localFold, layerScope: 'bottom', foldType: 'mountain' }
    const bottomPrepared = prepareFoldStep(top, bottomAction)
    expect(bottomPrepared.movingFaces.map(face => face.id)).toEqual(['paper/s/m'])
    const both = applyFoldAction(top, bottomAction)
    for (const face of bottomPrepared.stationaryFaces) {
      const stationary = both.faces.find(candidate => candidate.id === face.id)!
      expect(withoutLayerOffset(stationary)).toEqual(withoutLayerOffset(face))
    }
    const topWing = both.faces.find(face => face.id === 'paper/m/m')!
    const bottomWing = both.faces.find(face => face.id === 'paper/s/m')!
    expect(Math.max(...topWing.vertices3D.map(vertex => vertex[2]))).toBeGreaterThan(0.5)
    expect(Math.min(...bottomWing.vertices3D.map(vertex => vertex[2]))).toBeLessThan(-0.5)
    expect(new Set(both.faces.map(face => face.layer)).size).toBe(both.faces.length)
    expect(Math.abs(computeTotalArea(top) - 4)).toBeLessThan(1e-6)
    expect(Math.abs(computeTotalArea(both) - 4)).toBeLessThan(1e-6)
  })

  it.each<FoldType>(['valley', 'mountain'])('opens both multilayer wings after a %s center fold', foldType => {
    const firstFold: FoldAction = {
      ...verticalFold,
      crease: { start: [-1, 0], end: [1, 0] },
      movingPoint: [0, 1],
      targetPoint: [0, -1],
    }
    const centerFold = { ...verticalFold, foldType }
    const stack = applyFoldAction(applyFoldAction(initial, firstFold), centerFold)
    expect(stack.faces.map(face => face.halfGroup)).toEqual(['bottomHalf', 'bottomHalf', 'topHalf', 'topHalf'])
    for (const face of stack.faces) {
      const movedAtCenter = face.id.endsWith('/m')
      expect(face.halfGroup).toBe(movedAtCenter === (foldType === 'valley') ? 'topHalf' : 'bottomHalf')
    }

    const topWing: FoldAction = {
      ...verticalFold,
      crease: { start: [-0.75, -1], end: [-0.75, 1] },
      movingPoint: [-0.25, 0],
      targetPoint: [-1.25, 0],
      angleDeg: 65,
      layerScope: 'topHalf',
    }
    const bottomWing: FoldAction = { ...topWing, foldType: 'mountain', layerScope: 'bottomHalf' }
    let state = stack
    for (const wing of [topWing, bottomWing]) {
      const { stationaryFaces, movingFaces } = prepareFoldStep(state, wing)
      expect(movingFaces.map(face => face.halfGroup)).toEqual([wing.layerScope, wing.layerScope])
      const next = applyFoldAction(state, wing)
      for (const face of stationaryFaces) {
        const stationary = next.faces.find(candidate => candidate.id === face.id)!
        expect(stationary.halfGroup).toBe(face.halfGroup)
        expect(withoutLayerOffset(stationary)).toEqual(withoutLayerOffset(face))
      }
      for (const face of movingFaces) {
        const moved = next.faces.find(candidate => candidate.id === face.id)!
        const direction = wing.foldType === 'valley' ? 1 : -1
        expect(moved.halfGroup).toBe(wing.layerScope)
        expect(Math.max(...withoutLayerOffset(moved).map(vertex => direction * vertex[2]))).toBeGreaterThan(0.5)
      }
      expect(computeTotalArea(next)).toBeCloseTo(4, 6)
      state = next
    }
    const actions = [firstFold, centerFold, topWing, bottomWing]
    expect(validateTutorial({ ...tutorial, paper: initial.paper, actions }).every(step => step.valid)).toBe(true)
  })

  it('uses layer order for untagged stacks and does not borrow layers from the opposite group', () => {
    const stack = applyFoldAction(initial, verticalFold)
    const untagged = { ...stack, faces: stack.faces.map(face => ({ ...face, halfGroup: undefined })) }
    const action: FoldAction = { ...verticalFold, movingPoint: [-1, 0], layerScope: 'topHalf' }
    expect(prepareFoldStep(untagged, action).movingFaces.map(face => face.id)).toEqual(['paper/m'])
    expect(prepareFoldStep(untagged, { ...action, layerScope: 'bottomHalf' }).movingFaces.map(face => face.id))
      .toEqual(['paper/s'])
    const bottomOnly = { ...stack, faces: stack.faces.filter(face => face.halfGroup === 'bottomHalf') }
    expect(prepareFoldStep(bottomOnly, action).movingFaces).toEqual([])
  })

  it.each([
    ['top', 'valley'], ['topHalf', 'valley'],
    ['bottom', 'mountain'], ['bottomHalf', 'mountain'],
  ] as const)('rejects inward folds for %s', (layerScope, foldType) => {
    const outward = { ...verticalFold, layerScope, foldType }
    const inward: FoldAction = { ...outward, foldType: foldType === 'valley' ? 'mountain' : 'valley' }
    expect(isPhysicallyValidScope(outward)).toBe(true)
    expect(isPhysicallyValidScope(inward)).toBe(false)
    const [result] = validateTutorial({ ...tutorial, paper: initial.paper, actions: [inward] })
    expect(result).toMatchObject({
      valid: false,
      message: `Physical clipping: ${layerScope} requires a ${foldType} fold`,
    })
  })

  it.each<FoldType>(['valley', 'mountain'])('allows %s folds on the full stack', foldType => {
    expect(isPhysicallyValidScope({ ...verticalFold, foldType })).toBe(true)
    expect(isPhysicallyValidScope({ ...verticalFold, foldType, layerScope: 'all' })).toBe(true)
  })

  it('preserves the area of a tilted face when clipping and folding it again', () => {
    const tilted = applyFoldAction(initial, { ...verticalFold, angleDeg: 65 })
    const crossFold: FoldAction = {
      ...verticalFold,
      crease: { start: [-1, 0], end: [1, 0] },
      movingPoint: [0, 1],
      targetPoint: [0, -1],
      angleDeg: 180,
    }
    for (const progress of [0, 0.5, 1]) {
      const state = interpolateFoldStep(tilted, crossFold, progress)
      expect(Math.abs(computeTotalArea(state) - 4)).toBeLessThan(1e-6)
    }
  })

  it.each<FoldType>(['valley', 'mountain'])('reverses the moving stack in a %s fold', foldType => {
    const previous = applyFoldAction(initial, verticalFold)
    const action: FoldAction = {
      ...verticalFold,
      foldType,
      crease: { start: [-1, 0], end: [1, 0] },
      movingPoint: [-0.5, -1],
      targetPoint: [-0.5, 1],
    }
    const { stationaryFaces, movingFaces } = prepareFoldStep(previous, action)
    expect(movingFaces.length).toBeGreaterThan(1)
    const reversed = [...movingFaces].reverse()
    const expected = foldType === 'valley' ? [...stationaryFaces, ...reversed] : [...reversed, ...stationaryFaces]
    const result = applyFoldAction(previous, action)
    expect(result.faces.map(face => face.id)).toEqual(expected.map(face => face.id))
    result.faces.forEach((face, layer) => {
      expect(face.layer).toBe(layer)
      expect(face.faceUp).toBe(expected[layer].isMoving ? !expected[layer].faceUp : expected[layer].faceUp)
      expect(face.isMoving).toBe(false)
      expect(face.vertices3D.every(vertex => vertex[2] === layer * LAYER_Z_OFFSET)).toBe(true)
    })
  })
})

describe('FOLD export', () => {
  it.each(tutorials)('exports valid indices and stack order for $id', tutorial => {
    for (let index = 0; index <= tutorial.actions.length; index++) {
      const state = computeStateAtStep(tutorial, index)
      const result = exportToFOLD(state, tutorial.title)
      expect(result).toMatchObject({
        file_spec: 1.2, file_creator: 'PaperFold', frame_title: tutorial.title, frame_classes: ['foldedForm'],
      })
      expect(result.faces_vertices).toHaveLength(state.faces.length)
      expect(result.vertices_coords.length).toBeLessThanOrEqual(state.faces.flatMap(face => face.vertices3D).length)
      expect(result.vertices_coords.every(point => point.length === 3 && point.every(Number.isFinite))).toBe(true)
      expect(new Set(result.vertices_coords.map(point => point.join(','))).size).toBe(result.vertices_coords.length)
      for (const face of result.faces_vertices) {
        expect(face.length).toBeGreaterThanOrEqual(3)
        expect(face.every(i => Number.isInteger(i) && i >= 0 && i < result.vertices_coords.length)).toBe(true)
      }
      const count = state.faces.length
      expect(result.faceOrders).toHaveLength(count * (count - 1) / 2)
      for (const [above, below, sign] of result.faceOrders) {
        expect(state.faces[above].layer).toBeGreaterThan(state.faces[below].layer)
        const vertices = state.faces[below].vertices2D
        const winding = vertices.reduce((sum, [x, y], index) => {
          const [u, v] = vertices[(index + 1) % vertices.length]
          return sum + x * v - y * u
        }, 0)
        expect(sign).toBe(winding > 0 ? 1 : -1)
      }
    }
  })
})

describe('FOLD 1.2 playback', () => {
  const flat = {
    file_spec: 1.2,
    vertices_coords: [[-1, -1], [0, -1], [0, 1], [-1, 1], [1, -1], [1, 1]],
    faces_vertices: [[0, 1, 2, 3], [1, 4, 5, 2]],
  }
  const folded = {
    frame_parent: 0,
    frame_inherit: true,
    frame_title: '合上',
    vertices_coords: [[-1, -1], [0, -1], [0, 1], [-1, 1], [-1, -1], [-1, 1]],
    faceOrders: [[0, 1, 1]], // Face 1 points down, so face 0 is below it.
  }

  it('loads standalone geometry with zero actions and a centered uniform scale', () => {
    const tutorial = parseFoldFileToTutorial(flat, 'paper.FOLD')
    expect(tutorial.title).toBe('paper')
    expect(tutorial.actions).toHaveLength(0)
    expect(tutorial.foldFrames).toHaveLength(1)
    expect(computeStateAtStep(tutorial, 99).faces[0].vertices2D[0]).toEqual([-0.95, -0.95])
  })

  it('inherits topology, stacks by the reference normal, and reproduces the exact end frame', () => {
    const tutorial = parseFoldFileToTutorial({ ...flat, file_frames: [folded] })
    expect(tutorial.actions[0].shortInstruction).toBe('合上')
    const start = computeAnimatedState(tutorial, 0, 0)
    const end = computeStateAtStep(tutorial, 1)
    expect(start.faces.map(face => face.isMoving)).toEqual([false, true])
    expect(end.faces.map(face => face.vertices3D[0][2])).toEqual([0, LAYER_Z_OFFSET])
    expect(end.faces[1].faceUp).toBe(false)
    expect(computeAnimatedState(tutorial, 0, 1)).toEqual(end)
    expect(computeAnimatedState(tutorial, 0, 0.25).faces[1].vertices3D[1][0]).toBeCloseTo(0.475)
    expect(validateTutorial(tutorial).every(result => result.valid)).toBe(true)
  })

  it.each([['valley', 1], ['mountain', -1]] as const)('rotates a %s fold rigidly about the crease', (foldType, sign) => {
    const tutorial = parseFoldFileToTutorial({ ...flat, file_frames: [folded] })
    tutorial.foldFrames![1].transition = {
      kind: 'fold', crease: { start: [0, -1], end: [0, 1] },
      movingFaceIds: ['face-1'], foldType,
    }
    const midpoint = computeAnimatedState(tutorial, 0, 0.5)
    expect(midpoint.faces[1].vertices3D[1][0]).toBeCloseTo(0)
    expect(midpoint.faces[1].vertices3D[1][2]).toBeCloseTo(sign * 0.95)
    expect(computeTotalArea(midpoint)).toBeCloseTo(computeTotalArea(computeStateAtStep(tutorial, 0)))
    expect(computeAnimatedState(tutorial, 0, 1)).toEqual(computeStateAtStep(tutorial, 1))
  })

  it('flips the whole sheet around the horizontal center axis', () => {
    const tutorial = parseFoldFileToTutorial({ ...flat, file_frames: [{ ...flat }] })
    tutorial.foldFrames![1].transition = { kind: 'flip' }
    const mid = computeAnimatedState(tutorial, 0, 0.5)
    expect(mid.faces.every(face => face.isMoving)).toBe(true)
    expect(mid.faces[0].vertices3D[0][1]).toBeCloseTo(0)
    expect(Math.abs(mid.faces[0].vertices3D[0][2])).toBeCloseTo(0.95)
  })

  it('preserves explicit nonflat Z and rejects invalid indices and cyclic orders', () => {
    const tutorial = parseFoldFileToTutorial({
      vertices_coords: [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]], faces_vertices: [[0, 1, 2, 3]],
    })
    expect(computeStateAtStep(tutorial, 0).faces[0].vertices3D[2][2]).toBe(0.95)
    expect(() => parseFoldFileToTutorial({ ...flat, faces_vertices: [[0, 1, 100]] })).toThrow('顶点索引')
    expect(() => parseFoldFileToTutorial({ ...flat, faceOrders: [[0, 1, 1], [1, 0, 1]] })).toThrow('循环')
  })

  it('rejects inheritance cycles and area-changing frames', () => {
    expect(() => parseFoldFileToTutorial({
      ...flat, file_frames: [{ frame_inherit: true, frame_parent: 1 }],
    })).toThrow('继承关系')
    expect(() => parseFoldFileToTutorial({
      ...flat, file_frames: [{ ...flat, faces_vertices: [[0, 1, 2, 3]] }],
    })).toThrow('面积')
  })
})
