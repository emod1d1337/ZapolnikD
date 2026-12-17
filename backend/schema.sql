-- Microsoft SQL Server 2019/2022 (including Express). Run in SSMS as a database administrator.
IF DB_ID(N'zhyldam_db') IS NULL
    EXEC(N'CREATE DATABASE [zhyldam_db]');
GO
USE [zhyldam_db];
GO
-- Schema batch: the Node migration runs this batch in DB_NAME.
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @lock_result int;
    EXEC @lock_result = sys.sp_getapplock @Resource=N'zhyldam_schema_v1', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=30000;
    IF @lock_result < 0 THROW 50001, N'Не удалось получить блокировку миграции.', 1;

    IF OBJECT_ID(N'dbo.venues', N'U') IS NULL
    CREATE TABLE dbo.venues (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_venues PRIMARY KEY,
        name nvarchar(255) NOT NULL,
        description nvarchar(max) NULL,
        address nvarchar(500) NULL,
        city nvarchar(100) NOT NULL DEFAULT N'Астана',
        phone nvarchar(50) NULL,
        rating decimal(2,1) NOT NULL DEFAULT 0,
        delivery_time_min int NOT NULL DEFAULT 20,
        delivery_time_max int NOT NULL DEFAULT 45,
        min_order_amount decimal(10,2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
        delivery_fee decimal(10,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
        is_open bit NOT NULL DEFAULT 1,
        is_active bit NOT NULL DEFAULT 1,
        category nvarchar(100) NULL,
        working_hours nvarchar(100) NOT NULL DEFAULT N'10:00-22:00',
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );

    IF OBJECT_ID(N'dbo.menu_categories', N'U') IS NULL
    CREATE TABLE dbo.menu_categories (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_menu_categories PRIMARY KEY,
        venue_id uniqueidentifier NOT NULL REFERENCES dbo.venues(id),
        name nvarchar(255) NOT NULL,
        sort_order int NOT NULL DEFAULT 0,
        is_active bit NOT NULL DEFAULT 1
    );

    IF OBJECT_ID(N'dbo.menu_items', N'U') IS NULL
    CREATE TABLE dbo.menu_items (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_menu_items PRIMARY KEY,
        venue_id uniqueidentifier NOT NULL REFERENCES dbo.venues(id),
        category_id uniqueidentifier NULL REFERENCES dbo.menu_categories(id),
        name nvarchar(255) NOT NULL,
        description nvarchar(max) NULL,
        price decimal(10,2) NOT NULL CHECK (price >= 0),
        is_popular bit NOT NULL DEFAULT 0,
        is_active bit NOT NULL DEFAULT 1,
        sort_order int NOT NULL DEFAULT 0
    );

    IF OBJECT_ID(N'dbo.stop_list', N'U') IS NULL
    CREATE TABLE dbo.stop_list (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_stop_list PRIMARY KEY,
        venue_id uniqueidentifier NOT NULL REFERENCES dbo.venues(id),
        item_id uniqueidentifier NOT NULL REFERENCES dbo.menu_items(id),
        is_active bit NOT NULL DEFAULT 1,
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_stop_list_venue_item UNIQUE (venue_id,item_id)
    );

    IF OBJECT_ID(N'dbo.orders', N'U') IS NULL
    CREATE TABLE dbo.orders (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_orders PRIMARY KEY,
        order_no bigint IDENTITY(1,1) NOT NULL,
        order_number AS (CONVERT(varchar(50), 'ZH-' + CONVERT(varchar(20), order_no))) PERSISTED,
        venue_id uniqueidentifier NOT NULL REFERENCES dbo.venues(id),
        customer_name nvarchar(255) NOT NULL,
        customer_phone nvarchar(50) NOT NULL,
        customer_address nvarchar(500) NULL,
        delivery_type varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT 'delivery',
        payment_method varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL,
        payment_status varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT 'pending',
        status varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT 'new',
        subtotal decimal(10,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
        delivery_fee decimal(10,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
        total_amount decimal(10,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
        comment nvarchar(2000) NULL,
        access_token_hash varchar(64) NULL,
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_orders_order_no UNIQUE (order_no),
        CONSTRAINT CK_orders_status CHECK (status IN ('new','confirmed','preparing','ready','delivering','delivered','cancelled')),
        CONSTRAINT CK_orders_payment_status CHECK (payment_status IN ('pending','awaiting','paid','failed','refunded')),
        CONSTRAINT CK_orders_payment_method CHECK (payment_method IN ('cash','online')),
        CONSTRAINT CK_orders_delivery_type CHECK (delivery_type IN ('delivery','pickup'))
    );

    IF OBJECT_ID(N'dbo.order_items', N'U') IS NULL
    CREATE TABLE dbo.order_items (
        id uniqueidentifier NOT NULL DEFAULT NEWID() CONSTRAINT PK_order_items PRIMARY KEY,
        order_id uniqueidentifier NOT NULL REFERENCES dbo.orders(id) ON DELETE CASCADE,
        menu_item_id uniqueidentifier NOT NULL REFERENCES dbo.menu_items(id),
        name nvarchar(255) NOT NULL,
        price decimal(10,2) NOT NULL CHECK (price >= 0),
        quantity int NOT NULL CHECK (quantity > 0),
        total decimal(10,2) NOT NULL CHECK (total >= 0)
    );

    IF OBJECT_ID(N'dbo.order_status_history', N'U') IS NULL
    CREATE TABLE dbo.order_status_history (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_order_status_history PRIMARY KEY,
        order_id uniqueidentifier NOT NULL REFERENCES dbo.orders(id) ON DELETE CASCADE,
        from_status varchar(20) COLLATE Latin1_General_100_BIN2 NULL CHECK (from_status IN ('new','confirmed','preparing','ready','delivering','delivered','cancelled')),
        to_status varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL CHECK (to_status IN ('new','confirmed','preparing','ready','delivering','delivered','cancelled')),
        actor varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT CK_order_status_history_actor_v7 CHECK (actor IN ('customer','admin','migration','venue','courier','dispatcher')),
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );

    -- V8: persistent identities and rotating sessions. Existing orders remain untouched.
    IF OBJECT_ID(N'dbo.accounts', N'U') IS NULL
    CREATE TABLE dbo.accounts (
        id uniqueidentifier NOT NULL CONSTRAINT PK_accounts PRIMARY KEY,
        login nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT UQ_accounts_login UNIQUE,
        password_hash varchar(200) NOT NULL,
        display_name nvarchar(100) NOT NULL,
        role varchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL,
        is_active bit NOT NULL DEFAULT 1,
        venue_id uniqueidentifier NULL REFERENCES dbo.venues(id),
        courier_id uniqueidentifier NULL,
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        updated_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_accounts_role_scope CHECK (
            (role='venue' AND venue_id IS NOT NULL AND courier_id IS NULL) OR
            (role='courier' AND venue_id IS NULL AND courier_id IS NOT NULL) OR
            (role IN ('admin','dispatcher','client') AND venue_id IS NULL AND courier_id IS NULL)
        )
    );
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.accounts') AND name=N'accounts_courier_unique')
        CREATE UNIQUE INDEX accounts_courier_unique ON dbo.accounts(courier_id) WHERE courier_id IS NOT NULL;
    IF OBJECT_ID(N'dbo.auth_sessions', N'U') IS NULL
    CREATE TABLE dbo.auth_sessions (
        id uniqueidentifier NOT NULL CONSTRAINT PK_auth_sessions PRIMARY KEY,
        account_id uniqueidentifier NOT NULL REFERENCES dbo.accounts(id),
        refresh_hash varchar(64) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT UQ_auth_sessions_refresh UNIQUE,
        expires_at datetime2(3) NOT NULL,
        revoked_at datetime2(3) NULL,
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.auth_sessions') AND name=N'auth_sessions_account_idx')
        CREATE INDEX auth_sessions_account_idx ON dbo.auth_sessions(account_id,revoked_at);
    IF COL_LENGTH(N'dbo.orders', N'customer_account_id') IS NULL
        ALTER TABLE dbo.orders ADD customer_account_id uniqueidentifier NULL;
    IF OBJECT_ID(N'dbo.FK_orders_customer_account', N'F') IS NULL
        EXEC(N'ALTER TABLE dbo.orders WITH CHECK ADD CONSTRAINT FK_orders_customer_account FOREIGN KEY(customer_account_id) REFERENCES dbo.accounts(id)');
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_customer_account_idx')
        EXEC(N'CREATE INDEX orders_customer_account_idx ON dbo.orders(customer_account_id,created_at DESC,id DESC)');

    -- V7 additive migration: keep existing orders and token hashes.
    IF COL_LENGTH(N'dbo.orders', N'courier_id') IS NULL
        ALTER TABLE dbo.orders ADD courier_id uniqueidentifier NULL;
    -- V6 used an unnamed inline CHECK on actor. Replace only that column's CHECK.
    IF OBJECT_ID(N'dbo.CK_order_status_history_actor_v7', N'C') IS NULL
    BEGIN
        DECLARE @actor_check sysname;
        SELECT @actor_check = name FROM sys.check_constraints
        WHERE parent_object_id=OBJECT_ID(N'dbo.order_status_history')
          AND parent_column_id=COLUMNPROPERTY(OBJECT_ID(N'dbo.order_status_history'), N'actor', 'ColumnId');
        IF @actor_check IS NOT NULL
        BEGIN
            DECLARE @drop_actor nvarchar(4000) = N'ALTER TABLE dbo.order_status_history DROP CONSTRAINT ' + QUOTENAME(@actor_check);
            EXEC sys.sp_executesql @drop_actor;
        END;
        ALTER TABLE dbo.order_status_history WITH CHECK ADD CONSTRAINT CK_order_status_history_actor_v7
            CHECK (actor IN ('customer','admin','migration','venue','courier','dispatcher'));
    END;
    -- Dynamic SQL resolves the newly added column after ALTER TABLE in the same batch.
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_courier_status_idx')
        EXEC(N'CREATE NONCLUSTERED INDEX orders_courier_status_idx ON dbo.orders(courier_id,status,created_at DESC)');
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.venues') AND name=N'venues_city_active_idx')
        CREATE NONCLUSTERED INDEX venues_city_active_idx ON dbo.venues(city,is_active);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.menu_items') AND name=N'menu_items_venue_active_idx')
        CREATE NONCLUSTERED INDEX menu_items_venue_active_idx ON dbo.menu_items(venue_id,is_active,sort_order);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_venue_status_idx')
        CREATE NONCLUSTERED INDEX orders_venue_status_idx ON dbo.orders(venue_id,status,created_at DESC);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.venues') AND name=N'venues_city_idx') CREATE INDEX venues_city_idx ON dbo.venues(city);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.venues') AND name=N'venues_active_idx') CREATE INDEX venues_active_idx ON dbo.venues(is_active);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.menu_items') AND name=N'menu_items_venue_idx') CREATE INDEX menu_items_venue_idx ON dbo.menu_items(venue_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.menu_categories') AND name=N'menu_categories_venue_idx') CREATE INDEX menu_categories_venue_idx ON dbo.menu_categories(venue_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_status_idx') CREATE INDEX orders_status_idx ON dbo.orders(status);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_venue_idx') CREATE INDEX orders_venue_idx ON dbo.orders(venue_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.order_items') AND name=N'order_items_order_idx') CREATE INDEX order_items_order_idx ON dbo.order_items(order_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.order_items') AND name=N'order_items_menu_item_idx') CREATE INDEX order_items_menu_item_idx ON dbo.order_items(menu_item_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.order_status_history') AND name=N'order_status_history_order_idx') CREATE INDEX order_status_history_order_idx ON dbo.order_status_history(order_id,id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.orders') AND name=N'orders_created_idx') CREATE INDEX orders_created_idx ON dbo.orders(created_at DESC,id DESC);

    INSERT INTO dbo.venues(id,name,description,address,city,category,rating,delivery_time_min,delivery_time_max,min_order_amount,delivery_fee,is_open)
    SELECT v.* FROM (VALUES
        ('11111111-1111-1111-1111-111111111111',N'Burger House',N'Бургеры для демо',N'ул. Абая 10',N'Астана',N'Бургеры',4.7,25,40,1500,500,1),
        ('22222222-2222-2222-2222-222222222222',N'Pizza Roma',N'Итальянская пицца',N'пр. Достык 5',N'Астана',N'Пицца',4.5,30,50,2000,600,1)
    ) AS v(id,name,description,address,city,category,rating,delivery_time_min,delivery_time_max,min_order_amount,delivery_fee,is_open)
    WHERE NOT EXISTS (SELECT 1 FROM dbo.venues t WHERE t.id=CONVERT(uniqueidentifier,v.id));

    INSERT INTO dbo.menu_categories(id,venue_id,name,sort_order)
    SELECT v.* FROM (VALUES
        ('aaaa0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',N'Бургеры',1),
        ('aaaa0002-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111',N'Напитки',2),
        ('aaaa0003-0000-0000-0000-000000000003','22222222-2222-2222-2222-222222222222',N'Пицца',1)
    ) AS v(id,venue_id,name,sort_order)
    WHERE NOT EXISTS (SELECT 1 FROM dbo.menu_categories t WHERE t.id=CONVERT(uniqueidentifier,v.id));

    INSERT INTO dbo.menu_items(id,venue_id,category_id,name,description,price,is_popular)
    SELECT v.* FROM (VALUES
        ('bbbb0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','aaaa0001-0000-0000-0000-000000000001',N'Классический бургер',N'Говяжья котлета, салат, томат',1800,1),
        ('bbbb0002-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','aaaa0001-0000-0000-0000-000000000001',N'Чикен бургер',N'Куриная котлета, соус',1600,0),
        ('bbbb0003-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','aaaa0002-0000-0000-0000-000000000002',N'Кола 0.5',N'Coca-Cola',500,0),
        ('bbbb0004-0000-0000-0000-000000000004','22222222-2222-2222-2222-222222222222','aaaa0003-0000-0000-0000-000000000003',N'Маргарита',N'Томат, моцарелла, базилик',2500,1)
    ) AS v(id,venue_id,category_id,name,description,price,is_popular)
    WHERE NOT EXISTS (SELECT 1 FROM dbo.menu_items t WHERE t.id=CONVERT(uniqueidentifier,v.id));

    INSERT INTO dbo.order_status_history(order_id,from_status,to_status,actor)
    SELECT o.id,NULL,o.status,'migration' FROM dbo.orders o
    WHERE NOT EXISTS (SELECT 1 FROM dbo.order_status_history h WHERE h.order_id=o.id);
-- MVP 1.8.1: optional delivery coordinates and order-scoped push subscriptions.
IF COL_LENGTH(N'dbo.orders', N'delivery_latitude') IS NULL ALTER TABLE dbo.orders ADD delivery_latitude decimal(9,6) NULL;
IF COL_LENGTH(N'dbo.orders', N'delivery_longitude') IS NULL ALTER TABLE dbo.orders ADD delivery_longitude decimal(9,6) NULL;
IF OBJECT_ID(N'dbo.CK_orders_delivery_point',N'C') IS NULL EXEC(N'ALTER TABLE dbo.orders WITH CHECK ADD CONSTRAINT CK_orders_delivery_point CHECK ((delivery_latitude IS NULL AND delivery_longitude IS NULL) OR (delivery_latitude IS NOT NULL AND delivery_longitude IS NOT NULL AND delivery_latitude BETWEEN -90 AND 90 AND delivery_longitude BETWEEN -180 AND 180))');
IF OBJECT_ID(N'dbo.order_push_subscriptions',N'U') IS NULL
CREATE TABLE dbo.order_push_subscriptions (
 order_id uniqueidentifier NOT NULL REFERENCES dbo.orders(id) ON DELETE CASCADE,
 endpoint_hash varchar(64) NOT NULL,
 endpoint nvarchar(2048) NOT NULL,
 p256dh varchar(128) NOT NULL,
 auth varchar(64) NOT NULL,
 created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_order_push_subscriptions PRIMARY KEY(order_id,endpoint_hash)
);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
