<?php

// Files 2.0 through the real panel and a real node: the tree, opening, the end of a file, uploads in pieces and links. On a server and an egg
// of its own that are deleted again. docker cp tests/desk.php <panel>:/tmp/files-desk.php && docker exec -u nginx <panel> php /tmp/files-desk.php
// With the program of the extension Node on the node the same questions go through it.
declare(strict_types=1);

use Files\Helper;
use Files\NodeFile;
use Files\PlainJoin;
use Files\Share;
use Files\Upload;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Http\Client\Factory;
use Pterodactyl\Contracts\Files\ListsDirectories;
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
$settings_on = ['desk_on' => true, 'open_on' => true, 'open_megabytes' => 128, 'tail_on' => true, 'tail_megabytes' => 1024, 'large_on' => true, 'large_megabytes' => 0, 'large_plain' => 1024, 'large_hours' => 48, 'share_days' => 30, 'share_count' => 50, 'desk_eggs' => [], 'open_eggs' => [], 'tail_eggs' => [], 'large_eggs' => [], 'share_eggs' => []];
$api = '/extensions/files';
$guest = function (string $method, string $address, string $language = 'en') use ($app, $kernel): Symfony\Component\HttpFoundation\Response {
    $app->forgetScopedInstances();
    $request = Request::create((string) parse_url($address, PHP_URL_PATH), $method, server: ['HTTP_ACCEPT_LANGUAGE' => $language]);
    $app->instance('request', $request);
    $app['auth']->forgetGuards();

    return $kernel->handle($request);
};
$put = fn (string $url, string $name, string $bytes): int => Http::attach('files', $bytes, $name)->post($url)->status();

try {
    for ($wait = 0; $wait < 60 && $server->fresh()->status !== null; $wait++) {
        sleep(1);
    }
    $server = $server->fresh();
    $is('installed', null, $server->status);
    $files = Daemon::server($server)->files();
    // A folder with very many files: a worker of the panel must not be busy with its names.
    Http::fake(['*list-directory*' => Http::response(array_map(fn (int $i): array => ['name' => "f$i", 'created' => '2026-12-26T00:00:00Z', 'modified' => '2026-12-26T00:00:00Z', 'mode' => '-rw-r--r--', 'mode_bits' => '644', 'size' => 1, 'directory' => false, 'file' => true, 'symlink' => false, 'mime' => 'text/plain'], range(1, 10_000)))]);
    $started = microtime(true);
    $is('one of ten thousand is found', 'f9999', NodeFile::entry($server, 'f9999')['name'] ?? null);
    $is('in no time', true, microtime(true) - $started < 3);
    Http::swap(new Factory);
    $names = fn (string $folder): array => array_column(app(ListsDirectories::class)->list($server, $folder), 'name');
    $files->putContent('/world/level.txt', 'level');
    $files->putContent('/secret/key.txt', 'hidden');
    $files->putContent('/log.txt', implode("\n", array_map(fn (int $n): string => "line $n", range(1, 30000))));
    $files->putContent('/pack.zip', "PK\x05\x06".str_repeat("\0", 18));
    $egg->update(['file_denylist' => ['secret/', '*.key']]);
    $server = $server->fresh();
    foreach ([[$full, ['file.read', 'file.read-content', 'file.create', 'file.update', 'ext.files.share']], [$plain, ['file.read', 'file.create', 'file.read-content']], [$reader, ['file.read']]] as [$user, $rights]) {
        Subuser::query()->forceCreate(['user_id' => $user->id, 'server_id' => $server->id, 'permissions' => ['websocket.connect', ...$rights]]);
    }
    $near = Helper::of($server, 'join')[0] !== null;
    echo $near ? "with the program of Node\n" : "through Wings alone\n";

    // Off until the owner wants it.
    $settings->forget('share_on');
    $is('links are off at first', 403, $ask($admin, 'GET', "$api/shares"));
    $set($settings_on);

    // The tree.
    $is('folders', 200, $ask($reader, 'POST', "$api/folders", ['folders' => ['', 'world', 'missing', 'missing/below', 'secret', '../../etc']]));
    $is('root', ['world', 'log.txt', 'pack.zip'], array_values(array_intersect(['world', 'log.txt', 'pack.zip', 'secret'], array_column($json('folders')['/']['entries'], 0))));
    $is('a folder', [['level.txt', 0, 5]], array_map(fn (array $one): array => array_slice($one, 0, 3), $json('folders')['/world']['entries']));
    $is('not there, hidden, outside', [null, null, null, null], [$json('folders')['/missing'], $json('folders')['/missing/below'], $json('folders')['/secret'], $json('folders')['/etc']]);
    $is('folders of a stranger', 404, $ask($stranger, 'POST', "$api/folders", ['folders' => ['']]));
    $is('folders without a list', 422, $ask($reader, 'POST', "$api/folders", ['folders' => 'x']));

    // Opening.
    $is('open', 200, $ask($plain, 'POST', "$api/open", ['file' => '/pack.zip']));
    $url = $json('url');
    $is('the bytes come from the node', 22, strlen(Http::get($url)->body()));
    $is('an address is good once', false, Http::get($url)->ok());
    $is('it is written down', 1, ActivityLog::query()->where('event', 'server:file.read')->whereHas('subjects', fn ($q) => $q->where('subject_id', $server->id))->count());
    foreach (['/secret/key.txt' => 404, '/a.key' => 404, '' => 422, '/world/../secret/key.txt' => 404] as $path => $want) {
        $is("open $path", $want, $ask($plain, 'POST', "$api/open", ['file' => $path]));
    }
    $is('open without the right', 403, $ask($reader, 'POST', "$api/open", ['file' => '/pack.zip']));
    $is('piece', $near ? 200 : 422, $ask($plain, 'POST', "$api/piece", ['file' => '/log.txt', 'from' => 5, 'length' => 6]));
    if ($near) {
        $is('the bytes of a piece', "1\nline", $content);
        $is('a hidden piece', 404, $ask($plain, 'POST', "$api/piece", ['file' => '/secret/key.txt', 'from' => 0, 'length' => 6]));
    }
    $is('too long a piece', 422, $ask($plain, 'POST', "$api/piece", ['file' => '/log.txt', 'from' => 0, 'length' => 5 << 20]));
    $is('piece without the right', 403, $ask($reader, 'POST', "$api/piece", ['file' => '/log.txt', 'from' => 0, 'length' => 5]));

    // The end of a file.
    $is('tail', 200, $ask($plain, 'POST', "$api/tail", ['file' => '/log.txt', 'length' => 20]));
    $is('the last bytes', "29999\nline 30000", substr(base64_decode($json('data')), -16));
    $is('where they are', $json('size') - 20, $json('from'));
    $is('tail says how', $near, $json('near'));
    $is('more than there is', [0, 5], $ask($plain, 'POST', "$api/tail", ['file' => '/world/level.txt', 'length' => 5000]) === 200 ? [$json('from'), $json('size')] : null);
    $is('following', $near ? 200 : 422, $ask($plain, 'POST', "$api/tail", ['file' => '/log.txt', 'length' => 20, 'after' => 100]));
    foreach (['/secret/key.txt' => 404, '/missing.log' => 404, '/world' => $near ? 422 : 404] as $path => $want) {
        $got = $ask($plain, 'POST', "$api/tail", ['file' => $path, 'length' => 20]);
        $is("tail $path", $want, $got);
    }
    $is('tail without the right', 403, $ask($reader, 'POST', "$api/tail", ['file' => '/log.txt', 'length' => 20]));

    // Large uploads. Three pieces: 32, 32 and 6 MiB.
    $size = 70 << 20;
    $bytes = str_repeat(random_bytes(1 << 20), 70);
    $part = function (int $number) use (&$bytes): string {
        return substr($bytes, $number * (32 << 20), 32 << 20);
    };
    $begin = fn (User $user, array $more = []): int => $ask($user, 'POST', "$api/large", $more + ['folder' => 'world', 'name' => 'big.zip', 'size' => $size, 'modified' => 1700000000]);
    $is('begin without the right', 403, $begin($reader));
    $is('begin by a stranger', 404, $begin($stranger));
    foreach (['a/b' => 422, '..' => 422, 'x.key' => 422, "a\nb" => 422] as $name => $want) {
        $is("begin $name", $want, $begin($plain, ['name' => $name]));
    }
    $is('begin in a hidden folder', 422, $begin($plain, ['folder' => 'secret']));
    $is('a folder has this name', 422, $begin($plain, ['folder' => '', 'name' => 'world']));
    $is('too large', 422, $begin($plain, ['size' => 1 << 50]));
    $is('nothing in it', 422, $begin($plain, ['size' => 0]));
    $is('taken, and no right to replace', 403, $begin($plain, ['name' => 'level.txt']));
    $is('taken, asked first', [409, true], [$begin($full, ['name' => 'level.txt']), $json('there')]);
    $settings->setMany(['large_plain' => 10]);
    $is('without the program only small ones', $near ? 201 : 422, $begin($plain, ['name' => 'other.zip']));
    if ($near) {
        $ask($plain, 'DELETE', "$api/large/".$json('id'));
    }
    $set($settings_on);
    $is('begin', 201, $begin($plain));
    [$id, $piece] = [$json('id'), $json('piece')];
    $is('pieces', 32 << 20, $piece);
    $next = function (User $user, ?int $want, ?int $arrived = null) use (&$id, $ask, $api, $part): int {
        return $ask($user, 'POST', "$api/large/$id/next", array_filter(['want' => $want, 'arrived' => $arrived, 'sum' => $arrived === null ? null : hash('sha256', $part($arrived))], fn (mixed $one): bool => $one !== null));
    };
    $is('of another person', [404, 404, 404], [$next($full, 0), $ask($full, 'POST', "$api/large/$id/end"), $ask($full, 'DELETE', "$api/large/$id")]);
    $is('no such piece', 422, $next($plain, 3));
    $is('a sum that is none', 422, $ask($plain, 'POST', "$api/large/$id/next", ['arrived' => 0, 'sum' => '../../x']));
    $next($plain, 0);
    $is('piece 0', 200, $put($json('url'), '00000', $part(0)));
    $next($plain, 1, 0);
    // Broken off in the middle of the second one.
    $is('half a piece', 200, $put($json('url'), '00001', substr($part(1), 0, 1000)));
    $next($plain, null, 1);
    $is('found again', [200, $id, ['0']], [$begin($plain), $json('id'), array_map(strval(...), array_keys($json('there')))]);
    $is('another file of this name is another upload', [201, false], [$begin($plain, ['modified' => 5]), $json('id') === $id]);
    $ask($plain, 'DELETE', "$api/large/".$json('id'));
    $is('the end tells what is missing', [409, [1, 2]], [$ask($plain, 'POST', "$api/large/$id/end"), $json('missing')]);
    foreach ([1, 2] as $number) {
        $next($plain, $number);
        $put($json('url'), Upload::name($number), $part($number));
        $next($plain, null, $number);
    }
    $finish = function (User $user) use (&$id, $ask, $api, $near, $json): string {
        $code = $ask($user, 'POST', "$api/large/$id/end");
        if ($code !== 202) {
            return "end $code ".$json('message');
        }
        if (! $near) {
            // What the panel does after its answer has gone out.
            PlainJoin::run(Upload::query()->findOrFail($id));
        }
        for ($n = 0; $n < 60; $n++) {
            $ask($user, 'POST', "$api/large/$id/look");
            if ($json('state') !== 'joining') {
                return (string) ($json('state') ?? 'gone');
            }
            usleep(500_000);
        }

        return 'never';
    };
    // Somebody put other bytes of the same size there.
    $files->putContent("/.files-uploads/$id/00002", str_repeat('x', 6 << 20));
    $is('a swapped piece', 'failed', $finish($plain));
    $is('and no file', ['level.txt'], $names('/world'));
    $is('hidden from the tree', false, $ask($plain, 'POST', "$api/folders", ['folders' => ['']]) === 200 && in_array('.files-uploads', array_column($json('folders')['/']['entries'], 0), true));
    $is('again', 200, $begin($plain));
    $next($plain, 2);
    $put($json('url'), '00002', $part(2));
    $started = microtime(true);
    $done = $finish($plain);
    printf("70 MB put together in %.1f s\n", microtime(true) - $started);
    $is('put together', 'done', $done);
    $is('and still known when somebody comes back', [200, 'done'], [$ask($plain, 'POST', "$api/large/$id/look"), $json('state')]);
    $is('but not to others', 404, $ask($full, 'POST', "$api/large/$id/look"));
    $ask($plain, 'POST', "$api/open", ['file' => '/world/big.zip']);
    $is('the same bytes', hash('sha256', $bytes), hash('sha256', Http::timeout(60)->get($json('url'))->body()));
    $is('nothing else beside it', ['big.zip', 'level.txt'], collect($names('/world'))->sort()->values()->all());
    $is('no pieces left', false, in_array('.files-uploads', $names('/'), true));
    $is('no line left', 0, Upload::query()->where('server_id', $server->id)->count());
    $is('written down for the person', 1, ActivityLog::query()->where('event', 'server:file.uploaded')->where('actor_id', $plain->id)->where('properties->file', 'big.zip')->count());

    // Replacing, in one small piece.
    [$bytes, $size] = ['newer', 5];
    if ($near) {
        // The main folder of a server that was never started belongs to root. Wings can write there, the program may not, and says what helps.
        $is('to the main folder', 201, $begin($full, ['folder' => '', 'name' => 'log.txt', 'size' => 5, 'replace' => true]));
        $id = $json('id');
        $next($full, 0);
        $put($json('url'), '00000', 'newer');
        $next($full, null, 0);
        $is('is said', ['failed', true], [$finish($full), str_contains((string) $json('problem'), 'Start the server once')]);
        $is('and nothing is lost', true, str_starts_with($files->getContent('/log.txt'), 'line 1'));
        $is('thrown away', 204, $ask($full, 'DELETE', "$api/large/$id"));
    }
    $files->putContent('/world/log.txt', 'older one');
    $small = ['folder' => '/world', 'name' => 'log.txt', 'size' => 5, 'replace' => true];
    $is('replace', 201, $begin($full, $small));
    $id = $json('id');
    $next($full, 0);
    $put($json('url'), '00000', 'newer');
    $next($full, null, 0);
    $is('replaced', 'done', $finish($full));
    $is('new bytes', 'newer', $files->getContent('/world/log.txt'));
    $is('no old one beside it', [], array_values(array_filter($names('/world'), fn (string $name): bool => str_contains($name, '.before') || str_contains($name, 'part'))));

    // More than the disk holds.
    $server->update(['disk' => 100]);
    Daemon::server($server)->sync();
    [$bytes, $size] = [str_repeat(random_bytes(1 << 20), 20), 20 << 20];
    $is('begin on a full disk', 201, $begin($full, ['name' => 'full.bin', 'size' => $size]));
    $id = $json('id');
    $next($full, 0);
    $put($json('url'), '00000', $bytes);
    $next($full, null, 0);
    $is('no room for both', true, ! in_array($said = $finish($full), ['done', 'gone', 'never'], true));
    $is('no half file', false, in_array('full.bin', $names('/world'), true) || array_any($names('/world'), fn (string $name): bool => str_contains($name, 'part')));
    Upload::query()->whereKey($id)->toBase()->update(['updated_at' => now()->subHours(49)]);
    Artisan::call('files:clean');
    $is('nobody came back', [0, false], [Upload::query()->whereKey($id)->count(), in_array('.files-uploads', $names('/'), true)]);

    // Links.
    $is('still off', 403, $ask($full, 'GET', "$api/shares"));
    // The last step was cut off, by a restart for example: the old file comes back, nothing half stays.
    $is('begin what is cut off', 201, $begin($full, ['name' => 'cut.zip']));
    $id = $json('id');
    Upload::query()->whereKey($id)->update(['state' => 'failed']);
    foreach (['.cut.zip.files-part.before' => 'the old one', '.cut.zip.files-part' => 'half', '.cut.zip.byteprint-part' => 'half'] as $name => $text) {
        $files->putContent("/world/$name", $text);
    }
    $is('cut off and given up', 204, $ask($full, 'DELETE', "$api/large/$id"));
    $is('the old file is back', ['the old one', []], [$files->getContent('/world/cut.zip'), array_values(array_filter($names('/world'), fn (string $name): bool => str_contains($name, '-part')))]);
    $files->deleteFiles('/world', ['cut.zip']);
    // The person is deleted in the middle: the pieces do not stay for ever.
    $leaver = $person('leaver');
    Subuser::query()->create(['user_id' => $leaver->id, 'server_id' => $server->id, 'permissions' => ['file.read', 'file.create']]);
    $is('begin by one who leaves', 201, $begin($leaver, ['name' => 'left.zip']));
    $id = $json('id');
    $next($leaver, 0);
    $put($json('url'), '00000', $part(0));
    $leaver->delete();
    $is('the hourly work knows of it', null, Upload::query()->findOrFail($id)->user_id);
    Upload::query()->whereKey($id)->update(['updated_at' => now()->subDays(3)]);
    Artisan::call('files:clean');
    $is('and removes the pieces', [null, false], [Upload::query()->find($id), in_array($id, NodeFile::entry($server, Upload::PLACE) === null ? [] : $names('/'.Upload::PLACE), true)]);
    $settings->setMany(['share_on' => true]);
    $share = fn (User $user, array $more = []): int => $ask($user, 'POST', "$api/shares", $more + ['file' => '/world/level.txt', 'hours' => 24, 'most' => 2]);
    $is('link without the right', 403, $share($plain));
    $is('link by a stranger', 404, $share($stranger));
    foreach ([['file' => '/secret/key.txt'], ['file' => '/missing'], ['file' => '/world']] as $more) {
        $is('no link to '.$more['file'], 404, $share($full, $more));
    }
    $is('not without end', [422, 422, 422], [$share($full, ['hours' => 24 * 31]), $share($full, ['most' => 51]), $share($full, ['most' => 0])]);
    $is('link', 201, $share($full));
    $address = $json('address');
    $key = Str::afterLast($address, '/');
    $is('the secret is not in the database', false, str_contains(json_encode(DB::table('filesx_shares')->get()), $key));
    $is('nor in the list', false, $ask($full, 'GET', "$api/shares") !== 200 || str_contains($content, $key));
    $is('nor in the log', false, str_contains(json_encode(ActivityLog::query()->where('event', 'server:files.share')->get()), $key));
    $page = $guest('GET', $address);
    $is('the page', [200, true, true], [$page->getStatusCode(), str_contains((string) $page->getContent(), 'level.txt'), str_contains((string) $page->getContent(), '5 B')]);
    $is('no cookies', [], $page->headers->getCookies());
    $is('closed page', ['DENY', 'no-referrer', true], [$page->headers->get('X-Frame-Options'), $page->headers->get('Referrer-Policy'), str_starts_with((string) $page->headers->get('Content-Security-Policy'), "default-src 'none'")]);
    foreach (['ar' => 'rtl', 'de' => 'Herunterladen', 'zh-CN' => '下载', 'ru' => 'Скачать'] as $language => $word) {
        $is("page in $language", true, str_contains((string) $guest('GET', $address, $language)->getContent(), $word));
    }
    $guest('HEAD', $address);
    $row = Share::query()->where('mark', Share::mark($key))->firstOrFail();
    $is('looking does not count', 0, $row->used);
    $answer = $guest('POST', $address);
    $is('download', [303, 'level'], [$answer->getStatusCode(), Http::get((string) $answer->headers->get('Location'))->body()]);
    $is('counted', 1, $row->fresh()->used);
    $alive = fn (): bool => $guest('GET', $address)->getStatusCode() === 200 && Share::at($key) !== null;
    $dead = fn (): bool => $guest('GET', $address)->getStatusCode() === 404 && $guest('POST', $address)->getStatusCode() === 404;
    $settings->setMany(['share_on' => false]);
    $is('switched off', true, $dead());
    $settings->setMany(['share_on' => true]);
    $is('and on', true, $alive());
    $sub = Subuser::query()->where('user_id', $full->id)->where('server_id', $server->id)->firstOrFail();
    $rights = $sub->permissions;
    foreach (['file.read-content', 'ext.files.share'] as $lost) {
        $sub->forceFill(['permissions' => array_values(array_diff((array) json_decode(json_encode($rights), true), [$lost]))])->save();
        $is("lost $lost", true, $dead());
    }
    $sub->forceFill(['permissions' => $rights])->save();
    $server->update(['status' => 'suspended']);
    $is('suspended', true, $dead());
    $server->update(['status' => null]);
    $egg->update(['file_denylist' => ['world/']]);
    $is('hidden since', true, $dead());
    $egg->update(['file_denylist' => ['secret/', '*.key']]);
    $files->renameFiles('/world', [['from' => 'level.txt', 'to' => 'away.txt']]);
    $is('file gone', true, $dead());
    $files->createDirectory('level.txt', '/world');
    $is('a folder in its place', true, $dead());
    $files->deleteFiles('/world', ['level.txt']);
    $files->renameFiles('/world', [['from' => 'away.txt', 'to' => 'level.txt']]);
    $is('nothing of this was counted', 1, $row->fresh()->used);
    $files->putContent('/world/empty.txt', '');
    $is('sizes', [5, 0, null, null, null], array_map(fn (string $one): ?int => NodeFile::size($server, $one), ['world/level.txt', 'world/empty.txt', 'world', 'world/none.txt', 'none/none.txt']));
    $is('an empty file is one, too', 201, $share($full, ['file' => '/world/empty.txt']));
    $is('the last one', 303, $guest('POST', $address)->getStatusCode());
    $is('used up', true, $dead());
    $is('two at once: one gets it', [true, false], (function () use ($row): array {
        $row->update(['used' => 1]);

        return [Share::query()->findOrFail($row->id)->take(), Share::query()->findOrFail($row->id)->take()];
    })());
    $share($full);
    [$address, $key, $number] = [$json('address'), Str::afterLast($json('address'), '/'), $json('share.id')];
    $is('ended by one without the right', 403, $ask($plain, 'DELETE', "$api/shares/$number"));
    $is('ended', [204, true], [$ask($full, 'DELETE', "$api/shares/$number"), $dead()]);
    $share($full);
    [$address, $key] = [$json('address'), Str::afterLast($json('address'), '/')];
    Share::query()->where('mark', Share::mark($key))->update(['until' => now()->subMinute()]);
    $is('over', true, $dead());
    $is('wrong addresses', [404, 404, 404], array_map(fn (string $one): int => $guest('GET', "/extensions/files/$one")->getStatusCode(), ['x', str_repeat('a', 43), "'%20or%201=1"]));
    $files->putContent('/world/<img src=x onerror=alert(1)>.txt', 'x');
    $share($full, ['file' => '/world/<img src=x onerror=alert(1)>.txt']);
    $is('a name is no code', false, str_contains((string) $guest('GET', $json('address'))->getContent(), '<img'));
} finally {
    // What was not there before has to be gone again, not empty: the form would show it as switched off.
    foreach (array_diff_key($settings->all(), $before) as $key => $value) {
        $settings->forget($key);
    }
    $settings->setMany($before);
    app(DeletesServers::class)->delete($server);
    $is('nothing left of the server', 0, Upload::query()->where('server_id', $server->id)->count() + Share::query()->where('server_id', $server->id)->count());
    $egg->delete();
    foreach ([$full, $plain, $stranger, $reader] as $user) {
        $user->delete();
    }
}
echo $wrong ? "$wrong of $asked wrong\n" : "$asked fine\n";
exit($wrong ? 1 : 0);
