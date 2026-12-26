<?php

declare(strict_types=1);

namespace Files;

use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Node\Trouble;
use Pterodactyl\Enum\JwtScope;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;
use Pterodactyl\Services\Nodes\NodeJwt;

/**
 * Uploads that go on after a break. The browser sends the file in pieces straight to the node, the way the panel's own upload does. Here it is only
 * written down which of them have arrived, and at the end one file is made of them.
 */
final class LargeController
{
    private const int MIB = 1024 * 1024;

    /** Unfinished ones of one person on one server. */
    private const int AT_ONCE = 5;

    private const int MOST_PIECES = 20_000;

    public function index(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'large', 'file.create');

        return new JsonResponse([
            'most' => self::most($server),
            'uploads' => Upload::of($server, $request->user())->latest('updated_at')->get()->map($this->shown(...))->values(),
        ]);
    }

    /** Begins one, or finds the one that broke off: the same file for the same place. */
    public function begin(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'large', 'file.create');
        $request->validate([
            'folder' => ['present', 'nullable', 'string', 'max:2048'],
            'name' => ['required', 'string', 'max:255'],
            'size' => ['required', 'integer', 'min:1'],
            'modified' => ['nullable', 'integer', 'min:0', 'max:99999999999'],
            'replace' => ['boolean'],
        ]);
        $name = (string) $request->input('name');
        if (! Path::isName($name)) {
            throw new Refused(Rules::say('large_name'));
        }
        $path = Path::join(Path::clean((string) $request->input('folder')), $name);
        abort_if(Hidden::of($server)->has($path), 422, Rules::say('large_name'));
        $size = $request->integer('size');
        $this->fits($server, $size);
        $there = NodeFile::entry($server, $path);
        if ($there !== null) {
            abort_if(! ($there['file'] ?? false), 422, Rules::say('large_folder'));
            abort_unless($request->user()->can('file.update', $server), 403, Rules::say('large_there'));
            if (! $request->boolean('replace')) {
                return new JsonResponse(['message' => Rules::say('large_there'), 'there' => true], 409);
            }
        }
        $mine = Upload::of($server, $request->user());
        $same = (clone $mine)->where(['place' => sha1($path), 'size' => $size, 'modified' => $request->input('modified')])->first();
        if ($same !== null) {
            // Broken off, or tried again after something went wrong at the end.
            if ($same->state !== 'joining') {
                $same->update(['state' => 'open', 'problem' => null, 'replace' => $request->boolean('replace')]);
            }

            return new JsonResponse($this->shown($same, true));
        }
        abort_if((clone $mine)->count() >= self::AT_ONCE, 422, Rules::say('large_many', ['count' => self::AT_ONCE]));
        // Not above what the node takes in one go, and not more than a browser can hold while it takes the sum.
        $piece = min($size > 4096 * self::MIB ? 64 : 32, max(1, (int) $server->node->upload_size)) * self::MIB;
        abort_if($size / $piece > self::MOST_PIECES, 422, Rules::say('large_big', ['size' => (int) floor(self::MOST_PIECES * $piece / self::MIB)]));
        $upload = Upload::query()->create([
            'server_id' => $server->id, 'user_id' => $request->user()->id, 'path' => $path, 'place' => sha1($path), 'size' => $size,
            'modified' => $request->input('modified'), 'piece' => $piece, 'replace' => $request->boolean('replace'), 'state' => 'open',
        ]);

        return new JsonResponse($this->shown($upload, true), 201);
    }

    public function show(Request $request, Server $server, string $id): JsonResponse
    {
        // It may have come to its end while the line was broken: then its row is gone, and the person still has to hear of it.
        if ((int) Cache::get("filesx.large.$id") === $request->user()->id) {
            Rules::need($request->user(), $server, 'large', 'file.create');

            return new JsonResponse(['id' => $id, 'state' => 'done']);
        }
        $upload = $this->mine($request, $server, $id);
        if ($upload->state === 'joining') {
            $done = self::look($upload);
            if ($done === true) {
                return new JsonResponse(['id' => $id, 'state' => 'done']);
            }

            return new JsonResponse($this->shown($upload->refresh()) + ['done' => $done]);
        }

        return new JsonResponse($this->shown($upload, true));
    }

    /** Writes down that a piece has arrived, and gives the address for the next one: one question instead of two. */
    public function next(Request $request, Server $server, string $id, NodeJwt $jwt): JsonResponse
    {
        $upload = $this->mine($request, $server, $id);
        abort_if($upload->state !== 'open', 409, Rules::say('large_state'));
        $last = $upload->count() - 1;
        $request->validate([
            'arrived' => ['nullable', 'integer', 'min:0', "max:$last", 'required_with:sum'],
            'sum' => ['nullable', 'string', 'regex:/^[0-9a-f]{64}$/', 'required_with:arrived'],
            'want' => ['nullable', 'integer', 'min:0', "max:$last"],
        ]);
        if ($request->filled('arrived')) {
            $upload->told($request->integer('arrived'), (string) $request->input('sum'));
        }

        return new JsonResponse(['url' => $request->filled('want') ? $this->address($server, $request->user(), $jwt, $upload) : null]);
    }

    public function end(Request $request, Server $server, string $id): JsonResponse
    {
        $upload = $this->mine($request, $server, $id);
        abort_if($upload->state === 'joining', 409, Rules::say('large_state'));
        $this->fits($server, $upload->size);
        $there = $upload->there();
        $missing = array_values(array_filter(range(0, $upload->count() - 1), fn (int $number): bool => ! isset($there[$number])));
        if ($missing !== []) {
            return new JsonResponse(['missing' => array_slice($missing, 0, 1000)], 409);
        }
        if ($upload->replace) {
            abort_unless($request->user()->can('file.update', $server), 403, Rules::say('large_there'));
        }
        // Two clicks at once: only one of them begins it.
        abort_if(Upload::query()->whereKey($id)->where('state', '!=', 'joining')->update(['state' => 'joining', 'job' => null, 'problem' => null]) !== 1, 409, Rules::say('large_state'));
        $upload->refresh();
        [$program] = Helper::of($server, 'join');
        try {
            if ($program !== null) {
                $pieces = array_map(fn (int $number): array => ['name' => Upload::name($number), 'size' => $upload->sizeOf($number), 'sum' => $there[$number]], range(0, $upload->count() - 1));
                $upload->update(['job' => $program->join($upload->id, $pieces, $upload->path, $upload->replace, $upload->modified)]);
            } else {
                // One at a time in the whole panel: every byte passes it twice.
                Cache::lock('filesx.join.begin', 15)->block(10, function () use ($upload): void {
                    if (PlainJoin::runs($upload)) {
                        throw new Refused(Rules::say('large_turn'));
                    }
                    PlainJoin::begin($upload);
                });
                // After the answer has gone out. The queue is no place for it: it would hold up everything else of the panel.
                app()->terminating(fn () => PlainJoin::run($upload));
            }
        } catch (\Throwable $problem) {
            $upload->update(['state' => 'open']);
            throw $problem;
        }

        return new JsonResponse($this->shown($upload) + ['done' => 0], 202);
    }

    public function stop(Request $request, Server $server, string $id): JsonResponse
    {
        $upload = $this->mine($request, $server, $id);
        abort_if($upload->state === 'joining' && self::look($upload) !== true && $upload->refresh()->state === 'joining', 409, Rules::say('large_state'));
        if (Upload::query()->whereKey($id)->exists()) {
            $upload->drop();
        }

        return new JsonResponse(null, 204);
    }

    /** The largest file, in bytes: what the administrator chose, otherwise what the node takes in one go anyway. */
    public static function most(Server $server): int
    {
        $own = Rules::number('large_megabytes') ?: max(1, (int) $server->node->upload_size);
        [$program] = Helper::of($server, 'join');

        return ($program !== null ? $own : min($own, Rules::number('large_plain'))) * self::MIB;
    }

    /** How far the last step is: bytes, or true when the file stands. An end that nobody waited for is found here, too. */
    public static function look(Upload $upload): int|bool
    {
        if ($upload->job === null) {
            $done = PlainJoin::sign($upload)['done'] ?? 0;
            $row = Upload::query()->find($upload->id);
            if ($row === null || $row->state === 'ended') {
                return true;
            }
            // Its process ended without a word: the panel was restarted, for example.
            if ($row->state === 'joining' && ! PlainJoin::alive($upload) && $row->updated_at->isBefore(now()->subSeconds(5))) {
                Upload::query()->whereKey($upload->id)->where('state', 'joining')->update(['state' => 'failed', 'problem' => Rules::say('large_failed')]);
            }

            return $done;
        }
        [$program] = Helper::of($upload->server, 'join');
        if ($program === null) {
            return 0;
        }
        try {
            $job = $program->job($upload->job);
        } catch (Trouble $trouble) {
            if ($trouble->reason !== 'not_found') {
                return 0;
            }
            $job = ['status' => 'failed', 'problem' => null];
        }
        if ($job['status'] === 'done') {
            self::finished($upload);

            return true;
        }
        if (! in_array($job['status'], ['waiting', 'running'], true)) {
            $upload->update(['state' => 'failed', 'problem' => is_array($job['problem'] ?? null) ? mb_substr(Trouble::from($job['problem'])->getMessage(), 0, 500) : Rules::say('large_failed')]);
        }

        return (int) ($job['done'] ?? 0);
    }

    /** The file stands in its place. */
    public static function finished(Upload $upload): void
    {
        // Two who look at the same moment write it down once.
        if (Upload::query()->whereKey($upload->id)->where('state', 'joining')->update(['state' => 'ended']) !== 1) {
            return;
        }
        Cache::put("filesx.large.$upload->id", $upload->user_id, 86_400);
        $log = Activity::event('server:file.uploaded')->subject($upload->server);
        ($upload->user === null ? $log->anonymous() : $log->actor($upload->user))->property(['file' => Path::name($upload->path), 'directory' => '/'.Path::parent($upload->path)])->log();
        // The pieces are of no use any more. If the node is away now, the hourly work removes them.
        rescue(fn () => $upload->drop(microtime(true) + 10), report: false);
    }

    private function fits(Server $server, int $size): void
    {
        $most = self::most($server);
        if ($size <= $most) {
            return;
        }
        $own = (Rules::number('large_megabytes') ?: max(1, (int) $server->node->upload_size)) * self::MIB;
        throw new Refused(Rules::say($size <= $own ? 'large_node' : 'large_big', ['size' => intdiv($most, self::MIB)]));
    }

    private function mine(Request $request, Server $server, string $id): Upload
    {
        Rules::need($request->user(), $server, 'large', 'file.create');

        return Upload::of($server, $request->user())->where('state', '!=', 'ended')->find($id) ?? abort(404, Rules::say('large_gone'));
    }

    private function address(Server $server, User $user, NodeJwt $jwt, Upload $upload): string
    {
        $token = $jwt->issue(
            $server->node,
            JwtScope::FileUpload,
            identifiedBy: $user->id.$server->uuid,
            // A slow line needs its time for a piece; the address is good for one question only.
            expiresAt: CarbonImmutable::now()->addMinutes(15),
            user: $user,
            claims: ['server_uuid' => $server->uuid],
        );

        return $server->node->getConnectionAddress().'/upload/file?token='.$token->toString().'&directory='.rawurlencode('/'.$upload->folder());
    }

    /** @return array<string, mixed> */
    private function shown(Upload $upload, bool $pieces = false): array
    {
        return [
            'id' => $upload->id, 'path' => $upload->path, 'size' => $upload->size, 'modified' => $upload->modified, 'piece' => $upload->piece,
            'state' => $upload->state, 'problem' => $upload->problem, 'at' => $upload->updated_at->toIso8601String(),
            'arrived' => count($sums = $upload->sums()),
        ] + ($pieces ? ['there' => (object) ($sums === [] ? [] : $upload->there())] : []);
    }
}
