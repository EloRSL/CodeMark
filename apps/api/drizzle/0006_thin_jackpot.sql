CREATE TABLE `grading_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`round` integer NOT NULL,
	`points` text,
	`ai_request_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grading_rounds_submission_id_round_unique` ON `grading_rounds` (`submission_id`,`round`);--> statement-breakpoint
DROP INDEX `jobs_status_run_after_idx`;--> statement-breakpoint
CREATE INDEX `jobs_status_type_run_after_idx` ON `jobs` (`status`,`type`,`run_after`);