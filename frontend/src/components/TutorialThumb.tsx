import { useMemo } from 'react'
import { Color, Vector3 } from 'three'
import { computeStateAtStep, HALF_THICKNESS } from '../geometry/engine'
import {
  computeSvgBounds, getFaceFillColor, getSortedFacesForSvg, pointsToSvgPolygon,
} from '../geometry/svg'
import type { FinishMark, PaperState, Point2D, Tutorial } from '../geometry/types'

export function PaperPolygons({ state, highlightMoving, stroke = '#8A7564' }: { state: PaperState; highlightMoving?: boolean; stroke?: string }) {
  return (
    <g stroke={stroke} strokeWidth={0.014} strokeLinejoin="round">
      {getSortedFacesForSvg(state).map(face => (
        <polygon
          key={face.id}
          points={pointsToSvgPolygon(face.vertices2D)}
          fill={getFaceFillColor(face, state.paper, highlightMoving)}
        />
      ))}
    </g>
  )
}

function markEnd({ x, y, x2, y2, radius, type }: FinishMark): Point2D {
  return [x2 ?? x + (radius ?? 0.04) * (type === 'whisker' ? 2 : 1), y2 ?? y]
}

function FinishDetail({ mark }: { mark: FinishMark }) {
  const { x, y, color, radius = 0.04, type } = mark
  if (type === 'mouth' || type === 'whisker') {
    const [x2, y2] = markEnd(mark)
    if (type === 'mouth') {
      return (
        <path
          d={`M ${x} ${y} Q ${(x + x2) / 2} ${(y + y2) / 2 + radius} ${x2} ${y2}`}
          fill="none" stroke={color} strokeWidth={0.018} strokeLinecap="round"
        />
      )
    }
    return <line x1={x} y1={y} x2={x2} y2={y2} stroke={color} strokeWidth={0.018} strokeLinecap="round" />
  }
  if (type === 'nose') {
    const points: Point2D[] = [[x - radius, y - radius / 2], [x + radius, y - radius / 2], [x, y + radius]]
    return <polygon points={pointsToSvgPolygon(points)} fill={color} />
  }
  return <circle cx={x} cy={y} r={radius} fill={color} />
}

export function TutorialThumb({ tutorial, className, cardstock }: { tutorial: Tutorial; className?: string; cardstock?: boolean }) {
  const state = useMemo(() => computeStateAtStep(tutorial, tutorial.actions.length), [tutorial])
  // An oblique projection keeps raised folds visible in the gallery.
  if (tutorial.is3D || cardstock) {
    const project = ({ x, y, z }: Vector3): Point2D => [x + 0.32 * z, 0.76 * y - 0.65 * z]
    const towardViewer = new Vector3(-0.32, 0.65 / 0.76, 1)
    const white = new Color('#FFFFFF')
    const front = new Color(state.paper.frontColor).lerp(white, 0.22)
    const back = new Color(state.paper.backColor).lerp(white, 0.22)
    const edge = front.clone().lerp(back, 0.5).multiplyScalar(0.84).getStyle()
    const faces = state.faces.map(face => ({
      ...face,
      vertices2D: face.vertices3D.map(([x, y, z]): Point2D => [x + 0.32 * z, 0.76 * y - 0.65 * z]),
      depth: face.vertices3D.reduce((sum, [x, y, z]) => sum + (cardstock ? -0.32 * x * 0.76 : 0) + 0.65 * y + 0.76 * z, 0) / face.vertices3D.length,
    })).sort((a, b) => a.depth - b.depth || a.layer - b.layer)
    const topZ = Math.max(...state.faces.flatMap(face => face.vertices3D.map(([, , z]) => z)))
    const marks = tutorial.finishMarks.map(mark => ({
      ...mark,
      x: mark.x + 0.32 * topZ,
      y: 0.76 * mark.y - 0.65 * topZ,
      x2: mark.x2 === undefined ? undefined : mark.x2 + 0.32 * topZ,
      y2: mark.y2 === undefined ? undefined : 0.76 * mark.y2 - 0.65 * topZ,
    }))
    const { viewBox } = computeSvgBounds(faces.flatMap(face => face.vertices2D))
    return (
      <svg className={className} viewBox={viewBox} role="img" aria-label={`${tutorial.title}立体折纸成品示意图`}>
        {cardstock ? (
          <g stroke="#222222" strokeWidth={0.002} strokeLinejoin="round">
            {faces.map(face => {
              const vertices = face.vertices3D.map(point => new Vector3(...point))
              const normal = new Vector3()
              const cross = new Vector3()
              vertices.forEach((point, index) => normal.add(cross.crossVectors(point, vertices[(index + 1) % vertices.length])))
              normal.normalize()
              const frontVisible = normal.dot(towardViewer) >= 0
              const offset = frontVisible ? HALF_THICKNESS : -HALF_THICKNESS
              const near = vertices.map(point => project(point.clone().addScaledVector(normal, offset)))
              const far = vertices.map(point => project(point.clone().addScaledVector(normal, -offset)))
              return (
                <g key={face.id}>
                  {near.map((point, index) => {
                    const next = (index + 1) % near.length
                    return <polygon key={index} fill={edge} points={pointsToSvgPolygon([point, near[next], far[next], far[index]])} />
                  })}
                  <polygon fill={(frontVisible ? front : back).getStyle()} points={pointsToSvgPolygon(near)} />
                </g>
              )
            })}
          </g>
        ) : (
          <PaperPolygons stroke="#262B32" state={{ ...state, faces: faces.map((face, layer) => ({ ...face, layer })) }} />
        )}
        {marks.map((mark, index) => <FinishDetail key={index} mark={mark} />)}
      </svg>
    )
  }
  const markPoints = tutorial.finishMarks.flatMap((mark): Point2D[] => {
    const { x, y, radius = 0.04 } = mark
    if (mark.type === 'mouth' || mark.type === 'whisker') {
      const [x2, y2] = markEnd(mark)
      return [[x, y], [x2, y2], [(x + x2) / 2, (y + y2) / 2 + (mark.type === 'mouth' ? radius : 0)]]
    }
    return [[x - radius, y - radius], [x + radius, y + radius]]
  })
  const { viewBox } = computeSvgBounds([...state.faces.flatMap(face => face.vertices2D), ...markPoints])

  return (
    <svg className={className} viewBox={viewBox} role="img" aria-label={`${tutorial.title}折纸成品示意图`}>
      <PaperPolygons stroke="#262B32" state={state} />
      {tutorial.finishMarks.map((mark, index) => <FinishDetail key={index} mark={mark} />)}
    </svg>
  )
}

export default TutorialThumb
