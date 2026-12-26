<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Models\Server;

/** What lies in some folders, for the tree beside the list: name, kind, size and time, nothing more. */
final class FoldersController
{
    /** The browser draws only what is seen, but it has to hold all of them. */
    private const int MOST = 20_000;

    /** Then the page shows what is there; the rest is asked for when somebody opens it. */
    private const int SECONDS = 15;

    public function __construct(private readonly Folders $folders) {}

    public function __invoke(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'desk', 'file.read');
        $request->validate(['folders' => ['required', 'array', 'min:1', 'max:20'], 'folders.*' => ['nullable', 'string', 'max:2048']]);
        $hidden = Hidden::of($server);
        $until = microtime(true) + self::SECONDS;
        $folders = [];
        foreach ($request->array('folders') as $asked) {
            $folder = Path::clean((string) $asked);
            if (isset($folders["/$folder"])) {
                continue;
            }
            if ($folders !== [] && microtime(true) > $until) {
                break;
            }
            // Below a folder that is not there is nothing either, and Wings writes an error for each such question.
            $gone = array_any(array_keys($folders), fn (string $one): bool => $folders[$one] === null && str_starts_with("/$folder", "$one/"));
            $folders["/$folder"] = $gone || $hidden->has($folder, true) ? null : $this->list($server, $folder, $hidden, $folders === []);
        }

        return new JsonResponse(['folders' => (object) $folders]);
    }

    /** @return array{entries: list<array{string, int, int, int}>, more: bool}|null */
    private function list(Server $server, string $folder, Hidden $hidden, bool $first): ?array
    {
        try {
            // Longer than the panel waits for its own list: Wings opens every file of a folder for its kind, and with ten thousand of them on a slow
            // disk that takes more than 15 seconds.
            $found = $this->folders->list($server, "/$folder", 45);
        } catch (DaemonConnectionException $problem) {
            // A folder that is gone, or a node that is: only the first can be told apart by going on.
            if (in_array($problem->getStatusCode(), [400, 404, 500], true) && ($folder !== '' || ! $first)) {
                return null;
            }
            throw $problem;
        }
        $entries = [];
        foreach ($found as $one) {
            $name = (string) ($one['name'] ?? '');
            $isFolder = ! ($one['file'] ?? true);
            if ($name === '' || $hidden->has(Path::join($folder, $name), $isFolder)) {
                continue;
            }
            if (count($entries) >= self::MOST) {
                return ['entries' => $entries, 'more' => true];
            }
            $entries[] = [$name, $isFolder ? 1 : (($one['symlink'] ?? false) ? 2 : 0), $isFolder ? 0 : (int) ($one['size'] ?? 0), (int) strtotime((string) ($one['modified'] ?? ''))];
        }

        return ['entries' => $entries, 'more' => false];
    }
}
