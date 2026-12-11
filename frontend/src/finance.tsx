import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeftRight, BriefcaseBusiness, Bus, CirclePlus, Coffee, CreditCard, Gift, HeartPulse, House, ReceiptText, ShoppingBasket, Tag, Wallet, WalletCards } from 'lucide-react';
import { currencies, type Account, type Analytics, type CatalogCurrency, type Currency, type FinoraApi, type Transaction, type TransactionType } from './api';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';
import { formatDate } from './dates';
import { useAmountVisibility } from './ui';
import './ledger.css';

export { formatDate } from './dates';

const integerFormat = new Intl.NumberFormat('ru-RU');
const rateFormat = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 8, useGrouping: false });

export function Money({ amount, currency, showPositive = false }: { amount: string; currency: Currency; showPositive?: boolean }) {
  const { hidden } = useAmountVisibility();
  if (hidden) return <span className="money money-hidden" role="img" aria-label="Сумма скрыта">••••</span>;
  const [whole, fraction = ''] = amount.replace(/^-/, '').split('.');
  return (
    <span className="money">
      {amount.startsWith('-') ? '−' : showPositive ? '+' : ''}{integerFormat.format(BigInt(whole))},{fraction.padEnd(2, '0')}{'\u00a0'}
      <span className="currency">{currency}</span>
    </span>
  );
}

function TransferRate({ rate, source, target }: { rate: string; source: Currency; target: Currency }) {
  const { hidden } = useAmountVisibility();
  if (hidden) return null;
  const formatted = rateFormat.format(Number(rate));
  const exact = Number(formatted.replace(',', '.')) === Number(rate);
  return <span className="row-meta" title={`1 ${source} = ${rate.replace('.', ',')} ${target}`}>
    1 {source} {exact ? '=' : '≈'} {formatted} {target}
  </span>;
}

export function EmptyPanel({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-panel"><p>{title}</p>{children}</div>;
}

export function AccountOptions({ accounts }: { accounts: Account[] }) {
  return <>{accounts.map(account => (
    <option key={account.id} value={account.id}>
      {account.name} · {account.currency}{account.archived ? ' · архив' : ''}
    </option>
  ))}</>;
}

const categorySymbols = [
  [/продукт|супермаркет|магазин|покупк/i, ShoppingBasket],
  [/зарплат|работ|преми/i, BriefcaseBusiness],
  [/кофе|кафе|ресторан/i, Coffee],
  [/транс|авто|такси/i, Bus],
  [/аптек|здоров|врач/i, HeartPulse],
  [/жил|дом|аренд/i, House],
  [/подар/i, Gift],
  [/комисс|платёж|платеж|связь/i, ReceiptText],
] as const;

const entryTypeLabels: Record<TransactionType, string> = { EXPENSE: 'Расход', INCOME: 'Доход', TRANSFER: 'Перевод' };

export function CategoryIcon({ name, type = 'EXPENSE' }: { name: string | null; type?: TransactionType }) {
  const Icon = type === 'TRANSFER' ? ArrowLeftRight : categorySymbols.find(([pattern]) => pattern.test(name ?? ''))?.[1] ?? (type === 'INCOME' ? BriefcaseBusiness : Tag);
  return <span className="category-icon" data-type={type}><Icon size={19} aria-hidden="true" /></span>;
}

export function AccountCard({ account, selected, select, equivalent }: {
  account: Account;
  selected?: boolean;
  select?: () => void;
  equivalent?: { amount: string; currency: Currency };
}) {
  const Icon = /карт/i.test(account.name) ? CreditCard : /налич|кошел/i.test(account.name) ? Wallet : WalletCards;
  const details = (
    <>
      <span className="account-emblem" data-currency={account.currency}><Icon size={20} aria-hidden="true" /></span>
      <span className="row-label">
        <strong>{account.name}</strong>
        <span className="row-meta">{account.currency}{account.archived ? ' · В архиве' : ''}</span>
      </span>
      <span className="account-value">
        <Money amount={account.balance} currency={account.currency} />
        {equivalent && equivalent.currency !== account.currency && <span className="row-meta">≈ <Money {...equivalent} /></span>}
      </span>
    </>
  );
  return (
    <li>
      {select ? (
        <button type="button" className="account-card" onClick={select} aria-pressed={selected}>{details}</button>
      ) : (
        <div className="account-card">{details}</div>
      )}
    </li>
  );
}

export function TransactionList({ accounts, transactions, actions, groupByDate = false }: {
  accounts: Account[];
  transactions: Transaction[];
  actions?: (transaction: Transaction) => ReactNode;
  groupByDate?: boolean;
}) {
  const accountsById = new Map(accounts.map(account => [account.id, account]));
  if (!transactions.length) return <EmptyPanel title="Операций пока нет." />;

  const today = todayInMinsk();
  const previousDay = new Date(`${today}T00:00:00Z`);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  const yesterday = previousDay.toISOString().slice(0, 10);

  return (
    <ul className="ledger-list transaction-list">
      {transactions.map((transaction, index) => {
        const account = accountsById.get(transaction.accountId);
        const isIncome = transaction.type === 'INCOME';
        const isTransfer = transaction.type === 'TRANSFER';
        const target = transaction.targetAccountId ? accountsById.get(transaction.targetAccountId) : undefined;
        const tone = isTransfer ? 'transfer' : isIncome ? 'income' : 'expense';
        const dayLabel = transaction.date === today ? 'Сегодня' : transaction.date === yesterday ? 'Вчера' : formatDate(transaction.date);
        return (
          <Fragment key={transaction.id}>
          {groupByDate && transactions[index - 1]?.date !== transaction.date && (
            <li className="transaction-date"><time dateTime={transaction.date}>{dayLabel}</time></li>
          )}
          <li className="transaction-item">
            <div className="list-row transaction-row">
              <CategoryIcon name={transaction.categoryName} type={transaction.type} />
              <div className="row-label">
                <strong>{isTransfer ? 'Перевод' : transaction.categoryName ?? entryTypeLabels[transaction.type]}</strong>
                <span className="row-meta">
                  <span className="visually-hidden">{entryTypeLabels[transaction.type]} · </span>
                  {!groupByDate && <><time dateTime={transaction.date}>{dayLabel}</time>{account && ' · '}</>}
                  {account && <>{account.name}{target && <> → {target.name}</>}</>}
                </span>
                {transaction.note && <span className="row-meta">{transaction.note}</span>}
                {isTransfer && account && target && transaction.exchangeRate && account.currency !== target.currency &&
                  <TransferRate rate={transaction.exchangeRate} source={account.currency} target={target.currency} />}
                {isTransfer && account && transaction.fee && Number(transaction.fee) > 0 && (
                  <span className="row-meta">Комиссия <Money amount={transaction.fee} currency={account.currency} /></span>
                )}
              </div>
              {account && (
                <strong className={'ledger-amount ' + tone}>
                  <Money amount={isIncome ? transaction.amount : '-' + transaction.amount} currency={account.currency} showPositive={isIncome} />
                  {target && transaction.targetAmount && <Money amount={transaction.targetAmount} currency={target.currency} showPositive />}
                </strong>
              )}
            </div>
            {actions?.(transaction)}
          </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

function AccountForm({ api, catalog, account, onSaved, onCancel }: {
  api: FinoraApi;
  catalog: CatalogCurrency[];
  account?: Account;
  onSaved: (account: Account) => void;
  onCancel?: () => void;
}) {
  const { busy, error, submit } = useSubmit(async data => {
    const draft = { name: input(data, 'name'), initialBalance: decimalInput(data, 'initialBalance') };
    const saved = account ? await api.updateAccount(account.id, draft)
      : await api.createAccount({ ...draft, currency: input(data, 'currency') as Currency });
    onSaved(saved);
  }, 'Не удалось сохранить счёт. Проверьте название и начальный баланс.');

  return (
    <form className="panel form-panel account-form" onSubmit={submit}>
      <h2>{account ? 'Редактирование счёта' : 'Новый счёт'}</h2>
      <label>Название<input name="name" defaultValue={account?.name} placeholder="Например, основная карта" maxLength={120} required /></label>
      <div className="form-grid">
        <label>Начальный баланс<input name="initialBalance" defaultValue={account?.initialBalance.replace('.', ',') ?? '0,00'} inputMode="decimal" pattern="-?[0-9]{1,14}([,.][0-9]{1,2})?" required /></label>
        <label>Валюта{account ? <input value={account.currency} readOnly /> :
          <select name="currency" defaultValue="BYN">
            {(catalog.length ? catalog : currencies.map(code => ({ code, name: code }))).map(({ code, name }) =>
              <option key={code} value={code}>{name === code ? code : name + ' · ' + code}</option>)}
          </select>}</label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button className="button primary" disabled={busy}>{busy ? 'Сохранение…' : account ? 'Сохранить' : 'Создать счёт'}</button>
        {onCancel && <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Отмена</button>}
      </div>
    </form>
  );
}

export function Accounts({ api, accounts, catalog, revision, onChanged, renderHistory }: {
  api: FinoraApi;
  accounts: Account[];
  catalog: CatalogCurrency[];
  revision: number;
  onChanged: (account?: Account) => void;
  renderHistory: (account: Account) => ReactNode;
}) {
  const [report, setReport] = useState<Analytics>();

  useEffect(() => {
    let active = true;
    const date = todayInMinsk();
    api.analytics(date, date).then(result => {
      if (active) setReport(result);
    }).catch(() => {
      if (active) setReport(undefined);
    });
    return () => { active = false; };
  }, [api, revision]);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [selected, setSelected] = useState<string>();
  const account = accounts.find(item => item.id === selected) ?? accounts[0];

  const { busy, error, submit } = useSubmit(async () => {
    if (!account) return;
    await api.archiveAccount(account.id);
    setArchiving(false);
    onChanged({ ...account, archived: true });
  }, 'Не удалось архивировать счёт.');
  const availability = useSubmit(async data => {
    const updated = await api.setAccountAvailability(account!.id, data.get('excludeFromAvailable') === 'on');
    onChanged(updated);
  }, 'Не удалось изменить доступность счёта.');

  function select(id: string) {
    setSelected(id);
    setEditing(false);
    setArchiving(false);
  }

  return (
    <div className="page-stack accounts-page">
      {accounts.length > 0 && (
        <div className="section-heading">
          <h2>Ваши счета</h2>
          {!creating && <button className="button secondary" onClick={() => { setCreating(true); setEditing(false); setArchiving(false); }}><CirclePlus size={18} aria-hidden="true" /> Новый счёт</button>}
        </div>
      )}
      {(!accounts.length || creating) && (
        <AccountForm api={api} catalog={catalog} onCancel={accounts.length ? () => setCreating(false) : undefined} onSaved={created => {
          select(created.id);
          setCreating(false);
          onChanged(created);
        }} />
      )}
      {account && (
        <>
          <ul className="account-card-list" aria-label="Выбор счёта">
            {accounts.map(item => {
              const estimate = report?.accounts.find(position => position.accountId === item.id)?.baseValue.total;
              const equivalent = report && estimate != null ? { amount: estimate, currency: report.baseCurrency } : undefined;
              return <AccountCard key={item.id} account={item} equivalent={equivalent} selected={item.id === account.id} select={() => select(item.id)} />;
            })}
          </ul>
          {!account.archived && !creating && !editing && !archiving && (
            <div className="actions account-actions">
              <button type="button" className="button secondary" onClick={() => setEditing(true)}>Редактировать счёт</button>
              <button type="button" className="button secondary" onClick={() => setArchiving(true)}>В архив</button>
            </div>
          )}
          {!creating && !editing && !archiving && <form key={account.id} className="panel form-panel availability-form" onSubmit={availability.submit}>
            <label className="check-row">
              <input type="checkbox" name="excludeFromAvailable" defaultChecked={account.excludedFromAvailable} />
              Не учитывать счёт в доступных для расходов средствах
            </label>
            {availability.error && <p className="form-error" role="alert">{availability.error}</p>}
            <button className="button secondary" disabled={availability.busy}>
              {availability.busy ? 'Сохранение…' : 'Сохранить настройку доступности'}
            </button>
          </form>}
          {editing && !account.archived && <AccountForm key={account.id} api={api} catalog={catalog} account={account} onCancel={() => setEditing(false)}
            onSaved={saved => { setEditing(false); onChanged(saved); }} />}
          {archiving && !account.archived && (
            <form key={account.id} className="panel form-panel" onSubmit={submit}>
              <h2>Архивировать счёт?</h2>
              <p className="muted">Баланс и история сохранятся. Счёт исчезнет из списка для новых операций.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="actions">
                <button className="button primary" disabled={busy}>Архивировать</button>
                <button type="button" className="button secondary" onClick={() => setArchiving(false)} disabled={busy}>Отмена</button>
              </div>
            </form>
          )}
          <section aria-label={'История счёта ' + account.name} className="page-stack" key={account.id}>
            <div className="section-heading"><h2>История счёта</h2>{!account.archived && <a className="text-link" href="#add">Добавить операцию</a>}</div>
            {renderHistory(account)}
          </section>
        </>
      )}
    </div>
  );
}
