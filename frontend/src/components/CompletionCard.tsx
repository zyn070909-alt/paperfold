import type { TutorialProgress } from '../utils/storage'
import { ArrowLeftIcon, CheckIcon, DownloadIcon, PrinterIcon, ReplayIcon } from './Icons'

interface CompletionCardProps {
  progress: TutorialProgress
  onRestart: () => void
  onPrint: () => void
  onExport: () => void
  onHome: () => void
}

export function CompletionCard({ progress, onRestart, onPrint, onExport, onHome }: CompletionCardProps) {
  return (
    <div className="completion-card space-y-6 text-center">
      <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-[#F6F6F2] text-[#181818]">
        <CheckIcon width={36} height={36} className="rounded-full bg-[#181818] p-2 text-white" />
      </div>
      <h2 className="text-3xl font-bold">太棒啦！你折好啦！</h2>
      <dl className="grid grid-cols-3 divide-x divide-[#E6E6E0] rounded-2xl bg-[#F6F6F2] py-4 text-sm tabular-nums">
        <div><dt className="text-[#6E6E68]">折了多久</dt><dd className="mt-1 font-semibold">{Math.ceil(progress.elapsedSeconds / 60)} 分钟</dd></div>
        <div><dt className="text-[#6E6E68]">请小帮手帮忙</dt><dd className="mt-1 font-semibold">{progress.helpCount} 次</dd></div>
        <div><dt className="text-[#6E6E68]">又看了几遍</dt><dd className="mt-1 font-semibold">{progress.replayCount} 次</dd></div>
      </dl>
      <div className="grid gap-2 sm:grid-cols-2">
        <button className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:brightness-95 disabled:opacity-40 [&>svg]:shrink-0 border-[#181818] bg-[#181818] text-white sm:col-span-2" onClick={onRestart}><ReplayIcon />再折一次</button>
        <button className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:brightness-95 disabled:opacity-40 [&>svg]:shrink-0 border-[#E6E6E0] bg-white text-[#181818]" onClick={onPrint}><PrinterIcon />打印 A4 说明书</button>
        <button className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:brightness-95 disabled:opacity-40 [&>svg]:shrink-0 border-[#E6E6E0] bg-white text-[#181818]" onClick={onExport}><DownloadIcon />保存模型文件</button>
        <button className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:brightness-95 disabled:opacity-40 [&>svg]:shrink-0 border-[#E6E6E0] bg-white text-[#181818] sm:col-span-2" onClick={onHome}><ArrowLeftIcon />再去选一个</button>
      </div>
      <p className="text-xs text-[#6E6E68]">学习记录只留在当前设备里，不会上传哦。</p>
    </div>
  )
}
