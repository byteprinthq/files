<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Server;

/**
 * What time makes useless. Earlier versions and ended links are only rows of our own: they go inside the planner of the panel, where a long work would
 * hold up everybody else's, so it asks first whether there is anything, stops after some seconds and goes on the next time. Uploads nobody came back
 * for lie on the nodes: they are left to the queue (ClearUploads).
 */
final class Tidy
{
    private const int SECONDS = 5;

    private const int ROWS = 1000;

    /** Everything was looked through for versions of files an egg hides since. Not again before this is gone. */
    private const string REST = 'filesx.tidy.rest';

    private const string CURSOR = 'filesx.tidy.server';

    /** Whether anything has to go. An error in here would end the planner for everybody, so it is a no. */
    public static function waits(): bool
    {
        return rescue(fn (): bool => self::stale()->exists() || self::shares()->exists() || array_any(self::versions(), fn (Builder $old): bool => $old->exists()) || self::mayHide(), false);
    }

    /** One piece of the work for the planner. */
    public static function piece(): void
    {
        self::run(self::SECONDS);
        if (self::stale()->exists()) {
            ClearUploads::dispatch();
        }
    }

    /** Asks no node. @return int how many went */
    public static function run(int $seconds): int
    {
        $until = microtime(true) + $seconds;
        $gone = 0;
        foreach ([...self::versions(), self::shares()] as $old) {
            do {
                $some = (clone $old)->limit(self::ROWS)->delete();
                $gone += $some;
            } while ($some === self::ROWS && microtime(true) < $until);
        }

        return $gone + self::hidden($until);
    }

    /** Everything is looked through again at once, also when that was done a moment ago. */
    public static function anew(): void
    {
        Cache::forget(self::REST);
        Cache::forget(self::CURSOR);
    }

    /** @return list<Builder<Version>> */
    private static function versions(): array
    {
        $days = Rules::number('versions_days');

        return [...($days > 0 ? [Version::query()->where('created_at', '<', now()->subDays($days))] : []), Version::query()->where('until', '<', now())];
    }

    /** @return Builder<Share> */
    private static function shares(): Builder
    {
        return Share::query()->where('until', '<', now()->subDays(7));
    }

    /** @return Builder<Upload> */
    private static function stale(): Builder
    {
        return Upload::query()->where(fn (Builder $query) => $query->where('updated_at', '<', now()->subHours(self::hours()))->orWhere('state', 'ended'));
    }

    private static function hours(): int
    {
        return max(1, Rules::number('large_hours'));
    }

    private static function mayHide(): bool
    {
        return ! Cache::has(self::REST) && Version::query()->exists() && Egg::query()->whereNotNull('file_denylist')->whereNotIn('file_denylist', ['[]', 'null', ''])->exists();
    }

    /** Versions from the time before an egg began to hide a file. */
    private static function hidden(float $until): int
    {
        if (! self::mayHide()) {
            return 0;
        }
        $gone = 0;
        foreach (Server::query()->where('id', '>', (int) Cache::get(self::CURSOR, 0))->whereIn('id', Version::query()->select('server_id'))->with('egg')->lazyById(100) as $server) {
            if (microtime(true) > $until) {
                return $gone;
            }
            if (Hidden::byEgg($server)) {
                $hidden = Hidden::of($server);
                foreach (Version::in($server)->toBase()->groupBy('place')->selectRaw('place, min(path) as path')->get() as $one) {
                    $gone += $hidden->has((string) $one->path) ? Version::in($server)->where('place', $one->place)->delete() : 0;
                }
            }
            Cache::put(self::CURSOR, $server->id, 86_400);
        }
        Cache::forget(self::CURSOR);
        Cache::put(self::REST, true, 82_800);

        return $gone;
    }

    /** Uploads nobody came back for. Their pieces take space of the server, so they go before the line does. No question to a node after $until. */
    public static function uploads(float $until): int
    {
        $gone = 0;
        $away = [];
        foreach (self::stale()->with(['server.node', 'user'])->orderBy('updated_at')->limit(100)->get() as $upload) {
            if (microtime(true) > $until) {
                break;
            }
            $node = $upload->server->node_id;
            $done = ! isset($away[$node]) && rescue(function () use ($upload, $until): bool {
                // One that is being put together right now is in use, however old it is.
                if ($upload->state === 'joining' && LargeController::look($upload) !== true && $upload->refresh()->state === 'joining') {
                    return false;
                }
                if (Upload::query()->whereKey($upload->id)->exists()) {
                    $upload->drop($until);
                }

                return true;
            }, function () use (&$away, $node): bool {
                $away[$node] = true;

                return false;
            }, false);
            if ($done) {
                $gone++;
            } else {
                // Again in an hour, and behind the others: a node that is away must not keep them waiting.
                Upload::query()->whereKey($upload->id)->toBase()->update(['updated_at' => now()->subHours(self::hours() - 1)]);
            }
        }

        return $gone;
    }
}
