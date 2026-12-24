<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Pterodactyl\Contracts\Files\WritesFileContents;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;

final class VersionsController
{
    private const int PAGE = 50;

    /** The files that have earlier versions, or the versions of one of them. */
    public function index(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'versions', 'file.read-content');
        $request->validate(['file' => ['nullable', 'string', 'max:2048'], 'search' => ['nullable', 'string', 'max:200'], 'page' => ['nullable', 'integer', 'min:1', 'max:100000']]);
        $hidden = Hidden::of($server);
        $about = ['days' => Rules::versionDays($server), 'count' => Rules::number('versions_count'), 'kilobytes' => Rules::number('versions_kilobytes')];

        if ($request->filled('file')) {
            $path = Path::clean($request->string('file')->toString());
            $all = $hidden->has($path) ? collect() : Version::in($server)->where('place', sha1($path))->with('user:id,username')->orderByDesc('id')->limit(500)->get(['id', 'user_id', 'path', 'size', 'created_at']);

            return new JsonResponse(['versions' => $all->map->shown()->all()] + $about);
        }
        $page = $request->integer('page', 1);
        $search = $request->string('search')->trim()->toString();
        $files = Version::in($server)
            ->when($search !== '', fn ($query) => $query->where('path', 'like', '%'.addcslashes($search, '\\%_').'%'))
            ->toBase()->selectRaw('place, min(path) as path, count(*) as versions, max(created_at) as at, max(id) as newest')
            ->groupBy('place')->orderByDesc('newest')->skip(($page - 1) * self::PAGE)->take(self::PAGE + 1)->get();

        return new JsonResponse([
            'files' => $files->take(self::PAGE)->reject(fn (object $one): bool => $hidden->has((string) $one->path))
                ->map(fn (object $one): array => ['path' => $one->path, 'versions' => (int) $one->versions, 'at' => date('c', (int) strtotime($one->at.' UTC'))])->values()->all(),
            'more' => $files->count() > self::PAGE,
            // Up to here a person has seen the list. "Delete all" goes no further.
            'last' => (int) Version::in($server)->max('id'),
        ] + $about);
    }

    /** One version, and the file as it is now to compare with. */
    public function show(Request $request, Server $server, int $version): JsonResponse
    {
        Rules::need($request->user(), $server, 'versions', 'file.read-content');
        $one = $this->find($server, $version);
        $now = null;
        $why = null;
        if (! $request->boolean('alone')) {
            try {
                $now = NodeFile::read($server, $one->path, 4 * 1024 * 1024);
                $why = $now === null ? 'gone' : (Version::isText($now) ? null : 'not_text');
            } catch (TooBig) {
                $why = 'too_big';
            } catch (DaemonConnectionException) {
                $why = 'offline';
            }
        }
        // The same entry as for opening a file in the editor: this shows what is in it.
        Activity::event('server:file.read')->subject($server)->property('file', '/'.$one->path)->log();

        // Passwords and keys stay sealed. Equal ones have equal seals, so the comparison still tells whether they changed.
        $secrets = new Secrets($server);

        return new JsonResponse(['version' => $one->shown(), 'text' => $secrets->text(self::text($one->bytes())), 'now' => $why === null && $now !== null ? $secrets->text(self::text($now)) : null, 'now_size' => strlen((string) $now), 'why' => $why]);
    }

    public function restore(Request $request, Server $server, int $version, WritesFileContents $files): JsonResponse
    {
        Rules::need($request->user(), $server, 'versions', 'file.read-content', 'file.update');
        $one = $this->find($server, $version);
        // Somebody deleted the file: bringing it back makes a new one, and that is a right of its own.
        try {
            $gone = NodeFile::read($server, $one->path, 0) === null;
        } catch (TooBig) {
            $gone = false;
        }
        abort_if($gone && ! $request->user()->can('file.create', $server), 403, Rules::say('not_allowed'));
        // Goes the same way as saving in the editor, so what is there now becomes a version, too.
        $files->write($server, '/'.$one->path, $one->bytes());
        Activity::event('files:restore')->subject($server)->property(['file' => '/'.$one->path, 'date' => $one->created_at->toDateTimeString()])->log();

        return new JsonResponse(['path' => $one->path]);
    }

    public function destroy(Request $request, Server $server, int $version): JsonResponse
    {
        Rules::need($request->user(), $server, 'versions', 'file.read-content', 'file.delete');
        $one = $this->find($server, $version);
        $one->delete();
        Activity::event('files:forget')->subject($server)->property(['file' => '/'.$one->path, 'date' => $one->created_at->toDateTimeString()])->log();

        return new JsonResponse(null, 204);
    }

    /** All earlier versions of one file, or of the whole server, up to the last one the person was shown. */
    public function clear(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'versions', 'file.read-content', 'file.delete');
        $request->validate(['file' => ['required_without:all', 'prohibits:all', 'string', 'max:2048'], 'all' => ['sometimes', 'accepted'], 'last' => ['required', 'integer', 'min:1']]);
        $path = $request->filled('file') ? Path::clean($request->string('file')->toString()) : null;
        abort_if($path !== null && Hidden::of($server)->has($path), 404, Rules::say('no_file'));
        $gone = Version::in($server)->when($path !== null, fn ($query) => $query->where('place', sha1((string) $path)))->where('id', '<=', $request->integer('last'))->delete();
        if ($gone > 0) {
            Activity::event($path === null ? 'files:clear-all' : 'files:clear')->subject($server)->property($path === null ? [] : ['file' => '/'.$path])->log();
        }

        return new JsonResponse(null, 204);
    }

    private function find(Server $server, int $version): Version
    {
        $one = Version::in($server)->with('user:id,username')->find($version);
        abort_if($one === null || Hidden::of($server)->has($one->path), 404, Rules::say('version_gone'));

        return $one;
    }

    private static function text(string $bytes): string
    {
        return mb_check_encoding($bytes, 'UTF-8') ? $bytes : mb_convert_encoding($bytes, 'UTF-8', 'Windows-1252');
    }
}
