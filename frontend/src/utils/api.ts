import bundledTutorials from '../../../shared/tutorials.json'

import type { FoldAction, Tutorial, TutorialCollection } from '../geometry/types'
export type { FoldAction, FoldFrame, FoldFrameFace, FoldHinge, LayerScope, Tutorial, TutorialCollection } from '../geometry/types'

export interface GuidanceRequest {
  tutorialId: string
  /** One-based step number in the tutorial. */
  step: number
  feedbackType: 'confused' | 'wrong_fold' | 'troubleshoot_crease' | 'troubleshoot_direction'
  replayCount?: number
}

export interface GuidanceResponse {
  mode: 'rule_demo'
  tutorialId: string
  step: number
  title: string
  message: string
  tips: string[]
  suggestedSpeed: 'slow' | 'normal'
  suggestPreviousStep: boolean
}

export interface DiagramImportResponse {
  accepted: boolean
  mode: 'demo_unconfigured'
  filename: string
  contentType: string
  sizeBytes: number
  width: number | null
  height: number | null
  message: string
  notice: string
  nextSteps: string[]
}

export class DiagramUploadError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message)
    this.name = 'DiagramUploadError'
  }
}

const localTutorials = bundledTutorials.tutorials as unknown as Tutorial[]
const feedbackCopy: Record<GuidanceRequest['feedbackType'], Pick<GuidanceResponse, 'title' | 'message'>> = {
  confused: { title: '慢慢看这一折', message: '别着急，我们把这一步停在半折的样子，跟着 1、2、3 慢慢看：' },
  troubleshoot_crease: { title: '一起找折痕', message: '找不到折痕没关系，先看看画布上的虚线。' },
  troubleshoot_direction: { title: '看看往哪边折', message: '把这一步轻轻展开，反过来折就好啦！' },
  wrong_fold: { title: '我们一起检查', message: '没关系，折纸可以慢慢试。先把手里的纸和这一步开始时的样子比一比。' },
}

export async function fetchTutorials(): Promise<{ tutorials: Tutorial[]; source: 'api' | 'local' }> {
  try {
    const response = await fetch('/api/tutorials')
    if (response.ok) {
      const data: TutorialCollection | null = await response.json()
      if (Array.isArray(data?.tutorials) && data.tutorials.length > 0) {
        return { tutorials: data.tutorials, source: 'api' }
      }
    }
  } catch {
    // Built-in tutorials are bundled for offline use.
  }
  return { tutorials: localTutorials, source: 'local' }
}

export async function fetchGuidance(
  payload: GuidanceRequest,
  currentAction?: FoldAction,
): Promise<GuidanceResponse> {
  try {
    const response = await fetch('/api/guidance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (response.ok) {
      const data: GuidanceResponse | null = await response.json()
      if (data?.mode === 'rule_demo' && data.tutorialId === payload.tutorialId &&
          data.step === payload.step) return data
    }
  } catch {
    // The same rule-based guidance can run offline.
  }

  const { tutorialId, step, feedbackType } = payload
  const tutorial = localTutorials.find(item => item.id === tutorialId)
  const action = currentAction?.step === step ? currentAction : tutorial?.actions[step - 1]
  const { title, message } = feedbackCopy[feedbackType]
  let tips: string[]
  switch (feedbackType) {
    case 'confused': {
      const moves = action?.hint.split(/[，。；、！？]+/).map(part => part.trim()).filter(Boolean) ?? []
      tips = ['先看看纸上哪一块动了。', ...moves, '跟着画布比一比，看看纸边和纸角的位置。'].map((move, index) => `${index + 1}. ${move}`)
      break
    }
    case 'troubleshoot_crease':
      tips = ['用手指按住虚线两端，记住折线在哪儿。', '先轻轻对齐纸边或纸角，确定位置后再压出折痕。']
      break
    case 'troubleshoot_direction': {
      const fold = action?.foldType === 'valley' ? '谷折' : '山折'
      tips = [
        tutorial ? `先认颜色：正面是${tutorial.paper.frontName}，背面是${tutorial.paper.backName}。` : '先认一认纸的正面和背面。',
        `${action ? `这一步是${fold}。` : ''}谷折往自己怀里折，山折往背面折过去。`,
      ]
      break
    }
    case 'wrong_fold':
      tips = ['折痕找不到？试试「找不到折痕」。', '不知道往哪边折？试试「折反方向了」。']
      break
  }
  return {
    mode: 'rule_demo',
    tutorialId,
    step,
    title,
    message,
    tips,
    suggestedSpeed: 'slow',
    suggestPreviousStep: Boolean(action && step > 1 && feedbackType === 'wrong_fold'),
  }
}

export async function uploadDiagram(file: File): Promise<DiagramImportResponse> {
  const body = new FormData()
  body.append('file', file)
  let response: Response
  const connectionMessage = '暂时无法连接图解校验服务，请确认后端已启动后再试。'
  try {
    response = await fetch('/api/import/diagram', { method: 'POST', body })
  } catch {
    throw new DiagramUploadError(connectionMessage)
  }

  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail: unknown = data?.detail
    const message = typeof detail === 'string' && detail.trim() ? detail : null
    const fallback = response.status === 413 ? '图片大小不能超过 10 MB。' : '图解校验失败，请检查图片后再试。'
    throw new DiagramUploadError(response.status >= 500 ? connectionMessage : message ?? fallback, response.status)
  }
  if (data?.mode !== 'demo_unconfigured' || typeof data.accepted !== 'boolean') {
    throw new DiagramUploadError('图解校验服务返回了无法识别的结果，请稍后再试。', response.status)
  }
  return data
}
