import { useEffect, useState } from 'react';
import { CirclePlus, Flag, PiggyBank, ShieldCheck, Target } from 'lucide-react';
import { currencies, errorMessage, type Account, type FinoraApi, type SavingsGoal, type SavingsOperation, type SavingsOperationType } from './api';
import { Money } from './finance';
import { formatDate } from './dates';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';
import { amountFromCents, amountInCents, planningPercent, PlanningSkeleton } from './planning';

const statusNames = { ACTIVE: 'Накопление', PAUSED: 'Приостановлена', ARCHIVED: 'В архиве' } as const;
const priorityNames = { LOW: 'Низкий', MEDIUM: 'Обычный', HIGH: 'Высокий' } as const;
const priorityIcons = { LOW: PiggyBank, MEDIUM: Target, HIGH: Flag } as const;

export function Savings({ api, accounts, onChanged }: {
  api: FinoraApi;
  accounts: Account[];
  onChanged: () => void;
}) {
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [operation, setOperation] = useState<{ goal: SavingsGoal; type: SavingsOperationType }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.savingsGoals().then(result => {
      if (active) {
        setGoals(result);
        setLoadError('');
      }
    }).catch(error => {
      if (active) setLoadError(errorMessage(error, 'Не удалось загрузить копилки.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [api, revision]);

  const create = useSubmit(async data => {
    await api.createSavingsGoal({
      name: input(data, 'name'),
      targetAmount: decimalInput(data, 'targetAmount'),
      currency: input(data, 'currency') as typeof currencies[number],
      targetDate: input(data, 'targetDate'),
      priority: input(data, 'priority') as SavingsGoal['priority'],
    });
    setCreateOpen(false);
    setRevision(value => value + 1);
    onChanged();
  }, 'Не удалось создать копилку.');

  const changeStatus = useSubmit(async data => {
    const goalId = input(data, 'goalId');
    const action = input(data, 'action');
    if (action === 'pause') await api.pauseSavingsGoal(goalId);
    if (action === 'resume') await api.resumeSavingsGoal(goalId);
    if (action === 'archive') await api.archiveSavingsGoal(goalId);
    setRevision(value => value + 1);
    onChanged();
  }, 'Не удалось изменить состояние копилки.');

  const saveOperation = useSubmit(async data => {
    if (!operation) return;
    await api.savingsOperation(operation.goal.id, {
      accountId: input(data, 'accountId'),
      type: operation.type,
      amount: decimalInput(data, 'amount'),
      date: input(data, 'date'),
    });
    setOperation(undefined);
    setRevision(value => value + 1);
    onChanged();
  }, 'Не удалось сохранить операцию копилки.');

  if (loading) return <PlanningSkeleton label="Загружаем копилки…" />;

  return (
    <div className="page-stack">
      {loadError && <div className="error-panel">
        <p className="form-error" role="alert">{loadError}</p>
        <button className="button secondary" onClick={() => setRevision(value => value + 1)}>Повторить</button>
      </div>}
      <div className="section-heading goal-toolbar">
        <h2>Финансовые цели</h2>
        {!createOpen && <button className="button primary" onClick={() => setCreateOpen(true)}><CirclePlus size={18} aria-hidden="true" /><span>Новая копилка</span></button>}
      </div>
      {createOpen && <form className="panel form-panel" onSubmit={create.submit}>
        <h2>Новая копилка</h2>
        <label>Название<input name="name" maxLength={120} placeholder="Например, отпуск" required /></label>
        <div className="form-grid">
          <label>Целевая сумма<input name="targetAmount" inputMode="decimal" pattern="[0-9]{1,14}([,.][0-9]{1,2})?" required /></label>
          <label>Валюта<select name="currency" defaultValue="BYN">
            {currencies.map(currency => <option key={currency} value={currency}>{currency}</option>)}
          </select></label>
        </div>
        <div className="form-grid">
          <label>Срок достижения<input name="targetDate" type="date" min={todayInMinsk()} defaultValue={todayInMinsk()} required /></label>
          <label>Приоритет<select name="priority" defaultValue="MEDIUM">
            <option value="LOW">Низкий</option><option value="MEDIUM">Обычный</option><option value="HIGH">Высокий</option>
          </select></label>
        </div>
        {create.error && <p className="form-error" role="alert">{create.error}</p>}
        <div className="actions">
          <button className="button primary" disabled={create.busy}>{create.busy ? 'Создание…' : 'Создать копилку'}</button>
          <button type="button" className="button secondary" onClick={() => setCreateOpen(false)} disabled={create.busy}>Отмена</button>
        </div>
      </form>}

      {!goals.length && !createOpen && <div className="empty-panel">
        <p>Копилок пока нет. Создайте цель, чтобы начать откладывать.</p>
      </div>}
      <div className="goal-cards">{goals.map(goal => {
        const availableAccounts = accounts.filter(account => !account.archived && account.currency === goal.currency);
        const balance = amountInCents(goal.balance);
        const remaining = amountInCents(goal.targetAmount) - balance;
        const isComplete = remaining <= 0n;
        const Icon = isComplete ? ShieldCheck : priorityIcons[goal.priority];
        return <section className="panel savings-goal rose-goal" key={goal.id} aria-label={goal.name} data-priority={goal.priority}>
          <div className="goal-card-title">
            <span className="planning-symbol"><Icon size={21} aria-hidden="true" /></span>
            <div className="row-label">
              <h2>{goal.name}</h2>
              <span className="row-meta">{statusNames[goal.status]} · {priorityNames[goal.priority]} приоритет</span>
            </div>
            <strong className="goal-percent">{planningPercent(Number(goal.progressPercent) / 100)}</strong>
          </div>
          <div className="goal-balance"><strong><Money amount={goal.balance} currency={goal.currency} /></strong>
            <span>из <Money amount={goal.targetAmount} currency={goal.currency} /></span>
          </div>
          <progress className="rose-progress" aria-label={`Прогресс ${goal.name}`} max={100} value={Number(goal.progressPercent)} />
          <div className="goal-target-details">
            {isComplete ? <strong className="income">Цель достигнута</strong> : <span>Осталось <Money amount={amountFromCents(remaining)} currency={goal.currency} /></span>}
            <span>До {formatDate(goal.targetDate)}</span>
          </div>
          <div className="savings-metrics">
            <span>Рекомендуемый взнос в месяц <Money amount={goal.monthlyContribution} currency={goal.currency} /></span>
            <span>Прогноз: {goal.forecastDate ? formatDate(goal.forecastDate) : 'недоступен'}</span>
          </div>
          {goal.reserves.length > 0 && <div className="savings-reserves">
            <strong>Резервы по счетам</strong>
            {goal.reserves.map(reserve => <span key={reserve.accountId}>{reserve.accountName} · <Money amount={reserve.amount} currency={goal.currency} /></span>)}
          </div>}
          <div className="actions">
            {goal.status !== 'ARCHIVED' && <button type="button" className="button primary"
              disabled={!availableAccounts.length || goal.status !== 'ACTIVE'}
              onClick={() => setOperation({ goal, type: 'DEPOSIT' })}>Пополнить</button>}
            {Number(goal.balance) > 0 && <button type="button" className="button secondary" disabled={!availableAccounts.length}
              onClick={() => setOperation({ goal, type: 'WITHDRAWAL' })}>Снять</button>}
            {goal.status !== 'ARCHIVED' && <>
              <form onSubmit={changeStatus.submit}>
                <input type="hidden" name="goalId" value={goal.id} />
                <input type="hidden" name="action" value={goal.status === 'PAUSED' ? 'resume' : 'pause'} />
                <button className="button secondary" disabled={changeStatus.busy}>
                  {goal.status === 'PAUSED' ? 'Возобновить' : 'Приостановить'}
                </button>
              </form>
              {isComplete && <form onSubmit={changeStatus.submit}>
                <input type="hidden" name="goalId" value={goal.id} />
                <input type="hidden" name="action" value="archive" />
                <button className="button secondary" disabled={changeStatus.busy}>В архив</button>
              </form>}
            </>}
          </div>
          {changeStatus.error && <p className="form-error" role="alert">{changeStatus.error}</p>}
          {!availableAccounts.length && goal.status !== 'ARCHIVED' &&
            <p className="form-notice">Для операций нужен активный счёт в валюте копилки ({goal.currency}).</p>}
          {operation?.goal.id === goal.id && <form className="panel form-panel savings-operation" onSubmit={saveOperation.submit}>
            <h3>{operation.type === 'DEPOSIT' ? 'Пополнение' : 'Снятие'} · {goal.name}</h3>
            <label>Счёт<select name="accountId" required>
              {availableAccounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
            </select></label>
            <div className="form-grid">
              <label>Сумма<input name="amount" inputMode="decimal" pattern="[0-9]{1,14}([,.][0-9]{1,2})?" required /></label>
              <label>Дата<input name="date" type="date" defaultValue={todayInMinsk()} required /></label>
            </div>
            {saveOperation.error && <p className="form-error" role="alert">{saveOperation.error}</p>}
            <div className="actions">
              <button className="button primary" disabled={saveOperation.busy}>{saveOperation.busy ? 'Сохранение…' : 'Сохранить'}</button>
              <button type="button" className="button secondary" onClick={() => setOperation(undefined)} disabled={saveOperation.busy}>Отмена</button>
            </div>
          </form>}
          <GoalHistory key={goal.id + revision} api={api} goal={goal} accounts={accounts} />
        </section>;
      })}</div>
    </div>
  );
}

function GoalHistory({ api, goal, accounts }: { api: FinoraApi; goal: SavingsGoal; accounts: Account[] }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SavingsOperation[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (!items.length && !loading) {
      setLoading(true);
      try {
        setItems(await api.savingsHistory(goal.id));
        setError('');
      } catch (failure) {
        setError(errorMessage(failure, 'Не удалось загрузить историю.'));
      } finally {
        setLoading(false);
      }
    }
  }

  async function retry() {
    setLoading(true);
    try {
      setItems(await api.savingsHistory(goal.id));
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Не удалось загрузить историю.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="savings-history">
      <button type="button" className="text-link" aria-expanded={open} onClick={toggle}>История накоплений</button>
      {open && (loading ? <p className="muted" role="status">Загружаем историю…</p> : error ?
        <div><p className="form-error" role="alert">{error}</p><button type="button" className="button secondary" onClick={retry}>Повторить</button></div>
        : !items.length ? <p className="muted">Операций пока нет.</p> :
          <ul className="ledger-list">{items.map(item => {
            const account = accounts.find(candidate => candidate.id === item.accountId);
            return <li className="list-row" key={item.id}>
              <span className="row-label">
                <strong>{item.type === 'DEPOSIT' ? 'Пополнение' : 'Снятие'}</strong>
                <span className="row-meta">{account?.name ?? 'Счёт'} · {formatDate(item.date)}</span>
              </span>
              <Money amount={item.amount} currency={goal.currency} />
            </li>;
          })}</ul>)}
    </div>
  );
}
