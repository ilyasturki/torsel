WITH `off` AS (
	SELECT `user_id`, `id`, row_number() OVER (PARTITION BY `user_id` ORDER BY `seq`) - 1 AS `nth`
	FROM `records`
	WHERE json_extract(`record`, '$.kind') = 'field'
		AND json_type(`record`, '$.data.lookup') = 'null'
		AND json_extract(`record`, '$.clocks.lookup') IS NOT NULL
)
UPDATE `records` SET
	`seq` = (SELECT `next_seq` FROM `sync_counters` WHERE `sync_counters`.`user_id` = `records`.`user_id`) + `off`.`nth`,
	`record` = json_set(
		`record`,
		'$.data.lookup', json('{"provider":"none"}'),
		'$.clocks.lookup', substr(json_extract(`record`, '$.clocks.lookup'), 1, 14) || '.zzzzzzzz-off'
	)
FROM `off`
WHERE `records`.`user_id` = `off`.`user_id` AND `records`.`id` = `off`.`id`;
--> statement-breakpoint
UPDATE `sync_counters` SET `next_seq` = max(
	`next_seq`,
	coalesce((SELECT max(`seq`) + 1 FROM `records` WHERE `records`.`user_id` = `sync_counters`.`user_id`), 0)
);
