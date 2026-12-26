-- 提示词完成状态：旧提示词与新建提示词默认未完成。
ALTER TABLE project_prompt
  ADD COLUMN is_completed INTEGER NOT NULL DEFAULT 0
  CHECK (is_completed IN (0, 1));
