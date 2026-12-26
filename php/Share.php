<?php

declare(strict_types=1);

namespace Files;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Pterodactyl\Exceptions\Http\Server\ServerStateConflictException;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;

/**
 * A link to one file, for people without an account. It is as good as the person who made it: without the right to read that file, the link
 * brings nothing any more.
 *
 * @property int $id
 * @property int $server_id
 * @property int $user_id
 * @property string $path
 * @property string $mark
 * @property int $most
 * @property int $used
 * @property CarbonImmutable $until
 * @property CarbonImmutable|null $last_at
 * @property CarbonImmutable $created_at
 * @property User|null $user
 * @property Server|null $server
 */
final class Share extends Model
{
    public const ?string UPDATED_AT = null;

    protected $table = 'filesx_shares';

    protected $guarded = [];

    protected $hidden = ['mark'];

    protected function casts(): array
    {
        return ['most' => 'integer', 'used' => 'integer', 'until' => 'immutable_datetime', 'last_at' => 'immutable_datetime', 'created_at' => 'immutable_datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Server, $this> */
    public function server(): BelongsTo
    {
        return $this->belongsTo(Server::class);
    }

    public static function mark(string $key): string
    {
        return hash('sha256', $key);
    }

    /** @return Builder<self> */
    public static function open(): Builder
    {
        return self::query()->where('until', '>', now())->whereColumn('used', '<', 'most');
    }

    public static function at(string $key): ?self
    {
        if (preg_match('~^[A-Za-z0-9]{43}$~D', $key) !== 1) {
            return null;
        }
        $share = self::open()->with(['user', 'server.node', 'server.egg'])->where('mark', self::mark($key))->first();

        return $share?->allowed() ? $share : null;
    }

    /** Asked anew each time: rights, the switches of the panel, the egg and the state of the server can have changed. */
    private function allowed(): bool
    {
        if ($this->user === null || $this->server === null || ! self::may($this->user, $this->server) || Hidden::of($this->server)->has($this->path)) {
            return false;
        }
        try {
            $this->server->validateCurrentState();
        } catch (ServerStateConflictException) {
            return false;
        }

        return true;
    }

    public static function may(User $user, Server $server): bool
    {
        return Rules::covers('share', $server) && $user->can('ext.files.share', $server) && $user->can('file.read-content', $server);
    }

    /** Takes one of its downloads, or says that there is none left. Two at the same moment never get the same last one. */
    public function take(): bool
    {
        return self::open()->whereKey($this->id)->toBase()->update(['used' => $this->getConnection()->raw('used + 1'), 'last_at' => now()]) === 1;
    }

    /** @return array<string, mixed> */
    public function shown(): array
    {
        return ['id' => $this->id, 'path' => $this->path, 'by' => $this->user?->username, 'most' => $this->most, 'used' => $this->used, 'until' => $this->until->toIso8601String(), 'last' => $this->last_at?->toIso8601String(), 'at' => $this->created_at->toIso8601String()];
    }
}
