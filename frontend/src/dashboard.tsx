import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CirclePlus } from 'lucide-react';
import { errorMessage, type Account, type Analytics, type Capital, type ConvertedAmount, type Currency, type FinoraApi, type SavingsGoal, type Transaction } from './api';
import { EmptyPanel, Money, TransactionList } from './finance';
import { todayInMinsk } from './form';
import { PlanningError, usePlanningData } from './planning';
import { PaymentList } from './recurring';

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: '2-digit', timeZone: 'UTC' });

function initialRange() {
  const [year, month] = todayInMinsk().split('-').map(Number);
  return {
    from: new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10),
    to: todayInMinsk(),
  };
}

function monthLabel(value: string) {
  return monthFormat.format(new Date(value));
}

function ConvertedValue({ value, currency }: { value: ConvertedAmount; currency: Currency }) {
  if (!value.missingCurrencies.length) {
    return <Money amount={value.total ?? value.knownTotal} currency={currency} />;
  }
  return <span className="converted-value">
    <span>Известно: <Money amount={value.knownTotal} currency={currency} /></span>
    <small>Нет курса для {value.missingCurrencies.join(', ')}</small>
  </span>;
}

function barWidth(value: string, maximum: number) {
  const amount = Number(value);
  return `${amount > 0 ? Math.max(2, Math.min(100, amount / maximum * 100)) : 0}%`;
}

function AnalyticsPanels({ report }: { report: Analytics }) {
  const maximum = Math.max(1, ...report.monthly.flatMap(month => [Number(month.income.knownTotal), Number(month.expense.knownTotal)]));
  const categoryMaximum = Math.max(1, ...report.expensesByCategory.map(category => Number(category.amount.knownTotal)));
  return (
    <div className="analytics-panels">
      <section className="panel analytics-panel" aria-labelledby="analytics-summary">
        <h2 id="analytics-summary">Доходы и расходы за период</h2>
        <div className="summary-values">
          <div><span className="row-meta">Доходы</span><strong className="income"><ConvertedValue value={report.income} currency={report.baseCurrency} /></strong></div>
          <div><span className="row-meta">Расходы</span><strong className="expense"><ConvertedValue value={report.expense} currency={report.baseCurrency} /></strong></div>
        </div>
        <p className="row-meta">Пересчёт в {report.baseCurrency} по последним доступным курсам.</p>
      </section>

      <section className="panel analytics-panel" aria-labelledby="analytics-categories">
        <h2 id="analytics-categories">Расходы по категориям</h2>
        {!report.expensesByCategory.length ? <p className="muted">За выбранный период расходов нет.</p> :
          <ul className="analytics-list">{report.expensesByCategory.map(category => (
            <li key={category.categoryId}>
              <div className="analytics-row"><span>{category.categoryName}</span>
                <ConvertedValue value={category.amount} currency={report.baseCurrency} /></div>
              <div className="bar-track" aria-hidden="true"><span className="expense-bar" style={{ width: barWidth(category.amount.knownTotal, categoryMaximum) }} /></div>
            </li>
          ))}</ul>}
      </section>

      <section className="panel analytics-panel" aria-labelledby="analytics-monthly">
        <h2 id="analytics-monthly">Сравнение по месяцам</h2>
        <ul className="analytics-list month-list">
          {report.monthly.map(month => (
            <li key={month.month}>
              <strong className="month-label">{monthLabel(month.month)}</strong>
              <div className="month-bars">
                <div className="bar-track" aria-label="Доходы">
                  <span className="income-bar" style={{ width: barWidth(month.income.knownTotal, maximum) }} />
                </div>
                <div className="bar-track" aria-label="Расходы">
                  <span className="expense-bar" style={{ width: barWidth(month.expense.knownTotal, maximum) }} />
                </div>
              </div>
              <div className="month-values">
                <span className="income"><ConvertedValue value={month.income} currency={report.baseCurrency} /></span>
                <span className="expense"><ConvertedValue value={month.expense} currency={report.baseCurrency} /></span>
              </div>
            </li>
          ))}
        </ul>
        <p className="row-meta"><span className="income">Доходы</span> · <span className="expense">Расходы</span> · {report.baseCurrency}</p>
      </section>

      <section className="panel analytics-panel" aria-labelledby="analytics-accounts">
        <h2 id="analytics-accounts">Капитал по счетам</h2>
        {!report.accounts.length ? <p className="muted">Счетов пока нет.</p> :
          <ul className="analytics-list">{report.accounts.map(account => (
            <li key={account.accountId}>
              <div className="analytics-row">
                <span>{account.accountName}<small>{account.currency}{account.archived ? ' · Архив' : ''}</small></span>
                <span className="allocation-amount"><Money amount={account.balance} currency={account.currency} />
                  <ConvertedValue value={account.baseValue} currency={report.baseCurrency} /></span>
              </div>
            </li>
          ))}</ul>}
      </section>

      <section className="panel analytics-panel" aria-labelledby="analytics-currencies">
        <h2 id="analytics-currencies">Капитал по валютам</h2>
        {!report.currencies.length ? <p className="muted">Капитала пока нет.</p> :
          <ul className="analytics-list">{report.currencies.map(position => (
            <li key={position.currency}>
              <div className="analytics-row">
                <span>{position.currency}</span>
                <span className="allocation-amount"><Money amount={position.balance} currency={position.currency} />
                  <ConvertedValue value={position.baseValue} currency={report.baseCurrency} /></span>
              </div>
            </li>
          ))}</ul>}
      </section>
    </div>
  );
}

export function AnalyticsReport({ api, compact = false }: { api: FinoraApi; compact?: boolean }) {
  const [range, setRange] = useState(initialRange);
  const [draftRange, setDraftRange] = useState(range);
  const [report, setReport] = useState<Analytics>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.analytics(range.from, range.to).then(result => {
      if (active) setReport(result);
    }).catch(failure => {
      if (active) setError(errorMessage(failure, 'Не удалось загрузить аналитику.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [api, range, retry]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRange(draftRange);
  }

  return (
    <div className={compact ? 'analytics-report compact' : 'page-stack'}>
      {!compact && <h2>Доходы и расходы за период</h2>}
      <form className="panel analytics-filter" onSubmit={applyRange}>
        <label>С <input type="date" value={draftRange.from} max={draftRange.to} onChange={event => setDraftRange(previous => ({ ...previous, from: event.target.value }))} required /></label>
        <label>По <input type="date" value={draftRange.to} min={draftRange.from} max={todayInMinsk()} onChange={event => setDraftRange(previous => ({ ...previous, to: event.target.value }))} required /></label>
        <button className="button secondary">Применить</button>
      </form>
      {error ? <div className="error-panel"><p className="form-error" role="alert">{error}</p>
        <button type="button" className="button secondary" onClick={() => setRetry(value => value + 1)}>Повторить</button></div> :
        loading && !report ? <p className="muted" role="status">Загружаем аналитику…</p> :
          report && <AnalyticsPanels report={report} />}
    </div>
  );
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

  return <div className="planning-overview">
    <section aria-labelledby="overview-budget">
      <div className="section-heading"><h2 id="overview-budget">Остаток бюджета</h2><a href="#budget" className="text-link">Бюджеты</a></div>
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
      <div className="section-heading"><h2 id="overview-payments">Ближайшие платежи</h2><a href="#calendar" className="text-link">Календарь</a></div>
      {payments.loading ? <p className="muted" role="status">Загружаем платежи…</p> :
        payments.error ? <PlanningError message={payments.error} retry={payments.reload} /> :
          upcoming.length ? <PaymentList payments={upcoming} /> : <EmptyPanel title="В ближайшие 30 дней платежей нет." />}
    </section>
  </div>;
}

export function Dashboard({ api, accounts, transactions, capital, capitalLoading }: {
  api: FinoraApi;
  accounts: Account[];
  transactions: Transaction[];
  capital?: Capital;
  capitalLoading: boolean;
}) {
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [goalsLoading, setGoalsLoading] = useState(true);
  const [goalsError, setGoalsError] = useState('');
  const [goalsRetry, setGoalsRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setGoalsLoading(true);
    setGoalsError('');
    api.savingsGoals().then(result => {
      if (active) setGoals(result.filter(goal => goal.status !== 'ARCHIVED').slice(0, 3));
    }).catch(error => {
      if (active) setGoalsError(errorMessage(error, 'Не удалось загрузить прогресс целей.'));
    }).finally(() => {
      if (active) setGoalsLoading(false);
    });
    return () => { active = false; };
  }, [api, goalsRetry]);

  if (!accounts.length) {
    return <div className="page-stack">
      <EmptyPanel title="Добавьте первый счёт, чтобы записывать доходы и расходы.">
        <a className="button primary" href="#accounts">Создать счёт</a>
      </EmptyPanel>
      <PlanningOverview api={api} />
    </div>;
  }

  return (
    <div className="page-stack">
      <section className="panel capital-panel" aria-labelledby="overview-capital">
        <div className="section-heading">
          <h2 id="overview-capital">Общий капитал</h2>
          <a href="#currencies" className="text-link">Валюты и курсы</a>
        </div>
        {capital ? capital.total === null ?
          <div className="capital-details">
            <p>Не хватает курсов для {capital.missingCurrencies.join(', ')}.</p>
            {capital.knownTotal !== undefined && <p>Известная часть: <Money amount={capital.knownTotal} currency={capital.baseCurrency} /></p>}
          </div> : <div className="capital-value"><Money amount={capital.total} currency={capital.baseCurrency} /></div>
          : <p className="muted" role="status">{capitalLoading ? 'Рассчитываем капитал…' : 'Капитал временно недоступен.'}</p>}
        {capital?.availableTotal !== undefined && <div className="capital-details">
          <strong>Доступно для расходов</strong>
          {capital.availableTotal === null ?
            <p>Не хватает курсов для {capital.availableMissingCurrencies?.join(', ')}.</p> :
            <p><Money amount={capital.availableTotal} currency={capital.baseCurrency} /></p>}
        </div>}
      </section>

      <PlanningOverview api={api} />

      <section aria-labelledby="overview-goals">
        <div className="section-heading">
          <h2 id="overview-goals">Прогресс накоплений</h2>
          <a href="#goals" className="text-link">Все копилки</a>
        </div>
        {goalsLoading ? <p className="muted" role="status">Загружаем прогресс целей…</p> :
          goalsError ? <div className="error-panel"><p className="form-error" role="alert">{goalsError}</p>
            <button type="button" className="button secondary" onClick={() => setGoalsRetry(value => value + 1)}>Повторить</button></div> :
            !goals.length ? <EmptyPanel title="Активных целей пока нет.">
              <a className="button secondary" href="#goals">Создать копилку</a>
            </EmptyPanel> :
              <ul className="ledger-list goal-overview">{goals.map(goal => (
                <li key={goal.id}>
                  <div className="goal-overview-row">
                    <strong>{goal.name}</strong><span>{goal.progressPercent}%</span>
                  </div>
                  <progress aria-label={`Прогресс ${goal.name}`} max={100} value={Number(goal.progressPercent)} />
                  <div className="goal-overview-row row-meta">
                    <span><Money amount={goal.balance} currency={goal.currency} /></span>
                    <span>из <Money amount={goal.targetAmount} currency={goal.currency} /></span>
                  </div>
                </li>
              ))}</ul>}
      </section>

      <section className="analytics-section" aria-labelledby="analytics-heading">
        <div className="section-heading">
          <h2 id="analytics-heading">Базовая аналитика</h2>
          <a href="#analytics" className="text-link">Подробнее</a>
        </div>
        <AnalyticsReport api={api} compact />
      </section>

      <section aria-labelledby="overview-accounts">
        <div className="section-heading">
          <h2 id="overview-accounts">Счета</h2>
          <a href="#accounts" className="text-link">Все счета</a>
        </div>
        {accounts.filter(account => !account.archived).length ?
          <ul className="ledger-list">{accounts.filter(account => !account.archived).map(account => (
            <li key={account.id} className="list-row account-overview-row">
              <span className="row-label"><strong>{account.name}</strong></span>
              <Money amount={account.balance} currency={account.currency} />
            </li>
          ))}</ul> : <EmptyPanel title="Все счета в архиве." />}
      </section>

      <section aria-labelledby="overview-history">
        <div className="section-heading">
          <h2 id="overview-history">Последние операции</h2>
          <a href="#transactions" className="text-link">Вся история</a>
        </div>
        <div className="list-actions"><a className="button primary" href="#add"><CirclePlus size={18} aria-hidden="true" />Быстро добавить операцию</a></div>
        <TransactionList accounts={accounts} transactions={transactions} />
      </section>
    </div>
  );
}
