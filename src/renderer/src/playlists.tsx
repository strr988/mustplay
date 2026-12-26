import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { playlistNameLimit } from '../../shared/contracts'
import type { LibraryTrack, Playlist } from '../../shared/contracts'
import { formatTime } from './playback'
import { Artwork } from './artwork'
import { useActionFeedback } from './action-feedback'
import { EmptyState } from './empty-state'
import { Icon, IconButton } from './icons'
import { visibleTracks } from './library-view'
import { TrackQueueActions } from './queue-panel'

interface Props {
  active: boolean
  tracks: LibraryTrack[]
  playbackReady: boolean
  request?: { trackId: string; sequence: number }
  openRequest?: { id: string; play: boolean; sequence: number }
  onPlay: (playlist: Playlist) => void
  refreshTracks: () => Promise<void>
  onQueue: (id: string, next: boolean) => boolean
}

export function Playlists({ active, tracks, playbackReady, request, openRequest, onPlay, refreshTracks, onQueue }: Props) {
  const api = window.mustplay
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [addedTitle, showAdded] = useActionFeedback<string>()
  const [editor, setEditor] = useState<'create' | 'rename' | 'delete' | null>(null)
  const [name, setName] = useState('')
  const createButton = useRef<HTMLButtonElement>(null)
  const renameButton = useRef<HTMLButtonElement>(null)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const cancelDelete = useRef<HTMLButtonElement>(null)
  const addForm = useRef<HTMLElement>(null)
  const handledRequest = useRef<number | undefined>(undefined)
  const handledOpen = useRef<number | undefined>(undefined)
  const focusAfterEdit = useRef<'create' | 'rename' | 'delete' | null>(null)
  const focusAfterAdd = useRef(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const selected = playlists?.find(playlist => playlist.id === selectedId) ?? playlists?.[0]

  useLayoutEffect(() => {
    if (!active || !playlists || !request || handledRequest.current === request.sequence) return
    const target = selected ? addForm.current?.querySelector<HTMLElement>('[data-requested]:enabled') ??
      addForm.current?.querySelector('input') : createButton.current
    if (target) {
      handledRequest.current = request.sequence
      target.focus()
    }
  }, [active, playlists, request, selected])

  useLayoutEffect(() => {
    if (editor === 'delete') cancelDelete.current?.focus()
    if (pending || editor || !focusAfterEdit.current) return
    const action = focusAfterEdit.current
    focusAfterEdit.current = null
    const target = action === 'rename' ? renameButton.current : action === 'delete' ?
      deleteButton.current ?? createButton.current : createButton.current
    target?.focus()
  }, [editor, pending])

  useLayoutEffect(() => {
    if (!active || pending || !focusAfterAdd.current) return
    focusAfterAdd.current = false
    addForm.current?.querySelector('input')?.focus()
  }, [active, pending])

  useEffect(() => {
    let active = true
    void api.getPlaylists().then(result => {
      if (active) setPlaylists(result)
    }).catch(() => {
      if (active) setError('Не удалось загрузить плейлисты.')
    })
    return () => { active = false }
  }, [api, loadAttempt])

  // An import may have created the playlist after this screen first loaded it.
  useEffect(() => {
    if (!openRequest) return
    setLoadAttempt(attempt => attempt + 1)
  }, [openRequest?.sequence])

  useEffect(() => {
    if (!active || !openRequest || !playlists || handledOpen.current === openRequest.sequence) return
    const target = playlists.find(playlist => playlist.id === openRequest.id)
    if (!target) return
    handledOpen.current = openRequest.sequence
    setSelectedId(target.id)
    if (openRequest.play) onPlay(target)
  }, [active, openRequest, playlists, onPlay])

  async function mutate(action: () => Promise<void>, message: string): Promise<void> {
    setPending(true)
    setError('')
    try { await action() }
    catch { setError(message) }
    finally { setPending(false) }
  }

  async function saveName(): Promise<void> {
    if (editor === 'create') {
      const created = await api.createPlaylist(name)
      setPlaylists(previous => [...(previous ?? []), created])
      setSelectedId(created.id)
    } else if (selected) {
      await api.renamePlaylist(selected.id, name)
      setPlaylists(previous => previous?.map(item => item.id === selected.id ? { ...item, name: name.trim() } : item) ?? [])
    }
    closeEditor()
  }

  async function deleteSelected(id: string): Promise<void> {
    await api.deletePlaylist(id)
    setPlaylists(previous => previous?.filter(item => item.id !== id) ?? [])
    setSelectedId('')
    closeEditor()
  }

  function closeEditor() {
    focusAfterEdit.current = editor
    setEditor(null)
  }

  function beginCreate() {
    setName('')
    setEditor('create')
  }

  async function updateTracks(action: () => Promise<Playlist>): Promise<void> {
    const updated = await action()
    setPlaylists(previous => previous?.map(item => item.id === updated.id ? updated : item) ?? [])
  }

  return (
    <section aria-labelledby="playlist-heading">
      <header className="section-heading">
        <h1 id="playlist-heading">Плейлисты</h1>
        {selected && <button ref={createButton} className="secondary" disabled={pending} onClick={beginCreate}>
          <Icon name="plus" /> Создать плейлист
        </button>}
      </header>
      {error && <p className="notice" role="alert">{error}</p>}
      {!playlists && (error ? <button className="secondary" onClick={() => {
        setError('')
        setLoadAttempt(attempt => attempt + 1)
      }}>Повторить загрузку</button> : <p className="notice" role="status">Загружаем плейлисты…</p>)}
      {playlists?.length === 0 && !editor && <EmptyState icon="playlists" title="Соберите первый плейлист"
        action={<button ref={createButton} className="primary" disabled={pending} onClick={beginCreate}>
          <Icon name="plus" /> Создать плейлист
        </button>}>
        Создайте подборку и добавьте в неё треки из библиотеки.
      </EmptyState>}
      {(editor === 'create' || editor === 'rename') && (
        <form className="playlist-toolbar" onSubmit={event => {
          event.preventDefault()
          if (!pending && name.trim()) void mutate(saveName, 'Не удалось сохранить название плейлиста.')
        }}>
          <input key={editor} autoFocus aria-label="Название плейлиста" placeholder="Название плейлиста" required
            maxLength={playlistNameLimit} value={name} disabled={pending}
            onChange={event => setName(event.currentTarget.value)} />
          <button className="primary" disabled={pending || !name.trim()}>Сохранить</button>
          <button type="button" className="secondary" disabled={pending} onClick={closeEditor}>Отмена</button>
        </form>
      )}
      {selected && <div className="playlist-collection">
        <nav className="playlist-shelf" aria-label="Ваши плейлисты">
          {playlists?.map(item => <button key={item.id} type="button" className="playlist-choice"
            aria-current={item.id === selected.id ? 'true' : undefined} disabled={pending}
            onClick={() => { setSelectedId(item.id); setEditor(null); setError('') }}>
            <Icon name="playlists" />
            <span className="min-w-0"><strong className="truncate">{item.name}</strong>
              <span className="muted">Треков: {item.trackIds.length}</span></span>
          </button>)}
        </nav>
        <div className="playlist-content">
        <PlaylistTracks key={selected.id + ":" + (request?.sequence ?? 0)} playlist={selected} tracks={tracks}
          pending={pending} active={active} addForm={addForm}
          playbackReady={playbackReady} initialCandidateId={request?.trackId} onPlay={() => onPlay(selected)} onQueue={onQueue}
          actions={<>
            <button ref={renameButton} className="secondary" disabled={pending} onClick={() => { setName(selected.name); setEditor('rename') }}>
              Переименовать
            </button>
            <button ref={deleteButton} className="text-button" disabled={pending} aria-expanded={editor === 'delete'}
              onClick={() => setEditor('delete')}>Удалить плейлист</button>
          </>}
          confirmation={editor === 'delete' && (
            <div className="playlist-confirm" role="group" aria-labelledby="playlist-delete-title"
              onKeyDown={event => {
                if (event.key === 'Escape' && !pending) { event.preventDefault(); closeEditor() }
              }}>
              <p id="playlist-delete-title">Удалить плейлист «{selected.name}»?</p>
              <p className="muted">Композиции останутся в библиотеке.</p>
              <div className="playlist-toolbar">
                <button ref={cancelDelete} className="secondary" disabled={pending} onClick={closeEditor}>Отмена</button>
                <button className="secondary danger" disabled={pending}
                  onClick={() => void mutate(() => deleteSelected(selected.id), 'Не удалось удалить плейлист.')}>
                  Подтвердить удаление
                </button>
              </div>
            </div>
          )}
          onAdd={trackId => {
            focusAfterAdd.current = true
            void mutate(async () => {
            showAdded(null)
            try {
              await updateTracks(() => api.addPlaylistTrack(selected.id, trackId))
              showAdded(tracks.find(track => track.id === trackId)?.title ?? 'Трек')
            }
            catch (error) { await refreshTracks(); throw error }
            }, 'Не удалось добавить трек. Проверьте доступность файла.')
          }}
          onRemove={trackId => void mutate(() => updateTracks(() => api.removePlaylistTrack(selected.id, trackId)),
            'Не удалось убрать трек из плейлиста.')}
          onMove={(trackId, offset) => void mutate(() => updateTracks(() => api.movePlaylistTrack(selected.id, trackId, offset)),
            'Не удалось изменить порядок треков.')} />
        </div>
      </div>}
      <p className={addedTitle ? 'playlist-add-feedback' : 'sr-only'} role="status">
        {addedTitle && <><Icon name="check" />Добавлено в плейлист · {addedTitle}</>}
      </p>
    </section>
  )
}

interface PlaylistTracksProps {
  active: boolean
  actions: ReactNode
  confirmation: ReactNode
  addForm: RefObject<HTMLElement | null>
  playlist: Playlist
  tracks: LibraryTrack[]
  pending: boolean
  playbackReady: boolean
  initialCandidateId?: string
  onPlay: () => void
  onQueue: Props['onQueue']
  onAdd: (trackId: string) => void
  onRemove: (trackId: string) => void
  onMove: (trackId: string, offset: -1 | 1) => void
}

function PlaylistTracks({ active, actions, confirmation, addForm, playlist, tracks, pending, playbackReady,
  initialCandidateId, onPlay, onQueue, onAdd, onRemove, onMove }: PlaylistTracksProps) {
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(Boolean(initialCandidateId))
  const [limit, setLimit] = useState(20)
  const byId = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks])
  const members = useMemo(() => new Set(playlist.trackIds), [playlist.trackIds])
  const canPlay = playlist.trackIds.some(id => byId.get(id)?.available)
  const candidates = useMemo(() => active && adding ? visibleTracks(tracks, query, '', 'asc')
    .filter(track => track.available && !members.has(track.id)) : [], [active, adding, tracks, query, members])
  const requested = candidates.find(track => track.id === initialCandidateId)
  const coverId = playlist.trackIds.find(id => byId.get(id)?.artworkUrl)
  const cover = coverId ? byId.get(coverId)?.artworkUrl : null
  const duration = playlist.trackIds.reduce((sum, id) => sum + (byId.get(id)?.durationSeconds ?? 0), 0)
  const shown = requested ? [requested, ...candidates.filter(track => track.id !== requested.id)] : candidates

  function openSearch() {
    setAdding(true)
  }

  useLayoutEffect(() => {
    if (adding && active && !initialCandidateId) addForm.current?.querySelector('input')?.focus()
  }, [active, adding, addForm, initialCandidateId])

  return (
    <>
      <header className="playlist-detail">
        <div className="playlist-identity">
          <Artwork eager url={cover ?? null} />
          <div className="min-w-0">
            <h2 title={playlist.name}>{playlist.name}</h2>
            <p className="muted">Треков: {playlist.trackIds.length}{duration > 0 && ` · ${formatTime(duration)}`}</p>
          </div>
        </div>
        <div className="playlist-toolbar">
          <button className="primary" disabled={!canPlay || !playbackReady} onClick={onPlay}><Icon name="play" />Воспроизвести плейлист</button>
          <button type="button" className="secondary" aria-expanded={adding} aria-controls="playlist-add"
            onClick={() => adding ? setAdding(false) : openSearch()}><Icon name="plus" />Добавить треки</button>
          {actions}
        </div>
      </header>
      {confirmation}
      {adding && <section ref={addForm} id="playlist-add" className="playlist-add" aria-labelledby="playlist-add-heading">
        <h3 id="playlist-add-heading">Добавить из библиотеки</h3>
        <label className="search-control">
          <Icon name="search" />
          <input type="search" aria-label="Найти трек для добавления" placeholder="Название, исполнитель или альбом"
            value={query} onChange={event => { setQuery(event.currentTarget.value); setLimit(20) }} />
        </label>
        {shown.length === 0 && <p className="muted" role="status">{query ? 'Подходящих треков нет.' : 'Все доступные треки уже в подборке или библиотека пуста.'}</p>}
        <ul aria-label="Результаты поиска" className="playlist-results">
          {shown.slice(0, limit).map(track => <li className="playlist-result" key={track.id}>
            <Artwork url={track.artworkUrl} />
            <div className="min-w-0 flex-1">
              <p className="track-name truncate" title={track.title}>{track.title}</p>
              {track.artist && <p className="muted truncate">{track.artist}</p>}
            </div>
            <button type="button" className="secondary" data-requested={track.id === requested?.id || undefined}
              aria-label={`Добавить: ${track.title}`} disabled={pending} onClick={() => onAdd(track.id)}>
              <Icon name="plus" />Добавить
            </button>
          </li>)}
        </ul>
        {shown.length > limit && <button type="button" className="secondary" onClick={() => setLimit(value => value + 20)}>Показать ещё</button>}
      </section>}
      <h3 className="playlist-track-heading">Композиции</h3>
      {playlist.trackIds.length === 0 && <EmptyState icon="music" title="Первая композиция ждёт"
        action={!adding && <button type="button" className="secondary" onClick={openSearch}>Найти трек в библиотеке</button>}>
        Начните с любимого трека и соберите вокруг него подборку.
      </EmptyState>}
      <ol className="playlist-tracks" aria-label="Треки плейлиста">
        {playlist.trackIds.map((id, index) => {
          const track = byId.get(id)
          const title = track?.title ?? 'Неизвестный трек'
          return (
            <li key={id} className="playlist-track">
              <span className="playlist-position muted" aria-hidden="true">{index + 1}</span>
              <Artwork key={track?.artworkUrl} url={track?.artworkUrl ?? null} />
              <div className="min-w-0 flex-1">
                <p className="track-name truncate" title={title}>{title}</p>
                {track?.artist && <p className="muted truncate" title={track.artist}>{track.artist}</p>}
                {track?.album && <p className="muted playlist-track-album truncate" title={track.album}>{track.album}</p>}
                {!track?.available && <p className="unavailable">Файл недоступен</p>}
              </div>
              <span className="muted playlist-track-time">{formatTime(track?.durationSeconds ?? null)}</span>
              <TrackQueueActions title={title} disabled={!track?.available || !playbackReady}
                add={next => onQueue(id, next)} />
              <div className="playlist-order">
                <IconButton icon="up" label={`Выше: ${title}`} title="Переместить выше"
                  disabled={pending || index === 0} onClick={() => onMove(id, -1)} />
                <IconButton icon="down" label={`Ниже: ${title}`} title="Переместить ниже"
                  disabled={pending || index === playlist.trackIds.length - 1} onClick={() => onMove(id, 1)} />
                <IconButton icon="close" label={`Убрать из плейлиста: ${title}`} title="Убрать из плейлиста"
                  disabled={pending} onClick={() => onRemove(id)} />
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}
