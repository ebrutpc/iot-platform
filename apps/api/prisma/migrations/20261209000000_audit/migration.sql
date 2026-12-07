-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "audit";

-- CreateEnum
CREATE TYPE "audit"."LogLevel" AS ENUM ('INFO', 'WARN');

-- CreateEnum
CREATE TYPE "audit"."LogKind" AS ENUM ('DEVICE_ONLINE', 'DEVICE_OFFLINE', 'TELEMETRY_REJECTED');

-- CreateTable
CREATE TABLE "audit"."logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "device_id" UUID,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "level" "audit"."LogLevel" NOT NULL,
    "kind" "audit"."LogKind" NOT NULL,
    "message" TEXT NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit"."user_activity" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tenant_id" UUID,
    "action" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "logs_tenant_id_occurred_at_id_idx" ON "audit"."logs"("tenant_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "logs_device_id_occurred_at_idx" ON "audit"."logs"("device_id", "occurred_at");

-- CreateIndex
CREATE INDEX "logs_occurred_at_id_idx" ON "audit"."logs"("occurred_at", "id");

-- CreateIndex
CREATE INDEX "user_activity_tenant_id_occurred_at_idx" ON "audit"."user_activity"("tenant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "user_activity_occurred_at_idx" ON "audit"."user_activity"("occurred_at");
