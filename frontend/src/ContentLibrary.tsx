import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  createTenantContent,
  createTenantContentWithMedia,
  downloadTenantMedia,
  listTenantContents,
  ProductAPIError,
  updateTenantContent,
  type ContentItem,
  type ContentStatus,
} from './lib/api'
import './ContentLibrary.css'

type Filter = 'all' | ContentStatus

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Tout' },
  { value: 'draft', label: 'Brouillons' },
  { value: 'active', label: 'Prêts' },
  { value: 'archived', label: 'Archivés' },
]

const TONES = ['forest', 'lime', 'sage', 'deep']
const PAGE_SIZE = 24
const MAX_MEDIA_UPLOAD_BYTES = 25 * 1024 * 1024

function readableError(error: unknown) {
  if (error instanceof ProductAPIError) return error.message
  return error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'
}

function statusLabel(status: ContentStatus) {
  if (status === 'active') return 'Prêt'
  if (status === 'archived') return 'Archivé'
  return 'Brouillon'
}

function updatedLabel(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date inconnue'
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function LibraryMediaPoster({
  session,
  tenantId,
  item,
}: {
  session: Session
  tenantId: string
  item: ContentItem
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!item.media_asset_id) return
    let cancelled = false
    let objectUrl: string | null = null

    void downloadTenantMedia(session, tenantId, item.media_asset_id)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob)
        if (cancelled) {
          URL.revokeObjectURL(objectUrl)
          return
        }
        setPreviewUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [session, tenantId, item.media_asset_id])

  if (!item.media_asset_id) return null
  if (failed) return <span className="library-media-fallback">MÉDIA INDISPONIBLE</span>
  if (!previewUrl) return <span className="library-media-loading">CHARGEMENT DU MÉDIA…</span>

  if (item.media_mime_type?.startsWith('video/')) {
    return <video className="library-poster-media" src={previewUrl} muted playsInline preload="metadata" />
  }
  return <img className="library-poster-media" src={previewUrl} alt={item.media_filename || 'Visuel du contenu'} />
}

export function ContentLibrary({
  session,
  tenantId,
  tenantName,
  canEdit,
}: {
  session: Session
  tenantId: string
  tenantName: string
  canEdit: boolean
}) {
  const [items, setItems] = useState<ContentItem[]>([])
  const [total, setTotal] = useState(0)
  const [filteredTotal, setFilteredTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [counts, setCounts] = useState<Record<ContentStatus, number>>({ draft: 0, active: 0, archived: 0 })
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<ContentItem | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [textBody, setTextBody] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [status, setStatus] = useState<ContentStatus>('draft')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      void Promise.all([
        listTenantContents(session, tenantId, {
          status: filter === 'all' ? undefined : filter,
          q: query,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
        listTenantContents(session, tenantId, { status: 'draft', q: query, limit: 1 }),
        listTenantContents(session, tenantId, { status: 'active', q: query, limit: 1 }),
        listTenantContents(session, tenantId, { status: 'archived', q: query, limit: 1 }),
      ])
        .then(([current, drafts, ready, archived]) => {
          if (cancelled) return
          setItems(current.items)
          setFilteredTotal(current.total)
          setTotal(drafts.total + ready.total + archived.total)
          setCounts({ draft: drafts.total, active: ready.total, archived: archived.total })
        })
        .catch(cause => {
          if (!cancelled) setError(readableError(cause))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, query ? 220 : 0)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [session, tenantId, query, filter, page, reload])

  function openNew() {
    setEditing(null)
    setTitle('')
    setTextBody('')
    setSelectedFile(null)
    setFileError('')
    setStatus('draft')
    setSaveError('')
    setModalOpen(true)
  }

  function openExisting(item: ContentItem) {
    setEditing(item)
    setTitle(item.title)
    setTextBody(item.text_body)
    setSelectedFile(null)
    setFileError('')
    setStatus(item.status)
    setSaveError('')
    setModalOpen(true)
  }

  function closeModal() {
    if (saving) return
    setModalOpen(false)
    setEditing(null)
    setSelectedFile(null)
    setFileError('')
  }

  async function saveContent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit) return
    setSaving(true)
    setSaveError('')
    try {
      if (editing) {
        const payload: { title: string; text_body?: string; status: ContentStatus } = {
          title: title.trim(),
          status,
        }
        if (textBody.trim() || !editing.media_asset_id) payload.text_body = textBody.trim()
        await updateTenantContent(session, tenantId, editing.content_id, payload)
      } else if (selectedFile) {
        await createTenantContentWithMedia(session, tenantId, {
          title: title.trim(),
          text_body: textBody.trim(),
          file: selectedFile,
        })
      } else {
        await createTenantContent(session, tenantId, {
          title: title.trim(),
          text_body: textBody.trim(),
        })
      }
      setModalOpen(false)
      setEditing(null)
      setSelectedFile(null)
      setFileError('')
      setPage(0)
      setReload(value => value + 1)
    } catch (cause) {
      setSaveError(readableError(cause))
    } finally {
      setSaving(false)
    }
  }

  const pageCount = Math.ceil(filteredTotal / PAGE_SIZE)

  return (
    <div className="library-page">
      <div className="library-heading">
        <div>
          <span className="eyebrow">VOTRE ATELIER · 01</span>
          <h1>Bibliothèque de contenus</h1>
          <p>Vos textes, photos et vidéos réunis dans un espace de travail privé.</p>
        </div>
        {canEdit && (
          <button className="library-primary" type="button" onClick={openNew}>
            <span aria-hidden="true">+</span> Nouveau contenu
          </button>
        )}
      </div>

      <div className="library-toolbar">
        <label className="library-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            onChange={event => {
              setQuery(event.target.value)
              setPage(0)
            }}
            placeholder="Rechercher un contenu…"
            aria-label="Rechercher un contenu"
          />
        </label>
        <div className="library-filters" aria-label="Filtrer les contenus">
          {FILTERS.map(option => (
            <button
              className={filter === option.value ? 'library-filter active' : 'library-filter'}
              key={option.value}
              type="button"
              onClick={() => {
                setFilter(option.value)
                setPage(0)
              }}
              aria-pressed={filter === option.value}
            >
              {option.label}
              {option.value !== 'all' && <b>{counts[option.value]}</b>}
            </button>
          ))}
        </div>
        <span className="library-total">{total} contenu{total > 1 ? 's' : ''}</span>
      </div>

      <div className="library-storage-note" role="note">
        <span aria-hidden="true">i</span>
        <p>
          Les fichiers sont stockés sur cette instance de développement, hors du dossier public.
          Seuls les membres actifs de cet espace peuvent les consulter.
        </p>
      </div>

      {error && (
        <div className="library-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setReload(value => value + 1)}>Réessayer</button>
        </div>
      )}

      {loading ? (
        <div className="library-state" role="status">Chargement de votre bibliothèque…</div>
      ) : !error && items.length === 0 ? (
        <div className="library-empty">
          <span className="library-empty-mark" aria-hidden="true">T</span>
          <h2>{query || filter !== 'all' ? 'Aucun résultat.' : 'Votre bibliothèque commence ici.'}</h2>
          <p>
            {query || filter !== 'all'
              ? 'Aucun contenu ne correspond à cette recherche. Essayez un autre terme ou un autre filtre.'
              : 'Enregistrez votre premier texte de statut. Vous pourrez ensuite le retrouver, le modifier et le préparer.'}
          </p>
          {canEdit && !query && filter === 'all' && (
            <button className="library-primary" type="button" onClick={openNew}>Créer un brouillon</button>
          )}
        </div>
      ) : (
        <section className="library-grid" aria-label="Contenus enregistrés">
          {items.map((item, index) => (
            <article className="library-card" key={item.content_id}>
              <button
                className={'library-poster ' + TONES[index % TONES.length] + (item.media_asset_id ? ' has-media' : '')}
                type="button"
                onClick={() => openExisting(item)}
                aria-label={`Ouvrir ${item.title}`}
              >
                {item.media_asset_id && (
                  <LibraryMediaPoster session={session} tenantId={tenantId} item={item} />
                )}
                <span className="library-poster-top">
                  <b>TRAME</b><span>{item.media_asset_id ? 'APERÇU VISUEL' : 'APERÇU TEXTE'}</span>
                </span>
                <span className="library-poster-copy">
                  <strong>{item.title}</strong>
                  <span>{item.text_body}</span>
                </span>
                <span className="library-poster-bottom">
                  STATUT WHATSAPP · {item.media_mime_type?.startsWith('video/') ? 'VIDÉO' : item.media_asset_id ? 'PHOTO' : 'TEXTE'}
                </span>
              </button>
              <div className="library-card-body">
                <div className="library-card-title">
                  <h2>{item.title}</h2>
                  <span className={`library-status ${item.status}`}>{statusLabel(item.status)}</span>
                </div>
                <p className="library-card-excerpt">{item.text_body}</p>
                <div className="library-card-footer">
                  <span>Modifié le {updatedLabel(item.updated_at)}</span>
                  <button type="button" onClick={() => openExisting(item)}>Ouvrir <span aria-hidden="true">→</span></button>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

      {!loading && !error && pageCount > 1 && (
        <nav className="library-pagination" aria-label="Pagination des contenus">
          <span>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filteredTotal)} sur {filteredTotal}
          </span>
          <div>
            <button type="button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={page === 0}>
              Précédent
            </button>
            <button type="button" onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} disabled={page >= pageCount - 1}>
              Suivant
            </button>
          </div>
        </nav>
      )}

      <div className="library-footnote">
        <span>{tenantName}</span>
        <span>Les contenus sont privés à cet espace de travail.</span>
      </div>

      {modalOpen && (
        <div className="library-modal-backdrop" role="presentation" onMouseDown={event => {
          if (event.target === event.currentTarget) closeModal()
        }}>
          <section
            className="library-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-modal-title"
          >
            <div className="library-modal-heading">
              <div>
                <span className="eyebrow">BIBLIOTHÈQUE · {editing ? 'MODIFICATION' : 'CRÉATION'}</span>
                <h2 id="library-modal-title">{editing ? 'Modifier le contenu' : 'Nouveau contenu'}</h2>
              </div>
              <button className="library-modal-close" type="button" onClick={closeModal} aria-label="Fermer">×</button>
            </div>
            <form className="library-modal-form" onSubmit={saveContent}>
              <label>
                Nom du contenu
                <input
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  placeholder="Ex. Menu du vendredi"
                  maxLength={120}
                  required
                  autoFocus={canEdit}
                  readOnly={!canEdit}
                />
              </label>
              <label>
                Texte du statut {editing?.media_asset_id || selectedFile ? '(facultatif avec un média)' : ''}
                <textarea
                  value={textBody}
                  onChange={event => setTextBody(event.target.value)}
                  placeholder="Écrivez le texte à conserver dans votre bibliothèque…"
                  maxLength={10000}
                  rows={6}
                  required={!selectedFile && !editing?.media_asset_id}
                  readOnly={!canEdit}
                />
                <small>{textBody.length.toLocaleString('fr-FR')} / 10 000 caractères</small>
              </label>
              {!editing && canEdit && (
                <label className="library-file-field">
                  Ajouter une photo ou une vidéo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
                    onChange={event => {
                      const file = event.currentTarget.files?.[0] ?? null
                      if (file && file.size > MAX_MEDIA_UPLOAD_BYTES) {
                        event.currentTarget.value = ''
                        setSelectedFile(null)
                        setFileError('Ce fichier dépasse la limite de 25 Mio. Choisissez un fichier plus léger.')
                        return
                      }
                      setSelectedFile(file)
                      setFileError('')
                    }}
                  />
                  <small>JPEG, PNG, WebP, GIF, MP4 ou MOV · 25 Mio maximum.</small>
                  {fileError && <small className="library-file-error" role="alert">{fileError}</small>}
                  {selectedFile && (
                    <span className="library-selected-file">
                      {selectedFile.name} · {(selectedFile.size / (1024 * 1024)).toFixed(1)} Mio
                      <button type="button" onClick={event => {
                        setSelectedFile(null)
                        const input = event.currentTarget.closest('label')?.querySelector<HTMLInputElement>('input[type="file"]')
                        if (input) input.value = ''
                      }} aria-label="Retirer le fichier sélectionné">Retirer</button>
                    </span>
                  )}
                </label>
              )}
              {editing && canEdit && (
                <label>
                  État du contenu
                  <select value={status} onChange={event => setStatus(event.target.value as ContentStatus)}>
                    <option value="draft">Brouillon</option>
                    <option value="active">Prêt</option>
                    <option value="archived">Archivé</option>
                  </select>
                </label>
              )}
              {saveError && <div className="library-error" role="alert">{saveError}</div>}
              <div className="library-modal-actions">
                <button className="library-secondary" type="button" onClick={closeModal} disabled={saving}>{canEdit ? 'Annuler' : 'Fermer'}</button>
                {canEdit && (
                  <button className="library-primary" type="submit" disabled={saving || Boolean(fileError) || !title.trim() || (!textBody.trim() && !selectedFile && !editing?.media_asset_id)}>
                    {saving ? 'Enregistrement…' : editing ? 'Enregistrer les modifications' : 'Créer le brouillon'}
                    <span aria-hidden="true">→</span>
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
