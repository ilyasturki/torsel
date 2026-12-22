CREATE TABLE `sync_marks` (
	`user_id` text NOT NULL,
	`seq` integer NOT NULL,
	`mark` text NOT NULL,
	CONSTRAINT `sync_marks_pk` PRIMARY KEY(`user_id`, `seq`),
	CONSTRAINT `fk_sync_marks_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `threads` ADD `deleted_at` integer;