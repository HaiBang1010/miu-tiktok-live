CREATE TABLE `answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`round_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`cat_id` integer NOT NULL,
	`text` text NOT NULL,
	`correct` integer NOT NULL,
	`points` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `answers_round` ON `answers` (`round_id`);--> statement-breakpoint
CREATE TABLE `cats` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`xp` integer DEFAULT 0 NOT NULL,
	`outfit_id` text,
	`outfit_by_user` text,
	`full` integer DEFAULT 100 NOT NULL,
	`fun` integer DEFAULT 100 NOT NULL,
	`clean` integer DEFAULT 100 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `event_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ts` integer NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `event_log_ts` ON `event_log` (`ts`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`session_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`cat_id` integer NOT NULL,
	`switches` integer DEFAULT 0 NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`session_id`, `user_id`),
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `players` (
	`user_id` text PRIMARY KEY NOT NULL,
	`nickname` text NOT NULL,
	`avatar_url` text,
	`xp_total` integer DEFAULT 0 NOT NULL,
	`xp_week` integer DEFAULT 0 NOT NULL,
	`first_seen` integer NOT NULL,
	`last_seen` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`topic` text NOT NULL,
	`kind` text NOT NULL,
	`prompt` text NOT NULL,
	`choices` text,
	`answer` text NOT NULL,
	`aliases` text,
	`difficulty` integer,
	`approved` integer DEFAULT true NOT NULL,
	`times_used` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer
);
--> statement-breakpoint
CREATE TABLE `rounds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`number` integer NOT NULL,
	`question_id` text NOT NULL,
	`opened_at` integer NOT NULL,
	`closed_at` integer,
	`winner_cat_id` integer,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rounds_session_number` ON `rounds` (`session_id`,`number`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`winner_cat_id` integer
);
