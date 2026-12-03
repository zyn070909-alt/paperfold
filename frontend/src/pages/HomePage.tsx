import { lazy, Suspense, useRef, useState } from 'react'
import { CheckIcon } from '../components/Icons'
import { LearnedGalleryModal } from '../components/LearnedGalleryModal'
import { TutorialThumb } from '../components/TutorialThumb'
import type { Tutorial } from '../geometry/types'
import { clearAllProgress, getAllTutorialProgress, resetTutorialProgress } from '../utils/storage'

const OrigamiCanvas = lazy(() => import('../components/OrigamiCanvas'))

interface HomePageProps {
  tutorials: Tutorial[] | null
  onOpen: (tutorial: Tutorial) => void
  onImport: () => void
}

const difficultyLabels = { 入门: '轻松上手', 进阶: '小小高手', 挑战: '折纸达人' }
export const categoryLabels: Record<string, string> = {
  飞行器: '会飞的', 动物: '小动物', 自然: '大自然', 器物: '小物件',
}
const modelLabels: Record<string, string> = {
  yacht: '帆船', fox_head: '狐狸', tulip: '郁金香', cat: '猫咪', cup: '水杯',
}
const searchAliases: Record<string, string> = {
  飞行器: '会飞 纸飞机', 自然: '花草', 入门: '简单 初学', 进阶: '中等', 挑战: '较难',
}
const filters = { '': '全部', 还没学: '还没学', ...categoryLabels }
const textAction = 'min-h-11 px-2 text-sm text-[#565F68] hover:text-[#181E25] hover:underline'

const featuredLabels: Record<string, string> = {
  yacht: '小帆船',
  fox_head: '小狐狸',
  tulip: '郁金香',
  cat: '小猫咪',
  cup: '小水杯',
}

export function HomePage({ tutorials, onOpen, onImport }: HomePageProps) {
  const [records, setRecords] = useState(getAllTutorialProgress)
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const libraryRef = useRef<HTMLElement>(null)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [demoId, setDemoId] = useState('yacht')
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const isFiltering = terms.length > 0 || filter !== ''
  const completed = tutorials?.filter(tutorial => records[tutorial.id]?.completed).length ?? 0
  const demos = Object.entries(featuredLabels).flatMap(([id, label]) =>
    tutorials?.filter(tutorial => tutorial.id === id && tutorial.actions.length > 0)
      .map(tutorial => ({ tutorial, label })) ?? [],
  )
  const demo = (demos.find(({ tutorial }) => tutorial.id === demoId) ?? demos[0])?.tutorial
  const visible = tutorials?.filter(tutorial => {
    const category = tutorial.category ?? ''
    const searchable = [
      tutorial.title, tutorial.subtitle, category, tutorial.difficulty, modelLabels[tutorial.id],
      featuredLabels[tutorial.id], categoryLabels[category], difficultyLabels[tutorial.difficulty],
      searchAliases[category], searchAliases[tutorial.difficulty], searchAliases[tutorial.id],
    ].join(' ').toLowerCase()
    const matchesFilter = filter === '还没学' ? !records[tutorial.id] : !filter || filter === category
    return matchesFilter && terms.every(term => searchable.includes(term))
  })

  function scrollToLibrary() {
    libraryRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    })
  }

  function search(value: string) {
    setQuery(value)
    if (!query.trim() && value.trim()) scrollToLibrary()
  }

  function replayTutorial(tutorial: Tutorial) {
    resetTutorialProgress(tutorial.id)
    setRecords(getAllTutorialProgress())
    onOpen(tutorial)
  }

  function clearRecords() {
    if (!window.confirm('要清空这台设备上的所有折纸记录吗？')) return
    clearAllProgress()
    setRecords(getAllTutorialProgress())
  }

  return (
    <main className="screen-only min-h-screen bg-[#FCFCFA] text-[#181E25] [&_:focus-visible]:outline-[#181E25]">
      <header className="border-b border-[#E4E6E8]">
        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 px-5 py-2 sm:px-8 sm:py-3">
          <a href="#library" className={`${textAction} col-start-1 row-start-2 inline-flex items-center justify-self-start md:row-start-1`}
            onClick={event => { event.preventDefault(); scrollToLibrary() }}>作品库</a>
          <div className="home-editorial col-span-3 row-start-1 py-1 text-center text-2xl font-bold tracking-[0.08em] md:col-span-1 md:col-start-2 lg:text-3xl">
            纸间 · PAPERFOLD
          </div>
          <div className="col-span-2 col-start-2 row-start-2 flex flex-wrap items-center justify-end md:col-span-1 md:col-start-3 md:row-start-1">
            <button className={textAction} aria-haspopup="dialog" disabled={!tutorials}
              onClick={() => setGalleryOpen(true)}>作品架 ({completed}/{tutorials?.length ?? 0})</button>
            <button className={textAction} onClick={onImport}>上传</button>
            {Object.keys(records).length > 0 && <button className={textAction} onClick={clearRecords}>清空</button>}
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-8">
        <div className="flex min-w-0 flex-col justify-center lg:border-r lg:border-[#E4E6E8] lg:pr-8">
          <h1 className="home-editorial text-4xl font-bold leading-[1.2] tracking-tight sm:text-5xl">
            把一张方纸，<br />折成小世界。
          </h1>
          <div className="mt-5 flex max-w-md items-center gap-3 border-b-[1.5px] border-[#181E25] py-2.5 focus-within:border-[#E89D84]">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="shrink-0">
              <circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" strokeLinecap="round" />
            </svg>
            <input type="search" aria-label="搜折纸作品" value={query} onChange={event => search(event.target.value)}
              placeholder="搜作品，如：帆船、郁金香、小狐狸…" className="min-w-0 flex-1 bg-transparent text-sm !outline-none sm:text-base" />
          </div>
          {demos.length > 0 && <div role="group" aria-label="切换三维预览" className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[#565F68] sm:text-sm lg:text-xs xl:text-sm">
            <span>试试看：</span>
            {demos.map(({ tutorial, label }) => (
              <button key={tutorial.id} aria-pressed={demo?.id === tutorial.id} onClick={() => setDemoId(tutorial.id)}
                className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap hover:underline aria-pressed:font-bold aria-pressed:text-[#181E25]">
                {demo?.id === tutorial.id && <span aria-hidden="true" className="size-1.5 rounded-full bg-[#E89D84]" />}
                {label}
              </button>
            ))}
          </div>}
        </div>

        {demo && <div className="min-w-0">
          <div className="overflow-hidden rounded-sm bg-[#F2F7FA]">
            <Suspense fallback={<div className="aspect-[16/10] p-8"><TutorialThumb tutorial={demo} cardstock className="h-full w-full" /></div>}>
              <OrigamiCanvas key={demo.id} tutorial={demo} stepIndex={demo.actions.length - 1}
                progress={1} isCompleted={true} displayMode="preview" autoRotate={true} className="aspect-[16/10] w-full" />
            </Suspense>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{demo.title} <span className="font-normal text-[#565F68]">· {demo.actions.length} 步</span></h2>
            <button className="min-h-11 rounded-sm bg-[#181E25] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#313943]"
              onClick={() => onOpen(demo)}>开始折纸 →</button>
          </div>
        </div>}
      </section>

      <section id="library" ref={libraryRef} aria-labelledby="library-heading" className="scroll-mt-2 border-t border-[#E4E6E8]">
        <div className="mx-auto max-w-7xl px-5 pb-16 pt-3 sm:px-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6">
            <h2 id="library-heading" className="text-xl font-bold">作品库</h2>
            <nav aria-label="作品分类" className="flex max-w-full gap-x-4 overflow-x-auto sm:gap-x-6">
              {Object.entries(filters).map(([value, label]) => (
                <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}
                  className="min-h-11 shrink-0 text-sm text-[#565F68] underline-offset-4 hover:underline aria-pressed:font-bold aria-pressed:text-[#181E25] aria-pressed:underline">{label}</button>
              ))}
            </nav>
          </div>
          {!tutorials && <p role="status">正在找折纸作品…</p>}
          {visible?.length === 0 && <div className="py-5">
            <p role="status" className="text-[#565F68]">没找到这样的作品，换个词试试吧。</p>
            {isFiltering && <button className={textAction} onClick={() => { setQuery(''); setFilter('') }}>看看全部作品</button>}
          </div>}
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {visible?.map(tutorial => (
              <button key={tutorial.id} onClick={() => onOpen(tutorial)} className="group min-w-0 text-left">
                <div className="border border-[#ECEEEF] bg-[#F8FAFB] p-5 group-hover:bg-white">
                  <TutorialThumb tutorial={tutorial} cardstock className="h-36 w-full sm:h-40" />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{tutorial.title} <span className="font-normal text-[#565F68]">· {tutorial.actions.length} 步</span></h3>
                  {records[tutorial.id]?.completed && <span role="img" aria-label="已学会"><CheckIcon width={14} height={14} /></span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>
      <footer className="mx-auto max-w-7xl px-5 pb-5 text-xs text-[#565F68] sm:px-8">
        折纸模型来自 <a className="underline" href="https://huggingface.co/datasets/mayaweiz/PurelandFold">PurelandFold</a>（Maya Moriya 等，<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>），经坐标转换。
      </footer>
      {tutorials && <LearnedGalleryModal open={galleryOpen} onClose={() => setGalleryOpen(false)}
        tutorials={tutorials} progressMap={records} onOpenTutorial={replayTutorial} />}
    </main>
  )
}
