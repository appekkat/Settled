export interface User {
  id: string;
  email: string;
  name: string;
}

export interface GroupSummary {
  id: string;
  name: string;
  memberCount: number;
  createdAt: string;
}

export interface GroupMember {
  id: string;
  name: string;
  email: string;
  joinedAt: string;
}

export interface GroupDetails {
  id: string;
  name: string;
  createdAt: string;
  members: GroupMember[];
}

export interface ActiveInvite {
  id: string;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedInvite extends ActiveInvite {
  token: string;
  path: string;
}

export interface InvitePreview {
  groupName: string;
}

export interface AcceptedInvite {
  group: { id: string; name: string };
  added: boolean;
}

export type SplitMethod = 'equal' | 'exact' | 'percentage';

export interface ExpenseSplit {
  userId: string;
  sharePaise: number;
  percentBp: number | null;
}

export interface Expense {
  id: string;
  groupId: string;
  description: string;
  amountPaise: number;
  /** Calendar date in YYYY-MM-DD form. */
  expenseDate: string;
  splitMethod: SplitMethod;
  paidBy: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  splits: ExpenseSplit[];
}

export interface MemberBalance {
  userId: string;
  /** Positive means the member gets money back. Negative means the member owes money. */
  netPaise: number;
}

export type ExpenseInput = {
  description: string;
  amountPaise: number;
  expenseDate: string;
  paidBy: string;
} & (
  | { splitMethod: 'equal'; participantIds: string[] }
  | { splitMethod: 'exact'; splits: { userId: string; sharePaise: number }[] }
  | { splitMethod: 'percentage'; splits: { userId: string; percentBp: number }[] }
);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

interface ApiErrorBody {
  error?: { code?: unknown; message?: unknown; fields?: unknown };
}

function isFieldErrors(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers:
        options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'network_error',
      'Cannot reach the server. Check your connection and try again.',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const details = ((body ?? {}) as ApiErrorBody).error;
    const code = typeof details?.code === 'string' ? details.code : 'request_failed';
    const message =
      typeof details?.message === 'string'
        ? details.message
        : 'Something went wrong. Try again.';
    const fields = isFieldErrors(details?.fields) ? details.fields : undefined;
    throw new ApiError(response.status, code, message, fields);
  }

  return body as T;
}

export interface SignupData {
  name: string;
  email: string;
  password: string;
}

export interface LoginData {
  email: string;
  password: string;
}

/** Returns the signed-in user, or null when there is no valid session. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<User | null> {
  try {
    const data = await apiRequest<{ user: User }>('/api/auth/me', { signal });
    return data.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function signup(data: SignupData): Promise<User> {
  const result = await apiRequest<{ user: User }>('/api/auth/signup', {
    method: 'POST',
    body: data,
  });
  return result.user;
}

export async function login(data: LoginData): Promise<User> {
  const result = await apiRequest<{ user: User }>('/api/auth/login', {
    method: 'POST',
    body: data,
  });
  return result.user;
}

export async function logout(): Promise<void> {
  await apiRequest<void>('/api/auth/logout', { method: 'POST', body: {} });
}

export async function fetchGroups(): Promise<GroupSummary[]> {
  const data = await apiRequest<{ groups: GroupSummary[] }>('/api/groups');
  return data.groups;
}

export async function createGroup(name: string): Promise<GroupSummary> {
  const data = await apiRequest<{ group: GroupSummary }>('/api/groups', {
    method: 'POST',
    body: { name },
  });
  return data.group;
}

export async function fetchGroup(groupId: string): Promise<GroupDetails> {
  const data = await apiRequest<{ group: GroupDetails }>(
    `/api/groups/${encodeURIComponent(groupId)}`,
  );
  return data.group;
}

export async function fetchActiveInvites(groupId: string): Promise<ActiveInvite[]> {
  const data = await apiRequest<{ invites: ActiveInvite[] }>(
    `/api/groups/${encodeURIComponent(groupId)}/invites`,
  );
  return data.invites;
}

export async function createInvite(groupId: string): Promise<CreatedInvite> {
  const data = await apiRequest<{ invite: CreatedInvite }>(
    `/api/groups/${encodeURIComponent(groupId)}/invites`,
    { method: 'POST', body: {} },
  );
  return data.invite;
}

export async function revokeInvite(groupId: string, inviteId: string): Promise<void> {
  await apiRequest<void>(
    `/api/groups/${encodeURIComponent(groupId)}/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchInvitePreview(token: string): Promise<InvitePreview> {
  const data = await apiRequest<{ invite: InvitePreview }>(
    `/api/invites/${encodeURIComponent(token)}`,
  );
  return data.invite;
}

export async function acceptInvite(token: string): Promise<AcceptedInvite> {
  return apiRequest<AcceptedInvite>(`/api/invites/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: {},
  });
}

export async function fetchExpenses(groupId: string): Promise<Expense[]> {
  const data = await apiRequest<{ expenses: Expense[] }>(
    `/api/groups/${encodeURIComponent(groupId)}/expenses`,
  );
  return data.expenses;
}

export async function createExpense(groupId: string, input: ExpenseInput): Promise<Expense> {
  const data = await apiRequest<{ expense: Expense }>(
    `/api/groups/${encodeURIComponent(groupId)}/expenses`,
    { method: 'POST', body: input },
  );
  return data.expense;
}

export async function updateExpense(
  groupId: string,
  expenseId: string,
  input: ExpenseInput,
): Promise<Expense> {
  const data = await apiRequest<{ expense: Expense }>(
    `/api/groups/${encodeURIComponent(groupId)}/expenses/${encodeURIComponent(expenseId)}`,
    { method: 'PUT', body: input },
  );
  return data.expense;
}

export async function deleteExpense(groupId: string, expenseId: string): Promise<void> {
  await apiRequest<void>(
    `/api/groups/${encodeURIComponent(groupId)}/expenses/${encodeURIComponent(expenseId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchBalances(groupId: string): Promise<MemberBalance[]> {
  const data = await apiRequest<{ balances: MemberBalance[] }>(
    `/api/groups/${encodeURIComponent(groupId)}/balances`,
  );
  return data.balances;
}

export interface Transfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  /** The receiver's UPI ID, shown only to groups they share. Null when not set. */
  toUpiId: string | null;
}

export interface SettlementConfirmInput {
  fromUserId: string;
  amountPaise: number;
}

export interface LiveChangeEvent {
  groupId: string;
  entity: 'expense' | 'payment' | 'member' | 'invite' | 'upi';
  action: 'created' | 'updated' | 'deleted' | 'accepted' | 'revoked';
  expenseId?: string;
  paymentId?: string;
  actorId?: string;
  at?: string;
}

export interface Payment {
  id: string;
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  recordedBy: string;
  createdAt: string;
}

export interface PaymentInput {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

export async function fetchSettleUp(groupId: string): Promise<Transfer[]> {
  const data = await apiRequest<{ transfers: Transfer[] }>(
    `/api/groups/${encodeURIComponent(groupId)}/settle-up`,
  );
  return data.transfers;
}

export async function fetchPayments(groupId: string): Promise<Payment[]> {
  const data = await apiRequest<{ payments: Payment[] }>(
    `/api/groups/${encodeURIComponent(groupId)}/payments`,
  );
  return data.payments;
}

export async function recordPayment(groupId: string, input: PaymentInput): Promise<Payment> {
  const data = await apiRequest<{ payment: Payment }>(
    `/api/groups/${encodeURIComponent(groupId)}/payments`,
    { method: 'POST', body: input },
  );
  return data.payment;
}

/** The receiver confirms a settle-up line. The server checks the line is current. */
export async function confirmSettlement(
  groupId: string,
  input: SettlementConfirmInput,
): Promise<Payment> {
  const data = await apiRequest<{ payment: Payment }>(
    `/api/groups/${encodeURIComponent(groupId)}/settle-up/confirm`,
    { method: 'POST', body: input },
  );
  return data.payment;
}

/** The signed-in user's own UPI ID, or null when it is not set. */
export async function fetchMyUpi(signal?: AbortSignal): Promise<string | null> {
  const data = await apiRequest<{ upiId: string | null }>('/api/me/upi', { signal });
  return data.upiId;
}

/** Saves or (with null) removes the signed-in user's own UPI ID. */
export async function updateMyUpi(upiId: string | null): Promise<string | null> {
  const data = await apiRequest<{ upiId: string | null }>('/api/me/upi', {
    method: 'PUT',
    body: { upiId },
  });
  return data.upiId;
}
