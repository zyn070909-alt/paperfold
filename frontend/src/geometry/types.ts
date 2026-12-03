export type Point2D = [number, number]
export type Point3D = [number, number, number]
export type FoldType = 'valley' | 'mountain'

export interface PaperConfig {
  shape: 'square' | 'diamond'
  size: number
  frontColor: string
  backColor: string
  frontName: string
  backName: string
}

export type HalfGroup = 'topHalf' | 'bottomHalf'
export type LayerScope = 'all' | 'top' | 'bottom' | HalfGroup

export interface FoldAction {
  step: number
  id: string
  foldType: FoldType
  angleDeg?: number
  layerScope?: LayerScope
  crease: { start: Point2D; end: Point2D }
  movingPoint: Point2D
  targetPoint: Point2D
  shortInstruction: string
  instruction: string
  cue: string
  hint: string
}

export interface FinishMark {
  type: 'eye' | 'nose' | 'mouth' | 'whisker' | 'dot'
  x: number
  y: number
  radius?: number
  x2?: number
  y2?: number
  color: string
}

export interface FoldFrameFace {
  id: string
  vertices: Point2D[] | Point3D[]
  layer: number
  faceUp: boolean
  isMoving?: boolean
}

export interface FoldHinge {
  faceA: string
  faceB: string
  edge: [Point2D, Point2D]
  kind: 'folded' | 'flat'
}

export interface FoldFrame {
  hinges?: FoldHinge[]
  faces: FoldFrameFace[]
  /** Transition entering this frame. */
  transition?: {
    kind: 'fold' | 'unfold' | 'flip' | 'morph'
    crease?: { start: Point2D; end: Point2D }
    foldType?: FoldType
    angleDeg?: number
    movingFaceIds?: string[]
  }
}

export interface Tutorial {
  id: string
  title: string
  subtitle: string
  difficulty: '入门' | '进阶' | '挑战'
  is3D?: boolean
  category?: string
  attribution?: string
  foldFrames?: FoldFrame[]
  estimatedMinutes: number
  paper: PaperConfig
  actions: FoldAction[]
  finishMarks: FinishMark[]
}

export interface TutorialCollection {
  version: string
  tutorials: Tutorial[]
}

export interface PaperFace {
  id: string
  vertices2D: Point2D[]
  vertices3D: Point3D[]
  layer: number
  /** Physical half assigned by the most recent full-stack flat fold. */
  halfGroup?: HalfGroup
  /** Original display offset, when geometry and stack ordering no longer share a layer index. */
  layerZOffset?: number
  faceUp: boolean
  isMoving?: boolean
}

export interface PaperState {
  hinges?: FoldHinge[]
  faces: PaperFace[]
  paper: PaperConfig
  /** Number of completed folds. */
  stepIndex: number
}

export interface StepValidationResult {
  valid: boolean
  initialArea: number
  finalArea: number
  areaError: number
  movingFaceCount: number
  stationaryFaceCount: number
  message?: string
}

export interface FoldExport {
  file_spec: 1.2
  file_creator: 'PaperFold'
  frame_title: string
  frame_classes: ['foldedForm']
  vertices_coords: Point3D[]
  faces_vertices: number[][]
  faceOrders: [number, number, 1 | -1][]
}
