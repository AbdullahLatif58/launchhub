CREATE TABLE "queue_controls" (
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'paused',
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "queue_controls_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "queue_controls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
