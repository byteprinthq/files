<?php

declare(strict_types=1);

namespace Files;

use Pterodactyl\Contracts\Files\ListsDirectories;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Daemon\DaemonConnection;

/**
 * What lies in a folder. The panel's own way holds every name, size and time of the answer against its rules one by one, and that takes a worker
 * 20 seconds for ten thousand files where the node needs one. Here what does not look like a file is left out, and that is all.
 */
final class Folders implements ListsDirectories
{
    /** @return list<array<string, mixed>> */
    public function list(Server $server, string $directory = '/', ?int $seconds = null): array
    {
        $found = DaemonConnection::forNode($server->node)->request('GET', "/api/servers/$server->uuid/files/list-directory", ['query' => ['directory' => $directory], ...($seconds === null ? [] : ['timeout' => $seconds])])->json();

        return array_values(array_filter(is_array($found) ? $found : [], fn (mixed $one): bool => is_array($one) && is_string($one['name'] ?? null) && $one['name'] !== ''));
    }
}
