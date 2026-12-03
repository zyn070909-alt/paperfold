import type { JSX } from 'react'

export type OrigamiPhase = 'select' | 'prepare' | 'fold' | 'done'

const phases = [
  ['select', '选纸'],
  ['prepare', '准备'],
  ['fold', '折纸'],
  ['done', '完成'],
] as const

export function PhaseBar({ active }: { active: OrigamiPhase }): JSX.Element {
  const activeIndex = phases.findIndex(([phase]) => phase === active)

  return (
    <ol aria-label="折纸进度" className="flex items-center justify-center gap-1.5 whitespace-nowrap text-xs sm:gap-3 sm:text-sm">
      {phases.map(([phase, label], index) => (
        <li key={phase} aria-current={phase === active ? 'step' : undefined} className="flex items-center gap-1.5 sm:gap-3">
          {index > 0 && <span aria-hidden="true" className="text-[#A3A39C]">·</span>}
          <span className={phase === active
            ? 'relative font-bold text-[#181818] after:absolute after:-bottom-1.5 after:left-1/2 after:h-px after:w-3 after:-translate-x-1/2 after:bg-current'
            : index < activeIndex ? 'text-[#5C5C56]' : 'text-[#A3A39C]'}>
            {label}
          </span>
        </li>
      ))}
    </ol>
  )
}
