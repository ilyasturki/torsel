ALTER TABLE `connectors` ADD `body` text;--> statement-breakpoint
-- The column now says a connection was revised: it held the end of a key.
UPDATE `connectors` SET `hint` = NULL;