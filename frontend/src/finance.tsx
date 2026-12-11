import { useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CirclePlus, WalletCards } from 'lucide-react';
import { currencies, type Account, type Capital, type CatalogCurrency, type Currency, type FinoraApi, type Transaction } from './api';
import { decimalInput, input, useSubmit } from './form';

const integerFormat = new Intl.NumberFormat('ru-RU');
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const rateFormat = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 8, useGrouping: false });

export function Money({ amount, currency }: { amount: string; currency: Currency }) {
  const [whole, fraction = ''] = amount.replace(/^-/, '').split('.');
  return (
    <span className="money">
      {amount.startsWith('-') && '−'}{integerFormat.format(BigInt(whole))},{fraction.padEnd(2, '0')}{' '}
      <span className="currency">{currency}</span>
    </span>
  );
}

export function formatDate(date: string) {
  return dateFormat.format(new Date(date));
}

function TransferRate({ rate, source, target }: { rate: string; source: Currency; target: Currency }) {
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

function AccountRow({ account, selected, select }: { account: Account; selected?: boolean; select?: () => void }) {
  const details = (
    <>
      <span className="row-icon"><WalletCards size={18} aria-hidden="true" /></span>
      <span className="row-label">
        <strong>{account.name}</strong>
        {account.archived && <span className="row-meta">В архиве</span>}
      </span>
      <Money amount={account.balance} currency={account.currency} />
    </>
  );
  return (
    <li>
      {select ? (
        <button type="button" className="list-row selectable" onClick={select} aria-pressed={selected}>{details}</button>
      ) : (
        <div className="list-row">{details}</div>
      )}
    </li>
  );
}

export function TransactionList({ accounts, transactions, actions }: {
  accounts: Account[];
  transactions: Transaction[];
  actions?: (transaction: Transaction) => ReactNode;
}) {
  const accountsById = new Map(accounts.map(account => [account.id, account]));
  if (!transactions.length) return <EmptyPanel title="Операций пока нет." />;

  return (
    <ul className="ledger-list">
      {transactions.map(transaction => {
        const account = accountsById.get(transaction.accountId);
        const isIncome = transaction.type === 'INCOME';
        const isTransfer = transaction.type === 'TRANSFER';
        const target = transaction.targetAccountId ? accountsById.get(transaction.targetAccountId) : undefined;
        const Icon = isTransfer ? ArrowLeftRight : isIncome ? ArrowDownLeft : ArrowUpRight;
        const tone = isTransfer ? '' : isIncome ? 'income' : 'expense';
        return (
          <li key={transaction.id}>
            <div className="list-row">
              <span className={'row-icon ' + tone}><Icon size={18} aria-hidden="true" /></span>
              <div className="row-label">
                <strong>{isTransfer ? 'Перевод' : transaction.categoryName}</strong>
                <span className="row-meta">
                  {account && <>{account.name}{target && <> → {target.name}</>} · </>}
                  <time dateTime={transaction.date}>{formatDate(transaction.date)}</time>
                </span>
                {transaction.note && <span className="row-meta">{transaction.note}</span>}
                {isTransfer && account && target && transaction.exchangeRate && account.currency !== target.currency &&
                  <TransferRate rate={transaction.exchangeRate} source={account.currency} target={target.currency} />}
              </div>
              {account && (
                <strong className={'ledger-amount ' + tone}>
                  <span>{isIncome && '+'}<Money amount={isIncome ? transaction.amount : '-' + transaction.amount} currency={account.currency} /></span>
                  {target && transaction.targetAmount && <span>+<Money amount={transaction.targetAmount} currency={target.currency} /></span>}
                </strong>
              )}
            </div>
            {actions?.(transaction)}
          </li>
        );
      })}
    </ul>
  );
}

export function Overview({ accounts, transactions, capital, capitalLoading }: {
  accounts: Account[];
  transactions: Transaction[];
  capital?: Capital;
  capitalLoading: boolean;
}) {
  if (!accounts.length) {
    return <EmptyPanel title="Добавьте первый счёт, чтобы записывать доходы и расходы."><a className="button primary" href="#accounts">Создать счёт</a></EmptyPanel>;
  }
  const displayedAccounts = accounts.filter(account => !account.archived);
  return (
    <div className="page-stack">
      <section className="panel capital-panel" aria-labelledby="overview-capital">
        <div className="section-heading">
          <h2 id="overview-capital">Общий капитал</h2>
          <a href="#currencies" className="text-link">Валюты и курсы</a>
        </div>
        {capital ?
          capital.total === null ?
            <div className="capital-details">
              <p>Не хватает курсов для {capital.missingCurrencies.join(', ')}.</p>
              {capital.knownTotal !== undefined && <p>Часть с известными курсами: <Money amount={capital.knownTotal} currency={capital.baseCurrency} /></p>}
            </div> :
            <div className="capital-value"><Money amount={capital.total} currency={capital.baseCurrency} /></div>
          : <p className="muted" role="status">{capitalLoading ? 'Рассчитываем капитал…' : 'Капитал временно недоступен.'}</p>}
        {capital?.availableTotal !== undefined && <div className="capital-details">
          <strong>Доступно для расходов</strong>
          {capital.availableTotal === null ?
            <p>Не хватает курсов для {capital.availableMissingCurrencies?.join(', ')}.</p> :
            <p><Money amount={capital.availableTotal} currency={capital.baseCurrency} /></p>}
        </div>}
      </section>
      <section aria-labelledby="overview-accounts">
        <div className="section-heading">
          <h2 id="overview-accounts">Счета</h2>
          <a href="#accounts" className="text-link">Все счета</a>
        </div>
        {displayedAccounts.length ? <ul className="ledger-list">{displayedAccounts.map(account => <AccountRow key={account.id} account={account} />)}</ul>
          : <EmptyPanel title="Все счета в архиве." />}
      </section>
      <section aria-labelledby="overview-history">
        <div className="section-heading">
          <h2 id="overview-history">Последние операции</h2>
          <a href="#transactions" className="text-link">Вся история</a>
        </div>
        <TransactionList accounts={accounts} transactions={transactions} />
      </section>
    </div>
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
    <form className="panel form-panel" onSubmit={submit}>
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

export function Accounts({ api, accounts, catalog, onChanged, renderHistory }: {
  api: FinoraApi;
  accounts: Account[];
  catalog: CatalogCurrency[];
  onChanged: (account?: Account) => void;
  renderHistory: (account: Account) => ReactNode;
}) {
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
    <div className="page-stack">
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
          <ul className="ledger-list" aria-label="Выбор счёта">
            {accounts.map(item => <AccountRow key={item.id} account={item} selected={item.id === account.id} select={() => select(item.id)} />)}
          </ul>
          {!account.archived && !creating && !editing && !archiving && (
            <div className="actions">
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
