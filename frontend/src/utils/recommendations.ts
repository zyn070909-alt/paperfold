import type { Tutorial } from '../geometry/types'
import type { TutorialProgress } from './storage'

export type RecommendationItem = { tutorial: Tutorial; reason: string }

const difficultyRank = { 入门: 0, 进阶: 1, 挑战: 2 }
const categoryReasons: Record<string, string> = {
  动物: '你刚折过小动物，这只也很可爱哦！',
  飞行器: '你喜欢会飞的作品，再来试试这一个！',
  自然: '再折一件大自然里的作品吧！',
  器物: '再来试试这个好玩的小物件吧！',
}

export function getRecommendations(
  tutorials: Tutorial[],
  progressMap: Record<string, TutorialProgress>,
  limit = 3,
): RecommendationItem[] {
  if (limit <= 0 || !tutorials.length) return []

  const updatedAt = (tutorial: Tutorial) => Date.parse(progressMap[tutorial.id]?.updatedAt ?? '') || 0
  const recent = tutorials.filter(tutorial => progressMap[tutorial.id])
    .sort((a, b) => updatedAt(b) - updatedAt(a))[0]
  const unfinished = tutorials.filter(tutorial => !progressMap[tutorial.id]?.completed)

  if (!unfinished.length) {
    return [...tutorials].sort((a, b) => updatedAt(a) - updatedAt(b)).slice(0, limit)
      .map(tutorial => ({ tutorial, reason: '好久没折它啦，再折一个送给朋友吧！' }))
  }

  if (!recent) {
    return unfinished.sort((a, b) => difficultyRank[a.difficulty] - difficultyRank[b.difficulty])
      .slice(0, limit).map(tutorial => ({
        tutorial,
        reason: tutorial.difficulty === '入门'
          ? '第一次来？从这个轻松好玩的作品开始吧！'
          : '想试试更多折法？来看看这件作品吧！',
      }))
  }

  const alternatives = unfinished.filter(tutorial => tutorial.id !== recent.id)
  return (alternatives.length ? alternatives : unfinished).map(tutorial => {
    const sameCategory = Boolean(tutorial.category && tutorial.category === recent.category)
    const natureAndAnimals = [tutorial.category, recent.category].includes('自然') &&
      [tutorial.category, recent.category].includes('动物')
    const difference = difficultyRank[tutorial.difficulty] - difficultyRank[recent.difficulty]
    const reason = sameCategory
      ? categoryReasons[tutorial.category ?? ''] ?? '它和你刚折的作品是同一类，试试吧！'
      : natureAndAnimals ? '再来折一个大自然里的小伙伴吧！'
      : difference === 0 ? '和你刚才折的难易差不多，很容易上手！'
      : difference === 1 ? '来挑战难一点点的作品吧！'
      : '换个新花样，看看能折出什么吧！'

    return {
      tutorial,
      reason: tutorial.id === recent.id ? '这件作品还差一点点，接着折吧！' : reason,
      score: (sameCategory ? 4 : natureAndAnimals ? 3 : 0) +
        (difference === 0 ? 2 : difference === 1 ? 1 : 0),
    }
  }).sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ tutorial, reason }) => ({ tutorial, reason }))
}
