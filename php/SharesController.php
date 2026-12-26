<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;

/** Links to single files. Whoever may make one sees all of the server, and can end them. */
final class SharesController
{
    /** Open ones on one server. */
    private const int AT_ONCE = 50;

    public function index(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'share', 'file.read-content');

        return new JsonResponse([
            'days' => Rules::number('share_days'),
            'count' => Rules::number('share_count'),
            'shares' => Share::open()->with('user')->where('server_id', $server->id)->latest('id')->get()->map(fn (Share $share): array => $share->shown())->values(),
        ]);
    }

    public function store(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'share', 'file.read-content');
        $server->validateCurrentState();
        $request->validate([
            'file' => ['required', 'string', 'max:2048'],
            'hours' => ['required', 'integer', 'min:1', 'max:'.Rules::number('share_days') * 24],
            'most' => ['required', 'integer', 'min:1', 'max:'.Rules::number('share_count')],
        ]);
        $path = Path::clean((string) $request->input('file'));
        abort_if($path === '' || Hidden::of($server)->has($path), 404, Rules::say('no_file'));
        abort_if(NodeFile::size($server, $path) === null, 404, Rules::say('no_file'));
        // Said once and never again: here is only a mark of it.
        $key = Str::random(43);
        $share = Cache::lock("filesx.shares.$server->id", 10)->block(5, function () use ($request, $server, $path, $key): Share {
            abort_if(Share::open()->where('server_id', $server->id)->count() >= self::AT_ONCE, 422, Rules::say('share_many', ['count' => self::AT_ONCE]));

            return Share::query()->create([
                'server_id' => $server->id, 'user_id' => $request->user()->id, 'path' => $path, 'mark' => Share::mark($key),
                'most' => $request->integer('most'), 'used' => 0, 'until' => now()->addHours($request->integer('hours')),
            ]);
        });
        Activity::event('server:files.share')->subject($server)->property(['file' => '/'.$path, 'count' => $share->most, 'date' => $share->until->toIso8601String()])->log();

        return new JsonResponse(['address' => url("/extensions/files/$key"), 'share' => $share->shown()], 201);
    }

    public function destroy(Request $request, Server $server, int $id): JsonResponse
    {
        // Ending one is possible for whoever may make one, also while the part is switched off for this server.
        abort_unless($request->user()->can('ext.files.share', $server) && $request->user()->can('file.read-content', $server), 403, Rules::say('not_allowed'));
        $share = Share::query()->where('server_id', $server->id)->find($id) ?? abort(404, Rules::say('share_gone'));
        $share->delete();
        Activity::event('server:files.unshare')->subject($server)->property(['file' => '/'.$share->path])->log();

        return new JsonResponse(null, 204);
    }
}
