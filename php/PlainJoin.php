<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Support\Facades\Cache;
use Psr\Http\Message\StreamInterface;
use Pterodactyl\Facades\Daemon;
use Pterodactyl\Services\Daemon\DaemonConnection;
use Throwable;

/**
 * One file out of its pieces with nothing but Wings: they are read through it and written back through it as one. Every byte passes the panel
 * twice, so it is only for files up to a size the administrator chose, and one at a time in the whole panel.
 */
final class PlainJoin
{
    /** Without a sign of life for so long it is over, whatever happened to it. */
    public const int SILENT = 90;

    /** Whether another one is on its way right now, in the whole panel. */
    public static function runs(Upload $but): bool
    {
        return Upload::query()->where('state', 'joining')->whereNull('job')->whereKeyNot($but->id)->get()->contains(fn (Upload $one): bool => self::alive($one));
    }

    public static function alive(Upload $upload): bool
    {
        return (self::sign($upload)['at'] ?? 0) > time() - self::SILENT;
    }

    /** @return array{done: int, at: int}|null */
    public static function sign(Upload $upload): ?array
    {
        return Cache::get("filesx.join.$upload->id");
    }

    public static function begin(Upload $upload): void
    {
        Cache::put("filesx.join.$upload->id", ['done' => 0, 'at' => time()], 3600);
    }

    /** Beside its place, so that a half file never stands there under its name. Cut like that it is still a name. */
    private static function beside(Upload $upload): string
    {
        return '.'.mb_strcut(Path::name($upload->path), 0, 180).'.files-part';
    }

    /**
     * After a process that ended without a word: the file that had stepped aside goes back, if its place is free (Wings renames over nothing), and
     * what was half written goes, here or by the program of Node (`part_name` there).
     */
    public static function recover(Upload $upload, float $until = INF): void
    {
        // Somebody else puts a file of this name together right now: then it is theirs.
        if (Upload::query()->where(['server_id' => $upload->server_id, 'place' => $upload->place, 'state' => 'joining'])->whereKeyNot($upload->id)->exists()) {
            return;
        }
        $files = Daemon::server($upload->server)->files();
        $folder = '/'.Path::parent($upload->path);
        $name = Path::name($upload->path);
        Upload::inTime($until);
        rescue(fn () => $files->renameFiles($folder, [['from' => self::beside($upload).'.before', 'to' => $name]]), report: false);
        Upload::inTime($until);
        rescue(fn () => $files->deleteFiles($folder, [self::beside($upload), '.'.mb_strcut($name, 0, 230).'.byteprint-part']), report: false);
    }

    public static function run(Upload $upload): void
    {
        ignore_user_abort(true);
        set_time_limit(0);
        $server = $upload->server;
        $name = Path::name($upload->path);
        $folder = Path::parent($upload->path);
        $beside = Path::join($folder, self::beside($upload));
        $files = Daemon::server($server)->files();
        $before = Path::name($beside).'.before';
        $written = $moved = false;
        // An earlier try may have been cut off.
        self::recover($upload);
        try {
            $sums = $upload->sums();
            $pieces = array_map(fn (int $number): array => ['size' => $upload->sizeOf($number), 'sum' => $sums[$number] ?? ''], range(0, $upload->count() - 1));
            $connection = DaemonConnection::forNode($server->node);
            $open = fn (int $number): StreamInterface => $connection->request('GET', "/api/servers/$server->uuid/files/contents", [
                'query' => ['file' => '/'.$upload->folder().'/'.Upload::name($number)],
                'stream' => true,
                'timeout' => 0,
                'read_timeout' => 60,
            ])->toPsrResponse()->getBody();
            $last = 0;
            $told = function (int $done) use ($upload, &$last): void {
                if (time() === $last) {
                    return;
                }
                $last = time();
                Cache::put("filesx.join.$upload->id", ['done' => $done, 'at' => $last], 3600);
            };
            $written = true;
            $connection->request('POST', "/api/servers/$server->uuid/files/write", ['query' => ['file' => '/'.$beside], 'body' => new Chain($pieces, $open, $told), 'timeout' => 0]);
            if (($there = NodeFile::entry($server, $upload->path)) !== null) {
                if (! $upload->replace || ! ($there['file'] ?? false)) {
                    throw new Refused(Rules::say('large_there'));
                }
                // Wings puts nothing in the place of a file that is there. So the old one steps aside until the new one stands.
                $files->renameFiles('/'.$folder, [['from' => $name, 'to' => $before]]);
                $moved = true;
            }
            $files->renameFiles('/'.$folder, [['from' => Path::name($beside), 'to' => $name]]);
            // Wings says nothing when there was nothing to rename.
            if ((int) (NodeFile::entry($server, $upload->path)['size'] ?? -1) !== $upload->size) {
                throw new \RuntimeException('The file does not stand in its place.');
            }
            $written = false;
            if ($moved) {
                $moved = false;
                rescue(fn () => $files->deleteFiles('/'.$folder, [$before]), report: false);
            }
            LargeController::finished($upload);
        } catch (Throwable $problem) {
            if ($moved) {
                // Back to where it was, if its place is free.
                rescue(fn () => $files->renameFiles('/'.$folder, [['from' => $before, 'to' => $name]]));
            }
            if ($written) {
                rescue(fn () => $files->deleteFiles('/'.$folder, [Path::name($beside)]), report: false);
            }
            if (! $problem instanceof Refused) {
                report($problem);
            }
            $upload->update(['state' => 'failed', 'problem' => $problem instanceof Refused ? $problem->getMessage() : Rules::say('large_failed')]);
        } finally {
            Cache::forget("filesx.join.$upload->id");
        }
    }
}
