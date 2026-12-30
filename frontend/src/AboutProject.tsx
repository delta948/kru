import { translate } from './i18n'
import Modal from "./Modal"
import { useState } from 'react'
import { Code2, Crown, Info, X } from 'lucide-react'
import './about.css'

const team = [
  { get role() { return translate("Основатель проекта") }, Icon: Crown },
  { get role() { return translate("Разработчик") }, Icon: Code2 },
]

export default function AboutProject() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="about-open" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Info size={17} aria-hidden="true" />{translate("О проекте")}
    </button>
    <Modal onDismiss={() => setOpen(false)}>{open && <section className="modal about-project" aria-labelledby="about-title">
      <div className="about-inner">
        <header>
          <h2 id="about-title"><Info />{translate("О проекте")}</h2>
          <button type="button" aria-label={translate("Закрыть")} onClick={() => setOpen(false)}><X size={21} /></button>
        </header>
        <p>{translate("Электронная система поиска, просмотра и хранения документов.")}</p>
        <div className="about-team">
          {team.map(({ role, Icon }) => (
            <article key={role}>
              <Icon size={48} aria-hidden="true" />
              <div>
                <h3>{role}</h3>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>}</Modal>
  </>
}
