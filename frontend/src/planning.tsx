import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { errorMessage } from './api';
import './planning.css';

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function dateAtMonth(month: string, offset: number, day: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, day)).toISOString().slice(0, 10);
}

export function monthRange(month: string) {
  return { from: `${month}-01`, to: dateAtMonth(month, 1, 0) };
}

export function amountInCents(amount: string) {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}

export function amountFromCents(amount: bigint) {
  const absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

const percentFormat = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });

export function planningPercent(ratio: number) {
  return percentFormat.format(ratio);
}

export function PlanningSkeleton({ label }: { label: string }) {
  return <div className="panel planning-skeleton" role="status" aria-label={label}>
    <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
  </div>;
}

export function MonthPicker({ month, onChange, min = '1900-01', max = '9998-12' }: {
  month: string; onChange: (month: string) => void; min?: string; max?: string;
}) {
  const label = monthFormat.format(new Date(`${month}-01`));
  function select(value: string) {
    if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value) && value >= min && value <= max) onChange(value);
  }
  function shift(offset: number) { select(dateAtMonth(month, offset, 1).slice(0, 7)); }

  return <div className="month-picker" aria-label="Выбор месяца">
    <button type="button" className="button secondary" aria-label="Предыдущий месяц" disabled={month <= min} onClick={() => shift(-1)}>
      <ChevronLeft size={18} aria-hidden="true" />
    </button>
    <label className="month-input" title={label}>
      <span className="visually-hidden">Месяц</span>
      <input type="month" key={month} defaultValue={month} min={min} max={max} placeholder="ГГГГ-ММ"
        onChange={event => select(event.currentTarget.value)}
        onBlur={event => { event.currentTarget.value = month; }} />
    </label>
    <button type="button" className="button secondary" aria-label="Следующий месяц" disabled={month >= max} onClick={() => shift(1)}>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  </div>;
}

export function usePlanningData<T>(load: () => Promise<T>, fallback: string) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ data?: T; error?: string }>({});

  useEffect(() => {
    let active = true;
    setState({});
    load().then(data => { if (active) setState({ data }); })
      .catch(failure => { if (active) setState({ error: errorMessage(failure, fallback) }); });
    return () => { active = false; };
  }, [load, fallback, revision]);

  return { ...state, loading: state.data === undefined && state.error === undefined, reload: () => setRevision(value => value + 1) };
}

export function PlanningError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="error-panel">
    <p className="form-error" role="alert">{message}</p>
    <button type="button" className="button secondary" onClick={retry}>Повторить</button>
  </div>;
}
