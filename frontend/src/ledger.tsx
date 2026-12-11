import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { errorMessage, type Account, type Category, type CategoryType, type FinoraApi, type Transaction, type TransactionFilters, type TransactionPage, type TransactionSort, type TransactionType } from './api';
import { AccountOptions, CategoryIcon, EmptyPanel, TransactionList } from './finance';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';
import { ConfirmDialog, Skeleton } from './ui';

const moneyPattern = '[0-9]{1,14}([,.][0-9]{1,2})?';
const pageSize = 20;

export function categoryLabel(category: Category, categories: Category[]) {
  const parent = categories.find(item => item.id === category.parentId);
  return parent ? parent.name + ' / ' + category.name : category.name;
}

export function TransactionForm({ api, accounts, categories, transaction, onSaved, onCancel }: {
  api: FinoraApi;
  accounts: Account[];
  categories: Category[];
  transaction?: Transaction;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [type, setType] = useState<TransactionType>(transaction?.type ?? 'EXPENSE');
  const [accountId, setAccountId] = useState(transaction?.accountId ?? accounts.find(account => !account.archived)?.id ?? '');
  const [targetId, setTargetId] = useState(transaction?.targetAccountId ?? '');
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? '');
  const senderAccounts = accounts.filter(account => !account.archived || account.id === transaction?.accountId);
  const targetAccounts = accounts.filter(account => account.id !== accountId && (!account.archived || account.id === transaction?.targetAccountId));
  const account = senderAccounts.find(item => item.id === accountId);
  const target = targetAccounts.find(item => item.id === targetId);
  const filteredCategories = categories.filter(category => category.type === type && (!category.archived || category.id === transaction?.categoryId));
  const isTransfer = type === 'TRANSFER';
  const sameCurrency = account && target && account.currency === target.currency;

  const { busy, error, submit } = useSubmit(async data => {
    const entry = { accountId, amount: decimalInput(data, 'amount'), date: input(data, 'date'), note: input(data, 'note') };
    if (type === 'TRANSFER') {
      const draft = { ...entry, targetAccountId: targetId, targetAmount: sameCurrency ? entry.amount : decimalInput(data, 'targetAmount'), fee: decimalInput(data, 'fee') || null };
      if (transaction) await api.updateTransfer(transaction.id, draft);
      else await api.createTransfer(draft);
    } else {
      const draft = { ...entry, type, categoryId: input(data, 'categoryId') };
      if (transaction) await api.updateTransaction(transaction.id, draft);
      else await api.createTransaction(draft);
    }
    onSaved();
  }, 'Не удалось сохранить операцию. Проверьте сумму, счёт и категорию.');

  if (!senderAccounts.length) {
    return <EmptyPanel title="Чтобы добавить операцию, сначала создайте активный счёт."><a className="button primary" href="#accounts">Создать счёт</a></EmptyPanel>;
  }

  const options: ReadonlyArray<readonly [TransactionType, string]> = transaction?.type === 'TRANSFER'
    ? [['TRANSFER', 'Перевод']]
    : [['EXPENSE', 'Расход'], ['INCOME', 'Доход'], ...(!transaction && accounts.filter(item => !item.archived).length > 1 ? [['TRANSFER', 'Перевод']] as const : [])];

  return (
    <form className="panel form-panel transaction-form" onSubmit={submit} aria-busy={busy}>
      {transaction && <h2>{isTransfer ? 'Редактирование перевода' : 'Редактирование операции'}</h2>}
      {options.length > 1 && (
        <fieldset className="type-toggle">
          <legend className="visually-hidden">Тип операции</legend>
          {options.map(([value, label]) => (
            <label key={value}><input type="radio" name="type" value={value} checked={type === value} onChange={() => {
              setType(value);
              setCategoryId(transaction?.type === value ? transaction.categoryId ?? '' : '');
            }} /><span>{label}</span></label>
          ))}
        </fieldset>
      )}
      <div className="form-grid transaction-amounts">
        <label>{isTransfer ? 'Сумма списания' : 'Сумма'}{account && ', ' + account.currency}
          <input name="amount" defaultValue={transaction?.amount.replace('.', ',')} inputMode="decimal" placeholder="0,00" pattern={moneyPattern} required />
        </label>
        {isTransfer && target && !sameCurrency && (
          <label>Сумма зачисления, {target.currency}
            <input name="targetAmount" defaultValue={transaction?.targetAmount?.replace('.', ',')} inputMode="decimal" placeholder="0,00" pattern={moneyPattern} required />
          </label>
        )}
      </div>
      <label>{isTransfer ? 'Со счёта' : 'Счёт'}<select name="accountId" value={accountId} onChange={event => {
        const id = event.target.value;
        setAccountId(id);
        if (id === targetId) setTargetId('');
      }} required><AccountOptions accounts={senderAccounts} /></select></label>
      {isTransfer && (
        <label>На счёт<select name="targetAccountId" value={target?.id ?? ''} onChange={event => setTargetId(event.target.value)} required>
          <option value="" disabled>Выберите счёт</option>
          <AccountOptions accounts={targetAccounts} />
        </select></label>
      )}
      <label>Дата<input type="date" name="date" defaultValue={transaction?.date ?? todayInMinsk()} required /></label>
      {isTransfer && (
        <label>Комиссия{account && ', ' + account.currency}
          <input name="fee" defaultValue={transaction?.fee?.replace('.', ',')} inputMode="decimal" placeholder="Без комиссии" pattern={moneyPattern} />
          <small>Комиссия добавляется отдельным расходом.</small>
        </label>
      )}
      {!isTransfer && filteredCategories.length > 0 && (
        <label>Категория<span className="category-control"><CategoryIcon name={categories.find(category => category.id === categoryId)?.name ?? null} type={type} />
          <select key={type} name="categoryId" defaultValue={transaction?.type === type ? transaction.categoryId ?? '' : ''} onChange={event => setCategoryId(event.target.value)} required>
          <option value="" disabled>Выберите категорию</option>
          {filteredCategories.map(category =>
            <option key={category.id} value={category.id}>{categoryLabel(category, categories)}{category.archived ? ' · архив' : ''}</option>)}
        </select></span></label>
      )}
      <label>Комментарий<textarea name="note" defaultValue={transaction?.note ?? ''} rows={2} maxLength={500} placeholder="Необязательно" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button className="button primary" disabled={busy || (isTransfer ? !target : !filteredCategories.length)}>
          {busy ? 'Сохранение…' : transaction ? 'Сохранить изменения' : 'Сохранить операцию'}
        </button>
        {onCancel && <button className="button secondary" type="button" onClick={onCancel} disabled={busy}>Отмена</button>}
      </div>
    </form>
  );
}

export function History({ api, accounts, categories, revision, accountId, onChanged }: {
  api: FinoraApi;
  accounts: Account[];
  categories: Category[];
  revision: number;
  accountId?: string;
  onChanged: () => void;
}) {
  const [filters, setFilters] = useState<TransactionFilters>({});
  const [result, setResult] = useState<TransactionPage>();
  const [loading, setLoading] = useState(true);
  const [reportError, setReportError] = useState('');
  const [retry, setRetry] = useState(0);
  const [filterVersion, setFilterVersion] = useState(0);
  const [editing, setEditing] = useState<Transaction>();
  const [removing, setRemoving] = useState<Transaction>();
  const { busy, error, submit } = useSubmit(async () => {
    if (!removing) return;
    if (removing.type === 'TRANSFER') await api.deleteTransfer(removing.id);
    else await api.deleteTransaction(removing.id);
    if (result?.items.length === 1 && (filters.page ?? 0) > 0) {
      setFilters(previous => ({ ...previous, page: (previous.page ?? 0) - 1 }));
    }
    setRemoving(undefined);
    onChanged();
  }, 'Не удалось удалить операцию.');

  useEffect(() => {
    let active = true;
    setReportError('');
    setLoading(true);
    api.transactionsPage({ ...filters, accountId: accountId ?? filters.accountId, size: pageSize })
      .then(data => {
        if (!active) return;
        const lastPage = Math.max(0, Math.ceil(data.total / data.size) - 1);
        if (data.page > lastPage) setFilters(previous => ({ ...previous, page: lastPage }));
        else setResult(data);
      })
      .catch(error => { if (active) setReportError(errorMessage(error, 'Не удалось загрузить операции.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accountId, api, filters, revision, retry]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setEditing(undefined);
    setRemoving(undefined);
    setFilters({
      accountId: input(values, 'accountId'),
      query: input(values, 'query'),
      categoryId: input(values, 'categoryId'),
      type: (input(values, 'type') || undefined) as TransactionType | undefined,
      from: input(values, 'from'),
      to: input(values, 'to'),
      sort: (input(values, 'sort') || undefined) as TransactionSort | undefined,
    });
  }

  if (editing) return <TransactionForm key={editing.id} api={api} accounts={accounts} categories={categories} transaction={editing} onSaved={() => {
    setEditing(undefined);
    onChanged();
  }} onCancel={() => setEditing(undefined)} />;

  return (
    <div className="page-stack history-page">
      {!accountId && <div className="list-actions"><a className="button primary" href="#add">Добавить операцию</a></div>}
      <form className="panel form-panel history-filter" key={filterVersion} onSubmit={applyFilters} onReset={event => {
          event.preventDefault();
          setFilterVersion(value => value + 1);
          setFilters({});
          setRemoving(undefined);
        }}>
          <div className="history-search"><label><span className="visually-hidden">Поиск операций</span><span className="search-control"><Search size={18} aria-hidden="true" /><input name="query" defaultValue={filters.query} type="search" placeholder="Комментарий, категория или счёт" maxLength={200} /></span></label>
            <button className="button primary" type="submit">Применить</button></div>
          <details className="history-advanced">
            <summary><SlidersHorizontal size={18} aria-hidden="true" /> Фильтры и сортировка</summary>
          <div className="form-grid">
            <label>Тип<select name="type" defaultValue={filters.type ?? ''}>
              <option value="">Все операции</option><option value="INCOME">Доходы</option><option value="EXPENSE">Расходы</option><option value="TRANSFER">Переводы</option>
            </select></label>
            <label>Категория<select name="categoryId" defaultValue={filters.categoryId ?? ''}>
              <option value="">Все категории</option>
              {categories.map(category => <option key={category.id} value={category.id}>{categoryLabel(category, categories)}</option>)}
            </select></label>
          </div>
          <div className="form-grid">
            <label>Дата с<input name="from" type="date" defaultValue={filters.from} /></label>
            <label>Дата по<input name="to" type="date" defaultValue={filters.to} /></label>
          </div>
          <div className={accountId ? undefined : 'form-grid'}>
            {!accountId && <label>Счёт<select name="accountId" defaultValue={filters.accountId ?? ''}><option value="">Все счета</option><AccountOptions accounts={accounts} /></select></label>}
            <label>Сортировка<select name="sort" defaultValue={filters.sort ?? 'dateDesc'}>
              <option value="dateDesc">Сначала новые</option><option value="dateAsc">Сначала старые</option>
              <option value="amountDesc">По убыванию суммы</option><option value="amountAsc">По возрастанию суммы</option>
            </select></label>
          </div>
          <div className="actions"><button type="reset" className="button secondary">Сбросить</button></div>
          </details>
      </form>
      {reportError && <div className="error-panel"><p className="form-error" role="alert">{reportError}</p><button className="button secondary" onClick={() => setRetry(value => value + 1)}>Повторить</button></div>}
      {loading && !result && <Skeleton label="Загружаем операции" />}
      {removing && (
        <ConfirmDialog title={removing.type === 'TRANSFER' ? 'Удалить перевод?' : 'Удалить операцию?'}
          busy={busy} error={error} confirm="Удалить" onSubmit={submit} onCancel={() => setRemoving(undefined)}>
          {removing.type === 'TRANSFER' ? 'Перевод и связанная комиссия будут удалены. Балансы обоих счетов пересчитаются.' : 'Операция будет удалена, а баланс счёта пересчитается.'}
        </ConfirmDialog>
      )}
      {result && !reportError && (
        <>
          <TransactionList accounts={accounts} transactions={result.items} groupByDate={!filters.sort || filters.sort.startsWith('date')} actions={entry =>
            entry.transferId ? <div className="row-controls row-meta">Комиссия редактируется вместе с переводом.</div> :
              entry.recurringOccurrenceId ? <div className="row-controls row-meta"><a className="text-link" href="#calendar">Платёж подтверждён в календаре</a></div> :
              <div className="row-controls">
                <button type="button" className="button row-button" disabled={busy || loading} onClick={() => { setRemoving(undefined); setEditing(entry); }}><Pencil size={16} aria-hidden="true" />Изменить</button>
                <button type="button" className="button row-button" disabled={busy || loading} onClick={() => setRemoving(entry)}><Trash2 size={16} aria-hidden="true" />Удалить</button>
              </div>} />
          {result.total > result.size && <nav className="pagination" aria-label="Страницы операций">
            <button type="button" className="button secondary" aria-label="Предыдущая страница" disabled={result.page === 0 || loading} onClick={() => setFilters({ ...filters, page: result.page - 1 })}><ChevronLeft size={20} aria-hidden="true" /></button>
            <span className="muted" aria-live="polite">{result.page + 1} из {Math.ceil(result.total / result.size)}</span>
            <button type="button" className="button secondary" aria-label="Следующая страница" disabled={(result.page + 1) * result.size >= result.total || loading} onClick={() => setFilters({ ...filters, page: result.page + 1 })}><ChevronRight size={20} aria-hidden="true" /></button>
          </nav>}
        </>
      )}
    </div>
  );
}
