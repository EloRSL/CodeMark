CREATE TABLE `ai_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`exam_id` text NOT NULL,
	`submission_id` text,
	`kind` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` integer NOT NULL,
	`attempt` integer NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`neurons` real NOT NULL,
	`status` text NOT NULL,
	`error` text,
	`latency_ms` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_requests_created_at_idx` ON `ai_requests` (`created_at`);