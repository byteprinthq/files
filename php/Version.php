<?php

declare(strict_types=1);

namespace Files;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;

/**
 * A file as it was before somebody saved it in the panel. Packed and encrypted: settings files hold passwords.
 *
 * @property int $id
 * @property int $server_id
 * @property int|null $user_id who saved over it
 * @property string $path
 * @property string $place
 * @property int $size
 * @property int $room
 * @property string $body
 * @property CarbonImmutable $created_at
 * @property CarbonImmutable|null $until the end the plan of the server gave it when it was made
 * @property User|null $user
 */
final class Version extends Model
{
    public const ?string UPDATED_AT = null;

    protected $table = 'filesx_versions';

    protected $guarded = [];

    protected $hidden = ['body'];

    protected function casts(): array
    {
        return ['body' => 'encrypted', 'size' => 'integer', 'room' => 'integer', 'created_at' => 'immutable_datetime', 'until' => 'immutable_datetime'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return Builder<self> */
    public static function in(Server $server): Builder
    {
        return self::query()->where('server_id', $server->id);
    }

    /** Text as far as a person can compare it: nothing with zero bytes in it. */
    public static function isText(string $bytes): bool
    {
        return ! str_contains($bytes, "\0");
    }

    public static function keep(Server $server, ?User $user, string $path, string $bytes): void
    {
        $body = base64_encode((string) gzdeflate($bytes, 6));
        $version = new self(['server_id' => $server->id, 'user_id' => $user?->id, 'path' => $path, 'place' => sha1($path), 'size' => strlen($bytes), 'body' => $body]);
        $version->room = strlen($version->getAttributes()['body']);
        // Fixed now: a plan that is shortened later takes nothing away from versions that are kept already.
        $version->until = ($days = Rules::planDays($server)) > 0 ? now()->addDays($days) : null;
        $version->save();
        self::tidy($server, $path);
    }

    /** Keeps to the limits: so many of one file, so much for one server. The oldest go first, the one just kept stays. */
    public static function tidy(Server $server, string $path): void
    {
        $old = self::in($server)->where('place', sha1($path))->orderByDesc('id')->skip(max(1, Rules::number('versions_count')))->take(1000)->pluck('id');
        self::query()->whereIn('id', $old)->delete();

        $most = Rules::number('versions_megabytes') * 1024 * 1024;
        if ((int) self::in($server)->sum('room') <= $most) {
            return;
        }
        $sum = 0;
        $gone = [];
        foreach (self::in($server)->orderByDesc('id')->toBase()->get(['id', 'room']) as $n => $one) {
            $sum += (int) $one->room;
            if ($n > 0 && $sum > $most) {
                $gone[] = $one->id;
            }
        }
        foreach (array_chunk($gone, 1000) as $some) {
            self::query()->whereIn('id', $some)->delete();
        }
    }

    /** What was kept, or a refusal when it cannot be read any more. Never something else: it may be written over a file. */
    public function bytes(): string
    {
        try {
            $bytes = @gzinflate((string) base64_decode($this->body, true));
        } catch (DecryptException) {
            $bytes = false;
        }
        abort_if($bytes === false || strlen($bytes) !== $this->size, 422, Rules::say('version_damaged'));

        return $bytes;
    }

    /** @return array<string, mixed> */
    public function shown(): array
    {
        return ['id' => $this->id, 'path' => $this->path, 'size' => $this->size, 'by' => $this->user?->username, 'at' => $this->created_at->toIso8601String()];
    }
}
