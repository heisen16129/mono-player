# Local library folders

Third-party pages declare a dependency on mono.library-host-service and call
its compiled backend over the normal plugin service channel.

- Use `mono.file-operations-ui.selectFolders()` to choose a folder.
  Pass its selected entry ID to `startScan({ directoryId })` to register
  and scan it. The host accepts only a native selection belonging to the
  same plugin activation. Canceling the picker starts no scan.
  This route requires `services.call`, `files.select`,
  `library.scan.read`, and `library.scan.write`.
- For an already registered folder, use the existing `startScan({ paths })`.
- removeFolders({ paths }) removes the exact registered roots in the request.
  It additionally requires the explicit library.directories.remove grant.
  It retains Mono's existing behavior: remove corresponding songs from
  Likes, playlists, and the playback queue without deleting disk files.
  The operation checks the directory snapshot in the existing transaction.

The scan-dialog frontend owns the built-in scanning UI. It does not proxy either service.
