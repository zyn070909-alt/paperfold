import { CheckIcon, PrinterIcon, VolumeIcon } from '../components/Icons'
import { OrigamiCanvas } from '../components/OrigamiCanvas'
import { PhaseBar } from '../components/PhaseBar'
import { PrintableManual } from '../components/PrintableManual'
import type { Tutorial } from '../geometry/types'
import { useSpeech } from '../hooks/useSpeech'

export interface PreparePageProps {
  tutorial: Tutorial
  paperColorMode: 'bicolor' | 'monochrome'
  onPaperColorModeChange: (mode: 'bicolor' | 'monochrome') => void
  onStartFold: () => void
  onHome: () => void
}

const difficultyLabels: Record<Tutorial['difficulty'], string> = {
  入门: '轻松上手',
  进阶: '小小高手',
  挑战: '折纸达人',
}

const paperModes = [
  ['bicolor', '双色纸'],
  ['monochrome', '单色纸'],
] as const

const cardClass = 'bygga-card'
const iconButtonClass = 'grid h-9 w-9 place-items-center rounded-lg border border-[#E6E6E0] hover:bg-[#F4F4F0] disabled:opacity-40'

export function PreparePage({
  tutorial, paperColorMode, onPaperColorModeChange, onStartFold, onHome,
}: PreparePageProps) {
  const { speak, stopSpeaking, isSpeaking, ttsSupported, speechError } = useSpeech()
  const { frontName, backName, frontColor, backColor } = tutorial.paper
  const isBicolor = paperColorMode === 'bicolor'
  const colors = isBicolor ? [[frontName, frontColor], [backName, backColor]] : [[frontName, frontColor]]
  const checklist = [
    isBicolor
      ? `准备一张正反不同色的正方形纸（${frontName} / ${backName}）`
      : `准备一张单色正方形纸（${frontName}）`,
    '找一块平整、光线明亮的桌面',
  ]
  const stats = [
    ['耗时', `约 ${tutorial.estimatedMinutes} 分钟`],
    ['纸张', '15×15cm'],
    ['难度', difficultyLabels[tutorial.difficulty]],
  ]
  return (
    <>
      <main className="screen-only mx-auto max-w-7xl px-4 pb-10 text-[#181818] sm:px-8">
        <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 border-b border-[#E6E6E0] py-4 sm:gap-4">
          <button type="button" onClick={onHome} className="justify-self-start whitespace-nowrap rounded-lg px-1 py-2 text-xs hover:bg-[#F4F4F0] sm:px-3 sm:text-sm">
            ← 首页
          </button>
          <PhaseBar active="prepare" />
          <div className="flex justify-end gap-1 sm:gap-2">
            <button type="button" className={iconButtonClass} disabled={!ttsSupported}
              aria-pressed={isSpeaking} aria-label={isSpeaking ? '停止朗读' : '朗读准备提示'}
              title={ttsSupported ? '朗读准备提示' : '浏览器暂不支持语音朗读'}
              onClick={() => isSpeaking ? stopSpeaking() : speak(checklist.join('。'))}>
              <VolumeIcon width={16} height={16} />
            </button>
            <button type="button" className={iconButtonClass} aria-label="打印图纸" title="打印图纸"
              onClick={() => window.print()}>
              <PrinterIcon width={16} height={16} />
            </button>
          </div>
        </header>
        {speechError && <p role="status" className="mt-3 text-sm text-[#5C5C56]">{speechError}</p>}
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,1fr)]">
          <div className={`${cardClass} flex min-w-0 flex-col justify-between overflow-hidden`}>
            <OrigamiCanvas tutorial={tutorial} stepIndex={tutorial.actions.length - 1}
              progress={1} isCompleted={true} displayMode="preview" paperColorMode={paperColorMode} />
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-4 text-xs text-[#5C5C56] sm:px-6">
              <span>拖动 360° 看成品</span>
              <span>15 × 15 cm 正方形纸</span>
            </div>
          </div>
          <section className={`${cardClass} flex flex-col gap-6 p-5 sm:p-7`}>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{tutorial.title}</h1>
              <p className="mt-2 text-sm text-[#5C5C56]">{tutorial.subtitle}</p>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-[#E6E6E0] border-y border-[#E6E6E0] py-4 text-center">
              {stats.map(([label, value]) => (
                <div key={label} className="px-1">
                  <dt className="text-xs text-[#5C5C56]">{label}</dt>
                  <dd className="mt-1 text-sm font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <div role="group" aria-label="纸张颜色模式" className="grid grid-cols-2 rounded-full bg-[#F1F1ED] p-1">
                {paperModes.map(([mode, label]) => (
                  <button key={mode} type="button" aria-pressed={paperColorMode === mode}
                    onClick={() => onPaperColorModeChange(mode)}
                    className={`rounded-full px-3 py-2 text-sm ${paperColorMode === mode ? 'bg-white font-semibold' : 'text-[#5C5C56]'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <ul aria-label="纸张颜色" className="mt-3 flex flex-wrap gap-4 text-xs text-[#5C5C56]">
                {colors.map(([name, color], index) => (
                  <li key={index} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-3 rounded-full border border-black/10" style={{ backgroundColor: color }} />
                    {name}
                  </li>
                ))}
              </ul>
            </div>
            <ul className="space-y-3 text-sm">
              {checklist.map(item => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#181818]">
                    <CheckIcon width={10} height={10} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
            <button type="button" onClick={onStartFold}
              className="mt-auto w-full rounded-xl bg-[#181818] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#353535]">
              开始折纸 →
            </button>
          </section>
        </div>
      </main>
      <PrintableManual tutorial={tutorial} />
    </>
  )
}
