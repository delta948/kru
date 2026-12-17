import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, ChevronDown, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole, LogOut, ShieldCheck, UserRound, Users, UserPlus, X, Check } from 'lucide-react'
import './login.css'
import App from './App'
import { auth, type Account, type AccountInput, type Role } from './api'

export const roleLabel: Record<Role, string> = {
  operator: 'Оператор',
  admin: 'Администратор',
  superadmin: 'Главный администратор',
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос'
}

export default function Access() {
  const [user, setUser] = useState<Account | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const checked = useRef(false)
  const [accountsOpen, setAccountsOpen] = useState(false)

  async function checkSession() {
    setError('')
    try { setUser(await auth.current()) }
    catch (error) { setError(message(error)) }
  }

  useEffect(() => {
    if (checked.current) return
    checked.current = true
    void checkSession()
  }, [])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try { setUser(await auth.login(String(form.get('username')), String(form.get('password')))) }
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

  if (user) return <>
    <App canEdit={user.role !== 'operator'} accountControls={<div className="account-bar">
      <Profile user={user} busy={busy} onAccounts={() => setAccountsOpen(true)} onLogout={signOut} />
      {error && <span role="alert">{error}</span>}
    </div>} />
    {user.role === 'superadmin' && accountsOpen && <AccountPanel onClose={() => setAccountsOpen(false)} />}
  </>

  return <main className="kru-login">
    {user === null && <div className="kru-intro" aria-hidden="true">
      <img src="/gps-emblem-transparent.png" width="1328" height="1184" alt="" />
    </div>}
    <section className="kru-brand">
      <div className="kru-seal">
        <EmblemHud />
        <img src="/gps-emblem-transparent.png" width="1328" height="1184" alt="Государственная пограничная служба Кыргызской Республики" />
      </div>
      <h1>Книга руководящих<br />указаний</h1>
      <p>Электронная информационная система</p>
    </section>
    <section className="kru-panel">
      <form onSubmit={signIn} aria-labelledby="login-title" aria-busy={busy}
        onPointerMove={event => {
          if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
          const card = event.currentTarget
          const bounds = card.getBoundingClientRect()
          card.style.setProperty('--light-x', `${event.clientX - bounds.left}px`)
          card.style.setProperty('--light-y', `${event.clientY - bounds.top}px`)
        }}>
        <div className="kru-mark"><ShieldCheck size={32} strokeWidth={1.65} aria-hidden="true" /></div>
        <h2 id="login-title">Вход в систему</h2>
        <p>Введите свои учётные данные для продолжения</p>
        {error && <div className="kru-error" role="alert"><CircleAlert size={19} />{error}</div>}
        {user === undefined ? (
          error ? <button type="button" className="kru-submit" onClick={checkSession}>Повторить</button>
            : <div className="kru-status" role="status"><LoaderCircle size={20} />Проверяем сеанс…</div>
        ) : <>
          <label htmlFor="login-name">Логин</label>
          <div className="kru-input">
            <UserRound aria-hidden="true" />
            <input id="login-name" name="username" autoComplete="username" placeholder="Введите логин" required />
          </div>
          <label htmlFor="login-password">Пароль</label>
          <div className="kru-input">
            <LockKeyhole aria-hidden="true" />
            <input id="login-password" name="password" type={visible ? 'text' : 'password'}
              autoComplete="current-password" placeholder="Введите пароль" required />
            <button type="button" aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
              onClick={() => setVisible(value => !value)}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <button className="kru-submit" disabled={busy}>
            {busy ? <span className="kru-progress" role="status"><LoaderCircle aria-hidden="true" />Входим…</span> : <>Войти<ArrowRight /></>}
          </button>
        </>}
      </form>
    </section>
  </main>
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
        <Users size={17} aria-hidden="true" />Пользователи
      </button>}
      <button type="button" disabled={busy} onClick={() => { close(); onLogout() }}>
        <LogOut size={17} aria-hidden="true" />Выйти
      </button>
    </div>
  </div>
}

function EmblemHud() {
  return <svg className="kru-hud" viewBox="-300 -300 600 600" aria-hidden="true">
    <defs>
      <pattern id="kru-grid" width="30" height="30" patternUnits="userSpaceOnUse">
        <path d="M0 30V0H30" fill="none" stroke="currentColor" strokeWidth="1" />
      </pattern>
      <radialGradient id="kru-fade">
        <stop offset="50%" stopColor="white" />
        <stop offset="100%" stopColor="white" stopOpacity="0" />
      </radialGradient>
      <mask id="kru-grid-mask"><circle r="440" fill="url(#kru-fade)" /></mask>
    </defs>
    <g mask="url(#kru-grid-mask)">
      <rect x="-440" y="-440" width="880" height="880" fill="url(#kru-grid)" opacity=".28" />
      <path d="M-440 0H440 M0 -440V440" stroke="currentColor" strokeDasharray="5 6" opacity=".55" />
    </g>
    {[278, 232, 190].map((radius, index) =>
      <g key={radius} className={`kru-orbit kru-orbit-${index}`} fill="none" stroke="currentColor">
        <circle r={radius} pathLength="360" strokeDasharray="54 6 19 11" strokeWidth="1.4" opacity=".7" />
        <circle r={radius - 5} pathLength="360" strokeDasharray="25 95" strokeWidth="4" />
        <circle r={radius + 10} pathLength="360" strokeDasharray=".23 2.77" strokeWidth="7" opacity=".62" />
        <circle r={radius + 12} pathLength="360" strokeDasharray=".4 14.6" strokeWidth="13" />
        <g className="kru-pulse">
          {[22, 12, 5].map(length =>
            <circle key={length} r={radius} pathLength="360" strokeDasharray={`${length} 360`}
              strokeDashoffset={length} strokeWidth="3" opacity=".38" strokeLinecap="round" />
          )}
          <circle cx={radius} r="3" fill="white" />
        </g>
      </g>
    )}
    {Array.from({ length: 32 }, (_, i) =>
      <circle key={i} className="kru-spark" cx={(i * 173) % 740 - 370} cy={(i * 97) % 530 - 265}
        r={1 + i % 3 * .55} fill="currentColor"
        style={{ animationDelay: `-${i * 1.3}s`, animationDuration: `${4 + i % 6}s` }} />
    )}
  </svg>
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

  return <div className="modal-backdrop accounts-overlay" onKeyDown={event => {
    if (event.key === 'Escape' && !busy) onClose()
  }}>
    <section className="modal account-panel" role="dialog" aria-modal="true" aria-labelledby="accounts-title">
      <header>
        <Users size={22} aria-hidden="true" />
        <h2 id="accounts-title">Пользователи</h2>
        <button type="button" autoFocus aria-label="Закрыть" onClick={onClose} disabled={busy}><X size={20} /></button>
      </header>
      {accounts === null ? <div className="accounts-status">
        {error ? <><p role="alert">{error}</p><button onClick={load}>Повторить</button></>
          : <span role="status">Загрузка…</span>}
      </div> : <div className="accounts-layout">
        <aside>
          <h3>Учётные записи <span>{accounts.length}</span></h3>
          <button className="accounts-add" type="button" disabled={busy || creating} onClick={() => edit()}>
            <UserPlus size={17} />Добавить пользователя
          </button>
          {accounts.length === 0 && <p>Пока нет пользователей</p>}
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
                  aria-label={account.active ? 'Доступ разрешён' : 'Доступ отключён'}
                  title={account.active ? 'Доступ разрешён' : 'Доступ отключён'} />
              </button>
            </li>
          })}</ul>
        </aside>
        <form className="account-form" onSubmit={save}>
          <h3>{creating ? 'Новый пользователь' : 'Редактирование пользователя'}</h3>
          {error && <p role="alert">{error}</p>}
          <fieldset disabled={busy}>
            <label>Логин
              <input value={draft.username} placeholder="Введите логин" autoComplete="off" maxLength={150} required
                onChange={event => setDraft({ ...draft, username: event.target.value })} />
            </label>
            <label>Роль
              <span className="account-role" data-role={draft.role}>
                <RoleIcon size={17} /><select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value === 'admin' ? 'admin' : 'operator' })}>
                  <option value="operator">Оператор</option><option value="admin">Администратор</option>
                </select><ChevronDown size={16} />
              </span>
            </label>
            <label>{creating ? 'Пароль' : 'Новый пароль'}
              <input type="password" autoComplete="new-password" value={draft.password ?? ''} minLength={8}
                placeholder={creating ? 'Минимум 8 символов' : 'Оставьте пустым, чтобы не менять'}
                required={creating} onChange={event => setDraft({ ...draft, password: event.target.value })} />
            </label>
            <label className="account-access">Доступ к системе
              <input type="checkbox" role="switch" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />
            </label>
            <button className="accounts-save" type="submit">
              {busy ? <LoaderCircle className="spin" size={17} /> : creating ? <UserPlus size={17} /> : <Check size={17} />}
              {busy ? 'Сохранение…' : creating ? 'Создать' : 'Сохранить'}
            </button>
          </fieldset>
        </form>
      </div>}
    </section>
  </div>
}
