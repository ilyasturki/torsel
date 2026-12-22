ALTER TABLE `shares` ADD `guest_id` text REFERENCES users(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `shares` ADD `refused` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `shares_guest_table_idx` ON `shares` (`guest_id`,`table_id`);