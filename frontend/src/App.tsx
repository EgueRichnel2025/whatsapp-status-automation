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
import './App.css'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type AuthMode = 'signin' | 'signup'
const TIMEZONE = 'Africa/Porto-Novo'

function slugFromName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 63)
}

function errorMessage(error: unknown) {
  if (error instanceof ProductAPIError && error.status === 401) {
    return 'Notre API n’a pas accepté cette session. Déconnecte-toi puis reconnecte-toi.'
  }
  return error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'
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

function Mark() {
  return <span className="mark" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none">
    <rect width="40" height="40" rx="13" fill="currentColor" />
    <path d="M11 20.5 17 26l12-13" stroke="#F5F4EC" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg></span>
}

function Brand() {
  return <div className="brand"><Mark /><span>STATUS<span className="brand-dot">.</span></span></div>
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (session: Session) => void }) {
  const [mode, setMode] = useState<AuthMode>('signin')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setMessage(null)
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
          setMessage({ kind: 'success', text: 'Compte créé. Consulte ta boîte mail pour confirmer ton adresse avant de te connecter.' })
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
        if (!data.session) throw new Error('Aucune session active n’a été retournée.')
        onAuthenticated(data.session)
      }
    } catch (error) {
      setMessage({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="intro-panel">
        <header className="intro-header"><Brand /><span className="intro-label">L’OUTIL DES PETITES ÉQUIPES</span></header>
        <div className="intro-content">
          <span className="eyebrow"><i /> ORGANISER · PRÉPARER · PUBLIER</span>
          <h1>Votre communication,<br /><em>bien organisée.</em></h1>
          <p>Un espace pour préparer vos statuts WhatsApp, organiser vos contenus et garder le fil de vos publications.</p>
          <div className="intro-list">
            <div><span>01</span><p><strong>Un espace pour votre activité</strong><small>Votre équipe et vos contenus au même endroit.</small></p><b>✓</b></div>
            <div><span>02</span><p><strong>Vos idées toujours à portée</strong><small>Préparez vos prochaines communications.</small></p><b>✓</b></div>
            <div><span>03</span><p><strong>Un outil qui vous accompagne</strong><small>Sur téléphone comme sur ordinateur.</small></p><b>✓</b></div>
          </div>
        </div>
        <footer className="intro-footer"><span>Conçu pour les entreprises qui communiquent chaque jour.</span><span>01 / BÉNIN</span></footer>
        <div className="decor decor-a" /><div className="decor decor-b" />
      </section>

      <section className="form-panel">
        <div className="form-top"><span className="mobile-brand"><Brand /></span><span className="secure"><i /> CONNEXION SÉCURISÉE</span></div>
        <div className="auth-card">
          <span className="eyebrow">VOTRE ESPACE PROFESSIONNEL</span>
          <h2>{mode === 'signin' ? 'Content de vous revoir.' : 'Bienvenue.'}</h2>
          <p className="form-lead">{mode === 'signin' ? 'Connectez-vous pour retrouver votre espace.' : 'Créez votre compte pour commencer.'}</p>
          <div className="mode-switch" role="tablist" aria-label="Type de formulaire">
            <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'active' : ''} onClick={() => { setMode('signin'); setMessage(null) }}>Connexion</button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setMessage(null) }}>Créer un compte</button>
          </div>
          <form onSubmit={submit} className="auth-form">
            {mode === 'signup' && <label>Votre nom<input autoComplete="name" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Nom et prénom" maxLength={100} required /></label>}
            <label>Adresse e-mail<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@entreprise.com" required /></label>
            <label>Mot de passe<input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="12 caractères minimum" minLength={mode === 'signup' ? 12 : 1} required /></label>
            {message && <div className={'message ' + message.kind} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}
            <button className="primary-button" disabled={busy}>{busy ? 'Un instant…' : mode === 'signin' ? 'Me connecter' : 'Créer mon compte'}<span aria-hidden="true">↗</span></button>
          </form>
          <div className="privacy-note"><span aria-hidden="true">◇</span><p>Vos identifiants sont gérés par Supabase Auth. Notre application ne stocke pas votre mot de passe.</p></div>
          <div className="install-area"><InstallButton /></div>
        </div>
        <footer className="form-footer"><span>© 2026 Status</span><span>Application en accès anticipé</span></footer>
      </section>
    </main>
  )
}

function WorkspaceSetup({ session, onCreated, onSignOut }: {
  session: Session
  onCreated: (tenant: Tenant) => void
  onSignOut: () => void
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

  return <div className="setup-shell">
    <header className="app-header"><Brand /><button className="text-button" onClick={onSignOut}>Se déconnecter</button></header>
    <main className="setup-card">
      <div className="progress"><span /><i /><i /></div>
      <span className="eyebrow">PREMIÈRE ÉTAPE</span>
      <h1>Parlons de votre activité.</h1>
      <p>Créez votre espace professionnel. Vous pourrez ensuite y retrouver vos contenus et vos programmations.</p>
      <form className="auth-form setup-form" onSubmit={submit}>
        <label>Nom de l’entreprise<input value={name} onChange={e => { setName(e.target.value); if (!slugEdited) setSlug(slugFromName(e.target.value)) }} placeholder="Ex. La Terrasse" minLength={2} maxLength={120} required /></label>
        <label>Identifiant de votre espace<div className="slug-input"><input value={slug} onChange={e => { setSlugEdited(true); setSlug(slugFromName(e.target.value)) }} placeholder="la-terrasse" minLength={3} maxLength={63} pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]" required /></div><small>Minuscules, chiffres et tirets. Cet identifiant doit être unique.</small></label>
        <div className="timezone"><span>◷</span><div><strong>Fuseau horaire</strong><small>Afrique / Porto-Novo (UTC+1)</small></div><b>Bénin</b></div>
        {error && <div className="message error" role="alert">{error}</div>}
        <button className="primary-button" disabled={busy || name.trim().length < 2 || slug.length < 3}>{busy ? 'Création en cours…' : 'Créer mon espace'}<span>↗</span></button>
      </form>
      <small className="setup-foot">Vous pourrez inviter votre équipe lorsque la gestion des membres sera disponible.</small>
    </main>
  </div>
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
      <Brand /><span className="side-caption">ESPACE PROFESSIONNEL</span>
      <div className="nav-item selected"><span>⌂</span> Vue d’ensemble</div>
      <div className="nav-item disabled"><span>▤</span> Contenus <small>Bientôt</small></div>
      <div className="nav-item disabled"><span>◷</span> Programmations <small>Bientôt</small></div>
      <div className="nav-item disabled"><span>↗</span> Historique <small>Bientôt</small></div>
      <div className="side-bottom"><div className="user-row"><span className="avatar">{displayName.slice(0, 1).toUpperCase()}</span><div><strong>{displayName}</strong><small>{profile.email}</small></div></div><button className="text-button" onClick={onSignOut}>Se déconnecter</button></div>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-bar"><span>Mes espaces / <strong>{active.name}</strong></span><span className="online"><i /> Session active</span></header>
      <div className="dashboard-content">
        <div className="welcome"><div><span className="eyebrow">VOTRE ESPACE DE TRAVAIL</span><h1>Bonjour{displayName ? ', ' + displayName.split(' ')[0] : ''}.</h1><p>Tout est prêt pour organiser votre communication.</p></div><InstallButton /></div>
        <section className="business-card"><div className="business-symbol">✳</div><div><span>ENTREPRISE</span><h2>{active.name}</h2><p>{active.slug} · {active.timezone}</p></div><b>{active.role === 'owner' ? 'Propriétaire' : active.role}</b></section>
        <div className="section-title"><div><h2>Votre espace de travail</h2><p>Les outils seront activés progressivement.</p></div></div>
        <div className="feature-grid">
          <article className="feature-card"><span className="feature-icon green">✓</span><small className="badge ready">ACTIF</small><h3>Espace entreprise</h3><p>Votre entreprise possède un espace isolé et sécurisé.</p></article>
          <article className="feature-card"><span className="feature-icon violet">▤</span><small className="badge">EN PRÉPARATION</small><h3>Bibliothèque de contenus</h3><p>Préparez vos textes, images et vidéos au même endroit.</p></article>
          <article className="feature-card"><span className="feature-icon amber">◷</span><small className="badge">EN PRÉPARATION</small><h3>Calendrier</h3><p>Organisez vos prochaines publications.</p></article>
        </div>
        <section className="notice"><span>i</span><div><strong>Connexion WhatsApp non activée</strong><p>La publication automatique reste désactivée pendant la validation technique et contractuelle des intégrations. Aucun compte WhatsApp client n’est sollicité.</p></div><b>En attente</b></section>
        {spaces.length > 1 && <div className="other-spaces"><strong>Vos espaces</strong>{spaces.map(space => <span key={space.tenant_id}>{space.name}</span>)}</div>}
        <div className="dashboard-actions"><span>Un espace sécurisé pour votre activité.</span><button className="text-button" onClick={() => setAdding(value => !value)}>{adding ? 'Fermer' : '+ Ajouter un espace'}</button></div>
        {adding && <form className="add-space" onSubmit={addSpace}><label>Nom<input value={name} onChange={e => { setName(e.target.value); if (!slugEdited) setSlug(slugFromName(e.target.value)) }} required /></label><label>Identifiant<input value={slug} onChange={e => { setSlugEdited(true); setSlug(slugFromName(e.target.value)) }} required minLength={3} pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]" /></label><button className="primary-button" disabled={busy}>{busy ? 'Création…' : 'Créer'}</button>{error && <div className="message error">{error}</div>}</form>}
      </div>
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
      onSignOut={() => void signOut()}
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
