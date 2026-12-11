import { useCallback, useRef, useState } from 'react';
import { CirclePlus, Gauge, Trash2, Wallet } from 'lucide-react';
import { currencies, type Budget, type BudgetDraft, type BudgetKind, type BudgetUsage, type Category, type Currency, type FinoraApi } from './api';
import { CategoryIcon, EmptyPanel, Money, formatDate } from './finance';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';
import { categoryLabel } from './ledger';
import { MonthPicker, PlanningError, PlanningSkeleton, monthRange, planningPercent, usePlanningData } from './planning';

const positiveMoneyPattern = '[0-9]{1,14}([,.][0-9]{1,2})?';

function BudgetStatus({ status }: { status: BudgetUsage['status'] }) {
  if (status === 'EXCEEDED') return <strong className="expense">Лимит достигнут</strong>;
  if (status === 'WARNING') return <strong className="planning-warning">Использовано 80% или больше</strong>;
  return null;
}

function BudgetUsageView({ amount, usage, currency, label, primary = false, showStatus = true }: {
  amount: string; usage: BudgetUsage; currency: Currency; label: string; primary?: boolean; showStatus?: boolean;
}) {
  if (usage.spent === null || usage.remaining === null) {
    return <p className="muted">Не хватает курсов для {usage.missingCurrencies.join(', ')}.</p>;
  }
  const ratio = Number(usage.spent) / Number(amount);
  return <div className="budget-usage" data-status={usage.status}>
    {primary && <div className="budget-remaining"><span className="row-meta">Остаток бюджета</span>
      <strong><Money amount={usage.remaining} currency={currency} /></strong></div>}
    <div className="goal-overview-row"><span className="muted">Потрачено <Money amount={usage.spent} currency={currency} /></span>
      <span className="muted">Лимит <Money amount={amount} currency={currency} /></span></div>
    <progress className="rose-progress" max={100} value={Math.max(0, Math.min(100, ratio * 100))}
      aria-label={label} data-status={usage.status} />
    <div className="goal-overview-row"><strong className="budget-percent">{planningPercent(ratio)} использовано</strong>
      {primary ? showStatus && <BudgetStatus status={usage.status} /> :
        <span className="muted">Осталось <Money amount={usage.remaining} currency={currency} /></span>}</div>
  </div>;
}

function BudgetCard({ budget, edit, remove }: { budget: Budget; edit: () => void; remove: () => void }) {
  return <article className="budget-card-layout">
    <section className="panel planning-card budget-main" aria-label={budget.name}>
    <div className="section-heading">
      <div className="planning-heading-with-icon"><span className="planning-symbol"><Wallet size={21} aria-hidden="true" /></span>
        <div><h2>{budget.name}</h2><p className="row-meta">{formatDate(budget.from)} — {formatDate(budget.to)}</p></div></div>
      <div className="actions"><button type="button" className="button secondary" onClick={edit}>Изменить</button>
        <button type="button" className="button row-button" aria-label={`Удалить бюджет ${budget.name}`} onClick={remove}><Trash2 size={18} aria-hidden="true" /></button></div>
    </div>
    <BudgetUsageView amount={budget.amount} usage={budget} currency={budget.currency} label={`Расходы по бюджету ${budget.name}`} primary />
    {budget.dailyRemaining !== null && <p className="planning-daily"><span><Gauge size={18} aria-hidden="true" />Доступно в день</span><strong><Money amount={budget.dailyRemaining} currency={budget.currency} /></strong></p>}
    </section>
    {budget.limits.length > 0 && <section className="budget-limits" aria-label="Лимиты категорий">
      <h3>Лимиты категорий</h3>
      <div className="budget-limit-grid">{budget.limits.map(limit => <div className="panel budget-limit" key={limit.categoryId}>
        <div className="planning-heading-with-icon"><CategoryIcon name={limit.categoryName} /><strong>{limit.categoryName}</strong></div>
        <BudgetUsageView amount={limit.amount} usage={limit} currency={budget.currency} label={`Лимит ${limit.categoryName}`} />
      </div>)}</div>
    </section>}
  </article>;
}

function BudgetForm({ api, categories, month, hasMonthly, baseCurrency, budget, onSaved, onCancel }: {
  api: FinoraApi; categories: Category[]; month: string; hasMonthly: boolean; baseCurrency: Currency;
  budget?: Budget; onSaved: (budget: Budget) => void; onCancel: () => void;
}) {
  const [kind, setKind] = useState<BudgetKind>(budget?.kind ?? (hasMonthly ? 'CUSTOM' : 'MONTHLY'));
  const [limits, setLimits] = useState(() => (budget?.limits ?? []).map(({ categoryId, amount }, rowId) => ({ categoryId, amount, rowId })));
  const nextRow = useRef(limits.length);
  const dateRange = monthRange(month);
  const expenseCategories = categories.filter(category => category.type === 'EXPENSE' &&
    (!category.archived || budget?.limits.some(limit => limit.categoryId === category.id)));

  const { busy, error, submit } = useSubmit(async data => {
    const ranges = kind === 'MONTHLY' ? dateRange : { from: input(data, 'from'), to: input(data, 'to') };
    const draft: BudgetDraft = {
      name: input(data, 'name'), kind, currency: input(data, 'currency') as Currency, ...ranges,
      amount: decimalInput(data, 'amount'),
      limits: limits.map(limit => ({ categoryId: limit.categoryId, amount: decimalInput(data, `limit-${limit.rowId}`) })),
    };
    const saved = await api.saveBudget(draft, budget?.id);
    onSaved(saved);
  }, 'Не удалось сохранить бюджет.');

  return <form className="panel form-panel planning-form" onSubmit={submit}>
    <h2>{budget ? 'Редактирование бюджета' : 'Новый бюджет'}</h2>
    <label>Название<input name="name" defaultValue={budget?.name ?? (hasMonthly ? '' : 'Бюджет на месяц')} maxLength={120} required /></label>
    <div className="form-grid">
      <label>Период<select name="kind" value={kind} onChange={event => setKind(event.target.value as BudgetKind)}>
        <option value="MONTHLY" disabled={hasMonthly && budget?.kind !== 'MONTHLY'}>Месяц</option>
        <option value="CUSTOM">Произвольный период</option>
      </select></label>
      <label>Валюта<select name="currency" defaultValue={budget?.currency ?? baseCurrency}>
        {currencies.map(currency => <option key={currency}>{currency}</option>)}
      </select></label>
    </div>
    {kind === 'CUSTOM' ? <div className="form-grid">
      <label>Начало<input name="from" type="date" defaultValue={budget?.from ?? dateRange.from} required /></label>
      <label>Окончание<input name="to" type="date" defaultValue={budget?.to ?? dateRange.to} required /></label>
    </div> : <p className="row-meta">{formatDate(dateRange.from)} — {formatDate(dateRange.to)}</p>}
    <label>Общая сумма<input name="amount" inputMode="decimal" pattern={positiveMoneyPattern} defaultValue={budget?.amount.replace('.', ',')} placeholder="0,00" required /></label>

    <fieldset className="planning-fields">
      <legend>Лимиты по категориям</legend>
      {limits.map(limit => <div className="budget-limit-fields" key={limit.rowId}>
        <label>Категория<select value={limit.categoryId} required onChange={event => setLimits(previous => previous.map(row => row.rowId === limit.rowId ? { ...row, categoryId: event.target.value } : row))}>
          <option value="">Выберите категорию</option>
          {expenseCategories.filter(category => category.id === limit.categoryId || (!category.archived && !limits.some(row => row.categoryId === category.id))).map(category => (
            <option value={category.id} key={category.id}>{categoryLabel(category, categories)}{category.archived ? ' · Архив' : ''}</option>
          ))}
        </select></label>
        <label>Лимит<input name={`limit-${limit.rowId}`} inputMode="decimal" pattern={positiveMoneyPattern} defaultValue={limit.amount.replace('.', ',')} placeholder="0,00" required /></label>
        <button type="button" className="button row-button" aria-label="Удалить лимит" onClick={() => setLimits(previous => previous.filter(row => row.rowId !== limit.rowId))}>
          <Trash2 size={18} aria-hidden="true" />
        </button>
      </div>)}
      <button type="button" className="button secondary" disabled={limits.length >= expenseCategories.length} onClick={() => {
        const rowId = nextRow.current++;
        setLimits(previous => [...previous, { categoryId: '', amount: '', rowId }]);
      }}><CirclePlus size={18} aria-hidden="true" /> Добавить лимит</button>
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="actions">
      <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить бюджет'}</button>
      <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Отмена</button>
    </div>
  </form>;
}

export function Budgets({ api, categories, baseCurrency }: { api: FinoraApi; categories: Category[]; baseCurrency: Currency }) {
  const [month, setMonth] = useState(() => todayInMinsk().slice(0, 7));
  const [editing, setEditing] = useState<Budget | 'new'>();
  const [deleting, setDeleting] = useState<Budget>();
  const load = useCallback(() => api.budgets(month), [api, month]);
  const { data, error, loading, reload } = usePlanningData(load, 'Не удалось загрузить бюджеты.');
  const deleteForm = useSubmit(async () => {
    if (!deleting) return;
    await api.deleteBudget(deleting.id);
    setDeleting(undefined);
    reload();
  }, 'Не удалось удалить бюджет.');

  function changeMonth(value: string) {
    setMonth(value);
    setEditing(undefined);
    setDeleting(undefined);
  }

  const hasMonthly = data?.some(budget => budget.kind === 'MONTHLY') ?? false;
  return <div className="page-stack">
    <div className="planning-toolbar">
      <MonthPicker month={month} onChange={changeMonth} />
      {!editing && !deleting && data && <button className="button primary" onClick={() => setEditing('new')}>Новый бюджет</button>}
    </div>
    {editing && <BudgetForm key={editing === 'new' ? 'new' : editing.id} api={api} categories={categories}
      month={month} hasMonthly={hasMonthly} baseCurrency={baseCurrency} budget={editing === 'new' ? undefined : editing}
      onCancel={() => setEditing(undefined)} onSaved={saved => {
        setEditing(undefined);
        if (saved.from.slice(0, 7) > month || saved.to.slice(0, 7) < month) setMonth(saved.from.slice(0, 7));
        reload();
      }} />}
    {deleting && <form className="panel form-panel" onSubmit={deleteForm.submit}>
      <h2>Удалить бюджет «{deleting.name}»?</h2>
      {deleteForm.error && <p className="form-error" role="alert">{deleteForm.error}</p>}
      <div className="actions"><button className="button primary" disabled={deleteForm.busy}>Удалить бюджет</button>
        <button type="button" className="button secondary" onClick={() => setDeleting(undefined)} disabled={deleteForm.busy}>Отмена</button></div>
    </form>}
    {loading && <PlanningSkeleton label="Загружаем бюджеты…" />}
    {error && <PlanningError message={error} retry={reload} />}
    {data?.length === 0 && !editing && <EmptyPanel title="На этот месяц бюджет пока не запланирован." />}
    {data?.map(budget => <BudgetCard key={budget.id} budget={budget} edit={() => { setEditing(budget); setDeleting(undefined); }}
      remove={() => { setDeleting(budget); setEditing(undefined); }} />)}
  </div>;
}
