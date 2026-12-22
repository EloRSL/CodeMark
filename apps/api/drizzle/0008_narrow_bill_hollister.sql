CREATE TABLE `sandbox_queue` (
	`exam_id` text PRIMARY KEY NOT NULL,
	`queued_at` integer NOT NULL,
	`open_batches` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sandbox_status` (
	`id` integer PRIMARY KEY NOT NULL,
	`seen_until` integer NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_hidden_results` (
	`submission_id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`results` text NOT NULL,
	`passed` integer NOT NULL,
	`total` integer NOT NULL,
	`checked_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_hidden_results`("submission_id", "version", "results", "passed", "total", "checked_by", "created_at") SELECT "submission_id", "version", "results", "passed", "total", "checked_by", "created_at" FROM `hidden_results`;--> statement-breakpoint
DROP TABLE `hidden_results`;--> statement-breakpoint
ALTER TABLE `__new_hidden_results` RENAME TO `hidden_results`;--> statement-breakpoint
PRAGMA foreign_keys=ON;