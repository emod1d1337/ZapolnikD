SET XACT_ABORT ON;
BEGIN TRY
BEGIN TRANSACTION;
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

COMMIT;
END TRY
BEGIN CATCH
IF @@TRANCOUNT > 0 ROLLBACK;
THROW;
END CATCH;
