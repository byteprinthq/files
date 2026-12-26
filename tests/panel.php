<?php

// Everything through the real panel and a real node, on a server and an egg of its own that are deleted again.
// docker cp tests/panel.php <panel>:/tmp/files-test.php && docker exec <panel> php /tmp/files-test.php
declare(strict_types=1);

use Files\Version;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Pterodactyl\Contracts\Servers\CreatesServers;
use Pterodactyl\Contracts\Servers\DeletesServers;
use Pterodactyl\Facades\Daemon;
use Pterodactyl\Facades\Extensions;
use Pterodactyl\Models\ActivityLog;
use Pterodactyl\Models\Allocation;
use Pterodactyl\Models\Egg;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\Subuser;
use Pterodactyl\Models\User;

require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$kernel = $app->make(Kernel::class);
$kernel->bootstrap();
$app->bind(Illuminate\Foundation\Http\Middleware\ValidateCsrfToken::class, fn () => new class
{
    public function handle($request, $next)
    {
        return $next($request);
    }
});
// The limits per minute are not what is looked at here.
$app->bind(Illuminate\Routing\Middleware\ThrottleRequests::class, fn () => new class
{
    public function handle($request, $next)
    {
        return $next($request);
    }
});

$wrong = $asked = 0;
$is = function (string $what, mixed $want, mixed $got) use (&$wrong, &$asked): void {
    $asked++;
    if ($want !== $got) {
        $wrong++;
        echo "WRONG $what: wanted ", json_encode($want), ', got ', json_encode($got), "\n";
    }
};
$content = '';
$ask = function (?User $user, string $method, string $path, array|string $body = []) use ($app, $kernel, &$content, &$server): int {
    $app->forgetScopedInstances();
    $query = $method === 'GET' && is_array($body) ? $body : [];
    $request = Request::create("/api/client/servers/$server->uuid$path", $method, $query, server: ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => is_string($body) ? 'text/plain' : 'application/json'], content: $method === 'GET' ? null : (is_string($body) ? $body : json_encode($body)));
    $app->instance('request', $request);
    $app['auth']->forgetGuards();
    if ($user) {
        $app['auth']->guard('web')->setUser($user->fresh());
    }
    $answer = $kernel->handle($request);
    $content = '';
    if ($answer instanceof Symfony\Component\HttpFoundation\StreamedResponse) {
        ob_start(function (string $piece) use (&$content): string {
            $content .= $piece;

            return '';
        });
        $answer->sendContent();
        ob_end_flush();
    } else {
        $content = (string) $answer->getContent();
    }
    if ($answer->getStatusCode() >= 500) {
        echo $answer->getStatusCode(), " $path: ", substr($content, 0, 600), "\n";
    }

    return $answer->getStatusCode();
};
$json = function (?string $key = null) use (&$content): mixed {
    return data_get(json_decode($content, true), $key);
};
$lines = function () use (&$content): array {
    return array_map(fn (string $line) => json_decode($line, true), array_filter(explode("\n", $content)));
};

$admin = User::query()->where('username', 'admin')->firstOrFail();
$mark = strtolower(Str::random(6));
$person = fn (string $name): User => User::query()->forceCreate(['uuid' => (string) Str::uuid(), 'username' => "files-$name-$mark", 'email' => "files-$name-$mark@example.test", 'name_first' => 'Files', 'name_last' => $name, 'password' => Str::random(60), 'language' => 'en', 'root_admin' => false]);
[$full, $plain, $stranger, $reader] = [$person('full'), $person('plain'), $person('stranger'), $person('reader')];
$from = Egg::query()->where('name', 'Test game')->firstOrFail();
$egg = $from->replicate();
$egg->forceFill(['uuid' => (string) Str::uuid(), 'name' => "Files test egg $mark", 'file_denylist' => []])->save();
$server = app(CreatesServers::class)->create(['name' => "Files test $mark", 'description' => '', 'owner_id' => $admin->id, 'egg_id' => $egg->id, 'image' => '~byteprint-game:1', 'startup' => 'python /game.py', 'environment' => [],
    'memory' => 128, 'swap' => 0, 'disk' => 200, 'io' => 500, 'cpu' => 50, 'database_limit' => 0, 'allocation_limit' => 1, 'backup_limit' => 0, 'allocation_id' => Allocation::query()->whereNull('server_id')->value('id')]);
$settings = Extensions::settings('files');
$before = $settings->all();
$set = fn (array $values) => $settings->setMany($values);
$fresh = ['search_on' => true, 'search_eggs' => [], 'search_hits' => 500, 'search_seconds' => 20, 'search_folders' => 300, 'space_on' => true, 'space_eggs' => [], 'pull_on' => true, 'pull_eggs' => [], 'pull_megabytes' => 2048, 'pull_hosts' => [],
    'versions_on' => true, 'versions_eggs' => [], 'versions_count' => 20, 'versions_kilobytes' => 1024, 'versions_megabytes' => 20, 'versions_days' => 30, 'helps_on' => true, 'helps_eggs' => [], 'preview_on' => true, 'preview_megabytes' => 8, 'check_on' => true];

try {
    for ($wait = 0; $wait < 60 && $server->fresh()->status !== null; $wait++) {
        sleep(1);
    }
    $server = $server->fresh();
    $is('installed', null, $server->status);
    $set($fresh);
    $all = ['ext.files.search', 'ext.files.space', 'ext.files.pull', 'ext.files.versions'];
    foreach ([[$full, ['file.read', 'file.read-content', 'file.create', 'file.update', 'file.delete', ...$all]], [$plain, ['file.read', 'file.read-content', 'file.create', 'file.update', 'file.delete']], [$reader, ['file.read', ...$all]]] as [$user, $rights]) {
        Subuser::query()->forceCreate(['user_id' => $user->id, 'server_id' => $server->id, 'permissions' => ['websocket.connect', ...$rights]]);
    }
    $files = Daemon::server($server)->files();
    $write = fn (string $path, string $text) => $files->putContent($path, $text);
    $t = '/extensions/files';
    $write('/config/game.yml', "name: one\nPort: 25565\nmotd: \"Hello world\"\n");
    $write('/config/other.txt', "report and port\n");
    $write('/open.key', "port secret\n");
    $write('/private/in.txt', "port secret\n");
    // Wings would not write these, so they are hidden after that.
    $egg->forceFill(['file_denylist' => ['*.key', 'private/']])->save();
    $write('/big.bin', str_repeat("\0", 3 * 1024 * 1024));
    $save = fn (User $user, string $path, string $text): int => $ask($user, 'POST', '/files/write?file='.rawurlencode($path), $text);
    $is('save', 204, $save($full, '/config/game.yml', "name: two\nPort: 25565\n"));
    $kept = fn (): int => Version::query()->where('server_id', $server->id)->count();
    $is('a version', 1, $kept());
    $id = Version::query()->where('server_id', $server->id)->value('id');

    // Who may do what.
    $question = ['text' => 'port', 'look_in' => 'both'];
    $routes = [['POST', '/search', $question], ['POST', '/space', []], ['POST', '/pull/state', []], ['POST', '/pull/look', ['url' => 'https://127.0.0.1/a']], ['POST', '/pull', ['url' => 'https://127.0.0.1/a', 'name' => 'a']], ['DELETE', '/pull/'.Str::uuid(), []], ['GET', '/versions', []], ['POST', "/versions/$id/read", []], ['DELETE', '/versions', ['all' => true, 'last' => 99999999]], ['POST', "/versions/$id", []], ['DELETE', "/versions/$id", []]];
    $free = [['GET', '', []], ['PUT', '/favourite', ['folder' => 'config', 'on' => true]], ['POST', '/preview', ['file' => 'config/game.yml']], ['POST', '/check', 'a: 1']];
    foreach ([...$routes, ...$free] as [$method, $path, $body]) {
        $is("nobody $method $path", 401, $ask(null, $method, $t.$path, $body));
        $is("stranger $method $path", 404, $ask($stranger, $method, $t.$path, $body));
    }
    foreach ($routes as [$method, $path, $body]) {
        $is("plain $method $path", 403, $ask($plain, $method, $t.$path, $body));
        $is("reader $method $path", $path === '/space' ? 200 : 403, $ask($reader, $method, $t.$path, $body));
    }
    $is('reader names', 200, $ask($reader, 'POST', "$t/search", ['text' => 'port', 'look_in' => 'names']));
    $is('reader preview', 403, $ask($reader, 'POST', "$t/preview", ['file' => 'config/game.yml']));
    $is('reader check', 403, $ask($reader, 'POST', "$t/check", 'a: 1'));
    $is('about', 200, $ask($plain, 'GET', $t));
    $is('parts of plain', ['search' => false, 'space' => false, 'pull' => false, 'versions' => false, 'helps' => true, 'desk' => true, 'open' => true, 'tail' => true, 'large' => true, 'share' => false, 'preview' => true, 'check' => true], $json('parts'));
    $is('version still there', 1, $kept());

    // Search.
    $is('search', 200, $ask($full, 'POST', "$t/search", $question));
    $found = $lines();
    $end = array_pop($found);
    $is('search ends', true, isset($end['end']));
    $where = array_values(array_unique(array_column($found, 'path')));
    sort($where);
    $is('search finds, hidden files are left out', ['config/game.yml', 'config/other.txt'], $where);
    $is('search written down', 1, ActivityLog::query()->where('event', 'files:search')->where('actor_id', $full->id)->count());
    $ask($full, 'POST', "$t/search", ['text' => 'secretWord77'] + $question);
    $is('not what was looked for', false, str_contains((string) ActivityLog::query()->where('actor_id', $full->id)->get()->toJson(), 'secretWord77'));
    $only = function (array $more) use ($ask, $full, $t, $question, $lines): array {
        $ask($full, 'POST', "$t/search", $more + $question);

        return array_values(array_unique(array_filter(array_column($lines(), 'path'))));
    };
    $is('search case', ['config/other.txt'], $only(['same_case' => true]));
    $is('search kinds', ['config/game.yml'], $only(['only' => ['*.yml']]));
    $is('search pattern', ['config/game.yml'], $only(['text' => '^Port: \d+$', 'pattern' => true]));
    $is('search folder', [], $only(['folder' => 'nothere']));
    $is('search out of the root', false, (bool) array_filter($only(['folder' => '../../../etc', 'text' => 'root']), fn ($path) => str_contains($path, 'passwd')));
    $ask($full, 'POST', "$t/search", ['text' => '(', 'pattern' => true] + $question);
    $is('search bad pattern', true, str_contains($content, 'problem') || str_contains($content, 'message'));
    foreach ([[], ['text' => ''] + $question, ['text' => 'x'], ['look_in' => 'x'] + $question, ['text' => "a\nb"] + $question, ['only' => 'x'] + $question, ['text' => str_repeat('x', 301)] + $question] as $n => $body) {
        $is("search wrong $n", 422, $ask($admin, 'POST', "$t/search", $body));
    }
    // The slow way, as on a node without the program.
    $slow = new Files\SlowSearch(app(Pterodactyl\Contracts\Files\ListsDirectories::class), $server, Files\Hidden::of($server));
    $names = fn (array $more, int $most = 50) => iterator_to_array($slow->names($more + ['folder' => '', 'only' => [], 'text' => '.', 'pattern' => true, 'whole_words' => false, 'same_case' => false, 'hits' => 100, 'seconds' => 10], $most), false);
    $paths = array_column($names([]), 'path');
    $is('slow finds', true, in_array('config/game.yml', $paths, true));
    // Passwords do not stand in the list of hits, and somebody who may not read files gets no hits in text at all.
    $write('/server.properties', "motd=hi\nrcon.password=hunter2x\nrcon.port=25575\n");
    $ask($full, 'POST', "$t/search", ['text' => 'rcon'] + $question);
    $is('password is not in the hits', [false, true], [str_contains($content, 'hunter2x'), str_contains($content, 'rcon.password=')]);
    $ask($full, 'POST', "$t/search", ['text' => 'hunter2x'] + $question);
    $is('nor when it is looked for', false, str_contains($content, 'hunter2x'));
    foreach (['both', 'text'] as $in) {
        $is("reader $in", 403, $ask($reader, 'POST', "$t/search", ['text' => 'hunter2x', 'look_in' => $in]));
    }
    $is('reader names only', [], $ask($reader, 'POST', "$t/search", ['text' => 'hunter2x', 'look_in' => 'names']) === 200 ? array_filter($lines(), fn (array $line): bool => isset($line['path'])) : null);
    $is('shown when asked', 'hunter2x', $ask($full, 'POST', "$t/reveal", ['file' => 'server.properties', 'line' => 2]) === 200 ? $json('values.0') : null);
    $is('reveal written down', '/server.properties', ActivityLog::query()->where('event', 'server:file.read')->where('actor_id', $full->id)->latest('id')->first()?->properties['file']);
    foreach ([[$reader, 403], [$plain, 403], [$stranger, 404], [null, 401]] as $n => [$user, $code]) {
        $is("reveal for $n", $code, $ask($user, 'POST', "$t/reveal", ['file' => 'server.properties', 'line' => 2]));
    }
    $is('reveal hidden file', 404, $ask($full, 'POST', "$t/reveal", ['file' => 'open.key', 'line' => 1]));
    $is('reveal no line', 404, $ask($full, 'POST', "$t/reveal", ['file' => 'server.properties', 'line' => 99]));
    $save($full, '/server.properties', "motd=hi\nrcon.password=other3y\nrcon.port=25575\n");
    $one = Version::query()->where('server_id', $server->id)->where('path', 'server.properties')->firstOrFail();
    $ask($full, 'POST', "$t/versions/$one->id/read");
    $is('password is not in the comparison', [false, false], [str_contains($content, 'hunter2x'), str_contains($content, 'other3y')]);
    $is('but that it changed', false, $json('text') === $json('now'));
    $is('the version says it when asked', 'hunter2x', $ask($full, 'POST', "$t/reveal", ['version' => $one->id, 'line' => 2]) === 200 ? $json('values.0') : null);
    $is('brought back whole', 200, $ask($full, 'POST', "$t/versions/$one->id"));
    $is('with its password', true, str_contains($files->getContent('/server.properties'), 'hunter2x'));
    Version::query()->where('server_id', $server->id)->where('path', 'server.properties')->delete();
    $is('slow with a tilde', [], $names(['text' => 'no\\~such']));
    $is('slow hides', [], array_values(array_filter($paths, fn ($path) => str_contains($path, 'key') || str_contains($path, 'private'))));
    $is('slow limit', false, in_array('config/game.yml', array_column($names([], 1), 'path'), true));

    // Space.
    // The egg hides something: a program that cannot leave it out is not asked at all.
    $is('space with hidden files', 200, $ask($full, 'POST', "$t/space"));
    $can = class_exists(Node\Program::class) && Node\Program::of($server)->whyNot('sizes_hidden') === null;
    $is('no sums that tell of them', $can, $json('ready'));
    $can || $is('nothing else said', ['ready', 'message'], array_keys(json_decode($content, true)));
    if ($can) {
        $is('sum without them', false, $json('size') >= 3 * 1024 * 1024 + 48 + 24 + 16);
    }
    $egg->forceFill(['file_denylist' => []])->save();
    $server = $server->fresh();
    $is('space', 200, $ask($full, 'POST', "$t/space"));
    $is('space ready', true, $json('ready'));
    $entries = array_column($json('entries') ?? [], 'size', 'name');
    $is('space of the big one', 3 * 1024 * 1024, $entries['big.bin'] ?? null);
    $is('space biggest', 'big.bin', $json('biggest.0.path'));
    $at = $json('at');
    $ask($full, 'POST', "$t/space");
    $is('counted once a minute', $at, $json('at'));
    sleep(1);
    $ask($full, 'POST', "$t/space", ['again' => true]);
    $is('counted again', false, $at === $json('at'));
    $is('space no folder', true, in_array($ask($full, 'POST', "$t/space", ['folder' => 'nothere']), [404, 422], true));
    $lock = Cache::lock("filesx.space.$server->id.lock", 30);
    $lock->get();
    $is('one walk at a time', 429, $ask($full, 'POST', "$t/space", ['again' => true]));
    $lock->release();
    $is('GET does not count', true, in_array($ask($full, 'GET', "$t/space"), [404, 405], true));
    $egg->forceFill(['file_denylist' => ['*.key', 'private/']])->save();
    $server = $server->fresh();
    $is('space hidden folder', 404, $ask($full, 'POST', "$t/space", ['folder' => 'private']));

    // Versions.
    $is('versions', 200, $ask($full, 'GET', "$t/versions"));
    $is('versions of', 'config/game.yml', $json('files.0.path'));
    $is('versions of one', 1, $ask($full, 'GET', "$t/versions", ['file' => '/config/game.yml']) === 200 ? count($json('versions')) : 0);
    $is('version who', "files-full-$mark", $json('versions.0.by') ?? $json('versions.0.user'));
    $is('version', 200, $ask($full, 'POST', "$t/versions/$id/read"));
    $is('version text', "name: one\nPort: 25565\nmotd: \"Hello world\"\n", $json('text'));
    $is('version now', "name: two\nPort: 25565\n", $json('now'));
    $is('body is not readable', false, str_contains((string) DB::table('filesx_versions')->where('id', $id)->value('body'), base64_encode(gzdeflate("name: one\nPort: 25565\nmotd: \"Hello world\"\n", 6))));
    $save($full, '/config/game.yml', "name: two\nPort: 25565\n");
    $is('nothing new, no version', 1, $kept());
    $is('bring back', 200, $ask($full, 'POST', "$t/versions/$id"));
    $is('brought back', "name: one\nPort: 25565\nmotd: \"Hello world\"\n", $files->getContent('/config/game.yml'));
    $is('what was there is kept', 2, $kept());
    $is('rename', 204, $ask($full, 'PUT', '/files/rename', ['root' => '/', 'files' => [['from' => 'config', 'to' => 'settings']]]));
    $is('versions move', 2, Version::query()->where('server_id', $server->id)->where('path', 'settings/game.yml')->where('place', sha1('settings/game.yml'))->count());
    // Capital letters count, and what moves at the same time does not get mixed up.
    $files->createDirectory('Logs', '/');
    $files->createDirectory('logs', '/');
    foreach (['Logs/a.txt', 'logs/a.txt', 'one.txt', 'two.txt'] as $path) {
        $write("/$path", "first $path");
        $save($full, "/$path", 'second');
    }
    $of = fn (string $path): array => Version::query()->where('server_id', $server->id)->where('place', sha1($path))->get()->map(fn (Version $one): string => $one->bytes())->all();
    $is('rename with capitals', 204, $ask($full, 'PUT', '/files/rename', ['root' => '/', 'files' => [['from' => 'Logs', 'to' => 'Old']]]));
    $is('the one with a capital moved', ['first Logs/a.txt'], $of('Old/a.txt'));
    $is('the other did not', ['first logs/a.txt'], $of('logs/a.txt'));
    Files\MovesVersions::move($server, [['one.txt', 'two.txt'], ['two.txt', 'one.txt']]);
    $is('two change places', [['first two.txt'], ['first one.txt']], [$of('one.txt'), $of('two.txt')]);
    Files\MovesVersions::move($server, [['one.txt', 'two.txt'], ['two.txt', 'one.txt']]);
    $is('half of it fails', true, $ask($full, 'PUT', '/files/rename', ['root' => '/', 'files' => [['from' => 'one.txt', 'to' => 'three.txt'], ['from' => 'two.txt', 'to' => 'big.bin']]]) >= 400);
    $moved = in_array('three.txt', array_column($files->getDirectory('/'), 'name'), true);
    echo 'half: ', $moved ? 'one had moved' : 'none had moved', "\n";
    $is('versions are where the file is', ['first one.txt'], $of($moved ? 'three.txt' : 'one.txt'));
    $is('the one that failed stays', ['first two.txt'], $of('two.txt'));
    $ask($full, 'PUT', '/files/rename', ['root' => '/', 'files' => [['from' => 'nothere.txt', 'to' => 'x.txt']]]);

    // A damaged version is refused, and the file stays.
    $bad = Version::query()->where('server_id', $server->id)->where('path', 'two.txt')->firstOrFail();
    $whole = $bad->getAttributes()['body'];
    foreach ([Illuminate\Support\Facades\Crypt::encryptString(base64_encode('no packed text')), 'not even encrypted', Illuminate\Support\Facades\Crypt::encryptString('')] as $n => $body) {
        DB::table('filesx_versions')->where('id', $bad->id)->update(['body' => $body]);
        $is("damaged $n is not shown", 422, $ask($full, 'POST', "$t/versions/$bad->id/read"));
        $is("damaged $n is not brought back", 422, $ask($full, 'POST', "$t/versions/$bad->id"));
        $is("damaged $n says so", true, str_contains($content, 'damaged'));
    }
    $is('the file is as it was', 'second', $files->getContent('/two.txt'));
    DB::table('filesx_versions')->where('id', $bad->id)->update(['body' => $whole]);

    // Files the egg hides: nothing new is kept, and what is there from before goes.
    Version::keep($server, $full, 'private/old.txt', 'secret');
    (new Files\KeepsVersions(new class implements Pterodactyl\Contracts\Files\WritesFileContents
    {
        public function write(Server $server, string $path, string $contents): void {}
    }))->write($server, '/open.key', 'other');
    $is('hidden file is not kept', [], $of('open.key'));
    Artisan::call('files:clean');
    $is('hidden versions go', [], $of('private/old.txt'));
    $is('the others stay', ['first two.txt'], $of('two.txt'));

    // All at once, up to what the person saw.
    $save($full, '/two.txt', 'third');
    $is('two of it', 2, count($of('two.txt')));
    $is('delete all needs a word', 422, $ask($full, 'DELETE', "$t/versions", ['last' => 99999999]));
    $is('delete all of one', 204, $ask($full, 'DELETE', "$t/versions", ['file' => 'two.txt', 'last' => $bad->id]));
    $is('the newer one stays', ['second'], $of('two.txt'));
    $is('the other file, too', ['first logs/a.txt'], $of('logs/a.txt'));
    $is('written down', 1, ActivityLog::query()->where('event', 'files:clear')->where('actor_id', $full->id)->count());
    Version::query()->where('server_id', $server->id)->whereNotIn('path', ['settings/game.yml'])->delete();

    $other = $server;
    $server = Server::query()->where('name', 'Creative')->firstOrFail();
    $is('version of another server', 404, $ask($admin, 'POST', "$t/versions/$id/read"));
    $is('bring on another server', 404, $ask($admin, 'POST', "$t/versions/$id"));
    $is('forget on another server', 404, $ask($admin, 'DELETE', "$t/versions/$id"));
    $server = $other;
    $save($full, '/new.txt', 'first');
    $is('a new file has none', 2, $kept());
    $set(['versions_count' => 2]);
    foreach (range(1, 5) as $n) {
        $save($full, '/new.txt', "text $n");
    }
    $is('limit by number', 2, Version::query()->where('server_id', $server->id)->where('path', 'new.txt')->count());
    $set(['versions_count' => 20, 'versions_kilobytes' => 1]);
    $write('/long.txt', str_repeat('x', 2000));
    $save($full, '/long.txt', 'short');
    $is('limit by size of the file', 0, Version::query()->where('server_id', $server->id)->where('path', 'long.txt')->count());
    $set(['versions_kilobytes' => 1024, 'versions_megabytes' => 1]);
    foreach (range(1, 4) as $n) {
        $save($full, '/noise.txt', bin2hex(random_bytes(350_000)));
    }
    $is('limit by size of all', true, Version::query()->where('server_id', $server->id)->sum('room') <= 1024 * 1024);
    $set(['versions_megabytes' => 20]);
    $save($full, '/new.txt', 'again');
    $save($full, '/new.txt', 'and again');
    Version::query()->where('server_id', $server->id)->where('path', 'new.txt')->update(['created_at' => now()->subDays(31)]);
    Artisan::call('files:clean');
    $is('limit by age', 0, Version::query()->where('server_id', $server->id)->where('path', 'new.txt')->count());
    $write('/bin.txt', "a\0b");
    $save($full, '/bin.txt', 'text');
    $is('not for binary', 0, Version::query()->where('server_id', $server->id)->where('path', 'bin.txt')->count());
    $save($full, '/gone.txt', 'a');
    $save($full, '/gone.txt', 'b');
    $gone = Version::query()->where('server_id', $server->id)->where('path', 'gone.txt')->value('id');
    $files->deleteFiles('/', ['gone.txt']);
    $is('gone', 'gone', $ask($full, 'POST', "$t/versions/$gone/read") === 200 ? $json('why') : null);
    $is('bring a gone file', 200, $ask($full, 'POST', "$t/versions/$gone"));
    $is('it is there', 'a', $files->getContent('/gone.txt'));
    $is('forget', 204, $ask($full, 'DELETE', "$t/versions/$gone"));
    $is('forgotten', 404, $ask($full, 'POST', "$t/versions/$gone/read"));

    // From an address.
    foreach (['http://example.com/a.txt', 'https://127.0.0.1/a', 'https://localhost/a', 'https://10.0.0.1/', 'https://[::1]/', 'nothing', ''] as $url) {
        $is("look at $url", 422, $ask($full, 'POST', "$t/pull/look", ['url' => $url]));
        $is("fetch $url", 422, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => 'a.txt']));
    }
    // Nothing outside is asked. An https host inside, whose certificate panel and Wings know, is given with FILES_TEST_URL.
    $url = getenv('FILES_TEST_URL');
    if (! $url) {
        echo "Not tried: fetching from an address. Give one with FILES_TEST_URL.\n";
    } else {
        $is('look', 200, $ask($full, 'POST', "$t/pull/look", ['url' => $url]));
        echo 'look: ', $content, "\n";
        $size = $json('size');
        foreach (['..', 'a/b', '', 'x.key'] as $name) {
            $is("name $name", 422, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => $name]));
        }
        $is('a folder is there', 422, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => 'settings']));
        $is('a file is there', 409, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => 'new.txt']));
        $is('fetch', 202, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => 'world.zip', 'folder' => 'made/new']));
        for ($n = 0; $n < 10; $n++) {
            sleep(1);
            $ask($full, 'POST', "$t/pull/state");
            if ($json('files.0.state') !== 'running') {
                break;
            }
        }
        $is('fetched', 'done', $json('files.0.state'));
        $is('all of it', $size, strlen($files->getContent('/made/new/world.zip')));
        $is('fetch written down, without the path', ['directory' => '/made/new', 'url' => 'https://'.parse_url($url, PHP_URL_HOST)], collect(ActivityLog::query()->where('event', 'server:file.pull')->where('actor_id', $full->id)->latest('id')->first()?->properties)->sortKeys()->all());
        $away = dirname($url).'/away';
        $is('sent on is not followed', true, $ask($full, 'POST', "$t/pull/look", ['url' => $away]) >= 400);
        if ($ask($full, 'POST', "$t/pull", ['url' => $away, 'name' => 'away.txt']) === 202) {
            sleep(2);
            $ask($full, 'POST', "$t/pull/state");
            $is('sent on fails', 'failed', $json('files.0.state'));
        }
        $id = ($ask($full, 'POST', "$t/pull", ['url' => dirname($url).'/slow.bin', 'name' => 'slow.bin']) === 202) ? $json('id') ?? null : null;
        $ask($full, 'POST', "$t/pull/state");
        $slow = collect($json('files'))->firstWhere('name', 'slow.bin');
        $is('slow one runs', 'running', $slow['state'] ?? null);
        $is('stopped', true, $ask($full, 'DELETE', "$t/pull/".($slow['id'] ?? $id)) < 300);
        $ask($full, 'POST', "$t/pull/state");
        $is('off the list', true, $ask($full, 'DELETE', "$t/pull/".$json('files.0.id')) < 300);
        $set(['pull_hosts' => ['example.com']]);
        $is('host not on the list', 422, $ask($full, 'POST', "$t/pull/look", ['url' => $url]));
        $set(['pull_hosts' => ['*.fx.example']]);
        $is('host on the list', 200, $ask($full, 'POST', "$t/pull/look", ['url' => $url]));
    }

    // Small helps.
    $is('favourite', ['settings'], $ask($full, 'PUT', "$t/favourite", ['folder' => '/settings/', 'on' => true]) === 200 ? $json('favourites') : null);
    $is('favourite is mine alone', [], $ask($plain, 'GET', $t) === 200 ? array_values(array_diff($json('favourites'), ['config'])) : null);
    $is('favourite off', [], $ask($full, 'PUT', "$t/favourite", ['folder' => 'settings', 'on' => false]) === 200 ? $json('favourites') : null);
    DB::table('filesx_favourites')->insert(array_map(fn (int $n): array => ['server_id' => $server->id, 'user_id' => $full->id, 'path' => "f$n", 'place' => sha1("f$n")], range(1, 30)));
    $is('favourites full', 422, $ask($full, 'PUT', "$t/favourite", ['folder' => 'one more', 'on' => true]));
    $is('one that is there already', 200, $ask($full, 'PUT', "$t/favourite", ['folder' => 'f3', 'on' => true]));
    DB::table('filesx_favourites')->where('server_id', $server->id)->where('user_id', $full->id)->delete();
    $is('favourite wrong', 422, $ask($full, 'PUT', "$t/favourite", ['folder' => '/', 'on' => true]));
    $write('/log.gz', gzencode("one\ntwo\n"));
    $is('packed log', "one\ntwo\n", $ask($full, 'POST', "$t/preview", ['file' => 'log.gz']) === 200 ? $json('text') : null);
    $is('no packed log', 422, $write('/bad.gz', 'nothing')->successful() ? $ask($full, 'POST', "$t/preview", ['file' => 'bad.gz']) : 0);
    $is('hidden preview', 404, $ask($full, 'POST', "$t/preview", ['file' => 'open.key']));
    $is('hidden preview, round about', 404, $ask($full, 'POST', "$t/preview", ['file' => 'settings/../private/in.txt']));
    if (Extensions::isAvailable('trash')) {
        $write('/.trash/20261223-101500-0-aaaa0001/lost.txt', 'port of the trash');
        $is('trash preview', 404, $ask($full, 'POST', "$t/preview", ['file' => '.trash/20261223-101500-0-aaaa0001/lost.txt']));
        $is('trash space', 404, $ask($full, 'POST', "$t/space", ['folder' => '.trash']));
        $is('trash as a target', 422, $ask($full, 'POST', "$t/pull", ['url' => $url, 'name' => 'a', 'folder' => '.trash']));
        $is('trash search', [], $only(['text' => 'port of the trash']));
        $is('trash search inside', [], $only(['text' => 'port of the trash', 'folder' => '.trash']));
    }
    $is('missing preview', 404, $ask($full, 'POST', "$t/preview", ['file' => 'nothere.png']));
    $set(['preview_megabytes' => 1]);
    $is('big preview', 422, $ask($full, 'POST', "$t/preview", ['file' => 'big.bin']));
    $is('yaml fine', null, $ask($full, 'POST', "$t/check", "a: 1\n---\nb: 2\n") === 200 ? $json('line') : 0);
    $is('yaml wrong', 3, $ask($full, 'POST', "$t/check", "a: 1\nb:\n\t- c\n") === 200 ? $json('line') : 0);
    $is('yaml, what is wrong', 'tab', $json('kind'));
    $is('yaml, twice', ['twice', 'a'], $ask($full, 'POST', "$t/check", "a: 1\na: 2\n") === 200 ? [$json('kind'), $json('name')] : null);
    $is('yaml says nothing of the file', false, $ask($full, 'POST', "$t/check", "pw: \"open secret\n") !== 200 || str_contains($content, 'secret'));
    $is('yaml wrong in the second', 4, $ask($full, 'POST', "$t/check", "a: 1\n---\nb: 2\nc: [1\n") === 200 ? $json('line') : 0);

    // Switched off, for all and for one egg.
    foreach (['search' => ['POST', '/search', $question], 'space' => ['POST', '/space', []], 'pull' => ['POST', '/pull/state', []], 'versions' => ['GET', '/versions', []], 'helps' => ['PUT', '/favourite', ['folder' => 'a', 'on' => true]]] as $part => [$method, $path, $body]) {
        $set(["{$part}_on" => false]);
        $is("$part off", 403, $ask($admin, $method, $t.$path, $body));
        $set(["{$part}_on" => true, "{$part}_eggs" => [strtoupper("Files test egg $mark")]]);
        $is("$part off for the egg", 403, $ask($admin, $method, $t.$path, $body));
        $set(["{$part}_eggs" => ['Test game']]);
        $is("$part on again", 200, $ask($admin, $method, $t.$path, $body));
    }
    $is('delete all of the server', 204, $ask($full, 'DELETE', "$t/versions", ['all' => true, 'last' => 99999999]));
    $is('all gone', 0, $kept());
    // Refusals and the log speak the language of the person.
    $full->forceFill(['language' => 'de'])->save();
    $ask($full, 'POST', "$t/preview", ['file' => 'nothere.png']);
    $is('in German', true, str_contains($content, 'Diese Datei gibt es nicht.'));
    $is('sentence of the log', 'Deleted all earlier versions of /a', trans('activity.files.clear', ['file' => '/a'], 'en'));
    $is('sentence of the log, Arabic', false, trans('activity.files.clear-all', [], 'ar') === trans('activity.files.clear-all', [], 'en'));
    $set(['versions_on' => false]);
    $many = $kept();
    $save($full, '/new.txt', 'nobody keeps this');
    $is('off, nothing kept', $many, $kept());
} finally {
    // What was not there before has to be gone again, not empty: the form would show it as switched off.
    foreach (array_diff_key($settings->all(), $before) as $key => $value) {
        $settings->forget($key);
    }
    $settings->setMany($before);
    app(DeletesServers::class)->delete($server);
    $is('nothing left of the server', 0, Version::query()->where('server_id', $server->id)->count() + DB::table('filesx_favourites')->where('server_id', $server->id)->count());
    Cache::forget("filesx.pull.$server->id");
    $egg->delete();
    foreach ([$full, $plain, $stranger, $reader] as $user) {
        $user->delete();
    }
}
echo $wrong ? "$wrong of $asked wrong\n" : "$asked fine\n";
exit($wrong ? 1 : 0);
