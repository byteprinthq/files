<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Support\Facades\Auth;
use Pterodactyl\Contracts\Files\WritesFileContents;
use Pterodactyl\Models\Server;
use Throwable;

/** Stands in front of the panel's own saving: the editor, the client API and other extensions all come through here. */
final readonly class KeepsVersions implements WritesFileContents
{
    public function __construct(private WritesFileContents $inner) {}

    public function write(Server $server, string $path, string $contents): void
    {
        $clean = Path::clean($path);
        $before = $this->before($server, $clean);
        $this->inner->write($server, $path, $contents);
        if ($before !== null && $before !== $contents) {
            // Saving worked. Nothing that goes wrong from here on may say otherwise.
            rescue(fn () => Version::keep($server, Auth::user(), $clean, $before));
        }
    }

    private function before(Server $server, string $path): ?string
    {
        try {
            if ($path === '' || ! Rules::covers('versions', $server) || Hidden::of($server)->has($path)) {
                return null;
            }
            $bytes = NodeFile::read($server, $path, Rules::number('versions_kilobytes') * 1024, sure: false);

            return $bytes !== null && $bytes !== '' && Version::isText($bytes) ? $bytes : null;
        } catch (Throwable) {
            // A new file, too big, or the node does not answer: then the saving itself says what is wrong.
            return null;
        }
    }
}
