CREATE TABLE `criterion_adjustments` (
	`exam_id` text NOT NULL,
	`task_id` text NOT NULL,
	`criterion_id` text NOT NULL,
	`removed` integer NOT NULL,
	`keep_as_bonus` integer NOT NULL,
	`decided_by` text NOT NULL,
	`decided_at` integer NOT NULL,
	PRIMARY KEY(`exam_id`, `task_id`, `criterion_id`)
);
