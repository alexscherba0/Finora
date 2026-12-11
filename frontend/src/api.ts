export type CategoryType = 'INCOME' | 'EXPENSE';
export type TransactionType = CategoryType | 'TRANSFER';
export type TransactionSort = 'dateDesc' | 'dateAsc' | 'amountDesc' | 'amountAsc';

export const currencies = ['BYN', 'USD', 'EUR', 'PLN', 'RUB'] as const;
export type Currency = typeof currencies[number];

export interface AccountDraft {
  name: string;
  currency: Currency;
  initialBalance: string;
}

export interface Account extends AccountDraft {
  id: string;
  balance: string;
  archived: boolean;
  excludedFromAvailable: boolean;
}

export type SavingsPriority = 'LOW' | 'MEDIUM' | 'HIGH';
export type SavingsStatus = 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
export type SavingsOperationType = 'DEPOSIT' | 'WITHDRAWAL';

export interface SavingsReserve {
  accountId: string;
  accountName: string;
  amount: string;
}

export interface SavingsGoalDraft {
  name: string;
  targetAmount: string;
  currency: Currency;
  targetDate: string;
  priority: SavingsPriority;
}

export interface SavingsGoal extends SavingsGoalDraft {
  id: string;
  status: SavingsStatus;
  balance: string;
  progressPercent: string;
  monthlyContribution: string;
  forecastDate: string | null;
  reserves: SavingsReserve[];
}

export interface SavingsOperationDraft {
  accountId: string;
  type: SavingsOperationType;
  amount: string;
  date: string;
}

export interface SavingsOperation extends SavingsOperationDraft {
  id: string;
  goalId: string;
}

export interface CategoryDraft {
  name: string;
  type: CategoryType;
  parentId: string | null;
}

export interface Category extends CategoryDraft {
  id: string;
  custom: boolean;
  archived: boolean;
}

export interface TransactionDraft {
  accountId: string;
  categoryId: string;
  type: CategoryType;
  amount: string;
  date: string;
  note: string;
}

export interface TransferDraft extends Omit<TransactionDraft, 'type' | 'categoryId'> {
  targetAccountId: string;
  targetAmount: string;
  fee: string | null;
}

export interface Transaction extends Omit<TransactionDraft, 'note' | 'type' | 'categoryId'> {
  id: string;
  type: TransactionType;
  categoryId: string | null;
  categoryName: string | null;
  note: string | null;
  targetAccountId: string | null;
  targetAmount: string | null;
  exchangeRate: string | null;
  fee: string | null;
  transferId: string | null;
  recurringOccurrenceId?: string | null;
}

export interface TransactionFilters {
  accountId?: string;
  query?: string;
  type?: TransactionType;
  categoryId?: string;
  from?: string;
  to?: string;
  sort?: TransactionSort;
  page?: number;
  size?: number;
}

export interface TransactionPage {
  items: Transaction[];
  total: number;
  page: number;
  size: number;
}

export interface CatalogCurrency {
  code: Currency;
  name: string;
}

export interface Capital {
  baseCurrency: Currency;
  total: string | null;
  knownTotal?: string;
  missingCurrencies: Currency[];
  availableTotal?: string | null;
  availableKnownTotal?: string;
  availableMissingCurrencies?: Currency[];
  date: string;
}

export interface ConvertedAmount {
  total: string | null;
  knownTotal: string;
  missingCurrencies: Currency[];
}

export interface Analytics {
  baseCurrency: Currency;
  from: string;
  to: string;
  income: ConvertedAmount;
  expense: ConvertedAmount;
  expensesByCategory: { categoryId: string; categoryName: string; amount: ConvertedAmount }[];
  monthly: { month: string; income: ConvertedAmount; expense: ConvertedAmount }[];
  accounts: { accountId: string; accountName: string; currency: Currency; balance: string; archived: boolean; baseValue: ConvertedAmount }[];
  currencies: { currency: Currency; balance: string; baseValue: ConvertedAmount }[];
}

export interface RateDraft {
  currency: Exclude<Currency, 'BYN'>;
  date: string;
  rate: string;
}

export interface Rate extends RateDraft {
  source: 'MANUAL' | 'NBRB';
}

export type BudgetKind = 'MONTHLY' | 'CUSTOM';
export type BudgetStatus = 'OK' | 'WARNING' | 'EXCEEDED' | 'UNAVAILABLE';

export interface BudgetDraft {
  name: string;
  kind: BudgetKind;
  currency: Currency;
  from: string;
  to: string;
  amount: string;
  limits: { categoryId: string; amount: string }[];
}

export interface BudgetUsage {
  spent: string | null;
  remaining: string | null;
  status: BudgetStatus;
  missingCurrencies: Currency[];
}

export interface Budget extends Omit<BudgetDraft, 'limits'>, BudgetUsage {
  id: string;
  dailyRemaining: string | null;
  limits: (BudgetDraft['limits'][number] & BudgetUsage & { categoryName: string })[];
}

export type PaymentKind = 'SUBSCRIPTION' | 'BILL';
export type PaymentFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export interface PaymentDraft {
  name: string;
  kind: PaymentKind;
  accountId: string;
  categoryId: string;
  amount: string;
  frequency: PaymentFrequency;
  startDate: string;
}

export interface RecurringPayment extends PaymentDraft {
  id: string;
  currency: Currency;
  archived: boolean;
  monthlyCost: string;
  annualCost: string;
}

export interface PaymentOccurrence {
  id: string;
  recurringPaymentId: string;
  name: string;
  kind: PaymentKind;
  accountId: string;
  categoryId: string;
  amount: string;
  currency: Currency;
  dueDate: string;
  status: 'PLANNED' | 'PAID' | 'CANCELED';
  paidDate: string | null;
  transactionId: string | null;
}

interface Session {
  accessToken: string;
  refreshToken: string;
  username: string;
}

const apiRoot = `${(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')}/api/v1`;
const refreshKey = 'finora.refreshToken';

class ApiError extends Error {
  constructor(readonly status: number, readonly detail: string) {
    super(detail);
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

function query(path: string, params: object) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  return search.size ? `${path}?${search}` : path;
}

async function request<T>(path: string, method: HttpMethod, body?: object, accessToken?: string, idempotencyKey?: string): Promise<T> {
  const headers = new Headers({ Accept: 'application/json, application/problem+json' });
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (body) headers.set('Content-Type', 'application/json');
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);

  let result: Response;
  try {
    result = await fetch(apiRoot + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Не удалось подключиться к Finora. Проверьте соединение и попробуйте ещё раз.');
  }

  if (!result.ok) {
    const problem = await result.json().catch(() => ({}));
    throw new ApiError(result.status, typeof problem?.detail === 'string' ? problem.detail : '');
  }
  return result.status === 204 ? undefined as T : result.json();
}

function unauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

export function errorMessage(error: unknown, fallback: string, invalidCredentials?: string) {
  if (error instanceof ApiError && unauthorized(error) && invalidCredentials) return invalidCredentials;
  if (error instanceof ApiError && error.status < 500 && error.detail) return error.detail;
  return fallback;
}

export function hasStoredSession() {
  return Boolean(sessionStorage.getItem(refreshKey));
}

export class FinoraApi {
  private session: Session | null = null;
  private refreshPromise: Promise<Session | null> | null = null;
  private generation = 0;

  constructor(private readonly onExpired: () => void) {}

  async login(username: string, password: string) {
    this.clear();
    const generation = this.generation;
    const session = await request<Session>('/auth/login', 'POST', { username, password });
    this.requireGeneration(generation);
    this.setSession(session);
    return session;
  }

  restore() {
    return this.refresh();
  }

  async logout() {
    const generation = this.generation;
    await this.authorized<void>('/auth/logout', 'POST');
    this.requireGeneration(generation);
    this.clear();
  }

  async changePassword(currentPassword: string, newPassword: string) {
    const generation = this.generation;
    await this.authorized<void>('/auth/password', 'POST', { currentPassword, newPassword });
    this.requireGeneration(generation);
    this.clear();
  }

  clear() {
    this.generation++;
    this.session = null;
    this.refreshPromise = null;
    sessionStorage.removeItem(refreshKey);
  }

  accounts() {
    return this.authorized<Account[]>('/accounts');
  }

  createAccount(account: AccountDraft) {
    return this.authorized<Account>('/accounts', 'POST', account);
  }

  updateAccount(id: string, account: Omit<AccountDraft, 'currency'>) {
    return this.authorized<Account>(`/accounts/${id}`, 'PUT', account);
  }

  archiveAccount(id: string) {
    return this.authorized<void>(`/accounts/${id}/archive`, 'POST');
  }

  setAccountAvailability(id: string, excludedFromAvailable: boolean) {
    return this.authorized<Account>(`/accounts/${id}/availability`, 'PUT', { excludedFromAvailable });
  }

  categories() {
    return this.authorized<Category[]>('/categories');
  }

  createCategory(category: CategoryDraft) {
    return this.authorized<Category>('/categories', 'POST', category);
  }

  updateCategory(id: string, category: CategoryDraft) {
    return this.authorized<Category>(`/categories/${id}`, 'PUT', category);
  }

  archiveCategory(id: string) {
    return this.authorized<void>(`/categories/${id}/archive`, 'POST');
  }

  transactionsPage(filters: TransactionFilters) {
    return this.authorized<TransactionPage>(query('/transactions/page', filters));
  }

  createTransaction(transaction: TransactionDraft, key?: string) {
    return this.createEntry<Transaction>('/transactions', transaction, key);
  }

  updateTransaction(id: string, transaction: TransactionDraft) {
    return this.authorized<Transaction>(`/transactions/${id}`, 'PUT', transaction);
  }

  deleteTransaction(id: string) {
    return this.authorized<void>(`/transactions/${id}`, 'DELETE');
  }

  createTransfer(transfer: TransferDraft, key?: string) {
    return this.createEntry<Transaction>('/transfers', transfer, key);
  }

  updateTransfer(id: string, transfer: TransferDraft) {
    return this.authorized<Transaction>(`/transfers/${id}`, 'PUT', transfer);
  }

  deleteTransfer(id: string) {
    return this.authorized<void>(`/transfers/${id}`, 'DELETE');
  }

  currencyCatalog() {
    return this.authorized<CatalogCurrency[]>('/currencies');
  }

  currencySettings() {
    return this.authorized<{ baseCurrency: Currency }>('/currency-settings');
  }

  updateBaseCurrency(baseCurrency: Currency) {
    return this.authorized<{ baseCurrency: Currency }>('/currency-settings', 'PUT', { baseCurrency });
  }

  capital() {
    return this.authorized<Capital>('/capital');
  }

  analytics(from: string, to: string) {
    return this.authorized<Analytics>(query('/analytics', { from, to }));
  }

  budgets(month: string) {
    return this.authorized<Budget[]>(query('/budgets', { month }));
  }

  saveBudget(budget: BudgetDraft, id?: string) {
    return this.authorized<Budget>(id ? `/budgets/${id}` : '/budgets', id ? 'PUT' : 'POST', budget);
  }

  deleteBudget(id: string) {
    return this.authorized<void>(`/budgets/${id}`, 'DELETE');
  }

  recurringPayments() {
    return this.authorized<RecurringPayment[]>('/recurring-payments');
  }

  saveRecurringPayment(payment: PaymentDraft, id?: string) {
    return this.authorized<RecurringPayment>(id ? `/recurring-payments/${id}` : '/recurring-payments', id ? 'PUT' : 'POST', payment);
  }

  archiveRecurringPayment(id: string) {
    return this.authorized<void>(`/recurring-payments/${id}/archive`, 'POST');
  }

  paymentCalendar(from: string, to: string) {
    return this.authorized<PaymentOccurrence[]>(query('/recurring-payments/calendar', { from, to }));
  }

  confirmPayment(id: string, paidDate: string) {
    return this.authorized<PaymentOccurrence>(`/recurring-payments/calendar/${id}/confirm`, 'POST', { paidDate });
  }

  savingsGoals() {
    return this.authorized<SavingsGoal[]>('/savings/goals');
  }

  createSavingsGoal(goal: SavingsGoalDraft) {
    return this.authorized<SavingsGoal>('/savings/goals', 'POST', goal);
  }

  savingsOperation(goalId: string, operation: SavingsOperationDraft, key?: string) {
    return this.createEntry<SavingsOperation>(`/savings/goals/${goalId}/operations`, operation, key);
  }

  savingsHistory(goalId: string) {
    return this.authorized<SavingsOperation[]>(`/savings/goals/${goalId}/operations`);
  }

  pauseSavingsGoal(goalId: string) {
    return this.authorized<SavingsGoal>(`/savings/goals/${goalId}/pause`, 'POST', {});
  }

  resumeSavingsGoal(goalId: string) {
    return this.authorized<SavingsGoal>(`/savings/goals/${goalId}/resume`, 'POST', {});
  }

  archiveSavingsGoal(goalId: string) {
    return this.authorized<SavingsGoal>(`/savings/goals/${goalId}/archive`, 'POST', {});
  }

  rates(filters: { currency: RateDraft['currency']; from: string; to: string }) {
    return this.authorized<Rate[]>(query('/rates', filters));
  }

  saveRate(rate: RateDraft) {
    return this.authorized<Rate>('/rates/manual', 'PUT', rate);
  }

  syncRates(date: string) {
    return this.authorized<Rate[]>('/rates/sync', 'POST', { date });
  }

  private setSession(session: Session) {
    this.session = session;
    sessionStorage.setItem(refreshKey, session.refreshToken);
  }

  private requireGeneration(generation: number) {
    if (this.generation !== generation) throw new ApiError(409, 'Запрос относится к завершённому сеансу.');
  }

  private refresh() {
    if (this.refreshPromise) return this.refreshPromise;
    const refreshToken = sessionStorage.getItem(refreshKey);
    if (!refreshToken) return Promise.resolve(null);

    const generation = this.generation;
    const refreshPromise = request<Session>('/auth/refresh', 'POST', { refreshToken })
      .then(session => {
        this.requireGeneration(generation);
        this.setSession(session);
        return session;
      })
      .catch(error => {
        this.requireGeneration(generation);
        if (!unauthorized(error)) throw error;
        this.clear();
        this.onExpired();
        return null;
      })
      .finally(() => { if (this.refreshPromise === refreshPromise) this.refreshPromise = null; });
    this.refreshPromise = refreshPromise;
    return refreshPromise;
  }

  private async createEntry<T>(path: string, body: object, key?: string): Promise<T> {
    if (key || !this.session) return this.authorized<T>(path, 'POST', body, key);

    const generation = this.generation;
    const username = this.session.username;
    const fingerprint = new TextEncoder().encode(JSON.stringify([path, body]));
    const hash = await crypto.subtle.digest('SHA-256', fingerprint);
    this.requireGeneration(generation);

    const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    const storageKey = `finora.pendingEntry.${encodeURIComponent(username)}.${digest}`;
    const pendingKey = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
    sessionStorage.setItem(storageKey, pendingKey);
    const entry = await this.authorized<T>(path, 'POST', body, pendingKey);
    if (sessionStorage.getItem(storageKey) === pendingKey) sessionStorage.removeItem(storageKey);
    return entry;
  }

  private async authorized<T>(path: string, method: HttpMethod = 'GET', body?: object, idempotencyKey?: string) {
    const generation = this.generation;
    const access = this.session?.accessToken;
    if (!access) throw new ApiError(401, 'Сеанс завершён. Войдите ещё раз.');
    let result: T;
    try {
      result = await request<T>(path, method, body, access, idempotencyKey);
    } catch (error) {
      this.requireGeneration(generation);
      if (!unauthorized(error)) throw error;
      const session = this.session?.accessToken !== access ? this.session : await this.refresh();
      if (!session) throw error;
      this.requireGeneration(generation);
      try {
        result = await request<T>(path, method, body, session.accessToken, idempotencyKey);
      } catch (retryError) {
        this.requireGeneration(generation);
        if (unauthorized(retryError) && this.session === session) {
          this.clear();
          this.onExpired();
        }
        throw retryError;
      }
    }
    this.requireGeneration(generation);
    return result;
  }
}
