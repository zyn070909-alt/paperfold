import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { applyFoldAction, computeStateAtStep, interpolateFoldStep, prepareFoldStep } from '../geometry/engine'
import type { FoldAction, FoldHinge, PaperFace, Point2D, Tutorial } from '../geometry/types'

export interface OrigamiCanvasProps {
  tutorial: Tutorial
  stepIndex: number
  progress: number
  isCompleted?: boolean
  resetCameraSignal?: number
  /** 'preview' 展示完整浅马卡龙纸色；'step' 静止面为浅白/浅灰线稿，仅当前要折的面填浅马卡龙色 */
  displayMode?: 'preview' | 'step'
  /** 'bicolor' 双色纸（正反撞色）；'monochrome' 单色纸（正反同用正面浅马卡龙色） */
  paperColorMode?: 'bicolor' | 'monochrome'
  autoRotate?: boolean
  className?: string
}

function worldPoint([x, y]: Point2D, z: number) {
  return new THREE.Vector3(x, z, y)
}

function disposeGroup(group: THREE.Group) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  group.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      geometries.add(object.geometry)
      for (const material of [object.material].flat()) materials.add(material)
    }
  })
  geometries.forEach(geometry => geometry.dispose())
  materials.forEach(material => material.dispose())
  group.clear()
}

const ink = '#181818'
const edgeInk = '#222222'
const HALF_THICKNESS = 0.0019
const HINGE_EPS = 1e-3

type PaperColor = THREE.Color | string
type EdgeKind = 'open' | FoldHinge['kind']

function classifyEdge(a: THREE.Vector3, b: THREE.Vector3, hinges: FoldHinge[]): EdgeKind {
  let kind: EdgeKind = 'open'
  for (const hinge of hinges) {
    const [start, end] = hinge.edge
    const dx = end[0] - start[0]
    const dz = end[1] - start[1]
    const length = Math.hypot(dx, dz)
    if (length === 0) continue
    const contains = ({ x, z }: THREE.Vector3) => {
      const px = x - start[0]
      const pz = z - start[1]
      const along = (px * dx + pz * dz) / length
      return along >= -HINGE_EPS && along <= length + HINGE_EPS &&
        Math.abs(px * dz - pz * dx) / length <= HINGE_EPS
    }
    if (contains(a) && contains(b)) {
      if (hinge.kind === 'folded') return 'folded'
      kind = 'flat'
    }
  }
  return kind
}

function addPaperMesh(
  group: THREE.Group, points: THREE.Vector3[], color: PaperColor,
  indices?: number[], side: THREE.Side = THREE.FrontSide,
) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  if (indices) geometry.setIndex(indices)
  group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  })))
}

function addFoldSpine(
  group: THREE.Group, hinge: FoldHinge,
  faceMap: Map<string, THREE.Vector3[]>, colorMap: Map<string, PaperColor>,
) {
  const a = faceMap.get(hinge.faceA)
  const b = faceMap.get(hinge.faceB)
  if (!a?.length || !b?.length) return

  const centroid = (vertices: THREE.Vector3[]) => {
    const center = new THREE.Vector3()
    for (const vertex of vertices) center.add(vertex)
    return center.divideScalar(vertices.length)
  }
  const centerA = centroid(a)
  const centerB = centroid(b)
  if (Math.abs(centerA.y - centerB.y) < 1e-4) return

  const upperIsA = centerA.y > centerB.y
  const color = colorMap.get(upperIsA ? hinge.faceA : hinge.faceB)
  if (color === undefined) return

  const [p, q] = hinge.edge.map(point => worldPoint(point, 0))
  const outDir = new THREE.Vector3(q.z - p.z, 0, p.x - q.x)
  if (outDir.lengthSq() === 0) return
  outDir.normalize()
  const inward = centerA.clone().lerp(centerB, 0.5).sub(p)
  if (outDir.dot(inward) > 0) outDir.negate()

  const yTop = Math.max(centerA.y, centerB.y) + HALF_THICKNESS
  const yBot = Math.min(centerA.y, centerB.y) - HALF_THICKNESS
  const yMid = (yTop + yBot) / 2
  const halfHeight = (yTop - yBot) / 2
  const radius = Math.min(halfHeight, 0.018)
  const segments = 6
  const arcs = [p, q].map(end => Array.from({ length: segments + 1 }, (_, i) => {
    const theta = Math.PI * i / segments
    const point = end.clone().addScaledVector(outDir, radius * Math.sin(theta))
    point.y = yMid + halfHeight * Math.cos(theta)
    return point
  }))
  const indices: number[] = []
  for (let i = 0; i < segments; i++) {
    const j = i + segments + 1
    indices.push(i, j, i + 1, i + 1, j, j + 1)
  }
  addPaperMesh(group, arcs.flat(), color, indices, THREE.DoubleSide)

  const outline = new THREE.LineBasicMaterial({ color: edgeInk })
  for (const arc of arcs) {
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arc), outline))
  }
  const ridge = arcs.map(arc => arc[segments / 2])
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ridge), outline))
}

function faceVertices(face: PaperFace) {
  return face.vertices3D.map(([x, y, z]) => worldPoint([x, y], z))
}

type GuideAnimation = (pulse: number) => void

function faceSurface(vertices: THREE.Vector3[]) {
  if (vertices.length < 3) return
  const normal = new THREE.Vector3()
  for (const [index, point] of vertices.entries()) {
    const next = vertices[(index + 1) % vertices.length]
    normal.x += (point.y - next.y) * (point.z + next.z)
    normal.y += (point.z - next.z) * (point.x + next.x)
    normal.z += (point.x - next.x) * (point.y + next.y)
  }
  if (normal.lengthSq() === 0) return
  // Mapping (x, y, z) to (x, z, y) reverses the original front winding.
  // The engine preserves vertex order through folds, including when faceUp toggles.
  normal.normalize().negate()
  const origin = vertices[0]
  const u = new THREE.Vector3()
  for (const vertex of vertices.slice(1)) {
    u.subVectors(vertex, origin)
    if (u.lengthSq() > 0) break
  }
  const v = new THREE.Vector3().crossVectors(normal, u).normalize()
  u.crossVectors(v, normal)
  const offset = new THREE.Vector3()
  const contour = vertices.map(vertex => {
    offset.subVectors(vertex, origin)
    return new THREE.Vector2(offset.dot(u), offset.dot(v))
  })
  const triangles = THREE.ShapeUtils.triangulateShape(contour, [])
  if (!triangles.length) return
  for (const triangle of triangles) {
    const [a, b, c] = triangle.map(index => contour[index])
    const winding = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    if (winding < 0) [triangle[1], triangle[2]] = [triangle[2], triangle[1]]
  }
  return { normal, triangles }
}

function addFace(
  group: THREE.Group,
  vertices: THREE.Vector3[],
  colors: readonly [PaperColor, PaperColor],
  edgeColor: PaperColor,
  hinges: FoldHinge[],
) {
  const surface = faceSurface(vertices)
  if (!surface) return
  const { normal, triangles } = surface
  const top = vertices.map(point => point.clone().addScaledVector(normal, HALF_THICKNESS))
  const bottom = vertices.map(point => point.clone().addScaledVector(normal, -HALF_THICKNESS))
  addPaperMesh(group, top, colors[0], triangles.flat())
  addPaperMesh(group, bottom, colors[1], triangles.flatMap(([a, b, c]) => [a, c, b]))

  const walls: THREE.Vector3[] = []
  const outlines: THREE.Vector3[] = []
  for (const [i, vertex] of vertices.entries()) {
    const next = (i + 1) % vertices.length
    if (classifyEdge(vertex, vertices[next], hinges) !== 'open') continue
    walls.push(top[i], top[next], bottom[next], top[i], bottom[next], bottom[i])
    outlines.push(top[i], top[next], bottom[i], bottom[next])
  }
  if (walls.length) {
    addPaperMesh(group, walls, edgeColor, undefined, THREE.DoubleSide)
    group.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(outlines),
      new THREE.LineBasicMaterial({ color: edgeInk }),
    ))
  }
  return normal.y < 0 ? colors[1] : colors[0]
}

function addGhost(group: THREE.Group, face: PaperFace, color: THREE.Color, fade: number) {
  const vertices = faceVertices(face)
  const surface = faceSurface(vertices)
  if (!surface) return
  // Clear the cardstock surface even when the landing face is tilted.
  const normal = surface.normal.clone()
  if (normal.y < 0) normal.negate()
  for (const vertex of vertices) {
    vertex.addScaledVector(normal, HALF_THICKNESS)
    vertex.y += 0.002
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices)
  geometry.setIndex(surface.triangles.flat())
  group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, opacity: 0.16 * fade, transparent: true, side: THREE.DoubleSide, depthWrite: false,
  })))
  dashedLine(group, [...vertices, vertices[0]], ink, 0.035, 0.45 * fade)
}

function circle(group: THREE.Group, point: THREE.Vector3, radius: number, color: string, segments = 32) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, segments),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.copy(point)
  group.add(mesh)
  return mesh
}

function dashedLine(group: THREE.Group, points: THREE.Vector3[], color: string, dashSize: number, opacity = 1) {
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineDashedMaterial({ color, dashSize, gapSize: dashSize * 0.6, opacity, transparent: opacity < 1, depthWrite: opacity === 1 }),
  )
  line.renderOrder = 2
  line.computeLineDistances()
  group.add(line)
  return line
}

function addFoldGuides(group: THREE.Group, action: FoldAction, guideY: number, progress: number, animate: GuideAnimation[], unfolding: boolean) {
  const color = ink
  dashedLine(group, [worldPoint(action.crease.start, guideY), worldPoint(action.crease.end, guideY)], color, 0.042)

  const opacity = 1 - THREE.MathUtils.smoothstep(progress, 0.5, 1)
  if (opacity === 0) return

  const source = worldPoint(action.movingPoint, guideY)
  const target = worldPoint(action.targetPoint, guideY)
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.048, 0.058, 40),
    new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide }),
  )
  rim.rotation.x = -Math.PI / 2
  rim.position.copy(target)
  group.add(rim)
  const innerRing = circle(group, target, 0.048, '#FFFFFF', 40)
  // Bias the fixed center toward the camera on either side of the target.
  const center = circle(group, target, 0.032, ink)
  center.material.polygonOffset = true
  center.material.polygonOffsetFactor = -1
  center.material.polygonOffsetUnits = -1
  animate.push(pulse => {
    const scale = 0.95 + 0.17 * pulse
    rim.scale.setScalar(scale)
    innerRing.scale.setScalar(scale)
  })

  for (const marker of [rim, innerRing, center]) {
    marker.material.opacity = opacity
    marker.material.transparent = opacity < 1
    marker.material.depthWrite = opacity === 1
  }

  const distance = source.distanceTo(target)
  const dot = circle(group, source, 0.023, color)
  dot.material.opacity = opacity
  dot.material.transparent = true
  dot.material.depthWrite = false
  if (distance < 0.12) return
  const height = Math.min(distance * 0.32, 0.42)
  const rise = unfolding || action.foldType === 'valley'
    ? new THREE.Vector3(0, height, 0)
    : new THREE.Vector3(target.z - source.z, -distance * 0.015, source.x - target.x)
      .multiplyScalar(height / distance)
  const curve = new THREE.CubicBezierCurve3(
    source, source.clone().lerp(target, 0.25).add(rise),
    source.clone().lerp(target, 0.75).add(rise), target,
  )
  const end = curve.getUtoTmapping(1, curve.getLength() - 0.072)
  const points = Array.from({ length: 49 }, (_, index) => curve.getPoint(end * index / 48))
  dashedLine(group, points, color, 0.035, opacity)

  const direction = curve.getTangent(end)
  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.023, 0.068, 16),
    new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false }),
  )
  arrow.position.copy(curve.getPoint(end)).addScaledVector(direction, -0.034)
  arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
  group.add(arrow)
}

function addFlipGuide(group: THREE.Group, bounds: THREE.Box3, direction: THREE.Vector3, progress: number) {
  const opacity = 1 - THREE.MathUtils.smoothstep(progress, 0.5, 1)
  if (opacity === 0 || bounds.isEmpty()) return

  const center = bounds.getCenter(new THREE.Vector3())
  center.y = bounds.max.y + 0.045
  const size = bounds.getSize(new THREE.Vector3())
  const radius = Math.max(0.15, (Math.abs(direction.x) * size.x + Math.abs(direction.z) * size.z) * 0.4)
  const points = Array.from({ length: 49 }, (_, index) => {
    const angle = Math.PI * index / 48
    const point = center.clone().addScaledVector(direction, radius * Math.cos(angle))
    point.y += radius * Math.sin(angle)
    return point
  })
  const line = dashedLine(group, points, ink, 0.04, opacity)
  line.material.transparent = true
  line.material.depthWrite = false
  line.material.depthTest = false

  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.034, 0.092, 16),
    new THREE.MeshBasicMaterial({ color: ink, opacity, transparent: true, depthTest: false, depthWrite: false }),
  )
  arrow.position.copy(points[points.length - 1])
  arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0))
  arrow.renderOrder = line.renderOrder + 1
  group.add(arrow)
}

function easeInOutCubic(progress: number) {
  const t = Math.max(0, Math.min(1, progress))
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
}

export function OrigamiCanvas({
  tutorial, stepIndex, progress, isCompleted = false, resetCameraSignal,
  displayMode = 'step', paperColorMode = 'bicolor', autoRotate = false, className,
}: OrigamiCanvasProps) {
  const container = useRef<HTMLDivElement>(null)
  const stage = useRef<{
    paper: THREE.Group
    reset: () => void
    fit: (bounds: THREE.Box3) => void
    setAutoRotate: (enabled: boolean) => void
    animate: GuideAnimation[]
  } | null>(null)
  const [webGLUnavailable, setWebGLUnavailable] = useState(false)
  const priorState = useMemo(
    () => computeStateAtStep(tutorial, isCompleted ? tutorial.actions.length : stepIndex),
    [tutorial, isCompleted, stepIndex],
  )
  const action = isCompleted ? undefined : tutorial.actions[stepIndex]
  const transition = tutorial.foldFrames?.[stepIndex + 1]?.transition
  const guideKind = tutorial.foldFrames ? transition?.kind : 'fold'
  const initialBounds = useMemo(() => new THREE.Box3().setFromPoints(priorState.faces.flatMap(faceVertices)), [priorState])

  const movingIds = useMemo(
    () => new Set(action && prepareFoldStep(priorState, action).movingFaces.map(face => face.id)),
    [priorState, action],
  )
  const landing = useMemo(() => action && displayMode === 'step'
    ? applyFoldAction(priorState, action).faces.filter(face => movingIds.has(face.id))
    : [], [priorState, action, displayMode, movingIds])

  useEffect(() => {
    const host = container.current
    if (!host) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    } catch {
      setWebGLUnavailable(true)
      return
    }
    renderer.shadowMap.enabled = false
    renderer.setClearColor(0xffffff)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.touchAction = 'none'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const paper = new THREE.Group()
    scene.add(paper)

    const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 30)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.enablePan = false
    controls.maxPolarAngle = Math.PI * 0.88
    controls.autoRotateSpeed = 0.85
    const setAutoRotate = (enabled: boolean) => { controls.autoRotate = enabled }
    const stopAutoRotate = () => setAutoRotate(false)
    controls.addEventListener('start', stopAutoRotate)

    const defaultDirection = new THREE.Vector3(0.18, 2.35, 1.35).normalize()
    const model = new THREE.Sphere(new THREE.Vector3(), 0.65)
    let fitDistance = 1
    const frameModel = (resetView = false) => {
      const offset = camera.position.clone().sub(controls.target)
      const hasOffset = offset.lengthSq() > 0
      const direction = resetView || !hasOffset ? defaultDirection : offset.normalize()
      const zoom = resetView || !hasOffset ? 1 : camera.position.distanceTo(controls.target) / fitDistance
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
      const limitingHalfFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect))
      fitDistance = model.radius * 1.04 / Math.sin(limitingHalfFov)
      controls.minDistance = Math.max(0.15, model.radius * 0.8)
      controls.maxDistance = Math.max(6.5, fitDistance * 3)
      controls.target.copy(model.center)
      camera.position.copy(model.center).addScaledVector(
        direction,
        fitDistance * zoom,
      )
      camera.lookAt(controls.target)
    }
    const reset = () => {
      const rotating = controls.autoRotate
      controls.autoRotate = false
      controls.enableDamping = false
      controls.update()
      frameModel(true)
      controls.update()
      controls.enableDamping = true
      controls.autoRotate = rotating
    }
    const fit = (bounds: THREE.Box3) => {
      if (bounds.isEmpty()) return
      bounds.getBoundingSphere(model)
      model.radius = Math.max(0.16, model.radius)
      frameModel()
    }

    const resize = () => {
      const { clientWidth, clientHeight } = host
      if (!clientWidth || !clientHeight) return
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      frameModel()
      renderer.setSize(clientWidth, clientHeight, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
    }
    resize()
    reset()
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    const animate: GuideAnimation[] = []
    stage.current = { paper, reset, fit, setAutoRotate, animate }

    let frame = 0
    let previousTime: number | undefined
    const render = (time: number) => {
      const pulse = (1 - Math.cos(2 * Math.PI * time / 1800)) / 2
      for (const update of animate) update(pulse)
      controls.update(previousTime === undefined ? 0 : Math.min((time - previousTime) / 1000, 0.1))
      previousTime = time
      renderer.render(scene, camera)
      frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.removeEventListener('start', stopAutoRotate)
      controls.dispose()
      animate.length = 0
      disposeGroup(paper)
      renderer.dispose()
      renderer.domElement.remove()
      stage.current = null
    }
  }, [])

  useEffect(() => {
    stage.current?.setAutoRotate(autoRotate)
  }, [autoRotate])

  useEffect(() => {
    const bounds = initialBounds.clone()
    for (const face of landing) {
      for (const point of faceVertices(face)) bounds.expandByPoint(point)
    }
    stage.current?.fit(bounds)
  }, [initialBounds, landing])

  useEffect(() => {
    stage.current?.reset()
  }, [resetCameraSignal, tutorial.id, stepIndex])

  useEffect(() => {
    if (!stage.current) return
    const { paper: group, animate } = stage.current
    const showStep = displayMode === 'step' && !isCompleted
    animate.length = 0
    disposeGroup(group)
    const state = action ? interpolateFoldStep(priorState, action, easeInOutCubic(progress)) : priorState
    const white = new THREE.Color('#FFFFFF')
    const front = new THREE.Color(state.paper.frontColor).lerp(white, 0.22)
    const back = paperColorMode === 'monochrome'
      ? front
      : new THREE.Color(state.paper.backColor).lerp(white, 0.22)
    const edgeColor = front.clone().lerp(back, 0.5).multiplyScalar(0.84)
    const hingesByFace = new Map<string, FoldHinge[]>()
    for (const hinge of state.hinges ?? []) {
      for (const id of [hinge.faceA, hinge.faceB]) {
        const hinges = hingesByFace.get(id)
        if (hinges) hinges.push(hinge)
        else hingesByFace.set(id, [hinge])
      }
    }
    const faceMap = new Map<string, THREE.Vector3[]>()
    const colorMap = new Map<string, PaperColor>()
    let topY = -Infinity
    let maxFlatY = -Infinity
    for (const face of state.faces) {
      const isHighlighted = Boolean(face.isMoving) || movingIds.has(face.id)
      const stationary = showStep && !isHighlighted
      const colors = stationary ? ['#F0EFE9', '#E3E1D8'] as const : [front, back] as const
      const vertices = faceVertices(face)
      faceMap.set(face.id, vertices)
      const topColor = addFace(group, vertices, colors, stationary ? '#DFDDD5' : edgeColor, hingesByFace.get(face.id) ?? [])
      if (topColor !== undefined) colorMap.set(face.id, topColor)
      const heights = vertices.map(vertex => vertex.y)
      const low = Math.min(...heights)
      const high = Math.max(...heights)
      topY = Math.max(topY, high)
      if (high - low < 1e-6) maxFlatY = Math.max(maxFlatY, high)
    }
    for (const hinge of state.hinges ?? []) {
      if (hinge.kind === 'folded') addFoldSpine(group, hinge, faceMap, colorMap)
    }
    if (showStep && action && (guideKind === 'fold' || guideKind === 'unfold')) {
      if (guideKind === 'fold' && progress < 0.92) {
        const fade = Math.min(1, (0.92 - progress) / (0.92 - 0.6))
        for (const face of landing) addGhost(group, face, front, fade)
      }
      const guideY = (Number.isFinite(maxFlatY) ? maxFlatY : topY) + 0.015
      addFoldGuides(group, action, guideY, progress, animate, guideKind === 'unfold')
    }
    if (showStep && guideKind === 'flip') {
      const axis = transition?.crease
      const direction = axis
        ? new THREE.Vector3(axis.start[1] - axis.end[1], 0, axis.end[0] - axis.start[0]).normalize()
        : new THREE.Vector3(0, 0, 1)
      addFlipGuide(group, initialBounds, direction, progress)
    }
    if (isCompleted) {
      for (const mark of tutorial.finishMarks) {
        const point = worldPoint([mark.x, mark.y], topY + 0.008)
        if (mark.type === 'whisker') {
          const end = worldPoint([mark.x2 ?? mark.x, mark.y2 ?? mark.y], point.y)
          group.add(new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([point, end]),
            new THREE.LineBasicMaterial({ color: mark.color }),
          ))
        } else {
          circle(group, point, mark.radius ?? 0.04, mark.color)
        }
      }
    }
  }, [action, priorState, progress, isCompleted, displayMode, paperColorMode, tutorial.finishMarks, movingIds, landing, initialBounds, guideKind, transition])

  return (
    <div className={['touch-none overscroll-none select-none', className].filter(Boolean).join(' ')} style={{ position: 'relative', overflow: 'hidden', aspectRatio: '4 / 3' }}>
      <div ref={container} role="img" aria-label={`${tutorial.title}三维折纸演示`}
        style={{ position: 'absolute', inset: 0 }} />
      {webGLUnavailable && (
        <div role="status" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: '1rem', textAlign: 'center' }}>
          当前浏览器无法显示三维折纸，可以继续查看下方的折叠步骤。
        </div>
      )}
    </div>
  )
}

export default OrigamiCanvas
