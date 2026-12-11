import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CirclePlus } from 'lucide-react';
import { errorMessage, type CatalogCurrency, type Category, type CategoryType, type Currency, type FinoraApi, type Rate, type RateDraft } from './api';
import { EmptyPanel, formatDate } from './finance';
import { categoryLabel } from './ledger';
import { decimalInput, input, todayInMinsk, useSubmit } from './form';

function CategoryForm({ api, categories, category, onSaved, onCancel }: {
  api: FinoraApi;
  categories: Category[];
  category?: Category;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [type, setType] = useState<CategoryType>(category?.type ?? 'EXPENSE');
  const hasChildren = category && categories.some(item => item.parentId === category.id);
  const parents = categories.filter(item => item.id !== category?.id && item.parentId === null && item.type === type
    && (!item.archived || item.id === category?.parentId));
  const { busy, error, submit } = useSubmit(async data => {
    const draft = { type, name: input(data, 'name'), parentId: input(data, 'parentId') || null };
    if (category) await api.updateCategory(category.id, draft);
    else await api.createCategory(draft);
    onSaved();
  }, 'Не удалось сохранить категорию.');

  return (
    <form className="panel form-panel" onSubmit={submit}>
      <h2>{category ? 'Редактирование категории' : 'Новая категория'}</h2>
      <label>Название<input name="name" defaultValue={category?.name} maxLength={120} required /></label>
      <label>Тип<select value={type} disabled={Boolean(category)} onChange={event => setType(event.target.value as CategoryType)}>
        <option value="EXPENSE">Расход</option><option value="INCOME">Доход</option>
      </select></label>
      {!hasChildren && <label>Родительская категория<select key={type} name="parentId" defaultValue={category?.parentId ?? ''}>
        <option value="">Без родительской категории</option>
        {parents.map(parent => <option key={parent.id} value={parent.id}>{parent.name}{parent.archived ? ' · архив' : ''}</option>)}
      </select></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button className="button primary" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить категорию'}</button>
        <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Отмена</button>
      </div>
    </form>
  );
}

export function Categories({ api, categories, onChanged }: { api: FinoraApi; categories: Category[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<Category | 'new'>();
  const [archiving, setArchiving] = useState<Category>();
  const { busy, error, submit } = useSubmit(async () => {
    if (!archiving) return;
    await api.archiveCategory(archiving.id);
    setArchiving(undefined);
    onChanged();
  }, 'Не удалось архивировать категорию.');

  return (
    <div className="page-stack">
      {!editing && !archiving && <button className="button primary" onClick={() => setEditing('new')}><CirclePlus size={18} aria-hidden="true" />Новая категория</button>}
      {editing && <CategoryForm key={editing === 'new' ? 'new' : editing.id} api={api} categories={categories} category={editing === 'new' ? undefined : editing}
        onCancel={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); onChanged(); }} />}
      {archiving && (
        <form className="panel form-panel" onSubmit={submit}>
          <h2>Архивировать категорию «{archiving.name}»?</h2>
          <p className="muted">Она останется в истории операций.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions">
            <button className="button primary" disabled={busy}>Архивировать</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setArchiving(undefined)}>Отмена</button>
          </div>
        </form>
      )}
      {([['EXPENSE', 'Расходы'], ['INCOME', 'Доходы']] as const).map(([type, title]) => (
        <section key={type} aria-label={title} className="page-stack">
          <h2>{title}</h2>
          <ul className="ledger-list category-list">
            {categories.filter(category => category.type === type).map(category => (
              <li key={category.id} className="category-row">
                <div className="row-label">
                  <strong>{categoryLabel(category, categories)}</strong>
                  {category.archived && <span className="row-meta">В архиве</span>}
                </div>
                {category.custom && !category.archived && !editing && !archiving && (
                  <div className="actions">
                    <button className="button row-button" onClick={() => setEditing(category)}>Изменить</button>
                    <button className="button row-button" onClick={() => setArchiving(category)}>В архив</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type ForeignCurrency = RateDraft['currency'];

function ForeignOptions({ catalog }: { catalog: CatalogCurrency[] }) {
  return <>{catalog.filter(({ code }) => code !== 'BYN').map(({ code, name }) =>
    <option key={code} value={code}>{code} · {name}</option>)}</>;
}

function defaultRange() {
  const to = todayInMinsk();
  const from = new Date(to + 'T00:00:00Z');
  from.setUTCDate(from.getUTCDate() - 29);
  return { currency: 'USD' as ForeignCurrency, from: from.toISOString().slice(0, 10), to };
}

export function CurrencySettings({ api, catalog, onChanged }: { api: FinoraApi; catalog: CatalogCurrency[]; onChanged: () => void }) {
  const [base, setBase] = useState<Currency>();
  const [baseError, setBaseError] = useState('');
  const [baseNotice, setBaseNotice] = useState('');
  const [baseAttempt, setBaseAttempt] = useState(0);
  const [filters, setFilters] = useState(defaultRange);
  const [revision, setRevision] = useState(0);
  const [rates, setRates] = useState<Rate[]>();
  const [ratesError, setRatesError] = useState('');
  const [rateNotice, setRateNotice] = useState('');
  const [syncNotice, setSyncNotice] = useState('');
  const today = todayInMinsk();

  useEffect(() => {
    let active = true;
    api.currencySettings().then(value => { if (active) setBase(value.baseCurrency); })
      .catch(error => { if (active) setBaseError(errorMessage(error, 'Не удалось загрузить основную валюту.')); });
    return () => { active = false; };
  }, [api, baseAttempt]);

  useEffect(() => {
    let active = true;
    setRatesError('');
    setRates(undefined);
    api.rates(filters).then(data => { if (active) setRates(data); })
      .catch(error => { if (active) setRatesError(errorMessage(error, 'Не удалось загрузить историю курсов.')); });
    return () => { active = false; };
  }, [api, filters, revision]);

  function useRateResult(rate: { currency: ForeignCurrency; date: string }) {
    setFilters(previous => {
      const date = rate.date;
      return previous.currency === rate.currency && date >= previous.from && date <= previous.to
        ? previous : { currency: rate.currency, from: date, to: date };
    });
    setRevision(value => value + 1);
    onChanged();
  }

  const baseForm = useSubmit(async data => {
    setBaseNotice('');
    const saved = await api.updateBaseCurrency(input(data, 'baseCurrency') as Currency);
    setBase(saved.baseCurrency);
    setBaseNotice('Основная валюта сохранена.');
    onChanged();
  }, 'Не удалось сохранить основную валюту.');

  const rateForm = useSubmit(async data => {
    setRateNotice('');
    const saved = await api.saveRate({
      currency: input(data, 'currency') as ForeignCurrency,
      date: input(data, 'date'),
      rate: decimalInput(data, 'rate'),
    });
    useRateResult(saved);
    setRateNotice('Ручной курс сохранён.');
  }, 'Не удалось сохранить курс.');

  const syncForm = useSubmit(async data => {
    setSyncNotice('');
    const date = input(data, 'date');
    const imported = await api.syncRates(date);
    useRateResult({ currency: filters.currency, date });
    setSyncNotice(imported.length ? 'Курсы НБРБ загружены.' : 'На выбранную дату курсов нет.');
  }, 'Не удалось получить курсы НБРБ. Попробуйте позже или задайте курс вручную.');

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFilters({ currency: input(data, 'currency') as ForeignCurrency, from: input(data, 'from'), to: input(data, 'to') });
  }

  return (
    <div className="page-stack currencies-layout">
      <form className="panel form-panel" onSubmit={baseForm.submit}>
        <h2>Основная валюта</h2>
        <p className="muted">В ней отображается общий капитал.</p>
        {base && <label>Валюта<select name="baseCurrency" key={base} defaultValue={base}>
          {catalog.map(({ code, name }) => <option key={code} value={code}>{code} · {name}</option>)}
        </select></label>}
        {(baseForm.error || baseError) && <p className="form-error" role="alert">{baseForm.error || baseError}</p>}
        {baseNotice && <p className="form-notice" role="status">{baseNotice}</p>}
        <div className="actions">
          <button className="button primary" disabled={baseForm.busy || !base}>{baseForm.busy ? 'Сохранение…' : 'Сохранить валюту'}</button>
          {baseError && <button type="button" className="button secondary" onClick={() => { setBaseError(''); setBaseAttempt(value => value + 1); }}>Повторить</button>}
        </div>
      </form>
      <form className="panel form-panel" onSubmit={rateForm.submit}>
        <h2>Ручной курс</h2>
        <div className="form-grid">
          <label>Валюта<select name="currency" defaultValue="USD"><ForeignOptions catalog={catalog} /></select></label>
          <label>Дата<input name="date" type="date" defaultValue={today} max={today} required /></label>
        </div>
        <label>Курс, BYN за одну единицу<input name="rate" inputMode="decimal" pattern="[0-9]{1,12}([,.][0-9]{1,12})?" placeholder="0,00" required /></label>
        {rateForm.error && <p className="form-error" role="alert">{rateForm.error}</p>}
        {rateNotice && <p className="form-notice" role="status">{rateNotice}</p>}
        <button className="button primary" disabled={rateForm.busy}>{rateForm.busy ? 'Сохранение…' : 'Сохранить курс'}</button>
      </form>
      <form className="panel form-panel" onSubmit={syncForm.submit}>
        <h2>Загрузка курсов НБРБ</h2>
        <label>Дата курса<input name="date" type="date" defaultValue={today} max={today} required /></label>
        {syncForm.error && <p className="form-error" role="alert">{syncForm.error}</p>}
        {syncNotice && <p className="form-notice" role="status">{syncNotice}</p>}
        <button className="button secondary" disabled={syncForm.busy}>{syncForm.busy ? 'Загрузка…' : 'Загрузить курсы'}</button>
      </form>
      <section aria-label="История курсов" className="page-stack rates-history">
        <div className="section-heading"><h2>История курсов</h2></div>
        <form className="panel form-panel" onSubmit={search} key={[filters.currency, filters.from, filters.to].join('/')}>
          <label>Валюта истории<select name="currency" defaultValue={filters.currency}><ForeignOptions catalog={catalog} /></select></label>
          <div className="form-grid">
            <label>Дата с<input name="from" type="date" defaultValue={filters.from} max={today} required /></label>
            <label>Дата по<input name="to" type="date" defaultValue={filters.to} max={today} required /></label>
          </div>
          <button className="button secondary">Показать курсы</button>
        </form>
        {ratesError ? <p className="form-error" role="alert">{ratesError}</p> : rates ?
          rates.length ? <ul className="ledger-list rate-list">
            {rates.map(rate => <li className="rate-row" key={[rate.currency, rate.date, rate.source].join('/')}>
              <span className="row-label"><time dateTime={rate.date}>{formatDate(rate.date)}</time><span className="row-meta">{rate.source === 'NBRB' ? 'НБРБ' : 'Вручную'}</span></span>
              <strong className="money">{rate.rate.replace('.', ',')} BYN</strong>
            </li>)}
          </ul> : <EmptyPanel title="В этом периоде нет сохранённых курсов." /> : <p className="muted" role="status">Загружаем курсы…</p>}
      </section>
    </div>
  );
}
