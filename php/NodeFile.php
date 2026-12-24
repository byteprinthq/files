<?php

declare(strict_types=1);

namespace Files;

use Psr\Http\Message\ResponseInterface;
use Pterodactyl\Contracts\Files\ListsDirectories;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Daemon\DaemonConnection;
use Throwable;

/** Reads a file through Wings without ever taking in more than it was told to. */
final class NodeFile
{
    /**
     * @param  bool  $sure  tell "not there" from "does not work"; only needed by those who say it to a person
     * @return string|null null when there is no such file
     *
     * @throws TooBig before anything of the file is loaded
     */
    public static function read(Server $server, string $path, int $most, bool $sure = true): ?string
    {
        $size = null;
        try {
            return DaemonConnection::forNode($server->node)->request('GET', "/api/servers/$server->uuid/files/contents", [
                'query' => ['file' => '/'.$path],
                // Wings names the size first. Whatever is thrown here ends the transfer. Asking for the list of the folder
                // instead would be tidier, but Wings opens every file for that: ten thousand of them take many seconds.
                'on_headers' => function (ResponseInterface $response) use ($most, &$size): void {
                    $length = (int) $response->getHeaderLine('Content-Length');
                    if ($response->getStatusCode() === 200 && $length > $most) {
                        $size = $length;
                        throw new TooBig($length);
                    }
                },
            ])->body();
        } catch (Throwable $problem) {
            if ($size !== null) {
                throw new TooBig($size);
            }
            // Wings says 500, not 404, for a file that is missing.
            if ($sure && $problem instanceof DaemonConnectionException && in_array($problem->getStatusCode(), [404, 500], true) && self::entry($server, $path) === null) {
                return null;
            }
            throw $problem;
        }
    }

    /**
     * What the node knows about a file or folder, null when it is not there. Goes down from the root and never asks for
     * something that may be missing: Wings answers that with 500 and writes an error into its log.
     *
     * @return array<string, mixed>|null
     */
    public static function entry(Server $server, string $path): ?array
    {
        $folder = '';
        $entry = null;
        foreach (explode('/', $path) as $name) {
            if ($entry !== null && ($entry['file'] ?? true)) {
                return null;
            }
            $entry = self::in($server, $folder, $name);
            if ($entry === null) {
                return null;
            }
            $folder = Path::join($folder, $name);
        }

        return $entry;
    }

    /** @return array<string, mixed>|null */
    private static function in(Server $server, string $folder, string $name): ?array
    {
        return array_find(app(ListsDirectories::class)->list($server, '/'.$folder), fn (array $one): bool => ($one['name'] ?? '') === $name);
    }
}
