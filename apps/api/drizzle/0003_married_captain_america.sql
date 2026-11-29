CREATE TABLE `hidden_results` (
	`submission_id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`results` text NOT NULL,
	`passed` integer NOT NULL,
	`total` integer NOT NULL,
	`checked_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`task_id` text NOT NULL,
	`student_id` text NOT NULL,
	`version` integer NOT NULL,
	`code` text NOT NULL,
	`sha256` text NOT NULL,
	`arrived_at` integer NOT NULL,
	`late` integer NOT NULL,
	`late_decision` text,
	`late_decided_by` text,
	`late_decided_at` integer,
	`retry_key` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `submissions_student_id_retry_key_unique` ON `submissions` (`student_id`,`retry_key`);--> statement-breakpoint
CREATE INDEX `submissions_exam_id_task_id_student_id_arrived_at_idx` ON `submissions` (`exam_id`,`task_id`,`student_id`,`arrived_at`);