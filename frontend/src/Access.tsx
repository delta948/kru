import { translate, currentLanguage, switchLanguage } from './i18n'
import Modal from './Modal'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, ChevronDown, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole, LogOut, ShieldCheck, UserRound, Users, UserPlus, X, Check } from 'lucide-react'
import './login.css'
import App from './App'
import { auth, type Account, type AccountInput, type Role } from './api'

export const roleLabel: Record<Role, string> = {
  get operator() { return translate("Оператор") },
  get admin() { return translate("Администратор") },
  get superadmin() { return translate("Главный администратор") },
}

function message(error: unknown) {
  return error instanceof Error ? error.message : translate("Не удалось выполнить запрос")
}

export default function Access() {
  const [language, setLanguage] = useState(currentLanguage)
  const [user, setUser] = useState<Account | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [visible, setVisible] = useState(false)
  const checked = useRef(false)
  const [accountsOpen, setAccountsOpen] = useState(false)

  async function checkSession() {
    setError('')
    try { const current = await auth.current(); setUser(current); if (current) setLoginOpen(false) }
    catch (error) { setError(message(error)) }
  }

  useEffect(() => {
    if (checked.current) return
    checked.current = true
    void checkSession()
  }, [])

  // Recheck open sessions after a role change or a logout in another tab.
  useEffect(() => {
    if (!user || busy) return
    let active = true
    let pending = false
    async function verify() {
      if (pending || document.hidden) return
      pending = true
      try {
        const current = await auth.current()
        if (active && (current?.id !== user?.id || current?.role !== user?.role)) {
          setAccountsOpen(false)
          setUser(current)
        }
      } catch {
        // A transient network error does not establish a change of identity.
      } finally { pending = false }
    }
    const interval = window.setInterval(verify, 15000)
    window.addEventListener('focus', verify)
    document.addEventListener('visibilitychange', verify)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', verify)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [user, busy])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try { setUser(await auth.login(String(form.get('username')), String(form.get('password')))); setLoginOpen(false); setVisible(false) }
    catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  async function signOut() {
    setBusy(true)
    setError('')
    try { await auth.logout(); setVisible(false); setUser(null); setAccountsOpen(false) }
    catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  function dismissLogin() {
    if (busy) return
    setLoginOpen(false)
    setVisible(false)
    if (user !== undefined) setError('')
  }

  if (user === undefined && !error) return null

  return <>
    <App workspaceKey={user ? user.id + '-' + user.role : 'guest'} languageControl={<button type="button" className="about-open language-toggle"
      aria-label={language === 'ru' ? 'Кыргызча' : 'Русский'}
      onClick={() => setLanguage(switchLanguage())}>
      <span aria-current={language === 'ru'}>РУС</span> / <span aria-current={language === 'ky'}>КЫР</span>
    </button>} key={user ? user.id + '-' + user.role : 'guest'} guest={!user} canEdit={user?.role === 'admin' || user?.role === 'superadmin'}
      accountControls={user ? <div className="account-bar">
        <Profile user={user} busy={busy} onAccounts={() => setAccountsOpen(true)} onLogout={signOut} />
        {error && <span role="alert">{error}</span>}
      </div> : <button className="admin-entry" aria-haspopup="dialog" onClick={() => setLoginOpen(true)}>
        <ShieldCheck size={19} aria-hidden="true" />{translate("Вход для администратора")}
      </button>} />
    <Modal className="accounts-overlay">{user?.role === 'superadmin' && accountsOpen && <AccountPanel onClose={() => setAccountsOpen(false)} />}</Modal>
    <Modal className="login-dialog" onDismiss={dismissLogin}>
      {loginOpen && !user && <section className="modal kru-panel">
      <form onSubmit={signIn} aria-labelledby="login-title" aria-busy={busy}
        onPointerMove={event => {
          if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
          const card = event.currentTarget
          const bounds = card.getBoundingClientRect()
          card.style.setProperty('--light-x', `${event.clientX - bounds.left}px`)
          card.style.setProperty('--light-y', `${event.clientY - bounds.top}px`)
        }}>
        <button className="login-close" type="button" aria-label={translate("Закрыть")} disabled={busy} onClick={dismissLogin}><X /></button>
        <div className="kru-mark"><ShieldCheck size={32} strokeWidth={1.65} aria-hidden="true" /></div>
        <h2 id="login-title">{translate("Вход в систему")}</h2>
        <div className="login-message">
          {error ? <div className="kru-error" role="alert"><CircleAlert size={19} />{error}</div>
            : <p>{translate("Введите свои учётные данные для продолжения")}</p>}
        </div>
        {user === undefined ? (
          error ? <button type="button" className="kru-submit" onClick={checkSession}>{translate("Повторить")}</button>
            : <div className="kru-status" role="status"><LoaderCircle size={20} />{translate("Проверяем сеанс…")}</div>
        ) : <>
          <label htmlFor="login-name">{translate("Логин")}</label>
          <div className="kru-input">
            <UserRound aria-hidden="true" />
            <input id="login-name" data-initial-focus name="username" autoComplete="username" placeholder={translate("Введите логин")} required />
          </div>
          <label htmlFor="login-password">{translate("Пароль")}</label>
          <div className="kru-input">
            <LockKeyhole aria-hidden="true" />
            <input id="login-password" name="password" type={visible ? 'text' : 'password'}
              autoComplete="current-password" placeholder={translate("Введите пароль")} required />
            <button type="button" aria-label={visible ? translate("Скрыть пароль") : translate("Показать пароль")}
              onClick={() => setVisible(value => !value)}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <button className="kru-submit" disabled={busy}>
            {busy ? <span className="kru-progress" role="status"><LoaderCircle aria-hidden="true" />{translate("Входим…")}</span> : <>{translate("Войти")}<ArrowRight /></>}
          </button>
        </>}
      </form>
      </section>}
    </Modal>
  </>
}

function Profile({ user, busy, onAccounts, onLogout }: {
  user: Account
  busy: boolean
  onAccounts: () => void
  onLogout: () => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return <div className="profile" ref={root}
    onKeyDown={event => { if (open && event.key === 'Escape') close() }}>
    <button type="button" className="profile-trigger" ref={trigger} aria-expanded={open}
      aria-controls="profile-actions" disabled={busy} onClick={() => setOpen(!open)}>
      <span className="profile-shield"><ShieldCheck size={20} aria-hidden="true" /></span>
      <span className="profile-info">
        <strong title={user.username}>{user.username}</strong>
        <small>{roleLabel[user.role]}</small>
      </span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id="profile-actions" className="profile-actions">
      {user.role === 'superadmin' && <button type="button" onClick={() => { close(); onAccounts() }}>
        <Users size={17} aria-hidden="true" />{translate("Пользователи")}
      </button>}
      <button type="button" disabled={busy} onClick={() => { close(); onLogout() }}>
        <LogOut size={17} aria-hidden="true" />{translate("Выйти")}
      </button>
    </div>
  </div>
}

const blankAccount: AccountInput = { username: '', role: 'operator', active: true }

export function AccountPanel({ onClose }: { onClose: () => void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [selected, setSelected] = useState<number>()
  const [draft, setDraft] = useState(blankAccount)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setError('')
    try { setAccounts(await auth.accounts()) }
    catch (error) { setError(message(error)) }
  }

  useEffect(() => { void load() }, [])

  function edit(account?: Account) {
    setSelected(account?.id)
    setError('')
    if (account && account.role !== 'superadmin') {
      setDraft({ username: account.username, role: account.role, active: account.active })
    } else {
      setDraft(blankAccount)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const saved = await auth.saveAccount({ ...draft, password: draft.password || undefined }, selected)
      setAccounts(previous => [...(previous ?? []).filter(account => account.id !== saved.id), saved]
        .sort((first, second) => first.username.localeCompare(second.username)))
      edit(saved)
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  const creating = selected === undefined
  const RoleIcon = draft.role === 'admin' ? ShieldCheck : UserRound

  return <div className="accounts-content" onKeyDown={event => {
    if (event.key === 'Escape' && !busy) onClose()
  }}>
    <section className="modal account-panel">
      <header>
        <Users size={22} aria-hidden="true" />
        <h2 id="accounts-title">{translate("Пользователи")}</h2>
        <button type="button" autoFocus aria-label={translate("Закрыть")} onClick={onClose} disabled={busy}><X size={20} /></button>
      </header>
      {accounts === null ? <div className="accounts-status">
        {error ? <><p role="alert">{error}</p><button onClick={load}>{translate("Повторить")}</button></>
          : <span role="status">{translate("Загрузка…")}</span>}
      </div> : <div className="accounts-layout">
        <aside>
          <h3>{translate("Учётные записи")} <span>{accounts.length}</span></h3>
          <button className="accounts-add" type="button" disabled={busy || creating} onClick={() => edit()}>
            <UserPlus size={17} />{translate("Добавить пользователя")}
          </button>
          {accounts.length === 0 && <p>{translate("Пока нет пользователей")}</p>}
          <ul className="account-list">{accounts.map(account => {
            const Icon = account.role === 'admin' ? ShieldCheck : UserRound
            return <li key={account.id} data-role={account.role}>
              <button type="button" disabled={busy} aria-pressed={selected === account.id} onClick={() => edit(account)}>
                <span className="account-avatar" aria-hidden="true">{account.username.slice(0, 2).toUpperCase()}</span>
                <span className="account-identity">
                  <strong title={account.username}>{account.username}</strong>
                  <small><Icon size={14} />{roleLabel[account.role]}</small>
                </span>
                <span className="account-dot" data-active={account.active} role="img"
                  aria-label={account.active ? translate("Доступ разрешён") : translate("Доступ отключён")}
                  title={account.active ? translate("Доступ разрешён") : translate("Доступ отключён")} />
              </button>
            </li>
          })}</ul>
        </aside>
        <form className="account-form" onSubmit={save}>
          <h3>{creating ? translate("Новый пользователь") : translate("Редактирование пользователя")}</h3>
          {error && <p role="alert">{error}</p>}
          <fieldset disabled={busy}>
            <label>{translate("Логин")}
              <input value={draft.username} placeholder={translate("Введите логин")} autoComplete="off" maxLength={150} required
                onChange={event => setDraft({ ...draft, username: event.target.value })} />
            </label>
            <label>{translate("Роль")}
              <span className="account-role" data-role={draft.role}>
                <RoleIcon size={17} /><select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value === 'admin' ? 'admin' : 'operator' })}>
                  <option value="operator">{translate("Оператор")}</option><option value="admin">{translate("Администратор")}</option>
                </select><ChevronDown size={16} />
              </span>
            </label>
            <label>{creating ? translate("Пароль") : translate("Новый пароль")}
              <input type="password" autoComplete="new-password" value={draft.password ?? ''} minLength={8}
                placeholder={creating ? translate("Минимум 8 символов") : translate("Оставьте пустым, чтобы не менять")}
                required={creating} onChange={event => setDraft({ ...draft, password: event.target.value })} />
            </label>
            <label className="account-access">{translate("Доступ к системе")}
              <input type="checkbox" role="switch" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />
            </label>
            <button className="accounts-save" type="submit">
              {busy ? <LoaderCircle className="spin" size={17} /> : creating ? <UserPlus size={17} /> : <Check size={17} />}
              {busy ? translate("Сохранение…") : creating ? translate("Создать") : translate("Сохранить")}
            </button>
          </fieldset>
        </form>
      </div>}
    </section>
  </div>
}
