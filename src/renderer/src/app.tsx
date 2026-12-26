import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { defaultWavePulse } from '../../shared/contracts'
import type { ImportIssue, MusicFolder, LibraryTrack, TrackPreference, WaveMode } from '../../shared/contracts'
import { Icon } from './icons'
import { useDesktopPlayback } from './desktop-playback'
import { useCursorSettings } from './cursor'
import { DiscoLayer, paintDisco, useDiscoMode } from './disco'
import { FullPlayer } from './full-player'
import { Library } from './library'
import { LyricsDrawer, useTrackLyrics } from './lyrics-panel'
import { useMediaControls } from './media-controls'
import { Player } from './player'
import { PlayerSettings, type SettingsSection } from './player-settings'
import { usePlayback } from './playback'
import { Playlists } from './playlists'
import { QueuePanel } from './queue-panel'
import { Search } from './search'
import { ImportPanel } from './import-panel'
import { Wave } from './wave'
import { WindowTitle } from './window-title'

const sections = [
  { id: 'library', label: 'Библиотека', icon: 'library' },
  { id: 'search', label: 'Поиск', icon: 'search' },
  { id: 'wave', label: 'Моя волна', icon: 'wave' },
  { id: 'playlists', label: 'Плейлисты', icon: 'playlists' },
  { id: 'import', label: 'Импорт', icon: 'import' },
  { id: 'settings', label: 'Настройки', icon: 'settings' },
] as const
type Section = typeof sections[number]['id']

export function App() {
  const [tracks, setTracks] = useState<LibraryTrack[]>([])
  const [libraryLoading, setLibraryLoading] = useState(true)
  const [libraryLoadFailed, setLibraryLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [scan, setScan] = useState<'import' | 'rescan' | 'remove' | null>(null)
  const scanning = useRef(false)
  const [importNotice, setImportNotice] = useState<{ text: string; processed?: number }>()
  const [issues, setIssues] = useState<ImportIssue[]>([])
  const [notice, setNotice] = useState('')
  const [section, setSection] = useState<Section>('library')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('appearance')
  const [folders, setFolders] = useState<MusicFolder[]>([])
  const [folderListError, setFolderListError] = useState(false)
  const [side, setSide] = useState<'queue' | 'lyrics' | null>(null)
  const queueOpen = side === 'queue'
  const lyricsOpen = side === 'lyrics'
  const [startWithLyrics, setStartWithLyrics] = useState(false)
  const returnFromFullscreen = useRef<HTMLElement | null>(null)
  const lyricsButton = useRef<HTMLButtonElement>(null)
  const fullPlayerButton = useRef<HTMLButtonElement>(null)
  const fullDialog = useRef<HTMLDialogElement>(null)
  const nativeFullscreen = useRef(false)
  const [fullPlayerOpen, setFullPlayerOpen] = useState(false)
  const openingFullPlayer = useRef(false)
  const ownsFullscreen = useRef(false)
  const [playlistRequest, setPlaylistRequest] = useState<{ trackId: string; sequence: number }>()
  const [playlistOpen, setPlaylistOpen] = useState<{ id: string; play: boolean; sequence: number }>()
  const libraryLink = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const trackRead = useRef(0)
  const playback = usePlayback(tracks, trackId => {
    trackRead.current++
    setTracks(previous => previous.map(track => track.id === trackId ? { ...track, available: false } : track))
  })
  useMediaControls(playback)
  const anyAvailable = useMemo(() => tracks.some(track => track.available), [tracks])
  const canPlay = anyAvailable || !!playback.track && playback.playing
  const miniVisible = useDesktopPlayback(playback, canPlay)
  const cursor = useCursorSettings()
  const discoLayer = useRef<HTMLDivElement>(null)
  const fullDiscoLayer = useRef<HTMLDivElement>(null)
  const disco = useDiscoMode(playback.audioEffects, playback.playing && !playback.loading &&
    !playback.volume?.muted && !!playback.volume?.level, strength => {
    if (miniVisible) void window.mustplay.publishDiscoBeat(strength).catch(() => {})
    paintDisco(discoLayer.current, !miniVisible && !fullPlayerOpen ? strength : 0)
    paintDisco(fullDiscoLayer.current, !miniVisible && fullPlayerOpen ? strength : 0)
  })

  const lyrics = useTrackLyrics(playback.track, lyricsOpen || fullPlayerOpen)
  const [compactQueue, setCompactQueue] = useState(() => window.matchMedia('(width < 1080px)').matches)
  const queueButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const lyricsCloseButton = useRef<HTMLButtonElement>(null)
  const [waveMode, setWaveMode] = useState<WaveMode | null>(null)
  const [wavePulse, setWavePulse] = useState<number | null>(null)
  const pulseWrite = useRef(0)
  const [savingWaveMode, setSavingWaveMode] = useState(false)
  const [preferences, setPreferences] = useState<TrackPreference[]>([])
  const [pendingLike, setPendingLike] = useState(false)
  const [preferencesReady, setPreferencesReady] = useState(false)
  const likedTrackIds = useMemo(() => new Set(preferences.filter(item => item.liked).map(item => item.trackId)), [preferences])

  useEffect(() => {
    const query = window.matchMedia('(width < 1080px)')
    const update = () => setCompactQueue(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    if (queueOpen) closeButton.current?.focus()
    if (lyricsOpen) lyricsCloseButton.current?.focus()
  }, [queueOpen, lyricsOpen, compactQueue])

  useEffect(() => {
    if (!side || fullPlayerOpen) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector(':popover-open')) {
        event.preventDefault()
        const trigger = side === 'queue' ? queueButton : lyricsButton
        setSide(null)
        trigger.current?.focus()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [side, fullPlayerOpen])

  useEffect(() => {
    const onFullscreenChange = () => {
      if (ownsFullscreen.current && !document.fullscreenElement) void closeFullPlayer()
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  useEffect(() => window.mustplay.onShowFullPlayer(open => {
    nativeFullscreen.current = open
    if (open) openFullPlayer(true)
    else void closeFullPlayer()
  }), [])

  function openFullPlayer(fromMini = false, withLyrics = false) {
    const dialog = fullDialog.current
    if (!dialog || dialog.open || openingFullPlayer.current) return
    returnFromFullscreen.current = withLyrics && document.activeElement instanceof HTMLElement
      ? document.activeElement : fullPlayerButton.current
    function show() {
      openingFullPlayer.current = false
      if (!dialog?.isConnected) return
      dialog.showModal()
      setStartWithLyrics(withLyrics)
      setFullPlayerOpen(true)
    }
    if (fromMini || document.fullscreenElement || !document.fullscreenEnabled) {
      show()
      return
    }
    openingFullPlayer.current = true
    void document.documentElement.requestFullscreen().then(() => {
      ownsFullscreen.current = document.fullscreenElement === document.documentElement
      show()
    }, show)
  }

  async function closeFullPlayer() {
    if (!fullDialog.current?.open) return
    fullDialog.current.close()
    setFullPlayerOpen(false)
    const exitFullscreen = ownsFullscreen.current && document.fullscreenElement === document.documentElement
    ownsFullscreen.current = false
    if (exitFullscreen) await document.exitFullscreen().catch(() => {})
    if (nativeFullscreen.current) {
      nativeFullscreen.current = false
      await window.mustplay.exitMiniFullscreen().catch(() => {})
    }
    returnFromFullscreen.current?.focus()
  }

  function openMini() {
    setNotice('')
    void window.mustplay.openMiniPlayer().catch(() => setNotice('Не удалось открыть мини-плеер.'))
  }

  function closeQueue() {
    setSide(null)
    queueButton.current?.focus()
  }

  function openSection(next: Section) {
    if (next !== section && content.current) sectionScroll.current[section] = content.current.scrollTop
    setSection(next)
    if (side && compactQueue) setSide(null)
    if (next !== section && (next === 'library' || next === 'playlists')) void refreshTracks()
  }

  const sectionScroll = useRef<Partial<Record<Section, number>>>({})
  useLayoutEffect(() => {
    content.current?.scrollTo(0, sectionScroll.current[section] ?? 0)
  }, [section])

  /** Opens the playlist an import just created, optionally starting playback. */
  function openImportedPlaylist(playlistId: string, play: boolean) {
    setPlaylistOpen({ id: playlistId, play, sequence: Date.now() })
    openSection('playlists')
  }

  function closeLyrics() {
    setSide(null)
    lyricsButton.current?.focus()
  }

  function openSettings(target: SettingsSection) {
    setSettingsSection(target)
    sectionScroll.current.settings = 0
    if (section === 'settings') content.current?.scrollTo(0, 0)
    openSection('settings')
  }

  useEffect(() => {
    let active = true
    void window.mustplay.getWaveMode().then(mode => {
      if (active) setWaveMode(mode)
    }).catch(() => { if (active) setNotice('Не удалось загрузить режим «Моей волны».') })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    void window.mustplay.getWavePulse().then(value => {
      if (active) setWavePulse(value)
    }).catch(() => {
      if (active) {
        setWavePulse(defaultWavePulse)
        setNotice('Не удалось загрузить силу пульсации.')
      }
    })
    return () => { active = false }
  }, [])

  function changeWavePulse(value: number) {
    setWavePulse(value)
    setNotice('')
    const revision = ++pulseWrite.current
    void window.mustplay.setWavePulse(value).catch(() => {
      if (pulseWrite.current === revision) setNotice('Не удалось сохранить силу пульсации.')
    })
  }

  async function changeWaveMode(mode: WaveMode): Promise<void> {
    if (savingWaveMode) return
    setSavingWaveMode(true)
    setNotice('')
    try {
      await window.mustplay.setWaveMode(mode)
      setWaveMode(mode)
    } catch { setNotice('Не удалось сохранить режим «Моей волны».') }
    finally { setSavingWaveMode(false) }
  }

  useEffect(() => {
    let active = true
    void window.mustplay.getListeningData().then(data => {
      if (active) { setPreferences(data.preferences); setPreferencesReady(true) }
    }).catch(() => { if (active) setNotice('Не удалось загрузить предпочтения. Перезапустите приложение.') })
    return () => { active = false }
  }, [])

  async function toggleLike(trackId: string): Promise<void> {
    if (pendingLike) return
    setPendingLike(true)
    setNotice('')
    try {
      const value = await window.mustplay.setTrackPreference(trackId, !likedTrackIds.has(trackId))
      setPreferences(previous => [...previous.filter(item => item.trackId !== trackId), value])
    } catch { setNotice('Не удалось сохранить лайк.') }
    finally { setPendingLike(false) }
  }

  useEffect(() => {
    let active = true
    void window.mustplay.getTracks().then(result => {
      if (active) setTracks(result)
    }).catch(() => {
      if (active) setLibraryLoadFailed(true)
    }).finally(() => { if (active) setLibraryLoading(false) })
    return () => { active = false }
  }, [loadAttempt])

  function retryLibrary() {
    setLibraryLoading(true)
    setLibraryLoadFailed(false)
    setLoadAttempt(attempt => attempt + 1)
  }

  async function refreshTracks(): Promise<void> {
    const current = ++trackRead.current
    try {
      const result = await window.mustplay.getTracks()
      if (current === trackRead.current) {
        setTracks(result)
        setLibraryLoadFailed(false)
      }
    } catch {
      if (current === trackRead.current) setNotice('Не удалось проверить доступность треков.')
    }
  }

  async function refreshFolders(): Promise<void> {
    try {
      setFolders(await window.mustplay.getMusicFolders())
      setFolderListError(false)
    } catch {
      setFolderListError(true)
    }
  }

  useEffect(() => { void refreshFolders() }, [])

  async function removeFolder(id: string): Promise<void> {
    if (scanning.current) return
    scanning.current = true
    setScan('remove')
    try {
      const result = await window.mustplay.removeMusicFolder(id)
      const ids = new Set(result.tracks.map(track => track.id))
      playback.keepTracks(ids)
      trackRead.current++
      setTracks(result.tracks)
      setFolders(result.folders)
      setIssues([])
      setImportNotice({ text: 'Папка исключена из библиотеки.' })
    } catch {
      setImportNotice({ text: 'Не удалось исключить папку.' })
    } finally {
      scanning.current = false
      setScan(null)
    }
  }

  async function scanLibrary(mode: 'import' | 'rescan'): Promise<boolean> {
    if (scanning.current) return false
    scanning.current = true
    const rescan = mode === 'rescan'
    const failure = rescan ? 'Не удалось обновить медиатеку.' : 'Не удалось импортировать папку.'
    setScan(mode)
    try {
      const result = await (rescan ? window.mustplay.rescanLibrary() : window.mustplay.importFolder())
      if (result.status === 'cancelled') return false
      setIssues(result.status === 'complete' ? result.issues : [])
      if (result.status === 'failed') {
        setImportNotice({ text: rescan ? failure : 'Не удалось открыть папку.' })
        return false
      }
      if (result.status === 'no-folders') {
        setImportNotice({ text: 'Сначала выберите папку с музыкой.' })
        return false
      }
      trackRead.current++
      setTracks(result.tracks)
      await refreshFolders()
      setLibraryLoadFailed(false)
      setImportNotice(result.processed > 0 ?
        { text: 'Файлов обработано: ' + result.processed, processed: result.processed } :
        { text: rescan ? 'В импортированных папках нет поддерживаемых аудиофайлов.' : 'В папке нет поддерживаемых аудиофайлов.' })
      return true
    } catch {
      setIssues([])
      setImportNotice({ text: failure })
      return false
    } finally {
      scanning.current = false
      setScan(null)
    }
  }

  const covered = side !== null && compactQueue
  const likeDisabled = !preferencesReady
  const playerControls = {
    playback, hasTracks: canPlay, liked: !!playback.track && likedTrackIds.has(playback.track.id),
    likeDisabled, toggleLike: () => { if (playback.track) void toggleLike(playback.track.id) },
  }
  return <div className="shell">
    <WindowTitle />
    {disco.enabled && <DiscoLayer ref={discoLayer} />}
    <div className="workspace">
      <nav className="section-nav" aria-label="Разделы" inert={covered}>
        {sections.map(item => <button key={item.id} ref={item.id === "library" ? libraryLink : undefined} type="button" aria-label={item.label} title={item.label}
          aria-current={section === item.id ? 'page' : undefined} data-section={item.id} onClick={() => openSection(item.id)}
          disabled={item.id === 'playlists' && (libraryLoading || scan !== null)}>
          <Icon name={item.icon} /><span>{item.label}</span>
        </button>)}
      </nav>
      <div className="content-frame">
        <main className="content" ref={content} inert={covered}>
          <div className="section-content">
            {notice && <p className="notice" role="alert">{notice}</p>}
            <div hidden={section !== 'library'}>
              <Library tracks={tracks} loading={libraryLoading} loadFailed={libraryLoadFailed} retryLoad={retryLibrary}
                scan={scan} notice={importNotice} issues={issues} importFolder={() => void scanLibrary('import')}
                rescanLibrary={() => scanLibrary('rescan')} folders={folders} folderListError={folderListError}
                removeFolder={id => void removeFolder(id)} retryFolders={() => void refreshFolders()}
                activeId={playback.track?.id} playing={playback.playing} ready={playback.ready}
                likedIds={likedTrackIds} likeDisabled={likeDisabled} toggleLike={id => void toggleLike(id)}
                select={playback.select} addToQueue={playback.addToQueue} addToPlaylist={id => {
                  setPlaylistRequest(request => ({ trackId: id, sequence: (request?.sequence ?? 0) + 1 }))
                  openSection('playlists')
                }} />
            </div>
            <div hidden={section !== 'import'}>
              <ImportPanel active={section === 'import'} openSettings={openSettings} onOpenPlaylist={openImportedPlaylist} onLibraryChanged={refreshTracks} />
            </div>
            <div hidden={section !== 'wave'}>
              <Wave mode={waveMode} saving={savingWaveMode} changeMode={mode => void changeWaveMode(mode)}
                empty={!libraryLoading && !libraryLoadFailed && tracks.length === 0}
                unavailable={tracks.length > 0 && !anyAvailable} ready={playback.ready && !scan && !libraryLoading && !libraryLoadFailed}
                active={playback.mode === 'wave'} playing={playback.playing} loading={playback.loading}
                visible={section === 'wave' && !fullPlayerOpen} audio={playback.audioProps.ref}
                effects={playback.audioEffects} pulseIntensity={wavePulse ?? defaultWavePulse}
                recommendation={playback.recommendation}
                title={playback.track?.title} artist={playback.track?.artist} artworkUrl={playback.track?.artworkUrl}
                notice={playback.waveNotice} start={playback.startWave}
                openLibrary={() => { openSection('library'); libraryLink.current?.focus() }} />
            </div>
            <div hidden={section !== 'playlists'}>
              <Playlists active={section === 'playlists'} tracks={tracks} playbackReady={playback.ready && !playback.loading}
                request={playlistRequest} openRequest={playlistOpen} onPlay={playback.startPlaylist} refreshTracks={refreshTracks} onQueue={playback.addToQueue} />
            </div>
            <div hidden={section !== 'search'}>
              <Search active={section === 'search'} openSettings={openSettings} />
            </div>
            {section === 'settings' && <PlayerSettings wavePulse={wavePulse} cursor={cursor}
              changeWavePulse={changeWavePulse} disco={disco} playback={playback}
              section={settingsSection} selectSection={openSettings} />}
          </div>
        </main>
        {playback.error && <p className="playback-error" role="alert">{playback.error}</p>}
      </div>
      <div className="queue-scrim" hidden={!covered} aria-hidden="true" onClick={side === 'queue' ? closeQueue : closeLyrics} />
      <QueuePanel playback={playback} open={queueOpen} close={closeQueue} closeButton={closeButton} />
      <LyricsDrawer track={playback.track} result={lyrics} open={lyricsOpen} close={closeLyrics} closeButton={lyricsCloseButton}
        openTextMusic={() => openFullPlayer(false, true)} />
    </div>
    <Player {...playerControls} openMini={openMini} fullPlayerButton={fullPlayerButton} openFullPlayer={() => openFullPlayer()}
      queueOpen={queueOpen} queueButton={queueButton} toggleQueue={() => queueOpen ? closeQueue() : setSide('queue')}
      lyricsOpen={lyricsOpen} lyricsButton={lyricsButton} toggleLyrics={() => lyricsOpen ? closeLyrics() : setSide('lyrics')} />
    <FullPlayer {...playerControls} disco={disco} dialog={fullDialog} open={fullPlayerOpen} lyrics={lyrics} startWithLyrics={startWithLyrics}
      discoLayer={disco.enabled ? <DiscoLayer ref={fullDiscoLayer} /> : null} close={() => void closeFullPlayer()}
      openMini={() => void closeFullPlayer().then(openMini)} />
    <p className="sr-only" role="status">Треков в очереди: {playback.queue.pending.length}</p>
  </div>
}
