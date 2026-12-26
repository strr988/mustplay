import { useCallback, useEffect, useState } from 'react'
import { Icon } from './icons'

const visibilityListeners = new WeakMap<Element, (visible: boolean) => void>()
const observer = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) visibilityListeners.get(target)?.(isIntersecting)
})

type ArtworkProps = {
  url: string | null
  eager?: boolean
  onLoad?: (image: HTMLImageElement) => void
}

export function Artwork(props: ArtworkProps) {
  if (props.eager) return <PlaybackArtwork url={props.url} onLoad={props.onLoad} />
  return <ArtworkImage key={props.url} url={props.url} />
}

function PlaybackArtwork({ url, onLoad }: Pick<ArtworkProps, 'url' | 'onLoad'>) {
  const [covers, setCovers] = useState<{ previous: string | null; current: string | null; revision: number }>(
    { previous: null, current: null, revision: 0 },
  )
  useEffect(() => {
    let active = true
    function commit(current: string | null) {
      if (!active) return
      setCovers(covers => covers.current === current ? covers : {
        previous: covers.current, current, revision: covers.revision + 1,
      })
    }
    if (url) {
      const image = new Image()
      image.src = url
      void image.decode().then(() => commit(url), () => commit(null))
    } else {
      commit(null)
    }
    return () => { active = false }
  }, [url])

  return <span className="artwork playback-artwork" aria-hidden="true">
    <Icon name="music" />
    {covers.previous && <img src={covers.previous} alt="" draggable={false} />}
    {covers.revision > 0 && <span className="cover-layer" key={covers.revision}
      onAnimationEnd={() => setCovers(current => current.revision === covers.revision && current.previous
        ? { ...current, previous: null } : current)}>
      {covers.current ? <img src={covers.current} alt="" draggable={false}
        onLoad={event => { if (covers.current === url) onLoad?.(event.currentTarget) }} /> : <Icon name="music" />}
    </span>}
  </span>
}

function ArtworkImage({ url }: Pick<ArtworkProps, 'url'>) {
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(false)
  const observe = useCallback((element: HTMLSpanElement | null) => {
    if (!element) return
    visibilityListeners.set(element, setVisible)
    observer.observe(element)
    return () => {
      observer.unobserve(element)
      visibilityListeners.delete(element)
    }
  }, [])

  return (
    <span className="artwork" aria-hidden="true" ref={url && !failed ? observe : undefined}>
      <Icon name="music" />
      {url && !failed && visible && (
        <img src={url} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} />
      )}
    </span>
  )
}
