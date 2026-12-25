CREATE TABLE `connectors` (
	`id` text NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`items` text,
	`title` text NOT NULL,
	`subtitle` text,
	`result_values` text NOT NULL,
	`auth` text NOT NULL,
	`auth_name` text,
	`secret` text,
	`hint` text,
	`example` text,
	`sample` text NOT NULL,
	`approved_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `connectors_pk` PRIMARY KEY(`user_id`, `id`),
	CONSTRAINT `fk_connectors_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `thread_actions` ADD `connection` text;