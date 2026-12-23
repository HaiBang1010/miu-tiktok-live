CREATE TABLE `gifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer,
	`user_id` text NOT NULL,
	`gift_name` text NOT NULL,
	`gift_id` integer NOT NULL,
	`repeat_count` integer NOT NULL,
	`diamonds` integer NOT NULL,
	`cat_id` integer,
	`item_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `gifts_session` ON `gifts` (`session_id`);--> statement-breakpoint
CREATE INDEX `gifts_user` ON `gifts` (`user_id`);--> statement-breakpoint
ALTER TABLE `cats` DROP COLUMN `outfit_by_user`;