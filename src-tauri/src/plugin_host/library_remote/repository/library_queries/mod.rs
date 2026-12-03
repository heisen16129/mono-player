// Shared SQL while the remaining library consumers switch in S3.
pub(crate) const ALL:&str="SELECT id, path, title, artist, album, duration, added_at, scan_id, artwork, last_played_at
             FROM tracks
             ORDER BY added_at DESC, id DESC";
pub(crate) const LATEST:&str="SELECT id, path, title, artist, album, duration, added_at, scan_id, artwork, last_played_at
             FROM tracks
             WHERE scan_id IN (
                SELECT DISTINCT scan_id
                FROM tracks
                WHERE scan_id IS NOT NULL
                  AND scan_id <> ''
                  AND date(added_at) = (
                    SELECT date(MAX(added_at))
                    FROM tracks
                    WHERE scan_id IS NOT NULL AND scan_id <> ''
                  )
             )
             ORDER BY added_at DESC, id DESC";
pub(crate) const RECENT:&str="SELECT id,path,title,artist,album,duration,added_at,scan_id,artwork,last_played_at
        FROM tracks WHERE last_played_at IS NOT NULL ORDER BY last_played_at DESC, id DESC LIMIT 100";

pub(crate) const ARTIST_ORDER:&str="WITH entries AS (
        SELECT json_extract(value,'$.name') AS name,
               json_extract(value,'$.index') AS track_index,
               json_extract(value,'$.title') AS title FROM json_each(?1)
    ), ranked AS (SELECT *, COUNT(*) OVER (PARTITION BY name) AS track_count FROM entries)
    SELECT name, track_index FROM ranked
    ORDER BY track_count DESC, name COLLATE NOCASE, name, title COLLATE NOCASE, title, track_index";
