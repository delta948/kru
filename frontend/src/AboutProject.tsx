import { translate } from './i18n'
import Modal from "./Modal"
import { useState } from 'react'
import { Code2, Crown, Info, X } from 'lucide-react'
import portraits from './project-team.png'
import './about.css'

const team = [
  { name: 'Молдаалиев Аскат Камчибекович', get role() { return translate("Основатель проекта") }, left: 801, Icon: Crown },
  { name: 'Назирбаев Урмат Бакытбекович', get role() { return translate("Разработчик") }, left: 77, Icon: Code2 },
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
        <p>{translate("«Книга руководящих указаний пограничного контроля» — электронная система для поиска, просмотра и хранения руководящих документов.")}</p>
        <div className="about-team">
          {team.map(({ name, role, left, Icon }) => (
            <article key={name}>
              <svg viewBox={`${left} 39 670 645`} role="img" aria-label={name}>
                <image href={portraits} width="1536" height="1024" />
              </svg>
              <div>
                <span><Icon size={17} aria-hidden="true" />{role}</span>
                <h3>{name}</h3>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>}</Modal>
  </>
}
