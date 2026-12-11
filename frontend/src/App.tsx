import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  createTenant,
  getCurrentUser,
  listTenants,
  ProductAPIError,
  type CurrentUser,
  type Tenant,
} from './lib/api'
import { supabase, supabaseConfigReady } from './lib/supabase'
import { ContentLibrary } from './ContentLibrary'
import './App.css'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type AuthMode = 'signin' | 'signup'
const TIMEZONE = 'Africa/Porto-Novo'
const SAVED_EMAIL_KEY = 'status-studio:saved-email'

function readSavedEmail() {
  try {
    return window.localStorage.getItem(SAVED_EMAIL_KEY) ?? ''
  } catch {
    return ''
  }
}

function saveLoginEmail(value: string, remember: boolean) {
  try {
    if (remember && value.trim()) window.localStorage.setItem(SAVED_EMAIL_KEY, value.trim())
    else window.localStorage.removeItem(SAVED_EMAIL_KEY)
  } catch {
    // Storage can be unavailable in private browsing; authentication still works.
  }
}

function slugFromName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 63)
}

function errorMessage(error: unknown) {
  if (error instanceof ProductAPIError && error.status === 401) {
    return 'L’API a refusé cette session. Reconnectez-vous puis réessayez.'
  }
  return error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'
}

type AuthNotice = { kind: 'error' | 'success'; text: string; canResend?: boolean }

function readAuthRedirectMessage(): AuthNotice | null {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const queryParams = new URLSearchParams(window.location.search)
  const code = hashParams.get('error_code') || queryParams.get('error_code') || hashParams.get('error') || queryParams.get('error')
  const description = hashParams.get('error_description') || queryParams.get('error_description') || ''
  if (!code && !description) return null

  const expired = /otp_expired|expired|invalid|not found/i.test(`${code ?? ''} ${description}`)
  const cleanUrl = new URL(window.location.href)
  cleanUrl.hash = ''
  for (const key of ['error', 'error_code', 'error_description']) cleanUrl.searchParams.delete(key)
  window.history.replaceState(window.history.state, document.title, cleanUrl.pathname + cleanUrl.search)

  return {
    kind: 'error',
    canResend: true,
    text: expired
      ? 'Ce lien a déjà été utilisé ou a expiré. Connectez-vous si votre adresse est déjà confirmée, ou demandez un nouvel e-mail.'
      : 'La confirmation de votre adresse n’a pas abouti. Vous pouvez demander un nouvel e-mail de confirmation.',
  }
}

function InstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const isStandalone = typeof window !== 'undefined' && (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
  const isIOS = typeof navigator !== 'undefined' &&
    (
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    ) &&
    !isStandalone

  useEffect(() => {
    const handlePrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handlePrompt)
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt)
  }, [])

  if (isStandalone) return null
  if (!installPrompt && isIOS) {
    return (
      <div className="ios-install-note" role="note">
        Sur iPhone ou iPad : ouvrez Partager, puis « Sur l’écran d’accueil ».
      </div>
    )
  }
  if (!installPrompt) return null

  return (
    <button className="install-button" onClick={async () => {
      await installPrompt.prompt()
      await installPrompt.userChoice
      setInstallPrompt(null)
    }}>
      <span aria-hidden="true">↓</span> Installer l’application
    </button>
  )
}

function Brand({ variant = 'dark', className = '' }: {
  variant?: 'dark' | 'light'
  className?: string
}) {
  const logo = variant === 'light'
    ? '/brand/svg/trame-horizontal-light.svg'
    : '/brand/svg/trame-horizontal.svg'
  return <div className={`brand brand-logo ${className}`.trim()}>
    <img src={logo} alt="TRAME" />
  </div>
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (session: Session) => void }) {
  const [mode, setMode] = useState<AuthMode>('signin')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState(readSavedEmail)
  const [rememberEmail, setRememberEmail] = useState(() => Boolean(readSavedEmail()))
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<AuthNotice | null>(readAuthRedirectMessage)
  const [resending, setResending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setMessage(null)
    if (mode === 'signin') saveLoginEmail(email, rememberEmail)
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: displayName.trim() },
          },
        })
        if (error) throw error
        if (data.session) onAuthenticated(data.session)
        else {
          setMode('signin')
          setMessage({ kind: 'success', text: 'Compte créé. Consultez votre boîte e-mail pour confirmer votre adresse avant de vous connecter.' })
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
        if (!data.session) throw new Error('Aucune session active n’a été retournée.')
        onAuthenticated(data.session)
      }
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
      if (mode === 'signin' && (code === 'email_not_confirmed' || /email not confirmed/i.test(errorMessage(error)))) {
        setMessage({ kind: 'error', canResend: true, text: 'Votre adresse e-mail n’est pas encore confirmée. Demandez un nouvel e-mail pour terminer la vérification.' })
      } else {
        setMessage({ kind: 'error', text: errorMessage(error) })
      }
    } finally {
      setBusy(false)
    }
  }

  async function resendConfirmation() {
    if (!supabase || !email.trim()) return
    setResending(true)
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: window.location.origin },
      })
      if (error) throw error
      setMessage({ kind: 'success', text: 'Un nouvel e-mail de confirmation a été demandé. Vérifiez votre boîte de réception.' })
    } catch (error) {
      setMessage({ kind: 'error', canResend: true, text: errorMessage(error) })
    } finally {
      setResending(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-glass" aria-labelledby="auth-title">
        <Brand variant="light" className="auth-brand" />
        <header className="auth-heading">
          <h1 id="auth-title">{mode === 'signin' ? 'Connexion' : 'Créer un compte'}</h1>
          <p>{mode === 'signin' ? 'Bienvenue. Connectez-vous à votre espace.' : 'Quelques informations pour ouvrir votre espace.'}</p>
        </header>

        <form onSubmit={submit} className="glass-form">
          {mode === 'signup' && (
            <label className="glass-field">
              <span className="sr-only">Nom et prénom</span>
              <input autoComplete="name" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Nom et prénom" maxLength={100} required />
              <span className="glass-field-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-3.7 3-5.5 7-5.5s6.4 1.8 7 5.5" /></svg>
              </span>
            </label>
          )}
          <label className="glass-field">
            <span className="sr-only">Adresse e-mail</span>
            <input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Adresse e-mail" required />
            <span className="glass-field-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m5 7 7 5.5L19 7" /></svg>
            </span>
          </label>
          <label className="glass-field">
            <span className="sr-only">Mot de passe</span>
            <input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Mot de passe" minLength={mode === 'signup' ? 12 : 1} required />
            <button type="button" className="glass-field-toggle" aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} onClick={() => setShowPassword(value => !value)}>
              {showPassword ? (
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a15 15 0 0 1-3.1 3.8M6.2 6.2C3.9 7.7 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 3.1-.5" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="2.8" /></svg>
              )}
            </button>
          </label>
          {mode === 'signin' && (
            <label className="remember-row">
              <input
                type="checkbox"
                checked={rememberEmail}
                onChange={event => setRememberEmail(event.target.checked)}
              />
              <span>Mémoriser mon adresse e-mail</span>
            </label>
          )}
          {message && <div className={'message ' + message.kind} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}
          {message?.canResend && (
            <button type="button" className="resend-confirmation" onClick={() => void resendConfirmation()} disabled={resending || !email.trim()}>
              {resending ? 'Envoi en cours…' : 'Renvoyer l’e-mail de confirmation'}
            </button>
          )}
          <button className="glass-submit" disabled={busy}>
            {busy ? 'Un instant…' : mode === 'signin' ? 'Se connecter' : 'Créer mon compte'}
          </button>
        </form>

        <div className="auth-switchline">
          <span>{mode === 'signin' ? 'Vous n’avez pas encore de compte ?' : 'Vous avez déjà un compte ?'}</span>
          <button type="button" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage(null) }}>
            {mode === 'signin' ? 'Créer un compte' : 'Se connecter'}
          </button>
        </div>
        <div className="auth-glass-footer">
          <InstallButton />
        </div>
      </section>
    </main>
  )
}
function WorkspaceSetup({ session, onCreated }: {
  session: Session
  onCreated: (tenant: Tenant) => void
}) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const tenant = await createTenant(session, { name: name.trim(), slug, timezone: TIMEZONE })
      onCreated(tenant)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="workspace-setup-shell">
      <main className="workspace-setup-main">
        <section className="workspace-setup-hero" aria-labelledby="workspace-setup-title">
          <img
            className="workspace-setup-photo"
            src="/workspace-setup-photo.jpeg"
            alt="Un commerçant prépare la photographie de ses produits avec un smartphone sur trépied."
          />
          <div className="workspace-setup-hero-copy">
            <Brand variant="light" className="workspace-setup-brand" />
            <small>VOTRE ENTREPRISE · NOUVEL ESPACE</small>
            <h1 id="workspace-setup-title">Tout commence ici.</h1>
          </div>
        </section>

        <section className="workspace-setup-content">
          <aside className="workspace-setup-summary">
            <span className="workspace-setup-count">01</span>
            <h2>Créons votre espace de travail.</h2>
            <p>Un nom et un identifiant suffisent pour commencer. Vous pourrez enrichir votre profil ensuite.</p>
            <div className="workspace-setup-rule">ÉTAPE 1 SUR 1 · INFORMATIONS DE BASE</div>
          </aside>

          <div className="workspace-setup-form-panel">
            <div className="workspace-setup-form-heading">
              <span>INFORMATIONS DE L’ESPACE</span>
              <b>REQUIS</b>
            </div>
            <form className="workspace-setup-form" onSubmit={submit}>
              <label>
                Nom de l’entreprise
                <input
                  value={name}
                  onChange={event => {
                    setName(event.target.value)
                    if (!slugEdited) setSlug(slugFromName(event.target.value))
                  }}
                  placeholder="Ex. La Terrasse"
                  minLength={2}
                  maxLength={120}
                  autoComplete="organization"
                  required
                />
              </label>

              <label>
                Identifiant de l’espace
                <input
                  value={slug}
                  onChange={event => {
                    setSlugEdited(true)
                    setSlug(slugFromName(event.target.value))
                  }}
                  placeholder="la-terrasse"
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]"
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
                <small>Minuscules, chiffres et tirets. Il doit être unique.</small>
              </label>

              <div className="workspace-setup-timezone">
                <div>
                  <strong>VOTRE FUSEAU HORAIRE</strong>
                  <span>Afrique / Porto-Novo (UTC+1)</span>
                </div>
                <b>BÉNIN</b>
              </div>

              {error && <div className="message error" role="alert">{error}</div>}

              <button
                className="workspace-setup-submit"
                disabled={busy || name.trim().length < 2 || slug.length < 3}
              >
                {busy ? 'Création en cours…' : 'Créer mon espace'}
                <span aria-hidden="true">→</span>
              </button>
            </form>
            <p className="workspace-setup-foot">Vous pourrez inviter vos collaborateurs lorsque cette fonction sera disponible.</p>
          </div>
        </section>
      </main>
    </div>
  )
}

function Dashboard({ session, profile, tenants, onSignOut }: {
  session: Session
  profile: CurrentUser
  tenants: Tenant[]
  onSignOut: () => void
}) {
  const [spaces, setSpaces] = useState(tenants)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeView, setActiveView] = useState<'overview' | 'contents'>('overview')

  const active = spaces[0]
  const displayName = profile.display_name || String(session.user.user_metadata?.display_name || profile.email)

  async function addSpace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const tenant = await createTenant(session, { name: name.trim(), slug, timezone: TIMEZONE })
      setSpaces(previous => [...previous, tenant])
      setAdding(false)
      setName('')
      setSlug('')
      setSlugEdited(false)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <div className="dashboard-shell">
    <aside className="side-panel">
      <Brand variant="light" /><span className="side-caption">MENU PRINCIPAL</span>
      <button type="button" className={activeView === 'overview' ? 'nav-item selected' : 'nav-item'} onClick={() => setActiveView('overview')}><span>01</span> Vue générale</button>
      <button type="button" className={activeView === 'contents' ? 'nav-item selected' : 'nav-item'} onClick={() => setActiveView('contents')}><span>02</span> Contenus</button>
      <div className="nav-item disabled"><span>03</span> Calendrier <small>À VENIR</small></div>
      <div className="nav-item disabled"><span>04</span> Publications <small>À VENIR</small></div>
      <div className="side-bottom"><div className="user-row"><span className="avatar">{displayName.slice(0, 1).toUpperCase()}</span><div><strong>{displayName}</strong><small>{profile.email}</small></div></div><button className="text-button" onClick={onSignOut}>Se déconnecter</button></div>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-bar"><span>ESPACE / <strong>{active.name}</strong>{activeView === 'contents' ? ' / CONTENUS' : ''}</span><span className="online"><i /> COMPTE CONNECTÉ</span></header>
      {activeView === 'contents' ? (
        <ContentLibrary session={session} tenantId={active.tenant_id} tenantName={active.name} canEdit={["owner", "admin", "editor"].includes(active.role)} />
      ) : (
      <div className="dashboard-content">
        <div className="welcome"><div><span className="eyebrow">VOTRE ESPACE DE TRAVAIL / 01</span><h1>Bonjour{displayName ? ', ' + displayName.split(' ')[0] : ''}.</h1><p>Voici où en est votre atelier.</p></div><InstallButton /></div>
        <section className="business-card"><div className="business-symbol"><img src="/brand/svg/trame-symbol-light.svg" alt="" /></div><div><span>ESPACE ACTIF</span><h2>{active.name}</h2><p>{active.slug} <span>·</span> {active.timezone}</p></div><b>{active.role === 'owner' ? 'PROPRIÉTAIRE' : active.role.toUpperCase()}</b></section>
        <div className="section-title"><div><span className="eyebrow">VOTRE ATELIER</span><h2>La suite du travail.</h2><p>Les prochains outils prendront place ici.</p></div></div>
        <div className="module-list">
          <article className="module-row"><span className="module-index">01</span><div><h3>Bibliothèque de contenus</h3><p>Retrouver vos brouillons texte et préparer les futurs visuels.</p></div><button type="button" className="library-open-link" onClick={() => setActiveView("contents")}>OUVRIR →</button></article>
          <article className="module-row"><span className="module-index">02</span><div><h3>Calendrier éditorial</h3><p>Poser les idées et organiser les prochaines dates.</p></div><small>EN PRÉPARATION</small></article>
          <article className="module-row"><span className="module-index">03</span><div><h3>Comptes et publications</h3><p>Suivre les connexions et les actions disponibles.</p></div><small>EN ATTENTE</small></article>
        </div>
        <section className="notice"><span>!</span><div><strong>Connexion WhatsApp indisponible pour le moment.</strong><p>Nous ne connectons aucun compte client tant que les conditions techniques et contractuelles de publication ne sont pas validées.</p></div><b>NON ACTIVÉ</b></section>
        {spaces.length > 1 && <div className="other-spaces"><strong>Vos espaces</strong>{spaces.map(space => <span key={space.tenant_id}>{space.name}</span>)}</div>}
        <div className="dashboard-actions"><span>Un espace sécurisé pour votre activité.</span><button className="text-button" onClick={() => setAdding(value => !value)}>{adding ? 'Fermer' : '+ Ajouter un espace'}</button></div>
        {adding && <form className="add-space" onSubmit={addSpace}><label>Nom<input value={name} onChange={e => { setName(e.target.value); if (!slugEdited) setSlug(slugFromName(e.target.value)) }} required /></label><label>Identifiant<input value={slug} onChange={e => { setSlugEdited(true); setSlug(slugFromName(e.target.value)) }} required minLength={3} pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]" /></label><button className="primary-button" disabled={busy}>{busy ? 'Création…' : 'Créer'}</button>{error && <div className="message error">{error}</div>}</form>}
      </div>
      )}
    </main>
  </div>
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [workspace, setWorkspace] = useState<{
    userId: string
    profile: CurrentUser
    tenants: Tenant[]
  } | null>(null)
  const [workspaceError, setWorkspaceError] = useState<{ userId: string; message: string } | null>(null)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, current) => setSession(current))
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return
    let active = true
    Promise.all([getCurrentUser(session), listTenants(session)])
      .then(([profile, tenants]) => {
        if (!active) return
        setWorkspace({ userId: session.user.id, profile, tenants })
        setWorkspaceError(null)
      })
      .catch(cause => {
        if (active) setWorkspaceError({ userId: session.user.id, message: errorMessage(cause) })
      })
    return () => { active = false }
  }, [session])

  const currentWorkspace = session && workspace?.userId === session.user.id ? workspace : null
  const currentError = session && workspaceError?.userId === session.user.id ? workspaceError.message : null

  async function refreshWorkspace() {
    if (!session) return
    setRetrying(true)
    setWorkspaceError(null)
    try {
      const [profile, tenants] = await Promise.all([getCurrentUser(session), listTenants(session)])
      setWorkspace({ userId: session.user.id, profile, tenants })
    } catch (cause) {
      setWorkspaceError({ userId: session.user.id, message: errorMessage(cause) })
    } finally {
      setRetrying(false)
    }
  }

  async function signOut() {
    setWorkspace(null)
    setWorkspaceError(null)
    if (supabase) await supabase.auth.signOut()
    setSession(null)
  }

  if (!supabaseConfigReady) return <main className="fatal"><Brand /><h1>Configuration à terminer</h1><p>Vérifie les variables Supabase dans frontend/.env.local.</p></main>
  if (!authReady) return <main className="loading"><Brand /><p>Préparation de votre espace…</p></main>
  if (!session) return <AuthScreen onAuthenticated={setSession} />
  if (retrying || (!currentWorkspace && !currentError)) return <main className="loading"><Brand /><p>Synchronisation de votre espace…</p></main>
  if (currentError) return <main className="fatal"><Brand /><span className="eyebrow">SYNCHRONISATION DU COMPTE</span><h1>Votre session est ouverte.</h1><p>{currentError}</p><button className="primary-button" onClick={() => void refreshWorkspace()}>Réessayer</button><button className="text-button" onClick={() => void signOut()}>Se déconnecter</button></main>
  if (!currentWorkspace) return <main className="loading"><Brand /><p>Synchronisation du compte…</p></main>
  if (currentWorkspace.tenants.length === 0) {
    return <WorkspaceSetup
      session={session}
      onCreated={tenant => setWorkspace({ ...currentWorkspace, tenants: [tenant] })}
    />
  }
  return <Dashboard
    session={session}
    profile={currentWorkspace.profile}
    tenants={currentWorkspace.tenants}
    onSignOut={() => void signOut()}
  />
}

export default App
