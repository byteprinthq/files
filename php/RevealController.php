<?php

declare(strict_types=1);

namespace Files;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;

/** One line with its secrets, for somebody who may read the file anyway and asks for it. */
final class RevealController
{
    private const int MOST = 8;

    public function __invoke(Request $request, Server $server): JsonResponse
    {
        $request->validate(['file' => ['required_without:version', 'string', 'max:2048'], 'version' => ['integer', 'min:1'], 'line' => ['required', 'integer', 'min:1']]);
        if ($request->filled('version')) {
            Rules::need($request->user(), $server, 'versions', 'file.read-content');
            $version = Version::in($server)->find($request->integer('version'));
            abort_if($version === null || Hidden::of($server)->has($version->path), 404, Rules::say('version_gone'));
            [$path, $text] = [$version->path, $version->bytes()];
        } else {
            $path = Path::clean($request->string('file')->toString());
            // The search and the comparison both show lines of a file. Either right will do.
            Rules::need($request->user(), $server, $request->user()->can('ext.files.search', $server) && Rules::covers('search', $server) ? 'search' : 'versions', 'file.read-content');
            abort_if(Hidden::of($server)->has($path), 404, Rules::say('no_file'));
            try {
                $text = NodeFile::read($server, $path, self::MOST * 1024 * 1024) ?? abort(404, Rules::say('no_file'));
            } catch (TooBig) {
                abort(422, Rules::say('too_big', ['size' => self::MOST]));
            }
        }
        $line = (new Secrets($server))->line($text, $request->integer('line')) ?? abort(404, Rules::say('line_gone'));
        Activity::event('server:file.read')->subject($server)->property('file', '/'.$path)->log();

        return new JsonResponse($line);
    }
}
