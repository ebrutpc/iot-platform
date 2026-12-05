-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "device";

-- CreateEnum
CREATE TYPE "device"."DeviceStatus" AS ENUM ('ACTIVE', 'DEACTIVATED');

-- CreateTable
CREATE TABLE "device"."devices" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sensor_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "device"."DeviceStatus" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "credentials_issued_at" TIMESTAMPTZ(3),
    "deactivated_at" TIMESTAMPTZ(3),

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device"."device_permissions" (
    "device_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_permissions_pkey" PRIMARY KEY ("device_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_sensor_id_key" ON "device"."devices"("sensor_id");

-- CreateIndex
CREATE INDEX "devices_created_at_id_idx" ON "device"."devices"("created_at", "id");

-- CreateIndex
CREATE INDEX "devices_tenant_id_created_at_id_idx" ON "device"."devices"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "device_permissions_user_id_idx" ON "device"."device_permissions"("user_id");

-- AddForeignKey
ALTER TABLE "device"."device_permissions" ADD CONSTRAINT "device_permissions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"."devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

