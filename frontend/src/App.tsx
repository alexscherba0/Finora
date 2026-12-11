import { useSyncExternalStore } from 'react';
import {
  ArrowDownUp, CalendarDays, ChartNoAxesCombined, ChevronRight, CirclePlus,
  Ellipsis, House, PiggyBank, Settings, Wallet, WalletCards,
} from 'lucide-react';

const primarySections = [
  { id: 'home', label: 'Главная', icon: House, message: 'Здесь появятся баланс счетов и последние операции.' },
  { id: 'transactions', label: 'Операции', icon: ArrowDownUp, message: 'Здесь будет история доходов, расходов и переводов.' },
  { id: 'add', label: 'Добавить', icon: CirclePlus, message: 'Форма добавления операции появится после подключения финансового учёта.' },
  { id: 'goals', label: 'Копилки', icon: PiggyBank, message: 'Здесь можно будет отслеживать накопления и финансовые цели.' },
  { id: 'more', label: 'Ещё', icon: Ellipsis, message: '' },
];

const otherSections = [
  { id: 'accounts', label: 'Счета', icon: WalletCards, message: 'Здесь можно будет управлять счетами и валютами.' },
  { id: 'budget', label: 'Бюджет', icon: Wallet, message: 'Здесь можно будет планировать расходы и задавать лимиты.' },
  { id: 'analytics', label: 'Аналитика', icon: ChartNoAxesCombined, message: 'Здесь появятся графики и отчёты.' },
  { id: 'calendar', label: 'Календарь', icon: CalendarDays, message: 'Здесь будут видны предстоящие платежи.' },
  { id: 'settings', label: 'Настройки', icon: Settings, message: 'Здесь будут настройки приложения и управление данными.' },
];

const sections = [...primarySections, ...otherSections];

function readHash() {
  return window.location.hash.slice(1);
}

function subscribeToHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export default function App() {
  const hash = useSyncExternalStore(subscribeToHash, readHash);
  const current = sections.find(({ id }) => id === hash) ?? primarySections[0];
  const isOtherSection = otherSections.some(({ id }) => id === current.id);

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="Finora — главная">
          <WalletCards aria-hidden="true" size={21} />
          Finora
        </a>
      </header>

      <nav className="navigation" aria-label="Основная навигация">
        {primarySections.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            className={id === 'more' && isOtherSection ? 'parent-section' : undefined}
            href={`#${id}`}
            aria-current={current.id === id ? 'page' : undefined}
          >
            <Icon aria-hidden="true" size={22} strokeWidth={1.8} />
            <span>{label}</span>
          </a>
        ))}
      </nav>

      <main className="content">
        {isOtherSection && <a className="back" href="#more">Все разделы</a>}
        <h1>{current.label}</h1>
        {current.id === 'more' ? (
          <nav aria-label="Дополнительные разделы">
            <ul className="section-list">
              {otherSections.map(({ id, label, icon: Icon }) => (
                <li key={id}>
                  <a href={`#${id}`}>
                    <Icon aria-hidden="true" size={21} strokeWidth={1.8} />
                    {label}
                    <ChevronRight className="chevron" aria-hidden="true" size={18} />
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : (
          <section className="empty-panel" aria-label="Состояние раздела">
            <span className="empty-icon"><current.icon aria-hidden="true" size={26} strokeWidth={1.7} /></span>
            <p>{current.message}</p>
          </section>
        )}
      </main>
    </div>
  );
}
