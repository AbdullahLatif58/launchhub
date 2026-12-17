-- CreateTable
CREATE TABLE "recording_sources" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "origin" TEXT,
    "source_hash" TEXT,
    "content" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recording_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recordings" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "origin" TEXT NOT NULL DEFAULT '',
    "start_url" TEXT NOT NULL DEFAULT '',
    "source_id" TEXT,
    "source_hash" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "steps_checksum" TEXT NOT NULL,
    "step_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recordings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recording_steps" (
    "id" TEXT NOT NULL,
    "recording_id" TEXT NOT NULL,
    "step_order" INTEGER NOT NULL,
    "action_type" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT '',
    "selector" TEXT,
    "selectors" JSONB NOT NULL DEFAULT '[]',
    "value" TEXT,
    "timing_ms" INTEGER,
    "checksum" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "recording_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recording_revisions" (
    "id" TEXT NOT NULL,
    "recording_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "steps_checksum" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recording_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scenarios" (
    "id" TEXT NOT NULL,
    "recording_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scenarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recording_runs" (
    "id" TEXT NOT NULL,
    "recording_id" TEXT,
    "recipe_name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "step_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recording_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_values" (
    "id" TEXT NOT NULL,
    "recording_id" TEXT NOT NULL,
    "field_key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "saved_at" TIMESTAMPTZ(3),

    CONSTRAINT "saved_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "use_cases" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "use_cases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recordings_origin_archived_idx" ON "recordings"("origin", "archived");

-- CreateIndex
CREATE INDEX "recording_steps_recording_id_step_order_idx" ON "recording_steps"("recording_id", "step_order");

-- CreateIndex
CREATE UNIQUE INDEX "recording_steps_recording_id_step_order_key" ON "recording_steps"("recording_id", "step_order");

-- CreateIndex
CREATE UNIQUE INDEX "recording_revisions_recording_id_revision_key" ON "recording_revisions"("recording_id", "revision");

-- CreateIndex
CREATE INDEX "recording_runs_recording_id_created_at_idx" ON "recording_runs"("recording_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "saved_values_recording_id_field_key_key" ON "saved_values"("recording_id", "field_key");

-- CreateIndex
CREATE INDEX "use_cases_name_id_idx" ON "use_cases"("name", "id");

-- AddForeignKey
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "recording_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_steps" ADD CONSTRAINT "recording_steps_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_revisions" ADD CONSTRAINT "recording_revisions_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_runs" ADD CONSTRAINT "recording_runs_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_values" ADD CONSTRAINT "saved_values_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

