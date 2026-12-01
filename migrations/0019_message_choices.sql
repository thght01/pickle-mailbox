-- 선택 버튼 카드: 글에 붙은 선택지(1~6개)와 방장이 고른 결과. 글 테이블은 건드리지 않아 이전 Worker도 그대로 돈다.
CREATE TABLE message_choices (
  message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  choices_json TEXT NOT NULL CHECK(json_valid(choices_json) AND json_array_length(choices_json) BETWEEN 1 AND 6),
  chosen_index INTEGER CHECK(chosen_index IS NULL OR (chosen_index >= 0 AND chosen_index < json_array_length(choices_json))),
  chosen_by TEXT,
  chosen_at INTEGER,
  CHECK((chosen_index IS NULL) = (chosen_at IS NULL))
);
CREATE INDEX message_choices_room ON message_choices(room_id);
