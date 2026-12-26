<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;
use Symfony\Component\Yaml\Exception\ParseException;
use Symfony\Component\Yaml\Yaml;

/** The small things around the file manager. */
final class HelpsController
{
    private const int FAVOURITES = 30;

    /** What this person can use here. Every other page of this extension starts with it. */
    public function about(Request $request, Server $server): JsonResponse
    {
        abort_unless($request->user()->can('file.read', $server), 403, Rules::say('not_allowed'));
        $parts = Rules::parts($request->user(), $server);
        [$program, $why] = $parts['search'] ? Helper::of($server, 'search') : [null, null];

        return new JsonResponse([
            'parts' => $parts,
            'edit' => (int) config('pterodactyl.files.max_edit_size'),
            'search' => ['whole' => $program !== null, 'message' => $why, 'folders' => Rules::number('search_folders')],
            'favourites' => $parts['helps'] ? $this->favourites($request, $server) : [],
            'templates' => $parts['helps'] && $request->user()->can('file.create', $server) ? Templates::read((string) Rules::get('templates')) : [],
        ]);
    }

    public function favourite(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'helps', 'file.read');
        $request->validate(['folder' => ['required', 'string', 'max:2048'], 'on' => ['required', 'boolean']]);
        $path = Path::clean($request->string('folder')->toString());
        abort_if($path === '', 422, Rules::say('no_folder'));
        if (! $request->boolean('on')) {
            $this->mine($request, $server)->where('place', sha1($path))->delete();

            return new JsonResponse(['favourites' => $this->favourites($request, $server)]);
        }
        // Counted and added in one go, or two clicks at once end above the limit.
        Cache::lock("filesx.favourites.$server->id.{$request->user()->id}", 10)->block(5, function () use ($request, $server, $path): void {
            $mine = $this->mine($request, $server);
            abort_if((clone $mine)->where('place', sha1($path))->doesntExist() && (clone $mine)->count() >= self::FAVOURITES, 422, Rules::say('favourites_full', ['count' => self::FAVOURITES]));
            DB::table('filesx_favourites')->insertOrIgnore(['server_id' => $server->id, 'user_id' => $request->user()->id, 'path' => $path, 'place' => sha1($path)]);
        });

        return new JsonResponse(['favourites' => $this->favourites($request, $server)]);
    }

    /** A picture as bytes, or the end of a packed log as text. */
    public function preview(Request $request, Server $server): Response|JsonResponse
    {
        Rules::need($request->user(), $server, 'helps', 'file.read-content');
        abort_unless((bool) Rules::get('preview_on'), 403, Rules::say('switched_off'));
        $request->validate(['file' => ['required', 'string', 'max:2048']]);
        $path = Path::clean($request->string('file')->toString());
        abort_if(Hidden::of($server)->has($path), 404, Rules::say('no_file'));
        $most = Rules::number('preview_megabytes') * 1024 * 1024;
        try {
            $bytes = NodeFile::read($server, $path, $most);
        } catch (TooBig) {
            abort(422, Rules::say('too_big', ['size' => Rules::number('preview_megabytes')]));
        }
        abort_if($bytes === null, 404, Rules::say('no_file'));
        Activity::event('server:file.read')->subject($server)->property('file', '/'.$path)->log();

        if (str_ends_with(strtolower($path), '.gz')) {
            $text = Unpacked::end($bytes);
            abort_if($text === null, 422, Rules::say('not_readable'));

            return new JsonResponse($text);
        }

        // Never as the kind it is: opened by itself, a drawing (SVG) could run scripts in the panel's name.
        return new Response($bytes, 200, ['Content-Type' => 'application/octet-stream', 'Content-Disposition' => 'attachment', 'X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "default-src 'none'; sandbox", 'Cache-Control' => 'private, no-store']);
    }

    /** YAML is too much for a few lines in the browser. JSON and properties are looked at there. */
    public function check(Request $request, Server $server): JsonResponse
    {
        Rules::need($request->user(), $server, 'helps', 'file.read-content');
        abort_unless((bool) Rules::get('check_on'), 403, Rules::say('switched_off'));
        $text = $request->getContent();
        abort_if(strlen($text) > 1024 * 1024, 422, Rules::say('too_big', ['size' => 1]));
        try {
            // Several documents in one file are fine, but the parser takes one at a time.
            $line = 0;
            foreach (preg_split('/^---(?=\s|$)/m', $text) ?: [] as $part) {
                try {
                    Yaml::parse($part, Yaml::PARSE_CUSTOM_TAGS);
                } catch (ParseException $problem) {
                    throw new ParseException($problem->getMessage(), $line + max(1, $problem->getParsedLine()));
                }
                $line += substr_count($part, "\n");
            }
        } catch (ParseException $problem) {
            // What is never closed is noticed at the end, sometimes one line behind it.
            return new JsonResponse(['line' => min($problem->getParsedLine(), 1 + substr_count(rtrim($text), "\n")), ...self::mistake($problem->getMessage())]);
        }

        return new JsonResponse(['line' => null]);
    }

    /**
     * The parser explains itself in English and with pieces of the file. The page has sentences of its own for what happens most.
     *
     * @return array{kind: string, name?: string}
     */
    private static function mistake(string $said): array
    {
        if (preg_match('/^Duplicate key "(.+?)" detected/', $said, $found)) {
            return ['kind' => 'twice', 'name' => mb_substr($found[1], 0, 60)];
        }
        foreach (['tab' => 'contain tabs', 'indent' => 'Indentation|A colon cannot be used|multi-line blocks', 'list' => 'item when in a', 'sign' => 'reserved indicator|unknown escape|scalar value "!"', 'space' => 'Colons must be followed', 'open' => 'Malformed|Unexpected (?:end|token|characters)', 'reference' => '[Rr]eference|Aliases|collection aliases'] as $kind => $words) {
            if (preg_match("/$words/", $said)) {
                return ['kind' => $kind];
            }
        }

        return ['kind' => 'other'];
    }

    /** @return list<string> */
    private function favourites(Request $request, Server $server): array
    {
        $hidden = Hidden::of($server);

        return $this->mine($request, $server)->orderBy('path')->pluck('path')->reject(fn (mixed $path): bool => $hidden->has((string) $path, true))->values()->all();
    }

    private function mine(Request $request, Server $server): \Illuminate\Database\Query\Builder
    {
        return DB::table('filesx_favourites')->where('server_id', $server->id)->where('user_id', $request->user()->id);
    }
}
