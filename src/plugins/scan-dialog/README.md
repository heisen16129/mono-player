# Local library folders

Third-party pages declare a dependency on mono.library-host-service and call
its compiled backend over the normal plugin service channel.

- pickAndScan({}) opens a native single-folder chooser in the local Mono
  window. Only the folder selected there is registered and scanned. No path
  is accepted as input or returned to the plugin; cancellation writes nothing.
  Requires services.call, library.read, and library.directories.read.
- removeFolders({ paths }) removes the exact registered roots in the request.
  It additionally requires the explicit library.directories.remove grant.
  It retains Mono's existing behavior: remove corresponding songs from
  Likes, playlists, and the playback queue without deleting disk files.
  The operation checks the directory snapshot in the existing transaction.

The scan-dialog frontend owns the default scan UI and displays native
picker errors. It does not proxy these two methods.
