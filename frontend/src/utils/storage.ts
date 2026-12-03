const prefix = 'paperfold:v1:progress:'

export interface TutorialProgress {
  tutorialId: string
  currentStep: number
  completed: boolean
  completedAt: string | null
  startedAt: string
  elapsedSeconds: number
  helpCount: number
  replayCount: number
  updatedAt: string
}

function readProgress(raw: string | null, tutorialId: string): TutorialProgress | null {
  if (raw === null) return null
  try {
    const progress: Partial<TutorialProgress> | null = JSON.parse(raw)
    if (!progress || progress.tutorialId !== tutorialId ||
        typeof progress.completed !== 'boolean' ||
        (progress.completedAt !== null && typeof progress.completedAt !== 'string') ||
        typeof progress.startedAt !== 'string' || typeof progress.updatedAt !== 'string' ||
        ![progress.currentStep, progress.helpCount, progress.replayCount].every(
          value => typeof value === 'number' && Number.isInteger(value) && value >= 0,
        ) ||
        typeof progress.elapsedSeconds !== 'number' ||
        !Number.isFinite(progress.elapsedSeconds) || progress.elapsedSeconds < 0) return null
    return progress as TutorialProgress
  } catch {
    return null
  }
}

export function getTutorialProgress(tutorialId: string): TutorialProgress | null {
  try {
    return readProgress(localStorage.getItem(prefix + tutorialId), tutorialId)
  } catch {
    return null
  }
}

export function saveTutorialProgress(progress: TutorialProgress): void {
  const { tutorialId, currentStep, completed, completedAt, startedAt,
    elapsedSeconds, helpCount, replayCount, updatedAt } = progress
  try {
    localStorage.setItem(prefix + tutorialId, JSON.stringify({
      tutorialId, currentStep, completed, completedAt, startedAt,
      elapsedSeconds, helpCount, replayCount, updatedAt,
    }))
  } catch {
    // Storage can be blocked or full.
  }
}

function progressIds(): string[] {
  const ids: string[] = []
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(prefix)) ids.push(key.slice(prefix.length))
    }
  } catch {
    // Storage may be disabled.
  }
  return ids
}

export function getAllTutorialProgress(): Record<string, TutorialProgress> {
  const entries: [string, TutorialProgress][] = []
  for (const id of progressIds()) {
    const progress = getTutorialProgress(id)
    if (progress) entries.push([id, progress])
  }
  return Object.fromEntries(entries)
}

export function resetTutorialProgress(tutorialId: string): void {
  try {
    localStorage.removeItem(prefix + tutorialId)
  } catch {
    // Storage may be disabled.
  }
}

export function clearAllProgress(): void {
  for (const id of progressIds()) resetTutorialProgress(id)
}
