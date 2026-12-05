-- CreateEnum
CREATE TYPE "device"."ConnectivityStatus" AS ENUM ('UNKNOWN', 'ONLINE', 'OFFLINE');

-- CreateTable
CREATE TABLE "device"."connectivity" (
    "device_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "status" "device"."ConnectivityStatus" NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "changed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL,

    CONSTRAINT "connectivity_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "device"."outbox" (
    "seq" BIGSERIAL NOT NULL,
    "topic" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "event" JSONB NOT NULL,
    "event_time" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("seq")
);

-- CreateIndex
CREATE INDEX "connectivity_status_last_seen_at_idx" ON "device"."connectivity"("status", "last_seen_at");

-- AddForeignKey
ALTER TABLE "device"."connectivity" ADD CONSTRAINT "connectivity_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"."devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
