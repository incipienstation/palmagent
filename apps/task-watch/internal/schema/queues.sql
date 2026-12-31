CREATE TABLE ready_message_queues (task_id TEXT PRIMARY KEY REFERENCES task_message_state(task_id) ON DELETE CASCADE);
INSERT INTO ready_message_queues SELECT task_id FROM task_message_state WHERE coalesce(json_extract(state, '$.paused'), 0) = 0
AND json_extract(state, '$.runId') IS NULL
AND EXISTS (SELECT 1 FROM json_each(state, '$.messages') WHERE json_extract(value, '$.status') = 'queued');
CREATE TRIGGER ready_message_insert AFTER INSERT ON task_message_state BEGIN
  INSERT OR IGNORE INTO ready_message_queues SELECT NEW.task_id WHERE coalesce(json_extract(NEW.state, '$.paused'), 0) = 0
AND json_extract(NEW.state, '$.runId') IS NULL
AND EXISTS (SELECT 1 FROM json_each(NEW.state, '$.messages') WHERE json_extract(value, '$.status') = 'queued');
END;
CREATE TRIGGER ready_message_update AFTER UPDATE OF state ON task_message_state BEGIN
  DELETE FROM ready_message_queues WHERE task_id=NEW.task_id;
  INSERT INTO ready_message_queues SELECT NEW.task_id WHERE coalesce(json_extract(NEW.state, '$.paused'), 0) = 0
AND json_extract(NEW.state, '$.runId') IS NULL
AND EXISTS (SELECT 1 FROM json_each(NEW.state, '$.messages') WHERE json_extract(value, '$.status') = 'queued');
END;
