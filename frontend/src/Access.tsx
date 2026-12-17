import { useEffect, useRef, useState, type FormEvent } from 'react'
import App from './App'
import { auth, type Account, type AccountInput, type Role } from './api'

export const roleLabel: Record<Role, string> = {
  operator: 'Оператор',
  admin: 'Администратор',
  superadmin: 'Суперадминистратор',
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос'
}

export default function Access() {
  const [user, setUser] = useState<Account | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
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
    try { await auth.logout(); setUser(null); setAccountsOpen(false) }
    catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  if (user) return <>
    <App canEdit={user.role !== 'operator'} accountControls={<div className="account-bar">
      <span>{user.username} · {roleLabel[user.role]}</span>
      {user.role === 'superadmin' && <button className="button secondary" onClick={() => setAccountsOpen(true)}>Пользователи</button>}
      <button className="button secondary" disabled={busy} onClick={signOut}>Выйти</button>
      {error && <span role="alert">{error}</span>}
    </div>} />
    {user.role === 'superadmin' && accountsOpen && <AccountPanel onClose={() => setAccountsOpen(false)} />}
  </>

  return <main className="sign-in">
    <form className="modal" onSubmit={signIn}>
      <div className="modal-head"><h2>Вход в книгу руководящих указаний</h2></div>
      <div className="form-body">
        {error && <p role="alert">{error}</p>}
        {user === undefined ? (
          error ? <button type="button" className="button secondary" onClick={checkSession}>Повторить</button> : <p>Проверяем сеанс…</p>
        ) : <>
          <label className="form-field">Логин<input name="username" autoComplete="username" required autoFocus /></label>
          <label className="form-field">Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="button primary" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
        </>}
      </div>
    </form>
  </main>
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

  return <div className="modal-backdrop">
    <section className="modal account-panel" role="dialog" aria-modal="true" aria-labelledby="accounts-title">
      <div className="modal-head">
        <h2 id="accounts-title">Пользователи</h2>
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Закрыть</button>
      </div>
      <div className="form-body">
        {error && <p role="alert">{error}</p>}
        {accounts === null ? (
          error ? <button type="button" className="button secondary" onClick={load}>Повторить</button> : <p>Загрузка…</p>
        ) : <>
          {accounts.length > 0 && <ul className="account-list">{accounts.map(account => (
            <li key={account.id}>
              <button type="button" className="button secondary" disabled={busy} aria-pressed={selected === account.id} onClick={() => edit(account)}>
                {account.username} · {roleLabel[account.role]}{account.active ? '' : ' · отключён'}
              </button>
            </li>
          ))}</ul>}
          {selected !== undefined && <button type="button" className="button secondary" disabled={busy} onClick={() => edit()}>Добавить пользователя</button>}
          <form className="account-form" onSubmit={save}>
            <h3>{selected === undefined ? 'Новый пользователь' : 'Редактирование пользователя'}</h3>
            <fieldset disabled={busy}>
              <label className="form-field">Логин<input value={draft.username} autoComplete="off" maxLength={150} required onChange={event => setDraft({ ...draft, username: event.target.value })} /></label>
              <label className="form-field">Роль<select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value === 'admin' ? 'admin' : 'operator' })}>
                <option value="operator">Оператор</option><option value="admin">Администратор</option>
              </select></label>
              <label className="form-field">{selected === undefined ? 'Пароль' : 'Новый пароль'}<input type="password" autoComplete="new-password" value={draft.password ?? ''} minLength={8} required={selected === undefined} onChange={event => setDraft({ ...draft, password: event.target.value })} /></label>
              <label><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} /> Доступ разрешён</label>
              <button className="button primary" type="submit">{selected === undefined ? 'Создать' : 'Сохранить'}</button>
            </fieldset>
          </form>
        </>}
      </div>
    </section>
  </div>
}
