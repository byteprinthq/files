<?php

declare(strict_types=1);

namespace Files;

use Pterodactyl\Contracts\Files\ListsDirectories;
use Pterodactyl\Contracts\Files\RenamesFiles;
use Pterodactyl\Models\Server;
use Throwable;

/** A file that gets another name in the panel takes its earlier versions with it. */
final readonly class MovesVersions implements RenamesFiles
{
    public function __construct(private RenamesFiles $inner) {}

    public function rename(Server $server, ?string $root, array $files): void
    {
        $pairs = [];
        foreach (array_slice($files, 0, 500) as $file) {
            if (is_array($file) && is_string($file['from'] ?? null) && is_string($file['to'] ?? null)) {
                $pairs[] = [Path::clean($root ?? '', $file['from']), Path::clean($root ?? '', $file['to'])];
            }
        }
        // Only what has versions is looked at, so most renames cost nothing more than before.
        $pairs = rescue(fn (): array => self::concerned($server, $pairs), []);
        $before = self::there($server, $pairs);
        try {
            $this->inner->rename($server, $root, $files);
        } catch (Throwable $problem) {
            // Wings renames them side by side and stops at the first that fails. The others may have moved already.
            $after = self::there($server, $pairs);
            rescue(fn () => self::move($server, self::moved($pairs, $before, $after)));
            throw $problem;
        }
        // Wings is silent about a file that was not there. Its name may belong to another file by now.
        rescue(fn () => self::move($server, array_values(array_filter($pairs, fn (array $pair): bool => $before[$pair[0]] ?? true))));
    }

    /**
     * Which ones have really moved, as far as that can be seen.
     *
     * @param  list<array{string, string}>  $pairs
     * @param  array<string, bool>  $before
     * @param  array<string, bool>  $after
     * @return list<array{string, string}>
     */
    public static function moved(array $pairs, array $before, array $after): array
    {
        return array_values(array_filter($pairs, fn (array $pair): bool => ($before[$pair[0]] ?? false) && ($after[$pair[1]] ?? false)
            && (! ($after[$pair[0]] ?? true) || ! ($before[$pair[1]] ?? true))));
    }

    /**
     * All at once: with "a to b" and "b to c" in one go, nothing may be moved twice.
     *
     * @param  list<array{string, string}>  $pairs
     */
    public static function move(Server $server, array $pairs): void
    {
        $moves = [];
        foreach ($pairs === [] ? [] : self::paths($server) as $path) {
            foreach ($pairs as [$from, $to]) {
                if (self::lies($path, $from)) {
                    $moves[] = [Version::in($server)->where('place', sha1($path))->pluck('id'), $to.substr($path, strlen($from))];
                    break;
                }
            }
        }
        foreach ($moves as [$ids, $path]) {
            foreach ($ids->chunk(1000) as $some) {
                Version::query()->whereIn('id', $some)->update(['path' => $path, 'place' => sha1($path)]);
            }
        }
    }

    /**
     * @param  list<array{string, string}>  $pairs
     * @return list<array{string, string}>
     */
    private static function concerned(Server $server, array $pairs): array
    {
        $pairs = array_filter($pairs, fn (array $pair): bool => $pair[0] !== '' && $pair[1] !== '' && $pair[0] !== $pair[1]);
        $paths = $pairs === [] ? [] : self::paths($server);

        return array_values(array_filter($pairs, fn (array $pair): bool => array_any($paths, fn (string $path): bool => self::lies($path, $pair[0]))));
    }

    /** The file itself, or inside the folder. Compared letter by letter: "Logs" is not "logs", whatever the database thinks. */
    private static function lies(string $path, string $from): bool
    {
        return $path === $from || str_starts_with($path, "$from/");
    }

    /** @return list<string> */
    private static function paths(Server $server): array
    {
        return array_values(array_map(strval(...), Version::in($server)->toBase()->groupBy('place')->selectRaw('min(path) as path')->pluck('path')->all()));
    }

    /**
     * Which of the names exist now. Nothing is said about a folder that cannot be listed.
     *
     * @param  list<array{string, string}>  $pairs
     * @return array<string, bool>
     */
    private static function there(Server $server, array $pairs): array
    {
        $there = $folders = [];
        foreach (array_unique(array_merge(...$pairs)) as $path) {
            $folder = Path::parent($path);
            try {
                $folders[$folder] ??= array_flip(array_map(fn (array $one): string => (string) ($one['name'] ?? ''), app(ListsDirectories::class)->list($server, '/'.$folder)));
                $there[$path] = isset($folders[$folder][Path::name($path)]);
            } catch (Throwable) {
            }
        }

        return $there;
    }
}
