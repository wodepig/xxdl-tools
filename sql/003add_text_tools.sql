-- 文本处理分类新增：URL 格式化、字符转码、JWT 密钥工具。
-- 只注册工具和默认状态，不创建业务表；工具输入、配置和密钥默认不落库。
INSERT INTO tool_registry
  (tool_id, name, category, icon, accent_color, configurable, enabled, route, meta_json, customized, created_at)
VALUES
  ('url-formatter', 'URL 格式化工具', 'text', 'i-heroicons-link', '#0ea5e9', 0, 1, '/tools/url-formatter', '{"description":"解析 URL 结构、格式化查询参数，并支持百分号编码与解码互转","tags":["文本","URL","开发"],"rating":4.7}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('encoding-converter', '字符转码工具', 'text', 'i-heroicons-language', '#14b8a6', 0, 1, '/tools/encoding-converter', '{"description":"文本与 Base64、Unicode 转义、ISO-8859-1 字节互转，支持图片与 Base64 互转","tags":["文本","编码","Base64"],"rating":4.7}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('jwt-key', 'JWT 密钥工具', 'text', 'i-heroicons-key', '#f59e0b', 0, 1, '/tools/jwt-key', '{"description":"本地生成 HMAC/RSA/EC 密钥，签发和验证 JWT，不上传密钥","tags":["文本","JWT","密钥"],"rating":4.6}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000);

-- 新工具追加到当前用户排序的末尾，不覆盖已有的自定义布局。
INSERT INTO tool_state (tool_id, sort_order, updated_at)
SELECT 'url-formatter', COALESCE(MAX(sort_order), -1) + 1, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM tool_state;
INSERT INTO tool_state (tool_id, sort_order, updated_at)
SELECT 'encoding-converter', COALESCE(MAX(sort_order), -1) + 1, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM tool_state;
INSERT INTO tool_state (tool_id, sort_order, updated_at)
SELECT 'jwt-key', COALESCE(MAX(sort_order), -1) + 1, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM tool_state;
