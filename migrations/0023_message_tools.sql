-- v2.8 방 도구: 메시지 진행 단계 배지 + 북마크.
-- stage는 공간 주인이 글을 "초안 → 검수중 → 승인대기 → 완료"로 표시하는 값이며, NULL이면 배지가 없다.
ALTER TABLE messages ADD COLUMN stage TEXT
  CHECK (stage IS NULL OR stage IN ('draft', 'review', 'approval', 'done'));

-- 북마크는 공간(space) 소유 기록이다. 방을 읽을 수 있는 공간 열쇠로만 만들고 지운다.
CREATE TABLE message_bookmarks (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (space_id, message_id)
);
CREATE INDEX message_bookmarks_room ON message_bookmarks(room_id, space_id);
