import { useCallback, useEffect, useRef, useState } from 'react'

const commands = {
  next: /下一步|折好了|下一个|继续/,
  prev: /上一步|回去|退一步/,
  replay: /重播|再看一遍|再放一遍|重新播放/,
  slow: /慢一点|慢放|放慢|太快了/,
  confused: /没看懂|看不懂|不明白|帮帮我/,
}

export type SpeechCommand = keyof typeof commands

interface RecognitionResult {
  isFinal: boolean
  0: { transcript: string }
}

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const errors: Record<string, string> = {
  'not-allowed': '麦克风权限未开启。你可以在浏览器设置里允许访问，也可以用按钮控步。',
  'service-not-allowed': '浏览器未开启语音识别服务，你可以用按钮控步。',
  'audio-capture': '没有找到可用的麦克风，你可以检查设备连接或用按钮控步。',
  network: '语音识别服务连接失败，请稍后再试。',
  'no-speech': '刚才没有听清，请再试一次。',
  'language-not-supported': '当前浏览器暂不支持中文语音识别，你可以用按钮控步。',
}

export function useSpeech(onCommand?: (command: SpeechCommand) => void) {
  const browser: SpeechWindow | undefined = typeof window === 'undefined' ? undefined : window
  const RecognitionClass = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition
  const synthesis = browser?.speechSynthesis
  const ttsSupported = Boolean(synthesis && typeof SpeechSynthesisUtterance !== 'undefined')
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [lastTranscript, setLastTranscript] = useState('')
  const [speechError, setSpeechError] = useState<string | null>(null)
  const recognitionRef = useRef<Recognition | null>(null)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const commandRef = useRef(onCommand)

  useEffect(() => {
    commandRef.current = onCommand
  }, [onCommand])

  const cancelSpeech = useCallback(() => {
    const utterance = utteranceRef.current
    if (!utterance) return
    utteranceRef.current = null
    utterance.onend = null
    utterance.onerror = null
    synthesis?.cancel()
  }, [synthesis])

  const stopSpeaking = useCallback(() => {
    cancelSpeech()
    setIsSpeaking(false)
  }, [cancelSpeech])

  const speak = useCallback((text: string, rate = 1) => {
    stopSpeaking()
    if (!ttsSupported || !synthesis || !text.trim()) return
    setSpeechError(null)
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'zh-CN'
    utterance.rate = Number.isFinite(rate) ? Math.min(10, Math.max(0.1, rate)) : 1
    const voices = synthesis.getVoices()
    const voice = voices.find(item => item.lang.toLowerCase() === 'zh-cn') ??
      voices.find(item => /^zh(?:-|$)/i.test(item.lang))
    if (voice) utterance.voice = voice
    const finish = () => {
      if (utteranceRef.current !== utterance) return
      utteranceRef.current = null
      setIsSpeaking(false)
    }
    utterance.onend = finish
    utterance.onerror = () => {
      if (utteranceRef.current !== utterance) return
      finish()
      setSpeechError('暂时无法朗读，你可以查看屏幕上的步骤说明。')
    }
    utteranceRef.current = utterance
    setIsSpeaking(true)
    try {
      synthesis.speak(utterance)
    } catch {
      finish()
      setSpeechError('暂时无法朗读，你可以查看屏幕上的步骤说明。')
    }
  }, [stopSpeaking, synthesis, ttsSupported])

  const abortRecognition = useCallback(() => {
    const recognition = recognitionRef.current
    if (!recognition) return
    recognitionRef.current = null
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    try {
      recognition.abort()
    } catch {
      // The browser may have already ended the session.
    }
  }, [])

  const stopListening = useCallback(() => {
    abortRecognition()
    setIsListening(false)
  }, [abortRecognition])

  const startListening = useCallback(() => {
    if (recognitionRef.current) return
    if (!RecognitionClass) {
      setSpeechError('当前浏览器暂不支持语音控步，你可以用按钮继续。')
      return
    }
    setSpeechError(null)
    try {
      const recognition = new RecognitionClass()
      recognition.lang = 'zh-CN'
      recognition.continuous = true
      recognition.interimResults = false
      recognition.onresult = ({ resultIndex, results }) => {
        for (let index = resultIndex; index < results.length; index++) {
          if (recognitionRef.current !== recognition || utteranceRef.current) return
          const result = results[index]
          if (!result.isFinal) continue
          const transcript = result[0].transcript.trim()
          setLastTranscript(transcript)
          const text = transcript.replace(/[\s\p{P}]/gu, '')
          const match = (Object.keys(commands) as SpeechCommand[])
            .map(command => ({ command, position: text.search(commands[command]) }))
            .filter(candidate => candidate.position >= 0)
            .sort((first, second) => first.position - second.position)[0]
          if (match) commandRef.current?.(match.command)
        }
      }
      recognition.onerror = ({ error }) => {
        stopListening()
        if (error !== 'aborted') {
          setSpeechError(errors[error] ?? '暂时无法使用语音控步，请稍后再试。')
        }
      }
      recognition.onend = () => {
        recognitionRef.current = null
        setIsListening(false)
      }
      recognitionRef.current = recognition
      recognition.start()
      setIsListening(true)
    } catch {
      stopListening()
      setSpeechError('无法启动麦克风，请检查浏览器权限后再试。')
    }
  }, [RecognitionClass, stopListening])

  const toggleListening = useCallback(() => {
    if (recognitionRef.current) stopListening()
    else startListening()
  }, [startListening, stopListening])

  useEffect(() => () => {
    abortRecognition()
    cancelSpeech()
  }, [abortRecognition, cancelSpeech])

  return {
    speak, stopSpeaking, isSpeaking, ttsSupported,
    isListening, asrSupported: Boolean(RecognitionClass), lastTranscript, speechError,
    toggleListening, startListening, stopListening,
  }
}
