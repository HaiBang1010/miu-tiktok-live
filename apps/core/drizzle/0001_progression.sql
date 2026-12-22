CREATE TABLE `session_winners` (
	`session_id` integer NOT NULL,
	`cat_id` integer NOT NULL,
	PRIMARY KEY(`session_id`, `cat_id`),
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `players` ADD `xp_week_key` text;--> statement-breakpoint
ALTER TABLE `rounds` ADD `discarded` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Keep any single winner already stored before the column goes.
INSERT INTO `session_winners` (`session_id`, `cat_id`) SELECT `id`, `winner_cat_id` FROM `sessions` WHERE `winner_cat_id` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `winner_cat_id`;