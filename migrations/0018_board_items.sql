-- 현황판 업무 보드: 공간 주인이 방 글에서 한 번에 등록하거나 현황판에서 직접 만든 업무.
-- 방을 지워도 업무는 남도록 room_id에는 외래 키를 두지 않고, 만든 때의 방 이름을 함께 보관한다.
CREATE TABLE board_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  room_id TEXT,
  room_name TEXT,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'doing', 'review', 'done')),
  assignee_id TEXT,
  assignee_name TEXT,
  due_date TEXT,
  note TEXT,
  source_message_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX board_items_space_updated ON board_items(space_id, updated_at DESC);
CREATE INDEX board_items_space_assignee ON board_items(space_id, assignee_id) WHERE assignee_id IS NOT NULL;
