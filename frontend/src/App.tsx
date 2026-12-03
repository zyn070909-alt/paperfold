import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { HomePage } from './pages/HomePage'
import { ImportPage } from './pages/ImportPage'
import { getTutorialProgress } from './utils/storage'
import type { PreparePageProps } from './pages/PreparePage'
import { fetchTutorials, type Tutorial } from './utils/api'

const PreparePage = lazy(async () => {
  const { PreparePage } = await import('./pages/PreparePage')
  return { default: PreparePage }
})

const WorkbenchPage = lazy(async () => {
  const { WorkbenchPage } = await import('./pages/WorkbenchPage')
  return { default: WorkbenchPage }
})

const loading = <p role="status" className="screen-only p-6">正在把小纸张铺到桌面上…</p>

function prepareHash(id: string) {
  return `#/prepare/${encodeURIComponent(id)}`
}

function tutorialHash(id: string, stepIndex: number) {
  return `#/tutorial/${encodeURIComponent(id)}?step=${stepIndex}`
}

export default function App() {
  const [tutorials, setTutorials] = useState<Tutorial[] | null>(null)
  const [imported, setImported] = useState<Tutorial[]>([])
  const [paperColorMode, setPaperColorMode] = useState<PreparePageProps['paperColorMode']>('bicolor')
  const currentHash = useRef(window.location.hash || '#/')
  const [route, setRoute] = useState(() => ({ hash: currentHash.current, revision: 0 }))
  const { hash, revision } = route

  useEffect(() => {
    let active = true
    void fetchTutorials().then(result => {
      if (active) setTutorials(result.tutorials)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!window.location.hash) window.history.replaceState(null, '', '#/')
    const syncHash = () => {
      const nextHash = window.location.hash || '#/'
      if (nextHash === currentHash.current) return
      currentHash.current = nextHash
      setRoute(previous => ({ hash: nextHash, revision: previous.revision + 1 }))
    }
    syncHash()
    window.addEventListener('hashchange', syncHash)
    window.addEventListener('popstate', syncHash)
    return () => {
      window.removeEventListener('hashchange', syncHash)
      window.removeEventListener('popstate', syncHash)
    }
  }, [])

  function navigate(nextHash: string, fromPrepare?: string) {
    if (nextHash !== window.location.hash) {
      window.history.pushState(fromPrepare ? { fromPrepare } : null, '', nextHash)
      currentHash.current = nextHash
      setRoute(previous => ({ hash: nextHash, revision: previous.revision + 1 }))
      window.scrollTo(0, 0)
    }
  }

  const goHome = () => navigate('#/')
  const [path, query] = hash.split('?')
  if (path === '#/import') return <ImportPage onHome={goHome} onPlay={tutorial => {
    setImported(models => [...models, tutorial])
    navigate(tutorialHash(tutorial.id, 0))
  }} />

  const isPrepare = path.startsWith('#/prepare/')
  if (isPrepare || path.startsWith('#/tutorial/')) {
    const localModel = imported.find(model => path === `#/tutorial/${encodeURIComponent(model.id)}`)
    if (!tutorials && !localModel) return loading
    const tutorial = localModel ?? tutorials?.find(item => path === (isPrepare
      ? prepareHash(item.id)
      : `#/tutorial/${encodeURIComponent(item.id)}`))
    if (tutorial) {
      const preparePath = prepareHash(tutorial.id)
      const lastStep = Math.max(0, tutorial.actions.length - 1)
      if (isPrepare) {
        return (
          <Suspense fallback={loading}>
            <PreparePage key={tutorial.id} tutorial={tutorial} paperColorMode={paperColorMode}
              onPaperColorModeChange={setPaperColorMode} onHome={goHome}
              onStartFold={() => {
                const savedStep = getTutorialProgress(tutorial.id)?.currentStep ?? 0
                navigate(tutorialHash(tutorial.id, Math.min(savedStep, lastStep)), preparePath)
              }} />
          </Suspense>
        )
      }

      const stepParam = new URLSearchParams(query).get('step')
      const requestedStep = stepParam !== null && /^\d+$/.test(stepParam)
        ? Number(stepParam)
        : getTutorialProgress(tutorial.id)?.currentStep ?? 0
      const workbenchProps = {
        tutorial,
        onHome: goHome,
        onBackToPrepare: () => {
          if (localModel) navigate('#/import')
          else if (window.history.state?.fromPrepare === preparePath) window.history.back()
          else navigate(preparePath)
        },
        initialStep: Math.min(requestedStep, lastStep),
        onStepChange: (stepIndex: number) => {
          if (window.location.hash.split('?')[0] === path) {
            const nextHash = tutorialHash(tutorial.id, stepIndex)
            window.history.replaceState(window.history.state, '', nextHash)
            currentHash.current = nextHash
          }
        },
        paperColorMode,
      }
      return (
        <Suspense fallback={loading}>
          <WorkbenchPage key={revision} {...workbenchProps} />
        </Suspense>
      )
    }
  }

  return <HomePage tutorials={tutorials} onImport={() => navigate('#/import')}
    onOpen={tutorial => navigate(prepareHash(tutorial.id))} />
}
