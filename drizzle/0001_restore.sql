CREATE TABLE pds_restore_copy (
  kind TEXT NOT NULL, old_id INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(kind,old_id)
);
