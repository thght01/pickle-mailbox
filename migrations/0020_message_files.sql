-- File attachments (pdf, png, zip, txt). Stored as D1 BLOBs like images, so one file is at most 1,000,000 bytes.
-- Uploads stay off until FILE_UPLOADS is set to "on".
CREATE TABLE message_files (
  message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL CHECK(length(owner_id)>0),
  filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 100),
  mime TEXT NOT NULL CHECK(mime IN ('application/pdf','image/png','application/zip','text/plain')),
  bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 1000000),
  sha256 TEXT NOT NULL CHECK(length(sha256)=64),
  data BLOB NOT NULL CHECK(length(data)=bytes),
  created_at INTEGER NOT NULL
);
CREATE INDEX message_files_room ON message_files(room_id);
CREATE TABLE file_storage (
  owner_id TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL CHECK(bytes>=0)
);
CREATE TRIGGER file_added AFTER INSERT ON message_files BEGIN
  INSERT OR IGNORE INTO file_storage(owner_id,bytes) VALUES(NEW.owner_id,0),('',0);
  UPDATE file_storage SET bytes=bytes+NEW.bytes WHERE owner_id IN (NEW.owner_id,'');
END;
CREATE TRIGGER file_removed AFTER DELETE ON message_files BEGIN
  UPDATE file_storage SET bytes=bytes-OLD.bytes WHERE owner_id IN (OLD.owner_id,'');
  DELETE FROM file_storage WHERE owner_id IN (OLD.owner_id,'') AND bytes=0;
END;
CREATE TABLE file_assertion (
  failure TEXT NOT NULL,
  CONSTRAINT file_site_storage CHECK(failure!='site_storage'),
  CONSTRAINT file_space_storage CHECK(failure!='space_storage'),
  CONSTRAINT file_site_daily CHECK(failure!='site_daily'),
  CONSTRAINT file_space_daily CHECK(failure!='space_daily'),
  CONSTRAINT file_participant_minute CHECK(failure!='participant_minute')
);
