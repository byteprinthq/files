<?php

declare(strict_types=1);

namespace Files;

use Closure;
use Pterodactyl\Facades\Extensions;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;
use Pterodactyl\Services\Extensions\ExtensionSettingDefinition as Setting;

/** What the owner of the panel decided, and what a person may do. */
final class Rules
{
    /** Rights of this extension. Each one also needs the panel's own right for the same thing. */
    public const array RIGHTS = ['search', 'space', 'pull', 'versions', 'share'];

    private const array PARTS = ['search', 'space', 'pull', 'versions', 'helps', 'desk', 'open', 'tail', 'large', 'share'];

    /** @var array<string, mixed> */
    private const array DEFAULTS = [
        'search_on' => true, 'search_eggs' => [], 'search_hits' => 500, 'search_seconds' => 20, 'search_folders' => 300,
        'space_on' => true, 'space_eggs' => [],
        'pull_on' => true, 'pull_eggs' => [], 'pull_megabytes' => 2048, 'pull_hosts' => [],
        'versions_on' => true, 'versions_eggs' => [], 'versions_count' => 20, 'versions_kilobytes' => 1024, 'versions_megabytes' => 20, 'versions_days' => 30,
        'desk_on' => true, 'desk_eggs' => [],
        'open_on' => true, 'open_eggs' => [], 'open_megabytes' => 128,
        'tail_on' => true, 'tail_eggs' => [], 'tail_megabytes' => 1024,
        'large_on' => true, 'large_eggs' => [], 'large_megabytes' => 0, 'large_plain' => 1024, 'large_hours' => 48,
        // The only part that lets somebody without an account have a file: the owner of the panel has to want it.
        'share_on' => false, 'share_eggs' => [], 'share_days' => 30, 'share_count' => 50,
        'helps_on' => true, 'helps_eggs' => [], 'preview_on' => true, 'preview_megabytes' => 8, 'check_on' => true, 'templates' => Templates::FIRST,
    ];

    /** @return list<Setting> */
    public static function form(): array
    {
        $say = fn (string $key): string => (string) trans("ext-files::settings.$key");
        $make = fn (string $part, string $key, array $rules): Setting => Setting::make($key, $key, self::DEFAULTS[$key], $rules)->label($say($key))->help($say("{$key}_help"))->tab($say("tab_$part"));
        $number = fn (string $part, string $key, int $least, int $most): Setting => $make($part, $key, ['integer', "min:$least", "max:$most"])->field('number');
        $eggs = function (string $part) use ($make, $say): Setting {
            $known = function (string $field, mixed $value, Closure $fail) use ($say): void {
                if (is_string($value) && trim($value) !== '' && ! Egg::query()->where('name', trim($value))->exists()) {
                    $fail(str_replace(':name', $value, $say('eggs_unknown')));
                }
            };

            return $make($part, "{$part}_eggs", ['array'])->label($say('eggs'))->help($say('eggs_help'))->list(['max:191', $known], 100);
        };
        $on = fn (string $part, string $key): Setting => $make($part, $key, ['boolean'])->field('toggle');

        return [
            $on('desk', 'desk_on'),
            $eggs('desk'),
            $on('open', 'open_on'),
            $number('open', 'open_megabytes', 1, 1024),
            $eggs('open'),
            $on('tail', 'tail_on'),
            $number('tail', 'tail_megabytes', 1, 20_000),
            $eggs('tail'),
            $on('large', 'large_on'),
            $number('large', 'large_megabytes', 0, 1_000_000),
            $number('large', 'large_plain', 0, 20_000),
            $number('large', 'large_hours', 1, 720),
            $eggs('large'),
            $on('share', 'share_on'),
            $number('share', 'share_days', 1, 365),
            $number('share', 'share_count', 1, 1000),
            $eggs('share'),
            $on('search', 'search_on'),
            $number('search', 'search_hits', 50, 5000),
            $number('search', 'search_seconds', 3, 45),
            $number('search', 'search_folders', 10, 3000),
            $eggs('search'),
            $on('space', 'space_on'),
            $eggs('space'),
            $on('pull', 'pull_on'),
            $number('pull', 'pull_megabytes', 0, 10_000_000),
            $make('pull', 'pull_hosts', ['array'])->list(['max:253', 'regex:/^(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i'], 200),
            $eggs('pull'),
            $on('versions', 'versions_on'),
            $number('versions', 'versions_count', 1, 500),
            $number('versions', 'versions_kilobytes', 1, 4096),
            $number('versions', 'versions_megabytes', 1, 10_000),
            $number('versions', 'versions_days', 0, 3650),
            $eggs('versions'),
            $on('helps', 'helps_on'),
            $on('helps', 'check_on'),
            $on('helps', 'preview_on'),
            $number('helps', 'preview_megabytes', 1, 32),
            $make('helps', 'templates', ['nullable', 'string'])->textarea(20_000),
            $eggs('helps'),
        ];
    }

    public static function get(string $key): mixed
    {
        return Extensions::settings('files')->get($key, self::DEFAULTS[$key]) ?? self::DEFAULTS[$key];
    }

    public static function number(string $key): int
    {
        return max(0, (int) self::get($key));
    }

    /** The largest file that may be fetched to this server, in MB: the stricter of the panel's setting and the plan. 0: no limit. */
    public static function pullMegabytes(Server $server): int
    {
        return self::stricter(self::number('pull_megabytes'), (int) Allowed::limit($server, 'pull_size', 0));
    }

    /** For how many days a version made on this server now is kept. 0: no limit of days. */
    public static function versionDays(Server $server): int
    {
        return self::stricter(self::number('versions_days'), self::planDays($server));
    }

    /** The days the plan of this server gives a version. 0: it sets none. */
    public static function planDays(Server $server): int
    {
        return max(0, (int) Allowed::limit($server, 'version_days', 0));
    }

    /** 0 stands for "no limit" in both. */
    private static function stricter(int $one, int $other): int
    {
        return $one > 0 && $other > 0 ? min($one, $other) : max($one, $other);
    }

    /** Whether a part is switched on for this server. */
    public static function covers(string $part, Server $server): bool
    {
        if (! Allowed::open($server) || ! in_array($part, (array) Allowed::limit($server, 'parts', self::PARTS), true) || ! self::get("{$part}_on")) {
            return false;
        }
        $off = array_map(fn (mixed $name): string => mb_strtolower(trim((string) $name)), (array) self::get("{$part}_eggs"));

        return $off === [] || ! in_array(mb_strtolower((string) $server->egg?->name), $off, true);
    }

    /**
     * Lets a person through who may do this, and stops everybody else.
     *
     * @param  string  ...$rights  the panel's own rights for the same thing, all of them needed
     */
    public static function need(User $user, Server $server, string $part, string ...$rights): void
    {
        $own = in_array($part, self::RIGHTS, true) ? ["ext.files.$part"] : [];
        abort_unless(array_all([...$own, ...$rights], fn (string $right): bool => $user->can($right, $server)), 403, self::say('not_allowed'));
        abort_unless(self::covers($part, $server), 403, self::say('switched_off'));
    }

    /** @return array<string, bool> what the page may show this person */
    public static function parts(User $user, Server $server): array
    {
        $rights = ['search' => 'file.read', 'space' => 'file.read', 'pull' => 'file.create', 'versions' => 'file.read-content', 'helps' => 'file.read', 'desk' => 'file.read', 'open' => 'file.read-content', 'tail' => 'file.read-content', 'large' => 'file.create', 'share' => 'file.read-content'];
        $parts = [];
        foreach (self::PARTS as $part) {
            $parts[$part] = self::covers($part, $server) && $user->can($rights[$part], $server) && (! in_array($part, self::RIGHTS, true) || $user->can("ext.files.$part", $server));
        }
        $parts['pull'] = $parts['pull'] && $user->can('file.update', $server);
        $parts['preview'] = $parts['helps'] && self::get('preview_on') && $user->can('file.read-content', $server);
        $parts['check'] = $parts['helps'] && (bool) self::get('check_on');

        return $parts;
    }

    /** @param array<string, string|int> $values */
    public static function say(string $key, array $values = []): string
    {
        return (string) trans("ext-files::server.$key", $values);
    }
}
