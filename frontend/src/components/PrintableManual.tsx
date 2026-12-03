import { useId } from 'react'
import { computeStateAtStep, prepareFoldStep } from '../geometry/engine'
import { computeSvgBounds } from '../geometry/svg'
import type { FoldAction, PaperState, Tutorial } from '../geometry/types'
import { PaperPolygons, TutorialThumb } from './TutorialThumb'

const printStyles = `
  .printable-manual { display: none; }
  @page paperfold-manual { size: A4 portrait; margin: 12mm; }
  @media print {
    .printable-manual {
      display: block;
      page: paperfold-manual;
      color: #222;
      background: white;
      font-size: 10pt;
      line-height: 1.4;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .printable-manual header { margin-bottom: 4mm; }
    .printable-manual h1 { font-size: 17pt; }
    .printable-manual h2 { font-size: 13pt; }
    .printable-manual h3 { font-size: 11pt; }
    .printable-manual h1, .printable-manual h2, .printable-manual h3,
    .printable-manual p { margin: 0 0 1mm; }
    .printable-manual-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4mm;
    }
    .printable-manual-card {
      break-inside: avoid;
      border: 1px solid #bbb;
      padding: 3mm;
    }
    .printable-manual-card > svg { display: block; width: 100%; height: 36mm; }
    .printable-manual-fold-type { margin-inline-start: 2mm; font-weight: normal; }
    .printable-manual-swatch {
      display: inline-block;
      width: 3mm;
      height: 3mm;
      margin-inline: 1mm;
      border: 1px solid #888;
      vertical-align: middle;
    }
  }
`

function StepDiagram({ state, action, showGuides }: { state: PaperState; action: FoldAction; showGuides: boolean }) {
  const arrowId = useId()
  const { stationaryFaces, movingFaces } = prepareFoldStep(state, action)
  const faces = [...stationaryFaces, ...movingFaces]
  const { start, end } = action.crease
  const [fromX, fromY] = action.movingPoint
  const [toX, toY] = action.targetPoint
  const { viewBox } = computeSvgBounds([
    ...faces.flatMap(face => face.vertices2D), ...(showGuides ? [start, end, action.movingPoint, action.targetPoint] : []),
  ], 0.16)

  return (
    <svg viewBox={viewBox} role="img" aria-label={`第 ${action.step} 步折纸图`}>
      <defs>
        <marker
          id={arrowId} viewBox="0 0 10 10" refX="13" refY="5"
          markerWidth="5" markerHeight="5" orient="auto"
        >
          <path d="M 0 0 L 10 5 L 0 10 Z" fill="#633A20" />
        </marker>
      </defs>
      <PaperPolygons state={{ ...state, faces }} highlightMoving />
      {showGuides && <>
        <line
          x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]}
          stroke="#4D4944" strokeWidth={0.018} strokeDasharray="0.055 0.035"
        />
        <line
          x1={fromX} y1={fromY} x2={toX} y2={toY}
          stroke="#633A20" strokeWidth={0.022} markerEnd={`url(#${arrowId})`}
        />
        <circle cx={toX} cy={toY} r={0.026} fill="#633A20" stroke="white" strokeWidth={0.008} />
      </>}
    </svg>
  )
}

export function PrintableManual({ tutorial }: { tutorial: Tutorial }) {
  const { actions, paper, title } = tutorial
  const titleId = useId()

  return (
    <section className="hidden print:block printable-manual" aria-labelledby={titleId}>
      <style>{printStyles}</style>
      <header>
        <h1 id={titleId}>PaperFold 纸间 · 折纸说明书</h1>
        <h2>{title}</h2>
        {tutorial.attribution && <p>{tutorial.attribution}</p>}
        <p>
          正面<span aria-hidden="true" className="printable-manual-swatch" style={{ backgroundColor: paper.frontColor }} />{paper.frontName}
          {' · '}
          反面<span aria-hidden="true" className="printable-manual-swatch" style={{ backgroundColor: paper.backColor }} />{paper.backName}
          {' · 共 '}{actions.length} 步
        </p>
      </header>
      <div className="grid grid-cols-2 gap-4 printable-manual-grid">
        {actions.map((action, index) => {
          const transition = tutorial.foldFrames?.[index + 1]?.transition
          const showGuides = !tutorial.foldFrames || (transition?.kind === 'fold' && !!transition.crease)
          return (
            <article key={action.id} className="break-inside-avoid printable-manual-card">
              <h3>
                第 {action.step} 步
                {showGuides && <span className="printable-manual-fold-type">{action.foldType === 'valley' ? '往前折（谷折）' : '往后折（山折）'}</span>}
              </h3>
              <StepDiagram state={computeStateAtStep(tutorial, showGuides ? index : index + 1)} action={action} showGuides={showGuides} />
              <p><strong>{action.shortInstruction}</strong></p>
              <p>{action.instruction.replaceAll('谷折', '往前折').replaceAll('山折', '往后折')}</p>
            </article>
          )
        })}
        <article className="break-inside-avoid printable-manual-card">
          <h3>折好后长这样</h3>
          <TutorialThumb tutorial={tutorial} />
        </article>
      </div>
    </section>
  )
}

export default PrintableManual
