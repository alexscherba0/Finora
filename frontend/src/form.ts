import { useState, type FormEvent } from 'react';
import { errorMessage } from './api';

export function useSubmit(run: (data: FormData) => Promise<void>, fallback: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await run(data);
    } catch (failure) {
      setError(errorMessage(failure, fallback));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, submit };
}

export function input(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}

export function decimalInput(data: FormData, name: string) {
  return input(data, name).replace(',', '.').replace(/^(-?)0+(?=\d)/, '$1');
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Minsk', year: 'numeric', month: '2-digit', day: '2-digit' });

export function todayInMinsk() {
  const parts = dayFormat.formatToParts(new Date());
  const part = (type: 'year' | 'month' | 'day') => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
