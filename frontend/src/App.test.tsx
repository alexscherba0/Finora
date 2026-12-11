// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { todayInMinsk } from './form';
import { monthRange } from './planning';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function mountSignedIn(dates = {
  transaction: '2026-12-10' as string | null,
  month: '2026-12-01' as string | null,
  goal: '2027-12-11' as string | null,
  forecast: '2027-11-11' as string | null,
}) {
  sessionStorage.setItem('finora.refreshToken', 'previous-refresh');
  const currentMonth = todayInMinsk().slice(0, 7);
  const existingBudget = {
    id: 'budget-1', name: 'Продуктовый бюджет', kind: 'MONTHLY', currency: 'BYN', ...monthRange(currentMonth),
    amount: '100.00', spent: '82.00', remaining: '18.00', dailyRemaining: '3.00', status: 'WARNING',
    missingCurrencies: [], limits: [],
  };
  const payment = {
    id: 'occurrence-1', recurringPaymentId: 'monthly-1', name: 'Интернет', kind: 'BILL', accountId: 'one', categoryId: 'food',
    dueDate: todayInMinsk(), amount: '20.00', currency: 'BYN', status: 'PLANNED', paidDate: null as string | null, transactionId: null as string | null,
  };
  const fetchMock = vi.fn(async (url: string, options: RequestInit = {}) => {
    if (url.endsWith('/auth/refresh')) {
      return Response.json({ accessToken: 'new-access', refreshToken: 'new-refresh', username: 'sasha' });
    }
    if (url.endsWith('/accounts')) {
      return Response.json([{ id: 'one', name: 'Личный счёт', currency: 'BYN', initialBalance: '100.00', balance: '125.20', archived: false }]);
    }
    if (url.endsWith('/categories')) return Response.json([
      { id: 'food', name: 'Продукты', type: 'EXPENSE', parentId: null, custom: false, archived: false },
      { id: 'salary', name: 'Зарплата', type: 'INCOME', parentId: null, custom: false, archived: false },
    ]);
    if (url.includes('/budgets?month=')) {
      const month = new URL(url, 'http://localhost').searchParams.get('month');
      return Response.json(month === currentMonth ? [existingBudget] : []);
    }
    if (url.endsWith('/budgets') && options.method === 'POST') {
      return Response.json({ ...existingBudget, ...JSON.parse(String(options.body)), id: 'budget-2' }, { status: 201 });
    }
    if (url.endsWith('/recurring-payments/calendar/occurrence-1/confirm')) {
      payment.status = 'PAID';
      payment.paidDate = JSON.parse(String(options.body)).paidDate;
      payment.transactionId = 'posted-expense';
      return Response.json(payment);
    }
    if (url.includes('/recurring-payments/calendar?')) return Response.json([payment]);
    if (url.endsWith('/recurring-payments')) return Response.json([{
      id: 'template-1', name: 'Подписка на музыку', kind: 'SUBSCRIPTION', accountId: 'one', categoryId: 'food',
      amount: '5.00', frequency: 'MONTHLY', startDate: todayInMinsk(), currency: 'BYN', archived: false, monthlyCost: '5.00', annualCost: '60.00',
    }]);
    if (url.endsWith('/savings/goals')) {
      return Response.json([{
        id: 'goal-1', name: 'Отпуск', targetAmount: '100.00', currency: 'BYN', targetDate: dates.goal,
        priority: 'HIGH', status: 'ACTIVE', balance: '25.00', progressPercent: '25.00',
        monthlyContribution: '6.82', forecastDate: dates.forecast, reserves: [],
      }]);
    }
    if (url.includes('/savings/goals/goal-1/operations')) {
      return options.method === 'POST'
        ? Response.json({ id: 'operation-1', goalId: 'goal-1', accountId: 'one', type: 'DEPOSIT', amount: '10.00', date: '2026-12-11' }, { status: 201 })
        : Response.json([]);
    }
    if (url.endsWith('/transactions') && options.method === 'POST') {
      return Response.json({ id: 'saved', accountId: 'one', categoryId: 'food', type: 'EXPENSE', amount: '5.00', date: '2026-12-11' }, { status: 201 });
    }
    if (url.includes('/transactions/page')) return Response.json({
      items: [{ id: 'recent', accountId: 'one', categoryId: 'food', categoryName: 'Продукты', type: 'EXPENSE', amount: '7.50', date: dates.transaction, note: 'Покупки', targetAccountId: null, targetAmount: null, exchangeRate: null, fee: null, transferId: null }],
      total: 25, page: new URL(url, 'http://localhost').searchParams.get('page') === '1' ? 1 : 0, size: 20,
    });
    if (url.endsWith('/capital')) return Response.json({ baseCurrency: 'BYN', total: null, knownTotal: '125.20', missingCurrencies: ['USD'], date: '2026-12-11' });
    if (url.includes('/analytics')) return Response.json({
      baseCurrency: 'BYN', from: '2026-07-01', to: '2026-12-11',
      income: { total: '50.00', knownTotal: '50.00', missingCurrencies: [] },
      expense: { total: '12.00', knownTotal: '12.00', missingCurrencies: [] },
      expensesByCategory: [{ categoryId: 'food', categoryName: 'Покупки', amount: { total: '10.00', knownTotal: '10.00', missingCurrencies: [] } }],
      monthly: [{ month: dates.month, income: { total: '50.00', knownTotal: '50.00', missingCurrencies: [] }, expense: { total: '12.00', knownTotal: '12.00', missingCurrencies: [] } }],
      accounts: [{ accountId: 'one', accountName: 'Личный счёт', currency: 'BYN', balance: '125.20', baseValue: { total: '125.20', knownTotal: '125.20', missingCurrencies: [] } }],
      currencies: [{ currency: 'BYN', balance: '125.20', baseValue: { total: '125.20', knownTotal: '125.20', missingCurrencies: [] } }],
    });
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(<StrictMode><App /></StrictMode>));
  return fetchMock;
}

function navigate(hash: string) {
  act(() => {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function button(text: string) {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === text)!;
}

it('requires sign-in before showing financial data', () => {
  act(() => root.render(<App />));
  expect(container.querySelector('h1')?.textContent).toBe('Вход в аккаунт');
  expect(container.querySelector('nav')).toBeNull();
});

it('keeps protected screens visible when the API returns invalid or missing dates', async () => {
  await mountSignedIn({ transaction: 'invalid-date', month: '2026-13-01', goal: null, forecast: '+85360-03-11' });
  expect(container.querySelector('h1')?.textContent).toBe('Главная');
  expect(container.textContent).toContain('Продукты');
  expect(container.textContent).toContain('Сравнение по месяцам');
  expect(container.textContent).toContain('Дата недоступна');

  await act(async () => navigate('#goals'));
  expect(container.querySelector('h1')?.textContent).toBe('Копилки');
  expect(container.textContent).toContain('Отпуск');
  expect(container.textContent).toContain('Прогноз: Дата недоступна');
});

it('restores the session once and navigates between protected sections', async () => {
  const fetchMock = await mountSignedIn();
  expect(container.querySelector('h1')?.textContent).toBe('Главная');
  expect(container.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#home');
  expect(container.textContent).toContain('125,20');
  expect(container.textContent).toContain('Не хватает курсов для USD.');
  expect(container.textContent).toContain('Прогресс накоплений');
  expect(container.textContent).toContain('Отпуск');
  expect(container.textContent).toContain('Сравнение по месяцам');
  expect(container.textContent).toContain('Быстро добавить операцию');
  expect(container.textContent).toContain('Продукты');
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1);
  expect(sessionStorage.getItem('finora.refreshToken')).toBe('new-refresh');

  navigate('#transactions');

  expect(container.querySelector('h1')?.textContent).toBe('Операции');
  expect(container.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#transactions');
});

it('uses quick add to submit a transaction from the dashboard', async () => {
  const fetchMock = await mountSignedIn();
  const quickAdd = container.querySelector<HTMLAnchorElement>('.list-actions a[href="#add"]')!;
  expect(quickAdd.textContent).toContain('Быстро добавить операцию');
  navigate(quickAdd.hash);
  expect(container.querySelector('h1')?.textContent).toBe('Новая операция');

  const category = container.querySelector<HTMLSelectElement>('select[name="categoryId"]')!;
  const amount = container.querySelector<HTMLInputElement>('input[name="amount"]')!;
  category.value = 'food';
  amount.value = '5,00';
  await act(async () => {
    amount.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  const save = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/transactions') && options?.method === 'POST');
  expect(save).toBeDefined();
  expect(JSON.parse(String(save?.[1]?.body))).toMatchObject({ accountId: 'one', categoryId: 'food', amount: '5.00' });
  expect(container.querySelector('h1')?.textContent).toBe('Операции');
});

it('opens period analytics and lets the user apply a custom date range', async () => {
  const fetchMock = await mountSignedIn();
  await act(async () => {
    navigate('#analytics');
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(container.querySelector('h1')?.textContent).toBe('Аналитика');
  expect(container.textContent).toContain('Доходы и расходы за период');
  expect(container.textContent).toContain('Покупки');

  const from = container.querySelector<HTMLInputElement>('input[type="date"]')!;
  const to = container.querySelectorAll<HTMLInputElement>('input[type="date"]')[1];
  const setDate = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  await act(async () => {
    setDate(from, '2026-12-01');
    setDate(to, '2026-12-10');
    await Promise.resolve();
    from.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  const analyticsUrl = new URL(fetchMock.mock.calls.filter(([url]) => url.includes('/analytics')).at(-1)![0], 'http://localhost');
  expect(analyticsUrl.searchParams.get('from')).toBe('2026-12-01');
  expect(analyticsUrl.searchParams.get('to')).toBe('2026-12-10');
});

it('falls back to the dashboard for an unknown section', async () => {
  await mountSignedIn();
  navigate('#unknown');

  expect(container.querySelector('h1')?.textContent).toBe('Главная');
});

it('requests the filtered ledger page and keeps the filter when changing page', async () => {
  const fetchMock = await mountSignedIn();
  navigate('#transactions');
  const search = container.querySelector<HTMLInputElement>('input[name="query"]')!;
  search.value = 'Кофе & торт';
  await act(async () => search.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const latestUrl = () => new URL(fetchMock.mock.calls.filter(([url]) => url.includes('/transactions/page')).at(-1)![0], 'http://localhost');
  expect(latestUrl().searchParams.get('query')).toBe('Кофе & торт');

  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Следующая страница"]')!.click());
  expect(latestUrl().searchParams.get('page')).toBe('1');
  expect(latestUrl().searchParams.get('query')).toBe('Кофе & торт');
});

it('shows a savings goal and submits an idempotent deposit from its account', async () => {
  const fetchMock = await mountSignedIn();
  await act(async () => {
    navigate('#goals');
    await Promise.resolve();
  });
  expect(container.textContent).toContain('Отпуск');
  expect(container.textContent).toContain('Рекомендуемый взнос в месяц');

  const depositButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Пополнить')!;
  await act(async () => depositButton.click());
  const amount = container.querySelector<HTMLInputElement>('input[name="amount"]')!;
  amount.value = '10,00';
  const form = amount.form!;
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

  const operationCall = fetchMock.mock.calls.find(([url, options]) =>
    url.includes('/savings/goals/goal-1/operations') && options?.method === 'POST');
  expect(operationCall).toBeDefined();
  const [, options] = operationCall!;
  expect(new Headers(options!.headers).get('Idempotency-Key')).toMatch(/^[\da-f-]{36}$/);
  expect(JSON.parse(String(options!.body))).toMatchObject({ accountId: 'one', type: 'DEPOSIT', amount: '10.00' });
});

it('shows the budget warning and saves a category limit for a future month', async () => {
  const fetchMock = await mountSignedIn();
  expect(container.textContent).toContain('Остаток бюджета');
  expect(container.textContent).toContain('Интернет');
  await act(async () => navigate('#budget'));
  expect(container.textContent).toContain('Использовано 80% или больше');
  expect(container.textContent).toContain('Доступно в день');

  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Следующий месяц"]')!.click());
  const month = container.querySelector<HTMLInputElement>('input[type="month"]')!.value;
  for (const name of ['Новый бюджет', 'Добавить лимит']) {
    await act(async () => button(name).click());
  }
  const category = container.querySelector<HTMLSelectElement>('.budget-limit-fields select')!;
  const amount = container.querySelector<HTMLInputElement>('input[name="amount"]')!;
  const limit = container.querySelector<HTMLInputElement>('input[name^="limit-"]')!;
  amount.value = '400,00';
  limit.value = '100,50';
  await act(async () => {
    category.value = 'food';
    category.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => amount.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

  const call = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/budgets') && options?.method === 'POST');
  expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ ...monthRange(month), amount: '400.00',
    kind: 'MONTHLY', limits: [{ categoryId: 'food', amount: '100.50' }] });
});

it('lists regular payments, confirms an occurrence and shows it as paid', async () => {
  const fetchMock = await mountSignedIn();
  await act(async () => navigate('#calendar'));
  expect(container.textContent).toContain('Стоимость активных подписок');
  expect(container.textContent).toContain('60,00');
  await act(async () => button('Отметить оплату').click());
  const paidDate = container.querySelector<HTMLInputElement>('input[name="paidDate"]')!;
  await act(async () => paidDate.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

  const call = fetchMock.mock.calls.find(([url]) => url.endsWith('/recurring-payments/calendar/occurrence-1/confirm'));
  expect(call?.[1]?.method).toBe('POST');
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({ paidDate: todayInMinsk() });
  expect(container.textContent).toContain('Оплачен');
  expect(button('Отметить оплату')).toBeUndefined();
});
