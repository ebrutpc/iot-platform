-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "telemetry";

-- CreateTable
CREATE TABLE "telemetry"."readings" (
    "device_id" UUID NOT NULL,
    "measured_at" TIMESTAMPTZ(3) NOT NULL,
    "tenant_id" UUID NOT NULL,
    "temperature" DOUBLE PRECISION NOT NULL,
    "humidity" DOUBLE PRECISION NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "event_id" UUID NOT NULL,

    CONSTRAINT "readings_pkey" PRIMARY KEY ("device_id","measured_at")
);

-- TimescaleDB (hand-written; Prisma has no notion of hypertables).
-- The extension is created here too, so migrations work on any TimescaleDB
-- image, not only on a volume initialised by infra/postgres/init.
CREATE EXTENSION IF NOT EXISTS timescaledb;

-- Partitioned by measurement time in daily chunks. No default time index:
-- the primary key (device_id, measured_at) already serves per-device range
-- queries, and an index unknown to Prisma would show up as schema drift.
SELECT create_hypertable(
  'telemetry.readings',
  by_range('measured_at', INTERVAL '1 day'),
  create_default_indexes => false
);
