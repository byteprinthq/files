<?php

declare(strict_types=1);

namespace Files;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Facades\Daemon;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;
use RuntimeException;

/**
 * A large file on its way, in pieces. They lie in a folder of the server that belongs to this upload alone, so they count for its disk and can be
 * seen there.
 *
 * @property string $id
 * @property int $server_id
 * @property int|null $user_id
 * @property string $path
 * @property string $place
 * @property int $size
 * @property int|null $modified
 * @property int $piece bytes of each piece but the last
 * @property bool $replace
 * @property string $state
 * @property string|null $job
 * @property string|null $problem
 * @property CarbonImmutable $updated_at
 * @property Server $server
 * @property User|null $user
 */
final class Upload extends Model
{
    use HasUuids;

    /** Other extensions leave this folder alone; see the README. */
    public const string PLACE = '.files-uploads';

    protected $table = 'filesx_uploads';

    protected $guarded = [];

    protected function casts(): array
    {
        return ['size' => 'integer', 'modified' => 'integer', 'piece' => 'integer', 'replace' => 'boolean', 'updated_at' => 'immutable_datetime'];
    }

    /** @return BelongsTo<Server, $this> */
    public function server(): BelongsTo
    {
        return $this->belongsTo(Server::class);
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return Builder<self> */
    public static function of(Server $server, User $user): Builder
    {
        return self::query()->where('server_id', $server->id)->where('user_id', $user->id);
    }

    public function folder(): string
    {
        return self::PLACE.'/'.$this->id;
    }

    public function count(): int
    {
        return max(1, (int) ceil($this->size / $this->piece));
    }

    public static function name(int $number): string
    {
        return str_pad((string) $number, 5, '0', STR_PAD_LEFT);
    }

    /** How many bytes this piece has to have. */
    public function sizeOf(int $number): int
    {
        return min($this->piece, $this->size - $number * $this->piece);
    }

    /** @return array<int, string> the sums that were told, by number */
    public function sums(): array
    {
        return DB::table('filesx_pieces')->where('upload_id', $this->id)->orderBy('number')->pluck('sum', 'number')->all();
    }

    public function told(int $number, string $sum): void
    {
        DB::table('filesx_pieces')->updateOrInsert(['upload_id' => $this->id, 'number' => $number], ['sum' => $sum]);
        $this->touch();
    }

    /**
     * What is really there: a piece whose sum was told and that lies there in its full size. One that broke off in the middle is neither.
     *
     * @return array<int, string> sum by number
     */
    public function there(): array
    {
        $sums = $this->sums();
        if ($sums === []) {
            return [];
        }
        try {
            $sizes = array_column(app(Folders::class)->list($this->server, '/'.$this->folder()), 'size', 'name');
        } catch (DaemonConnectionException $problem) {
            // Somebody removed the folder: then it begins anew. Wings says 500 for that, and also for other things, so look.
            if (in_array($problem->getStatusCode(), [404, 500], true) && NodeFile::entry($this->server, $this->folder()) === null) {
                return [];
            }
            throw $problem;
        }

        return array_filter($sums, fn (int $number): bool => ($sizes[self::name($number)] ?? null) === $this->sizeOf($number), ARRAY_FILTER_USE_KEY);
    }

    /**
     * With its pieces. The node may be away: then the line stays, and the hourly work tries again.
     *
     * @param  float  $until  no question to the node after this moment
     */
    public function drop(float $until = INF): void
    {
        self::inTime($until);
        Daemon::server($this->server)->files()->deleteFiles('/'.self::PLACE, [$this->id]);
        // Its last step was begun and never came to its end.
        if ($this->state !== 'ended' && ($this->job !== null || $this->state === 'failed')) {
            PlainJoin::recover($this, $until);
        }
        $server = $this->server;
        $this->delete();
        rescue(function () use ($server, $until): void {
            self::inTime($until);
            // Pieces that were still on their way when their upload was removed. Whatever else somebody put there stays, with the folder.
            $names = array_column(app(Folders::class)->list($server, '/'.self::PLACE), 'name');
            $known = self::query()->where('server_id', $server->id)->pluck('id')->all();
            $stray = array_values(array_filter($names, fn (mixed $name): bool => Str::isUuid($name) && ! in_array($name, $known, true)));
            if ($stray !== []) {
                self::inTime($until);
                Daemon::server($server)->files()->deleteFiles('/'.self::PLACE, $stray);
            }
            // Nobody else has begun one in the meantime: its first piece may be on its way.
            if (count($names) === count($stray) && $known === []) {
                self::inTime($until);
                Daemon::server($server)->files()->deleteFiles('/', [self::PLACE]);
            }
        }, report: false);
    }

    /** Before each question to a node by work that must not go on for long. */
    public static function inTime(float $until): void
    {
        if (microtime(true) > $until) {
            throw new RuntimeException('No time left for this node.');
        }
    }
}
