import { useCallback, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronRight, Eye, EyeOff,
  PiggyBank, Plus,
} from 'lucide-react';
import { type Account, type Analytics, type Capital, type ConvertedAmount, type Currency, type FinoraApi, type Transaction } from './api';
import { AccountCard, EmptyPanel, Money, TransactionList } from './finance';
import { todayInMinsk } from './form';
import { formatDate } from './dates';
import { PlanningError, usePlanningData } from './planning';
import { PaymentList } from './recurring';
import { IconButton, useAmountVisibility } from './ui';
import './dashboard.css';

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const fullMonthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const todayFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const axisFormat = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const percentFormat = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 0 });
const chartColors = ['--primary', '--lavender', '--success', '--warning', '--danger'];
const periodLengths = [1, 3, 6] as const;
type PeriodLength = typeof periodLengths[number];

function currentRange(length: PeriodLength) {
  const today = todayInMinsk();
  const [year, month] = today.split('-').map(Number);
  return {
    from: new Date(Date.UTC(year, month - length, 1)).toISOString().slice(0, 10),
    to: today,
  };
}

function ConvertedValue({ value, currency }: { value: ConvertedAmount; currency: Currency }) {
  if (!value.missingCurrencies.length) {
    return <Money amount={value.total ?? value.knownTotal} currency={currency} />;
  }
  return <span className="converted-value">
    <span>Известно <Money amount={value.knownTotal} currency={currency} /></span>
    <small>Нет курса для {value.missingCurrencies.join(', ')}</small>
  </span>;
}

function DashLink({ href, children }: { href: string; children: string }) {
  return <a href={href} className="dash-link">{children}<ChevronRight size={16} aria-hidden="true" /></a>;
}

function DateControls({ period, onChange, date }: {
  period: PeriodLength;
  onChange: (period: PeriodLength) => void;
  date: string;
}) {
  return <label className="dash-period">
    <CalendarDays size={17} aria-hidden="true" />
    <span className="visually-hidden">Период главной</span>
    <select aria-label="Период главной" value={period} onChange={event => onChange(Number(event.target.value) as PeriodLength)}>
      <option value={1}>{formatDate(date, fullMonthFormat)}</option>
      <option value={3}>Последние 3 месяца</option>
      <option value={6}>Последние 6 месяцев</option>
    </select>
  </label>;
}

function FlowCards({ report, loading, unavailable }: { report?: Analytics; loading: boolean; unavailable: boolean }) {
  return <div className="dash-flows" aria-busy={loading}>
    {(['income', 'expense'] as const).map(kind => {
      const income = kind === 'income';
      const Icon = income ? ArrowDownLeft : ArrowUpRight;
      return <section className={`dash-flow dash-flow-${kind}`} key={kind} aria-label={income ? 'Доходы за период' : 'Расходы за период'}>
        <span className="dash-icon"><Icon size={20} aria-hidden="true" /></span>
        <div className="dash-flow-copy">
          <h2>{income ? 'Доходы' : 'Расходы'}</h2>
          <div className="dash-flow-value">
            {report ? <ConvertedValue value={report[kind]} currency={report.baseCurrency} /> : loading
              ? <span className="dash-skeleton" role="status"><span className="visually-hidden">Загружаем данные…</span></span>
              : <span className="dash-flow-empty">{unavailable ? 'Недоступно' : 'Нет данных'}</span>}
          </div>
        </div>
      </section>;
    })}
  </div>;
}

function scaleStep(maximum: number) {
  const target = maximum / 4;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return ([1, 2, 5, 10].find(unit => unit * magnitude >= target) ?? 10) * magnitude;
}

function ExpenseTrend({ report, compareIncome = false }: { report: Analytics; compareIncome?: boolean }) {
  const { hidden } = useAmountVisibility();
  const maximum = Math.max(0, ...report.monthly.flatMap(month => compareIncome
    ? [Number(month.income.knownTotal), Number(month.expense.knownTotal)]
    : [Number(month.expense.knownTotal)]));
  const step = maximum > 0 ? scaleStep(maximum) : 1;
  const incomplete = report.monthly.some(month => month.expense.missingCurrencies.length > 0
    || (compareIncome && month.income.missingCurrencies.length > 0));

  return <section className="panel dash-chart dash-trend" aria-labelledby="analytics-monthly">
    <div className="section-heading">
      <h2 id="analytics-monthly">{compareIncome ? 'Сравнение по месяцам' : 'Динамика расходов'}</h2>
      <span className="row-meta">{compareIncome ? report.baseCurrency : 'Сравнение по месяцам'}</span>
    </div>
    {hidden ? <p className="dash-chart-empty">Денежные значения скрыты.</p> : !maximum
      ? <p className="dash-chart-empty">{incomplete ? 'Для расчёта динамики не хватает курсов.' : 'За выбранный период нет операций для графика.'}</p>
      : <div className="dash-trend-plot">
        <div className="dash-chart-axis" aria-hidden="true">
          {[4, 3, 2, 1, 0].map(tick => <span key={tick}>{axisFormat.format(tick * step)}</span>)}
        </div>
        <ul className="dash-chart-bars">
          {report.monthly.map(month => {
            const label = formatDate(month.month, monthFormat);
            return <li key={month.month}>
              <div className="dash-bar-pair">
                {compareIncome && <span className="dash-bar dash-bar-income" style={{ height: (Number(month.income.knownTotal) / (step * 4) * 100) + '%' }} />}
                <span className="dash-bar dash-bar-expense" style={{ height: (Number(month.expense.knownTotal) / (step * 4) * 100) + '%' }} />
              </div>
              <span className="dash-chart-label">{label}</span>
              <span className="visually-hidden">
                {compareIncome && <>Доходы <Money amount={month.income.knownTotal} currency={report.baseCurrency} />. </>}
                Расходы <Money amount={month.expense.knownTotal} currency={report.baseCurrency} />.
              </span>
            </li>;
          })}
        </ul>
      </div>}
    {compareIncome && !hidden && maximum > 0 && <div className="dash-chart-key row-meta">
      <span><i className="dash-key-income" />Доходы</span><span><i className="dash-key-expense" />Расходы</span>
    </div>}
    {incomplete && maximum > 0 && !hidden && <p className="dash-chart-note row-meta">Показаны суммы с доступными курсами.</p>}
  </section>;
}

function ExpenseCategories({ report, compact }: { report: Analytics; compact?: boolean }) {
  const { hidden } = useAmountVisibility();
  const positive = report.expensesByCategory.filter(category => Number(category.amount.knownTotal) > 0);
  const total = positive.reduce((sum, item) => sum + Number(item.amount.knownTotal), 0);
  const entries = positive.slice(0, 4).map(category => ({
    id: category.categoryId, name: category.categoryName, amount: Number(category.amount.knownTotal),
  }));
  if (positive.length > 4) {
    entries.push({ id: 'other', name: 'Остальные', amount: positive.slice(4).reduce((sum, item) => sum + Number(item.amount.knownTotal), 0) });
  }
  let cumulative = 0;
  const segments = entries.map((item, index) => {
    const start = cumulative;
    cumulative += item.amount / total * 100;
    return 'var(' + chartColors[index] + ') ' + start + '% ' + cumulative + '%';
  });

  return <section className="panel dash-chart dash-categories" aria-labelledby="analytics-categories">
    <div className="section-heading">
      <h2 id="analytics-categories">Расходы по категориям</h2>
      {compact && <DashLink href="#analytics">Аналитика</DashLink>}
    </div>
    {hidden ? <p className="dash-chart-empty">Денежные значения скрыты.</p> : total > 0 ?
      <div className="dash-category-layout">
        <div className="dash-donut" style={{ backgroundImage: 'conic-gradient(' + segments.join(',') + ')' }} aria-hidden="true">
          <div><Money amount={report.expense.total ?? report.expense.knownTotal} currency={report.baseCurrency} /></div>
        </div>
        <ul className="dash-donut-key">
          {entries.map((entry, index) => <li key={entry.id}>
            <span className="dash-key-color" style={{ backgroundColor: 'var(' + chartColors[index] + ')' }} aria-hidden="true" />
            <span>{entry.name}</span>
            <strong>{percentFormat.format(entry.amount / total)}</strong>
          </li>)}
        </ul>
      </div> : <p className="dash-chart-empty">{report.expense.missingCurrencies.length
        ? 'Для разбивки расходов не хватает курсов.' : 'За выбранный период расходов нет.'}</p>}
    {!compact && !hidden && report.expensesByCategory.length > 0 && <ul className="analytics-list dash-category-detail">
      {report.expensesByCategory.map(category => <li className="analytics-row" key={category.categoryId}>
        <span>{category.categoryName}</span><ConvertedValue value={category.amount} currency={report.baseCurrency} />
      </li>)}
    </ul>}
    {total > 0 && report.expense.missingCurrencies.length > 0 && !hidden && <p className="dash-chart-note row-meta">Доли рассчитаны по известной части расходов.</p>}
  </section>;
}

function CapitalPanels({ report }: { report: Analytics }) {
  return <>
    <section className="panel dash-chart" aria-labelledby="analytics-accounts">
      <h2 id="analytics-accounts">Капитал по счетам</h2>
      {!report.accounts.length ? <p className="dash-chart-empty">Счетов пока нет.</p> :
        <ul className="analytics-list">{report.accounts.map(account => (
          <li className="analytics-row" key={account.accountId}>
            <span>{account.accountName}<small>{account.currency}{account.archived ? ' · Архив' : ''}</small></span>
            <span className="allocation-amount"><Money amount={account.balance} currency={account.currency} />
              {account.currency !== report.baseCurrency && <ConvertedValue value={account.baseValue} currency={report.baseCurrency} />}</span>
          </li>
        ))}</ul>}
    </section>
    <section className="panel dash-chart" aria-labelledby="analytics-currencies">
      <h2 id="analytics-currencies">Капитал по валютам</h2>
      {!report.currencies.length ? <p className="dash-chart-empty">Капитала пока нет.</p> :
        <ul className="analytics-list">{report.currencies.map(position => (
          <li className="analytics-row" key={position.currency}>
            <span>{position.currency}</span>
            <span className="allocation-amount"><Money amount={position.balance} currency={position.currency} />
              {position.currency !== report.baseCurrency && <ConvertedValue value={position.baseValue} currency={report.baseCurrency} />}</span>
          </li>
        ))}</ul>}
    </section>
  </>;
}

export function AnalyticsReport({ api }: { api: FinoraApi }) {
  const [range, setRange] = useState(() => currentRange(6));
  const [draftRange, setDraftRange] = useState(range);
  const [rangeError, setRangeError] = useState('');
  const load = useCallback(() => api.analytics(range.from, range.to), [api, range.from, range.to]);
  const result = usePlanningData(load, 'Не удалось загрузить аналитику.');

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const length = (Date.parse(draftRange.to) - Date.parse(draftRange.from)) / 86_400_000;
    if (!Number.isFinite(length) || length < 0 || length > 365 || draftRange.to > todayInMinsk()) {
      setRangeError('Выберите период не больше 366 дней, до сегодняшней даты включительно.');
      return;
    }
    setRangeError('');
    setRange(draftRange);
  }

  return <div className="page-stack rose-analytics">
    <h2>Доходы и расходы за период</h2>
    <form className="panel analytics-filter dash-filter" onSubmit={applyRange}>
      <label>С <input type="date" value={draftRange.from} max={draftRange.to} onChange={event => setDraftRange(previous => ({ ...previous, from: event.target.value }))} required /></label>
      <label>По <input type="date" value={draftRange.to} min={draftRange.from} max={todayInMinsk()} onChange={event => setDraftRange(previous => ({ ...previous, to: event.target.value }))} required /></label>
      <button className="button secondary">Применить</button>
      {rangeError && <p className="form-error" role="alert">{rangeError}</p>}
    </form>
    <FlowCards report={result.data} loading={result.loading} unavailable={!!result.error} />
    {result.error && <PlanningError message={result.error} retry={result.reload} />}
    {result.data && <div className="dash-analytics-grid">
      <ExpenseTrend report={result.data} compareIncome />
      <ExpenseCategories report={result.data} />
      <CapitalPanels report={result.data} />
    </div>}
  </div>;
}

function PlanningOverview({ api }: { api: FinoraApi }) {
  const today = todayInMinsk();
  const loadBudgets = useCallback(() => api.budgets(today.slice(0, 7)), [api, today]);
  const loadPayments = useCallback(() => {
    const end = new Date(today);
    end.setUTCDate(end.getUTCDate() + 30);
    return api.paymentCalendar(today, end.toISOString().slice(0, 10));
  }, [api, today]);
  const budgets = usePlanningData(loadBudgets, 'Не удалось загрузить остаток бюджета.');
  const payments = usePlanningData(loadPayments, 'Не удалось загрузить ближайшие платежи.');
  const monthly = budgets.data?.find(item => item.kind === 'MONTHLY');
  const upcoming = payments.data?.filter(item => item.status === 'PLANNED')
    .sort((first, second) => first.dueDate.localeCompare(second.dueDate)).slice(0, 3) ?? [];

  return <div className="planning-overview dash-plans">
    <section aria-labelledby="overview-budget">
      <div className="section-heading"><h2 id="overview-budget">Остаток бюджета</h2><DashLink href="#budget">Бюджеты</DashLink></div>
      {budgets.loading ? <p className="muted" role="status">Загружаем бюджет…</p> :
        budgets.error ? <PlanningError message={budgets.error} retry={budgets.reload} /> :
          monthly ? <div className="panel planning-card">
            <strong>{monthly.name}</strong>
            {monthly.remaining !== null ? <Money amount={monthly.remaining} currency={monthly.currency} /> :
              <p className="muted">Не хватает курсов для {monthly.missingCurrencies.join(', ')}.</p>}
            {monthly.status === 'EXCEEDED' && <span className="expense">Лимит достигнут</span>}
            {monthly.status === 'WARNING' && <span className="planning-warning">Использовано 80% или больше</span>}
          </div> : <EmptyPanel title="Бюджет на этот месяц не задан." />}
    </section>
    <section aria-labelledby="overview-payments">
      <div className="section-heading"><h2 id="overview-payments">Ближайшие платежи</h2><DashLink href="#calendar">Календарь</DashLink></div>
      {payments.loading ? <p className="muted" role="status">Загружаем платежи…</p> :
        payments.error ? <PlanningError message={payments.error} retry={payments.reload} /> :
          upcoming.length ? <PaymentList payments={upcoming} /> : <EmptyPanel title="В ближайшие 30 дней платежей нет." />}
    </section>
  </div>;
}

function BalanceCard({ capital, loading }: { capital?: Capital; loading: boolean }) {
  const { hidden, toggle } = useAmountVisibility();
  const VisibilityIcon = hidden ? EyeOff : Eye;
  return <section className="dash-capital" aria-labelledby="overview-capital">
    <div className="dash-capital-head">
      <h2 id="overview-capital">Общий капитал</h2>
      <IconButton className="dash-visibility" aria-label={hidden ? 'Показать суммы' : 'Скрыть суммы'} aria-pressed={hidden} onClick={toggle}>
        <VisibilityIcon size={20} aria-hidden="true" />
      </IconButton>
    </div>
    {capital ? <>
      <div className="dash-capital-value">
        {capital.total !== null ? <Money amount={capital.total} currency={capital.baseCurrency} /> :
          capital.knownTotal !== undefined ? <Money amount={capital.knownTotal} currency={capital.baseCurrency} /> : '—'}
      </div>
      {capital.total === null && <p className="dash-capital-note">
        {capital.knownTotal !== undefined && 'Показана часть капитала с известными курсами. '}
        Не хватает курсов для {capital.missingCurrencies.join(', ')}.
      </p>}
      {capital.availableTotal !== undefined && <div className="dash-capital-available">
        <span>Доступно для расходов</span>
        {capital.availableTotal !== null ? <Money amount={capital.availableTotal} currency={capital.baseCurrency} /> :
          <span>Нет курсов для {capital.availableMissingCurrencies?.join(', ')}</span>}
      </div>}
    </> : <p className="dash-capital-note" role="status">{loading ? 'Рассчитываем капитал…' : 'Капитал временно недоступен.'}</p>}
    <DashLink href="#currencies">Валюты и курсы</DashLink>
  </section>;
}

export function Dashboard({ api, accounts, transactions, capital, capitalLoading, username }: {
  api: FinoraApi;
  accounts: Account[];
  transactions: Transaction[];
  capital?: Capital;
  capitalLoading: boolean;
  username?: string;
}) {
  const [period, setPeriod] = useState<PeriodLength>(1);
  const { hidden } = useAmountVisibility();
  const range = currentRange(period);
  const loadReport = useCallback(() => api.analytics(range.from, range.to), [api, range.from, range.to]);
  const loadGoals = useCallback(() => api.savingsGoals(), [api]);
  const report = usePlanningData(loadReport, 'Не удалось загрузить аналитику.');
  const goals = usePlanningData(loadGoals, 'Не удалось загрузить прогресс целей.');
  const openAccounts = accounts.filter(account => !account.archived);
  const activeGoals = goals.data?.filter(goal => goal.status !== 'ARCHIVED').slice(0, 3) ?? [];

  return <div className="rose-dashboard">
    <header className="dash-greeting">
      <div><p className="row-meta">{formatDate(range.to, todayFormat)}</p>
        <h2>{username ? 'Привет, ' + username + '!' : 'Финансовая сводка'}</h2></div>
      <DateControls period={period} onChange={setPeriod} date={range.to} />
    </header>
    {accounts.length > 0 && <>
      <BalanceCard capital={capital} loading={capitalLoading} />
      <FlowCards report={report.data} loading={report.loading} unavailable={!!report.error} />
    </>}
    <section className="dash-accounts" aria-labelledby="overview-accounts">
      <div className="section-heading">
        <h2 id="overview-accounts">Мои счета</h2>
        {accounts.length > 0 && <DashLink href="#accounts">Все счета</DashLink>}
      </div>
      {openAccounts.length > 0 ? <ul className="account-card-list dash-account-list">
        {openAccounts.map(account => {
          const equivalent = report.data?.accounts.find(item => item.accountId === account.id)?.baseValue.total;
          const base = report.data?.baseCurrency;
          return <AccountCard key={account.id} account={account} equivalent={base && base !== account.currency && equivalent != null
            ? { amount: equivalent, currency: base } : undefined} />;
        })}
      </ul> : accounts.length > 0 ? <EmptyPanel title="Все счета в архиве." /> :
        <EmptyPanel title="Добавьте первый счёт, чтобы записывать доходы и расходы.">
          <a className="button primary" href="#accounts">Создать счёт</a>
        </EmptyPanel>}
    </section>
    {accounts.length > 0 && report.data && <>
      <ExpenseTrend report={report.data} />
      <ExpenseCategories report={report.data} compact />
    </>}
    {accounts.length > 0 && report.error && <div className="dash-report-error"><PlanningError message={report.error} retry={report.reload} /></div>}
    <section className="dash-history" aria-labelledby="overview-history">
      <div className="section-heading">
        <h2 id="overview-history">Последние операции</h2>
        <DashLink href="#transactions">Вся история</DashLink>
      </div>
      <TransactionList accounts={accounts} transactions={transactions} />
      <div className="list-actions dash-quick"><a className="button secondary" href="#add"><Plus size={17} aria-hidden="true" />Быстро добавить операцию</a></div>
    </section>
    <section className="dash-goals" aria-labelledby="overview-goals">
      <div className="section-heading">
        <h2 id="overview-goals">Прогресс накоплений</h2>
        <DashLink href="#goals">Все копилки</DashLink>
      </div>
      {goals.loading ? <p className="muted" role="status">Загружаем копилки…</p> : goals.error ?
        <PlanningError message={goals.error} retry={goals.reload} /> : !activeGoals.length ?
        <EmptyPanel title="Активных целей пока нет."><a className="button secondary" href="#goals">Создать копилку</a></EmptyPanel> :
        <ul className="ledger-list dash-goal-list">{activeGoals.map((goal, index) => <li key={goal.id} data-tone={index % 3}>
          <span className="dash-icon"><PiggyBank size={19} aria-hidden="true" /></span>
          <div className="dash-goal-copy">
            <div className="goal-overview-row"><strong>{goal.name}</strong>{!hidden && <span>{percentFormat.format(Number(goal.progressPercent) / 100)}</span>}</div>
            {!hidden && <progress aria-label={'Прогресс ' + goal.name} max={100} value={Number(goal.progressPercent)} />}
            <p className="row-meta"><Money amount={goal.balance} currency={goal.currency} /> из <Money amount={goal.targetAmount} currency={goal.currency} /></p>
          </div>
        </li>)}</ul>}
    </section>
    <PlanningOverview api={api} />
  </div>;
}
