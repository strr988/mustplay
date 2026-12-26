import { useEffect, useRef, useState } from 'react'

export function useActionFeedback<T>() {
  const [feedback, setFeedback] = useState<T | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function showFeedback(value: T | null) {
    clearTimeout(timer.current)
    setFeedback(value)
    if (value !== null) timer.current = setTimeout(() => setFeedback(null), 1100)
  }

  return [feedback, showFeedback] as const
}
