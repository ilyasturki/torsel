CREATE TABLE `guest_images` (
	`owner_id` text NOT NULL,
	`base_id` text NOT NULL,
	`image_id` text NOT NULL,
	`guest_id` text NOT NULL,
	CONSTRAINT `guest_images_pk` PRIMARY KEY(`owner_id`, `base_id`, `image_id`, `guest_id`),
	CONSTRAINT `fk_guest_images_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_guest_images_guest_id_users_id_fk` FOREIGN KEY (`guest_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `shares` (
	`owner_id` text NOT NULL,
	`table_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `shares_pk` PRIMARY KEY(`owner_id`, `table_id`, `email`),
	CONSTRAINT `fk_shares_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `shares_email_idx` ON `shares` (`email`);