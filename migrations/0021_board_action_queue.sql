-- 현황판 "지금 내 손이 필요한 일": 업무에 열 링크·태그·처리 상태를 붙인다.
-- action_state가 NULL이면 일반 업무, 값이 있으면 위쪽 처리함에 올라간다.
ALTER TABLE board_items ADD COLUMN action_url TEXT;
ALTER TABLE board_items ADD COLUMN action_tags TEXT;
ALTER TABLE board_items ADD COLUMN action_state TEXT
  CHECK (action_state IS NULL OR action_state IN ('pending', 'done', 'passed'));
CREATE INDEX board_items_space_action ON board_items(space_id, action_state) WHERE action_state IS NOT NULL;
