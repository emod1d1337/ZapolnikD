// Copy to frontend src/staff-api.ts. Use the Vite /api proxy or supply the backend URL + /api.
// Staff credentials stay in memory; never use VITE_* or commit tokens.
export type Role = 'venue' | 'courier' | 'dispatcher' | 'admin';
export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'ready' | 'delivering' | 'delivered' | 'cancelled';
export type StaffProfile = { display_name?: string } & (
  { role: 'venue'; venue_id: string } | { role: 'courier'; courier_id: string } |
  { role: 'dispatcher' | 'admin' }
);
export interface StaffOrder {
  id: string; order_number: string; venue_id: string; courier_id: string | null;
  status: OrderStatus; delivery_type: 'delivery' | 'pickup';
  payment_method: 'cash' | 'online'; payment_status: string;
  delivery_latitude?: number|null; delivery_longitude?: number|null;
  customer_name: string; customer_phone: string; customer_address: string;
  total_amount: string | number; created_at: string;
  available_actions: { next_statuses: OrderStatus[]; can_assign_courier: boolean };
}
export interface OrderDetail extends StaffOrder {
  venue_name: string | null;
  items: Array<{ id: string; menu_item_id: string; name: string; price: string | number; quantity: number; total: string | number }>;
}
export interface Courier { id: string; display_name?: string }
export interface HistoryEntry { id: string | number; from_status: OrderStatus | null; to_status: OrderStatus; actor: string; created_at: string }
export interface OrderPage { success: true; count: number; limit: number; offset: number; data: StaffOrder[] }
export class StaffApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.name = 'StaffApiError'; this.status = status; }
}
export function createStaffApi(token: string, apiBase = '/api', fetcher: typeof fetch = fetch) {
  const secret = token.trim();
  if (!secret || /\s/.test(secret)) throw new StaffApiError(401, 'Введите токен сотрудника');
  const base = apiBase.replace(/\/$/, '');
  const orderPath = (id: string) => '/orders/' + encodeURIComponent(id);
  async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if(method!=='GET'&&typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Нет интернета. Операция недоступна.');
    const response = await fetcher(base + path, {
      method, cache: 'no-store', headers: { Authorization: 'Bearer ' + secret, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) throw new StaffApiError(response.status, json?.error || 'Ошибка API');
    if (!json || json.success !== true) throw new StaffApiError(502, 'Некорректный ответ API');
    return json as T;
  }
  async function data<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    return (await request<{ success: true; data: T }>(path, method, body)).data;
  }
  return {
    me: () => data<StaffProfile>('/staff/me'),
    orders: (filters: { status?: OrderStatus; venue_id?: string; limit?: number; offset?: number } = {}) => {
      const q = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) if (value !== undefined) q.set(key, String(value));
      return request<OrderPage>('/orders' + (q.size ? '?' + q.toString() : ''));
    },
    order: (id: string) => data<OrderDetail>(orderPath(id)),
    history: (id: string) => data<HistoryEntry[]>(orderPath(id) + '/history'),
    setStatus: (id: string, status: OrderStatus) => data<StaffOrder>(orderPath(id) + '/status', 'PATCH', { status }),
    couriers: () => data<Courier[]>('/staff/couriers'),
    assignCourier: (id: string, courier_id: string) => data<StaffOrder>(orderPath(id) + '/courier', 'PATCH', { courier_id }),
    setStopList: (venueId: string, itemId: string, is_active: boolean) => data<{ venue_id: string; item_id: string; is_active: boolean }>('/venues/' + encodeURIComponent(venueId) + '/stop-list/' + encodeURIComponent(itemId), 'PUT', { is_active })
  };
}
