<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Pterodactyl\Exceptions\Http\Connection\DaemonConnectionException;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Facades\Daemon;
use Pterodactyl\Models\Server;
use Pterodactyl\Services\Daemon\DaemonConnection;

/** Wings loads the file itself, three at a time per server. Here is what it does not say: which one is which, and how it ended. */
final class PullController
{
    private const int REMEMBERED = 86400;

    /** How far they are. A POST: what has ended since is looked up on the node and remembered. */
    public function state(Request $request, Server $server): JsonResponse
    {
        $this->need($request, $server);
        try {
            $running = $this->running($server);
        } catch (DaemonConnectionException $problem) {
            return new JsonResponse(['ready' => false, 'message' => Rules::say($problem->getStatusCode() === 400 ? 'pull_off' : 'offline'), 'files' => $this->shown(self::known($server))]);
        }
        $files = $this->change($server, function (array $files) use ($running, $server): array {
            foreach ($files as $id => $file) {
                if ($file['state'] !== 'running') {
                    continue;
                }
                if (isset($running[$id])) {
                    $files[$id]['percent'] = $running[$id];
                } elseif (time() - $file['at'] > 1) {
                    $files[$id] = [...$file, ...$this->ended($server, $file)];
                }
            }

            return $files;
        });

        return new JsonResponse(['ready' => true, 'files' => $this->shown($files), 'megabytes' => Rules::pullMegabytes($server)]);
    }

    public function look(Request $request, Server $server): JsonResponse
    {
        $this->need($request, $server);
        $request->validate(['url' => ['required', 'string', 'max:2048']]);
        $address = Address::look($request->string('url')->trim()->toString());
        $this->fits($server, $address);

        return new JsonResponse(['name' => $address->name, 'size' => $address->size, 'host' => $address->host]);
    }

    public function start(Request $request, Server $server): JsonResponse
    {
        $this->need($request, $server);
        $request->validate(['url' => ['required', 'string', 'max:2048'], 'folder' => ['nullable', 'string', 'max:2048'], 'name' => ['required', 'string', 'max:255'], 'replace' => ['boolean']]);
        $folder = Path::clean($request->string('folder')->toString());
        $name = $request->string('name')->trim()->toString();
        abort_unless(Path::isName($name), 422, Rules::say('bad_name'));
        abort_if(Hidden::of($server)->has(Path::join($folder, $name)), 422, Rules::say('bad_name'));
        $there = NodeFile::entry($server, Path::join($folder, $name));
        abort_if($there !== null && ! ($there['file'] ?? true), 422, Rules::say('is_folder', ['name' => $name]));
        if ($there !== null && ! $request->boolean('replace')) {
            return new JsonResponse(['exists' => true, 'message' => Rules::say('exists', ['name' => $name])], 409);
        }
        // Looked at again: the address may lead somewhere else by now, and links to storage are short-lived.
        $given = $request->string('url')->trim()->toString();
        $address = Address::look($given);
        $this->fits($server, $address);
        try {
            // Counted and begun in one go. A second click waits for the first.
            $id = Cache::lock("filesx.pull.$server->id.start", 60)->block(15, function () use ($server, $address, $folder, $name): string {
                abort_if(count($this->running($server)) >= 3, 429, Rules::say('pull_busy'));

                return (string) Daemon::server($server)->files()->pull($address->url, '/'.$folder, ['filename' => $name])->json('identifier');
            });
        } catch (LockTimeoutException) {
            abort(429, Rules::say('pull_busy'));
        } catch (DaemonConnectionException $problem) {
            abort_if($problem->getStatusCode() === 400, 422, Rules::say('pull_refused'));
            throw $problem;
        }
        // Only the host: the rest of an address can hold a key.
        Activity::event('server:file.pull')->subject($server)->property(['directory' => '/'.$folder, 'url' => 'https://'.parse_url($given, PHP_URL_HOST)])->log();
        $file = ['name' => $name, 'folder' => $folder, 'size' => $address->size, 'host' => $address->host, 'by' => $request->user()->username, 'at' => time(), 'state' => 'running', 'percent' => 0];
        $this->change($server, fn (array $files): array => array_slice([$id => $file] + $files, 0, 20, true));

        return new JsonResponse(['id' => $id], 202);
    }

    /** Stops a running one, or takes a finished one off the list. */
    public function stop(Request $request, Server $server, string $id): JsonResponse
    {
        $this->need($request, $server);
        $known = self::known($server);
        abort_unless(isset($known[$id]), 404, Rules::say('no_file'));
        $runs = $known[$id]['state'] === 'running';
        if ($runs) {
            DaemonConnection::forNode($server->node)->request('DELETE', "/api/servers/$server->uuid/files/pull/$id");
        }
        $this->change($server, function (array $files) use ($id, $runs): array {
            if ($runs && isset($files[$id])) {
                $files[$id]['state'] = 'stopped';
            } else {
                unset($files[$id]);
            }

            return $files;
        });

        return new JsonResponse(null, 204);
    }

    private function need(Request $request, Server $server): void
    {
        Rules::need($request->user(), $server, 'pull', 'file.create', 'file.update');
    }

    private function fits(Server $server, Address $address): void
    {
        $most = Rules::pullMegabytes($server);
        if ($most > 0 && $address->size > $most * 1024 * 1024) {
            throw new Refused(Rules::say('address_big', ['size' => $most]));
        }
    }

    /** @return array<string, float> id => percent */
    private function running(Server $server): array
    {
        $answer = DaemonConnection::forNode($server->node)->request('GET', "/api/servers/$server->uuid/files/pull")->json('downloads');
        $all = [];
        foreach (is_array($answer) ? $answer : [] as $one) {
            $all[(string) ($one['Identifier'] ?? '')] = round(min(1, (float) ($one['Progress'] ?? 0)) * 100, 1);
        }

        return $all;
    }

    /**
     * Wings only stops naming it. Whether it worked is in the folder: a whole file has the size the host named.
     *
     * @param  array<string, mixed>  $file
     * @return array<string, mixed>
     */
    private function ended(Server $server, array $file): array
    {
        try {
            $there = NodeFile::entry($server, Path::join($file['folder'], $file['name']));
        } catch (DaemonConnectionException) {
            return [];
        }

        return $there !== null && (int) ($there['size'] ?? -1) === $file['size'] ? ['state' => 'done', 'percent' => 100] : ['state' => 'failed', 'part' => $there !== null];
    }

    /** @return array<string, array<string, mixed>> */
    private static function known(Server $server): array
    {
        return (array) Cache::get("filesx.pull.$server->id", []);
    }

    /**
     * @param  callable(array<string, array<string, mixed>>): array<string, array<string, mixed>>  $change
     * @return array<string, array<string, mixed>>
     */
    private function change(Server $server, callable $change): array
    {
        return Cache::lock("filesx.pull.$server->id.lock", 20)->block(10, function () use ($server, $change): array {
            $files = $change(self::known($server));
            Cache::put("filesx.pull.$server->id", $files, self::REMEMBERED);

            return $files;
        });
    }

    /**
     * @param  array<string, array<string, mixed>>  $files
     * @return list<array<string, mixed>>
     */
    private function shown(array $files): array
    {
        return array_map(fn (string $id, array $file): array => ['id' => $id] + $file, array_map(strval(...), array_keys($files)), $files);
    }
}
