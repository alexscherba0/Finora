import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  ArrowDownUp, CalendarDays, ChartNoAxesCombined, ChevronRight, CirclePlus,
  Ellipsis, House, Layers2, LogOut, PiggyBank, Settings, Wallet, WalletCards,
} from 'lucide-react';
import { errorMessage, FinoraApi, hasStoredSession, type Account, type Capital, type CatalogCurrency, type Category, type Transaction } from './api';
import { Brand, Login, PasswordForm } from './auth';
import { Accounts, EmptyPanel } from './finance';
import { AnalyticsReport, Dashboard } from './dashboard';
import { History, TransactionForm } from './ledger';
import { Categories, CurrencySettings } from './settings';
import { Savings } from './savings';
import { Budgets } from './budgets';
import { FinancialCalendar } from './recurring';

const primarySections = [
  { id: 'home', label: 'Главная', icon: House, message: '' },
  { id: 'transactions', label: 'Операции', icon: ArrowDownUp, message: '' },
  { id: 'add', label: 'Добавить', icon: CirclePlus, message: '' },
  { id: 'goals', label: 'Копилки', icon: PiggyBank, message: '' },
  { id: 'more', label: 'Ещё', icon: Ellipsis, message: '' },
];

const otherSections = [
  { id: 'accounts', label: 'Счета', icon: WalletCards, message: '' },
  { id: 'categories', label: 'Категории', icon: Layers2, message: '' },
  { id: 'currencies', label: 'Валюты и курсы', icon: ArrowDownUp, message: '' },
  { id: 'budget', label: 'Бюджет', icon: Wallet, message: '' },
  { id: 'analytics', label: 'Аналитика', icon: ChartNoAxesCombined, message: 'Здесь появятся графики и отчёты.' },
  { id: 'calendar', label: 'Календарь', icon: CalendarDays, message: '' },
  { id: 'settings', label: 'Настройки', icon: Settings, message: '' },
];

const sections = [...primarySections, ...otherSections];
const financialSections = ['home', 'analytics', 'transactions', 'add', 'accounts', 'categories', 'goals', 'budget', 'calendar'];

interface FinanceData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}

function readHash() {
  return window.location.hash.slice(1);
}

function subscribeToHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export default function App() {
  const [username, setUsername] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [restoring, setRestoring] = useState(hasStoredSession);
  const [restoreError, setRestoreError] = useState('');
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [api] = useState(() => new FinoraApi(() => {
    setUsername(null);
    setNotice('Сеанс завершён. Войдите ещё раз.');
  }));

  useEffect(() => {
    if (!restoring) return;
    let active = true;
    api.restore().then(session => {
      if (!active) return;
      setUsername(session?.username ?? null);
      setRestoring(false);
    }).catch(error => {
      if (active) setRestoreError(errorMessage(error, 'Не удалось восстановить сеанс. Попробуйте ещё раз.'));
    });
    return () => { active = false; };
  }, [api, restoring, restoreAttempt]);

  if (restoring) {
    return (
      <main className="login-screen"><div className="login-card"><Brand />
        <div className="panel form-panel">
          <p role={restoreError ? 'alert' : 'status'}>{restoreError || 'Восстанавливаем сеанс…'}</p>
          {restoreError && <div className="actions">
            <button className="button primary" onClick={() => { setRestoreError(''); setRestoreAttempt(attempt => attempt + 1); }}>Повторить</button>
            <button className="button secondary" onClick={() => { api.clear(); setRestoring(false); }}>Ко входу</button>
          </div>}
        </div>
      </div></main>
    );
  }
  if (!username) return <Login api={api} onLogin={setUsername} notice={notice} />;
  return <Workspace api={api} username={username} onEnd={message => { setNotice(message); setUsername(null); }} />;
}

function Workspace({ api, username, onEnd }: { api: FinoraApi; username: string; onEnd: (message: string) => void }) {
  const hash = useSyncExternalStore(subscribeToHash, readHash);
  const current = sections.find(({ id }) => id === hash) ?? primarySections[0];
  const isOtherSection = otherSections.some(({ id }) => id === current.id);
  const [data, setData] = useState<FinanceData>();
  const [revision, setRevision] = useState(0);
  const [dataError, setDataError] = useState('');
  const [catalog, setCatalog] = useState<CatalogCurrency[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [capital, setCapital] = useState<Capital>();
  const [capitalLoading, setCapitalLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  function reload() {
    setDataError('');
    setRevision(value => value + 1);
  }

  useEffect(() => {
    let active = true;
    Promise.all([api.accounts(), api.categories(), api.transactionsPage({ size: 5 })])
      .then(([accounts, categories, recent]) => {
        if (active) setData({ accounts, categories, transactions: recent.items });
      })
      .catch(error => {
        if (active) setDataError(errorMessage(error, 'Не удалось загрузить финансовые данные.'));
      });
    return () => { active = false; };
  }, [api, revision]);

  useEffect(() => {
    let active = true;
    api.currencyCatalog().then(result => { if (active) setCatalog(result); })
      .catch(error => { if (active) setCatalogError(errorMessage(error, 'Не удалось загрузить справочник валют.')); });
    return () => { active = false; };
  }, [api, catalogAttempt]);

  useEffect(() => {
    let active = true;
    setCapitalLoading(true);
    api.capital().then(result => { if (active) setCapital(result); })
      .catch(() => { if (active) setCapital(undefined); })
      .finally(() => { if (active) setCapitalLoading(false); });
    return () => { active = false; };
  }, [api, revision]);

  function onAccountChanged(account?: Account) {
    if (account) {
      setData(existing => existing && {
        ...existing,
        accounts: existing.accounts.some(item => item.id === account.id)
          ? existing.accounts.map(item => item.id === account.id ? account : item)
          : [...existing.accounts, account],
      });
    }
    reload();
  }

  function onTransactionSaved() {
    reload();
    window.location.hash = '#transactions';
  }

  async function logout() {
    setSigningOut(true);
    setLogoutError('');
    try {
      await api.logout();
      onEnd('Вы вышли из аккаунта.');
    } catch (error) {
      setLogoutError(errorMessage(error, 'Не удалось выйти. Попробуйте ещё раз.'));
    } finally {
      setSigningOut(false);
    }
  }

  function renderSection() {
    if (financialSections.includes(current.id)) {
      if (!data) return dataError ? null : <p className="muted" role="status">Загружаем данные…</p>;
      const { accounts, categories, transactions } = data;
      switch (current.id) {
        case 'home': return <Dashboard api={api} accounts={accounts} transactions={transactions} capital={capital} capitalLoading={capitalLoading} />;
        case 'analytics': return <AnalyticsReport api={api} />;
        case 'accounts': return <Accounts api={api} accounts={accounts} catalog={catalog} onChanged={onAccountChanged} renderHistory={account => (
          <History key={account.id} api={api} accounts={accounts} categories={categories} accountId={account.id} revision={revision} onChanged={reload} />
        )} />;
        case 'add': return <TransactionForm api={api} accounts={accounts} categories={categories} onSaved={onTransactionSaved} />;
        case 'transactions': return <History api={api} accounts={accounts} categories={categories} revision={revision} onChanged={reload} />;
        case 'categories': return <Categories api={api} categories={categories} onChanged={reload} />;
        case 'goals': return <Savings api={api} accounts={accounts} onChanged={reload} />;
        case 'budget': return <Budgets api={api} categories={categories} baseCurrency={capital?.baseCurrency ?? 'BYN'} />;
        case 'calendar': return <FinancialCalendar api={api} accounts={accounts} categories={categories} onChanged={reload} />;
      }
    }
    if (current.id === 'settings') {
      return <PasswordForm api={api} onChanged={() => onEnd('Пароль изменён. Войдите с новым паролем.')} />;
    }
    if (current.id === 'currencies') {
      if (catalogError) {
        return <div className="error-panel">
          <p className="form-error" role="alert">{catalogError}</p>
          <button className="button secondary" onClick={() => { setCatalogError(''); setCatalogAttempt(value => value + 1); }}>Повторить</button>
        </div>;
      }
      return catalog.length ? <CurrencySettings api={api} catalog={catalog} onChanged={reload} />
        : <p className="muted" role="status">Загружаем валюты…</p>;
    }
    if (current.id === 'more') {
      return <nav aria-label="Дополнительные разделы">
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
      </nav>;
    }
    return <EmptyPanel title={current.message} />;
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Brand home />
        <div className="header-actions">
          <a href="#settings" className="identity">{username}</a>
          <button className="button secondary" onClick={logout} disabled={signingOut}>
            <LogOut aria-hidden="true" size={17} />{signingOut ? 'Выход…' : 'Выйти'}
          </button>
        </div>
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
        <h1>{current.id === 'add' ? 'Новая операция' : current.label}</h1>
        {logoutError && <p className="form-error" role="alert">{logoutError}</p>}
        {dataError && financialSections.includes(current.id) && <div className="error-panel">
          <p className="form-error" role="alert">{dataError}</p>
          <button className="button secondary" onClick={reload}>Повторить</button>
        </div>}
        {renderSection()}
      </main>
    </div>
  );
}
