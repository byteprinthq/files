<?php

declare(strict_types=1);

namespace Files;

use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Pterodactyl\Enum\JwtScope;
use Pterodactyl\Facades\Activity;
use Pterodactyl\Models\Server;
use Pterodactyl\Models\User;
use Pterodactyl\Services\Nodes\NodeJwt;

/**
 * Files that are no plain text. The browser of the person takes them apart, in a corner of its own: nothing a stranger put into a file is
 * ever read by the panel. So all there is to do here is to say who may have which bytes.
 */
final class OpenController
{
    /** The most bytes one question for a piece may bring. The program on the node has the same limit. */
    public const int PIECE = 4 * 1024 * 1024;

    /** An address at the node, good for this one file, once and for two minutes. */
    public function open(Request $request, Server $server, NodeJwt $jwt): JsonResponse
    {
        $path = $this->allowed($request, $server);
        [$program] = Helper::of($server, 'read');
        Activity::event('server:file.read')->subject($server)->property('file', '/'.$path)->log();

        return new JsonResponse([
            'url' => self::address($server, $path, $request->user(), $jwt),
            'most' => Rules::number('open_megabytes') * 1024 * 1024,
            'pieces' => $program !== null,
        ]);
    }

    /** Some bytes of a file that is too large to be loaded as a whole. */
    public function piece(Request $request, Server $server): Response
    {
        $path = $this->allowed($request, $server);
        $request->validate(['from' => ['required', 'integer', 'min:0'], 'length' => ['required', 'integer', 'min:1', 'max:'.self::PIECE]]);
        [$program, $why] = Helper::of($server, 'read');
        abort_if($program === null, 422, (string) $why);
        $piece = $program->read($path, $request->integer('from'), $request->integer('length'));

        return new Response($piece['bytes'], 200, self::HEADERS);
    }

    /** Bytes of strangers never get a kind, or a browser would show them in the name of the panel. */
    public const array HEADERS = ['Content-Type' => 'application/octet-stream', 'Content-Disposition' => 'attachment', 'X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "default-src 'none'; sandbox", 'Cache-Control' => 'private, no-store'];

    /** Whoever gets it can read in it: the path of the file, the ids of the server and of the person. By that id Wings refuses it at once when that person is locked out. */
    public static function address(Server $server, string $path, User $user, NodeJwt $jwt): string
    {
        $token = $jwt->issue(
            $server->node,
            JwtScope::FileDownload,
            identifiedBy: $user->id.$server->uuid,
            expiresAt: CarbonImmutable::now()->addMinutes(2),
            user: $user,
            claims: ['file_path' => $path, 'server_uuid' => $server->uuid],
        );

        return $server->node->getConnectionAddress().'/download/file?token='.$token->toString();
    }

    private function allowed(Request $request, Server $server): string
    {
        Rules::need($request->user(), $server, 'open', 'file.read-content');
        $request->validate(['file' => ['required', 'string', 'max:2048']]);
        $path = Path::clean($request->string('file')->toString());
        abort_if($path === '' || Hidden::of($server)->has($path), 404, Rules::say('no_file'));

        return $path;
    }
}
