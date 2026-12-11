import { useCallback, useState } from 'react';
import { type Account, type Category, type Currency, type FinoraApi, type PaymentDraft, type PaymentFrequency, type PaymentKind, type PaymentOccurrence, type RecurringPayment } from './api';
import { EmptyPanel, Money, formatDate } from './finance';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';
import { categoryLabel } from './ledger';
import { amountFromCents, amountInCents, MonthPicker, PlanningError, PlanningSkeleton, monthRange, usePlanningData } from './planning';

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const frequencies: Record<PaymentFrequency, string> = { WEEKLY: 'Каждую неделю', MONTHLY: 'Каждый месяц', QUARTERLY: 'Каждый квартал', YEARLY: 'Каждый год' };
const paymentKinds: Record<PaymentKind, string> = { SUBSCRIPTION: 'Подписка', BILL: 'Обязательный платёж' };

function CalendarDays({ month, payments, selected, onChange }: {
  month: string; payments: PaymentOccurrence[]; selected?: string; onChange: (day?: string) => void;
}) {
  const { from, to } = monthRange(month);
  const firstDay = (new Date(from).getUTCDay() + 6) % 7;
  const days = Number(to.slice(8));
  const counts = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status !== 'CANCELED') counts.set(payment.dueDate, (counts.get(payment.dueDate) ?? 0) + 1);
  }
  const today = todayInMinsk();
  return <section className="panel planning-card calendar-grid-card" aria-label="Дни месяца">
    <div className="payment-grid">
      {weekdays.map(day => <span key={day} className="payment-weekday" aria-hidden="true">{day}</span>)}
      {Array.from({ length: firstDay }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
      {Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const date = `${month}-${String(day).padStart(2, '0')}`;
        const count = counts.get(date) ?? 0;
        return <button type="button" key={date} className="payment-grid-day" aria-current={date === today ? 'date' : undefined}
          aria-pressed={selected === date} aria-label={`${formatDate(date)} · Платежей: ${count}`}
          onClick={() => onChange(date === selected ? undefined : date)}>
          {day}{count > 0 && <span className="payment-count" aria-hidden="true">{count}</span>}
        </button>;
      })}
    </div>
    {selected && <button type="button" className="button secondary" onClick={() => onChange(undefined)}>Показать весь месяц</button>}
  </section>;
}

function PaymentForm({ api, accounts, categories, payment, onSaved, onCancel }: {
  api: FinoraApi; accounts: Account[]; categories: Category[]; payment?: RecurringPayment;
  onSaved: () => void; onCancel: () => void;
}) {
  const usableAccounts = accounts.filter(account => !account.archived || account.id === payment?.accountId);
  const expenseCategories = categories.filter(category => category.type === 'EXPENSE' && (!category.archived || category.id === payment?.categoryId));
  const { busy, error, submit } = useSubmit(async data => {
    const draft: PaymentDraft = {
      name: input(data, 'name'), kind: input(data, 'kind') as PaymentKind,
      accountId: input(data, 'accountId'), categoryId: input(data, 'categoryId'), amount: decimalInput(data, 'amount'),
      frequency: input(data, 'frequency') as PaymentFrequency, startDate: input(data, 'startDate'),
    };
    await api.saveRecurringPayment(draft, payment?.id);
    onSaved();
  }, 'Не удалось сохранить регулярный платёж.');

  return <form className="panel form-panel planning-form" onSubmit={submit}>
    <h2>{payment ? 'Редактирование платежа' : 'Новый регулярный платёж'}</h2>
    <label>Название<input name="name" maxLength={120} defaultValue={payment?.name} required /></label>
    <div className="form-grid">
      <label>Тип<select name="kind" defaultValue={payment?.kind ?? 'SUBSCRIPTION'}>
        {Object.entries(paymentKinds).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select></label>
      <label>Периодичность<select name="frequency" defaultValue={payment?.frequency ?? 'MONTHLY'}>
        {Object.entries(frequencies).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select></label>
    </div>
    <div className="form-grid">
      <label>Счёт<select name="accountId" defaultValue={payment?.accountId ?? ''} required>
        <option value="">Выберите счёт</option>
        {usableAccounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
      </select></label>
      <label>Категория<select name="categoryId" defaultValue={payment?.categoryId ?? ''} required>
        <option value="">Выберите категорию</option>
        {expenseCategories.map(category => <option key={category.id} value={category.id}>{categoryLabel(category, categories)}</option>)}
      </select></label>
    </div>
    <div className="form-grid">
      <label>Сумма<input name="amount" inputMode="decimal" pattern="[0-9]{1,14}([,.][0-9]{1,2})?" defaultValue={payment?.amount.replace('.', ',')} placeholder="0,00" required /></label>
      <label>Первый платёж<input name="startDate" type="date" defaultValue={payment?.startDate ?? todayInMinsk()} required /></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="actions">
      <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить платёж'}</button>
      <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Отмена</button>
    </div>
  </form>;
}

function ConfirmPayment({ api, payment, onSaved, onCancel }: {
  api: FinoraApi; payment: PaymentOccurrence; onSaved: () => void; onCancel: () => void;
}) {
  const today = todayInMinsk();
  const { busy, error, submit } = useSubmit(async data => {
    await api.confirmPayment(payment.id, input(data, 'paidDate'));
    onSaved();
  }, 'Не удалось подтвердить оплату.');

  return <form className="panel form-panel planning-form" onSubmit={submit}>
    <h2>Подтвердить оплату</h2>
    <p>{payment.name} · <Money amount={payment.amount} currency={payment.currency} /></p>
    <label>Дата оплаты<input name="paidDate" type="date" defaultValue={today} max={today} required /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="actions">
      <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Подтвердить оплату'}</button>
      <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Отмена</button>
    </div>
  </form>;
}

export function PaymentList({ payments, confirm }: { payments: PaymentOccurrence[]; confirm?: (item: PaymentOccurrence) => void }) {
  const today = todayInMinsk();
  return <ul className="ledger-list planning-list">
    {payments.map(item => {
      const overdue = item.status === 'PLANNED' && item.dueDate < today;
      return <li className="planning-list-row" key={item.id}>
        <div className="planning-item"><strong>{item.name}</strong>
          <span className="row-meta">{formatDate(item.dueDate)} · {paymentKinds[item.kind]}</span>
          {item.status === 'PAID' ? <span className="calendar-status income">Оплачен{item.paidDate ? ` ${formatDate(item.paidDate)}` : ''}</span> :
            <span className={`calendar-status ${overdue ? 'expense' : 'muted'}`}>{item.status === 'CANCELED' ? 'Отменён' : overdue ? 'Просрочен' : 'Запланирован'}</span>}</div>
        <div className="planning-item planning-item-end"><strong><Money amount={item.amount} currency={item.currency} /></strong>
          {confirm && item.status === 'PLANNED' && <button type="button" className="button secondary" onClick={() => confirm(item)}>Отметить оплату</button>}
        </div>
      </li>;
    })}
  </ul>;
}

function SubscriptionTotals({ payments }: { payments: RecurringPayment[] }) {
  function cents(amount: string) {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole + fraction.padEnd(2, '0'));
  }
  function decimal(amount: bigint) {
    return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
  }
  const totals = new Map<Currency, { month: bigint; year: bigint }>();
  for (const payment of payments) {
    if (payment.archived || payment.kind !== 'SUBSCRIPTION') continue;
    const total = totals.get(payment.currency) ?? { month: 0n, year: 0n };
    totals.set(payment.currency, { month: total.month + cents(payment.monthlyCost), year: total.year + cents(payment.annualCost) });
  }
  if (!totals.size) return null;
  return <section className="panel planning-card" aria-label="Стоимость подписок">
    <h3>Стоимость активных подписок</h3>
    {[...totals].map(([currency, cost]) => <div key={currency} className="goal-overview-row">
      <span><Money amount={decimal(cost.month)} currency={currency} /> в месяц</span>
      <span><Money amount={decimal(cost.year)} currency={currency} /> в год</span>
    </div>)}
  </section>;
}

export function FinancialCalendar({ api, accounts, categories, onChanged }: {
  api: FinoraApi; accounts: Account[]; categories: Category[]; onChanged: () => void;
}) {
  const [month, setMonth] = useState(() => todayInMinsk().slice(0, 7));
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<RecurringPayment | 'new'>();
  const [archiving, setArchiving] = useState<RecurringPayment>();
  const [confirming, setConfirming] = useState<PaymentOccurrence>();
  const loadCalendar = useCallback(() => {
    const { from, to } = monthRange(month);
    return api.paymentCalendar(from, to);
  }, [api, month]);
  const loadTemplates = useCallback(() => api.recurringPayments(), [api]);
  const calendar = usePlanningData(loadCalendar, 'Не удалось загрузить календарь.');
  const templates = usePlanningData(loadTemplates, 'Не удалось загрузить регулярные платежи.');
  const archiveForm = useSubmit(async () => {
    if (!archiving) return;
    await api.archiveRecurringPayment(archiving.id);
    setArchiving(undefined);
    calendar.reload();
    templates.reload();
  }, 'Не удалось архивировать платёж.');
  const shown = calendar.data?.filter(item => !selected || selected === item.dueDate) ?? [];
  const upcomingTotals = new Map<PaymentOccurrence['currency'], bigint>();
  const today = todayInMinsk();
  const latestCalendarMonth = String(Number(today.slice(0, 4)) + 10) + today.slice(4, 7);
  for (const item of shown) {
    if (item.status === 'PLANNED' && item.dueDate >= today) {
      upcomingTotals.set(item.currency, (upcomingTotals.get(item.currency) ?? 0n) + amountInCents(item.amount));
    }
  }
  const canCreate = accounts.some(account => !account.archived) && categories.some(category => category.type === 'EXPENSE' && !category.archived);

  return <div className="page-stack">
    <MonthPicker month={month} min="2000-01" max={latestCalendarMonth} onChange={value => {
      setMonth(value);
      setSelected(undefined);
      setConfirming(undefined);
    }} />
    {calendar.loading && <PlanningSkeleton label="Загружаем календарь" />}
    {calendar.error && <PlanningError message={calendar.error} retry={calendar.reload} />}
    {calendar.data && <div className="calendar-month">
      <CalendarDays month={month} payments={calendar.data} selected={selected} onChange={setSelected} />
      <div className="calendar-events">
      <h2>{selected ? `Платежи · ${formatDate(selected)}` : 'Платежи месяца'}</h2>
      {upcomingTotals.size > 0 && <div className="panel calendar-summary">
        <p className="row-meta">Предстоит оплатить</p>
        <div className="goal-overview-row">{[...upcomingTotals].map(([currency, total]) =>
          <Money key={currency} amount={amountFromCents(total)} currency={currency} />)}</div>
      </div>}
      {confirming && <ConfirmPayment key={confirming.id} api={api} payment={confirming} onCancel={() => setConfirming(undefined)} onSaved={() => {
        setConfirming(undefined);
        calendar.reload();
        onChanged();
      }} />}
      {shown.length ? <PaymentList payments={shown} confirm={setConfirming} /> :
        <EmptyPanel title={selected ? 'На этот день платежей нет.' : 'В этом месяце платежей нет.'} />}
      </div>
    </div>}

    <section className="page-stack" aria-label="Регулярные платежи">
      <div className="section-heading">
        <h2>Регулярные платежи</h2>
        {canCreate && !editing && !archiving && <button className="button primary" onClick={() => setEditing('new')}>Новый платёж</button>}
      </div>
      {!canCreate && <p className="muted">Чтобы запланировать платёж, нужен активный счёт и категория расходов.</p>}
      {editing && <PaymentForm key={editing === 'new' ? 'new' : editing.id} api={api} accounts={accounts} categories={categories}
        payment={editing === 'new' ? undefined : editing} onCancel={() => setEditing(undefined)} onSaved={() => {
          setEditing(undefined);
          templates.reload();
          calendar.reload();
        }} />}
      {archiving && <form className="panel form-panel planning-form" onSubmit={archiveForm.submit}>
        <h2>Архивировать «{archiving.name}»?</h2>
        {archiveForm.error && <p className="form-error" role="alert">{archiveForm.error}</p>}
        <div className="actions"><button className="button primary" disabled={archiveForm.busy}>Архивировать</button>
          <button type="button" className="button secondary" onClick={() => setArchiving(undefined)} disabled={archiveForm.busy}>Отмена</button></div>
      </form>}
      {templates.loading && <p className="muted" role="status">Загружаем регулярные платежи…</p>}
      {templates.error && <PlanningError message={templates.error} retry={templates.reload} />}
      {templates.data?.length === 0 && !editing && <EmptyPanel title="Подписок и обязательных платежей пока нет." />}
      {templates.data && <SubscriptionTotals payments={templates.data} />}
      {templates.data && templates.data.length > 0 && <ul className="ledger-list planning-list">
        {templates.data.map(payment => <li key={payment.id} className="planning-list-row">
          <div className="planning-item"><strong>{payment.name}</strong>
            <span className="row-meta">{paymentKinds[payment.kind]} · {frequencies[payment.frequency]}{payment.archived ? ' · Архив' : ''}</span>
            {payment.kind === 'SUBSCRIPTION' && <span className="row-meta">
              <Money amount={payment.monthlyCost} currency={payment.currency} /> в месяц · <Money amount={payment.annualCost} currency={payment.currency} /> в год
            </span>}
          </div>
          <div className="planning-item planning-item-end"><strong><Money amount={payment.amount} currency={payment.currency} /></strong>
            {!payment.archived && <div className="actions"><button className="button row-button" onClick={() => { setEditing(payment); setArchiving(undefined); }}>Изменить</button>
              <button className="button row-button" onClick={() => { setArchiving(payment); setEditing(undefined); }}>В архив</button></div>}
          </div>
        </li>)}
      </ul>}
    </section>
  </div>;
}
