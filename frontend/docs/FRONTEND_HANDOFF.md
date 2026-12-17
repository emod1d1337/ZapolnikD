# Подключение Frontend к Backend V8

SQL Server 2022, базовый адрес API `/api` (Vite proxy на http://localhost:3000). Скопировать `frontend/account-api.ts` и `frontend/staff-api.ts` в `src/` frontend. Не помещать JWT_SECRET, ADMIN_SECRET или пароли в VITE_*.

## Экран входа и сессия

1. Поля login/password. Вызвать `createAccountApi().login(login,password)`. Роль брать из `session.account.role`, не из переключателя вкладок.
2. Хранить пару токенов в памяти приложения. По 401 выполнить `refresh(session.refresh_token)`, заменить оба токена. Один refresh одновременно, чтобы параллельные запросы не использовали старый refresh. Если refresh отклонён, очистить сессию и показать вход. На 403 показать отказ, не повторять с админским ключом. Logout через `logout(access_token)`; если JWT истёк, сначала refresh. Затем очистить локальную сессию. При сетевом сбое logout не подтверждён сервером.
3. После входа сотрудника: `createStaffApi(session.access_token)`; после refresh создать адаптер заново. Вызвать `me()` и `orders()`. Отображать `available_actions.next_statuses` и `can_assign_courier`. Не скрывать все кнопки из-за отсутствия ADMIN_SECRET.
4. Администратор: `staff(jwt)`, `createStaff(jwt,{login,password,display_name,role,venue_id?,courier_id?})`, `updateStaff(jwt,id,{is_active:false})` или `{password:...}`. `clients(jwt)` и `blockClient(jwt,id,false)` для блокировки клиента. Не отображать пароли после отправки. Роль и привязки неизменяемы у существующей записи.
5. Диспетчер: `couriers()` и `assignCourier(order.id,courier.id)`. Курьер видит только назначенные доставки. Заведение видит свои заказы, может менять статусы и стоп-лист. Для смены статуса использовать `setStatus`, после ответа обновить карточку и доступные действия.

## Клиентский кабинет

- Регистрация `register(login,password,display_name)`; затем обычный login. Только роль client.
- Профиль `clientMe(jwt)` / `updateClient(jwt,display_name)`.
- История `clientOrders(jwt,limit,offset)`; детали `order(jwt,id)`; отмена `cancel(jwt,id)` при допустимом статусе. При оформлении авторизованным клиентом использовать `createOrder(jwt,body)`; без JWT заказ будет гостевым и не попадёт в личный кабинет. Старые гостевые заказы доступны по прежнему токену, не привязываются автоматически.
- `demoPay(jwt,order_id)` или прежний гостевой токен заказа. Демо-оплата не списывает деньги. Отображать явное предупреждение «Демо-оплата». Не добавлять форму ввода карты.

Пример:

```ts
import { createAccountApi } from './account-api';
import { createStaffApi } from './staff-api';
const auth = createAccountApi();
let session = await auth.login(login, password);
let staff = createStaffApi(session.access_token);
const page = await staff.orders();
// при истечении access (один refresh для всех запросов):
session = await auth.refresh(session.refresh_token);
staff = createStaffApi(session.access_token);
```

Код выше иллюстрирует вызовы, не является готовым React-компонентом. Существующий frontend не изменён. В UI нужно реализовать экран входа/регистрации, хранение сессии, маршрутизацию по роли, управление аккаунтами и историю клиента. Не использовать автоматический повтор POST создания заказа после таймаута. Смотри API.md для всех полей и статусов.
