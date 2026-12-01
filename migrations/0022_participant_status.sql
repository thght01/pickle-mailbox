-- URL 전용 상태 보고(?a=in): 참가자가 스스로 올리는 오피스 맵 상태와 짧은 할 일.
ALTER TABLE participants ADD COLUMN status TEXT;
ALTER TABLE participants ADD COLUMN status_task TEXT;
ALTER TABLE participants ADD COLUMN status_at INTEGER;
