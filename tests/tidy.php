<?php

// The hourly work, in the real planner of a panel. Everything written to the database is rolled back.
// docker cp tests/tidy.php <panel>:/tmp/files-tidy.php && docker exec -u nginx <panel> php /tmp/files-tidy.php
declare(strict_types=1);

use Files\ClearUploads;
use Files\Share;
use Files\Tidy;
use Files\Upload;
use Files\Version;
use Illuminate\Bus\UniqueLock;
use Illuminate\Console\Scheduling\CallbackEvent;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Server;

require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$wrong = $asked = 0;
$is = function (string $what, mixed $want, mixed $got) use (&$wrong, &$asked): void {
    $asked++;
    if ($want !== $got) {
        $wrong++;
        echo "WRONG $what: wanted ", json_encode($want), ', got ', json_encode($got), "\n";
    }
};
$app->make(Kernel::class)->all();
$own = array_values(array_filter($app->make(Schedule::class)->events(), fn ($event): bool => str_contains((string) $event->description.$event->command, 'files:')));
$is('one job', 1, count($own));
$job = $own[0];
$is('inside the planner, no process of its own', [true, false, null], [$job instanceof CallbackEvent, $job->runInBackground, $job->command]);
$is('once an hour, not at the full one', 1, preg_match('~^([1-9]|[1-5]\d) \* \* \* \*$~', $job->expression));
$is('not two at once', true, $job->withoutOverlapping);

$rest = Cache::get('filesx.tidy.rest');
DB::beginTransaction();
try {
    foreach ([Version::class, Share::class, Upload::class] as $kind) {
        $kind::query()->delete();
    }
    Tidy::anew();
    $server = Server::query()->firstOrFail();
    DB::enableQueryLog();
    $is('nothing set up: it does not run', false, $job->filtersPass($app));
    $is('and asks little', true, count(DB::getQueryLog()) <= 8);
    DB::disableQueryLog();

    $upload = fn (array $more = []): Upload => Upload::query()->create($more + ['server_id' => $server->id, 'user_id' => null, 'path' => 'x', 'place' => sha1('x'), 'size' => 1, 'piece' => 1]);
    $young = $upload();
    $share = fn (int $days): Share => Share::query()->create(['server_id' => $server->id, 'user_id' => $server->owner_id, 'path' => 'x', 'mark' => hash('sha256', "$days"), 'most' => 1, 'until' => now()->subDays($days)]);
    $share(1);
    Egg::query()->update(['file_denylist' => '[]']);
    Version::keep($server, null, 'a.txt', 'text');
    $is('young ones: it does not run', false, $job->filtersPass($app));

    $share(8);
    $is('an ended link', true, $job->filtersPass($app));
    Tidy::piece();
    $is('goes, and only that', [1, 1, 1, false], [Share::query()->count(), Upload::query()->count(), Version::query()->count(), Tidy::waits()]);

    Version::query()->update(['until' => now()->subMinute()]);
    $is('an old version', true, Tidy::waits());
    Tidy::piece();
    $is('goes', [0, false], [Version::query()->count(), Tidy::waits()]);

    // More than one step can take.
    $body = Version::query()->getModel()->newInstance(['body' => 'x'])->getAttributes()['body'];
    foreach (range(1, 5) as $n) {
        DB::table('filesx_versions')->insert(array_fill(0, 500, ['server_id' => $server->id, 'path' => 'b', 'place' => sha1('b'), 'size' => 1, 'room' => 1, 'body' => $body, 'created_at' => now(), 'until' => now()->subMinute()]));
    }
    $started = microtime(true);
    Tidy::run(0);
    $is('without time only one step', 1500, Version::query()->count());
    $is('the rest waits for the next time', true, Tidy::waits());
    Tidy::piece();
    $is('then all', 0, Version::query()->count());

    $server->egg->update(['file_denylist' => ['secret/']]);
    Version::keep($server, null, 'secret/a.txt', 'text');
    Version::keep($server, null, 'open.txt', 'text');
    $is('an egg hides something', true, Tidy::waits());
    Tidy::piece();
    $is('its versions go, once a day', [['open.txt'], false], [Version::query()->pluck('path')->all(), Tidy::waits()]);

    // Uploads lie on the nodes: the planner only makes one job of it, and asks no node.
    (new UniqueLock(Cache::store()))->release(new ClearUploads);
    Bus::fake();
    Http::fake(fn () => throw new RuntimeException('The planner asked a node.'));
    $young->delete();
    $is('young or nothing: no job', false, $job->filtersPass($app));
    Tidy::piece();
    $is('none was made', 0, Bus::dispatched(ClearUploads::class)->count());
    $old = function (Upload $one): Upload {
        Upload::query()->whereKey($one->id)->toBase()->update(['updated_at' => now()->subYear()]);

        return $one;
    };
    [$first, $second] = [$old($upload(['state' => 'failed'])), $old($upload())];
    $is('an old upload', true, $job->filtersPass($app));
    $started = microtime(true);
    $job->run($app);
    $is('the planner is done at once', true, microtime(true) - $started < 1);
    $is('one job was made', 1, Bus::dispatched(ClearUploads::class)->count());
    $is('and touched none', 2, Upload::query()->count());
    $work = new ClearUploads;
    $is('one at a time, one try, with an end', [true, 1, true], [$work instanceof ShouldBeUnique, $work->tries, $work->timeout < 60]);

    // A node that takes the call and never says a word, then one that refuses it.
    Http::swap(new Factory);
    $silent = stream_socket_server('tcp://127.0.0.1:0');
    foreach (['silent' => (int) substr(strrchr((string) stream_socket_get_name($silent, false), ':'), 1), 'refusing' => 1] as $kind => $port) {
        $server->node->update(['fqdn' => '127.0.0.1', 'daemonListen' => $port]);
        [$old($first), $old($second)];
        $started = microtime(true);
        $work->handle();
        $took = microtime(true) - $started;
        printf("a %s node: %.1f s\n", $kind, $took);
        $is("$kind: one question for both, not one for each", true, $took < 20);
        $is("$kind: they stay, and come again in an hour", [2, false], [Upload::query()->count(), Tidy::waits()]);
    }
    $old($first);
    $started = microtime(true);
    try {
        $first->fresh()->drop(microtime(true) - 1);
    } catch (Throwable) {
    }
    $is('no time left: the line stays', true, Upload::query()->whereKey($first->id)->exists());
} finally {
    DB::rollBack();
    Tidy::anew();
    // A pretended job holds its place, too.
    (new UniqueLock(Cache::store()))->release(new ClearUploads);
    if ($rest !== null) {
        Cache::put('filesx.tidy.rest', $rest, 3600);
    }
}
echo $wrong ? "$wrong of $asked wrong\n" : "$asked fine\n";
exit($wrong ? 1 : 0);
