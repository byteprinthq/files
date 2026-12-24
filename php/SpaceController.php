<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Node\Program;
use Pterodactyl\Facades\Extensions;
use Pterodactyl\Models\Server;

/** How much each folder takes, with everything in it. */
final class SpaceController
{
    /** More rows than this help nobody. */
    private const int ROWS = 1000;

    public function __invoke(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'space', 'file.read');
        $request->validate(['folder' => ['nullable', 'string', 'max:2048']]);
        $folder = Path::clean($request->string('folder')->toString());
        $hidden = Hidden::of($server);
        abort_if($hidden->has($folder, true), 404, Rules::say('no_folder'));
        [$program, $why] = Helper::of($server, 'sizes');
        if ($program !== null && Hidden::byEgg($server) && $program->whyNot('sizes_hidden') !== null) {
            // This program adds up everything. A sum with hidden files in it would tell that they are there, and how large.
            [$program, $why] = [null, Rules::say('sizes_hidden')];
        }
        if ($program === null) {
            return new JsonResponse(['ready' => false, 'message' => $why]);
        }
        try {
            $sizes = $this->sizes($program, $server, $folder, $request->boolean('again'));
        } catch (LockTimeoutException) {
            abort(429, Rules::say('counting_already'));
        }

        // How much the trash holds may be seen, what is in it not.
        $trash = Extensions::isAvailable('trash');
        $isTrash = fn (array $one): bool => $trash && $folder === '' && $one['name'] === '.trash';
        $inTrash = array_sum(array_column(array_filter($sizes['entries'], $isTrash), 'files'));
        $entries = array_values(array_filter($sizes['entries'], fn (array $one): bool => $isTrash($one) || ! $hidden->has(Path::join($folder, (string) $one['name']), (bool) $one['folder'])));
        $biggest = array_filter($sizes['biggest'], fn (array $one): bool => ! $hidden->has((string) $one[0]));

        return new JsonResponse([
            'ready' => true,
            'folder' => $folder,
            'size' => $sizes['size'],
            'entries' => array_map(fn (array $one): array => ['name' => $one['name'], 'folder' => $one['folder'], 'size' => $one['size'], 'trash' => $isTrash($one)], array_slice($entries, 0, self::ROWS)),
            'more' => $sizes['more'] || count($entries) > self::ROWS,
            'early' => $sizes['early'],
            'biggest' => array_slice(array_map(fn (array $one): array => ['path' => $one[0], 'size' => $one[1]], array_values($biggest)), 0, 50),
            'files' => max(0, $sizes['seen']['files'] - $inTrash),
            'disk' => $server->disk * 1024 * 1024,
            'at' => $sizes['at'],
        ]);
    }

    /**
     * Counting reads the whole disk of a server, so an answer is good for a minute and only one walk runs at a time.
     *
     * @return array<string, mixed>
     */
    private function sizes(Program $program, Server $server, string $folder, bool $again): array
    {
        // With the rules of the egg in the name: what was counted before one of them changed is not shown any more.
        $key = "filesx.space.$server->id.".sha1($folder."\n".json_encode($server->egg->inherit_file_denylist ?? []));
        $asked = now()->timestamp;
        if (! $again && is_array($known = Cache::get($key))) {
            return $known;
        }

        return Cache::lock("filesx.space.$server->id.lock", 60)->block(10, function () use ($program, $folder, $key, $again, $asked): array {
            // Somebody else may have counted the same while this one waited.
            $known = Cache::get($key);
            if (is_array($known) && (! $again || $known['began'] >= $asked)) {
                return $known;
            }
            $began = now()->timestamp;
            $sizes = $program->sizes($folder, 100, 40) + ['at' => now()->toIso8601String(), 'began' => $began];
            Cache::put($key, $sizes, 60);

            return $sizes;
        });
    }
}
