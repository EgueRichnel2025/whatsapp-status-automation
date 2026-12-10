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
    return 'L’API a refusé cette session. Reconnectez-vous puis réessayez.'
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
  return <span className="mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none">
    <rect width="32" height="32" fill="currentColor" />
    <path d="M8 9H24M8 15.5H19M8 22H24" stroke="#F5F0E7" strokeWidth="2" strokeLinecap="square" />
  </svg></span>
}

function Brand() {
  return <div className="brand"><Mark /><span className="brand-word">STATUS</span><span className="brand-slash">/</span><span className="brand-caption">STUDIO</span></div>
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
          setMessage({ kind: 'success', text: 'Compte créé. Consultez votre boîte e-mail pour confirmer votre adresse avant de vous connecter.' })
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
        <header className="intro-header"><Brand /><span className="intro-label">OUTIL DE PRÉPARATION · V1</span></header>
        <div className="intro-content">
          <span className="eyebrow"><i /> LE COIN DES PUBLICATIONS</span>
          <h1>Un bon statut,<br /><em>ça se prépare.</em></h1>
          <p>Vos idées, vos visuels et vos prochains messages réunis dans un seul espace de travail.</p>
          <div className="editor-preview">
            <div className="preview-heading"><span>APERÇU / 001</span><span>EXEMPLE DE CRÉATION</span></div>
            <div className="preview-layout">
              <div className="story-art">
                <span className="story-code">LT — 01</span>
                <span className="story-overline">LA TERRASSE · MENU DU JOUR</span>
                <strong>FAITES<br /><em>UNE PAUSE.</em></strong>
                <span className="story-bottom">DU FRAIS, DU BON.<br />À VOTRE RYTHME.</span>
                <span className="story-price">DÈS 2 500 F</span>
              </div>
              <div className="preview-description">
                <span className="preview-number">01</span>
                <strong>Un exemple de statut</strong>
                <p>Format vertical<br />Pensé pour WhatsApp</p>
                <span className="preview-tag">APERÇU FICTIF</span>
              </div>
            </div>
            <div className="preview-footer"><span>FORMAT 9:16</span><span>PRÉPARATION VISUELLE</span><span>01 / 03</span></div>
          </div>
          <div className="intro-notes"><span>IMAGINER</span><b>—</b><span>PRÉPARER</span><b>—</b><span>ORGANISER</span></div>
        </div>
        <footer className="intro-footer"><span>Pour les commerces, restaurants et petites équipes.</span><span>BÉNIN / V1</span></footer>
      </section>

      <section className="form-panel">
        <div className="form-top"><span className="mobile-brand"><Brand /></span><span className="secure"><i /> ACCÈS AU COMPTE</span></div>
        <div className="auth-card">
          <span className="eyebrow">VOTRE ESPACE</span>
          <h2>{mode === 'signin' ? 'Connexion' : 'Créer un compte'}</h2>
          <p className="form-lead">{mode === 'signin' ? 'Retrouvez vos espaces et vos préparations.' : 'Quelques informations pour ouvrir votre espace.'}</p>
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
          <div className="privacy-note"><span aria-hidden="true">↳</span><p>Connexion sécurisée. Vos identifiants sont gérés par Supabase Auth ; ils ne sont pas stockés dans notre base métier.</p></div>
          <div className="install-area"><InstallButton /></div>
        </div>
        <footer className="form-footer"><span>STATUS / STUDIO</span><span>VERSION DE TRAVAIL · 2026</span></footer>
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
      <span className="eyebrow">OUVERTURE D’ESPACE / 01</span>
      <h1>On commence par votre activité.</h1>
      <p>Donnez un nom à votre espace. Vous pourrez ensuite y retrouver vos préparations et les personnes qui y travaillent.</p>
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
      <Brand /><span className="side-caption">MENU PRINCIPAL</span>
      <div className="nav-item selected"><span>01</span> Vue générale</div>
      <div className="nav-item disabled"><span>02</span> Contenus <small>À VENIR</small></div>
      <div className="nav-item disabled"><span>03</span> Calendrier <small>À VENIR</small></div>
      <div className="nav-item disabled"><span>04</span> Publications <small>À VENIR</small></div>
      <div className="side-bottom"><div className="user-row"><span className="avatar">{displayName.slice(0, 1).toUpperCase()}</span><div><strong>{displayName}</strong><small>{profile.email}</small></div></div><button className="text-button" onClick={onSignOut}>Se déconnecter</button></div>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-bar"><span>ESPACE / <strong>{active.name}</strong></span><span className="online"><i /> COMPTE CONNECTÉ</span></header>
      <div className="dashboard-content">
        <div className="welcome"><div><span className="eyebrow">VOTRE ESPACE DE TRAVAIL / 01</span><h1>Bonjour{displayName ? ', ' + displayName.split(' ')[0] : ''}.</h1><p>Voici où en est votre atelier.</p></div><InstallButton /></div>
        <section className="business-card"><div className="business-symbol">S/</div><div><span>ESPACE ACTIF</span><h2>{active.name}</h2><p>{active.slug} <span>·</span> {active.timezone}</p></div><b>{active.role === 'owner' ? 'PROPRIÉTAIRE' : active.role.toUpperCase()}</b></section>
        <div className="section-title"><div><span className="eyebrow">VOTRE ATELIER</span><h2>La suite du travail.</h2><p>Les prochains outils prendront place ici.</p></div></div>
        <div className="module-list">
          <article className="module-row"><span className="module-index">01</span><div><h3>Bibliothèque de contenus</h3><p>Retrouver textes, images et vidéos au même endroit.</p></div><small>EN PRÉPARATION</small></article>
          <article className="module-row"><span className="module-index">02</span><div><h3>Calendrier éditorial</h3><p>Poser les idées et organiser les prochaines dates.</p></div><small>EN PRÉPARATION</small></article>
          <article className="module-row"><span className="module-index">03</span><div><h3>Comptes et publications</h3><p>Suivre les connexions et les actions disponibles.</p></div><small>EN ATTENTE</small></article>
        </div>
        <section className="notice"><span>!</span><div><strong>Connexion WhatsApp indisponible pour le moment.</strong><p>Nous ne connectons aucun compte client tant que les conditions techniques et contractuelles de publication ne sont pas validées.</p></div><b>NON ACTIVÉ</b></section>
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
