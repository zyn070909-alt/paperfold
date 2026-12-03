import type { PaperConfig, PaperFace, PaperState, Point2D } from './types'

export function pointsToSvgPolygon(points: Point2D[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(' ')
}

export function getSortedFacesForSvg(state: PaperState): PaperFace[] {
  return [...state.faces].sort((a, b) => a.layer - b.layer)
}

export function getFaceFillColor(face: PaperFace, paper: PaperConfig, highlightMoving = false): string {
  if (highlightMoving && face.isMoving) return '#F3B178'
  return face.faceUp ? paper.frontColor : paper.backColor
}

export function computeSvgBounds(points: Point2D[], padding = 0.12) {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const left = points.length ? Math.min(...xs) : -1
  const top = points.length ? Math.min(...ys) : -1
  const right = points.length ? Math.max(...xs) : 1
  const bottom = points.length ? Math.max(...ys) : 1
  const margin = Math.max(0, padding)
  const width = Math.max(right - left + 2 * margin, 0.01)
  const height = Math.max(bottom - top + 2 * margin, 0.01)
  const minX = (left + right - width) / 2
  const minY = (top + bottom - height) / 2

  return { minX, minY, width, height, viewBox: `${minX} ${minY} ${width} ${height}` }
}

export function computeStateBounds(state: PaperState, padding?: number) {
  return computeSvgBounds(state.faces.flatMap(face => face.vertices2D), padding)
}
